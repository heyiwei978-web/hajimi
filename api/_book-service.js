import {createHash,createHmac} from 'node:crypto';
import {gunzipSync} from 'node:zlib';
import {BlobPreconditionFailedError} from '@vercel/blob';
import {blob} from './_blob-auth.js';
import {ContentError} from './_content-store.js';
import {CHUNK_SIZE} from './_materials-store.js';
import {consumeNoteQuota} from './_note-limit.js';
import {findIdentifier} from './note-generate.js';
import {BOOK_PREFIX,EMPTY_RESULT,checkCatalog,createBookSearch} from './_book-search.js';
import {extractAnswer} from './_book-answer.js';
import {createBookFigures,parseFigurePack} from './_book-figures.js';

const path = BOOK_PREFIX+'catalog.json';
const privateWrite = {access:'private',addRandomSuffix:false};
const objects = (cat,figure=false) => new Set(!cat ? [] : figure
  ? cat.books.flatMap(b=>b.figures || []) : [...cat.shards,...cat.books.flatMap(b=>b.parts)]);
const partName = (hash,figure) => (figure ? 'figures/' : '')+hash+'.gz';
const conflict = () => new ContentError(409,'索引版本已变化，请刷新后重新选择文件夹');
const invalidPart = () => new ContentError(422,'已存索引分片未通过校验，已停止导入，请核对后重试');

function decodePart(buffer,figure) {
  const plain=gunzipSync(buffer,{maxOutputLength:(figure ? 8 : 32)*1024*1024});
  return figure ? parseFigurePack(plain) : plain;
}

export function createBookService({storage=blob,env=process.env,fetchImpl=globalThis.fetch,quota=consumeNoteQuota,timeoutMs,preferenceSeed}={}) {
  async function get(name,allowMissing=name==='catalog.json') {
    const result = await storage.get(BOOK_PREFIX+name,{access:'private',useCache:false});
    if (result===null && allowMissing) return null;
    if (result?.statusCode!==200) throw new Error();
    return result;
  }
  async function current() {
    const response = await get('catalog.json');
    if (!response) return {revision:'empty',catalog:null};
    if (!response.blob?.etag) throw new Error();
    return {revision:response.blob.etag.replace(/^W\//,''),catalog:checkCatalog(await new Response(response.stream).json())};
  }
  function reader() {
    return createBookSearch(async name=>{
      const result = await get(name);
      if (!result) throw new ContentError(409,'尚未导入私有索引');
      return Buffer.from(await new Response(result.stream).arrayBuffer());
    });
  }
  let db = reader();
  const readPack = hash=>readPart(hash,true);
  let readFigure = createBookFigures(current,readPack);
  async function list(user) {
    const {revision,catalog} = await current();
    const books = catalog?.books.map(({id,title,volume,count,pages})=>({id,title,volume,count,pages})) || [];
    // 只在通过管理员认证后提供独立用途的浏览器加密密钥。会话签名密钥不离开服务端。
    const seed = preferenceSeed || env.HAJIMI_SESSION_SECRET;
    const preferences = user && seed ? createHmac('sha256',seed)
      .update('books/browser-preferences/v1:'+user).digest('base64') : null;
    return {books,revision,objects:[...objects(catalog),...objects(catalog,true)],preferences};
  }
  // 会话密钥只在服务端使用。按用途区分签名，回执不能用作登录凭据。
  function receipt(hash,figure) {
    const prefix = figure ? 'book-figure/v1:' : 'book-part/v1:';
    return createHmac('sha256',env.HAJIMI_SESSION_SECRET).update(prefix+hash).digest('base64url');
  }
  // 仅查指定散列。存储明确返回 null 才表示缺失，读取异常必须中止整批。
  async function readPart(hash,figure) {
    const result = await get(partName(hash,figure),true);
    if (result===null) return null;
    const chunks = [];
    let size = 0;
    for await (const chunk of result.stream) {
      size += chunk.byteLength;
      if (size>CHUNK_SIZE) throw invalidPart();
      chunks.push(chunk);
    }
    const buffer = Buffer.concat(chunks,size);
    if (createHash('sha256').update(buffer).digest('hex')!==hash) throw invalidPart();
    try { return decodePart(buffer,figure); }
    catch { throw invalidPart(); }
  }
  async function checkPart(hash,figure) {
    return await readPart(hash,figure)===null ? null : receipt(hash,figure);
  }
  async function check(body,figure=false) {
    const {hashes} = body;
    if (Object.keys(body).length!==1 || !Array.isArray(hashes) || hashes.length<1 || hashes.length>8 ||
        new Set(hashes).size!==hashes.length || !hashes.every(hash=>typeof hash==='string' && /^[a-f0-9]{64}$/.test(hash))) {
      throw new ContentError(400,'请提供 1 至 8 个不同的有效分片散列');
    }
    const receipts = {}, missing = [];
    for (let i=0;i<hashes.length;i+=2) {
      const batch = hashes.slice(i,i+2);
      const signatures = await Promise.all(batch.map(hash=>checkPart(hash,figure)));
      batch.forEach((hash,index)=>{
        if (signatures[index]===null) missing.push(hash);
        else receipts[hash]=signatures[index];
      });
    }
    return {receipts,missing};
  }
  async function part(buffer,figure=false) {
    try {
      decodePart(buffer,figure);
    } catch {
      throw new ContentError(400,figure ? '插图包格式不正确' : '索引分片格式不正确');
    }
    const hash = createHash('sha256').update(buffer).digest('hex');
    const signature = receipt(hash,figure);
    // 同一散列对应同一份字节，断点重传不会修改现有内容。
    await storage.put(BOOK_PREFIX+partName(hash,figure),buffer,{...privateWrite,contentType:'application/octet-stream',allowOverwrite:true});
    return {hash,signature};
  }
  async function commit({catalog,revision,receipts}) {
    try { checkCatalog(catalog); }
    catch { throw new ContentError(400,'索引目录格式不正确'); }
    const old = await current();
    if (revision!==old.revision) throw conflict();
    // 目录和回执均按存储前缀核对，普通分片不能为同散列的插图包背书。
    const text = objects(catalog), figures = objects(catalog,true);
    for (const hash of figures) if (text.has(hash)) throw new ContentError(400,'插图与文字分片不能共用散列');
    for (const [figure,hashes] of [[false,text],[true,figures]]) {
      const present = objects(old.catalog,figure);
      for (const hash of hashes) {
        if (!present.has(hash) && receipts?.[hash]!==receipt(hash,figure)) throw new ContentError(409,'索引分片未传齐，已保留原目录');
      }
    }
    try {
      await storage.put(path,JSON.stringify(catalog),{...privateWrite,contentType:'application/json; charset=utf-8',
        allowOverwrite:Boolean(old.catalog),...(old.catalog ? {ifMatch:old.revision} : {})});
    } catch (error) {
      if (error instanceof BlobPreconditionFailedError) throw conflict();
      throw error;
    }
    db = reader();
    // 新目录不得复用提交前仍在读取的旧目录。
    readFigure = createBookFigures(current,readPack);
    return {count:catalog.books.length};
  }
  async function query(req,answer,onItem) {
    const {question,bookId='',bookIds=[],chapter='',confirmAI} = req.body;
    const validId = id=>typeof id==='string' && /^[a-f0-9]{16}$/.test(id);
    if (typeof question!=='string' || !question.trim() || question.length>180 || typeof bookId!=='string' ||
        (bookId && !validId(bookId)) || !Array.isArray(bookIds) || bookIds.length>100 ||
        !bookIds.every(validId) || (bookId && bookIds.length && !bookIds.includes(bookId)) ||
        typeof chapter!=='string' || chapter.length>160) throw new ContentError(400,'请检查问题和书卷筛选条件');
    if (findIdentifier(question) || findIdentifier(chapter)) throw new ContentError(400,'请去除身份信息后重试');
    const rows = await db.search(question,bookId,{bookIds,chapter:chapter.trim()});
    if (!rows.length) return {rows,message:EMPTY_RESULT};
    if (!answer) return {rows};
    if (confirmAI!==true) throw new ContentError(400,'请先确认发送检索片段及 AI 调用费用');
    const result = await extractAnswer(question,rows,req,{env,fetchImpl,quota,timeoutMs,
      onItem:onItem ? item=>onItem(item,rows) : undefined});
    const empty = rows.some(row=>row.reviewOnly) ? '未找到可直接摘录的答案，请核对标记的原文。' : EMPTY_RESULT;
    return {rows,...result,message:result.items.length ? '' : empty};
  }
  return {list,query,check,part,commit,figure:params=>readFigure(params)};
}

export const bookService = createBookService();

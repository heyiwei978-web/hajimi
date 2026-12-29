import {createHash,randomUUID} from 'node:crypto';
import {existsSync,lstatSync,mkdirSync,readFileSync,readdirSync,renameSync,writeFileSync} from 'node:fs';
import {basename,dirname,join,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {gzipSync,gunzipSync} from 'node:zlib';
import {checkCatalog} from '../api/_book-search.js';
import {PACK} from '../api/_book-terms.js';
import {cleanText} from './book-passages.mjs';
import {outsideRepo} from './build-book-index.mjs';

const digest = data => createHash('sha256').update(data).digest('hex');
const json = data => JSON.parse(data.toString('utf8').replace(/^\uFEFF/,''));
const write = (file,data) => writeFileSync(file,data,{flag:'wx',mode:0o600});

function read(folder,name) {
  const file=join(folder,name);
  if (!lstatSync(file).isFile()) throw new Error('私有索引只接受常规文件');
  return readFileSync(file);
}

function outputFolder(path) {
  const target=resolve(path);
  if (!existsSync(target)) {
    outsideRepo(dirname(target));
    mkdirSync(target,{mode:0o700});
  }
  const dir=outsideRepo(target);
  if (readdirSync(dir).length) throw new Error('请使用新的输出目录，保留原索引');
  return dir;
}

// 图号仅用于匹配，不改写图注或正文。整串匹配避免图 1-1 和图 1-10 混淆。
function* labels(text,leading=false) {
  const line=text.normalize('NFKC').replace(/\s*[-‐‑‒–—―−]\s*/g,'-');
  for (const hit of line.matchAll(/(?:图|\bfig(?:ure)?\.?)\s*(\d+(?:[.-]\d+)*(?:[a-z](?![a-z0-9]))?)/gi)) {
    if (!leading || hit.index===0) yield hit[1].toLowerCase();
  }
}

function captionLines(block) {
  return (block.captions || []).map(c=>cleanText(c.content).replace(/<[^>]*>/g,'')
    .replace(/\s+/g,' ').trim()).filter(line=>line && !/(?:data:image|https?:|file:|[a-z]:[\\/]|images[\\/]|\\\\)/i.test(line));
}

function illustrations(doc) {
  const byNumber=new Map();
  const pages=doc.pages.map(({blocks},i)=>blocks.filter(block=>
    (block.type==='image' || block.type==='chart') && block.image_source
  ).map((block,ordinal)=>{
    const lines=captionLines(block);
    const text=lines.join(' ');
    const caption=text.length>240 ? text.slice(0,239).replace(/[\uD800-\uDBFF]$/,'')+'…' : text;
    const image={page:i+1,ordinal,caption};
    for (const line of lines) {
      for (const key of labels(line,true)) {
        // 同一卷内重复出现的图号不跨页猜测，以同页图片作补充。
        if (!byNumber.has(key)) byNumber.set(key,image);
        else if (byNumber.get(key)!==image) byNumber.set(key,null);
      }
    }
    return image;
  }));
  return {byNumber,pages,images:pages.flat()};
}

function associate(rows,{byNumber,pages,images},stats) {
  const used=new Set();
  function attach(row,image,match) {
    if ((row.figures?.length || 0)>=64) throw new Error('单段插图超过 64 张，请复核原书分页');
    const {part,slot,page,caption}=image;
    (row.figures ??= []).push({page,part,slot,caption,match});
    used.add(image);
    stats[match]++;
    stats.maxPerRow=Math.max(stats.maxPerRow,row.figures.length);
  }
  for (const row of rows) {
    const found=new Map();
    for (const number of labels(row.text)) {
      const image=byNumber.get(number);
      if (image) found.set(image,'reference');
    }
    for (let page=row.start;page<=row.end;page++) {
      for (const image of pages[page-1]) if (!found.has(image)) found.set(image,'page');
    }
    for (const [image,match] of found) attach(row,image,match);
  }
  // 纯图页没有可检索文字，附在本卷最近的文字块，并保留真实 PDF 页和单独标记。
  for (const image of images) {
    if (used.has(image)) continue;
    let closest, distance=Infinity;
    for (const row of rows) {
      const d=Math.max(row.start-image.page,image.page-row.end);
      if (d<distance || (d===distance && (row.figures?.length || 0)<(closest.figures?.length || 0))) {
        closest=row;
        distance=d;
      }
    }
    attach(closest,image,'nearby');
    stats.maxDistance=Math.max(stats.maxDistance,distance);
  }
  stats.unlinked=images.length-used.size;
  stats.linkedRows=rows.filter(r=>r.figures).length;
}

// 每卷独立打包，按 PDF 页及页内图序排列。图片原件和路径都不进入检索文本。
function packs(encoded,book,images,stats,save) {
  const dir=outsideRepo(join(encoded,book.id));
  if (dir!==join(encoded,book.id) || readdirSync(dir).filter(name=>/\.webp$/i.test(name)).length!==images.length) {
    throw new Error('插图目录或数量与书源不符');
  }
  let pending=[],bytes=0;
  const hashes=[];
  function flush() {
    if (!pending.length) return;
    const data=gzipSync(JSON.stringify({bookId:book.id,images:pending.map(({page,webp})=>({page,webp}))}),{level:4});
    const hash=save(data);
    hashes.push(hash);
    stats.packBytes+=data.length;
    pending.forEach(({image},slot)=>Object.assign(image,{part:hash,slot}));
    pending=[];
    bytes=0;
  }
  for (const image of images) {
    const raw=read(dir,image.page+'-'+image.ordinal+'.webp');
    if (raw.length<20 || raw.toString('latin1',0,4)!=='RIFF' || raw.readUInt32LE(4)!==raw.length-8 ||
        raw.toString('latin1',8,12)!=='WEBP' || !['VP8 ','VP8L','VP8X'].includes(raw.toString('latin1',12,16))) {
      throw new Error('插图不是有效的 WebP 文件');
    }
    if (pending.length===256 || bytes+raw.length>1170000) flush();
    pending.push({image,page:image.page,webp:raw.toString('base64')});
    bytes+=raw.length;
    stats.webpBytes+=raw.length;
  }
  flush();
  stats.packs=hashes.length;
  return hashes;
}

function source(root,book,entries,reports) {
  const entry=entries.find(e=>e.title.trim()===book.title && (e.volume || '').trim()===book.volume);
  const report=reports.find(r=>r.id===book.id);
  if (!entry || digest(JSON.stringify([book.title,book.volume])).slice(0,16)!==book.id ||
      !report || ['title','volume','count','pages','chars'].some(k=>report[k]!==book[k])) {
    throw new Error('原始书目、构建报告和索引不一致');
  }
  const file=outsideRepo(resolve(root,entry.source));
  const raw=readFileSync(file);
  if (digest(raw)!==report.hash) throw new Error('书源已变化，请核对原始索引和网页插图');
  const doc=json(raw);
  if (!doc.is_full_document || doc.pages?.length!==book.pages ||
      doc.pages.some((p,i)=>p.page_idx!==i || !Array.isArray(p.blocks))) throw new Error('需要完整且页序一致的结构化书源');
  return illustrations(doc);
}

function chunks(book,load) {
  const rows=[];
  for (const hash of book.parts) {
    const part=json(gunzipSync(load(hash),{maxOutputLength:32*1024*1024}));
    if (part.length!==Math.min(PACK,book.count-rows.length)) throw new Error('文字分片长度异常');
    for (const row of part) {
      const {id,...fields}=row;
      if (id!==book.id+'-'+digest(JSON.stringify([rows.length,fields])).slice(0,16) ||
          row.pageKind!=='pdf' || !Number.isSafeInteger(row.start) || !Number.isSafeInteger(row.end) ||
          row.start<1 || row.end>book.pages || row.start>row.end || row.figures) throw new Error('原始文字块或页码不一致');
      rows.push(row);
    }
  }
  return rows;
}

export function buildFigures(folder,encodedFolder,outputFolderName) {
  const root=outsideRepo(folder), encoded=outsideRepo(encodedFolder);
  const index=outsideRepo(join(root,'index'));
  const catalog=checkCatalog(json(read(index,'catalog.json')));
  const entries=json(read(root,'books.json'));
  const reports=json(read(root,'构建报告.json')).books;
  if (reports.length!==catalog.books.length || entries.length!==catalog.books.length || catalog.books.some(b=>b.figures)) {
    throw new Error('请使用原始文字索引及其对应的书目与构建报告');
  }
  const out=outputFolder(outputFolderName);
  const stage=join(out,'.building-'+randomUUID());
  mkdirSync(stage,{mode:0o700});
  const old=new Set([...catalog.shards,...catalog.books.flatMap(b=>b.parts)]);
  const written=new Set(),books=[];
  const total={indexBytes:0,uploadBytes:0,changedObjects:0};
  function load(hash) {
    const data=read(index,hash+'.gz');
    if (digest(data)!==hash) throw new Error('原始索引分片校验失败');
    return data;
  }
  function save(data) {
    const hash=digest(data);
    if (written.has(hash)) return hash;
    if (data.length>=1500000) throw new Error('压缩分片过大，请复核单图大小和插图数量');
    write(join(stage,hash+'.gz'),data);
    written.add(hash);
    total.indexBytes+=data.length;
    if (!old.has(hash)) {
      total.uploadBytes+=data.length;
      total.changedObjects++;
    }
    return hash;
  }
  for (const hash of catalog.shards) save(load(hash));
  for (const book of catalog.books) {
    const list=source(root,book,entries,reports);
    const stats={figures:list.images.length,webpBytes:0,packBytes:0,packs:0,reference:0,page:0,nearby:0,maxPerRow:0,maxDistance:0};
    const rows=chunks(book,load);
    if (list.images.length) book.figures=packs(encoded,book,list.images,stats,save);
    associate(rows,list,stats);
    // 保留检索分片、段落 ID 和分块边界，旧收藏与检索排名无需迁移。
    book.parts=book.parts.map((hash,i)=>{
      const part=rows.slice(i*PACK,(i+1)*PACK);
      return save(part.some(r=>r.figures) ? gzipSync(JSON.stringify(part)) : load(hash));
    });
    books.push({id:book.id,...stats});
    for (const [key,value] of Object.entries(stats)) {
      total[key]=key.startsWith('max') ? Math.max(total[key] || 0,value) : (total[key] || 0)+value;
    }
  }
  const data=Buffer.from(JSON.stringify(checkCatalog(catalog)));
  total.indexBytes+=data.length;
  total.catalogBytes=data.length;
  total.objects=written.size;
  const summary={total,books};
  write(join(out,'插图构建报告.json'),JSON.stringify(summary,null,2));
  write(join(stage,'catalog.json'),data);
  renameSync(stage,join(out,'index'));
  return summary;
}

if (process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href) {
  if (process.argv.length!==5) {
    process.stdout.write('用法：node scripts/build-book-figures.mjs <原始私有目录> <WebP 目录> <空输出目录>\n'+
      'WebP 目录按 <书卷 ID>/<PDF 页码>-<页内序号>.webp 排列。PDF 页码从 1 开始，页内图片及图表合并从 0 开始。\n');
    process.exitCode=process.argv[2]==='--help' ? 0 : 1;
  } else {
    process.stdout.write(JSON.stringify(buildFigures(...process.argv.slice(2)).total)+'\n');
  }
}

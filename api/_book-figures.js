import {ContentError} from './_content-store.js';

const invalid = ()=>new ContentError(422,'插图包未通过校验');
const missing = ()=>new ContentError(404,'未找到插图');
const maxImages = 256;
const pageNumber = n=>Number.isSafeInteger(n) && n>=1;
const slotNumber = n=>Number.isInteger(n) && n>=0 && n<maxImages;

// 只透传当前卷的插图定位信息，避免把内联图片或任意地址带入搜索结果。
export function figureRefs(book,figures) {
  if (!book.figures || !Array.isArray(figures)) return [];
  return figures.slice(0,64).filter(f=>f && pageNumber(f.page) && f.page<=book.pages && slotNumber(f.slot) &&
    book.figures.includes(f.part) && typeof f.caption==='string' &&
    ['reference','page','nearby'].includes(f.match))
    .map(({page,part,slot,caption,match})=>({page,part,slot,caption:caption.slice(0,240),match}));
}

// 仅接受规范 base64 和单帧 WebP。检查容器长度、子块边界及图像帧签名。
export function decodeImage(encoded) {
  if (typeof encoded!=='string') throw invalid();
  const buf=Buffer.from(encoded,'base64');
  if (buf.length<26 || buf.toString('base64')!==encoded || buf.toString('latin1',0,4)!=='RIFF' ||
      buf.readUInt32LE(4)!==buf.length-8 || buf.toString('latin1',8,12)!=='WEBP') throw invalid();
  let seenFrame=false;
  for (let i=12;i<buf.length;) {
    if (i+8>buf.length) throw invalid();
    const kind=buf.toString('latin1',i,i+4);
    const size=buf.readUInt32LE(i+4);
    const start=i+8;
    i=start+size+(size%2);
    if (i>buf.length) throw invalid();
    if (kind==='VP8L' || kind==='VP8 ') {
      if (seenFrame) throw invalid();
      if (kind==='VP8L') {
        if (size<6 || buf[start]!==0x2f || (buf[start+4]&0xe0)) throw invalid();
      } else if (size<=10 || (buf[start]&1) || buf.readUIntLE(start+3,3)!==0x2a019d ||
          !(buf.readUInt16LE(start+6)&0x3fff) || !(buf.readUInt16LE(start+8)&0x3fff)) throw invalid();
      seenFrame=true;
    } else if (kind==='VP8X') {
      if (start!==20 || size!==10 || (buf[start]&2)) throw invalid();
    } else if (start===20 || !['ICCP','ALPH','EXIF','XMP '].includes(kind)) throw invalid();
  }
  if (!seenFrame) throw invalid();
  return buf;
}

export function parseFigurePack(plain) {
  let pack;
  try { pack=JSON.parse(plain.toString('utf8')); }
  catch { throw invalid(); }
  if (typeof pack?.bookId!=='string' || !/^[a-f0-9]{16}$/.test(pack.bookId) || Object.keys(pack).length!==2 ||
      !Array.isArray(pack.images) || !pack.images.length || pack.images.length>maxImages) throw invalid();
  const images=pack.images.map(image=>{
    if (!pageNumber(image?.page) || Object.keys(image).length!==2) throw invalid();
    return {page:image.page,bytes:decodeImage(image.webp)};
  });
  return {bookId:pack.bookId,images,size:plain.length};
}

export function createBookFigures(current,readPack,{cacheLimit=16*1024*1024}={}) {
  let pendingCatalog,used=0;
  const cache=new Map(),inflight=new Map();
  async function load(part) {
    const hit=cache.get(part);
    if (hit) {
      cache.delete(part);
      cache.set(part,hit);
      return hit;
    }
    if (inflight.has(part)) return inflight.get(part);
    const pending=(async()=>{
      const pack=await readPack(part);
      if (!pack) throw missing();
      cache.set(part,pack);
      used+=pack.size;
      while (used>cacheLimit || cache.size>32) {
        const oldest=cache.keys().next().value;
        used-=cache.get(oldest).size;
        cache.delete(oldest);
      }
      return pack;
    })();
    inflight.set(part,pending);
    try { return await pending; }
    finally { inflight.delete(part); }
  }
  return async function figure({bookId,part,slot,page}) {
    if (typeof bookId!=='string' || !/^[a-f0-9]{16}$/.test(bookId) ||
        typeof part!=='string' || !/^[a-f0-9]{64}$/.test(part) ||
        !slotNumber(slot) || !pageNumber(page)) throw new ContentError(400,'插图参数无效');
    // 同时到达的请求共享一次目录读取。即使包在缓存中也必须先检查当前授权。
    pendingCatalog ??= current().finally(()=>{pendingCatalog=null;});
    const {catalog}=await pendingCatalog;
    const book=catalog?.books.find(b=>b.id===bookId);
    if (!book?.figures?.includes(part) || page>book.pages) throw missing();
    const pack=await load(part);
    const image=pack.images[slot];
    if (pack.bookId!==bookId || image?.page!==page) throw missing();
    return image.bytes;
  };
}

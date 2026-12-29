import {createHash} from 'node:crypto';
import {gunzipSync} from 'node:zlib';
import {PACK, SHARDS, SCHEMA, normalize, shard, terms, variants} from './_book-terms.js';

export const BOOK_PREFIX = 'personal-books/v1/';
export const EMPTY_RESULT = '所查书籍未提及';
const hashPattern = /^[a-f0-9]{64}$/;

function check(ok) {
  if (!ok) throw new Error('私有索引不可用');
}

export function checkCatalog(catalog) {
  check(catalog.schema===SCHEMA && Array.isArray(catalog.books) && catalog.books.length>0 && catalog.books.length<=100 &&
    Array.isArray(catalog.shards) && catalog.shards.length===SHARDS && catalog.shards.every(h => typeof h==='string' && hashPattern.test(h)));
  const ids = new Set();
  for (const b of catalog.books) {
    check(typeof b.id==='string' && /^[0-9a-f]{16}$/.test(b.id) && !ids.has(b.id) && typeof b.title==='string' && b.title.trim() && b.title.length<=180 &&
      typeof b.volume==='string' && b.volume.length<=100 && Number.isSafeInteger(b.count) && b.count>0 &&
      Number.isSafeInteger(b.pages) && b.pages>0 && Array.isArray(b.parts) &&
      b.parts.length===Math.ceil(b.count/PACK) && b.parts.every(h => typeof h==='string' && hashPattern.test(h)));
    ids.add(b.id);
  }
  return catalog;
}

function queryPlan(raw) {
  const q = normalize(raw).replace(/请问|如何选择|怎么选|如何|哪些|什么|要求|有没有|应该|怎样|是否|有何|怎么|请介绍|有哪些/g,' ');
  const focus = q.split(/手术|适应证|禁忌证|分型|治疗|方案|时机|指征|分类|诊断|老年|儿童|[，。？：、\s]+/).filter(Boolean);
  const important = new Set(focus.flatMap(t => [...terms(t)]));
  const all = [...terms(q)].filter(t => !/^(有哪|有什|的手|的治|的适|的禁|有要|么要|有何)$/.test(t)).slice(0,24);
  return {
    words:all.map(term => ({term,keys:variants(term),important:important.has(term),exact:/^[a-z]/.test(term)})),
    phrases:focus.filter(word => word.length>=3 && /\p{Script=Han}/u.test(word)).flatMap(variants),
    type:q.match(/\b[a-z]+ (?:[ivx]+|\d+)\b/)?.[0],
    intent:q.match(/适应证|禁忌证|时机|指征/g) || []
  };
}

function candidates(catalog, plan, dictionaries, bookId) {
  const total = catalog.books.reduce((n,b) => n+b.count,0);
  const lists = plan.words.map(word => {
    const hits = new Map();
    for (const key of word.keys) {
      for (const [id,dict] of dictionaries.get(shard(key))) {
        const postings = Object.hasOwn(dict,key) && dict[key];
        if (!postings) continue;
        for (const code of postings) {
          const n = Math.floor(code/4);
          if (!hits.has(id)) hits.set(id,new Map());
          const perBook = hits.get(id);
          if (!perBook.has(n)) perBook.set(n,{flags:code%4,variant:key!==word.term});
        }
      }
    }
    const frequency = [...hits.values()].reduce((n,map) => n+map.size,0);
    const weight = Math.min(6,1+Math.log((total+1)/(frequency+1))) * (word.important ? 1.35 : 1);
    return {...word,hits,weight};
  });
  const exact = lists.filter(w => w.exact).length;
  const main = lists.filter(w => w.important).length;
  const groups = [];
  for (const {id} of catalog.books) {
    if (bookId && bookId!==id) continue;
    const ranks = new Map();
    for (const item of lists) {
      for (const [index,hit] of item.hits.get(id) || []) {
        const rank = ranks.get(index) || {id,index,score:0,count:0,core:0,exact:0,variants:[]};
        rank.count++;
        if (item.important) rank.core++;
        if (item.exact) rank.exact++;
        if (hit.variant) rank.variants.push(item.term);
        rank.score += item.weight * (hit.variant ? 0.84 : 1) * ([0,1,1.6,2.25][hit.flags]);
        ranks.set(index,rank);
      }
    }
    const rows = [...ranks.values()].filter(r => r.exact===exact &&
      r.count >= Math.max(1,Math.ceil(lists.length*0.42)) && r.core>=(main<=3 ? main : Math.ceil(main*0.65)));
    for (const r of rows) r.score *= 1+r.count/lists.length;
    rows.sort((a,b) => b.score-a.score || a.index-b.index);
    if (rows.length) groups.push(rows);
  }
  return groups;
}

function select(rows,plan) {
  const pool = [];
  for (const {book,rank,chunk} of rows) {
    const body = normalize(chunk.text);
    const heading = normalize(chunk.section.join(' '));
    const phrase = plan.phrases.some(p => body.includes(p) || heading.includes(p));
    const matchType = plan.type && (body.includes(plan.type) || heading.includes(plan.type));
    const intent = plan.intent.some(key => body.includes(key) || heading.includes(key) ||
      (key==='时机' && /早期手术|尽早手术|延迟手术|手术时间|手术延迟|小时内/.test(body)));
    const score = rank.score * (matchType ? 1.6 : 1) * (intent ? 1.6 : 1) * (phrase ? 1.45 : 1) * (chunk.kind==='reference' ? 0.32 :
      chunk.kind==='heading' ? 0.26 : chunk.text.length<55 ? 0.64 : 1);
    pool.push({score,bookId:book.id,title:book.title,volume:book.volume,...chunk,expanded:rank.variants});
  }
  pool.sort((a,b) => b.score-a.score || a.id.localeCompare(b.id));
  const books = new Set(), chapters = new Set(), first = [], more = [];
  for (const {score,...row} of pool) {
    if (score<pool[0].score*0.32) break;
    const chapter = row.bookId+'|'+row.section.slice(0,2).join('/');
    if (chapters.has(chapter)) continue;
    chapters.add(chapter);
    (books.has(row.bookId) ? more : first).push(row);
    books.add(row.bookId);
  }
  return [...first,...more].slice(0,Math.max(10,first.length));
}

export function createBookSearch(read,{now=Date.now,ttl=60000,cacheLimit=36*1024*1024}={}) {
  const cache = new Map(), inflight = new Map();
  const queue = [];
  let active = 0;
  async function limitedRead(name) {
    if (active>=8) await new Promise(resolve=>queue.push(resolve));
    else active++;
    try { return await read(name); }
    finally {
      if (queue.length) queue.shift()();
      else active--;
    }
  }
  let manifest, expires=0, used=0;
  async function catalog() {
    if (!manifest || now()>=expires) {
      const bytes = await read('catalog.json');
      check(bytes && bytes.length<=2*1024*1024);
      manifest = checkCatalog(JSON.parse(bytes.toString('utf8')));
      expires = now()+ttl;
    }
    return manifest;
  }
  async function load(hash, lines) {
    if (cache.has(hash)) {
      const hit = cache.get(hash);
      cache.delete(hash);
      cache.set(hash,hit);
      return hit.value;
    }
    if (inflight.has(hash)) return inflight.get(hash);
    const running = (async () => {
      check(hashPattern.test(hash));
      const bytes = await limitedRead(hash+'.gz');
      check(bytes && bytes.length<=8*1024*1024 && createHash('sha256').update(bytes).digest('hex')===hash);
      const plain = gunzipSync(bytes,{maxOutputLength:32*1024*1024});
      const text = plain.toString('utf8');
      const value = lines ? text.trimEnd().split('\n').map(line => JSON.parse(line)) : JSON.parse(text);
      cache.set(hash,{value,size:plain.length});
      used+=plain.length;
      while (used>cacheLimit) {
        const key = cache.keys().next().value;
        used-=cache.get(key).size;
        cache.delete(key);
      }
      return value;
    })();
    inflight.set(hash,running);
    try { return await running; }
    finally { inflight.delete(hash); }
  }

  async function search(question,bookId='') {
    const cat = await catalog();
    const plan = queryPlan(question);
    if (!plan.words.length) return [];
    const keys = new Set(plan.words.flatMap(w => w.keys.map(shard)));
    const dicts = new Map();
    await Promise.all([...keys].map(async n => dicts.set(n,await load(cat.shards[n],true))));
    const groups = candidates(cat,plan,dicts,bookId);
    const best = Math.max(0,...groups.map(rows => rows[0].score));
    const pending = groups.filter(rows => rows[0].score>=best*0.3).flatMap(rows => rows.slice(0,bookId ? 32 : 8));
    const books = new Map(cat.books.map(b => [b.id,b]));
    const rows = await Promise.all(pending.map(async rank => {
      const book = books.get(rank.id);
      const part = await load(book.parts[Math.floor(rank.index/PACK)],false);
      const chunk = part[rank.index%PACK];
      check(chunk && chunk.id.startsWith(book.id+'-') && chunk.text.length<=1500);
      return {book,chunk,rank};
    }));
    return select(rows,plan);
  }
  async function list() {
    return (await catalog()).books.map(({id,title,volume,count,pages}) => ({id,title,volume,count,pages}));
  }
  return {search,list};
}

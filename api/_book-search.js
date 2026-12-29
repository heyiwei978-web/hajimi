import {createHash} from 'node:crypto';
import {gunzipSync} from 'node:zlib';
import {PACK, SHARDS, SCHEMA, normalize, shard, terms, variants} from './_book-terms.js';
import {markResults} from './_book-matches.js';
import {figureRefs} from './_book-figures.js';

export const BOOK_PREFIX = 'personal-books/v1/';
export const EMPTY_RESULT = '所查书籍未提及';
const hashPattern = /^[a-f0-9]{64}$/;
const fieldWeight = {title:1.25,section:1.65,text:1};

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
    if (b.figures!==undefined) check(Array.isArray(b.figures) &&
      b.figures.every(h=>typeof h==='string' && hashPattern.test(h)));
    ids.add(b.id);
  }
  return catalog;
}

function queryPlan(raw) {
  // 保留用户分开的词组边界，不把书名末字和正文首字拼成查询词。
  const q = normalize(raw.replace(/(?<=\p{Script=Han}{2})\s+(?=\p{Script=Han}{2})/gu,'，'))
    .replace(/请问|如何选择|怎么选|如何|哪些|什么|要求|有没有|应该|怎样|是否|有何|怎么|请介绍|有哪些/g,' ');
  const focus = q.split(/手术|适应证|禁忌证|分型|治疗|方案|时机|指征|分类|诊断|老年|儿童|[，。？：、\s]+/).filter(Boolean);
  const important = new Set(focus.flatMap(t => [...terms(t)]));
  // 旧索引里“手术指征”已归一成“手术适应证”，单独的“指征”仍按字面存储。
  const query=q.replace(/适应证|指征/g,'，指征，');
  const all = [...terms(query)].filter(t => !/^(有哪|有什|的手|的治|的适|的禁|有要|么要|有何)$/.test(t)).slice(0,24);
  return {
    words:all.map(term => {
      const aliases=term==='指征' ? ['应证'] : [];
      return {term,aliases,keys:[...variants(term),...aliases],important:important.has(term),exact:/^[a-z]/.test(term)};
    }),
    phrases:focus.filter(word => word.length>=3 && /\p{Script=Han}/u.test(word)).flatMap(variants),
    type:q.match(/\b[a-z]+ (?:[ivx]+|\d+)\b/)?.[0],
    intent:query.match(/禁忌证|时机|指征/g) || []
  };
}

function candidates(catalog, plan, dictionaries, selected, chapterKeys) {
  const total = catalog.books.reduce((n,b) => n+b.count,0);
  const lists = plan.words.map(word => {
    const hits = new Map();
    let frequency=0;
    for (const key of word.keys) {
      for (const [id,dict] of dictionaries.get(shard(key))) {
        const postings = Object.hasOwn(dict,key) && dict[key];
        if (!postings) continue;
        frequency+=postings.length;
        if (!selected.has(id)) continue;
        if (!hits.has(id)) hits.set(id,[]);
        hits.get(id).push({postings,variant:key!==word.term && !word.aliases.includes(key)});
      }
    }
    const weight = Math.min(6,1+Math.log((total+1)/(Math.min(total,frequency)+1))) * (word.important ? 1.35 : 1);
    return {...word,hits,weight};
  });
  const exact = lists.filter(w => w.exact).length;
  const main = lists.filter(w => w.important).length;
  const groups = [];
  for (const {id,title} of selected.values()) {
    const titles=terms(title);
    // 使用旧分片保留的章节位做预筛。单个字、英文子串仍由后面的完整路径检查处理。
    let allowed;
    for (const key of chapterKeys) {
      const dict=dictionaries.get(shard(key)).find(([book])=>book===id)?.[1];
      const next=new Set();
      for (const code of dict?.[key] || []) {
        const n=Math.floor(code/4);
        if ((code&2) && (!allowed || allowed.has(n))) next.add(n);
      }
      allowed=next;
      if (!allowed.size) break;
    }
    if (allowed && !allowed.size) continue;
    const ranks = new Map();
    const titleHits=lists.filter(item=>item.keys.some(key=>titles.has(key)));
    const base={
      score:titleHits.reduce((s,item)=>s+item.weight*fieldWeight.title,0),
      count:titleHits.length,core:titleHits.filter(w=>w.important).length,exact:titleHits.filter(w=>w.exact).length
    };
    for (const item of lists) {
      const inTitle=titleHits.includes(item);
      for (const {postings,variant} of item.hits.get(id) || []) {
        for (const code of postings) {
          const index=Math.floor(code/4);
          if (allowed && !allowed.has(index)) continue;
          const rank=ranks.get(index) || {id,index,...base};
          // 同一词先处理精确命中，再处理形近字，重复命中不叠加。
          if (rank.last===item.term) continue;
          rank.last=item.term;
          if (!inTitle) {
            rank.count++;
            if (item.important) rank.core++;
            if (item.exact) rank.exact++;
          }
          const fields=((code&2) ? fieldWeight.section : 0)+((code&1) ? fieldWeight.text : 0);
          rank.score += item.weight * (variant ? 0.84 : 1) * fields;
          ranks.set(index,rank);
        }
      }
    }
    // 书名只补充覆盖率，必须有章节或正文命中，组合查询还须命中书名外的词。
    const rows = [...ranks.values()].filter(r => r.exact===exact && (base.count===lists.length || r.count>base.count) &&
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
    // “应证”只是召回用的二字索引，需核对完整词，以免“相应证据”等误命中。
    const indication = plan.intent.includes('指征') && (/适应证|指征/.test(body) || /适应证|指征/.test(heading) || /适应证|指征/.test(normalize(book.title)));
    if (plan.intent.includes('指征') && !indication) continue;
    const intent = indication || plan.intent.some(key => body.includes(key) || heading.includes(key) ||
      (key==='时机' && /早期手术|尽早手术|延迟手术|手术时间|手术延迟|小时内/.test(body)));
    const score = rank.score * (matchType ? 1.6 : 1) * (intent ? 1.6 : 1) * (phrase ? 1.45 : 1) * (chunk.kind==='reference' ? 0.32 :
      chunk.kind==='heading' ? 0.26 : chunk.text.length<55 ? 0.64 : 1);
    const {figures,...row}=chunk;
    const refs=figureRefs(book,figures);
    pool.push({...row,score,bookId:book.id,title:book.title,volume:book.volume,...(refs.length ? {figures:refs} : {})});
  }
  pool.sort((a,b) => b.score-a.score || a.id.localeCompare(b.id));
  const books = new Map(), chapters = new Map(), more = [];
  for (const {score,...row} of pool) {
    if (score<pool[0].score*0.32) break;
    const level=row.section.findIndex(s=>/^(?:第\s*[0-9０-９一二三四五六七八九十百千零〇两]+\s*章|chapter\s*(?:[0-9]+|[ivxlcdm]+)\b)/iu.test(s.trim()));
    const chapter = JSON.stringify([row.bookId,...row.section.slice(0,level<0 ? 2 : level+1)]);
    const count=chapters.get(chapter) || 0;
    if (count>=2) continue;
    chapters.set(chapter,count+1);
    if (books.has(row.bookId)) more.push(row);
    else books.set(row.bookId,[row]);
  }
  for (const row of more.slice(0,Math.max(0,10-books.size))) books.get(row.bookId).push(row);
  return markResults([...books.values()].flat(),plan.words);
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

  async function search(question,bookId='',{bookIds=[],chapter=''}={}) {
    const cat = await catalog();
    const plan = queryPlan(question);
    if (!plan.words.length) return [];
    const selected = new Map(cat.books.filter(b=>(!bookId || b.id===bookId) &&
      (!bookIds.length || bookIds.includes(b.id))).map(b=>[b.id,b]));
    if (!selected.size) return [];
    const path = s=>normalize(s).trim().replace(/\s*›\s*/g,' › ');
    const filter=path(chapter);
    const chapterKeys=[...terms(filter)].filter(t=>/^\p{Script=Han}{2}$/u.test(t)).slice(0,3);
    const keys = new Set(plan.words.flatMap(w => w.keys.map(shard)));
    for (const key of chapterKeys) keys.add(shard(key));
    const dicts = new Map();
    await Promise.all([...keys].map(async n => dicts.set(n,await load(cat.shards[n],true))));
    const groups = candidates(cat,plan,dicts,selected,chapterKeys);
    const best = Math.max(0,...groups.map(rows => rows[0].score));
    // 逐卷按排名分批核对路径。窄筛选可继续查至末页，宽筛选命中足量后停止读取。
    const limit=filter || selected.size===1 ? 32 : 8;
    const matches=await Promise.all(groups.map(async group=>{
      if (!filter && group[0].score<best*0.3) return [];
      const book=selected.get(group[0].id);
      const rows=[];
      for (let i=0;i<group.length && rows.length<limit;i+=limit) {
        const batch=group.slice(i,i+limit);
        const chunks=await Promise.all(batch.map(async rank=>{
          const part=await load(book.parts[Math.floor(rank.index/PACK)],false);
          const chunk=part[rank.index%PACK];
          check(chunk && chunk.id.startsWith(book.id+'-') && chunk.text.length<=1500);
          return chunk;
        }));
        chunks.forEach((chunk,j)=>{
          if (!filter || path(chunk.section.join(' › ')).includes(filter)) rows.push({book,chunk,rank:batch[j]});
        });
      }
      return rows;
    }));
    return select(matches.flat(),plan);
  }
  async function list() {
    return (await catalog()).books.map(({id,title,volume,count,pages}) => ({id,title,volume,count,pages}));
  }
  return {search,list};
}

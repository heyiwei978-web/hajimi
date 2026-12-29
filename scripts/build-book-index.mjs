import {createHash, randomUUID} from 'node:crypto';
import {existsSync, mkdirSync, readFileSync, readdirSync, realpathSync, renameSync, writeFileSync} from 'node:fs';
import {join, resolve, dirname, basename} from 'node:path';
import {pathToFileURL, fileURLToPath} from 'node:url';
import {gzipSync} from 'node:zlib';
import {PACK, SCHEMA, SHARDS, shard, terms} from '../api/_book-terms.js';
import {passages} from './book-passages.mjs';

const digest = value => createHash('sha256').update(value).digest('hex');
const json = file => JSON.parse(readFileSync(file,'utf8').replace(/^\uFEFF/,''));
const buildVersion = digest([import.meta.url,new URL('./book-passages.mjs',import.meta.url),
  new URL('../api/_book-terms.js',import.meta.url)].map(url => readFileSync(fileURLToPath(url),'utf8')).join('\n'));

export function outsideRepo(path) {
  let dir = realpathSync(path);
  for (;;) {
    if (existsSync(join(dir,'.git'))) throw new Error('私有文件不能位于 Git 仓库内');
    if (dirname(dir) === dir) break;
    dir = dirname(dir);
  }
  return realpathSync(path);
}

function atomic(file, data) {
  const temp = file+'.'+randomUUID()+'.tmp';
  writeFileSync(temp,data,{flag:'wx',mode:0o600});
  renameSync(temp,file);
}

function entries(root) {
  const config = join(root,'books.json');
  const list = existsSync(config) ? json(config) : [];
  const extra = join(root,'新增书籍');
  if (existsSync(extra)) {
    for (const folder of readdirSync(extra,{withFileTypes:true}).sort((a,b) => a.name.localeCompare(b.name))) {
      if (!folder.isDirectory()) continue;
      const dir = join(extra,folder.name);
      if (!existsSync(join(dir,'merged.md'))) continue;
      const metadata = existsSync(join(dir,'book.json')) ? json(join(dir,'book.json')) : {};
      list.push({title:metadata.title || folder.name,volume:metadata.volume,source:join(dir,'merged.md')});
    }
  }
  if (!list.length) throw new Error('请在私有目录的“新增书籍/书名/”放入 merged.md，或填写 books.json');
  const ids = new Set();
  return list.map(item => {
    const title = item.title?.trim(), volume = item.volume?.trim() || '';
    if (!title || title.length>180 || volume.length>100) throw new Error('书名或卷名不正确');
    const id = digest(JSON.stringify([title,volume])).slice(0,16);
    if (ids.has(id)) throw new Error('书名和卷名重复，请核对本地书目');
    ids.add(id);
    const source = outsideRepo(resolve(root,item.source));
    return {id,title,volume,source};
  });
}

function object(dir, data) {
  const hash = digest(data);
  const file = join(dir,hash+'.gz');
  if (!existsSync(file) || digest(readFileSync(file))!==hash) atomic(file,data);
  return hash;
}

function compile(entry, root, data, fingerprint) {
  const {id,title,volume,source} = entry;
  const dir = join(root,'cache',fingerprint);
  mkdirSync(dir,{recursive:true,mode:0o700});
  const {chunks,issues,pages} = passages(data,basename(source)==='structured_content.json' ? 'mineru' : 'markdown');
  const postings = Array.from({length:SHARDS},() => Object.create(null));
  const parts = [];
  let chars = 0;
  for (const [i,chunk] of chunks.entries()) {
    chunk.id = id+'-'+digest(JSON.stringify([i,chunk])).slice(0,16);
    chars += chunk.text.length;
    const heading = terms(chunk.section.join('\n'));
    const body = terms(chunk.text);
    for (const word of new Set([...heading,...body])) {
      // 低两位记录标题和正文命中，分开排序，正文不必常驻内存。
      const target = postings[shard(word)];
      (target[word] ??= []).push(i*4+(heading.has(word) ? 2 : 0)+(body.has(word) ? 1 : 0));
    }
  }
  for (let i=0;i<chunks.length;i+=PACK) {
    parts.push(object(join(root,'index'),gzipSync(JSON.stringify(chunks.slice(i,i+PACK)))));
  }
  const shards = postings.map((dict,i) => {
    const bytes = gzipSync(JSON.stringify([id,dict])+'\n',{level:4});
    atomic(join(dir,i+'.gz'),bytes);
    return digest(bytes);
  });
  const meta = {book:{id,title,volume,pages,parts,count:chunks.length,chars},issues,shards};
  atomic(join(dir,'meta.json'),JSON.stringify(meta));
  return meta;
}

export function build(folder, report = () => {}) {
  const root = outsideRepo(folder);
  const output = join(root,'index');
  for (const dir of [output,join(root,'cache')]) {
    mkdirSync(dir,{recursive:true,mode:0o700});
    if (outsideRepo(dir)!==dir) throw new Error('索引目录不允许重定向');
  }
  const start = performance.now();
  const seen = new Set();
  const items = entries(root).map(entry => {
    const data = readFileSync(entry.source,'utf8');
    const hash = digest(data);
    if (seen.has(hash)) throw new Error('重复书源，请保留一个版本');
    seen.add(hash);
    const fingerprint = digest(buildVersion+entry.id+hash);
    const dir = join(root,'cache',fingerprint);
    const file = join(dir,'meta.json');
    let cached = existsSync(file) && json(file);
    const intact = (folder, name, expected) => {
      const path = join(folder,name+'.gz');
      return existsSync(path) && digest(readFileSync(path))===expected;
    };
    if (cached && (!cached.book.parts.every(h => intact(output,h,h)) || !cached.shards.every((h,i) => intact(dir,i,h)))) cached=false;
    const meta = cached || compile(entry,root,data,fingerprint);
    const {count,chars,volume,title} = meta.book;
    report([cached ? '复用' : '新建',title,volume,count+' 块',chars+' 字',meta.issues.length+' 条提示'].join(' '));
    return {...meta,dir,hash,reused:Boolean(cached)};
  });
  // 每个分片由各书独立的 gzip 成员组成。更新时不重新切段或分词未变的书。
  const shards = Array.from({length:SHARDS},(_,i) => object(output,
    Buffer.concat(items.map(it => readFileSync(join(it.dir,i+'.gz'))))));
  const catalog = {schema:SCHEMA,books:items.map(it => it.book),shards};
  const summary = {
    ms:Math.round(performance.now()-start), books:items.map(({book,hash,issues,reused}) => ({
      id:book.id,title:book.title,volume:book.volume,pages:book.pages,count:book.count,chars:book.chars,hash,reused,issues
    }))
  };
  atomic(join(root,'构建报告.json'),JSON.stringify(summary,null,2));
  atomic(join(output,'catalog.json'),JSON.stringify(catalog));
  return summary;
}

if (process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href) {
  if (process.argv.length!==3) throw new Error('用法：node scripts/build-book-index.mjs <仓库外私有目录>');
  const result = build(process.argv[2],message => process.stdout.write(message+'\n'));
  process.stdout.write(result.books.length+' 份，耗时 '+result.ms+' ms\n');
}

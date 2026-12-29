import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,readFileSync,writeFileSync,mkdirSync,rmSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {build,outsideRepo} from '../scripts/build-book-index.mjs';
import {cleanText,passages} from '../scripts/book-passages.mjs';
import {SHARDS,shard,terms} from '../api/_book-terms.js';
import {createBookSearch} from '../api/_book-search.js';
import {extractAnswer} from '../api/_book-answer.js';

test('book index: retain decimal dimensions and flag fragments and merged tables for review',async()=>{
  for (const prefix of ['', '<!-- page: 4 -->\n']) {
    const limit = prefix ? 1450 : 1200;
    for (const start of [900,limit-1,limit-2,limit-3,limit-4,limit-5,limit-6]) {
      const text='纸'.repeat(start)+'3.5 cm'+'环'.repeat(600);
      const {chunks}=passages(prefix+text,'markdown');
      assert.ok(chunks.some(c=>c.text.includes('3.5 cm')));
      assert.equal(chunks.map(c=>c.text).join(''),text);
      assert.ok(chunks.every(c=>c.reviewOnly && c.text.length<=1450));
    }
  }
  const {chunks}=passages('<table><tr><th colspan="2">折纸</th><th>长度</th></tr>'+
    '<tr><td rowspan="2">星</td><td>蓝</td><td>3.5 cm</td></tr>'+
    '<tr><td>红</td><td>7 cm</td></tr></table>','markdown');
  assert.match(chunks[0].text,/折纸 \|  \| 长度/);
  assert.match(chunks[0].text,/\n \| 红 \| 7 cm/);
  assert.ok(chunks[0].reviewOnly);
  const result=await extractAnswer('折纸',chunks,{}, {env:{}});
  assert.equal(result.items.length,0);
});

test('book index: page markers, estimates, Markdown/HTML tables, formulae and source glyphs',()=>{
  const md = ['# 星星试验册','<!-- page: 7 -->','## 手工组','| 颜色 | 数量 |','| --- | --- |',
    ...Array.from({length:160},()=> '| 蓝色纸星星 | $48$ |'),'第 9 页','### 模型',
    '<table><tr><th>名称</th><th>高度</th></tr><tr><td>月球</td><td>$3.5\\text{cm}$</td></tr></table>'].join('\n');
  const tables = passages(md,'markdown').chunks.filter(r=>r.kind==='table');
  assert.ok(tables.length>=3);
  assert.ok(tables.slice(0,-1).every(r=>r.text.includes('颜色') && r.text.includes('48') && r.start===7 && r.pageKind==='marked'));
  assert.deepEqual(tables.at(-1).section,['星星试验册','手工组','模型']);
  assert.equal(tables.at(-1).start,9);
  assert.match(tables.at(-1).text,/月球 \| 3.5cm/);
  const estimated = passages('彩色'.repeat(2000),'markdown');
  assert.ok(estimated.chunks.at(-1).end>1);
  assert.ok(estimated.chunks.every(r=>r.pageKind==='estimate' && r.text.length<=1500));
  assert.equal(cleanText('皖骨 $\\frac{1}{3}$'),'皖骨 $\\frac{1}{3}$');
  const limits=passages('| 项目 | 尺寸 |\n|---|---|\n| 纸环 | <15 或 >30 |','markdown');
  assert.match(limits.chunks[0].text,/<15 或 >30/);
  assert.throws(()=>passages('{"pages":[]}','mineru'));
});

test('book index: preserve PDF ordinals and corroborate printed labels',()=>{
  const doc = {is_full_document:true,pages:[17,18,76].map((n,i)=>({page_idx:i,blocks:[
    {type:'page_number',content:String(n)},{type:'paragraph_title',content:'第'+(i+1)+'章'},
    {type:'text',content:'月亮研究所'+n}
  ]}))};
  const {chunks} = passages(JSON.stringify(doc),'mineru');
  assert.deepEqual(chunks[1].printed,[18,18]);
  assert.equal(chunks[2].start,3);
  assert.equal(chunks[2].printed,undefined);
  doc.pages[2].page_idx=1;
  assert.throws(()=>passages(JSON.stringify(doc),'mineru'));
});

test('book index: incremental build, ranked multi-book search, OCR expansion, corruption guard',async t=>{
  const root=mkdtempSync(join(tmpdir(),'book-test-'));
  t.after(()=>rmSync(root,{recursive:true,force:true}));
  const make=(book,data)=>{
    const folder = join(root,'新增书籍',book);
    mkdirSync(folder,{recursive:true});
    writeFileSync(join(folder,'merged.md'),data);
  };
  make('纸星甲','# 模型\n## 手绘图\n皖骨骨折是纸星上的错字标签。GardenIII 手绘图由绿色笔绘制。');
  make('纸星乙','# 手绘图\n髌骨骨折是试验模型的标签。Garden III 蓝色手绘图。\n## 蓝色\n手绘图在此。');
  assert.ok(build(root).books.every(book=>!book.reused));
  const read = name=>readFileSync(join(root,'index',name));
  const initial=read('catalog.json');
  assert.ok(build(root).books.every(book=>book.reused));
  assert.deepEqual(read('catalog.json'),initial);
  make('纸星乙','# 手绘图\n髌骨骨折是试验模型的标签。Garden Ⅲ 蓝色手绘图。\n## 蓝色\n手绘图在此。');
  assert.equal(build(root).books.filter(b=>b.reused).length,1);
  const search=createBookSearch(read);
  const matches=await search.search('髌骨骨折');
  assert.equal(matches.length,2);
  assert.ok(matches.some(r=>r.expanded.length && r.text.includes('皖骨骨折')));
  const rows=await search.search('Garden III');
  assert.equal(rows.length,2);
  assert.equal((await search.search('Gardeners')).length,0);
  assert.equal((await search.search('Garden III',rows[0].bookId)).length,1);
  assert.equal((await search.search('橙色西瓜车')).length,0);
  assert.equal((await search.search('手绘图'))[0].title,'纸星乙');
  assert.ok([...terms('GardenIII AO Sanders 3.5 试验 abcdefghijklmnop')].every(w=>shard(w)>=0 && shard(w)<SHARDS));
  const corrupt=createBookSearch(name=>name==='catalog.json' ? read(name) : Buffer.from('invalid'));
  await assert.rejects(corrupt.search('手绘图'));
  assert.throws(()=>outsideRepo(process.cwd()),/Git/);
});

test('existing book format: field scoring, chapter caps, filters before truncation, exact and fuzzy marks',async t=>{
  const root=mkdtempSync(join(tmpdir(),'book-filters-'));
  t.after(()=>rmSync(root,{recursive:true,force:true}));
  const make=(name,volume,lines)=>{
    const folder=join(root,'新增书籍',name+volume);
    mkdirSync(folder,{recursive:true});
    writeFileSync(join(folder,'merged.md'),lines.join('\n'));
    writeFileSync(join(folder,'book.json'),JSON.stringify({title:name,volume}));
  };
  const many=Array.from({length:40},(_,i)=>['## 折纸第'+i+'节','折纸青蛙'+i+'号。']).flat();
  make('手作册','上卷',['# 甲辑',...many,'## 藏品','折纸青蛙末页。']);
  make('手作册','下卷',['# 乙辑','## 模型','折纸青蛙黄色。']);
  make('折纸手册','甲卷',['# 笔记','折纸青蛙蓝色。']);
  make('试验册','表格',['# 工具','## 形状',
    ...Array.from({length:5},(_,i)=>'| 图样 |\n|---|\n| 纸鹤'+i+'号 |\n'),
    '## 皖骨骨折标签','🌐皖 骨骨折与髌骨骨折。ＧａｒｄｅｎⅢ、Gardeners、术语手术指征。']);
  build(root);
  const db=createBookSearch(name=>readFileSync(join(root,'index',name)));
  const books=await db.list();
  const ids=books.filter(b=>b.title==='手作册').map(b=>b.id);
  const upper=books.find(b=>b.volume==='上卷').id;
  const all=await db.search('折纸');
  assert.ok(all.findIndex(r=>r.title==='折纸手册')<all.findIndex(r=>r.volume==='下卷'));
  assert.ok(all.findIndex(r=>r.volume==='上卷')<all.findIndex(r=>r.volume==='下卷'));
  assert.deepEqual(all.find(r=>r.title==='折纸手册').marks.title,[[0,2,false]]);
  const filtered=await db.search('折纸','',{bookIds:ids});
  assert.deepEqual(new Set(filtered.map(r=>r.bookId)),new Set(ids));
  assert.deepEqual(await db.search('折纸',upper,{bookIds:ids.filter(id=>id!==upper)}),[]);
  const last=await db.search('折纸',upper,{chapter:'甲辑 › 藏品'});
  assert.equal(last.length,1);
  assert.deepEqual(last[0].section,['甲辑','藏品']);
  assert.equal((await db.search('折纸','',{chapter:'藏'})).length,1);
  assert.equal((await db.search('折纸','',{chapter:'没有这一章'})).length,0);
  assert.equal((await db.search('纸鹤')).length,2);
  const [row]=await db.search('髌骨骨折');
  assert.ok(row.expanded.length);
  const marked=(field,source)=>row.marks[field].map(([start,end,fuzzy])=>[source.slice(start,end),fuzzy]);
  assert.ok(marked('text',row.text).some(([s,f])=>s.includes('皖 骨') && f));
  assert.ok(marked('text',row.text).some(([s,f])=>s.includes('髌骨骨折') && !f));
  assert.ok(marked('section',row.section.join(' › ')).some(([s,f])=>s.includes('皖骨') && f));
  const [en]=await db.search('Garden III');
  assert.equal(en.marks.text.map(([a,b])=>en.text.slice(a,b)).join(''),'ＧａｒｄｅｎⅢ');
  const [alias]=await db.search('手术适应症');
  assert.equal(alias.marks.text.map(([a,b])=>alias.text.slice(a,b)).join(''),'手术指征');
});

test('short queries: synonyms, title plus content, explicit chapter limits and paged filtering',async t=>{
  const root=mkdtempSync(join(tmpdir(),'book-short-'));
  t.after(()=>rmSync(root,{recursive:true,force:true}));
  const folder=join(root,'新增书籍','纸星图册');
  mkdirSync(folder,{recursive:true});
  const labels=['手术指征','手术适应症','指征'];
  const chapters=['第一章 图形','Chapter II Models'];
  writeFileSync(join(folder,'merged.md'),[
    ...labels.flatMap((s,i)=>['# 术语'+i,'腕管综合征的'+s+'。']),
    '# 图签','髌骨骨折标签。',
    '# 干扰项','腕管的相应证据。',
    ...chapters.flatMap(s=>['# '+s,...['一','二','三','四'].flatMap(n=>['## '+n+'、步骤','纸鹤模型'+n+'。'])]),
    ...Array.from({length:420},(_,i)=>['# Box 第'+i+'节','风筝标签'+i+'。']).flat(),
    '# XYZ','风筝标签末页。'
  ].join('\n'));
  build(root);
  const read=name=>readFileSync(join(root,'index',name));
  const [book]=JSON.parse(read('catalog.json')).books;
  const parts=new Set(book.parts.map(hash=>hash+'.gz'));
  let reads=0;
  const db=createBookSearch(name=>{if (parts.has(name)) reads++; return read(name);});
  const matches=await db.search('腕管指征');
  assert.equal(matches.length,3);
  for (const row of matches) {
    assert.deepEqual(row.expanded,[]);
    assert.deepEqual(row.marks.text.map(([a,b])=>row.text.slice(a,b)),['腕管',row.text.includes('适应症')?'适应症':'指征']);
  }
  assert.equal((await db.search('腕管适应证')).length,3);
  assert.deepEqual(await db.search('纸星'),[]);
  const combined=await db.search('纸星 髌骨骨折');
  assert.equal(combined.length,1);
  assert.deepEqual(combined[0].marks.title,[[0,2,false]]);
  const capped=await db.search('纸鹤');
  for (const s of chapters) assert.equal(capped.filter(r=>r.section[0]===s).length,2);
  reads=0;
  assert.equal((await db.search('风筝','',{chapter:'box'})).length,10);
  assert.ok(parts.size>=3 && reads<parts.size-1);
  assert.equal((await db.search('风筝','',{chapter:'XYZ'})).length,1);
});

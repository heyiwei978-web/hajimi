import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mkdirSync,mkdtempSync,readFileSync,readdirSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {gunzipSync} from 'node:zlib';
import {build} from '../scripts/build-book-index.mjs';
import {buildFigures} from '../scripts/build-book-figures.mjs';
import {createBookSearch} from '../api/_book-search.js';

const webp='UklGRiIAAABXRUJQVlA4IBYAAAAwAQCdASoBAAEADsD+JaQAA3AAAAAA';
const image=(...lines)=>({type:'image',image_source:'private-path',captions:lines.map(content=>({content}))});
const title={type:'paragraph_title',content:'手工试验'};
const text=content=>({type:'text',content});
const read=(root,name)=>readFileSync(join(root,'index',name));
const catalog=root=>JSON.parse(read(root,'catalog.json'));
const unpack=(root,hash)=>JSON.parse(gunzipSync(read(root,hash+'.gz')));

function fixture(t,...books) {
  const root=mkdtempSync(join(tmpdir(),'book-figures-'));
  t.after(()=>rmSync(root,{recursive:true,force:true}));
  const encoded=join(root,'encoded'),out=join(root,'output');
  const entries=books.map((pages,i)=>{
    const volume=String(i);
    mkdirSync(join(root,volume));
    const source=join(volume,'structured_content.json');
    writeFileSync(join(root,source),JSON.stringify({is_full_document:true,pages:pages.map((blocks,page_idx)=>({page_idx,blocks}))}));
    return {title:'纸艺册',volume,source};
  });
  writeFileSync(join(root,'books.json'),JSON.stringify(entries));
  const report=build(root);
  for (const [i,book] of report.books.entries()) {
    const folder=join(encoded,book.id);
    mkdirSync(folder,{recursive:true});
    books[i].forEach((blocks,p)=>blocks.filter(block=>block.image_source).forEach((_,ordinal)=>{
      writeFileSync(join(folder,(p+1)+'-'+ordinal+'.webp'),Buffer.from(webp,'base64'));
    }));
  }
  return {root,encoded,out,create:()=>buildFigures(root,encoded,out)};
}

test('book figures: immutable text and postings, unique references first, page labels and isolated volumes',async t=>{
  const {root,out,create}=fixture(t,[
    [title,text('折纸蓝鹤见图 １—１、图1-1、图3-4，另见图5-6。'),image()],
    [title,image('图1-1 蓝色纸鹤'),image('图3-4 重复编号')],
    [title,image('图1-10 另一只纸鹤'),{...image('三色','图 3-4 重复编号'),type:'chart'}],
    [title,text('花纹和背景'),image('images/private-path')],
    [image()]
  ],[[title,image('图5-6 仅见于另卷')]]);
  const original=catalog(root);
  const {total}=create();
  const next=catalog(out);
  assert.deepEqual(catalog(root),original);
  assert.deepEqual(next.shards,original.shards);
  for (const hash of original.shards) assert.deepEqual(read(out,hash+'.gz'),read(root,hash+'.gz'));
  assert.equal(total.figures,8);
  assert.equal(total.packs,2);
  assert.equal(total.unlinked,0);
  assert.equal(total.nearby,1);
  assert.equal(total.maxDistance,1);
  assert.equal(total.changedObjects,4);
  assert.equal(total.objects+1,readdirSync(join(out,'index')).length);
  for (const [i,b] of next.books.entries()) {
    const rows=unpack(out,b.parts[0]);
    assert.deepEqual(rows.map(({figures,...rest})=>rest),unpack(root,original.books[i].parts[0]));
    assert.doesNotMatch(JSON.stringify(rows.map(r=>r.figures)),/private-path|images\/|data:image/);
    const data=read(out,b.figures[0]+'.gz');
    assert.equal(createHash('sha256').update(data).digest('hex'),b.figures[0]);
    const pack=unpack(out,b.figures[0]);
    assert.equal(pack.bookId,b.id);
    for (const row of rows) {
      for (const f of row.figures) {
        assert.equal(f.part,b.figures[0]);
        assert.deepEqual(pack.images[f.slot],{page:f.page,webp});
      }
    }
  }
  const rows=unpack(out,next.books[0].parts[0]);
  assert.deepEqual(rows[0].figures.map(f=>[f.match,f.page,f.slot]),[['reference',2,1],['page',1,0]]);
  assert.deepEqual(rows[2].figures.map(f=>f.match),['reference','page']);
  assert.equal(rows.at(-1).figures.at(-1).match,'nearby');
  assert.equal(rows.at(-1).figures.at(-1).page,5);
  const db=createBookSearch(name=>read(out,name));
  assert.deepEqual((await db.search('折纸蓝鹤'))[0].figures,rows[0].figures);
  assert.throws(create,/新的输出目录/);
});

test('book figures: pack slots restart at 256 while text preserves original block boundaries',t=>{
  const {root,out,create}=fixture(t,Array.from({length:257},(_,i)=>[title,image('图1-'+i+' '+'星'.repeat(260))]));
  const {total}=create();
  const b=catalog(out).books[0];
  assert.equal(total.packs,2);
  assert.equal(b.parts.length,2);
  assert.equal(unpack(out,b.figures[0]).images.length,256);
  assert.equal(unpack(out,b.figures[1]).images.length,1);
  for (const [i,hash] of b.parts.entries()) {
    const rows=unpack(out,hash);
    assert.deepEqual(rows.map(({figures,...rest})=>rest),unpack(root,catalog(root).books[0].parts[i]));
    for (const row of rows) {
      assert.equal(row.figures.length,1);
      assert.equal(row.figures[0].caption.length,240);
      assert.equal(row.figures[0].slot,(row.start-1)%256);
      assert.equal(row.figures[0].part,b.figures[row.start===257 ? 1 : 0]);
    }
  }
});

test('book figures: skip truncated figure identifiers and normalize spacing between digits',t=>{
  const {out,create}=fixture(t,[
    [title,text('图1-2AB、图1-2A1、图1-2-A、图1. 2。')],
    [title,image('图1 纸星'),image('图1-2 折纸'),image('图1.2 蓝纸')]
  ]);
  create();
  const [row]=unpack(out,catalog(out).books[0].parts[0]);
  assert.deepEqual(row.figures.map(f=>f.caption),['图1.2 蓝纸']);
});

test('book figures: reject repositories, bad images, changed sources and damaged original shards',t=>{
  const make=()=>fixture(t,[[title,image('图1-1 纸星')]]);
  const {root,encoded,create}=make();
  assert.throws(()=>buildFigures(root,encoded,process.cwd()),/Git/);
  writeFileSync(join(encoded,catalog(root).books[0].id,'1-0.webp'),'invalid');
  assert.throws(create,/WebP/);
  const empty=make();
  const header=Buffer.from(webp,'base64').subarray(0,20);
  header.writeUInt32LE(12,4);
  header.writeUInt32LE(0,16);
  writeFileSync(join(empty.encoded,catalog(empty.root).books[0].id,'1-0.webp'),header);
  assert.throws(empty.create,/WebP/);
  const changed=make();
  writeFileSync(join(changed.root,'0','structured_content.json'),'{}');
  assert.throws(changed.create,/书源已变化/);
  const damaged=make();
  writeFileSync(join(damaged.root,'index',catalog(damaged.root).shards[0]+'.gz'),'damaged');
  assert.throws(damaged.create,/校验失败/);
});

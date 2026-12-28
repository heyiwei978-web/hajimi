import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,readdirSync} from 'node:fs';
import {createHash} from 'node:crypto';

const directory=new URL('../content/fracture-atlas/upper-limb/',import.meta.url);
const {cards,sections,matrix}=JSON.parse(readFileSync(new URL('catalog.json',directory),'utf8'));

test('upper limb atlas registers unique teaching cards, thumbnails and all numbered entries',()=>{
  const keys=new Set(cards.map(c=>c.key));
  for(const field of ['id','key','sha','thumbSha'])assert.equal(new Set(cards.map(c=>c[field])).size,cards.length,field);
  for(const n of [1,2,3,11,12,13,15,...Array.from({length:58},(_,i)=>22+i)])assert.ok(cards.some(c=>c.n===n),'entry '+n);
  for(const c of cards){
    assert.match(c.id,/^U\d{3}-\d{2,3}$/);
    assert.equal(Number(c.id.slice(1,4)),c.n);
    assert.ok(sections[c.region]&&c.title&&c.note&&c.morph&&c.ind&&c.cite&&c.view,c.id);
    assert.equal(c.review,'pending',c.id);
    assert.equal(c.file,c.id+'-'+c.key+'.jpg');
    assert.equal(c.width,1400);
    assert.ok(c.height>c.width);
  }
  assert.equal(new Set(matrix.map(m=>JSON.stringify([m.n,m.system,m.type]))).size,matrix.length);
  assert.ok(matrix.some(m=>m.keys.length));
  for(const m of matrix){
    assert.ok(m.type&&m.detail&&m.ind&&m.pages&&m.system);
    assert.ok(m.keys.every(k=>keys.has(k)));
  }
  for(const r of [...cards,...matrix])assert.ok(r.refs.length&&r.refs.every(s=>new URL(s).protocol==='https:'));
});

test('upper teaching images and thumbnails match their full digests without untracked files',()=>{
  for(const folder of ['cards','thumbs']){
    const isThumb=folder==='thumbs';
    const prefix=new URL(folder+'/',directory);
    const files=cards.map(c=>isThumb?c.id+'.jpg':c.file);
    assert.deepEqual(readdirSync(prefix).sort(),[...files].sort());
    cards.forEach((c,i)=>{
      const data=readFileSync(new URL(files[i],prefix));
      assert.equal(data.readUIntBE(0,3),0xffd8ff);
      assert.equal(createHash('sha256').update(data).digest('hex'),isThumb?c.thumbSha:c.sha,c.id);
    });
  }
});

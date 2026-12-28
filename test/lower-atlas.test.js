import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,readdirSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {PATELLA_CARDS} from '../scripts/public-assets.mjs';

const source=new URL('../content/fracture-atlas/lower-limb/',import.meta.url);
const {cards,sections,matrix}=JSON.parse(readFileSync(new URL('catalog.json',source),'utf8'));
const digest=path=>createHash('sha256').update(readFileSync(new URL(path,source))).digest('hex');

test('lower atlas distinguishes the original patella series and has no orphan assets',()=>{
  const originals=cards.filter(c=>/^P\d\d$/.test(c.id));
  assert.deepEqual(originals.map(c=>c.file).sort(),[...PATELLA_CARDS].sort());
  for(const row of originals){
    assert.equal(row.review,'approved');
    assert.equal(digest('../patella/'+row.file),row.sha);
  }
  const added=cards.filter(c=>!originals.includes(c));
  assert.deepEqual(readdirSync(new URL('cards/',source)).sort(),added.map(c=>c.file).sort());
  assert.deepEqual(readdirSync(new URL('thumbs/',source)).sort(),cards.map(c=>c.id+'.jpg').sort());
  for(const c of added){
    assert.equal(digest('cards/'+c.file),c.sha,c.id);
    assert.equal(c.review,'pending',c.id);
  }
  for(const c of cards)assert.equal(digest('thumbs/'+c.id+'.jpg'),c.thumbSha,c.id);
});

test('lower atlas contains the complete regional index and unambiguous references',()=>{
  for(const field of ['key','id','sha'])assert.equal(new Set(cards.map(c=>c[field])).size,cards.length);
  for(let n=103;n<=145;n++)assert.ok(cards.some(c=>c.n===n),'entry '+n);
  assert.ok(cards.every(c=>sections[c.region]&&c.title&&c.morph&&c.ind&&c.note&&c.cite));
  const keys=new Set(cards.map(c=>c.key));
  assert.ok(matrix.length);
  assert.equal(new Set(matrix.map(c=>JSON.stringify([c.n,c.system,c.type]))).size,matrix.length);
  for(const m of matrix){
    assert.ok(m.system&&m.type&&m.detail&&m.ind&&m.pages);
    assert.ok(m.keys.every(k=>keys.has(k)));
  }
  for(const row of [...cards,...matrix]){
    for(const url of row.refs)assert.equal(new URL(url).protocol,'https:');
  }
});

import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,readdirSync,readFileSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {atlasImageUrl,listAtlasAssets,normalizeAtlasAssetBaseUrl} from '../scripts/atlas-assets.mjs';
import {publishLimbAtlas} from '../scripts/lower-atlas.mjs';
import {publishPatellaCards} from '../scripts/build-home.mjs';
import {PATELLA_CARDS} from '../scripts/public-assets.mjs';

const BASE='https://assets.example.test/atlas';
const tempDir=()=>pathToFileURL(mkdtempSync(join(tmpdir(),'hajimi-atlas-'))+'/');

test('ATLAS_ASSET_BASE_URL switch: empty is local, https absolute only',()=>{
  assert.equal(normalizeAtlasAssetBaseUrl(undefined),null);
  assert.equal(normalizeAtlasAssetBaseUrl(''),null);
  assert.equal(normalizeAtlasAssetBaseUrl('  '),null);
  assert.equal(normalizeAtlasAssetBaseUrl(BASE+'/'),BASE);
  assert.throws(()=>normalizeAtlasAssetBaseUrl('/assets'),/https absolute URL/);
  assert.throws(()=>normalizeAtlasAssetBaseUrl('http://assets.example.test/atlas'),/https absolute URL/);
  assert.throws(()=>normalizeAtlasAssetBaseUrl(BASE+'?v=1'),/https absolute URL/);
  assert.equal(atlasImageUrl(null,'leg-L108-03-abc.jpg'),'/assets/leg-L108-03-abc.jpg');
  assert.equal(atlasImageUrl(BASE,'leg-L108-03-abc.jpg'),BASE+'/leg-L108-03-abc.jpg');
});

test('atlas inventory covers every published image exactly once',()=>{
  const assets=listAtlasAssets();
  assert.equal(new Set(assets.map(a=>a.key)).size,assets.length);
  assert.ok(assets.every(a=>a.key==='atlas/'+a.name && a.name.endsWith('.jpg')));
  assert.equal(assets.filter(a=>a.name.startsWith('patella-')).length,PATELLA_CARDS.length);
  assert.ok(assets.some(a=>a.name.startsWith('leg-')) && assets.some(a=>a.name.startsWith('arm-')));
});

test('external mode: limb atlas index points at R2 and dist gets no jpgs',()=>{
  const directory=tempDir();
  writeFileSync(new URL('classification.html',directory),
    '<meta name="lower-atlas-index" content="">');
  publishLimbAtlas(directory,'lower',{assetBaseUrl:BASE});
  const files=readdirSync(new URL('assets/',directory));
  assert.deepEqual(files.filter(f=>f.endsWith('.jpg')),[]);
  const index=files.find(f=>/^lower-atlas-[a-f0-9]{12}\.json$/.test(f));
  assert.ok(index);
  const {cards}=JSON.parse(readFileSync(new URL('assets/'+index,directory),'utf8'));
  assert.ok(cards.length);
  for(const card of cards){
    assert.ok(card.src.startsWith(BASE+'/'),card.id+' src');
    assert.ok(card.thumb.startsWith(BASE+'/'),card.id+' thumb');
  }
  assert.ok(cards.some(c=>c.src.startsWith(BASE+'/patella-')));
  const html=readFileSync(new URL('classification.html',directory),'utf8');
  assert.ok(html.includes('name="lower-atlas-index" content="/assets/'+index+'"'));
});

test('external mode: patella data-src points at R2 and dist gets no jpgs',()=>{
  const directory=tempDir();
  const options=PATELLA_CARDS.map(file=>'<option data-card="'+file.slice(0,2)+'"></option>').join('');
  writeFileSync(new URL('classification.html',directory),options);
  publishPatellaCards(directory,{assetBaseUrl:BASE});
  assert.deepEqual(readdirSync(new URL('assets/',directory)).filter(f=>f.endsWith('.jpg')),[]);
  const html=readFileSync(new URL('classification.html',directory),'utf8');
  const sources=[...html.matchAll(/data-src="([^"]+)"/g)].map(m=>m[1]);
  assert.equal(sources.length,PATELLA_CARDS.length);
  assert.ok(sources.every(src=>new RegExp('^'+BASE.replaceAll('.','\\.')+'/patella-\\d\\d-[a-f0-9]{12}\\.jpg$').test(src)));
});

test('local mode unchanged: patella cards copied into dist/assets',()=>{
  const directory=tempDir();
  const options=PATELLA_CARDS.map(file=>'<option data-card="'+file.slice(0,2)+'"></option>').join('');
  writeFileSync(new URL('classification.html',directory),options);
  publishPatellaCards(directory);
  assert.equal(readdirSync(new URL('assets/',directory)).filter(f=>f.endsWith('.jpg')).length,
    PATELLA_CARDS.length);
  const html=readFileSync(new URL('classification.html',directory),'utf8');
  assert.ok(html.includes('data-src="/assets/patella-01-'));
});

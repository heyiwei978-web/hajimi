import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {existsSync, readFileSync} from 'node:fs';
import {createAnatomyModelHandler} from '../api/anatomy-model.js';
import {reorder} from '../js/anatomy-transport.mjs';
import {checkedBytes, openBundle, studyLookup} from '../js/anatomy-body.mjs';
import {searchGuides, regionalIndex, regionalJoints, publishRegional, regionalCatalog, companionIndex, checkCrossings} from '../scripts/anatomy-body.mjs';

const payload = Buffer.from('regional anatomy transport fixture');
const sha256 = createHash('sha256').update(payload).digest('hex');
const entry = {sha256, bytes: payload.length, key: 'anatomy/v1/' + sha256 + '.glb.pack.gz'};

function response() {
  return {headers: {}, setHeader(name, value) { this.headers[name] = value; },
    status(code) { this.code = code; return this; },
    json(data) { this.data = data; }, end(data) { this.data = data; }};
}

test('regional model URL is fixed, hash-scoped and read-only, and forwards no credentials', async () => {
  const calls = [];
  const handler = createAnatomyModelHandler({objects:[entry], request: async (url, options) => {
    calls.push([url,options]);
    return new Response(payload);
  }});
  for (const [method, query, code] of [
    ['POST',{sha:sha256},405], ['PUT',{sha:sha256},405], ['DELETE',{sha:sha256},405],
    ['GET',{sha:'a'.repeat(64)},404], ['GET',{sha:[sha256]},404],
    ['GET',{sha:'../../example'},404], ['GET',{sha:sha256, q:'redirect'},404],
    ['GET',{sha:sha256},200], ['HEAD',{sha:sha256},200]
  ]) {
    const res = response();
    await handler({method, query, headers:{cookie:'no-forward', authorization:'no-forward'}},res);
    assert.equal(res.code,code);
    if (code === 200) {
      assert.equal(res.headers['Content-Type'],'application/octet-stream');
      assert.deepEqual(res.data, method === 'GET' ? payload : undefined);
      assert.match(res.headers['Cache-Control'],/immutable/);
    }
  }
  assert.equal(calls.length,2);
  for (const [url,options] of calls) {
    assert.equal(url,'https://assets.wdyxzl.icu/' + entry.key);
    assert.equal(options.redirect,'error');
    assert.deepEqual(options.headers,{'Accept-Encoding':'identity'});
  }
});

test('missing, redirected, truncated, overlong or substituted R2 objects fail closed', async () => {
  for (const result of [
    new Response(null,{status:404}), new Response(null,{status:302}),
    new Response(payload.subarray(1)), new Response(Buffer.concat([payload,payload])),
    new Response(Buffer.alloc(payload.length)), new Response(payload,{headers:{'Content-Encoding':'gzip'}})
  ]) {
    const handler = createAnatomyModelHandler({objects:[entry], request:async () => result});
    const res = response();
    await handler({method:'GET',query:{sha:sha256},headers:{}},res);
    assert.equal(res.code,result.status === 404 ? 404 : 502);
    assert.equal(res.data,undefined);
    assert.equal(res.headers['Cache-Control'],'no-store');
  }
});

test('local review bundle is data-only, byte-counted, SHA-256 verified and never uploaded', async () => {
  const header = Buffer.from(JSON.stringify([[sha256,payload.length]]));
  const prefix = Buffer.alloc(8);
  prefix.write('ABA1');
  prefix.writeUInt32LE(header.length,4);
  const signal = new AbortController().signal;
  const unpack = buf => openBundle(new Blob([prefix,header,buf]),[entry]);
  const bytes = await checkedBytes(entry,signal,await unpack(payload));
  assert.deepEqual(Buffer.from(bytes),payload);
  await assert.rejects(unpack(payload.subarray(1)));
  await assert.rejects(unpack(Buffer.concat([payload,payload])));
  const swapped = await unpack(Buffer.alloc(payload.length));
  await assert.rejects(checkedBytes(entry,signal,swapped),/Unverified/);
  await assert.rejects(openBundle(new Blob([prefix,header,payload]),[{...entry,sha256:'a'.repeat(64)}]));
});

const file = new URL('../content/anatomy/body/manifest.json',import.meta.url);
const reference = JSON.parse(readFileSync(new URL('../content/anatomy/manifest.json',import.meta.url)));
test('the optional BP3D expansion publishes labels and a controller, never the regional model bytes', () => {
  const emitted = [];
  const result = publishRegional((file, data) => {
    assert.equal(typeof data,'string');
    emitted.push(file);
    return file;
  },reference);
  if (!existsSync(file)) {
    assert.equal(result,null);
    assert.deepEqual(emitted,[]);
    return;
  }
  assert.deepEqual(emitted,['body-catalog.json','body-study.js',
    ...(existsSync(new URL('crossings.json',file)) ? ['body-crossings.json'] : [])]);
  const manifest = JSON.parse(readFileSync(file));
  const {parts,packs} = regionalIndex(manifest,reference);
  assert.ok(parts.length >= 257);
  assert.ok(parts.every(p => p.zh && p.en && p.elements.length));
  assert.ok(packs.every(p => p.bytes <= 3800000));
  assert.equal(packs.some(p => p.version === 'source'),true);
  for (const bad of [
    x => { x.parts[0].review='approved'; }, x => { x.parts[0].side='right'; x.parts[0].zh='左'; },
    x => { x.models[0].key='unknown'; }, x => { x.models[0].triangles++; },
    x => { x.models.pop(); }, x => { x.parts[0].zh=''; }, x => { x.parts[0].sources=[]; }
  ]) {
    const copy = structuredClone(manifest);
    bad(copy);
    assert.throws(() => regionalIndex(copy,reference));
  }
});

const groupFile = new URL('../content/anatomy/body/joints.json',import.meta.url);
test('joint membership keeps both sides and their source bones separate without introducing motion', () => {
  if (!existsSync(groupFile) || !existsSync(file)) return;
  const data = JSON.parse(readFileSync(groupFile));
  const {parts} = JSON.parse(readFileSync(file));
  const upper = parts.some(p => p.stage === 'upper');
  const groups = regionalJoints(data,parts);
  assert.equal(groups.length,upper ? 8 : 2);
  for (const g of groups) {
    const right = groups.find(h => h.id === g.id.split('-')[0] + '-right');
    assert.equal(right.proximal.length,g.proximal.length);
    assert.equal(right.distal.length,g.distal.length);
    assert.equal(right.context.length,g.context.length);
    assert.ok(!('axis' in g));
    assert.ok(!('pivot' in g));
  }
  for (const mutate of [
    g => { g[0].axis = [0,1,0]; },
    g => { g[0].proximal = g[1].proximal; },
    g => { g[0].context = g[0].distal; },
    g => { g[0].distal = ['FMA0']; },
    g => { g[0].review = 'approved'; },
    g => { g.shift(); }
  ]) {
    const copy = structuredClone(data);
    mutate(copy.groups);
    assert.throws(() => regionalJoints(copy,parts));
  }
});

test('only explicitly marked comparison vein records can carry bounded display-only offsets', () => {
  if (!existsSync(file)) return;
  const full = JSON.parse(readFileSync(file));
  const parts = full.parts.filter(p => p.routeShiftMm != null);
  for (const p of parts) {
    assert.equal(p.layer,'vessel');
    assert.equal(p.vein,true);
    assert.equal(p.review,'pending');
    assert.ok(p.routeShiftMm > 0 && p.routeShiftMm <= 1.5);
    assert.equal(p.triangles,p.displayTriangles);
    const packs = full.models.filter(m => m.parts.includes(p.id));
    assert.deepEqual(packs.map(p => p.version).sort(),['display','source']);
    assert.notEqual(packs[0].glbSha256,packs[1].glbSha256);
  }
  for (const [field, value] of [['routeShiftMm',1.51],['routeShiftMm',-1],['vein',false]]) {
    const broken = structuredClone(full);
    const entry = broken.parts.find(p => p.routeShiftMm) || broken.parts.find(p => p.vein);
    entry.routeShiftMm = .1;
    entry[field] = value;
    assert.throws(() => regionalIndex(broken,reference));
  }
});

test('regional 32-bit triangle deltas round trip at width boundaries and nonzero offsets', () => {
  const vertices = new Float32Array([-0,1.75,-2,1,1e-35,-1,0,2,0]);
  const tri = new Uint32Array([0,65534,65535,65536,730014,12,2,1,730013,0xffffffff,0x80000000,17]);
  const meta = Buffer.from(JSON.stringify({
    accessors: [{bufferView:0,type:'VEC3',componentType:5126,count:3},
      {bufferView:1,type:'SCALAR',componentType:5125,count:tri.length}],
    bufferViews: [{byteOffset:0,byteLength:vertices.byteLength},
      {byteOffset:vertices.byteLength,byteLength:tri.byteLength}]
  }));
  const n = (meta.length+3)&~3;
  const packet = Buffer.alloc(28+n+vertices.byteLength+tri.byteLength,32);
  packet.writeUInt32LE(n,12);
  meta.copy(packet,20);
  Buffer.from(vertices.buffer).copy(packet,28+n);
  Buffer.from(tri.buffer).copy(packet,28+n+vertices.byteLength);
  const input = Buffer.concat([Buffer.alloc(11),packet,Buffer.alloc(13)]).subarray(11,11+packet.length);
  for (const locality of [false,true]) {
    const out = reorder(input,false,locality);
    assert.notDeepEqual(Buffer.from(out),packet);
    assert.deepEqual(Buffer.from(reorder(out,true,locality)),packet);
  }
  assert.throws(() => reorder(packet.subarray(0,packet.length-4),false));
});

test('optional 3.0 companion keeps its source digest and identity space separate from 4.0', () => {
  if (!existsSync(file)) return;
  const companion = new URL('./comparison/manifest.json',file);
  const {index,models} = regionalCatalog(reference);
  const primary = JSON.parse(readFileSync(file));
  assert.equal(index.packs.length,models.length);
  assert.equal(index.parts.filter(p => p.stage !== 'comparison').length,primary.parts.length);
  assert.deepEqual(index.packs.slice(0,primary.models.length).map(p => p.sha256),primary.models.map(p => p.sha256));
  if (!existsSync(companion)) {
    assert.equal(index.parts.length,primary.parts.length);
    return;
  }
  const limb = JSON.parse(readFileSync(new URL('../context/limb.json',file)));
  const other = JSON.parse(readFileSync(companion));
  const study = companionIndex(other,reference,limb);
  assert.equal(index.parts.length,primary.parts.length+study.parts.length);
  assert.ok(study.parts.every(p => p.id === 'BP3-'+p.elements[0] && p.stage === 'comparison'));
  assert.ok(study.packs.every(p => p.parts.every(id => id.startsWith('BP3-'))));
  assert.ok(primary.models.every(m => m.parts.every(k => !k.startsWith('BP3-'))));
  assert.equal(new Set(models.map(m => m.key)).size,models.length);
  const lobes = study.parts.filter(p => p.region === 'lungs3' && p.en.includes('lobe'));
  assert.equal(lobes.filter(p => p.side === 'right').length,3);
  assert.equal(lobes.filter(p => p.side === 'left').length,2);
  for (const mutate of [
    x => { x.parts[0].id = x.parts[0].representation; },
    x => { x.parts[0].stage = 'trunk'; },
    x => { x.source = reference.source; },
    x => { x.inputs['BodyParts3D_3.0_obj_95.zip'] = '0'.repeat(64); },
    x => { x.parts[0].sources[0].file = 'invalid.obj'; },
    x => { x.models[0].parts[0] = primary.parts[0].id; }
  ]) {
    const copy = structuredClone(other);
    mutate(copy);
    assert.throws(() => companionIndex(copy,reference,limb));
  }
});

test('the anatomical body outline and cranial layers are separately addressed and versioned', () => {
  if (!existsSync(file)) return;
  const data = JSON.parse(readFileSync(file));
  const primary = regionalIndex(data,reference);
  if (!primary.parts.some(p => p.stage === 'surface')) return;
  const shell = primary.parts.find(p => p.id === 'FMA7163');
  assert.equal(shell.layer,'skin');
  assert.deepEqual(shell.elements,['FJ2810']);
  assert.ok(primary.packs.filter(p => p.layer === 'skin').every(p => p.parts.length === 1));
  if (!primary.parts.some(p => p.stage === 'neuro')) return;
  const groups = new Map(primary.parts.map(p => [p.id,p]));
  assert.equal(groups.get('FMA61974').side,'unspecified');
  assert.deepEqual(groups.get('FMA61974').elements,['FJ1825']);
  assert.deepEqual(groups.get('FMA72940').elements,['FJ1778']);
  assert.equal(groups.get('FMA78467').layer,'organ');
  assert.deepEqual(groups.get('FMA78467').elements,['FJ1738']);
  assert.equal(groups.has('FMA73461'),false);
  assert.equal(groups.has('FMA73462'),false);
  for (const pack of primary.packs) {
    assert.equal(new Set(pack.parts.map(id => groups.get(id).stage)).size,1);
  }
  const copy = structuredClone(data);
  copy.parts[0].side = 'unspecified';
  assert.throws(() => regionalIndex(copy,reference));
});

test('paired pelvic floor surfaces use their own packs and preserve the default pelvic surfaces', () => {
  if (!existsSync(file)) return;
  const primary = regionalIndex(JSON.parse(readFileSync(file)), reference);
  const extra = primary.parts.filter(p => p.stage === 'pelvic');
  if (!extra.length) return;
  assert.deepEqual(extra.find(p => p.id === 'FMA46442').elements, ['FJ2552','FJ2553']);
  const muscles = extra.filter(p => p.layer === 'muscle');
  assert.equal(muscles.length,8);
  for (const side of ['left','right']) {
    assert.equal(muscles.filter(p => p.side === side).length,4);
  }
  assert.ok(muscles.every(p => p.elements.length === 1 && p.volumeRatio >= .9 &&
    !p.shapeFlags.length && p.depth === 'deep' && p.region === 'floor'));
  const pelvic = new Set(primary.parts.filter(p => p.region === 'pelvis').map(p => p.id));
  const initial = primary.packs.filter(p => p.parts.some(id => pelvic.has(id)));
  assert.equal(pelvic.size,15);
  assert.equal(initial.length,5);
  assert.ok(initial.every(p => p.parts.every(k => pelvic.has(k))));
  assert.equal(initial.reduce((n,p) => n + p.bytes,0),143534);
  assert.deepEqual(new Set(initial.map(p => p.layer)),new Set(['bone','vessel']));
});

test('one-sided regional entries retain their source caveats in the browser catalog', () => {
  const notes = new URL('lateral-notes.tsv', file);
  if (!existsSync(file) || !existsSync(notes)) return;
  let data;
  publishRegional((name, value) => {
    if (name === 'body-catalog.json') data = JSON.parse(value);
    return name;
  },reference);
  const all = new Map(data.parts.map(p => [p.id,p]));
  const rows = readFileSync(notes,'utf8').trimEnd().split(/\r?\n/).slice(1);
  for (const row of rows) {
    const [id] = row.split('\t');
    const part = all.get(id);
    if (!part && !all.has('FMA46442')) continue;
    assert.ok(part?.reviewNote?.trim(),id);
    assert.ok(['left','right'].includes(part.side));
  }
});

test('contact navigation is tied to its object inventory and cannot cross subjects or exceed bounds', async () => {
  const {crossingFrame,crossingGroup} = await import('../js/anatomy-body.mjs');
  const bounds = [[0,0,0],[.4,.4,.4]];
  const a = {id:'FMA1',stage:'upper',layer:'vessel',vein:true,bounds};
  const b = {id:'FMA2',stage:'upper',layer:'vessel',bounds};
  const index = {parts:[a,b],packs:[{sha256}]};
  const box = [5,120,130,140,150,160,170];
  const row = [a.id,b.id,3,8,5,[box]];
  const data = {version:1,index:createHash('sha256').update(JSON.stringify([sha256])).digest('hex'),pairs:[row]};
  const byId = new Map(index.parts.map(p => [p.id,p]));
  assert.equal(checkCrossings(data,index),data);
  assert.equal(crossingGroup(row,byId),'4.0 动脉与静脉');
  const withSample = suffix => ({...data,version:2,pairs:[row.with(5,[[...box,...suffix]])]});
  for (const suffix of [[12000,13500,17000],[0]]) {
    const versioned = withSample(suffix);
    assert.equal(checkCrossings(versioned,index),versioned);
  }
  for (const bad of [[],[1],[12000,13500],[12000,12999,17000],[11999,13500,17000],
    [12000,13500,17001],[12000,13500,15000.5],[null]]) {
    assert.throws(() => checkCrossings(withSample(bad),index));
  }
  assert.deepEqual(crossingFrame(box),{center:[.0135,.0145,.0155],width:.024,height:.024});
  for (const [i,v] of [[0,'unknown'],[1,a.id],[2,0],[3,-1],[4,6],[5,[]],[5,[[5,0,0,0,1,5,9999]]],
    [5,[[5,0,4,0,1,3,0]]],[5,[[5,1,1,1,1,.1,1]]]]) {
    assert.throws(() => checkCrossings({...data,pairs:[row.with(i,v)]},index));
  }
  assert.throws(() => checkCrossings({...data,index:'0'.repeat(64)},index));
  assert.throws(() => checkCrossings({...data,pairs:[row,row]},index));
  b.stage = 'comparison';
  assert.throws(() => checkCrossings(data,index));
  assert.throws(() => crossingGroup(row,byId));
});

test('the 368-pack contact review covers every attachment target in its own release', () => {
  const {index} = regionalCatalog(reference);
  const receipt = JSON.parse(readFileSync(new URL('r2-verification.json',file)));
  const crossings = JSON.parse(readFileSync(new URL('crossings.json',file)));
  checkCrossings(crossings,index);
  assert.equal(index.packs.length,368);
  assert.deepEqual(receipt,{index:crossings.index,checked:index.packs.length});

  const layers = new Map(index.parts.map(part => [part.id,part.layer]));
  for (const [folder,prefix,count] of [['','FMA',472],['comparison/','BP3-FMA',233]]) {
    const targets = readFileSync(new URL(folder+'targets.tsv',file),'utf8').trimEnd().split(/\r?\n/).slice(1);
    const refs = JSON.parse(readFileSync(new URL(folder+'target-references.json',file)));
    const pending = new Map();
    for (const line of targets) {
      const [source,target,region,key] = line.split('\t');
      assert.ok(source.startsWith(prefix) && target.startsWith(prefix));
      assert.equal(layers.get(source),'muscle');
      assert.ok(['bone','cartilage','fascia'].includes(layers.get(target)));
      assert.ok(region && refs[key]);
      pending.set(source+'~'+target,[region,refs[key]]);
    }
    assert.equal(targets.length,count);
    assert.equal(pending.size,count);
    const report = new URL('../docs/anatomy-body/'+folder+'target-distances.csv',import.meta.url);
    for (const line of readFileSync(report,'utf8').trimEnd().split(/\r?\n/).slice(1)) {
      const [source,,target,,region,original,display,,,url] = line.split(',');
      const pair = source+'~'+target;
      assert.deepEqual(pending.get(pair),[region,url],pair);
      for (const distance of [original,display]) {
        assert.ok(distance && Number.isFinite(Number(distance)) && Number(distance) >= 0,pair);
      }
      pending.delete(pair);
    }
    assert.deepEqual([...pending.keys()],[]);
  }
});

test('each exported crossing retains its original row and complete triangle-pair counts', () => {
  const path = new URL('crossings.json',file);
  if (!existsSync(path)) return;
  const data = JSON.parse(readFileSync(path));
  const {index} = regionalCatalog(reference);
  checkCrossings(data,index);
  const records = new Map(data.pairs.map(([a,b,k,n,m]) => [a+'~'+b,[k,n,m]]));
  for (const [prefix,folder] of [['',''],['BP3-','comparison/']]) {
    const path = new URL('../docs/anatomy-body/'+folder+'interfaces.csv',import.meta.url);
    if (!existsSync(path)) continue;
    const lines = readFileSync(path,'utf8').trimEnd().split(/\r?\n/).slice(1);
    const kinds = ['肌肉-肌肉','肌肉-骨骼','肌肉-血管神经','管-管'];
    let total = 0;
    for (const s of lines) {
      const [label,a,,b,,old,hits] = s.split(',');
      const row = records.get(a+'~'+b);
      if (Number(hits)) {
        total++;
        assert.deepEqual(row,[kinds.indexOf(label),Number(old),Number(hits)]);
      } else assert.equal(row,undefined);
    }
    assert.equal(data.pairs.filter(([a,,k]) => k<4 && a.startsWith(prefix || 'FMA')).length,total);
  }
});

test('missing, partial and comparison search guides keep sides and releases distinct', () => {
  const prefix = 'type\tterms\ttargets\tnote\n';
  const source = [{id:'FMA11',stage:'head'},{id:'BP3-FMA12',stage:'comparison'}];
  const limb = [{id:'NR01',zh:'测试支',en:'Test branch',layer:'nerve',side:'right'}];
  const data = searchGuides(prefix + [
    'missing\t独立项|absent\t\t暂缺',
    'related\t部分\tFMA11\t缺段',
    'comparison\t对照项\tBP3-FMA12\t另列',
    'leg\t分支\tNR01\t教学'
  ].join('\n'),source,limb);
  const lookup = studyLookup(data);
  assert.equal(lookup('独立项').note,'暂缺');
  assert.equal(lookup('独立项的局部').note,'');
  assert.deepEqual(lookup('部分').ids,['FMA11']);
  assert.deepEqual(lookup('对照项').ids,['BP3-FMA12']);
  assert.equal(lookup('left   ABSENT').side,'left');
  assert.equal(lookup('left   ABSENT').note,'暂缺');
  assert.equal(lookup('测试支').links.length,2);
  for (const q of ['左侧分支','左测试支','left Test branch','L-NR01','ｌ－ｎｒ０１']) {
    const result = lookup(q);
    assert.equal(result.note,'教学');
    assert.deepEqual(result.links.map(item => item.slice(1)),[['leftleg','L-NR01']]);
  }
  assert.deepEqual(lookup('NR01').links[0].slice(1),['leg','NR01']);
  assert.equal(lookup('左NR01').links.length,0);
  assert.equal(lookup('https://example.org/').links.length,0);
  for (const invalid of ['leg\t名称\tx\t未知','leg\t名称\tNR01 NR01\t重复',
    'missing\t词\tFMA11\t冲突','related\t词\tBP3-FMA12\t版本','comparison\t词\tFMA11\t版本',
    'missing\t词|词\t\t重复','leg\t词\tNR01&other=q\t参数','missing\t词\t\t']) {
    assert.throws(() => searchGuides(prefix + invalid,source,limb));
  }
  assert.deepEqual(studyLookup()('x').links,[]);
});

test('every teaching route remains discoverable in Chinese, English and by its own side ID', () => {
  const guideFile = new URL('search-guides.tsv',file);
  if (!existsSync(file) || !existsSync(guideFile)) return;
  const base = JSON.parse(readFileSync(new URL('../manifest.json',file)));
  const out = {};
  publishRegional((key,value) => { out[key] = value; return key; },base);
  const index = JSON.parse(out['body-catalog.json']);
  const lookup = studyLookup(index.lookup);
  const limb = JSON.parse(readFileSync(new URL('../context/limb.json',file)));
  const paths = limb.parts.filter(p => ['vessel','nerve'].includes(p.layer));
  assert.equal(paths.length,101);
  assert.equal(index.lookup.legs.length,paths.length);
  for (const {id,zh,en} of paths) {
    for (const term of [zh,en]) assert.deepEqual(lookup(term).links.map(link => link[2]),[id,'L-'+id]);
    for (const term of [id,'右'+zh,'right '+en]) {
      assert.deepEqual(lookup(term).links.map(link => link[2]),[id],term);
    }
    for (const term of ['L-'+id,'左侧'+zh,'left '+en]) {
      assert.deepEqual(lookup(term).links.map(link => link[2]),['L-'+id],term);
    }
  }
  assert.match(lookup('尾骨').note,/未收录独立/);
  assert.equal(lookup('尾骨肌').note,'');
  for (const word of ['正中神经','brachial plexus','左迷走神经','ulnar nerve','右桡神经']) {
    assert.equal(lookup(word).ids.length,0);
    assert.match(lookup(word).note,/未收录/);
  }
  const lung = lookup('肺叶').ids;
  assert.equal(lung.length,5);
  assert.ok(lung.every(id => index.parts.some(p => p.id === id && p.region === 'lungs3' && p.layer === 'organ')));
});

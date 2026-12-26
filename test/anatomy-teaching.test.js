import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {test} from 'node:test';
import {gunzipSync} from 'node:zlib';

const read = name => readFileSync(new URL('../content/anatomy/' + name, import.meta.url));
const manifest = name => JSON.parse(read(name + '.json'));
const digest = data => createHash('sha256').update(data).digest('hex');
const base = manifest('spl/manifest');
const supplement = manifest('spl/teaching');
const context = manifest('context/manifest');
const plates = manifest('plates');
const geometry = supplement.parts.filter(p => !p.parent);
const landmarks = supplement.parts.filter(p => p.parent);

function open(folder, model, notice) {
  const data = read(folder + '/' + model.file);
  assert.equal(digest(data), model.sha256);
  assert.equal(data.length, model.bytes);
  const bytes = gunzipSync(data);
  assert.equal(bytes.length, model.glbBytes);
  assert.equal(digest(bytes), model.glbSha256);
  const size = bytes.readUInt32LE(12);
  const info = JSON.parse(bytes.subarray(20, 20+size));
  assert.equal(info.asset.copyright, notice);
  const result = new Map();
  for (const node of info.nodes) {
    const prim = info.meshes[node.mesh].primitives[0];
    const accessor = info.accessors[prim.attributes.POSITION];
    const start = 28 + size + info.bufferViews[accessor.bufferView].byteOffset;
    const vertex = index => [0,1,2].map(k => 1000*bytes.readFloatLE(start+12*index+4*k));
    const indices = info.accessors[prim.indices];
    const wide = indices.componentType === 5125;
    const offset = 28 + size + info.bufferViews[indices.bufferView].byteOffset;
    for (let i = 0; i < indices.count; i++) {
      const id = wide ? bytes.readUInt32LE(offset + 4*i) : bytes.readUInt16LE(offset + 2*i);
      assert.ok(id < accessor.count);
    }
    result.set(node.name, {vertex, count: accessor.count, triangles: indices.count/3,
      digest: digest(bytes.subarray(start, start+12*accessor.count))});
  }
  assert.equal(result.size, info.nodes.length);
  return result;
}

test('补建片层保持独立命名和研究许可，关节面标志必须落在真实源顶点上', () => {
  assert.equal(supplement.review, 'pending');
  assert.equal(supplement.splArchiveSha256, base.archiveSha256);
  assert.equal(supplement.notice, base.notice);
  assert.equal(geometry.length, 42);
  assert.equal(landmarks.length, 33);
  const meshes = open('spl', supplement.model, base.notice);
  assert.deepEqual([...meshes.keys()], geometry.map(p => p.id));
  assert.equal(new Set([...meshes.values()].map(m => m.digest)).size, geometry.length);
  assert.ok(Object.values(base.mobile).reduce((n,p) => n+(p.bytes||0), supplement.model.bytes) < 5000000);
  const layers = new Set(base.parts.map(p => p.layer));
  for (const layer of layers) {
    for (const [key, mesh] of open('spl', base.native[layer], base.notice)) meshes.set(key, mesh);
  }
  const vertices = new Map();
  const key = xyz => xyz.map(k => Math.round(k*100)).join('/');
  const point = (id, xyz) => {
    const source = meshes.get(id);
    assert.ok(source);
    if (!vertices.has(id)) {
      const keys = new Set();
      for (let i = 0; i < source.count; i++) keys.add(key(source.vertex(i)));
      vertices.set(id, keys);
    }
    if (vertices.get(id).has(key(xyz))) return;
    // A rounded coordinate at a bin edge must still coincide within 0.001 mm.
    for (let i = 0; i < source.count; i++) {
      if (Math.hypot(...source.vertex(i).map((v,k) => v-xyz[k])) < .001) return;
    }
    assert.fail('Unknown source location ' + id);
  };
  for (const p of supplement.parts) {
    assert.equal(p.side, 'left');
    assert.equal(p.review, 'pending');
    if (p.parent) {
      assert.ok(!meshes.has(p.id));
      point(p.parent, p.positionMm);
      continue;
    }
    assert.match(supplement.references[p.reference], /^https:\/\//);
    const mesh = meshes.get(p.id);
    assert.equal(mesh.triangles, p.triangles);
    assert.ok(p.minGuardMm >= 0 && p.maxCorrectionMm < 5);
    for (const {vertex, sourceMm, label, gapMm} of p.anchors) {
      point(label, sourceMm);
      const distance = Math.hypot(...mesh.vertex(vertex).map((v,k) => v-sourceMm[k]));
      assert.ok(Math.abs(distance-gapMm) < .001);
    }
  }
});

test('大学右膝对照与 SPL 隔离，图版遗漏、定位和替代标本分别核算', () => {
  assert.equal(context.review, 'pending');
  assert.equal(context.license, 'https://creativecommons.org/licenses/by/4.0/');
  assert.equal(context.archiveSha256, '0c6c7fa81329dba949e00c7d99de37afef0352368eb5b386eb8034ec0b66ec86');
  const models = open('context', context.model, context.notice);
  assert.equal(models.size, 32);
  assert.ok(context.model.bytes < 5e6);
  for (const part of context.parts) {
    assert.equal(part.review, 'pending');
    assert.equal(part.side, 'right');
    assert.equal(models.get(part.id).triangles, part.triangles);
    assert.ok(part.vertexErrorMm[1] < .5);
    assert.match(part.file, /\.stl$/);
  }
  const left = new Set([...base.parts, ...supplement.parts].map(p => p.id));
  assert.equal(plates.review, 'pending');
  assert.deepEqual(plates.plates.map(p => p.n), [493,494,495,496,497,498,499]);
  for (const row of plates.plates) {
    assert.equal(row.page, row.n+41);
    assert.equal(row.pdf, row.n+57);
    assert.equal(new Set(row.ids).size, row.ids.length);
    assert.ok([...row.ids, ...row.related].every(id => left.has(id) && !models.has(id)));
    assert.ok(Object.values(row.extra).every(id => models.has(id)));
  }
  for (const [name, entry] of Object.entries(manifest('projections'))) {
    const image = read(entry.file);
    assert.equal(digest(image), entry.sha256);
    assert.ok(image.includes(name === 'context' ? context.notice : base.notice));
  }
});

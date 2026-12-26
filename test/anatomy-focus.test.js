import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {test} from 'node:test';
import {gunzipSync} from 'node:zlib';

const read = file => readFileSync(new URL('../content/anatomy/' + file, import.meta.url));
const detail = JSON.parse(read('detail/manifest.json'));
const focus = JSON.parse(read('focus/manifest.json'));
const sha = bytes => createHash('sha256').update(bytes).digest('hex');

test('局部特写逐个核对真实侧别、单节点文件、来源许可和压缩预算', () => {
  assert.equal(focus.review, 'pending');
  assert.equal(focus.bandMm, 75);
  assert.equal(focus.bone.license, 'https://creativecommons.org/licenses/by-sa/2.1/jp/');
  assert.equal(focus.soft.license, detail.license);
  assert.deepEqual(focus.soft.inputs, detail.inputs);
  assert.deepEqual(Object.keys(focus.parts).sort(), detail.parts.map(p => p.id).sort());
  assert.equal(new Set(Object.values(focus.parts).map(p => p.sha256)).size, 34);
  let total = 0;
  for (const base of detail.parts) {
    const p = focus.parts[base.id], bone = p.layer === 'bone';
    for (const k of ['id', 'side', 'layer', 'en', 'zh', 'key']) assert.equal(p[k], base[k]);
    assert.equal(p.review, 'pending');
    assert.equal(p.source, bone ? '20090209' : '20110915');
    assert.match(p.sha256, /^[a-f0-9]{64}$/);
    const data = read('focus/' + p.id + '.glb.gz');
    const glb = gunzipSync(data);
    total += data.length;
    assert.ok(data.length < 500000 && data.length === p.bytes);
    assert.equal(sha(data), p.digest);
    assert.equal(sha(glb), p.glbSha256);
    assert.equal(glb.length, p.glbBytes);
    const n = glb.readUInt32LE(12);
    const doc = JSON.parse(glb.subarray(20, 20 + n));
    assert.deepEqual(doc.nodes, [{name: p.id, mesh: 0}]);
    assert.equal(doc.buffers[0].uri, undefined);
    assert.equal(doc.meshes.length, 1);
    const primitive = doc.meshes[0].primitives[0];
    const pos = doc.accessors[primitive.attributes.POSITION];
    const idx = doc.accessors[primitive.indices];
    assert.equal(pos.count, p.vertices);
    assert.equal(idx.count, 3 * p.triangles);
    assert.ok(p.side === 'right' ? pos.max[0] < 0 : pos.min[0] > 0);
    assert.ok(p.triangles > p.baselineTriangles && p.triangles <= p.sourceTriangles);
    if (bone) {
      assert.equal(p.file, 'BodyParts3D-vtk-0.1/' + p.id + '.vtk');
      assert.equal(p.sourceTriangles, p.triangles);
      assert.equal(p.baselineTriangles, base.triangles);
      assert.ok(p.outerTriangles / p.outerAreaMm2 > p.baselineTriangles / p.baselineAreaMm2);
      for (const v of [focus.bone.license, focus.bone.credit, ...focus.bone.additional]) {
        assert.ok(doc.asset.copyright.includes(v));
      }
      assert.equal(p.outerTriangles < p.triangles, p.key === 'femur');
    } else {
      assert.equal(p.file, base.file);
      assert.equal(p.sha256, base.sha256);
      assert.equal(p.sourceTriangles, base.triangles);
      assert.equal(doc.asset.copyright, detail.credit);
      assert.equal(p.errorMm.count, p.baselineErrorMm.count);
      assert.ok(p.errorMm.maximum < .00005 && p.errorMm.p95 < p.baselineErrorMm.p95);
      // Every retained original face must actually intersect the viewing slab.
      const start = 28 + n;
      const positions = start + doc.bufferViews[pos.bufferView].byteOffset;
      const indices = start + doc.bufferViews[idx.bufferView].byteOffset;
      const centre = detail.models[p.side].center[1];
      const y = i => glb.readFloatLE(positions + glb.readUInt16LE(indices + 2 * i) * 12 + 4) - centre;
      for (let i = 0; i < idx.count; i += 3) {
        const a = y(i), b = y(i+1), c = y(i+2);
        assert.ok(Math.max(a, b, c) >= -.075001 && Math.min(a, b, c) <= .075001);
      }
    }
  }
  assert.ok(total < 6_000_000);
});

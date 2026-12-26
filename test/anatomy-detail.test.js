import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {test} from 'node:test';
import {gunzipSync} from 'node:zlib';

const file = path => readFileSync(new URL('../content/anatomy/' + path, import.meta.url));
const lite = JSON.parse(file('manifest.json'));
const detail = JSON.parse(file('detail/manifest.json'));
const sha = b => createHash('sha256').update(b).digest('hex');

test('3.0 直接映射官方原子器官文件，独立于 4.0 的 BP、FJ 和坐标', () => {
  assert.equal(detail.dataset, 'BodyParts3D 3.0');
  assert.equal(detail.archive, '20110915');
  assert.equal(detail.reductionPercent, 95);
  assert.equal(detail.review, 'pending');
  assert.equal(detail.license, 'https://creativecommons.org/licenses/by/4.0/');
  for (const f of ['parts_list_e.txt', 'composite_parts.txt', 'README_e.html', 'BodyParts3D_3.0_obj_95.zip']) {
    assert.match(detail.inputs[f], /^[0-9a-f]{64}$/);
  }
  const entries = new Map(lite.parts.filter(p => p.region === '膝关节').map(p => [p.id, p]));
  assert.equal(entries.size, 34);
  assert.equal(new Set(detail.parts.map(p => p.sha256)).size, entries.size);
  for (const p of detail.parts) {
    const old = entries.get(p.id);
    for (const key of ['en', 'zh', 'key', 'side', 'layer', 'region']) assert.equal(p[key], old[key]);
    assert.equal(p.review, 'pending');
    assert.equal(p.representation, undefined);
    assert.equal(p.expectedElement, undefined);
    assert.equal(p.file, 'BodyParts3D_3.0_obj_95/' + p.id + '.obj');
    assert.match(p.sha256, /^[0-9a-f]{64}$/);
    assert.ok(p.outputTriangles <= p.triangles);
    if (p.layer === 'bone') assert.equal(p.outputTriangles, p.triangles);
    else assert.ok(p.maxBoundsChangeMm < 1 && p.relativeVolumeChange < .01);
    entries.delete(p.id);
  }
  assert.equal(entries.size, 0);
  assert.deepEqual(Object.keys(detail.models).sort(), ['left','right']);
  const fascia = detail.parts.filter(p => p.layer === 'fascia');
  assert.deepEqual(fascia.map(p => [p.id, p.side, p.triangles, p.outputTriangles]), [
    ['FMA58776','right',243308,63260], ['FMA58777','left',244884,63670]
  ]);
  assert.deepEqual(detail.parts.filter(p => p.key === 'patella').map(p => p.outputTriangles), [1334,1338]);
});

// Each undirected edge must appear exactly twice in opposite directions.
// Inspect the shipped index buffer after decompression, not a converter flag.
function checkEdges(indices, vertexCount) {
  const edges = new Map();
  for (let i = 0; i < indices.length; i += 3) {
    for (let j = 0; j < 3; j++) {
      const a = indices[i+j], b = indices[i+(j+1)%3];
      assert.ok(a !== b && a < vertexCount && b < vertexCount);
      const key = Math.min(a,b) * 65536 + Math.max(a,b);
      const dir = a < b ? 1 : -1;
      if (!edges.has(key)) edges.set(key, dir);
      else {
        assert.equal(edges.get(key), -dir);
        edges.set(key, 0);
      }
    }
  }
  for (const count of edges.values()) assert.equal(count, 0);
}

test('精细模型的三层 GLB、封闭边、骨骼坐标、三角面、投影以及 5 MB 预算', () => {
  for (const side of ['right', 'left']) {
    const model = detail.models[side];
    const poster = file('detail/' + side + '-poster.webp');
    assert.equal(sha(poster), model.poster.sha256);
    let total = poster.length;
    for (const layer of ['bone','muscle','fascia']) {
      const asset = model[layer];
      const data = file('detail/' + side + '-' + layer + (layer === 'bone' ? '.glb' : '.glb.gz'));
      assert.equal(data.length, asset.bytes);
      assert.equal(sha(data), asset.sha256);
      const bytes = layer === 'bone' ? data : gunzipSync(data);
      total += bytes.length;
      assert.equal(bytes.length, asset.glbBytes);
      assert.equal(sha(bytes), asset.glbSha256);
      assert.equal(bytes.toString('ascii', 0, 4), 'glTF');
      assert.equal(bytes.readUInt32LE(8), bytes.length);
      const length = bytes.readUInt32LE(12);
      const gltf = JSON.parse(bytes.subarray(20, 20 + length));
      assert.equal(gltf.asset.copyright, detail.credit);
      assert.equal(gltf.buffers.length, 1);
      assert.equal(gltf.buffers[0].uri, undefined);
      const items = detail.parts.filter(p => p.side === side && p.layer === layer);
      assert.deepEqual(gltf.nodes.map(n => n.name), items.map(p => p.id));
      for (const [i,node] of gltf.nodes.entries()) {
        const p = items[i], prim = gltf.meshes[node.mesh].primitives[0];
        const pos = gltf.accessors[prim.attributes.POSITION], idx = gltf.accessors[prim.indices];
        assert.equal(pos.count, p.outputVertices);
        assert.equal(idx.count, p.outputTriangles * 3);
        assert.equal(asset.triangles[p.id], p.outputTriangles);
        assert.equal(idx.componentType, 5123);
        const offset = gltf.bufferViews[idx.bufferView].byteOffset + 28 + length;
        checkEdges(new Uint16Array(bytes.buffer, bytes.byteOffset + offset, idx.count), pos.count);
        assert.ok(side === 'right' ? pos.max[0] < 0 : pos.min[0] > 0);
        if (layer === 'bone') {
          assert.equal(pos.count, p.uniquePositions);
          const [lo, hi] = p.bounds;
          assert.deepEqual(pos.min, [lo[0],lo[2],-hi[1]].map(v => Math.fround(v / 1000)));
          assert.deepEqual(pos.max, [hi[0],hi[2],-lo[1]].map(v => Math.fround(v / 1000)));
          assert.equal(gltf.accessors[prim.attributes.COLOR_0].count, pos.count);
        }
      }
      const count = m => Object.values(m[layer].triangles).reduce((a,b) => a+b, 0);
      assert.ok(count(model) > 3 * count(lite.models[side]));
    }
    assert.ok(total <= 5_000_000);
  }
});

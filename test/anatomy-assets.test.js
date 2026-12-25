import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import fs from 'node:fs';
import {test} from 'node:test';

const folder = new URL('../content/anatomy/', import.meta.url);
const file = name => fs.readFileSync(new URL(name, folder));
const manifest = JSON.parse(file('manifest.json'));
const digest = bytes => createHash('sha256').update(bytes).digest('hex');

test('IS-A 图谱的元素不重复，两侧髌骨有各自 OBJ、散列和可追溯的 FMA / BP', () => {
  const used = new Set();
  assert.equal(manifest.review, 'pending');
  assert.equal(manifest.tree, 'IS-A');
  assert.equal(manifest.license, 'https://creativecommons.org/licenses/by/4.0/');
  assert.deepEqual(manifest.parts.map(({sources,review,...part}) => part),
    JSON.parse(fs.readFileSync(new URL('../scripts/anatomy/selection.json', import.meta.url))));
  for (const p of manifest.parts) {
    assert.equal(p.review, 'pending');
    assert.ok(p.sources.length > 0);
    for (const src of p.sources) {
      assert.match(src.sha256, /^[0-9a-f]{64}$/);
      assert.ok(!used.has(src.element), src.element);
      used.add(src.element);
      assert.ok(src.file.endsWith('/' + src.element + '.obj'));
      if (p.expectedElement) {
        assert.equal(p.sources.length, 1);
        assert.equal(src.element, p.expectedElement);
        assert.equal(src.concept, p.id);
        assert.equal(src.representation, p.representation);
      }
    }
  }
  const patellae = manifest.parts.filter(p => p.key === 'patella').map(p => p.sources[0]);
  assert.deepEqual(patellae.map(s => s.element), ['FJ3381', 'FJ3275']);
  assert.notEqual(patellae[0].sha256, patellae[1].sha256);
});

test('GLB 节点逐个匹配区域、层和侧别，单区域不超过 5 MB', () => {
  for (const view of ['body', 'left', 'right']) {
    const model = manifest.models[view];
    const poster = file(view + '-poster.webp');
    assert.equal(digest(poster), model.poster.sha256);
    let total = poster.length;
    for (const layer of view === 'body' ? ['bone'] : ['bone', 'muscle', 'fascia']) {
      const bytes = file(view + '-' + layer + '.glb');
      total += bytes.length;
      assert.equal(digest(bytes), model[layer].sha256);
      assert.equal(bytes.toString('ascii', 0, 4), 'glTF');
      assert.equal(bytes.readUInt32LE(4), 2);
      assert.equal(bytes.readUInt32LE(8), bytes.length);
      const gltf = JSON.parse(bytes.subarray(20, 20 + bytes.readUInt32LE(12)));
      const expected = manifest.parts.filter(p => p.layer === layer &&
        (view === 'body' || (p.region === '膝关节' && p.side === view)));
      assert.ok(expected.length > 0);
      assert.deepEqual(gltf.nodes.map(node => node.name).sort(), expected.map(p => p.id).sort());
      assert.equal(gltf.buffers.length, 1);
      assert.equal(gltf.buffers[0].uri, undefined);
      for (const node of gltf.nodes) {
        const primitive = gltf.meshes[node.mesh].primitives[0];
        const pos = gltf.accessors[primitive.attributes.POSITION];
        if (view !== 'body') assert.equal(pos.min[0] + pos.max[0] > 0, view === 'left');
        const count = gltf.accessors[primitive.indices].count;
        assert.equal(count, model[layer].triangles[node.name] * 3);
        if (view !== 'body' && (layer === 'bone' || layer === 'fascia')) {
          // No reduction on the local bones or the iliotibial tract. Validate both the frame and the
          // retained triangle count against the source OBJ, not just node names.
          const [source] = expected.find(p => p.id === node.name).sources;
          const [lo, hi] = source.bounds;
          assert.equal(count, source.triangles * 3);
          assert.deepEqual(pos.min, [lo[0], lo[2], -hi[1]].map(x => Math.fround(x / 1000)));
          assert.deepEqual(pos.max, [hi[0], hi[2], -lo[1]].map(x => Math.fround(x / 1000)));
        }
      }
    }
    assert.ok(total <= 5_000_000, view);
  }
});

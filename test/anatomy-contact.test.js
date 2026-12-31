import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import {gunzipSync, gzipSync} from 'node:zlib';
import {contactPositions, reorder} from '../js/anatomy-transport.mjs';

const read = file => readFileSync(new URL('../content/anatomy/context/' + file, import.meta.url));
const packed = read('contact.bin.gz');
const patch = gunzipSync(packed);
const start = patch.readUInt32LE(0) + 4;
const header = JSON.parse(patch.subarray(4, start));
const payload = patch.subarray(start);

test('教学位移绑定全部源文件，原件可无损往返，含皮肤及阴影不超过 5 MB', () => {
  assert.equal(header.format, 1);
  assert.equal(header.review, 'pending');
  let bytes = packed.length;
  const fitted = new Set();
  const layers = new Map(['manifest','leg','limb','skin'].flatMap(name =>
    JSON.parse(read(name + '.json')).parts.map(part => [part.id, part.layer])));
  for (const name of ['context','leg','support','routes','skin']) {
    const locality = name === 'context' || name === 'leg';
    const glb = gunzipSync(read(name + '.glb.gz'));
    assert.equal(createHash('sha256').update(glb).digest('hex'), header.sources[name]);
    const wire = gzipSync(reorder(glb, false, locality), {level: 9});
    bytes += wire.length;
    assert.ok(glb.equals(reorder(gunzipSync(wire), true, locality)));
    const length = glb.readUInt32LE(12);
    const doc = JSON.parse(glb.subarray(20, 20 + length));
    for (const node of doc.nodes) {
      const id = node.name, part = header.parts[id];
      if (!part || (name === 'leg' && ['UM62','UM63','UM64','UM65','UM66'].includes(id))) continue;
      const accessor = doc.accessors[doc.meshes[node.mesh].primitives[0].attributes.POSITION];
      assert.equal(accessor.count, part.count, id);
      if (part.ao != null) {
        const ao = payload.subarray(part.ao, part.ao + part.count);
        assert.equal(ao.length, part.count);
        assert.ok(ao.every(x => x <= 7));
      }
      if (part.offset != null) {
        assert.ok(['muscle','tendon','ligament','vessel','nerve'].includes(layers.get(id)), id);
        const v = doc.bufferViews[accessor.bufferView];
        const input = new Float32Array(glb.buffer, glb.byteOffset + 28 + length + v.byteOffset, 3 * part.count);
        const original = input.slice();
        const out = contactPositions(input, payload, part);
        assert.ok(out.every(Number.isFinite));
        assert.deepEqual(input, original);
        assert.deepEqual(out, contactPositions(input, payload, part));
        assert.ok(out.some((x,i) => x !== original[i]), id);
      }
      fitted.add(id);
    }
  }
  assert.ok(bytes <= 5_000_000, String(bytes));
  assert.deepEqual(fitted, new Set(Object.keys(header.parts)));
  for (const id of ['UM1','UM4','UM35','MT1','PH23']) assert.equal(header.parts[id].offset, undefined);
  for (const id of ['UM15','UM28','UM67','TNBF','TNTA','NRSC','VESS']) assert.ok(header.parts[id].offset >= 0);
});

test('拒绝套用其他密度或截断的校正数据', () => {
  assert.throws(() => contactPositions(new Float32Array(3), payload, header.parts.UM15));
  assert.throws(() => contactPositions(new Float32Array(36), new Uint8Array(7),
    {count: 12, step: .001, offset: 0, ring: true}));
});

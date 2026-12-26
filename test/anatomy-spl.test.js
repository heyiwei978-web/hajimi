import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {test} from 'node:test';
import {gunzipSync} from 'node:zlib';

const read = file => readFileSync(new URL('../content/anatomy/spl/' + file, import.meta.url));
const manifest = JSON.parse(read('manifest.json'));
const digest = data => createHash('sha256').update(data).digest('hex');

test('SPL 左膝仅使用固定来源的 48 个独立标签和同一 MRI 坐标系', () => {
  assert.equal(manifest.review, 'pending');
  assert.equal(manifest.commit, 'b8cb94143b88775671737e5bcad7783120ea5066');
  assert.equal(manifest.archiveSha256, '77bf29363f0659068ad72b9604adbc4030b1b8ba9a2c5f0ed28c4e9b626fa0a3');
  assert.deepEqual(manifest.scanSpacingMm, [.27344, .27344, 1]);
  assert.equal(manifest.parts.length, 48);
  assert.equal(new Set(manifest.parts.map(p => p.sha256)).size, 48);
  assert.equal(new Set(manifest.parts.map(p => p.id)).size, 48);
  assert.equal(read('NOTICE.txt').toString(), manifest.notice);
  assert.match(manifest.notice, /All or portions of this licensed product[\s\S]+PART B\.[\s\S]+PART C\./);
  for (const part of manifest.parts) {
    assert.equal(part.id, 'SPL' + part.label);
    assert.equal(part.side, 'left');
    assert.equal(part.review, 'pending');
    assert.equal(part.file, 'Data/Model_' + part.label + '_' + part.key + '.vtk');
    assert.ok(part.segMatch > .99 && part.normalMatch > .99);
    assert.ok(part.mobileErrorMm[0] < .05 && part.mobileErrorMm[1] < .5);
  }
  const get = label => manifest.parts.find(p => p.label === label);
  assert.equal(get(31).key, 'anterior_cruciate_ligament');
  assert.equal(get(32).key, 'posterior_cruciate_ligament');
  assert.equal(get(81).zh, '外侧半月板');
  assert.equal(get(82).zh, '内侧半月板');
  for (const [lateral, medial] of [[97,96], [81,82], [33,34], [84,85], [12,13]]) {
    const middle = label => get(label).boundsRAS.reduce((sum, xyz) => sum + xyz[0], 0) / 2;
    assert.ok(middle(lateral) < middle(medial));
  }
});

test('SPL 原始面和轻量版逐层复读，核对三角面、索引、方向、许可和首次加载预算', () => {
  for (const quality of ['native', 'mobile']) {
    const data = manifest[quality];
    let total = 0, triangles = 0;
    for (const layer of new Set(manifest.parts.map(p => p.layer))) {
      const entry = data[layer], bytes = read(entry.file);
      assert.equal(bytes.length, entry.bytes);
      total += bytes.length;
      assert.equal(digest(bytes), entry.sha256);
      const raw = gunzipSync(bytes);
      assert.equal(digest(raw), entry.glbSha256);
      assert.equal(raw.readUInt32LE(8), raw.length);
      const jsonLength = raw.readUInt32LE(12);
      const gltf = JSON.parse(raw.subarray(20, 20 + jsonLength));
      assert.equal(gltf.asset.copyright, manifest.notice);
      const parts = manifest.parts.filter(p => p.layer === layer);
      assert.deepEqual(gltf.nodes.map(n => n.name), parts.map(p => p.id));
      for (const [index, node] of gltf.nodes.entries()) {
        const p = parts[index];
        const [primitive] = gltf.meshes[node.mesh].primitives;
        const positions = gltf.accessors[primitive.attributes.POSITION];
        const indices = gltf.accessors[primitive.indices];
        assert.equal(indices.count / 3, quality === 'native' ? p.triangles : p.mobileTriangles);
        assert.equal(entry.triangles[p.id], indices.count / 3);
        triangles += indices.count / 3;
        const begin = 28 + jsonLength + gltf.bufferViews[indices.bufferView].byteOffset;
        const wide = indices.componentType === 5125;
        assert.equal(wide, positions.count >= 65535);
        for (let i = 0; i < indices.count; i++) {
          assert.ok((wide ? raw.readUInt32LE(begin + 4*i) : raw.readUInt16LE(begin + 2*i)) < positions.count);
        }
        if (quality === 'native') {
          const [lo, hi] = p.boundsRAS;
          const min = [-hi[0], lo[2], lo[1]], max = [-lo[0], hi[2], hi[1]];
          for (let a = 0; a < 3; a++) {
            assert.ok(Math.abs(positions.min[a]*1000 - min[a]) < .00001);
            assert.ok(Math.abs(positions.max[a]*1000 - max[a]) < .00001);
          }
        }
      }
    }
    assert.equal(triangles, quality === 'native' ? 2376353 : 359382);
    assert.ok(total < (quality === 'native' ? 23_000_000 : 5_000_000));
  }
});

test('矢状面按同一标本分割表无损编码，只含已核对的标签', () => {
  const raw = read('sagittal.json');
  const data = JSON.parse(raw);
  assert.equal(digest(raw), manifest.sagittal.sha256);
  assert.equal(data.notice, manifest.notice);
  assert.equal(data.columns.length, 87);
  assert.equal(data.planes.length, data.columns.length);
  assert.equal(data.spacingMm, manifest.labelSpacingMm[0]);
  const labels = new Set([0, ...manifest.parts.map(p => p.label)]);
  for (const [i, runs] of data.planes.entries()) {
    assert.equal(data.columns[i], 84 + 4*i);
    assert.equal(runs[0] >> 7, 0);
    let last = -1;
    for (const run of runs) {
      assert.ok(labels.has(run & 127));
      const index = run >> 7;
      assert.ok(index > last && index < 119*512);
      last = index;
    }
  }
});

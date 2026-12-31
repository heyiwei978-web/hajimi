import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {gunzipSync} from 'node:zlib';
import {Box3, BufferAttribute, BufferGeometry, Vector3} from 'three';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {appearance, bindJunctions, setFinish} from '../js/anatomy-materials.mjs';

function sample(name, layer) {
  const boundingBox = new Box3(new Vector3(-.02, -.04, -.02), new Vector3(.02, .04, .02));
  return appearance({name, geometry: {boundingBox}}, layer);
}

test('左膝和独立右膝的肌腱、肌肉各有明确的教学走向，指示符不画纤维', () => {
  for (const name of ['spl/manifest', 'spl/teaching', 'context/manifest', 'context/leg']) {
    const {parts} = JSON.parse(readFileSync(new URL('../content/anatomy/' + name + '.json', import.meta.url)));
    for (const {id, layer, parent, guideType} of parts) {
      if (parent) continue;
      const ink = sample(id, layer);
      if (id === 'UM50') assert.equal(ink.atlasKind.value, 6);
      else if (guideType) assert.equal(ink.atlasKind.value, 0, id);
      else if (['muscle','tendon'].includes(layer) || ['SPL35','UM13'].includes(id)) {
        assert.equal(ink.atlasKind.value, layer === 'muscle' ? 2 : 3, id);
        const {x, y, z} = ink.course.value;
        assert.ok(Math.abs(Math.hypot(x,y,z) - 1) < 1e-6, id);
      }
    }
  }
  assert.ok(sample('SPL13', 'muscle').course.value.x > 0);
  assert.ok(sample('SPL12', 'muscle').course.value.x < 0);
  assert.ok(sample('UM20', 'muscle').course.value.x < 0);
  assert.equal(sample('SPL12', 'muscle').endAxis.value.length(), 0);
});

test('原分割无需材质图，两个教学密度共用可过滤的程序纹理', () => {
  const a = sample('SPL13', 'muscle'), b = sample('EDQT', 'tendon');
  setFinish(a, false, false);
  assert.equal(a.surfaceTile.value, null);
  setFinish(a, true, true);
  setFinish(b, true, false);
  assert.equal(a.surfaceTile.value, b.surfaceTile.value);
  assert.equal(a.surfaceTile.value.generateMipmaps, true);
  assert.equal(a.finish.value, 1);
  assert.equal(b.finish.value, 2);
  setFinish(a, false, false);
  assert.equal(a.finish.value, 0);
});

function patch(name, mm) {
  const geometry = new BufferGeometry();
  const xyz = Float32Array.from(mm.flat(), x => x/1000);
  geometry.setAttribute('position', new BufferAttribute(xyz, 3));
  return {name, geometry};
}

test('只在成对接近的表面过渡，空隙、断端、错误侧别和密度切换不产生连线或残影', () => {
  // Two separate contact patches. The centre is far from either patch.
  const a = patch('SPL15', [[-12,0,0],[0,0,0],[12,0,0]]);
  const b = patch('SPL42', [[-12,1,0],[12,1,0]]);
  const gap = patch('SPL42', [[0,1.6,0]]);
  const unrelated = patch('UM14', [[0,0,0]]);
  const weight = m => m.geometry.attributes.joinWeight;
  bindJunctions([a,b,unrelated]);
  assert.ok(weight(a).array[0] && weight(a).array[2]);
  assert.equal(weight(a).array[1], 0);
  assert.ok(weight(b).array.every(Boolean));
  assert.equal(weight(unrelated).array[0], 0);
  const version = weight(a).version;
  bindJunctions([b,a,unrelated]);
  assert.equal(weight(a).version, version);
  bindJunctions([a,gap]);
  assert.ok(!weight(a).array.some(Boolean) && !weight(gap).array.some(Boolean));
  bindJunctions([a,b]);
  assert.ok(weight(a).array[0]);
  bindJunctions([a]);
  assert.ok(!weight(a).array.some(Boolean));
  bindJunctions([a,b]);
  assert.ok(weight(a).array[0]);
  b.geometry.attributes.position.array.fill(.05);
  b.geometry.attributes.position.needsUpdate = true;
  bindJunctions([a,b]);
  assert.ok(!weight(a).array.some(Boolean));
});

async function parts(path) {
  const glb = gunzipSync(readFileSync(new URL('../content/anatomy/' + path + '.glb.gz', import.meta.url)));
  const {scene} = await new GLTFLoader().parseAsync(glb.buffer.slice(glb.byteOffset, glb.byteOffset + glb.length), '');
  const meshes = scene.children.filter(m => m.isMesh);
  for (const m of meshes) if (!m.geometry.attributes.normal) m.geometry.computeVertexNormals();
  return meshes;
}

test('两档左膝和右下肢的十六对实际网格双侧着色，保留位置、法线和索引', async () => {
  for (const density of ['native','mobile','context']) {
    const meshes = density === 'context' ? [...await parts('context/context'), ...await parts('context/leg')] : [
      ...await parts('spl/' + density + '-muscle'),
      ...await parts('spl/' + density + '-tendon'),
      ...await parts('spl/teaching')
    ];
    const find = name => meshes.find(m => m.name === name);
    const linked = density === 'context'
      ? [['UM17','UM14'],['UM18','UM14'],['UM19','UM14'],['UM20','UM14'],
         ['UM26','UM67'],['UM27','UM67'],['UM29','UM67']]
      : [['SPL13','EDQT'],['SPL15','SPL42'],['SPL16','EDSM'],['SPL17','SPL47'],
         ['SPL18','SPL48'],['SPL19','EDST'],['SPL22','SPL44'],['SPL23','SPL46'],['EDVI','EDQT']];
    const snapshot = ({geometry:g}) => [g.attributes.position, g.attributes.normal, g.index].map(a => a.array.slice());
    const initial = meshes.map(snapshot);
    for (const [a,b] of linked) {
      const pair = [find(a), find(b)];
      bindJunctions(pair);
      for (const m of pair) {
        const {position, joinWeight} = m.geometry.attributes;
        assert.equal(joinWeight.count, position.count);
        assert.ok(joinWeight.normalized && joinWeight.array.some(Boolean), m.name);
        const {endAxis} = appearance(m, 'muscle');
        assert.ok(endAxis.value.equals(appearance(find(b), 'tendon').course.value));
      }
    }
    bindJunctions(meshes);
    for (const name of ['SPL12','SPL35','SPL43','UM13']) {
      if (find(name)) assert.equal(find(name).geometry.attributes.joinWeight, undefined);
    }
    assert.deepEqual(meshes.map(snapshot), initial);
  }
});

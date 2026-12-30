// Right knee sources as loaded in the scene, plus the original two tendons
// before the #248 vertex offsets. No source buffers are changed.
import {readFileSync} from 'node:fs';
import {gunzipSync} from 'node:zlib';
import {join} from 'node:path';
import {loadSources, localImport, poseHash, sourceHash} from '../sources.mjs';

const [repo, path] = process.argv.slice(2);
const {sources, log} = await loadSources(repo);
const packed = a => Buffer.from(a.buffer, a.byteOffset, a.byteLength).toString('base64');
const shape = g => ({positions: packed(g.attributes.position.array),
  indices: g.index ? packed(Uint32Array.from(g.index.array)) : null});
const emit = record => process.stdout.write(JSON.stringify(record) + '\n');
const ids = ['UM1', 'UM2', 'UM3', 'UM4', 'UM6', 'UM13', 'UM14', 'SKKN'];
const {GLTFLoader} = await localImport(repo, 'node_modules/three/examples/jsm/loaders/GLTFLoader.js');
const original = {}, packages = {}, selected = new Set(ids);
for (const name of ['context', 'leg', 'support', 'skin']) {
  const bytes = gunzipSync(readFileSync(join(repo, 'content/anatomy/context', name + '.glb.gz')));
  const glb = await new GLTFLoader().parseAsync(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length), '');
  glb.scene.traverse(m => {
    if (!m.isMesh || !selected.has(m.name)) return;
    const id = m.name;
    if (packages[id]) throw Error('Ambiguous original for ' + id);
    packages[id] = name;
    const raw = shape(m.geometry.clone().scale(1000, 1000, 1000)), current = shape(sources.get(id));
    if (raw.indices !== current.indices) throw Error('Unexpected topology for ' + id);
    if (raw.positions !== current.positions) original[id] = raw;
  });
}
if (Object.keys(packages).length !== ids.length || Object.keys(original).sort().join() !== 'UM13,UM14') {
  throw Error('Recheck right knee inputs');
}
const digests = Object.fromEntries([...new Set(Object.values(packages))].map(k => [k, log.sources[k].sha256]));
emit({packages, digests, original, overlaySha256: log.overlaySha256,
  meshes: Object.fromEntries(ids.map(id => [id, shape(sources.get(id))]))});

if (path && path !== '--sources') {
  const board = JSON.parse(readFileSync(path, 'utf8').replace(/^\uFEFF/, ''));
  const {fractureRig} = await localImport(repo, 'js/anatomy-fracture-rig.mjs');
  const files = {};
  function include(name) {
    if (files[name]) return;
    const filename = join(repo, 'js', name);
    files[name] = sourceHash(filename);
    for (const [, module] of readFileSync(filename, 'utf8').matchAll(/from\s*['"]\.\/(anatomy-[\w-]+\.mjs)['"]/g)) {
      include(module);
    }
  }
  include('anatomy-fracture-rig.mjs');
  include('anatomy-transport.mjs');
  const rig = fractureRig(board, sources);
  function at(stage, fraction) {
    rig.pose(board.shots.find(s => (s.key ?? s.stage) === stage), fraction, false);
    rig.scene.updateMatrixWorld(true);
  }
  at('break', 0);
  const meshes = {}, art = {};
  rig.scene.traverseVisible(m => {
    if (!m.isMesh || !['upper', 'lower'].includes(m.userData.partOf)) return;
    if (m.name.endsWith('-cortex')) {
      const {normal, jointZone} = m.geometry.attributes;
      art[m.name] = {normals: packed(normal.array), marked: packed(jointZone.array)};
    }
    (meshes[m.userData.partOf] ??= []).push({name: m.name, ...shape(m.geometry),
      matrix: m.matrixWorld.toArray()});
  });
  emit({source: {poseSha256: poseHash(board), overlaySha256: log.overlaySha256, ...files}, meshes, art});
  at('skin', 0);
  const strips = {};
  rig.field.root.traverseVisible(m => {
    if (m.isMesh && ['skin','fat','muscle','fascia','capsule'].includes(m.userData.role)) {
      strips[m.userData.role] = shape(m.geometry);
    }
  });
  const devices = {}, tips = {}, worldFlutes = {};
  const capture = root => root.traverseVisible(m => {
    if (!m.isMesh || m.userData.role !== 'instrument') return;
    let owner;
    for (let p = m; p && !owner; p = p.parent) owner = p.userData.partOf;
    const id = owner ? owner + '/' + m.name : m.name;
    if (!devices[id]) devices[id] = shape(m.geometry);
    if (m.name.startsWith('patella-twister-flute-')) {
      worldFlutes[id] = {...shape(m.geometry), matrix: m.matrixWorld.toArray()};
    }
  });
  for (const stage of ['skin', 'fat', 'fascia', 'muscle', 'capsule', 'closeCapsule', 'closeDeep']) {
    at(stage, .42);
    capture(rig.field.root);
  }
  at('check', .5);
  const clamp = rig.scene.getObjectByName(board.fx.clamps[0].id);
  capture(clamp);
  for (const [side, anchor] of [['L', 'lower'], ['R', 'upper']]) {
    const m = clamp.getObjectByName(clamp.name + '-tip-' + side);
    const group = rig.scene.getObjectByName(anchor);
    const matrix = group.matrixWorld.clone().invert().multiply(m.matrixWorld);
    tips[m.name] = {anchor, ...shape(m.geometry), matrix: matrix.toArray()};
  }
  for (const [stage, f] of [['clean', .29], ['clean', .75], ['pin0', .5], ['pin1', .5],
    ['tight', .4], ['trim0', .33], ['trim0', .68], ['trim1', .33], ['trim1', .68]]) {
    at(stage, f);
    capture(rig.scene);
  }
  at('locked', 0);
  const pinFaces = [1, 2].map(i => {
    const g = rig.scene.getObjectByName('patella-pin-' + i + '-wire').geometry;
    return g.index.count / 3;
  });
  emit({strips, devices, tips, pinFaces, worldFlutes});
}

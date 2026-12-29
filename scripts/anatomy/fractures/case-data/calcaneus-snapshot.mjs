// Right hindfoot sources as loaded in the scene, plus the original surfaces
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
const ids = ['UM2', 'UM3', 'UM34', 'UM35', 'UM36', 'UM37', 'UM67', 'SKFT', 'TNPL', 'TNPB', 'NRSU', 'NRLA', 'NRLD',
  'UM38', 'UM39', 'UM40', 'MT1', 'MT2', 'MT3', 'MT4', 'MT5', 'PH11', 'PH13', 'PH21', 'PH22', 'PH23',
  'PH31', 'PH32', 'PH33', 'PH41', 'PH42', 'PH43', 'PH51', 'PH52', 'PH53'];
const {GLTFLoader} = await localImport(repo, 'node_modules/three/examples/jsm/loaders/GLTFLoader.js');
const original = {}, packages = {}, selected = new Set(ids);
for (const name of ['context', 'leg', 'support', 'routes', 'skin']) {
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
if (Object.keys(packages).length !== ids.length) {
  throw Error('Recheck right hindfoot inputs');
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
  const meshes = {}, neighbours = {}, devices = {}, screwFaces = {}, layers = {};
  rig.scene.traverseVisible(m => {
    if (!m.isMesh || !['body', 'tuber', 'wall', 'facet'].includes(m.userData.partOf)) return;
    (meshes[m.userData.partOf] ??= []).push({name: m.name, ...shape(m.geometry),
      matrix: m.matrixWorld.toArray()});
  });
  // Each uncut entity must keep the exact #248 surface, including its
  // index order and identity placement. Each is visible in a different shot.
  for (const stage of ['break', 'position', 'final']) {
    at(stage, .5);
    rig.scene.traverseVisible(m => {
      if (!m.isMesh || !selected.has(m.name)) return;
      neighbours[m.name] = {...shape(m.geometry), matrix: m.matrixWorld.toArray()};
    });
  }
  emit({source: {poseSha256: poseHash(board), overlaySha256: log.overlaySha256, ...files},
    meshes, neighbours});
  for (const shot of board.shots) {
    for (const f of [0, .05, .10, .17, .24, .33, .45, .55, .65, .76, .90]) {
      at(shot.key ?? shot.stage, f);
      rig.scene.traverseVisible(m => {
        if (!m.isMesh) return;
        let owner;
        for (let p = m; p && !owner; p = p.parent) owner = p.userData.partOf;
        const id = owner ? owner + '/' + m.name : m.name;
        if (m.userData.role === 'instrument' && !devices[id]) devices[id] = shape(m.geometry);
        if (m.name.match(/^plate-screw-\d+-cannulated$/)) screwFaces[m.name] = m.geometry.index.count / 3;
        if (m.name.match(/^flap-(skin|fat|fascia)$/) && !layers[m.name]) layers[m.name] = shape(m.geometry);
      });
    }
  }
  const probes = [];
  for (const [stage, fractions, tools, targets] of [
    ['unroof', [.276, .54, .835], ['heel-osteotome-edge'], ['wall', 'body']],
    ['jack', [.265, .51, .753], ['elevator-tip'], ['facet', 'body']],
    ['tug', [.255, .52, .69, .827], ['heel-forceps-tip-L', 'heel-forceps-tip-R'], ['tuber']]
  ]) {
    for (const fraction of fractions) {
      at(stage, fraction);
      for (const name of tools) {
        const m = rig.scene.getObjectByName(name);
        if (!m) continue;
        for (const target of targets) {
          const parent = rig.nodes.get(target).group;
          const matrix = parent.matrixWorld.clone().invert().multiply(m.matrixWorld);
          probes.push({stage, fraction, name, target, ...shape(m.geometry), matrix: matrix.toArray()});
        }
      }
    }
  }
  emit({devices, screwFaces, layers, probes});
}

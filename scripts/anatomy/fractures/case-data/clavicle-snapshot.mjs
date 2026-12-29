// Independent BP3D4 surfaces. The body source never receives a #248 contact offset.
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {loadSources, localImport, poseHash, sourceHash} from '../sources.mjs';

const [repo, path] = process.argv.slice(2);
const {sources, log} = await loadSources(repo);
const packed = a => Buffer.from(a.buffer, a.byteOffset, a.byteLength).toString('base64');
const shape = g => ({positions: packed(g.attributes.position.array),
  indices: g.index ? packed(Uint32Array.from(g.index.array)) : null});
const emit = record => process.stdout.write(JSON.stringify(record) + '\n');
const ids = ['FMA13322', 'FMA13395', 'FMA23130', 'FMA7486'];
const body = JSON.parse(readFileSync(join(repo, 'content/anatomy/manifest.json'), 'utf8')).models.body.bone;
if (log.sources.body.sha256 !== body.sha256 || body.sha256 !==
    '0200c9c1231233afdf40c488b5dd0708978e2770445b5bd5b1b2e233d750719e') throw Error('Unexpected body bone source');
const meshes = {};
for (const id of ids) {
  const g = sources.get(id);
  if ((g.index?.count ?? g.attributes.position.count) !== body.triangles[id] * 3) throw Error('Wrong BP3D4 count ' + id);
  meshes[id] = shape(g);
}
emit({sourceDigests: Object.fromEntries(Object.entries(log.sources).map(([k, v]) => [k, v.sha256])),
  overlaySha256: log.overlaySha256, meshes});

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
    rig.pose(board.shots.find(s => s.stage === stage), fraction, false);
    rig.scene.updateMatrixWorld(true);
  }
  at('break', 0);
  const neutral = {};
  rig.scene.traverseVisible(m => {
    if (!m.isMesh || !['bone', 'fragment'].includes(m.userData.role)) return;
    (neutral[m.userData.partOf] ??= []).push({name: m.name, ...shape(m.geometry),
      matrix: m.matrixWorld.toArray()});
  });
  emit({source: {poseSha256: poseHash(board), overlaySha256: log.overlaySha256, ...files}, meshes: neutral});
  at('hold', .5);
  const jaws = {}, clamps = {};
  for (const clamp of board.fx.clamps) {
    const root = rig.scene.getObjectByName(clamp.anchor);
    rig.scene.getObjectByName(clamp.id).traverseVisible(m => {
      if (!m.isMesh || m.userData.partOf !== clamp.id) return;
      clamps[clamp.id + '/' + m.name] = shape(m.geometry);
    });
    for (const side of ['L', 'R']) {
      const name = clamp.id + '-tip-' + side;
      const m = rig.scene.getObjectByName(name);
      if (m?.userData.partOf !== clamp.id) throw Error('Unknown clamp tip ' + name);
      const matrix = root.matrixWorld.clone().invert().multiply(m.matrixWorld);
      jaws[name] = {anchor: clamp.anchor, ...shape(m.geometry), matrix: matrix.toArray()};
    }
  }
  at('locked', .5);
  const screws = {};
  rig.scene.traverseVisible(m => {
    if (m.isMesh && m.name.endsWith('-cannulated')) {
      screws[m.name] = (m.geometry.index?.count ?? m.geometry.attributes.position.count) / 3;
    }
  });
  const fourth = rig.scene.getObjectByName('plate-screw-4-cannulated');
  emit({screws, jaws, clamps, fourth: {...shape(fourth.geometry), matrix: fourth.matrixWorld.toArray()}});
}

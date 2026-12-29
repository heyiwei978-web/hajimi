// Real source surfaces and independent lateral and medial ankle fragments.
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {loadSources, localImport, poseHash, sourceHash} from '../sources.mjs';

const [repo, path] = process.argv.slice(2);
const {sources, log} = await loadSources(repo);
const packed = a => Buffer.from(a.buffer, a.byteOffset, a.byteLength).toString('base64');
const shape = g => ({positions: packed(g.attributes.position.array),
  indices: g.index ? packed(Uint32Array.from(g.index.array)) : null});
const emit = record => process.stdout.write(JSON.stringify(record) + '\n');
const ids = ['UM2', 'UM3', 'UM34', 'UM35', 'UM36', 'NRSF', 'LGTTN', 'LGTTC', 'LGTTA', 'LGTTP'];
emit({sourceDigests: Object.fromEntries(Object.entries(log.sources).map(([k, v]) => [k, v.sha256])), overlaySha256: log.overlaySha256,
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
    rig.pose(board.shots.find(s => s.stage === stage), fraction, false);
    rig.scene.updateMatrixWorld(true);
  }
  at('break', 0);
  const meshes = {};
  rig.scene.traverseVisible(m => {
    if (!m.isMesh || !['bone', 'fragment'].includes(m.userData.role)) return;
    (meshes[m.userData.partOf] ??= []).push({name: m.name, ...shape(m.geometry),
      matrix: m.matrixWorld.toArray()});
  });
  emit({source: {poseSha256: poseHash(board), overlaySha256: log.overlaySha256, ...files}, meshes});
  const strips = {};
  for (const side of ['outer', 'inner']) {
    const shot = board.shots.find(s => s.field === side && s.stage === 'skin');
    if (!shot) throw Error('Missing portal ' + side);
    rig.pose(shot, 0, false);
    strips[side] = {};
    rig.scene.traverseVisible(m => {
      if (!m.isMesh || !['skin','fat','muscle','fascia'].includes(m.userData.role)) return;
      if (m.userData.partOf !== side + '-window-' + m.userData.role) throw Error('Mixed ankle fields');
      strips[side][m.userData.role] = shape(m.geometry);
    });
  }
  at('locked', .5);
  const screws = {};
  rig.scene.traverseVisible(m => {
    if (m.isMesh && m.name.endsWith('-cannulated')) {
      screws[m.name] = (m.geometry.index?.count ?? m.geometry.attributes.position.count) / 3;
    }
  });
  emit({strips, screws});
}

// Uncut source triangles, neutral fragments and undeformed incision strips.
// Projection-only overlays never become operative surfaces in this export.
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {loadSources, localImport, poseHash, sourceHash} from '../sources.mjs';

const [repo, path] = process.argv.slice(2);
const {sources, log} = await loadSources(repo);
const packed = data => Buffer.from(data.buffer, data.byteOffset, data.byteLength).toString('base64');
const shape = g => ({positions: packed(g.attributes.position.array),
  indices: g.index ? packed(Uint32Array.from(g.index.array)) : null});
const emit = record => process.stdout.write(JSON.stringify(record) + '\n');
const ids = ['UM42', 'UM1', 'UM33'];
emit({overlaySha256: log.overlaySha256, meshes: Object.fromEntries(ids.map(id => [id, shape(sources.get(id))]))});
if (path) {
  const board = JSON.parse(readFileSync(path, 'utf8').replace(/^\uFEFF/, ''));
  const {fractureRig} = await localImport(repo, 'js/anatomy-fracture-rig.mjs');
  const rig = fractureRig(board, sources);
  const bodies = ['cartilage','head','shaft','lesser','pelvis'];
  function collect() {
    rig.scene.updateMatrixWorld(true);
    const meshes = {};
    rig.scene.traverseVisible(m => {
      if (!m.isMesh || !bodies.includes(m.userData.partOf)) return;
      (meshes[m.userData.partOf] ??= []).push({
        name: m.name, ...shape(m.geometry), matrix: m.matrixWorld.toArray()});
    });
    return meshes;
  }
  rig.pose(board.shots[0], 0, false);
  const meshes = collect();
  for (const name of bodies) if (!meshes[name]) throw Error('Missing neutral surface ' + name);
  const code = ['bone','rig','window'].map(name => 'anatomy-fracture-' + name + '.mjs');
  const modules = [...code, 'anatomy-transport.mjs', 'anatomy-instruments.mjs'];
  emit({poseSha256: poseHash(board), meshes,
    files: Object.fromEntries(modules.map(name => [name, sourceHash(join(repo, 'js', name))]))});
  rig.pose(board.shots.find(s => s.stage === 'skin'), 0, false);
  const strips = {};
  rig.field.root.traverseVisible(m => {
    if (m.isMesh && ['skin','fat','muscle','fascia'].includes(m.userData.role)) {
      strips[m.userData.role] = shape(m.geometry);
    }
  });
  emit({strips});
  rig.pose(board.shots.find(s => s.stage === 'locked'), .5, false);
  rig.scene.updateMatrixWorld(true);
  const nail = rig.scene.getObjectByName('pfna-nail-fenestrated');
  const cap = rig.scene.getObjectByName('pfna-cap-threaded');
  const relative = nail.matrixWorld.clone().invert().multiply(cap.matrixWorld);
  emit({nail: shape(nail.geometry), cap: {...shape(cap.geometry), matrix: relative.toArray()}});
}

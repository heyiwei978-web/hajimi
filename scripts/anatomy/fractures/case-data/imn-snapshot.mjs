// Read the same centreline, changing nail buffers and reduction poses as the scene.
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {hash, loadSources, localImport, poseHash, sourceHash} from '../sources.mjs';

const [repo, path] = process.argv.slice(2);
const board = JSON.parse(readFileSync(path, 'utf8').replace(/^\uFEFF/, ''));
const {sources, log} = await loadSources(repo);
const {fractureRig} = await localImport(repo, 'js/anatomy-fracture-rig.mjs');
const {nailPath} = await localImport(repo, 'js/anatomy-fracture-imn.mjs');
const {nailSystem} = await localImport(repo, 'js/anatomy-fracture-nail.mjs');
const packed = a => Buffer.from(a.buffer, a.byteOffset, a.byteLength).toString('base64');
const shape = g => ({positions: packed(g.attributes.position.array),
  indices: g.index ? packed(Uint32Array.from(g.index.array)) : null});
const emit = record => process.stdout.write(JSON.stringify(record) + '\n');
const modules = ['bone','window','rig','imn','nail','ream','clamp'].map(name => 'anatomy-fracture-' + name + '.mjs');
modules.push('anatomy-transport.mjs', 'anatomy-instruments.mjs');
emit({source: {poseSha256: poseHash(board), overlaySha256: log.overlaySha256,
  ...Object.fromEntries(modules.map(name => [name, sourceHash(join(repo, 'js', name))]))},
  meshes: Object.fromEntries(['UM42','UM1','UM33','UM2','UM3','UM4'].map(id => [id, shape(sources.get(id))]))});
const rig = fractureRig(board, sources);
function at(stage, f) {
  rig.pose(board.shots.find(s => s.stage === stage), f, false);
  rig.scene.updateMatrixWorld(true);
}
at('break', 0);
const meshes = {};
rig.scene.traverseVisible(m => {
  if (!m.isMesh || !['head','shaft','cartilage','pelvis'].includes(m.userData.partOf)) return;
  (meshes[m.userData.partOf] ??= []).push({name: m.name, ...shape(m.geometry),
    matrix: m.matrixWorld.toArray()});
});
emit({meshes});
at('skin', 0);
const strips = {};
rig.field.root.traverseVisible(m => {
  if (m.isMesh && ['skin','fat','muscle','fascia'].includes(m.userData.role)) {
    strips[m.userData.role] = shape(m.geometry);
  }
});
emit({strips});

const spec = board.fx.nail;
const canal = nailPath(spec);
const system = nailSystem(spec);
const nail = system.root.getObjectByName('imn-nail-fenestrated');
const cap = system.root.getObjectByName('imn-cap-threaded');
const sample = f => {
  system.update('nail', f);
  return hash(nail.geometry.attributes.position.array);
};
const fractions = [.05, .13, .18, .22, .26, .32, .41, .472, .612, .752, .88];
const hashes = fractions.map(sample);
if (new Set(hashes).size < 5 || !fractions.toReversed().every((f, i) =>
    sample(f) === hashes[hashes.length - 1 - i])) throw Error('Incorrect dynamic nail replay');
system.update('locked', .5);
const relative = nail.matrixWorld.clone().invert().multiply(cap.matrixWorld);
const locks = {};
for (const id of ['proximal','distal']) {
  const g = system.root.getObjectByName('imn-' + id + '-lock-threaded').geometry;
  locks[id] = {count: g.index.count / 3, center: canal.point(spec[id].at).toArray()};
}
const spacing = .25;
const line = Array.from({length: 1 + Math.ceil((spec.length + 8) / spacing)},
  (_, i) => canal.point(i * spacing).toArray());
emit({nail: shape(nail.geometry), cap: {...shape(cap.geometry), matrix: relative.toArray()},
  locks, spacing, line, deformation: {fractions, hashes, reversedReplay: true}});

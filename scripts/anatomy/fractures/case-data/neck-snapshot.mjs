// Emit a small set of raw and posed surfaces for independent origin checks.
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {hash, loadSources, localImport, poseHash, sourceHash} from '../sources.mjs';

const [repo, boardPath] = process.argv.slice(2);
const {sources, log} = await loadSources(repo);
const {fractureRig} = await localImport(repo, 'js/anatomy-fracture-rig.mjs');
const raw = readFileSync(boardPath);
const initial = JSON.parse(raw.toString().replace(/^\uFEFF/, ''));
const packed = data => Buffer.from(data.buffer, data.byteOffset, data.byteLength).toString('base64');
function shape(g) {
  return {positions: packed(g.attributes.position.array),
    indices: g.index ? packed(Uint32Array.from(g.index.array)) : null};
}
function dump(x) { process.stdout.write(JSON.stringify(x) + '\n'); }
const ids = ['UM42', 'UM1', 'UM33'];
dump({type: 'source', log, boardSha256: hash(raw), poseSha256: poseHash(initial),
  duration: initial.shots.reduce((n, s) => n + s.seconds, 0),
  files: Object.fromEntries(['fracture-bone','fracture-window','fracture-rig','fracture-screws',
    'instruments','transport'].map(name => {
    const file = 'anatomy-' + name + '.mjs';
    return [file, sourceHash(join(repo, 'js', file))];
  })),
  meshes: Object.fromEntries(ids.map(id => [id, shape(sources.get(id))]))});
const alignedOnly = process.argv.includes('--aligned-only');
const sizes = alignedOnly ? [initial.fx.window.extent] : [30, 35, 36, 72.4];
for (const extent of sizes) {
  const board = structuredClone(initial);
  board.fx.window.extent = extent;
  const rig = fractureRig(board, sources);
  function collect(names, inverse) {
    const meshes = {};
    rig.scene.traverseVisible(m => {
      if (!m.isMesh || !names.includes(m.userData.partOf)) return;
      const world = m.matrixWorld.clone();
      if (inverse) world.premultiply(inverse);
      (meshes[m.userData.partOf] ??= []).push({name: m.name, ...shape(m.geometry), matrix: world.toArray()});
    });
    return meshes;
  }
  if (alignedOnly || extent === 30) {
    rig.pose(board.shots[0], 0, false);
    rig.scene.updateMatrixWorld(true);
    dump({type: 'assembled', meshes: collect(['cartilage', 'head', 'pelvis', 'shaft'])});
  }
  if (alignedOnly) {
    // Keep the undeformed material coordinates and original triangle IDs so
    // the rules can distinguish each of the three ports on the same mesh.
    rig.pose(board.shots[2], 0, false);
    const meshes = {};
    rig.field.root.traverseVisible(m => {
      if (m.isMesh && ['skin','fat','muscle','fascia'].includes(m.userData.role)) {
        meshes[m.userData.role] = shape(m.geometry);
      }
    });
    dump({type: 'strips', meshes});
    break;
  }
  rig.pose(board.shots[2], 0, false);
  rig.scene.updateMatrixWorld(true);
  const inverse = rig.field.mount.matrixWorld.clone().invert();
  const names = ['shaft', 'window-skin', 'window-fat', 'window-fascia', 'window-muscle', 'window-periosteum'];
  dump({type: 'window', extent, meshes: collect(names, inverse)});
}

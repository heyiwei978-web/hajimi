// Probe the three tube pieces of one continuous thread in their common frame.
// An identical rigid transform of all three pieces leaves incidence unchanged.
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {once} from 'node:events';
import {localImport, sourceHash, hash} from '../sources.mjs';

const [repo, path, rate] = process.argv.slice(2);
const body = readFileSync(path);
const board = JSON.parse(body);
const T = await localImport(repo, 'node_modules/three/build/three.module.js');
const {sutureSystem} = await localImport(repo, 'js/anatomy-fracture-suture.mjs');
const group = new T.Group();
const system = sutureSystem(board.fx.suture, new Map([['tuberosity', {group}]]), board.fx.plate);
const names = ['upper', 'lower', 'tunnel'];
const strands = names.map(k => system.root.getObjectByName('suture-thread-' + k));
const pack = a => Buffer.from(a.buffer, a.byteOffset, a.byteLength).toString('base64');
const send = async v => {
  if (!process.stdout.write(JSON.stringify(v) + '\n')) await once(process.stdout, 'drain');
};
if (board.id !== 'fx-proximal-humerus-plate' || Number(rate) !== 120) throw Error('Unexpected strand inputs');
await send({board: hash(body), module: sourceHash(join(repo, 'js/anatomy-fracture-suture.mjs')), names,
  indices: strands.map(m => pack(Uint32Array.from(m.geometry.index.array)))});
const identity = new T.Matrix4();
for (const shot of board.shots) {
  if (!['suturePass', 'suturePull', 'sutureTie'].includes(shot.stage)) continue;
  const n = Math.ceil(shot.seconds * Number(rate));
  for (let i = 0; i <= n; i++) {
    system.update(shot.stage, i / n);
    if (!system.root.visible) continue;
    for (const m of strands) {
      if (m.parent !== system.root || !m.matrix.equals(identity)) throw Error('Unexpected strand transform');
    }
    await send({stage: shot.stage, t: i / n,
      positions: strands.map(m => m.visible ? pack(m.geometry.attributes.position.array) : null)});
  }
}

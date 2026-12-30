// Reproduce the two contact schedules in the live rig. A nonsingular affine
// transform preserves self-incidence, so stream each distinct local tube once.
import {once} from 'node:events';
import {readFileSync} from 'node:fs';
import {schedule} from '../collector.mjs';
import {hash, loadSources, localImport, poseHash} from '../sources.mjs';

const [repo, path, selected, ...policies] = process.argv.slice(2);
const input = readFileSync(path);
const board = JSON.parse(input);
const extras = [];
if (board.id !== 'fx-patella-tension-band') throw Error('Wrong board');
for (const file of policies) {
  const policy = JSON.parse(readFileSync(file, 'utf8'));
  if (policy.source.poseSha256 !== poseHash(board)) throw Error('Different pose input');
  extras.push(...policy.times, ...policy.rules.flatMap(r => [r.start, r.end]));
}
const plans = [schedule(board.shots, 24, null, extras), schedule(board.shots, 120, selected, extras)];
const {sources} = await loadSources(repo);
const {fractureRig} = await localImport(repo, 'js/anatomy-fracture-rig.mjs');
const rig = fractureRig(board, sources);
const send = async obj => {
  if (!process.stdout.write(JSON.stringify(obj) + '\n')) await once(process.stdout, 'drain');
};
const raw = a => Buffer.from(a.buffer, a.byteOffset, a.byteLength);
const names = ['patella-band-wire', 'patella-pin-1-wire', 'patella-pin-2-wire'];
const seen = new Set(), topology = new Set(), index = new Map();
const counts = {}, lengths = {};
await send({boardSha256: hash(input), poseSha256: poseHash(board), selected: plans[1].selected, names});
for (const plan of plans) {
  const total = counts[plan.hz] = {};
  lengths[plan.hz] = plan.frames.length;
  for (const {shot, t, fraction} of plan.frames) {
    const stage = board.shots[shot - 1];
    rig.pose(stage, fraction, false);
    rig.scene.updateMatrixWorld(true);
    const emitted = new Set(), batch = [];
    rig.scene.traverseVisible(m => {
      if (!m.isMesh || !names.includes(m.name)) return;
      if (emitted.has(m.name)) throw Error('Duplicated tube ' + m.name);
      emitted.add(m.name);
      if (m.isSkinnedMesh || m.isInstancedMesh || m.morphTargetInfluences?.length ||
          !(Math.abs(m.matrixWorld.determinant()) > 1e-12)) throw Error('Unexpected tube transform');
      const g = m.geometry, v = g.attributes.position;
      if (v.isInterleavedBufferAttribute || !(v.array instanceof Float32Array) || !g.index) {
        throw Error('Expected indexed float tube');
      }
      const first = g.drawRange.start, size = Math.min(g.index.count - first, g.drawRange.count);
      if (!size) return;
      if (first % 3 || size % 3 || size < 0) throw Error('Incomplete face');
      const active = g.index.array.subarray(first, first + size);
      const triangles = raw(Uint32Array.from(active));
      const faces = hash(triangles), vertices = raw(v.array), geometry = hash(vertices);
      const key = [m.name, first, faces, geometry].join('/');
      const entity = total[m.name] ??= {};
      entity[shot] = (entity[shot] ?? 0) + 1;
      if (seen.has(key)) return;
      seen.add(key);
      const entry = {name: m.name, t, shot, first: first / 3, faces, geometry, positions: vertices.toString('base64')};
      if (!topology.has(faces)) {
        entry.indices = triangles.toString('base64');
        topology.add(faces);
      }
      index.set(m.name, (index.get(m.name) ?? 0) + 1);
      batch.push(entry);
    });
    for (const row of batch) await send(row);
  }
}
await send({counts, lengths, distinct: Object.fromEntries(index)});

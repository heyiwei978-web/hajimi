// Compare whole physical poses. A change of camera, label or material does
// not invalidate a cached pair of surfaces. Every instant is still classified.
import {readFileSync} from 'node:fs';
import {collector, schedule} from '../collector.mjs';
import {hash, loadSources, localImport, poseHash} from '../sources.mjs';

const [repo, path, ...policies] = process.argv.slice(2);
const body = readFileSync(path);
const board = JSON.parse(body.toString('utf8').replace(/^\uFEFF/, ''));
if (board.id !== 'fx-distal-radius-plate' || policies.length !== 2) throw Error('Unexpected wrist inputs');
const extras = [];
for (const file of policies) {
  const policy = JSON.parse(readFileSync(file, 'utf8'));
  if (policy.source.poseSha256 !== poseHash(board)) throw Error('Different pose input');
  extras.push(...policy.times, ...policy.rules.flatMap(r => [r.start, r.end]));
}
const plan = schedule(board.shots, 24, null, extras);
const {sources} = await loadSources(repo);
const T = await localImport(repo, 'node_modules/three/build/three.module.js');
const {fractureRig} = await localImport(repo, 'js/anatomy-fracture-rig.mjs');
const capture = collector(T, fractureRig(board, sources), board, plan);
const inventory = capture.inventory();
if (inventory.warnings.length) throw Error(inventory.warnings.join(', '));
const prior = new Map(), unique = new Set(), active = {}, counts = {};
let repeats = 0, previous, linked = 0;
const transforms = new Set();
const projection = new Set();
const projectionShapes = new Set();
for (const {shot, t, poses} of capture.replay()) {
  const groups = new Map(), rows = [];
  for (const [id, data] of Object.entries(poses)) {
    const obj = capture.objects[id];
    const owner = obj.partOf ?? id;
    const pos = data.positions;
    const geometry = pos?.reuse ? prior.get(id) : pos ? hash(pos.f32) : obj.mesh;
    if (!geometry) throw Error('Missing deformation on ' + id);
    prior.set(id, geometry);
    rows.push([id, geometry, data.matrix ?? data, data.faceRange ?? null]);
    if (!groups.has(owner)) groups.set(owner, []);
    groups.get(owner).push(id);
  }
  const distal = poses['distal/distal-cortex'];
  const hand = ['carpus/FMA23889', 'metacarpals/FMA9612', 'digits/FMA23914'];
  const transform = JSON.stringify(distal);
  if (!Array.isArray(distal) || !hand.every(id => JSON.stringify(poses[id]) === transform)) {
    throw Error('Distal radius and hand motion differ at ' + t);
  }
  linked++;
  transforms.add(transform);
  const key = hash(JSON.stringify(rows));
  if (board.shots[shot - 1].timing === 'projection') {
    projection.add(shot);
    projectionShapes.add(key);
  }
  if (previous === key) repeats++;
  previous = key;
  unique.add(key);
  counts[shot] = (counts[shot] || 0) + 1;
  for (const [name, members] of groups) {
    const table = active[name] ??= {};
    const item = table[shot] ??= {first: t, last: t, samples: 0, peakMembers: 0};
    item.last = t;
    item.samples++;
    item.peakMembers = Math.max(item.peakMembers, members.length);
  }
}
console.log(JSON.stringify({boardSha256: hash(body), poseSha256: poseHash(board),
  samples: plan.frames.length, shotSamples: counts, distinctSurfacePoses: unique.size,
  projectionShots: [...projection], distinctProjectionPoses: projectionShapes.size,
  repeatedConsecutiveSurfacePoses: repeats, linked, distinctHandPoses: transforms.size, active}));

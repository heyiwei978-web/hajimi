// Compare whole physical poses. A change of camera, label or material does
// not invalidate a cached pair of surfaces. Every instant is still classified.
import {readFileSync} from 'node:fs';
import {collector, schedule} from '../collector.mjs';
import {hash, loadSources, localImport, poseHash} from '../sources.mjs';

const [repo, path, ...policies] = process.argv.slice(2);
const body = readFileSync(path);
const board = JSON.parse(body.toString('utf8').replace(/^\uFEFF/, ''));
if (board.id !== 'fx-calcaneus-plate' || policies.length !== 2) throw Error('Unexpected calcaneus inputs');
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
const rig = fractureRig(board, sources);
const capture = collector(T, rig, board, plan);
const inventory = capture.inventory();
if (inventory.warnings.length) throw Error(inventory.warnings.join(', '));
const prior = new Map(), unique = new Set(), active = {}, counts = {};
let repeats = 0, previous;
const tracked = ['body', 'tuber', 'wall', 'facet'];
const matrices = new Map(tracked.map(name => [name, new Set()]));
const bodyPoses = new Set();
const bodyTracks = [];
const moving = new Map();
const offsets = new Map();
let maxOffsetError = 0;
let linked = 0, aligned = 0, maxTrackError = 0, maxImplantError = 0;
const fixed = new Map();
const matrix = m => new T.Matrix4().fromArray(m.matrix ?? m);
const dist = (a, b) => Math.max(...a.elements.map((x, i) => Math.abs(x - b.elements[i])));
const identity = new T.Matrix4();
function ease(x) {
  const u = Math.min(1, Math.max(0, x));
  return u < .5 ? 2 * u ** 2 : 1 - 2 * (1 - u) ** 2;
}
const starts = new Map();
let cursor = 0;
for (const shot of board.shots) {
  starts.set(shot.key ?? shot.stage, [cursor, shot.seconds]);
  cursor = Math.round((cursor + shot.seconds) * 1e9) / 1e9;
}
const knots = new Map(board.fx.motions.map(track => [track.id, track.keys.map(([when, p, angles]) => {
  let time = when;
  if (typeof when === 'string') {
    const [stage, fraction] = when.split(':');
    const [start, seconds] = starts.get(stage);
    time = start + Number(fraction ?? 0) * seconds;
  }
  return {time, position: new T.Vector3(...p),
    q: new T.Quaternion().setFromEuler(new T.Euler(...angles.map(x => x * Math.PI / 180), 'ZXY'))};
})]));
function predict(id, time) {
  if (id === 'body') return identity;
  const list = knots.get(id), pivot = new T.Vector3(...board.fx.motions.find(m => m.id === id).pivot);
  const i = list.findLastIndex(x => x.time <= time);
  const l = list[i], r = list[i + 1] ?? l;
  const f = l === r ? 0 : ease((time - l.time) / (r.time - l.time));
  const q = new T.Quaternion().slerpQuaternions(l.q, r.q, f);
  const p = new T.Vector3().lerpVectors(l.position, r.position, f).add(pivot);
  return new T.Matrix4().makeRotationFromQuaternion(q).setPosition(p.sub(pivot.applyQuaternion(q)));
}
for (const {shot, t, poses} of capture.replay()) {
  const groups = new Map(), rows = [];
  for (const [id, data] of Object.entries(poses)) {
    const obj = capture.objects[id];
    const owner = obj.partOf ?? id;
    const pos = data.positions;
    const geometry = pos?.reuse ? prior.get(id) : pos ? hash(pos.f32) : obj.mesh;
    if (!geometry) throw Error('Missing deformation on ' + id);
    prior.set(id, geometry);
    if (pos) {
      if (!moving.has(owner)) moving.set(owner, new Set());
      moving.get(owner).add(geometry);
    }
    rows.push([id, geometry, data.matrix ?? data, data.faceRange ?? null]);
    if (!groups.has(owner)) groups.set(owner, []);
    groups.get(owner).push(id);
  }
  const transforms = tracked.map(name => {
    const cortex = poses[name + '/' + name + '-cortex'];
    if (!Array.isArray(cortex)) throw Error('Missing rigid cortex ' + name + ' at ' + t);
    const reference = JSON.stringify(cortex);
    // Cut beds have a fixed local displacement along each fracture normal.
    // Verify rigid motion with that displacement, including both secondary cuts.
    const world = new T.Matrix4().fromArray(cortex);
    for (const member of groups.get(name)) {
      const matrix = poses[member];
      if (!Array.isArray(matrix)) throw Error('Non-rigid surface on ' + member);
      if (!offsets.has(member)) {
        offsets.set(member, world.clone().invert().multiply(new T.Matrix4().fromArray(matrix)));
      }
      const predicted = world.clone().multiply(offsets.get(member)).elements;
      maxOffsetError = Math.max(maxOffsetError, ...matrix.map((x, i) => Math.abs(x - predicted[i])));
      if (maxOffsetError > 1e-9) throw Error('Misaligned fragment on ' + member);
    }
    matrices.get(name).add(reference);
    return cortex;
  });
  bodyPoses.add(JSON.stringify(transforms));
  bodyTracks.push([t, ...transforms]);
  const key = hash(JSON.stringify(rows));
  const stage = board.shots[shot - 1].stage;
  linked++;
  for (const [i, name] of tracked.entries()) {
    maxTrackError = Math.max(maxTrackError, dist(predict(name, t), matrix(transforms[i])));
  }
  if (maxTrackError > 1e-8) throw Error('Unexpected motion at ' + t);
  for (const {id, source, show} of board.fx.bones) {
    const m = poses[id + '/' + source];
    if (!m) {
      if (!show) throw Error('Missing persistent surface ' + source);
    } else if (!Array.isArray(m) || dist(matrix(m), identity) > 1e-9 || (show && !show.includes(stage))) {
      throw Error('Unexpected adjacent surface motion or visibility for ' + source);
    }
  }
  if (shot >= 12) {
    if (transforms.some(m => dist(matrix(m), identity) > 1e-9)) throw Error('Unreduced at ' + t);
    aligned++;
  }
  if (shot >= 18) {
    for (const owner of ['plate-body', ...[1, 2, 3, 4].map(i => 'plate-screw-' + i)]) {
      const [id] = groups.get(owner);
      const m = matrix(poses[id]);
      if (!fixed.has(id)) fixed.set(id, m);
      maxImplantError = Math.max(maxImplantError, dist(m, fixed.get(id)));
      if (maxImplantError > 1e-9) throw Error('Unstable implant ' + id);
    }
    if (shot > 18 && groups.has('plate-temp')) throw Error('Temporary wire still visible');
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
// End-frame holds keep the entire adjacent skeleton visible. Check both
// the owner inventory and the exact material opacity on all four instants.
const holds = [];
for (const [index, offset] of [[0, 0], [0, .4], [21, -.42], [21, 0]]) {
  const shot = board.shots[index];
  const f = (index === 0 ? 0 : 1) + offset / shot.seconds;
  const expected = board.fx.bones.filter(b => !b.show || b.show.includes(shot.stage));
  rig.pose(shot, f, false);
  const found = new Set();
  rig.scene.traverseVisible(m => {
    if (!m.isMesh) return;
    const item = expected.find(b => b.id === m.userData.partOf && b.source === m.name);
    if (!item) return;
    if (!(Math.abs(m.material.opacity - (item.opacity ?? 1)) <= 1e-9)) throw Error('Faded at hold ' + item.id);
    found.add(item.id);
  });
  if (found.size !== expected.length || found.size !== (index ? 28 : 27)) throw Error('Incomplete heel hold');
  holds.push({shot: index + 1, second: Math.round(rig.clock.elapsed(shot, f) * 1e9) / 1e9, neighbours: found.size});
}
console.log(JSON.stringify({holds, boardSha256: hash(body), poseSha256: poseHash(board),
  samples: plan.frames.length, shotSamples: counts, distinctSurfacePoses: unique.size,
  linked, aligned, maxTrackError, maxImplantError,
  repeatedConsecutiveSurfacePoses: repeats, distinctBodyPoses: bodyPoses.size,
  distinctMatrices: Object.fromEntries([...matrices].map(([name, set]) => [name, set.size])),
  deformationCounts: Object.fromEntries([...moving].map(([name, set]) => [name, set.size])),
  bodyTrackSha256: hash(JSON.stringify(bodyTracks)), maxOffsetError, active}));

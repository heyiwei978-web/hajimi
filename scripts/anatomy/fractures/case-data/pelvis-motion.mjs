// Compare whole physical poses. A change of camera, label or material does
// not invalidate a cached pair of surfaces. Every instant is still classified.
import {readFileSync} from 'node:fs';
import {collector, schedule} from '../collector.mjs';
import {hash, loadSources, localImport, poseHash} from '../sources.mjs';

const [repo, path, ...policies] = process.argv.slice(2);
const body = readFileSync(path);
const board = JSON.parse(body.toString('utf8').replace(/^\uFEFF/, ''));
if (board.id !== 'fx-pelvis-external-fixator' || policies.length !== 2) throw Error('Unexpected pelvis inputs');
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
let repeats = 0, previous;
const tracked = ['rightWing', 'rami', 'leftWing', 'sacrum', 'leftFemur', 'rightFemur'];
const {pelvicTracks} = await localImport(repo, 'js/anatomy-fracture-pelvis-pin.mjs');
const boneParts = new Map(board.fx.bones.map(b => [b.id, b.source]));
const clamp = u => Math.min(1, Math.max(0, u));
const vec = v => new T.Vector3(...v);
const sleeves = pelvicTracks.map((p, i) => vec(p.entry).addScaledVector(vec(p.direction), i % 2 ? -72 : -45));
const barY = Math.round(Math.min(...sleeves.map(v => v.y))-19);
const barZ = Math.round(Math.max(...sleeves.map(v => v.z))+28.5);
const seats = sleeves.map((v, i) =>
  new T.Vector3(Math.sign(v.x)*Math.round(Math.abs(v.x)+(i%2 ? 15 : -11)), barY, barZ));
const pinCounts = [0, 0, 0, 0], boltCounts = [0, 0, 0, 0];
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
  if (id === 'rightFemur') id = 'rightWing';
  if (id !== 'rightWing') return identity;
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
    const cortex = poses[name + '/' + (boneParts.get(name) ?? name + '-cortex')];
    if (!Array.isArray(cortex)) throw Error('Missing rigid cortex ' + name + ' at ' + t);
    const reference = JSON.stringify(cortex);
    // Cut beds have a fixed local displacement along each fracture normal.
    // Verify rigid motion with that displacement, including the two ramus sections.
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
  const f = plan.frames[linked].fraction;
  linked++;
  for (const [i, name] of tracked.entries()) {
    maxTrackError = Math.max(maxTrackError, dist(predict(name, t), matrix(transforms[i])));
  }
  if (maxTrackError > 1e-8) throw Error('Unexpected motion at ' + t);
  if (shot >= 8) {
    if (transforms.some(m => dist(matrix(m), identity) > 1e-9)) throw Error('Unreduced at ' + t);
    aligned++;
  }
  const check = (id, visible, expected) => {
    const m = poses[id];
    if (Boolean(m) !== visible) throw Error('Visibility of ' + id + ' at ' + t);
    if (visible) {
      maxImplantError = Math.max(maxImplantError, dist(matrix(m), expected));
      if (maxImplantError > 1e-7) throw Error('Check ' + id + ' at ' + t + ', error ' + maxImplantError);
    }
  };
  const placed = (number, start = 0) => shot > number || (shot === number && f > start);
  for (const [i, track] of pelvicTracks.entries()) {
    const n = i+1;
    const pin = 'pelvic-pin-' + n, bolt = 'pelvic-bolt-' + n, clampId = 'pelvic-clamp-' + n;
    const pinLive = placed(8+i), boltLive = placed(14+i);
    if (pinLive) pinCounts[i]++;
    if (boltLive) boltCounts[i]++;
    const progress = shot === 8+i ? f : 1;
    const u = clamp((progress-.18)/.6);
    const lead = u < .14 ? u*u/.28 : u > .86 ? .86-(1-u)**2/.28 : u-.07;
    const advance = track.depth*lead/.86-214*(1-clamp(progress/.18))**3;
    const z = vec(track.direction), x = new T.Vector3(1, 0, 0).projectOnPlane(z).normalize();
    const angle = 2*Math.PI*(Math.max(0, advance)-track.depth)/track.pitch;
    const tip = vec(track.entry).addScaledVector(z, advance);
    const predicted = new T.Matrix4().makeBasis(x, z.clone().cross(x), z)
      .multiply(new T.Matrix4().makeRotationZ(angle)).setPosition(tip);
    check(pin+'/'+pin+'-threaded', pinLive, predicted);
    const lock = shot === 14+i ? f : 1;
    const twist = ease(clamp((lock-.28)/.54));
    const sleeve = sleeves[i].clone().addScaledVector(z, -273*(1-clamp(((shot===12 ? f : 1)-.214*i)/.35))**3);
    const collet = new T.Matrix4().compose(sleeve,
      new T.Quaternion().setFromUnitVectors(new T.Vector3(0, 0, 1), z.clone().negate()),
      new T.Vector3(1+.044*(1-(boltLive ? twist : 0)), 1+.044*(1-(boltLive ? twist : 0)), 1));
    check(clampId+'/'+clampId+'-collet', placed(12, .214*i), collet);
    const seat = seats[i].clone().add(new T.Vector3(0, -11.3, 7.84+3.1*(1-twist)+238*(1-clamp(lock/.28))**3));
    check(bolt+'/'+bolt+'-socket-head', boltLive, new T.Matrix4().makeRotationZ(-4*Math.PI*twist).setPosition(seat));
  }
  const z = barZ+(shot === 13 ? 265*(1-clamp(f/.55))**3 : 0);
  check('pelvic-bar/pelvic-bar-beam', placed(13), new T.Matrix4().makeRotationY(Math.PI/2).setPosition(0, barY, z));
  if (shot >= 18) {
    for (const [id, data] of Object.entries(poses)) {
      if (!id.startsWith('pelvic-')) continue;
      if (capture.objects[id].role !== 'implant') throw Error('Unexpected retained instrument ' + id);
      if (!fixed.has(id)) fixed.set(id, matrix(data));
      if (dist(matrix(data), fixed.get(id)) > 1e-9) throw Error('Unstable implant ' + id);
    }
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
  linked, aligned, maxTrackError, maxImplantError, pinCounts, boltCounts, fixedMembers: fixed.size,
  repeatedConsecutiveSurfacePoses: repeats, distinctBodyPoses: bodyPoses.size,
  distinctMatrices: Object.fromEntries([...matrices].map(([name, set]) => [name, set.size])),
  deformationCounts: Object.fromEntries([...moving].map(([name, set]) => [name, set.size])),
  bodyTrackSha256: hash(JSON.stringify(bodyTracks)), maxOffsetError, active}));

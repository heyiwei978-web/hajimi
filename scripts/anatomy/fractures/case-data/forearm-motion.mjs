// Compare whole physical poses. A change of camera, label or material does
// not invalidate a cached pair of surfaces. Every instant is still classified.
import {readFileSync} from 'node:fs';
import {collector, schedule} from '../collector.mjs';
import {hash, loadSources, localImport, poseHash} from '../sources.mjs';

const [repo, path, ...policies] = process.argv.slice(2);
const body = readFileSync(path);
const board = JSON.parse(body.toString('utf8').replace(/^\uFEFF/, ''));
if (board.id !== 'fx-forearm-both-bone-plate' || policies.length !== 2) throw Error('Unexpected forearm inputs');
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
const tracked = ['uProx', 'uDist', 'rProx', 'rDist'];
const matrices = new Map(tracked.map(name => [name, new Set()]));
const bodyPoses = new Set();
const bodyTracks = [];
const moving = new Map();
const offsets = new Map();
let maxOffsetError = 0;
const matrix = data => new T.Matrix4().fromArray(data.matrix ?? data);
const vector = data => new T.Vector3().fromArray(data);
const residual = (a, b) => Math.max(...a.elements.map((x, i) => Math.abs(x - b.elements[i])));
const compression = {}, channels = {}, installed = new Map();
const rotation = {frames: 0, maxTransformError: 0, minDegrees: 0, maxDegrees: 0};
const turn = board.fx.turn;
const knots = turn.keys.map(([time, angle]) => [Number(time.split(':')[1]), angle]);
const axisOfTurn = vector(turn.axis).normalize(), pivot = vector(turn.pivot);
const parts = {wire: 'tri-point', drill: 'flutes', screw: 'cannulated'};
let maxRigidError = 0;
function ease(t) {
  const x = Math.max(0, Math.min(1, t));
  return x < .5 ? 2 * x * x : 1 - 2 * (1 - x) ** 2;
}
function checkTurn(world, f) {
  const j = Math.max(0, knots.findLastIndex(([k]) => k <= f));
  const [s, a] = knots[j], [e, b] = knots[j + 1] ?? knots[j];
  const degrees = s === e ? a : a + (b - a) * ease((f - s) / (e - s));
  const expected = new T.Matrix4().makeRotationAxis(axisOfTurn, degrees * Math.PI / 180);
  expected.setPosition(pivot.clone().sub(pivot.clone().applyMatrix4(expected)));
  rotation.frames++;
  rotation.minDegrees = Math.min(rotation.minDegrees, degrees);
  rotation.maxDegrees = Math.max(rotation.maxDegrees, degrees);
  const fixed = new T.Matrix4();
  for (const [i, m] of world.entries()) {
    rotation.maxTransformError = Math.max(rotation.maxTransformError, residual(m, i < 2 ? fixed : expected));
  }
  if (rotation.maxTransformError > 1e-8) throw Error('Unexpected radial turn at ' + f);
}

function checkPlate(spec, world, frame, poses, groups) {
  const {shot, fraction: f, t} = frame;
  const op = board.shots[shot - 1], p = spec.prefix, plate = p + '-plate-';
  const proximal = world.get(p + 'Prox'), distal = world.get(p + 'Dist');
  const {slide, axis, holes} = spec;
  if (op.key === p + 'Hole1') {
    const event = compression[p] ??= {frames: 0, sliding: 0, travel: vector(slide).length(), maxError: 0};
    const remaining = 1 - ease((f - .70) / .18);
    const shift = vector(slide).multiplyScalar(remaining);
    const actual = proximal.clone().invert().multiply(distal);
    event.maxError = Math.max(event.maxError, residual(actual, new T.Matrix4().makeTranslation(shift)));
    if (event.maxError > 1e-8) throw Error('Compression mismatch at ' + t);
    event.frames++;
    if (f > .70 && f < .88) event.sliding++;
  }
  const ready = op.stage === p + 'Plate' ? f >= .22 : true;
  if (ready && groups.has(plate + 'body')) {
    for (const id of groups.get(plate + 'body')) {
      const rel = proximal.clone().invert().multiply(matrix(poses[id]));
      if (!installed.has(id)) installed.set(id, rel);
      maxRigidError = Math.max(maxRigidError, residual(installed.get(id), rel));
    }
  }
  const unit = vector(axis).normalize();
  for (const [i, hole] of holes.entries()) {
    const target = [1, 2].includes(i) ? distal : proximal;
    const start = vector(hole.face);
    for (const [tool, suffix] of Object.entries(parts)) {
      const owner = plate + tool + '-' + (i + 1);
      const id = owner + '/' + owner + '-' + suffix;
      const data = poses[id];
      if (!data) {
        if (installed.has(id)) throw Error('Lost a fixed screw at ' + t + ': ' + id);
        continue;
      }
      const local = target.clone().invert().multiply(matrix(data));
      const base = new T.Vector3().setFromMatrixPosition(local);
      const distance = base.clone().sub(start).cross(unit).length();
      const angle = new T.Vector3(0, 0, 1).transformDirection(local).distanceTo(unit);
      const row = channels[owner] ??= {frames: 0, maxAxisOffset: 0, maxDirectionError: 0};
      row.frames++;
      row.maxAxisOffset = Math.max(row.maxAxisOffset, distance);
      row.maxDirectionError = Math.max(row.maxDirectionError, angle);
      if (Math.max(distance, angle) > 1e-7) throw Error('Lost channel at ' + t + ': ' + id);
      if (tool === 'screw' && (op.key !== p + 'Hole' + i || f >= .93)) {
        if (!installed.has(id)) installed.set(id, local);
        maxRigidError = Math.max(maxRigidError, residual(installed.get(id), local), base.distanceTo(start));
      }
    }
  }
  if (maxRigidError > 1e-8) throw Error('Moving plate or seated screw at ' + t);
}

let linked = 0;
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
    // Verify rigid motion with that displacement, including the second cut.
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
  for (const [id, root] of [['humerus/FMA23130', 0], ['carpus/FMA23889', 3]]) {
    if (JSON.stringify(poses[id]) !== JSON.stringify(transforms[root])) {
      throw Error(tracked[root] + ' and ' + id + ' moved independently at ' + t);
    }
  }
  const frame = plan.frames[linked++], world = transforms.map(matrix);
  if (board.shots[shot - 1].stage === 'final') checkTurn(world, frame.fraction);
  const roots = new Map(tracked.map((id, i) => [id, world[i]]));
  for (const spec of board.fx.plates) checkPlate(spec, roots, frame, poses, groups);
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
if (Object.keys(channels).length !== 24 || installed.size !== 10 ||
    !compression.u?.sliding || !compression.r?.sliding || !rotation.frames) throw Error('Incomplete motion audit');
console.log(JSON.stringify({boardSha256: hash(body), poseSha256: poseHash(board),
  samples: plan.frames.length, shotSamples: counts, distinctSurfacePoses: unique.size,
  linked, compression, channels, rotation, maxRigidError,
  repeatedConsecutiveSurfacePoses: repeats, distinctBodyPoses: bodyPoses.size,
  distinctMatrices: Object.fromEntries([...matrices].map(([name, set]) => [name, set.size])),
  deformationCounts: Object.fromEntries([...moving].map(([name, set]) => [name, set.size])),
  bodyTrackSha256: hash(JSON.stringify(bodyTracks)), maxOffsetError, active}));

// Compare whole physical poses. A change of camera, label or material does
// not invalidate a cached pair of surfaces. Every instant is still classified.
import {readFileSync} from 'node:fs';
import {collector, schedule} from '../collector.mjs';
import {hash, loadSources, localImport, poseHash} from '../sources.mjs';

const [repo, path, ...policies] = process.argv.slice(2);
const body = readFileSync(path);
const board = JSON.parse(body.toString('utf8').replace(/^\uFEFF/, ''));
if (board.id !== 'fx-patella-tension-band' || policies.length !== 2) throw Error('Unexpected patella inputs');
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
const tracked = ['upper', 'lower'];
const matrices = new Map(tracked.map(name => [name, new Set()]));
const bodyPoses = new Set();
const bodyTracks = [];
const moving = new Map();
const offsets = new Map();
let maxOffsetError = 0;
let linked = 0, tendonFrames = 0, illustrated = 0, maxImplantError = 0;
const implants = ['patella-pin-1', 'patella-pin-2', 'patella-band'];
const fixed = new Map(), flexion = {}, travel = {};
const matrix = m => new T.Matrix4().fromArray(m.matrix ?? m);
const dist = (a, b) => Math.max(...a.elements.map((x, i) => Math.abs(x - b.elements[i])));
const identity = new T.Matrix4();
function ease(x) {
  const u = Math.min(1, Math.max(0, x));
  return u < .5 ? 2 * u ** 2 : 1 - 2 * (1 - u) ** 2;
}
function checkFlex(stage, f, tibia, patella) {
  const row = flexion[stage] ??= {samples: 0, maxError: 0};
  for (const [id, actual] of [['tibia', tibia], ['patellar-unit', patella]]) {
    const track = board.fx.motions.find(m => m.id === id);
    const knots = track.keys.filter(([k]) => String(k).startsWith(stage + ':'));
    if (knots.length !== 3 || knots.some(([, , a]) => a[1] || a[2])) throw Error('Check flexion keys');
    const turn = knots.map(([k]) => Number(k.split(':')[1]));
    const u = f <= turn[1] ? ease((f - turn[0]) / (turn[1] - turn[0])) :
      1 - ease((f - turn[1]) / (turn[2] - turn[1]));
    const angle = u * knots[1][2][0];
    const position = new T.Vector3(...track.pivot);
    const shift = new T.Vector3(...knots[1][1]).multiplyScalar(u);
    const rotation = new T.Matrix4().makeRotationX(angle * Math.PI / 180);
    rotation.setPosition(shift.add(position).sub(position.applyMatrix4(rotation)));
    row[id] = Math.max(row[id] ?? 0, angle);
    row.maxError = Math.max(row.maxError, dist(rotation, actual));
  }
  if (row.maxError > 1e-8) throw Error('Unexpected flexion in ' + stage);
  row.samples++;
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
  const frame = plan.frames[linked++], stage = board.shots[shot - 1].stage;
  const upper = matrix(transforms[0]), lower = matrix(transforms[1]);
  const tibia = matrix(poses['tibia/UM2']);
  if (dist(matrix(poses['femur/UM1']), identity) > 1e-9 ||
      dist(matrix(poses['fibula/UM3']), tibia) > 1e-9) throw Error('Unexpected knee transform at ' + t);
  if (poses['quadriceps/UM14'] || poses['patellar-ligament/UM13']) {
    if (dist(upper, matrix(poses['quadriceps/UM14'])) > 1e-9 ||
        dist(lower, matrix(poses['patellar-ligament/UM13'])) > 1e-9) throw Error('Attachment mismatch at ' + t);
    tendonFrames++;
  }
  if (stage === 'tight') {
    const u = ease((frame.fraction - .23) / .59);
    const expected = new T.Matrix4().makeTranslation(...board.fx.band.travel.map(x => (1 - u) * x));
    const actual = upper.clone().invert().multiply(lower);
    travel.samples = (travel.samples ?? 0) + 1;
    travel.maxError = Math.max(travel.maxError ?? 0, dist(expected, actual));
    if (travel.maxError > 1e-8 || dist(lower, tibia) > 1e-8) throw Error('Unexpected tension at ' + t);
  }
  if (stage === 'locked' || stage === 'final') checkFlex(stage, frame.fraction, tibia, upper);
  if (shot >= 18) {
    if (dist(upper, lower) > 1e-9) throw Error('Unstable fragments at ' + t);
    for (const name of implants) {
      const id = name + '/' + name + '-wire';
      const local = upper.clone().invert().multiply(matrix(poses[id]));
      const shape = prior.get(id);
      if (!fixed.has(name)) fixed.set(name, {shape, local});
      const ref = fixed.get(name);
      if (shape !== ref.shape) throw Error('Fixed implant shape changed at ' + t);
      maxImplantError = Math.max(maxImplantError, dist(ref.local, local));
      if (maxImplantError > 1e-9) throw Error('Fixed implant moved independently at ' + t);
    }
    illustrated++;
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
  linked, tendonFrames, illustrated, maxImplantError, flexion, travel,
  repeatedConsecutiveSurfacePoses: repeats, distinctBodyPoses: bodyPoses.size,
  distinctMatrices: Object.fromEntries([...matrices].map(([name, set]) => [name, set.size])),
  deformationCounts: Object.fromEntries([...moving].map(([name, set]) => [name, set.size])),
  bodyTrackSha256: hash(JSON.stringify(bodyTracks)), maxOffsetError, active}));

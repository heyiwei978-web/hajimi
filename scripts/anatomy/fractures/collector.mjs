// Collect the actual Three.js object tree twice. Only initial buffers, their
// hashes and compact per-frame checksums survive the first pass.
import {createHash} from 'node:crypto';
import {hash} from './sources.mjs';

const bytes = x => Buffer.from(x.buffer, x.byteOffset, x.byteLength);
const xyz = x => ({f32: bytes(x).toString('base64')});
const round = t => Math.round(t * 1e9) / 1e9;
const dict = () => Object.create(null);

export function schedule(shots, hz, selection, extras = []) {
  if (!Number.isFinite(hz) || hz <= 0) throw Error('Expected positive sampling rate');
  const chosen = new Set();
  for (const option of (selection || '1-' + shots.length).split(',')) {
    if (!/^\d+(-\d+)?$/.test(option)) throw Error('Use 1-based shot numbers, e.g. 2,4-8');
    const [lo, hi = lo] = option.split('-').map(Number);
    if (lo < 1 || hi < lo || hi > shots.length) throw Error('Invalid shot range ' + option);
    for (let i = lo; i <= hi; i++) chosen.add(i);
  }
  const frames = [];
  let clock = 0;
  for (const [index, shot] of shots.entries()) {
    const n = index + 1, start = clock, d = shot.seconds;
    if (!Number.isFinite(d) || d <= 0) throw Error('Invalid shot duration at ' + n);
    const end = clock = round(start + d);
    if (!chosen.has(n)) continue;
    const times = new Set([start, round(start + d / 2)]);
    // The next shot owns the exact boundary, matching the web player's seek.
    // Capture the preceding pose just before it, without duplicate timestamps.
    const last = chosen.has(n + 1) ? round(end - Math.min(1e-6, d / 10)) : end;
    times.add(last);
    for (let k = 1; k / hz < d; ++k) {
      const t = round(start + k / hz);
      if (t < last) times.add(t);
    }
    for (const t of [...extras, start + shot.second?.at]) {
      if (t > start && t < last) times.add(round(t));
    }
    for (const t of [...times].sort((a, b) => a - b)) {
      frames.push({t, shot: n, fraction: t === end ? 1 : Math.max(0, Math.min(1, (t - start) / d))});
    }
  }
  if (!frames.length || frames.some((f, i) => i && frames[i - 1].t >= f.t)) {
    throw Error('Empty or ambiguous sampling schedule');
  }
  if (extras.some(t => !Number.isFinite(t) || t < 0 || t > clock)) throw Error('Invalid extra time');
  return {frames, duration: clock, complete: chosen.size === shots.length,
    selected: [...chosen].sort((a, b) => a - b), hz};
}

function pathOf(mesh) {
  const keys = [];
  for (let m = mesh; m.parent; m = m.parent) keys.push(m.parent.children.indexOf(m));
  return keys.reverse().join('.');
}

function inherited(mesh, field) {
  for (let m = mesh; m; m = m.parent) {
    if (m.userData?.[field] != null) return m.userData[field];
  }
}

function metadata(mesh, i) {
  const role = mesh.userData?.role;
  const part = inherited(mesh, 'partOf');
  const axis = inherited(mesh, 'axisIndex');
  const partOf = part?.isObject3D ? part.name : part;
  if (part != null && (typeof partOf !== 'string' || !partOf.trim())) {
    throw Error('partOf needs a named owner: ' + mesh.name);
  }
  if (axis != null && (!Number.isInteger(axis) || axis < 0)) throw Error('Invalid axisIndex');
  const tag = mesh.isInstancedMesh ? '[' + i + ']' : '';
  const display = mesh.name || role;
  const base = (partOf ? partOf + '/' : '') + display + tag;
  return {base, role, partOf, axisIndex: axis, label: display};
}

function positions(mesh, Vector3) {
  const attr = mesh.geometry.getAttribute('position');
  if (attr.itemSize !== 3) throw Error('Non-XYZ position buffer on ' + mesh.name);
  const deform = mesh.isSkinnedMesh || mesh.morphTargetInfluences?.some(x => x !== 0);
  if (!deform && !attr.isInterleavedBufferAttribute && attr.array instanceof Float32Array) {
    return attr.array;
  }
  if (mesh.isSkinnedMesh) mesh.skeleton.update();
  const p = new Float32Array(attr.count * 3), v = new Vector3();
  for (let j = 0; j < attr.count; ++j) mesh.getVertexPosition(j, v).toArray(p, 3 * j);
  return p;
}

function geometryOf(mesh, T) {
  const g = mesh.geometry;
  const count = g.index?.count ?? g.getAttribute('position')?.count;
  if (!Number.isInteger(count) || count % 3) throw Error('Non-triangular surface ' + mesh.name);
  const first = g.drawRange.start, n = Math.min(g.drawRange.count, count - first);
  if (n <= 0) return null;
  if (first < 0 || first % 3 || n % 3) throw Error('Invalid draw range for ' + mesh.name);
  const p = positions(mesh, T.Vector3);
  const f = g.index?.array;
  const topology = (f ? hash(bytes(f)) : 'plain') + '/' + p.length;
  const checksum = hash(bytes(p));
  return {p, f, topology, checksum, count, range: first || n !== count ? [first / 3, n / 3] : null};
}

function prototype(g) {
  const data = {positions: xyz(g.p)};
  if (g.f) data.indices = {u32: bytes(Uint32Array.from(g.f)).toString('base64')};
  return data;
}

function track(table, id, info, frame) {
  const x = table[id] ??= {...info, first: frame.t, last: frame.t, samples: 0};
  x.last = frame.t;
  x.samples++;
}

export function collector(T, rig, board, plan) {
  const known = new Map(), labels = new Set(), registered = new Map(), signatures = [];
  const meshes = dict(), objects = dict(), skipped = dict(), active = dict(), notes = new Set();
  const prototypes = new Map(), owners = new Set(), warnings = new Set();
  const instanced = new T.Matrix4(), composed = new T.Matrix4();

  function identify(node, i) {
    const path = pathOf(node) + (node.isInstancedMesh ? '@' + i : '');
    const data = metadata(node, i);
    const previous = known.get(path);
    if (previous) {
      for (const k of ['base', 'role', 'partOf', 'axisIndex']) {
        if (previous[k] !== data[k]) throw Error('Unstable mesh identity at ' + path + ' (' + data.base + ')');
      }
      return previous;
    }
    let id = data.base;
    for (let k = 2; labels.has(id); ++k) id = data.base + '#' + k;
    labels.add(id);
    const item = {id, ...data};
    known.set(path, item);
    return item;
  }

  function frameAt(frame, enumerate) {
    const poses = dict();
    const signature = createHash('sha256');
    rig.pose(board.shots[frame.shot - 1], frame.fraction, false);
    rig.scene.updateMatrixWorld(true);
    if (enumerate) {
      // Hidden siblings reserve the same suffix in a full or filtered audit.
      rig.scene.traverse(m => {
        if (!m.isMesh || !m.userData?.role) return;
        for (let i = 0; i < (m.isInstancedMesh ? m.count : 1); i++) identify(m, i);
      });
    }
    rig.scene.traverseVisible(m => {
      const skippedAs = reason => {
        if (enumerate) track(skipped, pathOf(m), {name: m.name, type: m.type, reason}, frame);
      };
      if (!m.isMesh) {
        if (m.isLine || m.isPoints || m.isSprite) skippedAs('non-surface annotation or particle');
        return;
      }
      if (!m.userData?.role) return skippedAs('mesh without userData.role');
      const materials = Array.isArray(m.material) ? m.material : [m.material];
      if (materials.every(x => x?.visible === false)) return skippedAs('material not visible');
      if (materials.some(x => x?.visible === false)) warnings.add('Mixed material visibility: ' + m.name);
      if (materials.some(x => x?.clippingPlanes?.length || x?.isShaderMaterial)) {
        notes.add('Uses CPU surface before material clipping/shader effects: ' + m.name);
      }
      const g = geometryOf(m, T);
      if (!g) return skippedAs('empty draw range');
      for (let i = 0; i < (m.isInstancedMesh ? m.count : 1); i++) {
        const {id, role, label, partOf, axisIndex} = identify(m, i);
        let world = m.matrixWorld;
        if (m.isInstancedMesh) {
          m.getMatrixAt(i, instanced);
          world = composed.multiplyMatrices(m.matrixWorld, instanced);
        }
        if (!world.elements.every(Number.isFinite) || world.determinant() === 0) {
          throw Error('Non-finite or singular transform on ' + id + ' at ' + frame.t);
        }
        const matrix = world.toArray();
        const key = g.topology + '/' + g.checksum;
        let record = registered.get(id);
        if (!record) {
          if (!enumerate) throw Error('New mesh on replay: ' + id);
          if (!prototypes.has(key)) {
            const mesh = 'g' + (prototypes.size + 1);
            prototypes.set(key, mesh);
            meshes[mesh] = prototype(g);
          }
          const mesh = prototypes.get(key);
          objects[id] = {mesh, role, label, partOf, axisIndex};
          owners.add(partOf ?? id);
          record = {topology: g.topology, initial: g.checksum, previous: null};
          registered.set(id, record);
        }
        if (record.topology !== g.topology) throw Error('Topology changed on ' + id + ' at ' + frame.t);
        signature.update(JSON.stringify([id, matrix, key, g.range]));
        if (enumerate) {
          track(active, id, {role, partOf, axisIndex, triangles: g.count / 3}, frame);
          const contact = m.userData.contact;
          if (typeof contact === 'string' && contact) {
            active[id].hints ??= dict();
            track(active[id].hints, contact, {}, frame);
          }
        } else {
          const deformed = record.initial !== g.checksum;
          if (deformed || g.range) {
            const item = {matrix};
            if (deformed) item.positions = record.previous === g.checksum ? {reuse: true} : xyz(g.p);
            if (g.range) item.faceRange = g.range;
            poses[id] = item;
          } else poses[id] = matrix;
          record.previous = g.checksum;
        }
      }
    });
    return {signature: signature.digest('hex'), poses};
  }

  function inventory() {
    if (signatures.length) throw Error('Inventory already captured');
    for (const f of plan.frames) signatures.push(frameAt(f, true).signature);
    if (owners.size < 2) throw Error('Fewer than two active objects across the selected shots');
    return {active, skipped, ownerCount: owners.size, owners: [...owners].sort(),
      prototypes: prototypes.size, samples: signatures.length, selected: plan.selected,
      notes: [...notes], warnings: [...warnings]};
  }

  function* replay() {
    if (signatures.length !== plan.frames.length) throw Error('Run inventory before replay');
    for (const record of registered.values()) record.previous = null;
    for (const [i, f] of plan.frames.entries()) {
      const {signature, poses} = frameAt(f, false);
      if (signature !== signatures[i]) throw Error('Pose mismatch on replay at ' + f.t + ' s, shot ' + f.shot);
      yield {t: f.t, shot: f.shot, poses};
    }
  }
  return {inventory, replay, meshes, objects};
}

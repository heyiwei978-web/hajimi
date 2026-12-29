import * as T from 'three';
import {createExposure} from './anatomy-exposure.mjs';
import {instrument} from './anatomy-instruments.mjs';
import {finish, lights, motionFinish} from './anatomy-studio.mjs';
import {procedureSurfaces} from './anatomy-viewer.mjs';

const vec = a => new T.Vector3(...a);
const unit = a => vec(a).normalize();
const up = new T.Vector3(0, 1, 0);
const rad = Math.PI / 180;
const smooth = t => t*t*(3 - 2*t);
const clamp = t => Math.min(1, Math.max(0, t));
const blend = (a, b, t) => a + t*(b - a);
const key = v => v.toArray().map(x => Math.round(x * 1e4)).join(',');
const attr = values => new T.Float32BufferAttribute(values, 3);

// Curves are absolute. Seeking does not have to replay any earlier edits.
export function sample(curve, t) {
  if (!Array.isArray(curve)) return curve;
  for (let i = 2; i < curve.length; i += 2) {
    if (t > curve[i]) continue;
    const u = clamp((t - curve[i-2]) / (curve[i] - curve[i-2]));
    return blend(curve[i-1], curve[i+1], u < .5 ? 2*u*u : 1 - 2*(1-u)**2);
  }
  return curve.at(-1);
}

function surface(points, normals) {
  const result = new T.BufferGeometry();
  result.setAttribute('position', attr(points));
  if (normals) result.setAttribute('normal', attr(normals));
  else result.computeVertexNormals();
  return result;
}

// Both sides interpolate exactly the same edge points. Follow actual
// triangle adjacency, not a convex hull, so concavities survive the cut.
export function section(source, at, direction) {
  const point = vec(at);
  const normal = unit(direction);
  const {position, normal: normals} = source.attributes;
  const sets = [{p: [], n: []}, {p: [], n: []}];
  const segments = new Map();
  const count = source.index?.count || position.count;
  for (let i = 0; i < count; i += 3) {
    const triangle = [];
    for (let j = i; j < i+3; j++) {
      const k = source.index ? source.index.getX(j) : j;
      const p = new T.Vector3().fromBufferAttribute(position, k);
      const n = new T.Vector3().fromBufferAttribute(normals, k);
      triangle.push({p, n, d: p.clone().sub(point).dot(normal)});
    }
    const polygons = [[], []];
    const cross = [];
    for (let j = 0; j < 3; j++) {
      const a = triangle[j];
      const b = triangle[(j+1)%3];
      const side = Number(a.d >= 0);
      polygons[side].push(a);
      if (side === Number(b.d >= 0)) continue;
      const t = a.d / (a.d - b.d);
      const v = {p: a.p.clone().lerp(b.p, t), n: a.n.clone().lerp(b.n, t).normalize()};
      for (const poly of polygons) poly.push(v);
      cross.push(v.p);
    }
    if (cross.length === 2 && key(cross[0]) !== key(cross[1])) {
      for (const p of cross) {
        const id = key(p);
        if (!segments.has(id)) segments.set(id, {p, links: new Set()});
        segments.get(id).links.add(key(cross.find(q => q !== p)));
      }
    }
    polygons.forEach((poly, side) => {
      for (let j = 2; j < poly.length; j++) {
        for (const v of [poly[0], poly[j-1], poly[j]]) {
          sets[side].p.push(v.p.x, v.p.y, v.p.z);
          sets[side].n.push(v.n.x, v.n.y, v.n.z);
        }
      }
    });
  }
  const loops = [];
  while (segments.size) {
    let id = segments.keys().next().value;
    const first = id;
    const path = [];
    while (segments.has(id)) {
      const {p, links} = segments.get(id);
      segments.delete(id);
      path.push(p);
      if (path.length > 2 && links.has(first)) {
        loops.push(path);
        break;
      }
      id = [...links].find(next => segments.has(next));
    }
  }
  return {normal, loops, sides: sets.map(set => surface(set.p, set.n))};
}

function cap(cut, hole, boundary) {
  const x = (Math.abs(cut.normal.y) < .95 ? up.clone() : vec([1,0,0])).cross(cut.normal).normalize();
  const y = cut.normal.clone().cross(x);
  const points = [];
  const project = v => new T.Vector2(v.dot(x), v.dot(y));
  for (const loop of cut.loops) {
    const ring = [];
    if (hole) {
      // Project the circular bore along its own axis onto the oblique face.
      const axis = unit(hole.axis);
      const a = axis.clone().cross(x).normalize();
      const b = axis.clone().cross(a);
      for (let i = 0; i < 48; ++i) {
        const angle = i*Math.PI/24;
        const d = a.clone().multiplyScalar(Math.cos(angle)*hole.radius).addScaledVector(b, Math.sin(angle)*hole.radius);
        d.addScaledVector(axis, -d.dot(cut.normal) / axis.dot(cut.normal));
        ring.push(vec(hole.at).add(d));
      }
    }
    const all = loop.concat(ring);
    const faces = T.ShapeUtils.triangulateShape(loop.map(project), ring.length ? [ring.map(project)] : []);
    for (const face of faces) for (const i of face) points.push(...all[i].toArray());
  }
  if (!points.length) throw new Error('No closed section');
  if (!boundary) return surface(points);
  // A sparse cap can have triangles spanning the entire section. Split
  // along the declared boundary before interpolating its two colors.
  const output = [];
  for (let i = 0; i < points.length; i += 9) {
    const tri = [0, 3, 6].map(d => new T.Vector3().fromArray(points, i+d));
    for (const sign of [-1, 1]) {
      const polygon = [];
      for (let j = 0; j < 3; j++) {
        const a = tri[j];
        const b = tri[(j + 1)%3];
        if ((a.y - boundary)*sign >= 0) polygon.push(a);
        if ((a.y - boundary)*(b.y - boundary) < 0) {
          polygon.push(a.clone().lerp(b, (boundary - a.y) / (b.y - a.y)));
        }
      }
      for (let j = 2; j < polygon.length; j++) for (const p of [polygon[0],polygon[j-1],polygon[j]]) {
        output.push(p.x, p.y, p.z);
      }
    }
  }
  return surface(output);
}

function tube(points, radius, closed = false) {
  return new T.TubeGeometry(new T.CatmullRomCurve3(points, closed), Math.max(12, 2*points.length), radius, 10, closed);
}

// Closed wall with two distinct radii. Local +Y points out of the socket.
function bowl(outer, inner) {
  const profile = [];
  for (let i = 0; i <= 24; i++) {
    const a = (i / 24 - 1) * Math.PI/2;
    profile.push(new T.Vector2(outer*Math.cos(a), outer*Math.sin(a)));
  }
  for (let i = 0; i <= 24; i++) {
    const a = -i*Math.PI/48;
    profile.push(new T.Vector2(inner*Math.cos(a), inner*Math.sin(a)));
  }
  return new T.LatheGeometry(profile, 72);
}

function colorPatch(g, spec, base) {
  const p = g.attributes.position;
  const color = new T.Color(spec.color);
  const values = [];
  for (let i = 0; i < p.count; ++i) {
    const v = new T.Vector3().fromBufferAttribute(p, i);
    const strength = smooth(clamp((v.y - spec.start) / spec.fade)) *
      (spec.center ? smooth(clamp(2 - v.distanceTo(vec(spec.center)) / spec.radius)) : 1);
    if (spec.indent) p.setY(i, v.y - spec.indent*strength);
    values.push(...base.clone().lerp(color, strength).toArray());
  }
  if (spec.indent) g.computeVertexNormals();
  g.setAttribute('color', attr(values));
}

// Continue an open skin seam as a teaching envelope. Each successive ring
// follows supporting planes of the *same* underlying surfaces. The seam,
// upper extent and padding are display choices, not anatomical landmarks.
function envelope(spec, sources) {
  const base = sources.get(spec.source);
  const pos = base.attributes.position;
  const vertices = Array.from(pos.array);
  const indices = Array.from(base.index.array);
  const [level, slope] = spec.seam;
  const t = (x, y) => (y + slope*x - level)/(spec.top + slope*x - level);
  const border = new Set();
  for (let i = 0; i < pos.count; i++) {
    if (Math.abs(t(pos.getX(i), pos.getY(i))) < .0001) border.add(i);
  }
  const edges = [];
  for (let i = 0; i < indices.length; i += 3) {
    for (let j = 0; j < 3; j++) {
      const a = indices[i+j];
      const b = indices[i+(j+1)%3];
      if (border.has(a) && border.has(b)) edges.push([a,b]);
    }
  }
  if (!border.size || edges.length !== border.size) throw new Error('Skin seam changed');
  const [cx, cz] = spec.origin;
  const normals = Array.from({length: 48}, (_, i) => [Math.sin(i*Math.PI/24), Math.cos(i*Math.PI/24)]);
  const rings = 14;
  const support = Array.from({length: rings+1}, () => new Float32Array(normals.length));
  for (const name of spec.surfaces) {
    const p = sources.get(name).attributes.position;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i);
      const z = p.getZ(i);
      const row = Math.round(t(x, p.getY(i))*rings);
      if (row < 0 || row > rings) continue;
      normals.forEach(([nx, nz], j) => {
        const distance = (x-cx)*nx + (z-cz)*nz + spec.padding;
        for (let k = Math.max(row-1, 0); k <= Math.min(rings, row+1); k++) {
          support[k][j] = Math.max(support[k][j], distance);
        }
      });
    }
  }
  const last = new Map([...border].map(i => [i,i]));
  for (let k = 1; k <= rings; k++) {
    const next = new Map();
    for (const i of border) {
      const dx = pos.getX(i) - cx;
      const dz = pos.getZ(i) - cz;
      let scale = Infinity;
      normals.forEach(([nx, nz], j) => {
        const dot = dx*nx + dz*nz;
        if (dot > 0) scale = Math.min(scale, support[k][j] / dot);
      });
      const r = blend(1, scale, smooth(clamp(k/4)));
      const x = cx + dx*r;
      next.set(i, vertices.length/3);
      vertices.push(x, blend(level - slope*x, spec.top, k/rings), cz + dz*r);
    }
    for (const [a,b] of edges) {
      indices.push(last.get(b),last.get(a),next.get(a), next.get(a),next.get(b),last.get(b));
    }
    for (const [i,j] of next) last.set(i,j);
  }
  const g = new T.BufferGeometry();
  g.setAttribute('position', attr(vertices));
  g.setIndex(indices);
  g.computeVertexNormals();
  return g;
}

// A local slit has fixed ends and a smooth falloff to the unedited sheet.
// The far wall and the rest of the limb do not travel with the lips.
function flap(g, spec) {
  const [start, end] = spec.path.map(vec);
  const path = end.sub(start);
  const pos = g.attributes.position;
  const open = pos.clone();
  for (let i = 0; i < pos.count; ++i) {
    const v = new T.Vector3().fromBufferAttribute(pos, i);
    const u = clamp(v.clone().sub(start).dot(path) / path.lengthSq());
    const gap = v.distanceTo(start.clone().addScaledVector(path, u));
    const weight = Math.sin(Math.PI*u)*smooth(clamp(1-gap/spec.width));
    v.addScaledVector(vec(spec.offset), weight);
    open.setXYZ(i, v.x, v.y, v.z);
  }
  g.morphAttributes.position = [open];
}

function geometry(spec, sources, cuts) {
  const {shape, at, axis, radius} = spec;
  let g;
  if (spec.source) g = sources.get(spec.source).clone();
  else if (shape === 'side') g = cuts[spec.cut].sides[spec.side].clone();
  else if (shape === 'cap') g = cap(cuts[spec.cut], spec.hole, spec.boundary);
  else if (shape === 'edge') g = tube(cuts[spec.cut].loops[0], radius, true);
  else if (shape === 'path') g = tube(spec.path.map(vec), radius);
  else if (shape === 'sphere') g = new T.SphereGeometry(radius, 48, 32);
  else if (shape === 'bowl') g = bowl(radius, spec.inside);
  else if (shape === 'ring') g = new T.TorusGeometry(radius, spec.wire, 10, 72).rotateX(-Math.PI/2);
  else if (shape === 'profile') g = new T.LatheGeometry(spec.profile.map(row => new T.Vector2(...row)), 48);
  else if (shape === 'triangle') g = surface(spec.points.flat());
  else if (shape === 'screw') {
    const points = [];
    for (let i = 0; i <= 96; ++i) {
      const a = i*Math.PI/8;
      points.push(vec([Math.cos(a)*radius, i*spec.length/96, Math.sin(a)*radius]));
    }
    g = tube(points, spec.wire);
  } else g = instrument(spec);
  if (spec.scale) g.scale(...spec.scale);
  if (spec.rotation) g.rotateZ(spec.rotation * rad);
  if (axis) g.applyQuaternion(new T.Quaternion().setFromUnitVectors(up, unit(axis)));
  if (spec.basis) g.applyMatrix4(new T.Matrix4().makeBasis(...spec.basis.map(vec)));
  if (at) g.translate(...at);
  if (spec.flap) flap(g, spec.flap);
  return g;
}

function makeMaterial(spec, palette, g) {
  const [color, roughness = .62, metalness = 0, glow = 0] = palette[spec.finish];
  const material = new T.MeshStandardMaterial({color, roughness, metalness, side: T.DoubleSide});
  if (spec.band) {
    const pos = g.attributes.position;
    const values = [];
    for (let i = 0; i < pos.count; i += 3) {
      const y = (pos.getY(i) + pos.getY(i+1) + pos.getY(i+2)) / 3;
      const fill = y > spec.boundary ? new T.Color(spec.band) : material.color;
      for (let j = 0; j < 3; j++) values.push(...fill.toArray());
    }
    g.setAttribute('color', attr(values));
    material.color.set(0xffffff);
    material.vertexColors = true;
  }
  if (spec.patch) {
    colorPatch(g, spec.patch, material.color);
    material.color.set(0xffffff);
    material.vertexColors = true;
  }
  material.emissive.set(color);
  material.emissiveIntensity = glow;
  if (spec.clip) {
    const {point, normal} = spec.clip;
    material.clippingPlanes = [new T.Plane().setFromNormalAndCoplanarPoint(unit(normal), vec(point))];
  }
  return material;
}

export function assembly(board, sources) {
  const center = vec(board.registration.center);
  const cuts = {};
  const scene = new T.Scene();
  const nodes = new Map();
  sources = new Map(sources);
  for (const [name, spec] of Object.entries(board.envelopes || {})) sources.set(name, envelope(spec, sources));
  for (const [name, spec] of Object.entries(board.sections)) {
    const base = spec.from ? cuts[spec.from].sides[spec.side] : sources.get(spec.source);
    const g = spec.patch ? base.clone() : base;
    if (spec.patch) colorPatch(g, spec.patch, new T.Color(0xffffff));
    cuts[name] = section(g, spec.point, spec.normal);
  }
  for (const spec of board.nodes) {
    const group = new T.Group();
    group.name = spec.id;
    const parent = spec.parent ? nodes.get(spec.parent).group : scene;
    parent.add(group);
    const surfaces = [];
    for (const item of spec.items || []) {
      const g = geometry(item, sources, cuts);
      const m = makeMaterial(item, board.palette, g);
      finish(m, g, item, center);
      const mesh = new T.Mesh(g, m);
      mesh.receiveShadow = true;
      mesh.renderOrder = item.order || 0;
      group.add(mesh);
      surfaces.push({mesh, item, material:m, motion:motionFinish(m,item,g,center), color:m.color.clone(), opacity: item.opacity ?? 1, glow: m.emissiveIntensity,
        plane: m.clippingPlanes?.[0].clone()});
    }
    const guide = spec.trace && new T.CatmullRomCurve3(spec.trace.map(vec));
    nodes.set(spec.id, {group, surfaces, spec, guide});
  }
  const pose = poseSampler(board, nodes);
  return {scene, pose, nodes, cuts};
}

// Outside its working stroke a tool runs clear of the field. Cubic
// deceleration on entry and acceleration on exit keep the head readable.
export function travel(pass, t) {
  const [start, ready, retract, end] = pass;
  if (t < ready) return clamp((ready - t) / (ready - start))**3;
  if (t > retract) return clamp((t - retract) / (end - retract))**3;
  return 0;
}

// Leave a slow, moving half-second at the end of a shot. Join the main
// move to the final quadratic with a Hermite segment, matching both value
// and velocity at each end. The preceding working pose stays unchanged.
function cameraTravel(elapsed, duration) {
  const left = duration - elapsed;
  if (duration <= 1 || left >= 1) return smooth(elapsed/duration);
  const drift = .006;
  if (left <= .5) return 1 - drift*(2*left)**2;
  const x = 2*left-1;
  const s = 1/duration;
  const from = 2*drift;
  const to = 3*s*s*(1-s);
  const residual = blend(drift, smooth(s), smooth(x)) + x*(1-x)*(from*(1-x)-to*x);
  return 1 - residual;
}

export function cameraFrame(shots, index, t) {
  const shot = shots[index];
  const previous = shots[index-1];
  const start = previous?.to || previous?.camera || shot.camera;
  const arrival = previous ? .85 : 0;
  const seconds = shot.seconds*t;
  const entering = seconds < arrival;
  const a = entering ? start : shot.camera;
  const b = entering ? shot.camera : shot.to || a;
  const u = entering ? smooth(seconds / arrival) : cameraTravel(seconds-arrival,shot.seconds-arrival);
  // Logarithmic field size gives a constant change of scale per unit of
  // eased travel. Couple centre and span so the hip stays in frame.
  const height = a[3] * (b[3]/a[3])**u;
  const pan = Math.abs(a[3]-b[3]) < .01 ? u : (height-a[3]) / (b[3]-a[3]);
  return a.map((v,i) => i === 3 ? height : i === 4 ? v*(b[i]/v)**u : blend(v,b[i],i < 3 ? pan : u));
}

function poseSampler(board, nodes) {
  const edits = board.shots.map(shot => ({...board.presets[shot.preset], ...shot.tracks}));
  return (shot, fraction, trial = false, lite = false) => {
    const index = board.shots.indexOf(shot);
    const channels = edits[index];
    const previous = edits[index-1];
    const seconds = shot.seconds*fraction;
    const ramp = smooth(clamp(seconds/.5));
    const pulse = seconds < 1.6 ? Math.sin(seconds*Math.PI/.8)**2 : 0;
    const names = new Set();
    for (const [id, {group, spec, surfaces, guide}] of nodes) {
      const pass = shot.passes?.[id];
      const transit = pass ? travel(pass,fraction) : 0;
      const read = (suffix, initial = 0) => sample(channels[id + suffix] ?? initial, fraction);
      const gate = spec.parent ? 1 : 0;
      let opacity = read('', gate);
      // Split meshes coincide with the intact bone at the edit. No
      // double-rendered coplanar shell, and no opacity track on instruments.
      const layer = !pass && !spec.instrument && !spec.implant && !spec.solid && !shot.replace?.includes(id);
      const prior = key => sample(previous?.[id+key] ?? (key ? 0 : gate), 1);
      const active = previous && ramp < 1 && layer && (!spec.parent || previous[spec.parent]);
      const retiring = active && !opacity && prior('') && !channels[id];
      if (active) opacity = blend(prior(''), opacity, ramp);
      group.visible = opacity > .001 && (!pass || transit < 1);
      if (!group.visible || !group.parent.visible) continue;
      if (pass) opacity = 1;
      if (spec.instrument) names.add(spec.instrument);
      function value(key) {
        if (retiring) return prior(key);
        if (active && prior('') && opacity && !spec.parent) return blend(prior(key),read(key),ramp);
        return read(key);
      }
      const spin = value('.spin');
      let saw = 0;
      if (spec.oscillate) {
        const [from,to,degrees,hz] = spec.oscillate;
        const weight = smooth(clamp(Math.min(fraction-from, to-fraction)*27));
        saw = weight*degrees*Math.sin(seconds*hz*2*Math.PI);
      }
      group.quaternion.identity();
      if (spec.axis) group.quaternion.setFromAxisAngle(unit(spec.axis), spin*rad);
      if (spec.turn) group.quaternion.multiply(new T.Quaternion().setFromAxisAngle(unit(spec.turn), value('.turn')*rad));
      if (spec.roll) group.quaternion.multiply(new T.Quaternion().setFromAxisAngle(unit(spec.roll), value('.roll')*rad));
      const pivot = vec(spec.pivot || [0,0,0]);
      group.position.copy(pivot).sub(pivot.clone().applyQuaternion(group.quaternion));
      if (guide) group.position.add(guide.getPointAt(value('.move')).sub(pivot));
      else if (spec.shift) group.position.addScaledVector(vec(spec.shift), value('.move'));
      if (spec.lift) group.position.addScaledVector(vec(spec.lift), value('.lift'));
      if (transit) group.position.addScaledVector(vec(pass[4]),transit);
      group.updateWorldMatrix(true, false);
      const light = read('.light');
      const focus = shot.focus?.includes(id);
      for (const {mesh, opacity: alpha, glow, plane, item, color, material, motion} of surfaces) {
        const ink = material.userData;
        if (item.shape === 'serrated') {
          mesh.quaternion.setFromAxisAngle(unit(spec.axis), saw*rad);
          mesh.position.copy(pivot).sub(pivot.clone().applyQuaternion(mesh.quaternion));
        }
        if (spec.implant) {
          if (trial) material.color.set(board.palette.trial[0]);
          else material.color.copy(color);
        }
        material.opacity = alpha*opacity;
        const transparent = material.opacity < .995;
        if (material.transparent !== transparent) {
          material.transparent = transparent;
          material.depthWrite = !transparent;
          material.needsUpdate = true;
        }
        mesh.castShadow = !transparent && !plane;
        material.emissiveIntensity = glow + light;
        ink.accent.value = focus ? (.13+.45*pulse)*ramp : 0;
        ink.bed.value = item.source === board.registration.socketSource ? sample(shot.reamed || 0, fraction) : 0;
        if (plane) material.clippingPlanes[0].copy(plane).applyMatrix4(group.matrixWorld);
        mesh.material = lite ? motion() : material;
        if (mesh.morphTargetInfluences) mesh.morphTargetInfluences[0] = value('.open');
      }
    }
    return [...names].join(' · ');
  };
}


function annotations(svg, nodes, camera) {
  let previous;
  let markers;
  function part(tag, attrs) {
    const element = document.createElementNS(svg.namespaceURI, tag);
    for (const [key, value] of Object.entries(attrs)) element.setAttribute(key, value);
    svg.append(element);
    return element;
  }
  return (labels, width, height, phase) => {
    if (previous !== labels) {
      svg.replaceChildren();
      markers = labels.map(([name, , , , , ink = '#85f5d2']) => {
        const line = part('path', {fill: 'none', stroke: ink, 'stroke-width': 1.35});
        const dot = part('circle', {r: 4, fill: ink, stroke: '#122436', 'stroke-width': 1.5});
        const box = part('rect', {rx: 7, fill: '#0b1923', opacity: .94, stroke: ink, 'stroke-opacity': .45});
        const text = part('text', {fill: '#f7fafb', 'font-weight': 600, 'text-anchor': 'middle'});
        text.textContent = name;
        return {line, dot, box, text};
      });
      previous = labels;
    }
    const small = width < 540;
    const font = small ? 13 : 16;
    const margin = small ? 12 : Math.max(24, width*.09);
    labels.forEach(([name, at, side, row, parent], i) => {
      const p = vec(at);
      if (parent) p.applyMatrix4(nodes.get(parent).group.matrixWorld);
      p.project(camera);
      const x = width*(p.x + 1)*.5;
      const y = height*(1 - p.y)*.5;
      const w = font*name.length + 22;
      const h = font + 15;
      const left = side === 'left';
      const bx = (left ? margin : width - w - margin) + (left ? 1 : -1)*20*(1-phase);
      const by = Math.min(height - 48, Math.max(82, height*row));
      const end = left ? bx+w : bx;
      const {line, dot, text, box} = markers[i];
      const visible = x >= 0 && x <= width && y >= 0 && y <= height;
      for (const item of [dot, text, box, line]) item.setAttribute('visibility', visible ? 'visible' : 'hidden');
      line.setAttribute('d', 'M' + x + ' ' + y + ' L' + (end + (left ? 12 : -12)) + ' ' + by + ' H' + end);
      dot.setAttribute('cx', x);
      dot.setAttribute('cy', y);
      box.setAttribute('x', bx);
      box.setAttribute('y', by - h/2);
      box.setAttribute('width', w);
      box.setAttribute('height', h);
      text.setAttribute('font-size', font);
      text.setAttribute('x', bx + w/2);
      text.setAttribute('y', by + font*.34);
    });
  };
}

// Interaction holds the chosen orbit and magnification, while the target
// continues to follow the operation. Only an explicit reset rejoins the cut.
export function navigation(canvas, reset, refresh) {
  const contacts = new Map();
  let manual, home, last;
  function apply(yaw, pitch) {
    last = {yaw, pitch, scale:1};
    if (home) {
      const t = smooth(clamp((performance.now()-home)/420));
      for (const k of Object.keys(last)) last[k] = blend(manual[k],last[k],t);
      if (t === 1) {
        home = manual = null;
        reset.disabled = true;
      } else refresh();
    } else if (manual) last = {...manual};
    return last;
  }
  function begin() {
    manual = {...last};
    home = null;
    reset.disabled = false;
  }
  function separation() {
    const [a,b] = contacts.values();
    return Math.max(2,Math.hypot(a.x-b.x,a.y-b.y));
  }
  function amplify(ratio) {
    manual.scale = Math.max(.62, Math.min(4,manual.scale*ratio));
  }
  canvas.addEventListener('pointerdown', e => {
    if (contacts.size > 1 || e.button !== 0 || !last) return;
    canvas.setPointerCapture(e.pointerId);
    contacts.set(e.pointerId,e);
    begin();
  });
  canvas.addEventListener('pointermove', e => {
    const start = contacts.get(e.pointerId);
    if (!start) return;
    const distance = contacts.size === 2 && separation();
    contacts.set(e.pointerId,e);
    if (distance) amplify(separation()/distance);
    else {
      manual.yaw -= (e.x-start.x)*.37;
      manual.pitch = Math.max(-82, Math.min(82,manual.pitch+(e.y-start.y)*.32));
    }
    refresh();
  });
  canvas.addEventListener('lostpointercapture', e => contacts.delete(e.pointerId));
  canvas.addEventListener('wheel', e => {
    if (!last) return;
    e.preventDefault();
    begin();
    amplify(Math.exp(-e.deltaY*.0016));
    refresh();
  }, {passive:false});
  reset.onclick = () => {
    if (manual) {
      contacts.clear();
      manual = {...last};
      // Use the short way home even after more than one complete turn.
      manual.yaw -= 360*Math.round(manual.yaw/360);
      home = performance.now();
      refresh();
    }
  };
  return apply;
}

export async function createStage(board, model, canvas, svg, signal, ui) {
  const renderer = new T.WebGLRenderer({canvas, alpha:true, antialias:true});
  renderer.localClippingEnabled = true;
  const ids = new Set(board.nodes.flatMap(n => (n.items || []).map(item => item.source)).filter(Boolean));
  for (const cut of Object.values(board.sections)) if (cut.source) ids.add(cut.source);
  for (const [name, spec] of Object.entries(board.envelopes || {})) {
    ids.delete(name);
    ids.add(spec.source);
    spec.surfaces.forEach(id => ids.add(id));
  }
  const sources = await procedureSurfaces(model, ids, signal, ui.progress);
  const {scene, pose, nodes} = assembly(board, sources);
  const atlas = new T.Group();
  atlas.add(...scene.children);
  scene.add(atlas);
  let exposure;
  const camera = new T.OrthographicCamera(-1, 1, 1, -1, 1, 4800);
  scene.add(camera);
  const shadows = lights(renderer, camera);
  const annotate = annotations(svg, nodes, camera);
  let width, height, ratio, queued;
  let previous = 0;
  let slow = 0;
  let tier = navigator.hardwareConcurrency <= 4 || canvas.clientWidth < 560 ? 1 : 0;
  shadows(!tier);
  const view = navigation(canvas, ui.reset, () => {
    if (!queued) queued = requestAnimationFrame(() => {
      queued = null;
      ui.refresh();
    });
  });
  function draw(shot, fraction, playing, trial) {
    const w = canvas.clientWidth;
    const h = canvas.clientHeight;
    if (!w || !h) return;
    const now = performance.now();
    if (previous && playing && tier < 3) {
      slow = now-previous > 46 ? slow+1 : Math.max(0,slow-1);
      if (slow >= 5) {
        shadows(false);
        ++tier;
        slow = 0;
      }
    }
    previous = playing ? now : 0;
    const dpr = Math.min(devicePixelRatio, [1.65,1.35,.94,.68][playing ? tier : Math.min(tier,1)]);
    if (width !== w || height !== h || ratio !== dpr) {
      width = w;
      height = h;
      ratio = dpr;
      renderer.setPixelRatio(ratio);
      renderer.setSize(w, h, false);
    }
    const age = fraction*shot.seconds;
    const [x,y,z,v,u,azimuth,elevation] = cameraFrame(board.shots, board.shots.indexOf(shot), fraction);
    const {yaw,pitch,scale} = view(azimuth,elevation);
    const active = shot.exposure !== undefined;
    const clock = shot.exposure+age;
    const reveal = active && clock < .44;
    atlas.visible = !active || reveal;
    if (exposure) exposure.root.visible = active && !reveal;
    let labels = shot.labels;
    let names = '';
    if (atlas.visible) {
      names = reveal ? pose(board.shots[5],1) : pose(shot,fraction,trial,playing && tier >= 2);
    }
    if (active) {
      if (!exposure) {
        exposure = createExposure(board,sources,nodes.get('diseased').surfaces[0].mesh.geometry);
        scene.add(exposure.root);
      }
      exposure.root.visible = !reveal;
      const frame = exposure.update(clock,playing && tier>=2,yaw===azimuth && pitch===elevation);
      names = frame.tools;
      labels = frame.labels;
    }
    if (ui.tools.textContent !== names) ui.tools.textContent = names;
    const span = Math.max(v,u*h/w)/scale;
    camera.top = span/2;
    camera.bottom = -span/2;
    camera.right = span*w/h/2;
    camera.left = -camera.right;
    camera.updateProjectionMatrix();
    const focus = vec([x,y,z]);
    camera.position.setFromSphericalCoords(1600, (90-pitch)*rad, yaw*rad).add(focus);
    camera.lookAt(focus);
    if (active) {
      const tilt = blend(36,50,smooth(clamp((w/h-.66)/.68)));
      camera.rotateZ(tilt*rad*smooth(clamp(clock/.82))*(1-smooth(clamp((clock-7)/.86))));
    }
    camera.updateMatrixWorld();
    renderer.render(scene, camera);
    // Establish the intact skin over the preceding atlas view before the
    // blade arrives. No crossfade, opacity track or clipping during cutting.
    if (reveal) {
      atlas.visible = false;
      exposure.root.visible = true;
      renderer.setScissorTest(true);
      renderer.setScissor(0,0,w*smooth(clock/.44),h);
      renderer.render(scene,camera);
      renderer.setScissorTest(false);
    }
    const phase = 1-(1-clamp((age-.32)/.3))**3;
    const exit = playing ? 1-smooth(clamp((age-shot.seconds+.19)/.19)) : 1;
    svg.setAttribute('opacity', phase*(shot === board.shots.at(-1) ? 1 : exit));
    annotate(labels, w, h, phase);
    canvas.dataset.frame = shot.title;
  }
  return {draw};
}

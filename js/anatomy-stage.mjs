import * as T from 'three';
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
    return blend(curve[i-1], curve[i+1], smooth(u));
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
  const {shape, at, size, axis, radius} = spec;
  let g;
  if (spec.source) g = sources.get(spec.source).clone();
  else if (shape === 'side') g = cuts[spec.cut].sides[spec.side].clone();
  else if (shape === 'cap') g = cap(cuts[spec.cut], spec.hole, spec.boundary);
  else if (shape === 'edge') g = tube(cuts[spec.cut].loops[0], radius, true);
  else if (shape === 'path') g = tube(spec.path.map(vec), radius);
  else if (shape === 'box') g = new T.BoxGeometry(...size);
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
  } else throw new Error('Unknown storyboard shape');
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
      const mesh = new T.Mesh(g, m);
      mesh.renderOrder = item.order || 0;
      group.add(mesh);
      surfaces.push({mesh, opacity: item.opacity ?? 1, glow: m.emissiveIntensity,
        plane: m.clippingPlanes?.[0].clone()});
    }
    nodes.set(spec.id, {group, surfaces, spec});
  }
  const pose = (shot, fraction) => {
    const channels = {...board.presets[shot.preset], ...shot.tracks};
    for (const [id, {group, spec, surfaces}] of nodes) {
      const read = (suffix, initial = 0) => sample(channels[id + suffix] ?? initial, fraction);
      const opacity = read('', spec.parent ? 1 : 0);
      group.visible = opacity > .001;
      if (!group.visible) continue;
      group.quaternion.identity();
      if (spec.axis) group.quaternion.setFromAxisAngle(unit(spec.axis), read('.spin')*rad);
      if (spec.turn) group.quaternion.multiply(new T.Quaternion().setFromAxisAngle(unit(spec.turn), read('.turn')*rad));
      if (spec.roll) group.quaternion.multiply(new T.Quaternion().setFromAxisAngle(unit(spec.roll), read('.roll')*rad));
      const pivot = vec(spec.pivot || [0,0,0]);
      group.position.copy(pivot).sub(pivot.clone().applyQuaternion(group.quaternion));
      if (spec.shift) group.position.addScaledVector(vec(spec.shift), read('.move'));
      if (spec.lift) group.position.addScaledVector(vec(spec.lift), read('.lift'));
      group.updateWorldMatrix(true, false);
      const light = read('.light');
      for (const {mesh, opacity: alpha, glow, plane} of surfaces) {
        const material = mesh.material;
        material.opacity = alpha*opacity;
        const transparent = material.opacity < .995;
        if (material.transparent !== transparent) {
          material.transparent = transparent;
          material.depthWrite = !transparent;
          material.needsUpdate = true;
        }
        material.emissiveIntensity = glow + light;
        if (plane) material.clippingPlanes[0].copy(plane).applyMatrix4(group.matrixWorld);
        if (mesh.morphTargetInfluences) mesh.morphTargetInfluences[0] = read('.open');
      }
    }
  };
  return {scene, pose, nodes, cuts};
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
  return (labels, width, height) => {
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
      const bx = left ? margin : width - w - margin;
      const by = Math.min(height - 48, Math.max(76, height*row));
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

export async function createStage(board, model, canvas, svg, signal) {
  const renderer = new T.WebGLRenderer({canvas, alpha: true, antialias: true});
  renderer.localClippingEnabled = true;
  const ids = new Set(board.nodes.flatMap(n => (n.items || []).map(item => item.source)).filter(Boolean));
  for (const cut of Object.values(board.sections)) if (cut.source) ids.add(cut.source);
  for (const [name, spec] of Object.entries(board.envelopes || {})) {
    ids.delete(name);
    ids.add(spec.source);
    spec.surfaces.forEach(id => ids.add(id));
  }
  const sources = await procedureSurfaces(model, ids, signal);
  const {scene, pose, nodes} = assembly(board, sources);
  const camera = new T.OrthographicCamera(-1, 1, 1, -1, 1, 4800);
  scene.add(camera);
  scene.add(new T.HemisphereLight(0xfff7ef, 0x8f9eac, 1.45));
  const keyLight = new T.DirectionalLight(0xfff3df, 2.05);
  const rim = new T.DirectionalLight(0xb7e2ff, 2.65);
  const fill = new T.DirectionalLight(0xc9e0ff, .65);
  for (const light of [keyLight, rim, fill]) {
    camera.add(light, light.target);
    light.target.position.set(0,0,-1600);
  }
  keyLight.position.set(-800, 1050, -630);
  rim.position.set(500, 200, -2300);
  fill.position.set(700,-400,-800);
  const annotate = annotations(svg, nodes, camera);
  let width;
  let height;
  const mix = document.createElement('canvas');
  mix.setAttribute('aria-hidden', 'true');
  mix.className = 'movie-dissolve';
  mix.hidden = true;
  canvas.after(mix);
  function draw(shot, fraction, transition = true) {
    const w = canvas.clientWidth;
    const h = canvas.clientHeight;
    if (!w || !h) return;
    if (w !== width || h !== height) {
      width = w;
      height = h;
      renderer.setPixelRatio(Math.min(devicePixelRatio, w < 560 ? 1.6 : 1.4));
      renderer.setSize(w, h, false);
    }
    // Only the two short dissolves need a second image. Take it in the
    // same animation frame, without enabling preserveDrawingBuffer.
    const next = board.shots[board.shots.indexOf(shot) + 1];
    const fade = transition && next && shot.transition === '叠化' ? smooth(clamp(1-(1-fraction)*shot.seconds/.52)) : 0;
    if (transition) mix.hidden = fade === 0;
    if (fade > 0) draw(next, 0, false);
    const ctx = fade > 0 && mix.getContext('2d');
    if (ctx) {
      if (mix.width !== canvas.width || mix.height !== canvas.height) {
        mix.width = canvas.width;
        mix.height = canvas.height;
      }
      ctx.clearRect(0, 0, mix.width, mix.height);
      ctx.globalAlpha = fade;
      ctx.drawImage(canvas, 0, 0);
    }
    pose(shot, fraction);
    // Target, minimum vertical and horizontal coverage, azimuth, elevation.
    const [x,y,z,v,u,yaw,pitch] = shot.camera.map((a, i) =>
      shot.to ? blend(a, shot.to[i], smooth(clamp(fraction / (shot.hold || 1)))) : a);
    const span = Math.max(v, u*h/w);
    camera.top = span/2;
    camera.bottom = -span/2;
    camera.right = span*w/h/2;
    camera.left = -camera.right;
    camera.updateProjectionMatrix();
    const focus = vec([x,y,z]);
    camera.position.setFromSphericalCoords(1600, (90-pitch)*rad, yaw*rad).add(focus);
    camera.lookAt(focus);
    camera.updateMatrixWorld();
    renderer.render(scene, camera);
    if (!transition) return;
    if (ctx) {
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = 1-fade;
      ctx.drawImage(canvas,0,0);
      ctx.globalCompositeOperation = 'source-over';
      renderer.clear();
    }
    svg.setAttribute('opacity', 1-fade);
    annotate(shot.labels, w, h);
    canvas.dataset.frame = shot.title;
  }
  return {draw};
}

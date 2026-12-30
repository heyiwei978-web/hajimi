import * as T from 'three';
import {finish} from './anatomy-studio.mjs';
import {pocket} from './anatomy-fracture-pocket.mjs';

export const vector = a => new T.Vector3(...a);
export const unit = a => vector(a).normalize();
export const clamp = x => Math.min(1,Math.max(0,x));
export const ease = x => x < .5 ? 2*clamp(x)**2 : 1-2*(1-clamp(x))**2;
export const ramp = (x,a,b) => ease((x-a)/(b-a));
const middle = new T.Vector3();
const epsilon = 1e-8;

// Display material values, never thresholds or clinical measurements.
export const finishes = {
  bone:[0xead7b2,.65,0,'bone'], core:[0xdcae7b,.85,0,'cut'], rim:[0xf0dab8,.65,0,'bone'],
  cartilage:[0xfbf3df,.25,0,'cartilage'], hematoma:[0x70272e,.35,0,'tissue'],
  vessel:[0xba4342,.4,0,'red'], nerve:[0xe4bf64,.4,0,'tissue'], vein:[0x427da2,.4,0,'tissue'],
  muscle:[0x963735,.5,0,'muscle'], tendon:[0xf0ece0,.45,0,'tissue'],
  ligament:[0xdedecf,.45,0,'tissue'], membrane:[0xded9ca,.45,0,'capsule'],
  steel:[0xd3e0e7,.28,.90,'silver'], titanium:[0xacb7bd,.38,.85,'silver'],
  edge:[0xe2eced,.22,.95,'silver'], grip:[0x315368,.48,.28,'handle']
};

export function painted(geometry, name, type, role, parent, alpha=1, source='') {
  const [color,roughness,metalness,key] = finishes[type];
  const m = new T.MeshPhysicalMaterial({color,roughness,metalness,side:T.DoubleSide,
    transparent:alpha < 1,opacity:alpha,depthWrite:alpha >= 1,clearcoat:type === 'cartilage' ? .4 : 0});
  finish(m,geometry,{finish:key,source},middle);
  const mesh = new T.Mesh(geometry,m);
  mesh.name = name;
  Object.assign(mesh.userData,{role,partOf:parent.name || name,baseAlpha:alpha,
    xray:['bone','fragment','implant'].includes(role)});
  mesh.castShadow = alpha >= 1;
  mesh.receiveShadow = true;
  mesh.renderOrder = role === 'fragment' ? 3 : 1;
  parent.add(mesh);
  return mesh;
}

export function alpha(mesh, amount) {
  const m = mesh.material;
  mesh.visible = amount > .0001;
  m.opacity = clamp(amount);
  const semi = amount < .999;
  if (semi !== m.transparent) {
    m.transparent = semi;
    m.depthWrite = !semi;
    m.needsUpdate = true;
  }
  mesh.castShadow = !semi;
}

// Some BodyParts3D entries contain both hands or feet in one indexed
// geometry. Select complete disconnected triangles in specimen space,
// preserving their winding and source order without a synthetic cut.
export function sideSurface(g,side) {
  if (!side) return g.clone();
  if (!['right','left'].includes(side) || !g.index) throw new Error('Expected an indexed paired surface');
  const p=g.attributes.position;
  const belongs=i=>side==='right' ? p.getX(i)<0 : p.getX(i)>0;
  const faces=[],active=new Set();
  for (let k=0;k<g.index.count;k+=3) {
    const tri=[g.index.getX(k),g.index.getX(k+1),g.index.getX(k+2)];
    if (!tri.some(belongs)) continue;
    if (!tri.every(belongs)) throw new Error('Paired anatomy crosses the midline');
    faces.push(...tri);
    tri.forEach(i=>active.add(i));
  }
  if (!faces.length) throw new Error('Missing specimen side');
  const order=Array.from(active).sort((a,b)=>a-b);
  const ix=new Map(order.map((v,i)=>[v,i]));
  const result=new T.BufferGeometry();
  for (const key of ['position','normal']) {
    const a=g.attributes[key];
    if (!a) continue;
    const out=new T.BufferAttribute(new Float32Array(3*order.length),3);
    order.forEach((j,i)=>out.setXYZ(i,a.getX(j),a.getY(j),a.getZ(j)));
    result.setAttribute(key,out);
  }
  result.setIndex(faces.map(v=>ix.get(v)));
  if (!result.attributes.normal) result.computeVertexNormals();
  return result;
}

const keyPoint = p => p.toArray().map(n=>Math.round(n*1e5)).join('/');
function geometry(vertices,normals,indices) {
  const g = new T.BufferGeometry();
  g.setAttribute('position',new T.Float32BufferAttribute(vertices,3));
  if (indices) g.setIndex(indices);
  if (normals) g.setAttribute('normal',new T.Float32BufferAttribute(normals,3));
  else g.computeVertexNormals();
  return g;
}

// Intersect the *original* triangles. Only the signed distances are
// perturbed. Each new vertex is shared by both cut lips and both caps.
export function fractureSection(source, spec) {
  const at = vector(spec.at), n = unit(spec.normal);
  const u = unit(spec.up).projectOnPlane(n).normalize(), a = n.clone().cross(u);
  if (u.lengthSq() < .99) throw new Error('Invalid transverse direction');
  const {position,normal} = source.attributes;
  const pitch = spec.grain || 1;
  // A bounded paraboloid can pick out a peripheral chip without
  // bisecting the shaft or crossing the first fracture perimeter.
  const [bendU,bendA] = spec.curvature || [0,0];
  const relief = (x,y) => bendU*x*x+bendA*y*y+(spec.amplitude ?? 1)*(
    .49*Math.sin((.53*x+.32*y)/pitch) + .35*Math.sin((1.23*y-.75*x)/pitch) +
    .25*Math.cos((1.12*x+1.61*y)/pitch));
  const vertices = Array.from({length:position.count},(_,index)=>{
    const p = new T.Vector3().fromBufferAttribute(position,index);
    const offset = p.clone().sub(at);
    const d = offset.dot(n)-relief(offset.dot(u),offset.dot(a));
    return {p,norm:new T.Vector3().fromBufferAttribute(normal,index),d:Math.abs(d)>epsilon ? d : epsilon};
  });
  const sets = [{points:[],normals:[]},{points:[],normals:[]}];
  const graph = new Map(), cache = new Map();
  const sample = i => source.index ? source.index.getX(i) : i;
  function node(v) {
    const id = keyPoint(v.p);
    if (!graph.has(id)) graph.set(id,{p:v.p,next:new Set()});
    return graph.get(id);
  }
  for (let i=0;i<(source.index?.count || position.count);i+=3) {
    const poly = [[],[]], crossing = [];
    for (let j=0;j<3;j++) {
      const k = sample(i+j), l = sample(i+(j+1)%3);
      const first = vertices[k], second = vertices[l];
      const side = Number(first.d>0);
      poly[side].push(first);
      if (side === Number(second.d>0)) continue;
      const id = Math.min(k,l)*position.count+Math.max(k,l);
      let value = cache.get(id);
      if (!value) {
        const f = first.d/(first.d-second.d);
        value = {p:first.p.clone().lerp(second.p,f),norm:first.norm.clone().lerp(second.norm,f).normalize()};
        cache.set(id,value);
      }
      poly[0].push(value);
      poly[1].push(value);
      crossing.push(node(value));
    }
    if (crossing.length === 2 && crossing[0] !== crossing[1]) {
      crossing[0].next.add(crossing[1]);
      crossing[1].next.add(crossing[0]);
    }
    for (let s=0;s<2;s++) {
      for (let j=2;j<poly[s].length;j++) {
        for (const {p,norm} of [poly[s][0],poly[s][j-1],poly[s][j]]) {
          sets[s].points.push(p.x,p.y,p.z);
          sets[s].normals.push(norm.x,norm.y,norm.z);
        }
      }
    }
  }
  const remaining = new Set(graph.values()), loops = [];
  while (remaining.size) {
    const loop = [];
    let current = remaining.values().next().value;
    while (current && remaining.has(current)) {
      if (current.next.size !== 2) throw new Error('Open fracture perimeter on '+spec.source);
      remaining.delete(current);
      loop.push(current.p);
      current = [...current.next].find(v=>remaining.has(v));
    }
    if (loop.length<3) throw new Error('Short fracture perimeter');
    loops.push(loop);
  }
  if (!loops.length) throw new Error('Section missed '+spec.source);
  loops.sort((x,y)=>y.length-x.length);
  return {n,u,a,at,relief,loops,sides:sets.map(s=>geometry(s.points,s.normals))};
}

// Build a cortical annulus and a discretised raised trabecular bed. For
// non-star-shaped contours the triangulation preserves the outer concavity.
function caps(cut,spec) {
  const {n,u,a,at,relief} = cut;
  const shell = [], bed = [], shellIndices = [], bedIndices = [];
  for (const path of cut.loops) {
    const loop = [...path];
    const project = p => new T.Vector2(p.clone().sub(at).dot(u),p.clone().sub(at).dot(a));
    if (T.ShapeUtils.area(loop.map(project))<0) loop.reverse();
    const m = loop.length;
    let center = loop.reduce((c,p)=>c.add(p),new T.Vector3()).divideScalar(m);
    if (path === cut.loops[0] && spec.center) {
      center = at.clone().addScaledVector(u,spec.center[0]).addScaledVector(a,spec.center[1]);
    }
    const radii = loop.map(p=>p.clone().sub(center).projectOnPlane(n).length());
    const mean = radii.reduce((sum,x)=>sum+x,0)/m;
    const r = Math.max(.55,1-(spec.thickness || 1.5)/mean);
    const point = (p,t) => {
      const b = center.clone().lerp(p,t), q = project(b);
      const edge = Math.max(0,1-(1-t)*7);
      const v = b.clone().sub(at);
      const h = relief(q.x,q.y)+.16*Math.sin(q.x*3.1)*Math.cos(q.y*2.7);
      return b.addScaledVector(n,(h-v.dot(n))*(1-edge));
    };
    const ring = loop.map(p=>point(p,r));
    const offset = shell.length/3;
    for (let i=0;i<m;i++) {
      shell.push(...loop[i].toArray(),...ring[i].toArray());
      const j = offset+2*i, k = offset+2*((i+1)%m);
      shellIndices.push(j,k,k+1,j,k+1,j+1);
    }
    const star = loop.every((p,i)=>p.clone().sub(center).cross(loop[(i+1)%m].clone().sub(center)).dot(n)>0);
    const start = bed.length/3;
    if (!star) {
      const tri = T.ShapeUtils.triangulateShape(ring.map(project),[]);
      for (const p of ring) bed.push(...p.toArray());
      for (const face of tri) bedIndices.push(...face.map(j=>j+start));
      continue;
    }
    const rows = Math.max(5,Math.min(22,Math.round(mean)));
    bed.push(...point(loop[0],0).toArray());
    for (let row=1;row<=rows;row++) {
      for (let i=0;i<m;i++) {
        bed.push(...(row===rows?ring[i]:point(loop[i],r*row/rows)).toArray());
        const j = start+1+(row-1)*m+i, k = start+1+(row-1)*m+(i+1)%m;
        if (row===1) bedIndices.push(start,j,k);
        else bedIndices.push(j-m,j,k,k,k-m,j-m);
      }
    }
  }
  return [geometry(shell,null,shellIndices),geometry(bed,null,bedIndices)];
}

function reversed(source) {
  const clone = source.clone();
  const indices = clone.index.array;
  for (let i=0;i<indices.length;i+=3) [indices[i],indices[i+1]] = [indices[i+1],indices[i]];
  clone.computeVertexNormals();
  return clone;
}

function fractureInk(parent,loop,radius) {
  const g = new T.TubeGeometry(new T.CatmullRomCurve3(loop,true),Math.max(72,loop.length*2),radius,7,true);
  const m = new T.MeshBasicMaterial({color:0xffb755,transparent:true,opacity:0,depthWrite:false});
  const marker = new T.Mesh(g,m);
  marker.renderOrder = 6;
  marker.name = 'fracture-highlight';
  parent.add(marker);
  return marker;
}

export function buildFragments(parent,source,spec) {
  const cut = fractureSection(source,spec), [shell,bed] = spec.pocket ? pocket(cut,spec,0) : caps(cut,spec);
  const groups = [], surfaces = [], ink = [];
  for (const side of [0,1]) {
    const group = new T.Group(), name = spec.ids[side];
    group.name = name;
    parent.add(group);
    groups.push(group);
    const outer = painted(cut.sides[side],name+'-cortex','bone','fragment',group,1,spec.source);
    const [edge,inside]=!side ? [shell,bed] : spec.pocket ? pocket(cut,spec,1) : [reversed(shell),reversed(bed)];
    const rim = painted(edge,name+'-rim','rim','fragment',group);
    const core = painted(inside,name+'-bed','core','fragment',group);
    // The adjacent faces are not extra cortical shells in projection.
    rim.userData.xray = core.userData.xray = 'soft';
    for (const mesh of [outer,rim,core]) {
      // An explicit render-scale clearance prevents co-planar caps from
      // z-fighting at reduction. Both pieces always retain their own pose.
      const shift = (side?1:-1)*(spec.margin ?? .05);
      if (mesh===outer) {
        const p = mesh.geometry.attributes.position;
        const point = new T.Vector3();
        for (let i=0;i<p.count;i++) {
          point.fromBufferAttribute(p,i);
          let signed = point.dot(cut.n)-cut.at.dot(cut.n);
          if (spec.curvature) {
            const off = point.clone().sub(cut.at);
            signed -= cut.relief(off.dot(cut.u),off.dot(cut.a));
          }
          const d = Math.abs(signed);
          if (d>=4) continue;
          point.addScaledVector(cut.n,shift*(1-ramp(d,1.3,4)));
          p.setXYZ(i,point.x,point.y,point.z);
        }
        p.needsUpdate = true;
      } else mesh.position.addScaledVector(cut.n,shift);
      surfaces.push(mesh);
    }
    ink.push(fractureInk(group,cut.loops[0],spec.stroke || .5));
  }
  // A single separation can cross both pubic rami. Each rim needs its
  // own line on each fragment, without bridging the obturator foramen.
  if (spec.allLoops) for (const loop of cut.loops.slice(1)) {
    for (const group of groups) ink.push(fractureInk(group,loop,spec.stroke || .5));
  }
  return {cut,groups,surfaces,ink};
}

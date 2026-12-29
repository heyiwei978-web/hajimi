import * as T from 'three';
import {instrument} from './anatomy-instruments.mjs';
import {finish} from './anatomy-studio.mjs';

// Coordinates describe the aligned teaching meshes only. These are display
// dimensions, not implant specifications, patient measurements or thresholds.
const tau = 2*Math.PI;
const pitch = 3.25;
const needleLength = 190;
const outside = -245;
const clamp = x => Math.min(1, Math.max(0, x));
const span = (x, a, b) => clamp((x-a)/(b-a));
const ease = t => t < .5 ? 2*t*t : 1-2*(1-t)**2;
const reach = (t, end) => outside * (1-clamp(t/end))**3;
const leave = (t, start) => outside * span(t,start,1)**3;
const vec = p => new T.Vector3(...p);
const radial = (r, a) => [r*Math.cos(a), r*Math.sin(a)];
const polygon = (r, a, n) => r*Math.cos(Math.PI/n)/Math.cos(a%(tau/n)-Math.PI/n);
const hex = (z, radius) => a => [z, polygon(radius,a,6)];

// Sweep a *closed* section from the outside along +Z and back through its
// lumen. Cut flutes, hex sockets and lead-ins are part of the solid itself.
// A partial sweep closes its ends to make an open scale window.
function shell(rows, sides = 36, start = 0, arc = tau) {
  const points = [];
  const faces = [];
  const columns = sides + Number(arc < tau);
  const rings = rows.map(row => {
    const ring = [];
    const pole = Array.isArray(row) && row[1] === 0;
    for (let i = 0; i < columns; i++) {
      const a = start + arc*i/sides;
      if (i && pole) ring.push(ring[0]);
      else {
        const [z,r] = typeof row === 'function' ? row(a) : row;
        ring.push(points.length/3);
        points.push(...radial(r,a),z);
      }
    }
    return ring;
  });
  rings.forEach((ring,j) => {
    const next = rings[(j+1)%rings.length];
    for (let i = 0; i < sides; i++) {
      const k = (i+1)%columns;
      if (ring[i] !== ring[k]) faces.push(ring[i],ring[k],next[i]);
      if (next[i] !== next[k]) faces.push(ring[k],next[k],next[i]);
    }
  });
  if (arc < tau) {
    const cross = rows.map(([z,r]) => new T.Vector2(r,z));
    for (const [i,j,k] of T.ShapeUtils.triangulateShape(cross, [])) {
      faces.push(rings[i][0],rings[j][0],rings[k][0],
        rings[k][sides],rings[j][sides],rings[i][sides]);
    }
  }
  return geometry(points,faces);
}

function geometry(points, faces) {
  const g = new T.BufferGeometry();
  g.setAttribute('position',new T.Float32BufferAttribute(points,3));
  g.setIndex(faces);
  g.computeVertexNormals();
  return g;
}

function repeat(count, make) {
  const points = [];
  const faces = [];
  for (let i = 0; i < count; i++) {
    const g = make(i);
    const offset = points.length/3;
    for (const v of g.attributes.position.array) points.push(v);
    for (const id of g.index.array) faces.push(offset+id);
  }
  return geometry(points,faces);
}

// The first wire is also the temporary K-wire. The drive fits over its
// plain trailing end and can detach without crossing the sharpened point.
function guide() {
  const facet = (z,r) => a => [z,polygon(r,a,3)];
  return shell([[-needleLength,0],[-needleLength,.61],[-needleLength+.18,.79],
    [-needleLength+1,.79],[-8,.79],[-6,.775],[-4.2,.76],
    facet(-3.6,.77),facet(-.28,.075),[0,0]],24);
}

function band(z,r,width,thickness = .035) {
  return shell([[z,r],[z+.02,r+thickness],[z+width-.02,r+thickness],[z+width,r],
    [z+width-.02,r-.008],[z+.02,r-.008]],24);
}

function knurl(radius,start,count,step) {
  return instrument({shape:'knurl', radius, start, count, step}).rotateX(Math.PI/2);
}

function grip(z,r,count,phase = 0) {
  return a => [z,r*(.95+.05*Math.cos(count*a+phase))];
}

function collet() {
  return shell([[-28,2.52],[-27.8,3.12],[-25.2,3.18],[-24.9,3.6],[-23.9,3.6],
    grip(-23.4,4.85,12),grip(-21.3,5.03,12),grip(-11.8,5.03,12),grip(-11.4,4.85,12),
    [-10.9,3.81],[-8.2,3.81],[-7.8,3.56],[-5.5,3.34],[-5.1,2.92],
    [-1.4,1.64],[-.3,1.5],[0,1.29],[0,.91],[-.24,.82],[-6,.82],
    [-7,1.1],[-27.6,1.1],[-28,1.43]],48);
}

// Two continuously milled helical channels. The end lands rise to the
// cutting lips ahead of the recessed relief faces. The central bore stays
// open along the entire drill and clears the guide even at the blade.
function cannulatedDrill() {
  const profile = [[-157,2.04],[-155,2.16],[-67,2.16],[-64,2.2]];
  for (let i = 0; i <= 112; i++) {
    const z = -63.6 + 62.6*i/112;
    profile.push(a => {
      const groove = .5+.5*Math.sin(2*a-tau*z/9.4);
      return [z,2.2-.80*clamp((z+64)/4)*groove**1.4];
    });
  }
  for (const [offset,radius,gap] of [[-.18,2.2,.78],[0,2.13,.74],[-.08,1.12,.27],[-.21,.98,.19]]) {
    profile.push(a => {
      const valley = (.5+.5*Math.sin(2*a+.49))**1.4;
      return [offset-gap*valley,radius-Math.max(0,radius-1.4)*valley];
    });
  }
  profile.push([-1.6,.98],[-156.82,.98],[-157,1.14]);
  return shell(profile,36);
}

// Use the studio shader's object-space coordinate. The eleven graduations
// have zero relief: they cannot increase the shaft radius, fill its central
// bore, alter the projected silhouette or add a second contact surface.
function etchDrill(material) {
  const studio = material.onBeforeCompile;
  material.customProgramCacheKey = () => 'procedure-studio-etched-drill';
  material.onBeforeCompile = shader => {
    studio(shader);
    shader.fragmentShader = shader.fragmentShader.replace('#include <color_fragment>', `
      #include <color_fragment>
      {
        float grade = clamp(floor((mm.z + 137.)/6.5 + .5), 0., 10.);
        float halfWidth = mod(grade, 5.) < .5 ? .60 : .17;
        float offset = abs(mm.z + 137. - grade*6.5 - halfWidth);
        float softness = clamp(.55*fwidth(mm.z), .018, .46);
        float ink = 1. - smoothstep(halfWidth-softness, halfWidth+softness, offset);
        diffuseColor.rgb *= mix(vec3(1.), vec3(.045,.073,.097), ink*step(2.,length(mm.xy)));
      }
    `);
  };
}

function drillHub() {
  return shell([[-207,4.34],[-206.7,5.41],[-204.4,5.41],[-204,6.25],
    grip(-202,7.9,8),grip(-196,8.02,8),grip(-181,7.62,8),grip(-177,6.85,8),
    [-176,5.88],[-174,5.88],[-173.3,5.55],[-166,5.55],[-165.8,4.84],
    [-162.7,4.84],[-162,4.54],[-157.2,2.48],[-157,2.12],[-157,1.14],
    [-157.2,1],[-206.3,1],[-207,1.8]],48);
}

// Index marks are actual arcs. The slot in the distal scale exposes the
// stationary wire as the reading collar tracks its end.
function graduations() {
  return repeat(19,i => {
    const z = -125+2*i;
    const sweep = i%5 === 0 ? 1.14 : i%2 ? .34 : .59;
    return shell([[z,3.2],[z,3.246],[z+.24,3.246],[z+.24,3.2]],9,.88-sweep,sweep);
  });
}

function scaleWindow() {
  return shell([[-130,3.2],[-82,3.2],[-82,1.08],[-130,1.08]],34,2.24,tau-1.34);
}

function scaleStem(narrowRim) {
  return shell([[-82,3.2],[-81.6,3.7],[-76,3.7],[-74,3.12],[-71,2.32],
    [-15,2.32],[-10,2.64],[-7,2.64],[-4.5,3.18],[-2,3.18],[-1.65,3.98],
    [-1.4,4.1],[0,4.1],[0,narrowRim ? 4.01 : 3.76],[-.74,2.15],[-1.7,1.17],[-2.2,1.08],[-82,1.08]]);
}

// A single continuous bore joins the driver recess to the bevel at the
// far end. Generate the thread and its animation with the same signed lead.
function implant(length,seat,shallowHead) {
  const z = -length-seat;
  // The smaller ankle head bears on its rim. A shallow recess below it
  // keeps the central bevel clear of the convex malleolar entry surface.
  const shoulder = shallowHead
    ? [[z-.03,3.87],[z-.05,3.44],[z+.07,2.89],[z+.19,2.44]]
    : [[z,3.87],[z+.12,3.44],[z+.28,2.89],[z+.55,2.44]];
  const rows = [[z-4.75,3.16],[z-4.67,3.47],[z-4.34,3.76],[z-3.86,3.92],
    [z-1.62,3.99],[z-.7,4.1],[z,4.1],...shoulder,[z+1.19,2.25],[z+2.2,2.25],
    [-31.5,2.25],[-29.7,2.12],[-29.2,2.08]];
  for (let i = 0; i <= 156; i++) {
    const h = -29+i*28/156;
    rows.push(a => {
      const phase = h/pitch-a/tau;
      const x = phase-Math.floor(phase);
      const flank = clamp(Math.min((x-.13)/.38,(.9-x)/.235));
      const taper = clamp(Math.min((h+29)/2.15,(-h-1)/1.8));
      return [h,2.08+.57*flank*taper];
    });
  }
  rows.push([-.64,2.04],[-.18,1.78],[0,1.44],[0,1.17],[-.23,.99],[-.63,.965],
    [z-1.29,.965],[z-1.62,1.25],hex(z-1.62,2.06),hex(z-1.78,2.16),
    hex(z-4.32,2.16),hex(z-4.62,2.29),hex(z-4.75,2.59));
  return shell(rows,36);
}

function driver() {
  return shell([[-146,2.76],[-145.7,2.88],[-18,2.88],[-15,2.73],[-12,2.56],
    [-10,2.56],[-9.6,2.45],hex(-8.5,2.04),hex(-.27,2.04),hex(0,1.86),
    [0,1.17],[-.24,1.03],[-145.9,1.03],[-146,1.22]],36);
}

function driverGrip() {
  return shell([[-213,4.8],[-212.7,6.15],[-211,7.21],[-209.5,7.46],
    grip(-207,8.05,6),grip(-204,8.46,6),grip(-197,8.46,6),
    grip(-181,7.91,6,.25),grip(-170,7.72,6,.4),grip(-165,7.4,6,.45),
    [-162,5.23],[-161,4.91],[-157,4.91],[-156,4.58],[-151,4.58],
    [-150,4.05],[-147,3.84],[-146,3.23],[-146,1.22],[-147,1.06],
    [-212,1.06],[-213,1.75]],48);
}

const finishes = {
  wire:[0xeaf1fa, .22, .95],
  cutter:[0xf6f8fb, .22, .95],
  alloy:[0xb1becd, .38, .85],
  steel:[0xc2d1df, .28, .90],
  grip:[0x596f89, .34, .86],
  cobalt:[0x376987, .32, .84],
  index:[0xc89b5d, .31, .86],
  mark:[0x394957, .32, .86],
  chip:[0xead9b9, .77, 0]
};

// Reuse tools across lanes. Only the captive screws have different lengths.
// Each visible object still has its own transform and contact identity.
function tooling() {
  const parts = new Map();
  const coatings = new Map();
  function add(group, name, make, finishName, unique = false) {
    const key = unique ? group.name+'-'+name : name;
    if (!parts.has(key)) parts.set(key,make());
    const g = parts.get(key);
    if (!coatings.has(finishName)) {
      const [color,roughness,metalness] = finishes[finishName];
      const m = new T.MeshPhysicalMaterial({color,roughness,metalness});
      finish(m,g,{finish: metalness ? 'metal' : 'cut'},new T.Vector3());
      if (finishName === 'cutter') etchDrill(m);
      coatings.set(finishName,m);
    }
    const mesh = new T.Mesh(g,coatings.get(finishName));
    const {axisIndex,role,contact} = group.userData;
    mesh.name = group.name + '-' + name;
    mesh.userData = {role, axisIndex, partOf:group.name, contact, xray:role !== 'other'};
    mesh.castShadow = mesh.receiveShadow = role !== 'other';
    group.add(mesh);
    return mesh;
  }
  return add;
}

function lane(axis, index, orientation, add, bone, scale) {
  const {entry,length,seat} = axis;
  const base = new T.Group();
  base.name = 'axis-' + (index+1);
  base.position.copy(vec(entry));
  base.quaternion.copy(orientation);
  base.scale.setScalar(scale);
  function part(name, contact, role = 'instrument', parent = base) {
    const group = new T.Group();
    group.name = name+'-'+(index+1);
    group.userData = {axisIndex:index,role,contact};
    parent.add(group);
    return group;
  }
  const wire = part('wire',bone+' guide channel across both fragments');
  add(wire,'tri-point',guide,'wire');
  add(wire,'depth-bands',() => repeat(6,i => band(-168+12*i,.79,.95,.009)),'mark');
  add(wire,'rear-index',() => band(-187,.79,1.9,.009),'index');
  const feed = part('chuck','External wire collet');
  add(feed,'coupling',collet,'steel');
  add(feed,'sleeve',() => band(-10.7,3.81,1.9),'cobalt');
  add(feed,'end-grip',() => knurl(3.24,-27.2,3,.77),'grip');
  const drill = part('drill',bone+' guide channel, two cutting lands and withdrawal');
  add(drill,'flutes',cannulatedDrill,'cutter');
  add(drill,'motor',drillHub,'steel');
  add(drill,'motor-ring',() => band(-173,5.55,2.35),'cobalt');
  add(drill,'ribs',() => knurl(5.59,-170,5,.72),'grip');
  const gauge = part('gauge','External cortical entry contact over guide');
  add(gauge,'stem',() => scaleStem(bone==='UM2'),'steel');
  add(gauge,'window',scaleWindow,'steel');
  add(gauge,'ticks',graduations,'mark');
  add(gauge,'front-grip',() => knurl(3.72,-81,6,.84),'grip');
  add(gauge,'tail',() => shell([[-145,2.76],[-144,3.67],[-141,4.17],[-132,4.17],
    [-130,3.2],[-130,1.08],[-144,1.08],[-145,1.43]]),'grip');
  const readout = add(gauge,'sliding-index',() => shell([[-.98,3.69],[-.79,4.03],
    [.79,4.03],[.98,3.69],[.98,3.54],[.72,3.34],[-.72,3.34],[-.98,3.54]]),'index');
  const screw = part('screw',bone+' intentional threaded engagement and integral head seat','implant');
  add(screw,'cannulated',() => implant(length,seat,bone==='UM2'),'alloy',true);
  Object.assign(screw.userData,{pitch,length,seat,bore:.965,outerThread:2.65,headRadius:4.1});
  const bit = part('driver','Cannulated hex driver engages the screw socket only');
  add(bit,'hex',driver,'steel');
  add(bit,'handle',driverGrip,'grip');
  add(bit,'handle-rib',() => knurl(4.92,-160.44,4,.92),'steel');
  add(bit,'handle-trim',() => band(-155.83,4.58,3.86),'index');
  add(bit,'shaft-trim',() => band(-19.42,2.88,1.16),'cobalt');
  const chips = part('chips','Temporary teaching particles outside entry','other');
  for (let j = 0; j < 12; j++) {
    add(chips,'flake-'+j,() => new T.IcosahedronGeometry(1,0).scale(.65,.29,.39),'chip');
  }
  function at(z,x = 0,y = 0) {
    return new T.Vector3(x,y,z).multiplyScalar(scale).applyQuaternion(orientation).add(base.position).toArray();
  }
  return {base,at,length,seat,wire,feed,drill,gauge,readout,screw,bit,chips};
}

function place(group,z,spin = 0) {
  group.visible = true;
  group.position.z = z;
  group.rotation.z = spin;
}

// Ejection starts only after the lips reach the entry. A local seed gives
// every chip its own flight without relying on render order or wall time.
function debris(l, t) {
  if (t<=0 || t>=1) return;
  l.chips.visible = true;
  const amount = Math.min(1, t*14, (1-t)*8);
  l.chips.children.forEach((flake,j) => {
    const u = (2.7*t+j*.61803398875)%1;
    const a = j*2.39996 + 1.2*t;
    const r = 2.8+(2.35+j%4*.54)*u;
    const scale = amount * Math.sin(Math.PI*u)**.65 * (.64+.16*(j%5));
    flake.visible = scale > .001;
    flake.scale.setScalar(Math.max(.001,scale));
    flake.position.set(r*Math.cos(a)-2.25*u*u,r*Math.sin(a),-l.seat-.65-3.7*u-3*u*u);
    flake.rotation.set(j*.64+u*5,u*7.8-a,a+u*4.45);
  });
}

function wireAdvance(l,t) {
  const feed = ease(span(t,.24,.83));
  const z = reach(t,.24)+l.length*feed;
  const spin = tau*10*(1-(1-span(t,.12,.83))**3);
  if (t>0) place(l.wire,z,spin);
  if (t>0 && t<1) place(l.feed,z-needleLength+6+leave(t,.83),spin);
  return z;
}

function drillAdvance(l,t) {
  const feed = span(t,.22,.64);
  const back = span(t,.64,.85);
  const z = reach(t,.22)+(l.length-4)*(ease(feed)-ease(back))+leave(t,.85);
  const drive = span(t,.12,.64);
  // Rapid initial cut, progressive slowdown, short reverse on withdrawal.
  const spin = tau*(14*(1-(1-drive)**2)-3*ease(back));
  if (t>0 && t<1) place(l.drill,z,spin);
  debris(l,feed);
  return z;
}

function gaugeAdvance(l,t) {
  const z = -l.seat+reach(t,.38)+leave(t,.75);
  if (t>0 && t<1) place(l.gauge,z);
  const u = ease(span(t,.38,.70));
  l.readout.position.z = -85 + u*(l.length-needleLength+l.seat+85);
  return z;
}

function screwAdvance(l,t) {
  const drive = ease(span(t,.19,.83));
  // Engage the helical motion before the inclined outer cortex can touch
  // the bevel. A centre-line entry alone would start rotation too late.
  const travel = l.length+l.seat;
  const z = reach(t,.19)-l.seat+travel*drive;
  // Linear lead in space, eased in time. Angle and translation are derived
  // from a single scalar, so a seek never adds or loses a partial turn.
  const spin = tau*(drive-1)*travel/pitch;
  if (t>0) place(l.screw,z,spin);
  if (t>0 && t<1) place(l.bit,z-l.length-l.seat-1.84+leave(t,.83),spin);
  return z;
}

function pull(l,t) {
  const z = l.length+(outside-l.length)*ease(span(t,.21,1));
  if (t<1) place(l.wire,z);
  if (t>0 && t<1) place(l.feed,z-needleLength+6+reach(t,.21));
  return z;
}

const phases = ['idle','wire','confirm','drill','gauge','screw','withdraw','locked'];
const gold = '#f1c791';
const blue = '#a7e1f4';
const label = (name,point,side,row,color = blue) => [name,point,side,row,null,color];
const serial = ['一','二','三'];

function showOperation(lanes,stage,t,index) {
  const l = lanes[index];
  const serialName = serial[index];
  const point = z => l.at(Math.max(-32,Math.min(z,l.length-3)));
  const overWire = () => label('导针',l.at(-39),'left',.68);
  const implanted = () => label('空心钉',l.at(-l.seat-2.3),'left',.65,gold);
  if (stage === 'wire') {
    const z = wireAdvance(l,t);
    const name = index ? '导针 '+serialName : '克氏针 · 临时固定';
    return {tools:index ? '导针 '+serialName : '克氏针 · 临时固定兼导针一',
      labels:[label(name,l.at(z),'right',.32)],focus:point(z)};
  }
  if (stage === 'confirm') {
    return {tools:'导针 · 三枚示意', labels:lanes.map((p,i) =>
      label('导针 '+serial[i],p.at(p.length),i===2 ? 'left' : 'right',[.67,.26,.34][i])),
    focus:lanes[0].at(lanes[0].length*.67)};
  }
  if (stage === 'drill') {
    const z = drillAdvance(l,t);
    return {tools:'空心钻 '+serialName+(t>.64 ? ' · 反转退出示意' : ' · 沿导针'),
      labels:[overWire(),label('空心钻',l.at(z),'right',.31,gold)],focus:point(z*.67)};
  }
  if (stage === 'gauge') {
    const z = gaugeAdvance(l,t);
    return {tools:'测深尺 '+serialName+' · 示意',labels:[
      label('测深尺',l.at(z-13),'right',.31),
      label('游标',l.at(z+l.readout.position.z,0,4),'left',.66,gold)],
    focus:l.at(-31-17*ease(span(t,0,.42))+17*ease(span(t,.72,1)))};
  }
  if (stage === 'screw') {
    const z = screwAdvance(l,t);
    const labels = [label('空心钉 '+serialName,l.at(z-3),'right',.31,gold)];
    if (l.bit.visible) labels.push(label('六角驱动',l.at(l.bit.position.z-7),'left',.67));
    return {tools:'空心钉 '+serialName+' · 空心六角驱动',labels,focus:point(z*.56)};
  }
  if (stage === 'withdraw') {
    const z = pull(l,t);
    const labels = [implanted()];
    if (l.wire.visible) labels.push(label('导针 '+serialName,l.at(z),'right',.31));
    return {tools:'逐枚拔出导针 · '+serialName,labels,focus:point(z*.4)};
  }
  return stage === 'locked' ? {tools:'空心钉 · 留置示意',
    labels:[implanted(),label('钉尖示意',l.at(l.length),'right',.30,gold)],focus:l.at(l.length*.49)}
    : {tools:'', labels:[],focus:l.at(0)};
}

// The positive local Z axis points into the bone. Keep entry, tip travel
// and seat contact in scene coordinates while scaling the entire tool set,
// including the bore, pitch, gauge, index marks and external driving parts.
export function cannulatedSet(spec, bone, count, scale=1, view) {
  const {direction,axes} = spec;
  const valid = p => Array.isArray(p) && p.length === 3 && p.every(Number.isFinite);
  if (!valid(direction) || !Array.isArray(axes) || axes.length !== count ||
      !Number.isFinite(scale) || scale<=0 ||
      axes.some(a => !valid(a.entry) || !Number.isFinite(a.length) || !Number.isFinite(a.seat) ||
        a.length <= 0 || a.seat <= 0)) {
    throw new Error('Incomplete '+bone+' display geometry');
  }
  for (const axis of axes) {
    const mark = (axis.length+axis.seat)/scale-needleLength;
    // The sliding index must clear both shoulders of this model's scale.
    if (mark<=-129 || mark>=-83) throw new Error('Guide end outside display window');
  }
  const d = vec(direction).normalize();
  const front = view ? vec(view).projectOnPlane(d) : d.clone().cross(new T.Vector3(0,1,0));
  if (!d.lengthSq() || front.lengthSq()<1e-9) throw new Error('Undefined guide frame');
  front.normalize();
  const up = front.clone().cross(d);
  const orientation = new T.Quaternion().setFromRotationMatrix(new T.Matrix4().makeBasis(up,front,d));
  const root = new T.Group();
  root.name = 'cannulated-screws';
  const add = tooling();
  // Leave the measured endpoints untouched. A small rendering clearance
  // absorbs rounding of the float32 bearing faces at exact tangency.
  const lanes = axes.map((axis,i) => lane({
    entry:axis.entry,length:axis.length/scale,seat:(axis.seat+.003)/scale
  },i,orientation,add,bone,scale));
  root.add(...lanes.map(l => l.base));
  function perform(stage,t,index) {
    const result = showOperation(lanes,stage,t,index);
    root.updateMatrixWorld(true);
    return result;
  }
  return {root,lanes,place,perform};
}

export function screwSystem(spec) {
  const {root,lanes,perform} = cannulatedSet(spec,'UM1',3);
  // Pass 'all' to run three consecutive channels within a single shot.
  // Each update owns every moving transform, including partial withdrawal.
  function update(stage,fraction,index = 0) {
    const phase = phases.indexOf(stage);
    if (phase<0 || !Number.isFinite(fraction)) throw new Error('Unknown instrument phase');
    let t = clamp(fraction);
    if (index === 'all' || stage === 'withdraw') {
      index = Math.min(2,Math.floor(t*3));
      t = t*3-index;
    }
    if (!Number.isInteger(index) || index<0 || index>2) throw new Error('Unknown guide axis');
    root.visible = phase>0;
    lanes.forEach((l,i) => {
      for (const child of l.base.children) child.visible = false;
      const parkedWire = stage === 'wire' ? i<index : stage === 'withdraw' ? i>index : phase>=2 && phase<=5;
      if (parkedWire) place(l.wire,l.length);
      if (stage === 'screw' ? i<index : phase>=6) place(l.screw,l.length);
    });
    return perform(stage,t,index);
  }
  update('idle',0);
  return {root,update};
}

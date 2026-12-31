import * as T from 'three';
import {instrument, ribbon} from './anatomy-instruments.mjs';
import {finish} from './anatomy-studio.mjs';
import {sheet, tissue, weave} from './anatomy-tissue.mjs';

// Right anterior teaching window. The incision follows the existing skin
// trace in a local frame (medial, proximal, outward). Profiles, timing and
// forces illustrate mechanics, not surgical measurements or segmentations.
const origin = new T.Vector3(-28,71,-15);
const rotation = new T.Quaternion().setFromAxisAngle(new T.Vector3(0,1,0),-.49);
const local = p => new T.Vector3(...p).sub(origin).applyQuaternion(rotation.clone().invert());
const world = p => new T.Vector3(...p).applyQuaternion(rotation).add(origin).toArray();
const axis = y => 3+.11*y;
const level = (x,y) => 81.8-Math.min(4.5,.06*y+.00045*y*y+.00065*x*x);
const clamp = t => Math.min(1,Math.max(0,t));
const smooth = t => clamp(t)**2*(3-2*clamp(t));
const ease = (t,a,b) => smooth((t-a)/(b-a));
const bell = (x,r) => Math.exp(-((x/r)**2));
const taper = y => Math.sqrt(Math.max(0,1-y*y));
const hookRow = side => side > 0 ? 11 : -10;
const capPoint = (u,v,z) => [4+.75*v+.66*u,4+.66*v-.75*u,z];
const dome = (u,v) => 27.1 - Math.min(3.3,.0031*u*u+.0025*(v-8)**2)
  - 9*smooth((Math.abs(u)-25)/10);

// All four actions are evaluated from absolute seconds on a shared clock.
// The travelling fronts drive both the steel tips and the local releases.
export function exposureState(t) {
  const skin = 40-90*ease(t,.52,2.52);
  const fat = 34-78*ease(t,4.34,5.08);
  const fascia = 17-57*ease(t,5.63,6.36);
  const capsule = 26-54*ease(t,11.25,13.25);
  const lift = ease(t,5.14,5.59)*(1-ease(t,5.73,5.91));
  const spread = ease(t,8,10);
  const recoil = Math.max(0,t-10);
  const spring = .34*Math.sin(16*recoil)*Math.exp(-4.5*recoil)*(1-ease(t,10.55,11));
  const skinTension = ease(t,2.46,3.87);
  const capTension = ease(t,13,14);
  const lip = (y,side) => {
    const length = taper((y+5)/45);
    const split = smooth((y-skin)/8);
    const pull = skinTension+ease(t,4.34,5.36)*.54+spread*.66;
    const oil = smooth((y-fat)/11)*taper((y+5)/39);
    const film = smooth((y-fascia)/6)*taper((y+5)/35)*smooth((17+10*ease(t,5.76,6.36)-y)/5);
    const slack = 1.35*bell(t-6.32,.21);
    const seated = ease(t,7.52,8);
    const compression = (seated+spread*.75)*bell(y-hookRow(side),6);
    const gap = taper((y+5)/33);
    return {
      skin:length*split*(.91+3.55*ease(t,1.06,2.5)+16.4*pull),
      fat:oil*(19.5+5*ease(t,5.36,6.47)+12*spread),
      fascia:film*(18.6+slack+13.6*spread),
      muscle:gap*(3.25*seated+22.8*spread+spring+compression),
      compression,roll:split*length*(.18+.82*skinTension),oil
    };
  };
  function cap(v) {
    return smooth((v-capsule)/6)*taper((v+1)/27)*(2.2+3.8*ease(t,11.48,13.25)+14.8*capTension);
  }
  return {t,skin,fat,fascia,capsule,spread,lift,lip,cap,skinTension,capTension};
}

const layers = ['skin','fat','fascia','muscle','capsule'];
function deform(state, kind) {
  return (y, side) => {
    const cap = kind === 4;
    const cut = cap ? null : state.lip(y,side);
    const gap = cap ? state.cap(y) : cut[layers[kind]];
    const turn = cap ? smooth(gap/8) : cut.roll;
    const fold = kind === 0 || cap;
    const angle = fold ? turn*(cap ? .97 : .914) : 0;
    const thickness = [2.65,7.4,.72,16,3.95][kind];
    const focus = fold ? turn : smooth(gap/6);
    const root = gap+.00004;
    const curl = thickness*Math.sin(angle);
    return (k,d,h,point,relief) => {
      const edge = Math.exp(-d/5.7);
      const rim = fold ? (.44*Math.exp(-d/1.1)+.28*h*h)*focus : 0;
      const wall = h*thickness;
      let u = root + d + curl*(1-h) + rim;
      let height = -wall*Math.cos(angle);
      if (fold) {
        height += turn*(cap ? 5.5 : 4.72)*edge - rim;
        height += turn*(.5*Math.cos(.43*y)+.3*Math.sin(.62*y+d*.44))*edge;
      } else if (kind === 1) {
        // Fat loses height at its free margin. Scallop both the plan
        // contour and the cut face, without changing the deep interface.
        const bead = Math.sin(1.82*y+.6*wall+side*focus)*Math.cos(.85*d-.63*y);
        u += cut.oil*edge*(1.45+.61*bead+.7*Math.cos(h*6.28));
        height += -3.52+edge*cut.oil*(2.58*h-2.55)+.36*bead*(1-h);
      } else if (kind === 2) {
        // The tent is restrained where fascia still lies under fat.
        const free = smooth((cut.fat-u-2)/6);
        const tent = free*state.lift*bell(axis(y)+side*u-1+gap,4.3)*bell(y-12,4.8);
        height += -12.14+6.35*tent+1.96*edge*focus;
        height += .56*tent*Math.sin(.9*u+side*.57*y);
      } else {
        const load = cut.compression*edge;
        u += (.94+1.35*h)*h*edge + h*h*1.8;
        height += -14.36 - edge*(3.5-2.7*h+load*1.66) + .29*Math.cos(d*.73+y*.09);
      }
      const x = (cap ? 0 : axis(y))+side*u;
      const z = (cap ? dome(x,y) : level(x,y)) + height;
      if (cap) point.setXYZ(k,...capPoint(x,y,z));
      else point.setXYZ(k,x,y,z);
      const fiber = side*(d-wall)*(1+state.spread*.18)+.81*Math.sin(y*.071+side);
      const uv = kind === 3 ? fiber+side*y*.095 : kind === 2 ? fiber+.41*y : side*(d-wall);
      const shadeAtRim = kind === 3 ? .5 : fold ? .12*focus : .24*focus;
      const above = cap ? 30 : kind ? cut[layers[kind-1]] : Infinity;
      const shade = kind ? .49*Math.exp(-Math.max(0,above-u)/4.6) : 0;
      const crease = fold ? .29*focus*bell(d-7,3.9) : kind === 2 ?
        .38*state.lift*bell(Math.hypot(x-1+gap,y-12)-5,2.37) : 0;
      const shadow = (1-shade)*(1-shadeAtRim*edge-.15*h-crease);
      relief.setXYZW(k,uv,y,smooth(h*3)*(.46+.54*focus),shadow);
    };
  };
}

function metal(parent, geometry, handle = false) {
  const material = new T.MeshStandardMaterial({
    color:handle ? 0x3d6577 : 0xe1e9f2, metalness:handle ? .46 : .93,
    roughness:handle ? .34 : .185,side:T.DoubleSide
  });
  finish(material,geometry,{finish:handle ? 'handle':'silver'},origin);
  const mesh = new T.Mesh(geometry,material);
  parent.add(mesh);
  return mesh;
}

function tool(parent,name) {
  const g = new T.Group();
  g.name = name;
  parent.add(g);
  return g;
}

function scalpel(parent) {
  const group = tool(parent,'scalpel');
  metal(group,instrument({shape:'lancet'}));
  const profile = [[0,18],[2,18],[2.86,19],[2.86,56],[2.45,60],[1,61],[0,61]];
  metal(group,new T.LatheGeometry(profile.map(p=>new T.Vector2(...p)),24),true);
  metal(group,instrument({shape:'knurl',start:23,count:10,step:2.58,radius:2.91}));
  return group;
}

function retractor(parent,side) {
  const group = tool(parent,'hook'+side);
  group.rotation.z = side > 0 ? 1.11 : .82;
  const path = [[1.45,0],[-1,1.2],[-1.66,5],[-1.66,27],[-.4,36],[4,40],[14,43],[28,44],[36,44]];
  metal(group,ribbon(path.map(([x,z])=>[side*x,0,z]),[0,1,0],4.7,1.11));
  metal(group,instrument({shape:'loop',sign:side}).scale(.71,1,1).translate(0,0,12),true);
  if (side > 0) group.scale.x = .86;
  for (const mesh of group.children) {
    mesh.renderOrder = 13;
    mesh.material.transparent = true;
  }
  return group;
}

function implementsFor(root) {
  const blade = scalpel(root);
  const pincers = tool(root,'forceps');
  const tips = [];
  const spreaders = [];
  const hooks = [];
  for (const s of [-1,1]) {
    const arm = tool(pincers,'arm');
    metal(arm,ribbon([[0,0,0],[0,.5*s,4],[0,2.1*s,15],[0,2.6*s,29],[0,0,55]],[1,0,0],1.44,.52));
    metal(arm,ribbon([[0,2.56*s,19],[0,2.52*s,26],[0,1.46*s,41]],[1,0,0],1.62,.78),true);
    tips.push(arm);
    const spatula = tool(root,'separator');
    metal(spatula,ribbon([[0,0,0],[-s*1.25,0,2],[-s*1.25,0,16],[s*1.6,0,25],[s*16,0,40]],[0,1,0],3.36,1.13));
    metal(spatula,ribbon([[s*10,0,33],[s*26,0,50],[s*60,0,84]],[0,1,0],4.3,2.15),true);
    spreaders.push(spatula);
    hooks.push(retractor(root,s));
  }
  return state => {
    const {t,skin,fat,fascia,capsule,lift,lip} = state;
    const deep = t >= 11, film = t >= 4 && !deep;
    const y = deep ? capsule : film ? fascia : skin;
    const [start,stop] = deep ? [11.25,13.25] : film ? [5.63,6.36] : [.52,2.52];
    const enter = clamp((start-t)/.36)**3, leave = clamp((t-stop)/.42)**3;
    blade.visible = enter+leave < 1;
    const x = axis(y);
    const z = level(x,y)-(film ? 12.34-6.35*lift*bell(x-1,4.3)*bell(y-12,4.8) : .35);
    if (deep) blade.position.set(...capPoint(0,y,dome(0,y)-.36));
    else blade.position.set(x,y,z);
    const slide = (enter+leave)**2;
    blade.position.add(new T.Vector3(144*slide,129*slide,180*(enter+leave)));
    blade.rotation.set(deep ? 1.13+.72*ease(y,-10,20) : .78,.53,deep ? -.13 : -.77,'ZXY');
    const approach = clamp((5.11-t)/.38)**3+clamp((t-5.77)/.34)**3;
    pincers.visible = approach < 1;
    const bite = lip(12,-1).fascia;
    const grip = 1-bite;
    const free = smooth((lip(12,-1).fat-bite-3.32)/6);
    pincers.position.set(grip-151*approach*approach,12,
      level(grip,12)-12.16+6.35*lift*free+1.56*smooth(bite/6)+114*approach);
    pincers.rotation.y = -.78;
    for (let i=0;i<2;i++) {
      const s = i*2-1;
      tips[i].rotation.x = -s*.047*(1-ease(t,5.01,5.18)+ease(t,5.73,5.86));
      tips[i].position.y = s*(.31+1.8*(1-ease(t,5.01,5.18)+ease(t,5.73,5.86)));
      const withdraw = clamp((4.34-t)/.34)**3+clamp((t-5.09)/.34)**3;
      const b = fat+6;
      const a = axis(b)+s*(lip(b,s).fat+.4);
      spreaders[i].visible = withdraw < 1;
      spreaders[i].position.set(a+129*s*withdraw*withdraw,b,level(a,b)-9.16+144*withdraw);
      const row = hookRow(s);
      const arrival = clamp((7.89-t)/.89)**3;
      hooks[i].visible = t >= 7;
      hooks[i].position.set(axis(row)+s*lip(row,s).muscle+s*147*arrival*arrival,row,52.5+164*arrival);
    }
  };
}

// Two stay sutures on each edge. Move their bites with the everted wall,
// not with the camera. A separate narrow strand carries the meniscus of fluid.
function strand(root,material,radius) {
  const geometry = new T.BufferGeometry();
  const pos = new T.BufferAttribute(new Float32Array(13*8*3),3);
  const faces = [];
  geometry.setAttribute('position',pos);
  for (let i = 0; i < 12; i++) for (let j = 0; j < 8; j++) {
    const k = i*8+j, m = i*8+(j+1)%8;
    faces.push(k,m,k+8,m,m+8,k+8);
  }
  geometry.setIndex(faces);
  const mesh = new T.Mesh(geometry,material);
  mesh.frustumCulled = false;
  root.add(mesh);
  return (size,path) => {
    mesh.visible = size > .001;
    if (!mesh.visible) return;
    const curve = new T.CatmullRomCurve3(path.map(p=>new T.Vector3(...p)));
    const points = curve.getPoints(12);
    for (let i = 0; i <= 12; i++) {
      const tangent = points[Math.min(i+1,12)].clone().sub(points[Math.max(0,i-1)]).normalize();
      const normal = new T.Vector3(0,1,1).cross(tangent).normalize();
      const binormal = normal.clone().cross(tangent);
      for (let j = 0; j < 8; j++) {
        const angle = j*Math.PI/4;
        const p = points[i].clone().addScaledVector(normal,radius*size*Math.cos(angle))
          .addScaledVector(binormal,radius*size*Math.sin(angle));
        pos.setXYZ(i*8+j,p.x,p.y,p.z);
      }
    }
    pos.needsUpdate = true;
    geometry.computeVertexNormals();
  };
}
function stays(root) {
  const blue = new T.MeshStandardMaterial({color:0x134c76,side:T.DoubleSide});
  const threads = Array.from({length:6},()=>strand(root,blue,.29));
  const honey = new T.MeshPhysicalMaterial({color:0xffda64,transparent:true,opacity:.69,roughness:.14,
    clearcoat:.89,depthWrite:false,side:T.DoubleSide});
  honey.forceSinglePass = true;
  const film = strand(root,honey,.6);
  const drops = [-1,1,1].map(()=>{
    const mesh = new T.Mesh(new T.SphereGeometry(1,14,10),honey);
    root.add(mesh);
    return mesh;
  });
  return state => {
    const {lip,cap,t} = state;
    for (const [i,side] of [-1,1].entries()) {
      for (const [j,y] of [-23,15].entries()) {
        const w = lip(y,side);
        const x = axis(y)+side*(w.skin+4.55);
        const z = level(x,y)+3.12*w.roll;
        threads[2*i+j](ease(t,2.48,2.84),[
          [x,y-1,z-3.4],[x,y,z+1.31],[x+side*7,y+.04*y,z+3.3],[side*150,y*1.8,104]
        ]);
      }
      const v = -1;
      const u = side*(cap(v)+4.45);
      const start = capPoint(u,v,dome(u,v)-1.4);
      threads[4+i](ease(t,13.21,13.57),[
        start,[start[0],start[1],35],[side*17,start[1],75],[side*29,start[1],94],[side*150,start[1]*1.8,122]
      ]);
    }
    // Follow the moving lip downwards, never ballistic particles.
    const stream = ease(t,11.68,11.99)*(1-ease(t,13.56,14.34));
    const surface = (v,s) => {
      const w = cap(v);
      const turn = smooth(w/8);
      const u = s*(w+3.95*Math.sin(.97*turn)+.88);
      return capPoint(u,v,dome(u,v)+4.72*turn+.2);
    };
    const end = 22-31*ease(t,11.69,13.78);
    film(stream,[surface(end,1),surface(end+2.3*stream,1),surface(end+6*stream,1)]);
    drops.forEach((drop,i)=>{
      const age = t-11.66-i*.37;
      const r = ease(age,0,.22)*(1-ease(age,1.51,2.1));
      drop.visible = r > .001;
      if (!drop.visible) return;
      const v = i===2 ? end : Math.max(22-i*8-20*ease(age,0,1.91),state.capsule+3);
      drop.position.set(...surface(v,i===0?-1:1));
      drop.scale.set(.98*r,1.68*r,.62*r);
      drop.rotation.z = -.65;
    });
  };
}

function hip(root,board,sources,tile,femur) {
  // Keep the same UM1 teaching indentation that frames 02 and 10 use.
  const g = femur.clone().translate(28,-71,15).rotateY(.49);
  const pos = g.attributes.position;
  const uv = new T.BufferAttribute(new Float32Array(pos.count*4),4);
  for (let i=0;i<pos.count;i++) uv.setXYZW(i,pos.getX(i),pos.getY(i),0,1);
  g.setAttribute('relief',uv);
  const bone = new T.Mesh(g,tissue(tile,5,local(board.registration.center)));
  bone.name = 'UM1';
  bone.renderOrder = 6;
  root.add(bone);
  // Preserve the actual depth and course. This overlay is a projection of
  // the nearby bundle in the model, not another superficial vessel.
  const traces = ['NRFE','ARFA','VEFV'].map((name,i)=>{
    const geometry = sources.get(name).clone().translate(28,-71,15).rotateY(.49);
    const line = new T.Mesh(geometry,new T.MeshStandardMaterial({roughness:.48,
      color:[0xffe47c,0xc21e39,0x1661c7][i],transparent:true,depthTest:false,depthWrite:false
    }));
    line.renderOrder = 12-i;
    line.name = name;
    root.add(line);
    return line;
  });
  return t => {
    const amount = ease(t,7.44,8.16)*(1-ease(t,10.75,11.07));
    for (const line of traces) {
      line.visible = amount>0;
      line.material.opacity = .92*amount;
    }
    bone.material.uniforms.accent.value = ease(t,13.08,14);
  };
}

function guides(board) {
  const [, , , , , , skin, spread, capsule] = board.shots;
  const mark = (name,p,side,row,color='#85f5d2')=>[name,world(p),side,row,null,color];
  const labels = [
    [mark('切口',[3,0,81],'right',.34)],
    [mark('皮缘',[-18,-4,84],'left',.61),mark('皮下脂肪',[4,6,77],'right',.36,'#ffe198')],
    [mark('深筋膜',[2,0,70],'right',.23),mark('皮下脂肪',[-21,-7,75],'left',.63,'#ffe198')],
    [mark('筋膜缘',[-16,5,71],'left',.56),mark('肌间隙',[2,-3,66],'right',.47)],
    [mark('肌间隙',[3,-3,65],'left',.71)],
    [mark('关节囊',[2,4,26],'left',.31),mark('内侧血管神经 · 投影',[41,-15,32],'right',.79,'#ffe198')],
    [mark('关节囊',[1,-2,27],'left',.33)],
    [mark('囊壁切缘',[-2,4,27],'left',.3),mark('关节液',[12,5,27],'right',.71,'#ffe198')],
    capsule.labels
  ];
  return state => {
    const {t,cap,lip} = state;
    const id = t < 2.51 ? 0 : t < 4.92 ? 1 : t < 5.89 ? 2 : t < 7 ? 3 :
      t < 8.62 ? 4 : t < 11 ? 5 : t < 11.96 ? 6 : t < 13.87 ? 7 : 8;
    labels[0][0][1] = world([axis(state.skin),state.skin,81]);
    labels[2][0][1] = world([1-lip(12,-1).fascia,12,level(1,12)-12.14+state.lift*6.35]);
    labels[1][0][1] = world([axis(-4)-lip(-4,-1).skin-1.6,-4,84]);
    labels[2][1][1] = world([axis(-7)-lip(-7,-1).fat-2,-7,75]);
    labels[3][0][1] = world([axis(8)-lip(8,-1).fascia,8,71]);
    labels[3][1][1] = world([axis(6),6,65]);
    const v = 22-31*ease(t,11.69,13.78);
    labels[7][1][1] = world(capPoint(cap(v)+3,v,28));
    labels[7][0][1] = world(capPoint(-cap(2)-1,2,28));
    const tools = t<2.62 ? skin.instruments : t<4 ? '皮缘牵引缝线' : t<5 ? '钝性分离' :
      t<6.51 ? '镊子 · 手术刀' : t<7 ? '筋膜回缩' : t<11 ? spread.instruments :
      t<13.46 ? capsule.instruments : '囊壁牵引缝线';
    return {labels:labels[id],tools};
  };
}

export function createExposure(board,sources,femur) {
  const root = new T.Group();
  root.position.copy(origin);
  root.quaternion.copy(rotation);
  const tile = weave();
  const light = hip(root,board,sources,tile,femur);
  const operate = implementsFor(root);
  const drawThreads = stays(root);
  const explain = guides(board);
  const strips = layers.map((name,kind)=>{
    const material = tissue(tile,kind,new T.Vector3());
    return [-1,1].map(side=>sheet(root,name,material,side,kind===4));
  });
  const dynamic = root.children.filter(m=>m.material?.uniforms?.moving);
  function update(t, moving=false, automatic=false) {
    for (const mesh of dynamic) {
      const {uniforms} = mesh.material;
      uniforms.moving.value = moving;
      // In the default front view skip only fully occluded draw calls.
      // All surfaces stay posed for instant inspection from any angle.
      const coveredUntil = [0,.52,4.34,4.34,7.52,11.25][uniforms.kind.value];
      mesh.visible = !automatic || t >= coveredUntil;
    }
    const state = exposureState(t);
    for (let i=0;i<strips.length;i++) {
      const key = Math.min([10,10,10,11,15][i],Math.max([0,0,4,5,11][i],t));
      const section = deform(state,i);
      for (const draw of strips[i]) draw(key,section);
    }
    operate(state);
    drawThreads(state);
    light(t);
    return explain(state);
  }
  return {root,update};
}

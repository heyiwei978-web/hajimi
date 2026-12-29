import * as T from 'three';
import {finish} from './anatomy-studio.mjs';

const pi = Math.PI;
const tau = 2*pi;
const clamp = t => Math.max(0,Math.min(t,1));
const ramp = (t,a,b) => {
  const u = clamp((t-a)/(b-a));
  return u*u*(3-2*u);
};
const palette = {
  wire:[0xe2edf2,.22,.95], steel:[0xc6d2dc,.28,.91], edge:[0xebeff1,.15,.94],
  dark:[0x48565e,.32,.76], brass:[0xd8ac60,.31,.82], blue:[0x257394,.32,.65],
  grip:[0x245168,.55,.13]
};

function group(parent,name) {
  const node = new T.Group();
  node.name = name;
  parent.add(node);
  return node;
}

function workshop() {
  const materials = new Map();
  return (parent,name,index,role,contact) => {
    const frame = group(parent,'patella-'+name+'-'+(index+1));
    function add(suffix,geometry,coating,holder=frame) {
      geometry.computeBoundingBox();
      if (!materials.has(coating)) {
        const [color,roughness,metalness] = palette[coating];
        const m = new T.MeshPhysicalMaterial({color,roughness,metalness,vertexColors:coating==='wire'});
        finish(m,geometry,{finish:coating==='grip'?'cut':'metal'},new T.Vector3());
        materials.set(coating,m);
      }
      const mesh = new T.Mesh(geometry,materials.get(coating));
      mesh.name = frame.name+'-'+suffix;
      mesh.castShadow = mesh.receiveShadow = true;
      mesh.userData = {role,partOf:frame.name,axisIndex:index,contact,xray:coating!=='grip'};
      holder.add(mesh);
      return mesh;
    }
    return {frame,add};
  };
}

// One closed indexed shell. Each cap has just one pole. Retain the geometry
// object across the snip so the main camera and projection use the same wire.
const sectors = 36;
function stock(rings) {
  const g = new T.BufferGeometry();
  const faces = [];
  const end = rings*sectors+1;
  for (let i=0;i<sectors;i++) faces.push(0,(i+1)%sectors+1,i+1);
  for (let n=0;n<rings-1;n++) {
    for (let i=0;i<sectors;i++) {
      const a = n*sectors+i+1, b = n*sectors+(i+1)%sectors+1;
      faces.push(a,b,a+sectors,b,b+sectors,a+sectors);
    }
  }
  const k = (rings-1)*sectors;
  for (let i=0;i<sectors;i++) faces.push(end,k+i+1,k+(i+1)%sectors+1);
  g.setIndex(faces);
  g.setAttribute('position',new T.BufferAttribute(new Float32Array((end+1)*3),3).setUsage(T.DynamicDrawUsage));
  g.setAttribute('color',new T.BufferAttribute(new Float32Array((end+1)*3).fill(1),3));
  return g;
}

// A narrow etched line on the discarded section makes the spin legible.
// Color only, without a raised ridge that could enter the collet.
function etch(g,show) {
  const c = g.attributes.color;
  const first = c.count-1-5*sectors;
  for (let row=0;row<2;row++) for (let offset=0;offset<3;offset++) {
    c.setXYZ(first+row*sectors+offset,show?.11:1,show?.31:1,show?.52:1);
  }
  c.needsUpdate = true;
}

function swept(g,rows,start,stop,s0,sign,R,angle) {
  const p = g.getAttribute('position');
  // Material coordinate s is measured from the point. The section already
  // formed wraps the mandrel. The remaining, still straight leg is tangent.
  function section(s,rx,rz,facet=0) {
    const a = Math.min(angle,Math.max(0,s-s0)/R);
    const rest = s-s0-a*R;
    const c = Math.cos(a), d = Math.sin(a);
    const x = sign*(R*(1-c)+rest*d);
    const y = s0+R*d+rest*c;
    if (rx===0) {
      p.setXYZ(n++,x,y,0);
      return;
    }
    for (let i=0;i<sectors;i++) {
      const t = i*tau/sectors;
      const grind = 1+facet*(.5/Math.cos(t%(tau/3)-pi/3)-1);
      const u = rx*grind*Math.cos(t);
      p.setXYZ(n++,x+c*u,y-sign*d*u,-rz*grind*Math.sin(t));
    }
  }
  let n = 0;
  section(start,0);
  for (const [s,rx,rz=rx,facet] of rows) section(s,rx,rz,facet);
  section(stop,0);
  p.needsUpdate = true;
  g.computeVertexNormals();
  g.computeBoundingBox();
  g.computeBoundingSphere();
}

const pinchRows = [-.54,-.44,-.28,-.15,-.07,0,.04,.11,.19,.32,.48,.58];
function pinch(r,s,q) {
  const d = Math.max(0,Math.abs(s-.02)-.035);
  const depth = Math.max(0,(r-.022)*q-d*1.68);
  return [r-depth,r-depth*.2];
}

function rod(spec,axis) {
  const {wireLength:L,radius:r,bendY,bendRadius:R} = spec;
  const sign = Math.sign(axis.end[0]-axis.tip[0]);
  const s0 = bendY-axis.tip[1];
  const cut = s0+pi*R+bendY-axis.end[1];
  const rows = [[.16,.14,.14,1],[.88,.72,.72,1],[1.05,r,r,.86],[1.17,r,r,.2],[1.32,r],[s0,r]];
  for (let i=1;i<=48;i++) rows.push([s0+pi*R*i/48,r]);
  rows.push([cut-.7,r]);
  const free = [...pinchRows.map(s=>cut+s),L-2,L-.16,L-.06,L];
  const shape = stock(rows.length+free.length);
  const clipped = [...pinchRows.filter(s=>s>=.04).map(s=>[s-.02,...pinch(r,s,1)]),
    [L-cut-2.02,r],[L-cut-.18,r],[L-cut-.08,r-.025],[L-cut-.02,r-.095]];
  const scrap = stock(clipped.length);
  swept(scrap,clipped,.02,L-cut-.02,0,sign,R,0);
  etch(scrap,true);
  let last,amount;
  function form(q,angle) {
    if (last===q && angle===amount) return;
    if (last===undefined || (last===1)!==(q===1)) etch(shape,q<1);
    last = q;
    amount = angle;
    const tail = q<1
      ? free.map((s,i)=>i<pinchRows.length?[s,...pinch(r,s-cut,q)]:[s,r-(i===free.length-1?.095:i===free.length-2?.025:0)])
      : free.map((_,i)=>{
        const d = -.7*(1-(i+1)/free.length);
        return [cut+d,...pinch(r,d,1)];
      });
    swept(shape,[...rows,...tail],0,q===1?cut:L,s0,sign,R,angle);
  }
  form(0,0);
  return {shape,scrap,sign,cutY:cut+axis.tip[1],form};
}

// Profiles are [axial distance, radius], with a closed bore or end faces.
function turned(rows,segments=32,flutes=0,arc=tau) {
  const g = new T.LatheGeometry(rows.map(([s,r])=>new T.Vector2(r,s)),segments,0,arc);
  if (flutes) {
    const p = g.attributes.position;
    for (let i=0;i<p.count;i++) {
      const factor = 1-.042*(1-Math.cos(tau*flutes*Math.floor(i/rows.length)/segments));
      if (rows[i%rows.length][2]) p.setXYZ(i,p.getX(i)*factor,p.getY(i),p.getZ(i)*factor);
    }
    g.computeVertexNormals();
  }
  return g;
}

function forged(points,depth,bevel=.055) {
  const s = new T.Shape(points.map(([x,y])=>new T.Vector2(x,y)));
  return new T.ExtrudeGeometry(s,{depth,bevelSize:bevel,bevelThickness:bevel,
    bevelSegments:2,steps:1}).translate(0,0,-depth/2);
}

function spindle({frame,add}) {
  add('fluted-collet',turned([[0,1.47],[.22,1.74],[2.7,1.92],[5.5,3.16],[6.2,3.4],
    [8.7,3.4],[9.2,4.2,1],[9.7,4.52,1],[19.7,4.52,1],[20.2,4.2,1],[20.8,3.6],
    [22.6,3.6],[23.1,3.04],[26,3.04],[26.5,2.61],[26.5,1.23],[25.8,1.1],
    [6,1.1],[5,.835],[.3,.835],[0,.92],[0,1.47]],60,12),'steel');
  add('cobalt-index',turned([[6.5,3.41],[6.56,3.5],[8.31,3.5],[8.37,3.41]]),'blue');
  add('brass-ring',turned([[21.15,3.61],[21.24,3.71],[21.65,3.71],[21.74,3.61]]),'brass');
  const jaws = Array.from({length:3},(_,i)=>{
    const part = group(frame,frame.name+'-jaw-'+i);
    part.rotation.y = i*tau/3;
    return add('jaw-'+i,turned([[-1.8,1.03],[-1.5,1.24],[-.35,1.34],[-.02,1.27],
      [-.02,.8],[-1.5,.8],[-1.8,.88],[-1.8,1.03]],12,0,1.93).rotateY(-.965),'dark',part);
  });
  return (y,spin,t) => {
    const release = ramp(t,.725,.79);
    frame.position.y = y+ramp(t,.78,1)*120;
    frame.rotation.y = spin;
    jaws.forEach(m=>{m.position.z = .23*release;});
  };
}

function cutter({frame,add},scrap) {
  const links = [];
  const pivot = group(frame,frame.name+'-linkage');
  pivot.position.z = 9.1;
  const axle = turned([[-2.18,0],[-2.18,1.2],[-2,1.55],[-1.65,1.55],[-1.65,1.15],
    [1.65,1.15],[1.65,1.55],[2,1.55],[2.18,1.2],[2.18,0]]);
  add('rivet',axle,'dark',pivot);
  add('socket',turned([[2.18,0],[2.18,.92],[2.36,.85],[2.36,0]],6),'steel',pivot);
  for (const sign of [-1,1]) {
    const label = sign===1?'right':'left';
    const jaw = group(frame,frame.name+'-jaw-'+label);
    // Opposed knife edges approach the flattened section from either side.
    // Above them, spring tabs keep hold of the separated length on retreat.
    const edge = [[0,-.018],[0,.018],[.86,.42],[1.73,.72],[2.61,.75],[2.92,.31],
      [2.85,-.55],[2.35,-.9],[1.83,-.83],[.84,-.41]];
    add('knife-'+label,forged(edge.map(([x,y])=>[sign*x,y]),3.28,.009),'edge',jaw);
    const tab = [[.78,.91],[.93,.66],[1.31,.46],[1.91,.59],[1.89,1.96],[1.31,2.48],[.78,2.47]];
    add('retainer-'+label,forged(tab.map(([x,y])=>[sign*x,y]),1.04,.011),'dark',jaw);
    const head = [[1.33,1.5],[2.71,1.4],[3.16,2.12],[3.33,3.72],[3.03,4.97],[2.3,5.92],
      [1.17,5.44],[1.34,4.63],[1.75,3.73],[1.74,2.45]];
    add('cheek-'+label,forged(head.map(([x,z])=>[sign*x,z]),2.1).rotateX(pi/2),'steel',jaw);
    const lever = group(pivot,frame.name+'-lever-'+label);
    const link = [[1.29,-4.4],[2.71,-5.01],[3.44,-4.58],[3.34,-3.26],[1.83,.13],
      [1.38,1.88],[-1.89,6.38],[-2.78,11.29],[-4.21,11.05],[-3.45,5.26],[-1.77,.85],
      [-1.55,-1.19],[-.32,-2.11]];
    add('lever-'+label,forged(link.map(([x,z])=>[sign*x,z]),1.31).rotateX(pi/2),
      'steel',lever).position.y = sign*.76;
    const handle = [[-4.15,8.6],[-2.19,8.75],[-2.34,13.2],[-2.66,16.5],
      [-2.58,27.3],[-2.09,34.4],[-2.67,36.03],[-3.58,36.61],[-5.13,36.33],
      [-5.74,34.61],[-5.77,16.3],[-5.24,10.28]];
    add('grip-'+label,forged(handle.map(([x,z])=>[sign*x,z]),2.88,.27).rotateX(pi/2),
      'grip',lever).position.y = sign*.64;
    add('bearing-'+label,turned([[-1.33,0],[-1.33,.48],[-1.19,.63],[1.19,.63],[1.33,.48],[1.33,0]]),
      'brass',jaw).position.set(sign*2.19,0,4.61);
    links.push({jaw,lever,sign});
  }
  return (t,q) => {
    frame.position.z = 100*(1-ramp(t,0,.128))+113*ramp(t,.285,.43);
    frame.position.y = .95*ramp(t,.25,.299)+9*ramp(t,.285,.43);
    for (const {jaw,lever,sign} of links) {
      const opening = .052+.78*(1-q)+.72*(1-ramp(t,.08,.13));
      jaw.position.x = sign*opening;
      lever.rotation.y = -sign*opening/4.92;
    }
    scrap.visible = t>=.235 && t<.43;
  };
}

function bender({frame,add},sign,R,r) {
  const swing = group(frame,frame.name+'-swing');
  const center = R-r-.055;
  const offset = -sign*(R+r+.855);
  function roller(name,radius,x,holder) {
    const g = turned([[-.91,0],[-.91,radius-.17],[-.81,radius-.025],[-.63,radius],
      [-.37,radius-.03],[0,radius-.055],[.37,radius-.03],[.63,radius],[.83,radius],
      [.97,radius-.11],[1.28,radius-.11],[1.28,0]],32);
    add(name,g.rotateX(pi/2),'edge',holder).position.x = x;
    const head = turned([[2.38,0],[2.38,.75],[2.51,.77],[2.59,.65],[2.59,.46],[2.52,.4],[2.52,0]],24);
    add(name+'-bearing',head.rotateX(pi/2),'brass',holder).position.x = x;
  }
  roller('mandrel',center,0,frame);
  roller('forming-roll',.805,offset,swing);
  const bridge = [[-.88,-.71],[-.56,-.98],[.04,-1.02],[3.36,-.9],[4.03,-.52],[4.14,0],
    [4.03,.52],[3.36,.9],[.04,1.02],[-.56,.98],[-.88,.71]];
  add('forged-link',forged(bridge.map(([x,y])=>[-sign*x,y]),1.08,.065),'steel',swing).position.z = 1.81;
  add('spindle',turned([[2.46,0],[2.46,.71],[3.15,.88],[4.71,.88],[5.42,1.45],[6.13,1.45],
    [6.29,1.24],[11.8,1.24],[11.8,0]],32).rotateX(pi/2),'dark');
  const drive = group(swing,frame.name+'-drive');
  drive.position.set(offset,0,2.58);
  drive.rotation.y = -sign*.156;
  add('bail',turned([[0,0],[0,.52],[.29,.76],[4.6,.76],[5.25,1.13],[12.32,1.13],[12.32,0]]).rotateX(pi/2),
    'steel',drive);
  add('arm',turned([[10,0],[10,1.14],[10.28,1.68],[11.2,1.76],[12.4,2.09,1],
    [29.8,2.18,1],[31.2,1.91],[32.14,1.27],[32.14,0]],48,12).rotateX(pi/2),'blue',drive);
  add('handle',turned([[8.46,0],[8.46,1.35],[8.75,1.83],[10.44,1.83],[10.71,2.1,1],
    [31,2.1,1],[32.62,1.91],[33,1.46],[33,0]],48,12).rotateX(pi/2),'grip');
  add('stop',turned([[9,1.84],[9.09,1.9],[9.74,1.9],[9.83,1.84]]).rotateX(pi/2),'brass');
  return (t,angle) => {
    frame.position.z = 80*(1-ramp(t,.43,.55)+ramp(t,.9,1));
    swing.rotation.z = -sign*angle;
  };
}

function needle(root,spec,index,make) {
  const axis = spec.axes[index];
  const [x,y,z] = axis.tip;
  const {bendRadius:R,radius:r,bendY,wireLength} = spec;
  const {shape,scrap,sign,cutY,form} = rod(spec,axis);
  const line = group(root,'patella-track-'+(index+1));
  line.position.set(x,y,z);
  const pin = make(line,'pin',index,'implant','UM4 longitudinal channel through upper and lower fragments');
  pin.add('wire',shape,'wire');
  const chuck = make(line,'chuck',index,'instrument','External collet on uncut wire');
  const drive = spindle(chuck);
  const station = group(line,'patella-shear-'+(index+1));
  station.position.y = cutY+.02-y;
  const clip = make(station,'cutter',index,'instrument','Opposed edges at free wire tail');
  const waste = make(clip.frame,'offcut',index,'instrument','Captured in spring tabs after separation');
  waste.add('end',scrap,'wire');
  const snip = cutter(clip,waste.frame);
  const bend = make(line,'bender',index,'instrument','Mandrel and follower outside the superior pole');
  bend.frame.position.set(sign*R,bendY-y,0);
  const turn = bender(bend,sign,R,r);
  const tag = (text,p,side,row,color='#9fddf4')=>[text,p,side,row,null,color];
  return (phase,t,current) => {
    const feeding = phase==='pin' && index===current;
    const trimming = phase==='trim' && index===current;
    const finished = phase==='locked' || (phase==='trim' && index<current);
    line.visible = phase!=='idle' && (phase!=='pin' || index<current || (feeding && t>0));
    chuck.frame.visible = feeding && t<1;
    clip.frame.visible = trimming && t>0 && t<.43;
    bend.frame.visible = trimming && t>.43 && t<1;
    const advance = feeding?ramp(t,.18,.72):1;
    const dy = (1-advance)*(axis.entry[1]-y)+(feeding?102*(1-ramp(t,0,.18)):0);
    const spin = tau*9*(advance-1);
    pin.frame.position.y = dy;
    pin.frame.rotation.y = spin;
    const trim = finished?1:trimming?t:0;
    const q = ramp(trim,.13,.235);
    const angle = pi*ramp(trim,.565,.89);
    form(q,angle);
    drive(wireLength-5.8+dy,spin,feeding?t:0);
    snip(trim,q);
    turn(trim,angle);
    if (feeding) {
      const stop = [x,y+Math.min(dy,axis.entry[1]-y),z];
      return {
        tools: t<.72?'克氏针与三爪夹头':'夹头松开并退出',
        labels:[tag(index?'第二根平行克氏针':'第一根纵行克氏针',axis.entry,'left',.32),
          tag(t<.22?'下极方向':t<.72?'三棱针尖':'下极出针处',t<.22?axis.exit:stop,'right',.63,'#f6ca86')],
        focus:stop
      };
    }
    if (!trimming) return null;
    const center = [x+sign*R,bendY,z];
    const cutAt = [x,cutY,z];
    const bent = t>=.43;
    return {
      tools: !bent?'钢丝剪与断尾夹片':t<.89?'双辊弯折器':'弯折器退出',
      labels:!bent?[tag(t<.235?'针尾剪短处':'剪短后的针尾',cutAt,'left',.3),
        tag('上极入针处',axis.entry,'right',.66,'#f6ca86')]:
        [tag(t<.89?'沿芯轴回弯':'回弯针尾',center,'left',.34),
          tag(t<.89?'上极骨面':'针端贴近骨面',t<.89?axis.entry:axis.end,'right',.65,'#f6ca86')],
      focus:bent?center:cutAt
    };
  };
}

export function patellaPins(spec) {
  const xyz = p => Array.isArray(p) && p.length===3 && p.every(Number.isFinite);
  if (spec?.source!=='UM4' || !xyz(spec.direction) || spec.direction.join()!=='0,-1,0' ||
    !Array.isArray(spec.axes) || spec.axes.length!==2 ||
    ![spec.wireLength,spec.radius,spec.bendRadius,spec.bendY].every(Number.isFinite) ||
    spec.radius<=0 || spec.bendRadius<=spec.radius || spec.axes.some(({entry,exit,tip,end},i)=>
      ![entry,exit,tip,end].every(xyz) || entry[2]!==tip[2] || exit[2]!==tip[2] || end[2]!==tip[2] ||
      entry[0]!==tip[0] || exit[0]!==tip[0] || Math.abs((end[0]-tip[0])*(1-2*i)-2*spec.bendRadius)>1e-6 ||
      !(spec.bendY>end[1]+.7 && spec.bendY>entry[1] && entry[1]>exit[1] && exit[1]>tip[1]) ||
      spec.wireLength<=2*spec.bendY-tip[1]-end[1]+pi*spec.bendRadius+2.6)) {
    throw new Error('Invalid patellar pin geometry');
  }
  const root = new T.Group();
  root.name = 'patella-pins';
  const make = workshop();
  const lanes = spec.axes.map((_,i)=>needle(root,spec,i,make));
  function update(phase,f,shot={}) {
    if (!['idle','pin','hold','trim','locked'].includes(phase) || !Number.isFinite(f) ||
        ((phase==='pin' || phase==='trim') && ![0,1].includes(shot.index))) {
      throw new Error('Invalid patellar pin phase');
    }
    root.visible = phase!=='idle';
    const t = clamp(f);
    let active;
    for (const lane of lanes) {
      const result = lane(phase,t,shot.index??0);
      if (result) active = result;
    }
    root.updateMatrixWorld(true);
    return active || {tools:'',labels:[],focus:spec.axes[0].entry};
  }
  update('idle',0);
  return {root,update};
}

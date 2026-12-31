import * as T from 'three';
import {painted,unit,vector,clamp,ramp} from './anatomy-fracture-bone.mjs';
import {pelvicTracks} from './anatomy-fracture-pelvis-pin.mjs';

const tau=2*Math.PI;
const zAxis=new T.Vector3(0,0,1);
const hex=(z,r)=>a=>[z,r*Math.cos(Math.PI/6)/Math.cos(a%(tau/6)-Math.PI/6)];
const hingeY=10.65, latchY=-11.3, headZ=7.84;
const label=(name,p,side,height,color='#ade4fb')=>[name,p.toArray(),side,height,null,color];

// Sweep a closed section around +Z. A partial sweep caps both free edges,
// so that the open saddle, its moving lid and the split collet have walls.
function shell(rows,sides=36,gap=0) {
  const xyz=[],index=[];
  const count=sides+Number(gap>0);
  const rings=rows.map(row=>{
    const ids=[];
    for(let i=0;i<count;i++) {
      const a=.5*gap+(tau-gap)*i/sides;
      const [z,r]=typeof row==='function'?row(a):row;
      if(!r && i) ids.push(ids[0]);
      else {
        ids.push(xyz.length/3);
        xyz.push(r*Math.cos(a),r*Math.sin(a),z);
      }
    }
    return ids;
  });
  rings.forEach((a,j)=>{
    const b=rings[(j+1)%rings.length];
    for(let i=0;i<sides;i++) {
      const k=(i+1)%count;
      if(a[i]!==a[k]) index.push(a[i],a[k],b[i]);
      if(b[i]!==b[k]) index.push(a[k],b[k],b[i]);
    }
  });
  if(gap>0) {
    const outline=rows.map(([z,r])=>new T.Vector2(r,z));
    for(const [a,b,c] of T.ShapeUtils.triangulateShape(outline,[])) {
      index.push(rings[a][0],rings[b][0],rings[c][0],rings[c][sides],rings[b][sides],rings[a][sides]);
    }
  }
  const g=new T.BufferGeometry();
  g.setAttribute('position',new T.Float32BufferAttribute(xyz,3));
  g.setIndex(index);
  g.computeVertexNormals();
  return g;
}

function ring(a,b,r,bore=0,n=24,gap=0,edge=.18) {
  return shell([[a,r-edge],[a+edge,r],[b-edge,r],[b,r-edge],[b,bore],[a,bore]],n,gap);
}

function group(parent,name,point) {
  const g=new T.Group();
  g.name=name;
  if(point) g.position.copy(point);
  parent?.add(g);
  return g;
}

function component(parent,id,index) {
  const tool=id==='pelvic-wrench';
  return (name,geometry,finish='steel',color)=>{
    const m=painted(geometry,id+'-'+name,finish,tool?'instrument':'implant',parent);
    Object.assign(m.userData,{partOf:id,contact:'clear'});
    if(index!==undefined) m.userData.axisIndex=index;
    if(color) m.material.color.setHex(color);
    return m;
  };
}

// Bar seats are set from the four independent needle tracks, in specimen
// coordinates. Each sleeve approaches on its own shaft, never on the bar axis.
function layout(spec) {
  const points=pelvicTracks.map(({entry,direction,exposed,radius},i)=>{
    const out=unit(direction).negate();
    const station=spec.stations?.[i]??(i%2?72:45);
    const sleeve=vector(entry).addScaledVector(out,station);
    return {out,station,sleeve,exposed,radius};
  });
  const y=spec.y??Math.round(Math.min(...points.map(p=>p.sleeve.y))-19);
  const z=spec.z??Math.round(Math.max(...points.map(p=>p.sleeve.z))+28.5);
  return points.map((point,i)=>{
    const {sleeve}=point;
    const reach=i%2?15:-11;
    const x=Math.sign(sleeve.x)*Math.round(Math.abs(sleeve.x)+reach);
    const seat=new T.Vector3(x,y,z);
    const lock=seat.clone().add(new T.Vector3(0,latchY,headZ));
    return {...point,seat,lock};
  });
}

function crossbar(parent,stations,r) {
  const lo=Math.min(...stations.map(s=>s.seat.x))-19;
  const hi=Math.max(...stations.map(s=>s.seat.x))+19;
  const bar=group(parent,'pelvic-bar');
  bar.rotation.y=Math.PI/2;
  const add=component(bar,bar.name);
  add('beam',ring(lo,hi,r,0,40,0,.4),'grip',0x345366);
  for(const [name,x,sign] of [['left',lo,-1],['right',hi,1]]) {
    const cap=add('ferrule-'+name,shell([[0,0],[0,4.86],[.28,5.17],[3.2,5.17],
      [3.62,4.98],[3.92,4.55],[4.03,3.95],[4.03,0]],32),'edge');
    cap.position.z=x;
    cap.rotation.y=sign<0?Math.PI:0;
    for(const d of [3,5]) {
      const p=x-sign*d;
      add('mark-'+name+'-'+d,ring(p-.44,p+.44,r+.09,r-.03,32,0,.06),'steel',0xd9b479);
    }
  }
  return bar;
}

function pinArm(stand,point,i) {
  const {seat,out,sleeve,radius}=point;
  const collet=group(stand,stand.name+'-sleeve',sleeve);
  collet.quaternion.setFromUnitVectors(zAxis,out);
  const sleevePart=component(collet,stand.name,i);
  const hole=(radius+.028)/Math.cos(Math.PI/32);
  const ribs=[[-6.5,4.5],[-6.15,4.9],[-5.28,4.9],[-5.1,4.66],[-4.84,4.66],
    [-4.66,5.15],[4.66,5.15],[4.84,4.66],[5.1,4.66],[5.28,4.9],[6.15,4.9],[6.5,4.5],
    [6.5,hole+.4],[6.1,hole],[-6.1,hole],[-6.5,hole+.4]];
  sleevePart('collet',shell(ribs,32,.23),'steel');
  const add=component(stand,stand.name,i);
  const end=seat.clone().add(new T.Vector3(0,-.4,-8.02));
  const radial=end.clone().sub(sleeve).projectOnPlane(out).normalize();
  const start=sleeve.clone().addScaledVector(radial,4.7);
  const axis=end.clone().sub(start).normalize(),length=end.distanceTo(start);
  const strut=add('offset-arm',shell([[0,0],[0,3.12],[.3,3.52],[2.95,3.52],[3.34,3.06],
    [4,2.88],[length-3.2,2.88],[length-2.8,3.03],[length-.34,3.03],
    [length,2.65],[length,0]],24),'titanium');
  strut.position.copy(start);
  strut.quaternion.setFromUnitVectors(zAxis,axis);
  return collet;
}

function socket(stand,point,i,r) {
  const body=group(stand,stand.name+'-socket',point.seat);
  const pivot=group(body,stand.name+'-hinge',new T.Vector3(0,hingeY,0));
  const face=group(pivot,'pelvic-lid-'+(i+1),new T.Vector3(0,-hingeY,0));
  const rear=component(body,stand.name,i),front=component(face,face.name,i);
  const bore=(r+.032)/Math.cos(Math.PI/48);
  for(const [add,sign] of [[front,1],[rear,-1]]) {
    const saddle=add('saddle',ring(-5.6,5.6,8.3,bore,24,Math.PI,.48),'titanium');
    saddle.position.z=.06*sign;
    saddle.rotation.y=sign*Math.PI/2;
    const eye=add('lock-eye',ring(.08,sign===1?4.1:4.72,4.06,1.88,32,0,.27),'steel');
    eye.position.y=latchY;
    eye.rotation.y=sign===1?0:Math.PI;
    const halves=sign===1?[[0,3.06]]:[[-4.53,1.36],[4.53,1.36]];
    for(const [x,w] of halves) {
      const journal=add('knuckle-'+x,ring(-w,w,2.02,1.12,24,0,.14),'titanium');
      journal.rotation.y=Math.PI/2;
      journal.position.set(x,hingeY,0);
      const strap=add('neck-'+x,ring(-w+.05,w-.05,1.22,0,20,0,.15),'titanium');
      strap.rotation.y=Math.PI/2;
      strap.position.set(x,8.59,1.34*sign);
    }
  }
  const axle=rear('axle',ring(-6.4,6.4,1.045,0,20,0,.17),'edge');
  axle.rotation.y=Math.PI/2;
  axle.position.y=hingeY;
  return pivot;
}

function bolt(parent,i) {
  const g=group(parent,'pelvic-bolt-'+(i+1));
  const add=component(g,g.name,i);
  const profile=[[-12.2,0],[-12.2,1.26],[-11.93,1.5]];
  // One helix, matched to the two turns and the 3.1 unit draw below.
  for(let k=0;k<=40;k++) {
    const z=-11.92+k*.155;
    profile.push(a=>[z,1.5+.285*Math.max(0,Math.cos(tau*(z+12)/1.55-a))]);
  }
  profile.push([-5.57,1.51],[-3.7,1.51],[-3.7,3.45],[-3.48,3.74],[-3.21,3.74],
    [-3.02,3.44],[-.41,3.44],[-.11,3.21],[0,2.91],hex(0,2.1),hex(-.2,1.98),
    hex(-2.56,1.98),hex(-2.67,1.88),[-2.67,0]);
  add('socket-head',shell(profile,24),'steel',0xe5bc7a);
  return g;
}

function driver(parent) {
  const g=group(parent,'pelvic-wrench');
  const add=component(g,g.name);
  add('hex-bit',shell([[-2.47,0],hex(-2.47,1.69),hex(-2.3,1.922),
    hex(1.45,1.922),[1.79,2.24],[2.4,2.24],[2.7,2.12],[25.15,2.12],
    [25.66,2.49],[29,2.49],[29,0]],24),'edge');
  add('boss',ring(27.8,38,4.86,0,30,0,.78),'steel');
  const cross=add('handle',shell([[-19,0],[-19,2.46],[-18.77,3.32],[-18.16,3.78],
    [-17.49,3.91],[-6.32,3.91],[-5.86,3.65],[-5.36,3.2],[5.36,3.2],[5.86,3.65],
    [6.32,3.91],[25.9,3.91],[26.48,3.78],[27.11,3.32],[27.36,2.4],[27.36,0]],28),'grip');
  cross.rotation.y=Math.PI/2;
  cross.position.z=32.92;
  for(const x of [-15.8,23.8]) {
    const band=add('inlay-'+x,ring(x-.85,x+.85,3.99,3.8,24,0,.08),'edge',0xe4bf72);
    band.rotation.y=Math.PI/2;
    band.position.z=32.92;
  }
  return g;
}

export function pelvicFrame(spec={},shots=[]) {
  const root=group(null,'pelvic-frame'),stations=layout(spec),r=5;
  const bar=crossbar(root,stations,r);
  const clamps=stations.map((point,i)=>{
    const stand=group(root,'pelvic-clamp-'+(i+1));
    const collet=pinArm(stand,point,i),lid=socket(stand,point,i,r);
    return {stand,collet,lid,fastener:bolt(root,i)};
  });
  const wrench=driver(root);
  const {y,z}=stations[0].seat;
  const end=shots.findLastIndex(s=>s.stage==='pelvicLock');
  const alignment=new T.Vector3(0,y,z);

  function update(shot,f) {
    if(!Number.isFinite(f)) throw new Error('Invalid frame progress');
    const isBar=shot.stage==='pelvicBar',isLock=shot.stage==='pelvicLock';
    const index=shot.index??0,t=clamp(f);
    if((isBar||isLock)&&(!Number.isInteger(index)||index<0||index>=(isBar?2:clamps.length))) {
      throw new Error('Invalid frame assembly index');
    }
    const sequence=shots.findIndex(s=>s===shot||(s.stage===shot.stage && s.index===shot.index));
    const after=shot.stage==='locked'||(end>=0 && sequence>end);
    const fitting=isBar&&index===0,joining=isBar&&index===1;
    root.visible=isBar||isLock||after;
    bar.visible=(joining&&t>0)||isLock||after;
    wrench.visible=isLock&&t>0&&t<1;
    const open=fitting?1:joining?1-ramp(t,.58,.95):0;
    bar.position.copy(alignment);
    if(joining) bar.position.z+=265*(1-clamp(t/.55))**3;
    for(let i=0;i<clamps.length;i++) {
      const {stand,collet,lid,fastener}=clamps[i];
      const {out,lock}=stations[i];
      const approach=fitting?clamp((t-.214*i)/.35):1;
      stand.visible=approach>0;
      stand.position.copy(out).multiplyScalar(273*(1-approach)**3);
      lid.rotation.x=-Math.PI*.5*open;
      const active=isLock&&index===i;
      const done=after||(isLock&&index>i);
      const twist=done?1:active?ramp(t,.28,.82):0;
      fastener.visible=done||(active&&t>0);
      fastener.position.copy(lock);
      fastener.position.z+=3.1*(1-twist)+(active?238*(1-clamp(t/.28))**3:0);
      fastener.rotation.z=-2*tau*twist;
      collet.scale.x=collet.scale.y=1+.044*(1-twist);
      if(active) {
        wrench.position.copy(fastener.position);
        wrench.position.z+=238*clamp((t-.82)/.18)**3;
        wrench.rotation.z=fastener.rotation.z;
      }
    }
    if(fitting) {
      const i=clamps.findLastIndex(({stand})=>stand.visible && stand.position.lengthSq()<400);
      const tools='针杆夹 · 开口鞍座';
      if(i<0) return {tools,labels:[],focus:stations[0].sleeve.toArray()};
      const {seat,sleeve}=stations[i],offset=clamps[i].stand.position;
      const side=seat.x<0?'left':'right';
      const p=sleeve.clone().add(offset),q=seat.clone().add(offset);
      return {tools,focus:sleeve.toArray(),labels:[
        label('套筒沿针滑入',p,side,.24),label('开口鞍座',q,side,.69)]};
    }
    if(joining) {
      const pivot=stations[1].seat.clone().add(new T.Vector3(0,hingeY,0));
      return {tools:'连接杆 · 铰接夹盖',focus:alignment.toArray(),labels:[
        label(t<.58?'鞍座开口':'夹盖合拢',pivot,'left',.3),
        label('前方连接杆',bar.position,'right',.62)]};
    }
    if(isLock) {
      const {lock,seat}=stations[index];
      return {tools:'内六角扳手 · 锁紧螺栓',focus:seat.toArray(),labels:[
        label('针杆夹',seat.clone().add(new T.Vector3(0,6,0)),'left',.3),
        label(t<.28?'对准锁孔':t<.82?'旋紧':'锁定',lock,'right',.63,'#f9c889')]};
    }
    return {labels:[],tools:''};
  }

  root.visible=false;
  return {root,stations,update};
}

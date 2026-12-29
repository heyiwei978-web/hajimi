import * as T from 'three';
import {painted,ramp,unit,vector,clamp} from './anatomy-fracture-bone.mjs';

const tau=Math.PI*2;
const curve=(rows,steps=32)=>new T.LatheGeometry(rows.map(([y,r])=>new T.Vector2(r,y)),steps);
const arrive=(t,a,b)=>Math.pow(1-clamp((t-a)/(b-a)),3);
const leave=(t,a,b)=>Math.pow(clamp((t-a)/(b-a)),3);
const material=(holder,key,shape,family='steel')=>{
  const mesh=painted(shape,holder.name+'-'+key,family,'instrument',holder);
  mesh.userData.xray=true;
  return mesh;
};

function mount(root,name,direction) {
  const holder=new T.Group();
  holder.name=name;
  root.add(holder);
  holder.quaternion.setFromUnitVectors(new T.Vector3(0,1,0),direction);
  return holder;
}

function grips(parent,first,radius,depth) {
  const last=first+depth;
  material(parent,'grip',curve([[first-1,1.55],[first,radius-.91],[first+1.1,radius],
    [last-1.2,radius],[last,radius-.72],[last+.9,1],[last+1,0]]),'grip');
  for (let k=0;k<6;k++) {
    const r=material(parent,'band-'+k,new T.TorusGeometry(radius,.19,6,20),'steel');
    r.rotation.x=Math.PI/2;
    r.position.y=first+2+(depth-4)*k/5;
  }
}

function cancellousFill(root,spec,axis) {
  const at=vector(spec.port.at);
  const release=at.clone().addScaledVector(axis,10.25);
  const mouth=at.clone().addScaledVector(axis,7.86);
  const geometry=new T.BufferGeometry();
  const group=new T.Group();
  group.name='graft';
  root.add(group);
  // Staggered, irregular kernels retain a corridor for both the provisional
  // wire and the support screws. A single mesh bounds the draw-call count.
  const sites=[];
  for (let row=0;row<4;row++) {
    for (let ix=-3;ix<=3;ix++) for (let iz=-3;iz<=3;iz++) {
      const x=ix*1.47+(row%2?.31:-.31),z=iz*1.59+.24*(ix%2);
      if ((x/4.5)**2+(z/5.25)**2>1) continue;
      const c=vector(spec.fill).add(new T.Vector3(x,row*1.52,z));
      const wire=spec.wire.origin;
      if (Math.hypot(c.y-wire[1],c.z-wire[2])<1.82) continue;
      sites.push(c);
    }
  }
  const piece=new T.IcosahedronGeometry(1,0).attributes.position;
  const count=piece.count;
  const position=new T.BufferAttribute(new Float32Array(sites.length*count*3),3);
  geometry.setAttribute('position',position);
  const offsets=sites.map((_,i)=>{
    const q=new T.Quaternion().setFromEuler(new T.Euler(i*1.9,i*.4,i*1.21));
    return Array.from({length:count},(_,j)=>{
      const v=new T.Vector3().fromBufferAttribute(piece,j).applyQuaternion(q);
      return v.multiplyScalar(.64+.064*Math.sin(5*v.x+3*v.y+i));
    });
  });
  const c=new T.Vector3();
  function scatter(t) {
    for (let i=0;i<sites.length;i++) {
      const u=ramp(t,.24+.484*i/sites.length,.4+.484*i/sites.length);
      const fill=ramp(u,.21,1);
      if (u<.21) c.lerpVectors(release,mouth,ramp(u,0,.21));
      else c.lerpVectors(mouth,sites[i],fill);
      c.y+=Math.sin(Math.PI*fill)*.48;
      const growth=.005+.995*ramp(u,0,.17);
      offsets[i].forEach((v,j)=>position.setXYZ(i*count+j,c.x+growth*v.x,c.y+growth*v.y,c.z+growth*v.z));
    }
    position.needsUpdate=true;
  }
  scatter(1);
  geometry.computeVertexNormals();
  const bed=painted(geometry,'graft-bed','core','bone',group);
  bed.frustumCulled=false;
  bed.userData.xray='soft';
  let last=1;
  return t=>{
    group.visible=t>.24;
    if (group.visible && t!==last) {scatter(t);last=t}
  };
}

export function jointElevator(root,out) {
  const elevator=mount(root,'elevator',out);
  const tip=material(elevator,'tip',new T.SphereGeometry(1.32,24,14),'edge');
  tip.scale.set(1,.997,1);
  material(elevator,'shaft',curve([[.52,1.08],[1.3,1.16],[52,1.16],[54,1.74],[60,1.74],[61,2.3]]));
  grips(elevator,61,4.12,27);
  material(elevator,'butt',curve([[87,2.91],[88,4.42],[89,4.74],[90,4.74],[90.44,4.13],[90.44,0]]));
  return elevator;
}

export function elevationSystem(spec) {
  const root=new T.Group();
  root.name='impaction-reduction';
  const out=unit(spec.port.out),at=vector(spec.port.at);
  const path=s=>at.clone().addScaledVector(out,s);
  const elevator=jointElevator(root,out);
  const feed=mount(root,'graft-feed',out);
  material(feed,'cannula',curve([[0,1.17],[.28,1.29],[47,1.29],[49,2.4],[53,5.31],
    [56,6.08],[56.7,5.92],[56.7,5.07],[54,4.54],[51,2.7],[48,.9],[0,.9],[0,1.17]]));
  material(feed,'piston',curve([[46,0],[46,.87],[60,.87],[62,1.86],[62.8,4.7],[63.6,4.57],[64,2.3],[64,0]]),'grip');
  const scatter=cancellousFill(root,spec,out);
  const {origin,axis,radius:r,depth,tail}=spec.wire;
  const start=vector(origin),along=unit(axis);
  const pin=mount(root,'reduction-pin',along);
  const wire=material(pin,'wire',curve([[-tail-depth,0],[-tail-depth,r*.82],[-tail-depth+.45,r],
    [-7,r],[-6,r*1.02],[-1.23,r*.84],[0,.045],[.024,0]],18),'edge');
  const sharpen=wire.geometry.attributes.position;
  for (let i=0;i<sharpen.count;i++) {
    const y=sharpen.getY(i);
    if (y<=-6) continue;
    const x=sharpen.getX(i),z=sharpen.getZ(i),f=1-.15*(1+Math.cos(Math.atan2(z,x)*3));
    sharpen.setXYZ(i,x*f,y,z*f);
  }
  wire.geometry.computeVertexNormals();
  const chuck=material(pin,'chuck',curve([[-27,0],[-27,3.1],[-25,4.73],[-11,4.73],[-10,4.3],
    [-9.4,4.55],[-8.2,4.55],[-7,3.4],[-2,2.17],[0,1.63],[0,.88],[-8,.88],[-8,0]]), 'steel');
  const collars=[];
  for (let i=0;i<6;i++) {
    const band=material(pin,'ring-'+i,new T.TorusGeometry(4.74,.22,6,24),'grip');
    band.rotation.x=Math.PI/2;
    collars.push(band);
  }
  const phases=['elevate','graft','pin','reduce','plate','plateHole','locked'];
  function update(phase,t,shot,info) {
    const step=phases.indexOf(phase);
    elevator.visible=phase==='elevate' && t>0 && t<1;
    feed.visible=phase==='graft' && t>0 && t<1;
    const withdrawing=phase==='plateHole' && shot.index===0;
    pin.visible=(step>=2 && step<5 && (step!==2 || t>0)) || (withdrawing && t<1);
    scatter(step<1?0:step===1?t:1);
    if (elevator.visible) {
      const push=1-ramp(t,.265,.753);
      const s=push*spec.travel/(-out.y)+150*(arrive(t,0,.265)+leave(t,.753,1));
      elevator.position.copy(path(s));
      info.labels.push(['顶棒',path(s+12).toArray(),'left',.733,null,'#f8c786']);
      info.tools=t<.265?'顶棒 · 骨窗引入':t<=.753?'顶棒 · 缓慢抬升示意':'顶棒退出 · 骨缺损示意';
    }
    if (feed.visible) {
      const d=11.38+150*(arrive(t,0,.24)+leave(t,.887,1));
      feed.position.copy(path(d));
      feed.getObjectByName('graft-feed-piston').position.y=14*(1-ramp(t,.23,.86));
      info.labels.push(['填充器',path(d+16).toArray(),'left',.73]);
      info.tools='填充器 · 颗粒示意';
    }
    if (!pin.visible) return;
    const advance=step===2?ramp(t,.21,.8):1;
    const reach=step===2?(-15-138*arrive(t,0,.21))*(1-advance)+depth*advance:
      depth-(withdrawing?184*leave(t,.91,1):0);
    pin.position.copy(start).addScaledVector(along,reach);
    wire.rotation.y=step===2?tau*13*(1-(1-clamp((t-.14)/.66))**3):0;
    chuck.visible=step===2 && t<1;
    chuck.position.y=4-tail-depth-160*leave(t,.812,1);
    collars.forEach((m,i)=>{m.visible=chuck.visible;m.position.y=chuck.position.y-12-i*2.2});
    if (step===2) info.tools='克氏针 · 临时贯穿示意';
    else if (withdrawing && t>.91) info.tools='撤出导针和临时克氏针';
    else info.tools+=(info.tools?' · ':'')+'临时克氏针';
    if (info.labels.length<4) info.labels.push(['克氏针',pin.position.clone().addScaledVector(along,-7).toArray(),
      'left',.58,null,'#ffce86']);
  }
  return {root,update};
}

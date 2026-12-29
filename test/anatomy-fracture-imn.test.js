import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {gunzipSync} from 'node:zlib';
import * as T from 'three';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {nailPath,bindCanal} from '../js/anatomy-fracture-imn.mjs';
import {nailSystem} from '../js/anatomy-fracture-nail.mjs';
import {nailOffset,reamingSystem} from '../js/anatomy-fracture-ream.mjs';

// Independent scene-space fixture for the right UM1 teaching mesh.
const spec={
  origin:[-54,80.4,-33.06],axis:[.05010842,-.98713588,.15182851],length:382,step:40,
  path:[[-54,80.4,-33.06],[-52,41,-27],[-48.8,1.5,-21],[-48.6,-37.7,-13],[-50,-77.2,-7],
    [-51,-117,-3],[-52,-157,-.7],[-52.4,-197,.48],[-53,-237,-.95],[-53,-276.65,-6],[-52,-315.8,-14]],
  proximal:{at:72,axis:[.99733327,.07298177,0],entry:-9.3578,end:16.3759,seat:-10.10},
  distal:{at:354,axis:[.99997047,.00768479,0],entry:-17.2088,end:17.6983,seat:-18.09}
};
const path=nailPath(spec);
const {root,update}=nailSystem(spec);
const stages=['idle','open','guide','reamSmall','reamLarge','nail','proximalWire','proximalLock',
  'distalWire','distalDrill','distalLock','cap','locked','closeDeep','closeSkin','final'];
const V=(p=[0,0,0])=>new T.Vector3(...p);
const part=id=>root.getObjectByName('imn-'+id);
const near=(a,b,tol=1e-6)=>assert.ok(Math.abs(a-b)<tol,a+' vs '+b);
const visible=()=>{
  const items=[];
  root.traverseVisible(m=>{if(m.isMesh) items.push(m);});
  return items;
};
const groups=()=>new Set(visible().map(m=>m.userData.partOf.slice(4)));
const tau=2*Math.PI;
const origin=V(spec.origin), axis=V(spec.axis).normalize();
const body=part('nail-fenestrated');
const twoSided=new T.MeshBasicMaterial({side:T.DoubleSide});
function rays(mesh,center,axis) {
  const copy=new T.Mesh(mesh.geometry,twoSided);
  copy.matrixWorld.copy(mesh.matrixWorld);
  return new T.Raycaster(center,axis).intersectObject(copy,false).map(h=>h.distance);
}

test('全长中心线逐点通过截面中心，弓形连续，两个锁定截面与侧向正圆投影一致',()=>{
  for(let i=0;i<spec.path.length;i++) near(path.point(i*40).distanceTo(V(spec.path[i])),0);
  const straight=origin.clone().lerp(path.point(spec.length),.5);
  assert.ok(path.point(spec.length*.5).z-straight.z>17);
  for(let s=-20;s<400;s+=.5) {
    const tangent=path.tangent(s);
    const normal=V([0,0,1]).applyQuaternion(path.quaternion(s));
    near(tangent.length(),1);
    assert.ok(tangent.distanceTo(normal)<1e-7);
    const measured=path.point(s+.0001).sub(path.point(s-.0001)).normalize();
    assert.ok(tangent.distanceTo(measured)<1e-5);
    assert.ok(tangent.dot(path.tangent(s+.5))>.99997);
  }
  for(const c of [spec.proximal,spec.distal]) near(path.tangent(c.at).dot(V(c.axis)),0,1e-7);
  near(path.point(354).distanceTo(V([-53.059925,-270.732940625,-5.048030625])),0);
});

test('曲线进给和自转还原至同一中心线，弯曲不逐帧积累误差',()=>{
  const points=[0,1,2,3,4,5,6,7,8,9,10].map(i=>V([.4,-.7,-36*i]));
  const geo=new T.BufferGeometry().setFromPoints(points);
  geo.setAttribute('normal',new T.Float32BufferAttribute(points.flatMap(()=>[1,0,0]),3));
  const bend=bindCanal(geo,path);
  const pose=(z,a)=>{
    bend(z,a);
    points.forEach((p,i)=>{
      const world=V().fromBufferAttribute(geo.attributes.position,i)
        .applyAxisAngle(V([0,0,1]),a).add(V([0,0,z])).applyQuaternion(path.quaternion(0)).add(origin);
      const target=V([p.x,p.y,0]).applyAxisAngle(V([0,0,1]),a)
        .applyQuaternion(path.quaternion(z+p.z)).add(path.point(z+p.z));
      assert.ok(world.distanceTo(target)<.00003);
    });
    return geo.attributes.position.array.slice();
  };
  const first=pose(374,5.7);
  for(let i=0;i<80;i++) pose(i*5,i*1.34);
  assert.deepEqual(pose(374,5.7),first);
});

// Orthogonal projection of every triangle onto the plane normal to a
// locking axis. Verify interiors and edges as well as isolated vertices.
function radius(mesh,center,axis) {
  const u=V([0,0,1]).cross(axis).normalize(),w=axis.clone().cross(u).normalize();
  const {index,attributes:{position}}=mesh.geometry;
  const local=Array.from({length:position.count},(_,i)=>{
    const p=V().fromBufferAttribute(position,i).applyMatrix4(mesh.matrixWorld).sub(center);
    return [p.dot(u),p.dot(w)];
  });
  let r=Infinity;
  for(let f=0;f<index.count;f+=3) {
    let signs=0;
    for(let k=0;k<3;k++) {
      const [x,y]=local[index.getX(f+k)], [a,b]=local[index.getX(f+(k+1)%3)];
      const dx=a-x,dy=b-y;
      const t=Math.min(1,Math.max(0,-(x*dx+y*dy)/(dx*dx+dy*dy||1)));
      r=Math.min(r,Math.hypot(x+t*dx,y+t*dy));
      if(Math.abs(x*b-y*a)>1e-9) signs+=Math.sign(x*b-y*a);
    }
    if(Math.abs(signs)===3) return 0;
  }
  return r;
}

test('主钉闭合无裸边，四个侧窗与中空纵孔相连，远端正圆轮廓留出实际净空',()=>{
  update('locked',1);
  const {index,attributes:{position}}=body.geometry;
  const edges=new Map();
  for(let f=0;f<index.count;f+=3) {
    const points=[];
    for(let k=0;k<3;k++) {
      const i=index.getX(f+k),j=index.getX(f+(k+1)%3);
      const key=Math.min(i,j)*position.count+Math.max(i,j);
      const value=edges.get(key)||[0,0];
      value[0]++;
      value[1]+=i<j?1:-1;
      edges.set(key,value);
      points.push(V().fromBufferAttribute(position,i));
    }
    assert.ok(new T.Triangle(...points).getArea()>1e-8);
  }
  assert.ok([...edges.values()].every(([n,d])=>n===2 && d===0));
  assert.equal(position.count-edges.size+index.count/3,-8);
  for(const [key,c] of [['proximal',spec.proximal],['distal',spec.distal]]) {
    const center=path.point(c.at),dir=V(c.axis).normalize();
    const bore=radius(body,center,dir);
    assert.ok(bore>2.59 && bore<=2.671);
    assert.ok(radius(part(key+'-lock-threaded'),center,dir)>.72);
    assert.equal(rays(body,center.clone().addScaledVector(dir,-80),dir).length,0);
    const up=path.tangent(c.at),right=up.clone().cross(dir);
    for(let k=0;k<24;k++) {
      const start=center.clone().addScaledVector(dir,-80)
        .addScaledVector(up,2.73*Math.cos(k*tau/24)).addScaledVector(right,2.73*Math.sin(k*tau/24));
      assert.ok(rays(body,start,dir).length>=2);
    }
  }
});

test('各进给姿态内孔保持畅通，尾端跟随冲击面，落座后纵向孔容纳尾帽',()=>{
  for(const t of [.01,.11,.2,.27,.31,.4,.46,.472,.53,.542,.612,.68,.74,.752,.761,1]) {
    update('nail',t);
    const s=nailOffset(t,spec.length);
    near(part('nail').getWorldPosition(V()).distanceTo(path.point(s)),0,.0001);
    for (const h of [4,26,56,86,110,180,214,246,302,328,372,379]) {
      const a=s+h;
      for(const direction of [[1,0,0],[-1,0,0],[0,1,0],[0,-1,0]]) {
        const hits=rays(body,path.point(a),V(direction).applyQuaternion(path.quaternion(a)));
        assert.ok(hits.length>=2 && hits[0]>1.47 && hits[0]<2.32);
      }
    }
  }
  for(const s of [.2,1,3,5,7]) {
    const hits=rays(body,origin.clone().addScaledVector(axis,s),V([1,0,0]).applyQuaternion(path.quaternion(0)));
    assert.ok(hits[0]>2.04);
  }
});

test('实际主导针与主钉逐帧共轴，击打与回弹边界均有内孔间隙',t=>{
  const ream=reamingSystem(spec);
  const guide=ream.root.getObjectByName('imn-guide');
  const shoe=ream.root.getObjectByName('imn-driver');
  const wire=ream.root.getObjectByName('imn-guide-wire');
  const samples=new Set(Array.from({length:111},(_,k)=>k/(24*4.6)));
  for(const hit of [.46,.53,.6,.67,.74]) {
    for(const dt of [0,.012,.021]) samples.add(hit+dt);
  }
  let probes=0,minimum=Infinity,peakShoeError=0;
  for(const fraction of samples) {
    ream.update('nail',fraction);
    update('nail',fraction);
    const shift=nailOffset(fraction,spec.length);
    if(fraction>0 && fraction<.83) {
      const gap=shoe.getWorldPosition(V()).distanceTo(path.point(shift));
      peakShoeError=Math.max(peakShoeError,Math.abs(gap-.004));
    }
    if(!guide.visible || !fraction) continue;
    // Only the overlap between the straight portions of the wire and nail
    // profiles has two complete concentric rings. Exclude bevels and windows.
    const back=Math.max(shift+4,guide.position.z-(spec.length+248)+7);
    const front=Math.min(shift+spec.length-5,guide.position.z-8);
    const count=Math.ceil((front-back)/40);
    for(let k=0;count>=1 && k<=count;k++) {
      const s=back+(front-back)*k/count;
      if([spec.proximal,spec.distal].some(c=>Math.abs(s-shift-c.at)<6)) continue;
      const angle=fraction*61+1.18*k;
      const direction=V([Math.cos(angle),Math.sin(angle),0]).applyQuaternion(path.quaternion(s));
      const center=path.point(s);
      const outer=rays(wire,center,direction)[0],inner=rays(body,center,direction)[0];
      assert.ok(outer>0 && outer<1.11 && inner>1.44 && inner<2.5);
      minimum=Math.min(minimum,inner-outer);
      probes++;
    }
  }
  assert.ok(probes>1000 && minimum>.57 && peakShoeError<.0001);
  t.diagnostic(JSON.stringify({poses:samples.size,probes,minimum,peakShoeError}));
});

test('UM1 原始网格复算双侧截点、钉帽贴合与全长余量',async()=>{
  const bytes=gunzipSync(readFileSync(new URL('../content/anatomy/context/context.glb.gz',import.meta.url)));
  const {scene}=await new GLTFLoader().parseAsync(bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.length),'');
  const bone=scene.getObjectByName('UM1');
  bone.geometry.scale(1000,1000,1000);
  near(rays(bone,origin,axis)[0],1.8818,.001);
  for(const s of [14,25,45,62,78,90,120,144,168,200,219,240,270,300,330,350,373,382,390]) {
    for(let k=0;k<8;k++) {
      const dir=V([Math.cos(k*tau/8),Math.sin(k*tau/8),0]).applyQuaternion(path.quaternion(s));
      const hits=rays(bone,path.point(s),dir);
      assert.ok(hits.length && hits[0]>7.8);
    }
  }
  for (const c of [spec.proximal,spec.distal]) {
    const center=path.point(c.at),dir=V(c.axis).normalize(),start=center.addScaledVector(dir,-42);
    const hits=rays(bone,start,dir);
    near(hits[0]-42,c.entry,.001);
    near(hits[1]-42,c.end,.001);
    const up=path.tangent(c.at),side=up.clone().cross(dir);
    let gap=Infinity;
    for(let j=0;j<96;j++) {
      const p=start.clone().addScaledVector(up,3.8*Math.cos(tau*j/96)).addScaledVector(side,3.8*Math.sin(tau*j/96));
      gap=Math.min(gap,rays(bone,p,dir)[0]-42-c.seat);
    }
    assert.ok(gap>0 && gap<.09);
  }
});

test('先导针与空心钻再旋钉，远端前段保留空孔，不沿用近端瞄准架',()=>{
  update('proximalWire',.44);
  assert.ok(groups().has('aim') && groups().has('proximal-wire') && !groups().has('proximal-drill'));
  update('proximalWire',.78);
  assert.ok(groups().has('proximal-drill') && groups().has('proximal-wire'));
  update('proximalWire',1);
  assert.ok(!groups().has('proximal-drill') && groups().has('proximal-wire'));
  for (const t of [0,.1,.3,.38]) {
    const info=update('distalWire',t);
    assert.deepEqual(groups(),new Set(['nail','proximal-lock']));
    assert.match(info.tools,/正圆/);
  }
  update('distalWire',.7);
  assert.ok(groups().has('distal-wire') && !groups().has('aim'));
  update('distalDrill',.55);
  assert.ok(groups().has('distal-wire') && groups().has('distal-drill') && !groups().has('aim'));
  for(const [stage,key,scale] of [['proximalLock','proximal',.89],['distalLock','distal',1]]) {
    const bolt=part(key+'-lock'),drive=part(key+'-lock-driver');
    for(let i=0;i<=64;i++) {
      update(stage,(.18+.56*i/64)*scale);
      near(bolt.rotation.z*bolt.userData.pitch/tau,bolt.position.z-bolt.userData.home);
      near(bolt.rotation.z,drive.rotation.z);
      near(bolt.position.z-drive.position.z,12.9);
      assert.equal(groups().has('aim'),key==='proximal');
    }
    update(stage,1);
    assert.ok(!groups().has(key+'-wire'));
  }
  for (const stage of ['locked','closeDeep','closeSkin','final']) {
    update(stage,.7);
    assert.deepEqual(groups(),new Set(['nail','proximal-lock','distal-lock','cap']));
    assert.ok(visible().every(m=>m.userData.xray && m.userData.role==='implant'));
  }
});

test('每个部件可追踪，任意跳镜后同一时刻仍复现相同几何、文字与锚点',()=>{
  const names=new Set();
  root.traverse(m=>{
    if(!m.isMesh) return;
    const {partOf,role,xray,axisIndex}=m.userData;
    assert.ok(m.name.startsWith(partOf+'-') && !names.has(m.name));
    names.add(m.name);
    assert.ok([0,1,2].includes(axisIndex));
    assert.ok(['implant','instrument','other'].includes(role));
    assert.equal(xray,role!=='other');
  });
  function snap(stage,t) {
    const previous=update(stage,t);
    const poses=visible().map(m=>[m.name,...m.matrixWorld.elements]);
    const position=body.geometry.attributes.position.array;
    return [previous,poses,...(part('nail').visible?[position.slice()]:[])];
  }
  const samples=stages.flatMap(stage=>[0,.37,.57,.77,1].map(t=>[stage,t,snap(stage,t)]));
  for(const [stage,t,expected] of samples.reverse()) assert.deepEqual(snap(stage,t),expected);
});

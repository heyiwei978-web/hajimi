import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {gunzipSync} from 'node:zlib';
import * as T from 'three';
import {nailSystem} from '../js/anatomy-fracture-nail.mjs';
import {nailOffset} from '../js/anatomy-fracture-ream.mjs';

const spec={
  origin:[-54.014331,80.394109,-33.066879],axis:[.03582808,-.98527218,.1671977],length:161,
  neck:{at:33.4,axis:[.69006475,.65294384,.31220984],entry:-17.272,end:64},
  distal:{at:137.4,axis:[.9993395,.03633962,0],entry:-10.837,end:10.56}
};
const stages=['idle','open','guide','reamSmall','reamLarge','nail','neckWire','neckBlade',
  'distalWire','distalDrill','distalLock','cap','locked'];
const v=(p=[0,0,0])=>new T.Vector3(...p);
const main=v(spec.axis).normalize();
const origin=v(spec.origin);
const at=channel=>origin.clone().addScaledVector(main,channel.at || 0);
const {root,update}=nailSystem(spec);
const part=name=>root.getObjectByName('pfna-'+name);
const near=(a,b,tol=1e-6)=>assert.ok(Math.abs(a-b)<tol,a+' != '+b);
const visible=()=>{
  const list=[];
  root.traverseVisible(m=>{if (m.isMesh) list.push(m);});
  return list;
};
const items=()=>new Set(visible().map(m=>m.userData.partOf.replace('pfna-','')));
function eachFace(mesh,visit) {
  const {index,attributes:{position}}=mesh.geometry;
  const points=Array.from({length:position.count},(_,i)=>v().fromBufferAttribute(position,i).applyMatrix4(mesh.matrixWorld));
  for (let i=0;i<index.count;i+=3) {
    const [a,b,c]=[index.getX(i),index.getX(i+1),index.getX(i+2)];
    visit(points[a],points[b],points[c],a,b,c);
  }
}

// Minimum radial clearance over triangle interiors, not just vertex samples.
// Clip to a finite axial slab before projecting onto its normal plane.
function clearance(mesh,channel,lo=-Infinity,hi=Infinity) {
  const center=at(channel),axis=v(channel.axis).normalize();
  const x=v([0,0,1]).cross(axis).normalize(), y=axis.clone().cross(x);
  function clip(poly,level,sign) {
    const out=[];
    for(let i=0;i<poly.length;i++) {
      const a=poly[i],b=poly[(i+1)%poly.length];
      const before=sign*(a.z-level)>=0, after=sign*(b.z-level)>=0;
      if(before) out.push(a);
      if(before!==after) out.push(a.clone().lerp(b,(level-a.z)/(b.z-a.z)));
    }
    return out;
  }
  let best=Infinity;
  eachFace(mesh,(a,b,c)=>{
    const tri=[a,b,c].map(p=>{
      const s=p.clone().sub(center);
      return new T.Vector3(s.dot(x),s.dot(y),s.dot(axis));
    });
    const p=clip(clip(tri,lo,1),hi,-1);
    if(!p.length) return;
    const signs=[];
    for(let i=0;i<p.length;i++) {
      const a=p[i],b=p[(i+1)%p.length],dx=b.x-a.x,dy=b.y-a.y;
      const t=Math.min(1,Math.max(0,-(a.x*dx+a.y*dy)/(dx*dx+dy*dy || 1)));
      best=Math.min(best,Math.hypot(a.x+t*dx,a.y+t*dy));
      signs.push(a.x*b.y-b.x*a.y);
    }
    if(signs.every(s=>s>1e-10)||signs.every(s=>s< -1e-10)) best=0;
  });
  return best;
}

test('主钉无裸边或反向邻面，纵向内孔和两对横孔均贯通',()=>{
  update('locked',1);
  const body=part('nail-fenestrated'),edges=new Map();
  eachFace(body,(a,b,c,i,j,k)=>{
    assert.ok(new T.Triangle(a,b,c).getArea()>1e-8);
    for (const [u,v] of [[i,j],[j,k],[k,i]]) {
      const id=Math.min(u,v)+'/'+Math.max(u,v);
      const count=edges.get(id)||[0,0];
      ++count[0]; count[1]+=u<v?1:-1;
      edges.set(id,count);
    }
  });
  assert.ok([...edges.values()].every(([n,s])=>n===2 && s===0));
  const g=body.geometry;
  assert.equal(g.attributes.position.count-edges.size+g.index.count/3,-8);
  assert.ok(clearance(body,spec)>1.5);
  assert.ok(clearance(body,spec.neck)>5.05);
  assert.ok(clearance(body,spec.distal)>2.35);
});

test('主钉与打入器共享同一进给，锁定收尾只保留四个植入组件',()=>{
  for(let k=1;k<=128;k++) {
    const t=k/128;
    update('nail',t);
    const p=part('nail').getWorldPosition(v());
    assert.ok(p.distanceTo(origin.clone().addScaledVector(main,nailOffset(t,spec.length)))<1e-7);
    assert.deepEqual(items(),new Set(['nail']));
  }
  update('locked',1);
  assert.deepEqual(items(),new Set(['nail','blade','lock','cap']));
  assert.ok(visible().every(m=>m.userData.role==='implant'));
  near(part('nail').getWorldPosition(v()).distanceTo(origin),0);
  assert.ok(clearance(part('blade-helical'),spec.neck)>.85);
  assert.ok(clearance(part('lock-threaded'),spec.distal)>.68);
});

test('远端锁定钉和尾帽按螺距旋进，六角驱动相位固定',()=>{
  for (const [stage,id,start,end] of [['distalLock','lock',.18,.74],['cap','cap',.31,.8]]) {
    const implant=part(id),driver=part(id+'-driver');
    const lead=implant.userData.pitch;
    assert.ok(lead>0);
    let offset;
    for(let j=0;j<=100;j++) {
      update(stage,start+(end-start)*j/100);
      const z=implant.position.z,theta=implant.rotation.z;
      near(theta*lead/(2*Math.PI),z);
      near(theta,driver.rotation.z);
      if (j===0) offset=z-driver.position.z;
      near(z-driver.position.z,offset);
    }
    near(implant.position.z,0);
  }
});

test('针先行，扩孔沿针，刀片四次进给和加压有可变行程，滑锤在挡肩与握把之间',()=>{
  update('neckWire',1);
  assert.ok(items().has('neck-wire') && !items().has('blade'));
  for (const s of [.39,.48,.57,.665,.688]) {
    update('neckBlade',s);
    const p=part('blade').position.z;
    update('neckBlade',s+.022);
    assert.ok(part('blade').position.z>p);
  }
  for(let i=1;i<=83;i++) {
    update('neckBlade',i*.01);
    const gap=part('striker').position.z-part('blade-driver').position.z;
    assert.ok(gap<=-93.04 && gap-12> -129);
  }
  update('neckBlade',1);
  assert.ok(items().has('blade') && !items().has('neck-wire'));
  update('distalWire',1);
  assert.ok(items().has('distal-wire') && !items().has('lock'));
  update('distalDrill',.61);
  assert.ok(items().has('distal-wire') && items().has('distal-drill'));
  assert.ok(clearance(part('distal-drill-flutes'),spec.distal)>.7);
  near(part('distal-drill').position.z,12);
  update('distalLock',.55);
  assert.ok(items().has('distal-wire') && items().has('lock') && !items().has('distal-drill'));
  update('distalLock',1);
  assert.ok(!items().has('distal-wire') && items().has('lock'));
  update('cap',.52);
  assert.ok(!items().has('aim'));
});

test('UM1 原始网格射线复核三条轴线的截点，髓腔及颈部留有空间',async()=>{
  const {GLTFLoader}=await import('three/addons/loaders/GLTFLoader.js');
  const bytes=gunzipSync(readFileSync(new URL('../content/anatomy/context/context.glb.gz',import.meta.url)));
  const {scene}=await new GLTFLoader().parseAsync(bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.length),'');
  const g=scene.getObjectByName('UM1').geometry.scale(1000,1000,1000);
  const mesh=new T.Mesh(g,new T.MeshBasicMaterial({side:T.DoubleSide}));
  for(const [channel,first,last] of [[spec,1.874,272.07],[spec.neck,-17.272,70.325],[spec.distal,-10.837,10.563]]) {
    const axis=v(channel.axis).normalize();
    const hits=new T.Raycaster(at(channel).addScaledVector(axis,-52),axis).intersectObject(mesh,false);
    assert.equal(hits.length,2);
    near(hits[0].distance-52,first,.003);
    near(hits[1].distance-52,last,.003);
  }
  assert.ok(clearance(mesh,spec,11,47)>6.5);
  assert.ok(clearance(mesh,spec,62,169)>4.3);
  assert.ok(clearance(mesh,spec.neck,8,66)>5.1);
});

test('瞄准套筒与器械之间保持净空，导针入孔不与刀片或驱动重叠',()=>{
  update('neckBlade',.51);
  assert.ok(clearance(part('aim-neck-sleeve'),spec.neck)>5.06);
  assert.ok(clearance(part('aim-distal-sleeve'),spec.distal)>3.87);
  assert.ok(clearance(part('blade-driver-hex'),spec.neck)>.83);
  update('distalLock',.58);
  assert.ok(clearance(part('lock-driver-hex'),spec.distal)>.68);
  update('cap',.8);
  const cap=part('cap-threaded');
  const points=cap.geometry.attributes.position;
  for(let i=0;i<points.count;i++) {
    if(points.getZ(i)>0) assert.ok(Math.hypot(points.getX(i),points.getY(i))<=1.981);
  }
  assert.ok(clearance(part('nail-fenestrated'),spec,0,8)>2.01);
});

test('每件网格可追踪，暂停、跳镜及倒播恢复相同世界坐标与标签',()=>{
  const names=new Set();
  root.traverse(m=>{
    if(!m.isMesh) return;
    const {partOf,role,xray,axisIndex}=m.userData;
    assert.ok(m.name.startsWith(partOf+'-') && !names.has(m.name));
    names.add(m.name);
    assert.ok(['implant','instrument','other'].includes(role));
    assert.equal(xray,role!=='other');
    assert.ok([0,1,2].includes(axisIndex));
  });
  const run=(stage,t)=>{
    const info=update(stage,t);
    for (const [text,point,side,row] of info.labels) {
      assert.ok(text && point.every(Number.isFinite));
      assert.ok(['left','right'].includes(side) && row>=.24 && row<=.75);
    }
    assert.ok(info.focus.every(Number.isFinite));
    return [info,...visible().map(m=>[m.name,...m.matrixWorld.elements])];
  };
  const samples=stages.flatMap(stage=>[0,.15,.33,.57,.704,.94,1].map(t=>[stage,t,run(stage,t)]));
  for(const [stage,t,result] of samples.reverse()) assert.deepEqual(run(stage,t),result);
});

import assert from 'node:assert/strict';
import {test} from 'node:test';
import {readFileSync} from 'node:fs';
import * as T from 'three';
import {pelvicTracks} from '../js/anatomy-fracture-pelvis-pin.mjs';
import {pelvicFrame} from '../js/anatomy-fracture-pelvis-frame.mjs';

const url=new URL('../content/anatomy/fractures/fx-pelvis-external-fixator.json',import.meta.url);
const {fx,shots}=JSON.parse(readFileSync(url,'utf8'));
const {root,stations,update}=pelvicFrame(fx.pelvis,shots);
const vec=(...a)=>new T.Vector3(...a);
const get=id=>root.getObjectByName(id);
const stand=i=>get('pelvic-clamp-'+(i+1));
const screw=i=>get('pelvic-bolt-'+(i+1));
const wrench=get('pelvic-wrench'),beam=get('pelvic-bar-beam');
const near=(x,y,tol=1e-6)=>assert.ok(Math.abs(x-y)<tol,x+' vs '+y);
const pose=(stage,index,t)=>{
  const shot=shots.find(s=>s.stage===stage && s.index===index);
  const info=update(shot,t);
  root.updateMatrixWorld(true);
  return info;
};
const gap=(mesh,o,d)=>{
  const hit=new T.Raycaster(o,d).intersectObject(mesh,false)[0];
  assert.ok(hit,mesh.name);
  return hit.distance;
};
const state=()=>{
  const map=new Map();
  root.traverseVisible(m=>{
    if(m.isMesh) map.set(m.name,m.matrixWorld.elements.slice());
  });
  return map;
};

test('四套针杆夹、连接杆、六角扳手为具名封闭实体，孔壁和开口均有厚度',()=>{
  const names=new Set(),owners=new Set();
  root.traverse(m=>{
    if(!m.isMesh) return;
    assert.ok(m.name && !names.has(m.name));
    names.add(m.name);
    const {partOf,axisIndex,role,xray}=m.userData;
    owners.add(partOf);
    assert.ok(m.name.startsWith(partOf+'-'));
    assert.equal(role,partOf==='pelvic-wrench'?'instrument':'implant');
    assert.equal(xray,role==='implant');
    if(partOf==='pelvic-wrench'||partOf==='pelvic-bar') assert.equal(axisIndex,undefined);
    else assert.equal(axisIndex,Number(partOf.at(-1))-1);
    const {index,attributes:{position:p}}=m.geometry;
    const edges=new Set(),a=vec(),b=vec(),c=vec();
    for(let i=0;i<index.count;i+=3) {
      const face=[index.getX(i),index.getX(i+1),index.getX(i+2)];
      a.fromBufferAttribute(p,face[0]);
      b.fromBufferAttribute(p,face[1]);
      c.fromBufferAttribute(p,face[2]);
      assert.ok(b.sub(a).cross(c.sub(a)).lengthSq()>1e-15,m.name);
      for(let k=0;k<3;k++) {
        const key=face[k]*p.count+face[(k+1)%3];
        assert.ok(!edges.has(key),m.name);
        edges.add(key);
      }
    }
    for(const key of edges) assert.ok(edges.has(key%p.count*p.count+Math.floor(key/p.count)),m.name);
  });
  assert.equal(owners.size,14);
});

test('各针套沿所属外露针的中心线入位，标注停留在入镜侧',()=>{
  pose('pelvicPin',3,1);
  assert.equal(root.visible,false);
  assert.deepEqual(pose('pelvicBar',0,.02).labels,[]);
  const shown=new Set();
  for(let k=0;k<=60;k++) {
    const {labels}=pose('pelvicBar',0,k/60);
    assert.ok(!beam.parent.visible && !wrench.visible);
    for(const [i,track] of pelvicTracks.entries()) {
      const body=stand(i);
      assert.equal(body.visible,k/60>.214*i);
      if(!body.visible) continue;
      const pos=get(body.name+'-sleeve').getWorldPosition(vec());
      const axis=vec(...track.direction).normalize().negate();
      const relative=pos.clone().sub(vec(...track.entry));
      near(relative.clone().projectOnPlane(axis).length(),0);
      assert.ok(relative.dot(axis)>=stations[i].station-1e-7);
      if(k===60) assert.ok(relative.dot(axis)<track.exposed-9);
      if(labels.length && pos.distanceTo(vec(...labels[0][1]))<1e-6) {
        shown.add(i);
        assert.ok(body.position.length()<20);
        for(const [,xyz,side] of labels) assert.equal(side,xyz[0]<0?'left':'right');
      }
    }
  }
  assert.deepEqual([...shown],[0,1,2,3]);
  const full=state();
  pose('pelvicBar',1,0);
  assert.deepEqual(state(),full);
});

test('杆从正面进入敞开的鞍座，落位后四盖沿同轴铰链闭合并留有径向净空',()=>{
  pose('pelvicBar',1,.55);
  const seats=stations.map(({seat},i)=>{
    const shell=get(stand(i).name+'-saddle'),lid=get('pelvic-lid-'+(i+1)+'-saddle');
    const hinge=get(stand(i).name+'-hinge');
    const center=hinge.getWorldPosition(vec());
    near(hinge.rotation.x,-Math.PI/2);
    return {seat,shell,lid,hinge,center};
  });
  for(let k=0;k<=42;k++) {
    const f=k/42;
    pose('pelvicBar',1,f);
    for(const {seat,lid,hinge,center} of seats) {
      near(hinge.getWorldPosition(vec()).distanceTo(center),0);
      if(f<=.58) near(hinge.rotation.x,-Math.PI/2);
      if(f>=.95) near(hinge.rotation.x,0);
      if(f>=.55) near(beam.parent.position.z,seat.z);
      const p=lid.geometry.attributes.position;
      let min=Infinity;
      for(let j=0;j<p.count;j++) {
        const v=vec().fromBufferAttribute(p,j).applyMatrix4(lid.matrixWorld);
        min=Math.min(min,Math.hypot(v.y-seat.y,v.z-beam.parent.position.z));
      }
      assert.ok(min>5);
    }
  }
  for(const {seat,shell,lid} of seats) {
    for(const [m,sign] of [[shell,-1],[lid,1]]) {
      const d=vec(0,.034,sign).normalize();
      const clearance=gap(m,seat,d)-gap(beam,seat,d);
      assert.ok(clearance>.02 && clearance<.14);
    }
  }
});

test('内六角随锁栓同轴旋进两圈，退出后只保留已锁定件',()=>{
  for(const [i,{lock}] of stations.entries()) {
    const bolt=screw(i),head=get(bolt.name+'-socket-head');
    const bit=get('pelvic-wrench-hex-bit');
    pose('pelvicLock',i,0);
    assert.ok(!wrench.visible && !bolt.visible);
    let last=Infinity;
    for(let k=0;k<=40;k++) {
      const f=.28+.54*k/40;
      pose('pelvicLock',i,f);
      assert.ok(wrench.visible && bolt.visible);
      for(const j of stations.keys()) assert.equal(screw(j).visible,j<=i);
      near(bolt.position.distanceTo(wrench.position),0);
      near(wrench.rotation.z,bolt.rotation.z);
      assert.ok(wrench.rotation.z<last);
      last=wrench.rotation.z;
      near(bolt.position.z-lock.z,3.1+1.55*last/(2*Math.PI));
      const origin=bolt.position.clone().add(vec(0,0,-1));
      const d=vec(1,0,0).applyQuaternion(bolt.quaternion);
      const clearance=gap(head,origin,d)-gap(bit,origin,d);
      assert.ok(clearance>.04 && clearance<.07);
    }
    near(last,-4*Math.PI);
    near(bolt.position.distanceTo(lock),0);
    pose('pelvicLock',i,.92);
    assert.ok(wrench.position.z>bolt.position.z+10);
    pose('pelvicLock',i,1);
    assert.ok(!wrench.visible);
    const done=state();
    if(i<3) {
      pose('pelvicLock',i+1,0);
      assert.deepEqual(state(),done);
    }
  }
});

test('开缝夹套在拧紧后收窄，针杆与孔壁之间保留小间隙',()=>{
  for(const [i,{sleeve,out}] of stations.entries()) {
    const sleeveMesh=get(stand(i).name+'-collet');
    const dir=vec(0,1,0).applyQuaternion(sleeveMesh.parent.quaternion);
    near(out.dot(dir),0);
    pose('pelvicLock',i,.28);
    const initial=gap(sleeveMesh,sleeve,dir);
    pose('pelvicLock',i,1);
    const final=gap(sleeveMesh,sleeve,dir);
    assert.ok(initial-final>.09);
    assert.ok(final-pelvicTracks[i].radius>.02 && final-pelvicTracks[i].radius<.05);
  }
});

test('三种投照和完成态保留全架，任意倒拖可重建同一装配姿态',()=>{
  pose('pelvicLock',3,1);
  const locked=state();
  for(const shot of shots.slice(shots.findLastIndex(s=>s.stage==='pelvicLock')+1)) {
    update({...shot},.4);
    root.updateMatrixWorld(true);
    assert.deepEqual(state(),locked);
  }
  for(const step of [['pelvicBar',0,.29],['pelvicBar',1,.7],['pelvicLock',2,.49]]) {
    pose(...step);
    const chosen=state();
    pose('pelvicLock',3,1);
    pose('pelvicPin',0,0);
    assert.equal(state().size,0);
    pose(...step);
    assert.deepEqual(state(),chosen);
  }
  assert.throws(()=>update({stage:'pelvicBar',index:2},.4));
  assert.throws(()=>update({stage:'pelvicLock',index:4},.4));
  assert.throws(()=>update({stage:'pelvicLock',index:0},NaN));
});

import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Box3,Vector3} from 'three';
import {nailFeed,nailOffset,reamingSystem} from '../js/anatomy-fracture-ream.mjs';

const spec={origin:[-54.014331,80.394109,-33.066879],axis:[.03582808,-.98527218,.1671977],length:161};
const at=(root,key)=>root.getObjectByName('pfna-'+key);
const near=(a,b,delta=1e-5)=>assert.ok(Math.abs(a-b)<delta,a+' vs '+b);
const active=['open','guide','reamSmall','reamLarge','nail'];
const passive=['idle','neckWire','neckBlade','distalWire','distalDrill','distalLock','cap','locked'];

function limits(mesh) {
  const p=mesh.geometry.attributes.position;
  let min=Infinity,max=-Infinity;
  for (let i=0;i<p.count;i++) {
    const r=Math.hypot(p.getX(i),p.getY(i));
    min=Math.min(min,r);
    max=Math.max(max,r);
  }
  return {min,max,box:new Box3().setFromBufferAttribute(p)};
}

test('器械均命名并参与投照，切削面、管腔及刻度属于闭合网格',()=>{
  const {root}=reamingSystem(spec);
  const ids=new Set();
  root.traverse(m=>{
    if (!m.isMesh) return;
    assert.ok(m.name.startsWith(m.userData.partOf+'-') && !ids.has(m.name));
    ids.add(m.name);
    const other=m.userData.role==='other';
    assert.equal(m.userData.xray,!other);
    if (other) return;
    assert.equal(m.userData.role,'instrument');
    assert.equal(m.material.metalness,.90);
    assert.equal(m.material.roughness,.28);
    const {attributes:a,index}=m.geometry;
    assert.ok(a.position.array.every(Number.isFinite) && a.normal.array.every(Number.isFinite));
    assert.ok(a.position.count>100);
    if (!index) return;
    const pairs=new Map();
    for (let i=0;i<index.count;i+=3) for (let k=0;k<3;k++) {
      const l=index.getX(i+k),r=index.getX(i+(k+1)%3);
      assert.notEqual(l,r);
      const key=Math.min(l,r)*a.position.count+Math.max(l,r);
      pairs.set(key,(pairs.get(key)||0)+1);
    }
    assert.ok([...pairs.values()].every(n=>n===2),m.name);
  });
  const radius=limits(at(root,'guide-wire')).max;
  assert.ok(radius<1.7);
  for (const id of ['ream-small-cut','ream-large-cut','ream-small-drive','ream-large-drive','driver-shoe','guide-chuck-drive']) {
    // Inradius of the polygonal bore, not just radii at the vertices.
    const {min}=limits(at(root,id));
    assert.ok(min*Math.cos(Math.PI/24)>radius+.12,id);
  }
  near(limits(at(root,'opener-cut')).max,6.6,.03);
  near(limits(at(root,'ream-small-cut')).max,3.7,.03);
  near(limits(at(root,'ream-large-cut')).max,4.3,.03);
});

test('开口与两号扩髓钻沿同轴进退，接触后才有骨屑，转速放缓后反转退出',()=>{
  const {root,update}=reamingSystem(spec);
  for (const [stage,key,stop,depth] of [['open','opener',.58,18],['reamSmall','ream-small',.63,164],
    ['reamLarge','ream-large',.63,164]]) {
    const cutter=at(root,key),chips=at(root,'chips');
    const angle=t=>{
      update(stage,t);
      return cutter.rotation.z;
    };
    angle(.2);
    assert.ok(!chips.visible);
    near(cutter.position.z,0);
    const a=angle(.27),b=angle(.31);
    assert.ok(chips.visible && chips.children.some(c=>c.visible));
    assert.equal(at(root,'guide').visible,stage!=='open');
    const c=angle(stop-.04),d=angle(stop);
    assert.ok(d>c && d-c<b-a);
    near(cutter.position.z,depth);
    assert.ok(!chips.visible);
    assert.ok(angle(stop+.1)<d && cutter.position.z<depth);
    angle(1);
    assert.ok(!cutter.visible);
    for (const t of [.08,.32,.58,.79,.96]) {
      update(stage,t);
      const p=new Vector3(...spec.axis).normalize();
      const actual=cutter.getWorldPosition(new Vector3()).sub(new Vector3(...spec.origin));
      near(actual.dot(p),cutter.position.z);
      near(actual.cross(p).length(),0);
    }
  }
});

test('开口钻标注指向外露部分，扩髓钻蓝色和金色标带在头端肩部可辨',()=>{
  const {root,update}=reamingSystem(spec);
  for (const f of [.22,.35,.52,.58,.71]) {
    const result=update('open',f);
    const point=root.worldToLocal(new Vector3(...result.labels[0][1]));
    const tip=at(root,'opener').position.z;
    assert.ok(point.z<0 && point.z>tip-25 && point.z<tip);
  }
  for (const key of ['ream-small-cut','ream-large-cut']) {
    const {color,position}=at(root,key).geometry.attributes;
    let count=0;
    for (let j=0;j<position.count;j++) {
      const z=position.getZ(j);
      if (z< -26.4 || z> -24) continue;
      const c=new Vector3().fromBufferAttribute(color,j);
      assert.ok(key==='ream-small-cut' ? c.z>c.x : c.x>c.z);
      count++;
    }
    assert.ok(count>100);
  }
});

test('长导针跨镜保留，主钉落座后沿原轴撤净，后续锁定阶段无前序器械残留',()=>{
  const {root,update}=reamingSystem(spec);
  const wire=at(root,'guide');
  update('guide',.38);
  assert.ok(wire.visible && wire.position.z>0 && wire.position.z<169 && wire.rotation.z>0);
  for (const [stage,t] of [['guide',1],['reamSmall',0],['reamSmall',1],['reamLarge',.36],['nail',.78]]) {
    update(stage,t);
    assert.ok(wire.visible);
    near(wire.position.z,169);
    assert.ok(wire.position.z+limits(at(root,'guide-wire')).box.min.z<-190);
  }
  update('nail',.89);
  assert.ok(wire.visible && wire.position.z<0);
  update('nail',1);
  assert.ok(!wire.visible);
  for (const stage of passive) {
    const info=update(stage,.46);
    assert.ok(!root.visible && !info.tools && !info.labels.length);
  }
});

test('五次锤击的接触、进给、回弹均由同一时间轴驱动，离砧间隙和中空通道始终为正',()=>{
  const {root,update}=reamingSystem(spec);
  const driver=at(root,'driver'),hammer=at(root,'hammer');
  const shoe=limits(at(root,'driver-shoe')).box;
  const pad=limits(at(root,'driver-anvil')).box;
  const head=limits(at(root,'hammer-head')).box;
  const face=t=>{
    update('nail',t);
    near(nailOffset(t,spec.length)-driver.position.z-shoe.max.z,.004);
    const b=head.clone().applyMatrix4(hammer.matrix);
    assert.ok(b.min.x>limits(at(root,'guide-wire')).max);
    return driver.position.z+pad.min.z-b.max.z;
  };
  for (const t of [.46,.53,.60,.67,.74]) {
    assert.ok(face(t-.028)>12);
    near(face(t),.004);
    near(face(t+.006),.004);
    near(face(t+.012),.004);
    assert.ok(face(t+.03)>12);
    const start=nailFeed(t),peak=nailFeed(t+.012),settled=nailFeed(t+.021);
    assert.ok(peak>settled && settled>start);
    assert.ok((peak-settled)/(settled-start)<.03);
    near(nailFeed(t-.022),start);
  }
  near(nailOffset(.79,spec.length),0);
  for (let i=0;i<=340;i++) assert.ok(face(.35+i/750)>0);
  assert.ok(limits(at(root,'driver-bridge')).min>1.7);
});

test('按时间直接拖动、回退与逐镜播放得到同样的器械姿态及锚点',()=>{
  const {root,update}=reamingSystem(spec);
  function frame(stage,t) {
    const info=update(stage,t),visible=[];
    assert.ok(info.focus.every(Number.isFinite));
    assert.ok(info.labels.every(l=>l[1].every(Number.isFinite)));
    root.traverseVisible(m=>{
      if (m.isMesh) visible.push([m.name,...m.matrixWorld.elements]);
    });
    return {info,visible};
  }
  for (const stage of active) for (const t of [.192,.445,.536,.743,.895]) {
    const once=frame(stage,t);
    frame('locked',1);
    frame('guide',.2);
    assert.deepEqual(frame(stage,t),once);
  }
  assert.throws(()=>update('unknown',.5));
  assert.throws(()=>update('nail',NaN));
  assert.throws(()=>reamingSystem({...spec,axis:[0,0,0]}));
});

import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {Box3,DoubleSide,Mesh,MeshBasicMaterial,Raycaster,Vector3} from 'three';
import {nailFeed,nailOffset,reamingSystem} from '../js/anatomy-fracture-ream.mjs';
import {nailPath} from '../js/anatomy-fracture-imn.mjs';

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

const board=new URL('../content/anatomy/fractures/fx-femoral-shaft-imn.json',import.meta.url);
const {fx:shaft}=JSON.parse(readFileSync(board,'utf8'));
const path=nailPath(shaft.nail);
const imn=(root,key)=>root.getObjectByName('imn-'+key);
const vertex=(mesh,i)=>new Vector3().fromBufferAttribute(mesh.geometry.attributes.position,i)
  .applyMatrix4(mesh.matrixWorld);

test('股骨干开口留在近端，长导针和两级扩髓钻先后越过原始分割面，跟踪点随弓形路径',()=>{
  const {root,update}=reamingSystem(shaft.nail);
  const section=shaft.cuts[0];
  const center=new Vector3(...section.at),normal=new Vector3(...section.normal).normalize();
  const side=p=>p.clone().sub(center).dot(normal);
  const opener=imn(root,'opener-cut');
  update('open',.58);
  assert.ok(side(vertex(opener,opener.geometry.attributes.position.count-1))>100);
  const wire=imn(root,'guide-wire');
  const tipIndex=wire.geometry.attributes.position.count-1;
  for (const f of [.31,.49,.56,.79,.82,1]) {
    const {focus}=update('guide',f);
    const tip=vertex(wire,tipIndex);
    near(tip.distanceTo(path.point(wire.parent.position.z)),0,.0001);
    near(new Vector3(...focus).distanceTo(path.point(wire.parent.position.z*.94)),0);
    assert.ok(f<.5 ? side(tip)>0 : side(tip)<0);
  }
  for (const [stage,name] of [['reamSmall','ream-small-cut'],['reamLarge','ream-large-cut']]) {
    const cut=imn(root,name);
    const p=cut.geometry.attributes.position;
    let lip=0;
    for (let i=1;i<p.count;i++) if (p.getZ(i)>p.getZ(lip)) lip=i;
    for (const f of [.29,.48,.63,.8]) {
      const {focus}=update(stage,f);
      const point=vertex(cut,lip);
      assert.ok(f<.4 || f>.76 ? side(point)>0 : side(point)<0);
      assert.ok(wire.parent.visible && side(vertex(wire,tipIndex))<0);
      near(new Vector3(...focus).distanceTo(path.point(cut.parent.position.z*.94)),0);
    }
  }
  for (const stage of ['proximalWire','proximalLock','distalWire','distalDrill','distalLock',
    'cap','locked','closeDeep','closeSkin','final']) {
    assert.equal(update(stage,.6).tools,'');
    assert.ok(!root.visible);
  }
});

test('扩髓钻进退均沿弯曲长针，切削刃、刚性头端、过渡段和柔性轴的实测内腔保持贯通',()=>{
  const {root,update}=reamingSystem(shaft.nail);
  const material=new MeshBasicMaterial({side:DoubleSide});
  const sample=key=>{
    const source=imn(root,key);
    const proxy=new Mesh(source.geometry,material);
    proxy.matrixWorld=source.matrixWorld;
    return proxy;
  };
  const guide=sample('guide-wire');
  const ray=new Raycaster(undefined,undefined,0,3);
  const radius=m=>ray.intersectObject(m,false)[0]?.distance;
  const inverse=u=>u<.5 ? Math.sqrt(u/2) : 1-Math.sqrt((1-u)/2);
  const depth=shaft.nail.length+3;
  for (const [stage,key] of [['reamSmall','ream-small-cut'],['reamLarge','ream-large-cut']]) {
    const cut=sample(key);
    // Include the greatest observed deviation at the trailing shoulder
    // while the rigid head traverses the bend close to station 80.
    for (const s of [94.5,210,depth]) {
      for (const t of [.20+.43*inverse(s/depth),.63+.21*inverse(1-s/depth)]) {
        update(stage,t);
        for (const delta of [-1.8,-23.95,-29,-57]) {
          ray.ray.origin.copy(path.point(s+delta));
          const q=path.quaternion(s+delta);
          for (let i=0;i<4;i++) {
            const a=(2*i+1)*Math.PI/4;
            ray.ray.direction.set(Math.cos(a),Math.sin(a),0).applyQuaternion(q);
            const outer=radius(guide),inner=radius(cut);
            // At full travel the foremost probe is .2 inside the start
            // of the wire's three-sided taper, rather than its round shank.
            const inTaper=s+delta>shaft.nail.length+8-7;
            assert.ok(outer>(inTaper ? .98 : 1) && outer<1.10,stage+' guide '+s+' '+delta);
            assert.ok(inner-outer>.12,stage+' clearance '+s+' '+delta);
          }
        }
      }
    }
  }
});

test('恢复弓形进给时整根导针和钻头的顶点、法向与引线可逐值复现',()=>{
  const {root,update}=reamingSystem(shaft.nail);
  function pose(stage,t) {
    const info=update(stage,t);
    const result=[info];
    root.traverseVisible(m=>{
      if (!m.isMesh || m.userData.role!=='instrument') return;
      const {position,normal}=m.geometry.attributes;
      result.push([m.name,...m.matrixWorld.elements,position.array.slice(),normal.array.slice()]);
    });
    return result;
  }
  for (const stage of ['guide','reamSmall','reamLarge','nail']) {
    const t=stage==='nail' ? .87 : .461;
    const a=pose(stage,t);
    update(stage,.15);
    update('guide',.63);
    update('locked',1);
    assert.deepEqual(pose(stage,t),a);
  }
});

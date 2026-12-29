import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {test} from 'node:test';
import {fileURLToPath} from 'node:url';
import * as T from 'three';
import {loadSources} from '../scripts/anatomy/fractures/sources.mjs';
import {temporarySystem} from '../js/anatomy-fracture-temporary.mjs';
import {plateSystem} from '../js/anatomy-fracture-plate.mjs';

// The only length unit here is the unit of the aligned teaching meshes.
const board=new URL('../content/anatomy/fractures/fx-distal-radius-plate.json',import.meta.url);
const {fx,shots}=JSON.parse(readFileSync(board,'utf8'));
const spec=fx.temporary;
const {root,update}=temporarySystem(spec);
const vec=(...a)=>new T.Vector3(...a);
const origin=vec(...spec.entry),axis=vec(...spec.direction).normalize();
const get=name=>root.getObjectByName('temporary-'+name);
const wire=get('wire'),chuck=get('chuck');
const world=m=>vec().setFromMatrixPosition(m.matrixWorld);
const depth=m=>world(m).sub(origin).dot(axis);
const close=(a,b,e=1e-6)=>assert.ok(Math.abs(a-b)<e,a+' vs '+b);
const snapshot=()=>{
  const result=[];
  root.traverseVisible(m=>{if (m.isMesh) result.push([m.name,...m.matrixWorld.elements]);});
  return result;
};

test('临时固定仅挂载共享三棱针和夹头，指爪分开，金属表面与透视身份一致',()=>{
  const names=new Set();
  root.traverse(m=>{
    if (!m.isMesh) return;
    assert.ok(!names.has(m.name));
    names.add(m.name);
    assert.ok(['temporary-wire','temporary-chuck'].includes(m.userData.partOf));
    assert.equal(m.userData.role,'instrument');
    assert.equal(m.userData.axisIndex,0);
    assert.equal(m.userData.xray,true);
    assert.ok(m.material.isMeshPhysicalMaterial && m.geometry.index);
    assert.ok(m.geometry.attributes.position.array.every(Number.isFinite));
  });
  assert.equal(names.size,9);
  const tip=get('wire-tri-point');
  close(tip.material.roughness,.22);
  close(tip.material.metalness,.95);
  close(get('chuck-coupling').material.roughness,.28);
  close(get('chuck-coupling').material.metalness,.90);
  close(tip.geometry.boundingBox.min.z*spec.scale,-spec.wireLength);
  close(tip.geometry.boundingBox.max.z,0);
  for (let i=1;i<=3;i++) assert.ok(get('chuck-jaw-'+i));
  assert.throws(()=>temporarySystem({...spec,direction:[0,0,0]}));
  assert.throws(()=>temporarySystem({...spec,wireLength:spec.length}));
  assert.throws(()=>update('unknown',0));
});

test('夹头带针旋转，松开后离场，夹紧后沿原轴回撤，任意拖动复现绝对姿态',()=>{
  update('idle',0);
  assert.equal(snapshot().length,0);
  update('tempPin',.22);
  close(depth(wire),0);
  const angle=wire.rotation.z;
  const grip=depth(wire)-depth(chuck);
  for (const phase of ['tempPin','tempPull']) {
    let prior=phase==='tempPin' ? -Infinity : Infinity;
    for (let i=0;i<=240;i++) {
      const t=i/240;
      const info=update(phase,t);
      const z=depth(wire);
      assert.ok(phase==='tempPin' ? z>=prior-1e-7 : z<=prior+1e-7);
      assert.ok(world(wire).sub(origin).projectOnPlane(axis).length()<1e-7);
      close(wire.rotation.z,chuck.rotation.z);
      if (phase==='tempPin' ? t<=.75 : t>=.25) close(z-depth(chuck),grip);
      if (info.labels.length) assert.ok(vec(...info.labels[0][1]).distanceTo(world(wire))<1e-7);
      assert.ok(info.focus.every(Number.isFinite));
      prior=z;
    }
  }
  assert.equal(snapshot().length,0);
  update('tempPin',.74);
  close(depth(wire),spec.length);
  assert.ok(wire.rotation.z-angle>2*Math.PI);
  const finger=get('chuck-jaw-1');
  close(finger.position.length(),0);
  update('tempPin',.82);
  assert.ok(finger.position.length()>.2);
  update('tempPull',.16);
  assert.ok(finger.position.length()>.2);
  update('tempPull',.23);
  close(finger.position.length(),0);
  close(depth(wire),spec.length);
  update('tempPull',.74);
  close(depth(wire),0);
  update('tempPin',.47);
  const frame=snapshot();
  update('tempPull',.92);
  update('tempPin',.47);
  assert.deepEqual(snapshot(),frame);
});

test('留置贯穿钢板操作，刻度在入口外，临时针不遗留',()=>{
  update('tempPin',1);
  const pinned=snapshot();
  assert.equal(pinned.length,3);
  for (const t of [0,.13,.7,1]) {
    update('hold',t);
    assert.deepEqual(snapshot(),pinned);
  }
  for (const id of ['wire-depth-bands','wire-rear-index']) {
    const m=get(id),p=m.geometry.attributes.position;
    for (let i=0;i<p.count;i++) {
      const v=vec().fromBufferAttribute(p,i).applyMatrix4(m.matrixWorld);
      assert.ok(v.sub(origin).dot(axis)<-4);
    }
  }
  update('tempPull',0);
  assert.deepEqual(snapshot(),pinned);
  update('tempPull',1);
  assert.equal(snapshot().length,0);
});

// Project each complete triangle onto the plane normal to the wire.
// Reject only faces fully outside the axial interval. Including faces
// that merely straddle an end gives a conservative lower bound.
function clearance(geometry,low,high,matrix=new T.Matrix4()) {
  const {index,attributes:{position}}=geometry;
  const points=Array.from({length:position.count},(_,i)=>
    vec().fromBufferAttribute(position,i).applyMatrix4(matrix).sub(origin));
  const depths=points.map(p=>p.dot(axis));
  for (const p of points) p.projectOnPlane(axis);
  const id=i=>index ? index.getX(i) : i;
  const tri=new T.Triangle(),zero=vec(),nearest=vec();
  let gap=Infinity;
  for (let j=0;j<(index?.count ?? points.length);j+=3) {
    const a=id(j),b=id(j+1),c=id(j+2);
    if (Math.min(depths[a],depths[b],depths[c])>high || Math.max(depths[a],depths[b],depths[c])<low) continue;
    tri.set(points[a],points[b],points[c]);
    gap=Math.min(gap,tri.closestPointToPoint(zero,nearest).length());
  }
  return gap;
}

test('FMA23464 真实骨面验证入口与断面，针体和持针器避开尺骨及腕掌指骨',async()=>{
  const {sources}=await loadSources(fileURLToPath(new URL('../',import.meta.url)));
  const radius=new T.Mesh(sources.get(spec.source),new T.MeshBasicMaterial({side:T.DoubleSide}));
  const cut=fx.cuts.find(c=>c.source===spec.source);
  const normal=vec(...cut.normal);
  const at=vec(...cut.at).sub(origin).dot(normal)/axis.dot(normal);
  assert.ok(at>0 && at<spec.length);
  const ray=new T.Raycaster();
  const offset=vec(1,0,0).projectOnPlane(axis).normalize();
  for (let i=0;i<=64;i++) {
    const v=offset.clone().applyAxisAngle(axis,2*Math.PI*i/64).multiplyScalar(i ? .8*spec.scale : 0);
    ray.set(origin.clone().add(v).addScaledVector(axis,-20),axis);
    const hits=ray.intersectObject(radius,false).map(h=>h.distance-20);
    if (!i) close(hits[0],0,1e-5);
    assert.ok(hits[0]<at && hits[1]>spec.length);
  }
  update('tempPin',.82);
  const outer=group=>{
    let r=0;
    for (const m of group.children) {
      const p=m.geometry.attributes.position;
      for (let i=0;i<p.count;i++) {
        const v=vec().fromBufferAttribute(p,i).add(m.position);
        r=Math.max(r,Math.hypot(v.x,v.y)*spec.scale);
      }
    }
    return r;
  };
  const shaft=outer(wire),holder=outer(chuck);
  for (const t of [.74,.78,.82]) {
    update('tempPin',t);
    for (const m of chuck.children) {
      assert.ok(clearance(m.geometry,-Infinity,Infinity,m.matrixWorld)>shaft,m.name+' / bore');
    }
  }
  for (const bone of ['FMA23467','FMA23889','FMA9612','FMA23914']) {
    const g=sources.get(bone);
    assert.ok(clearance(g,-Infinity,spec.length)>shaft,bone+' / wire');
    assert.ok(clearance(g,-Infinity,depth(chuck)+3*spec.scale)>holder,bone+' / chuck');
  }
});

test('复位临时针留置全程与掌侧板、各孔已落位锁定钉及钢板临时针分离',async()=>{
  const {sources}=await loadSources(fileURLToPath(new URL('../',import.meta.url)));
  const plate=plateSystem(fx.plate,sources.get(fx.plate.source));
  const pinAt=shots.findIndex(s=>s.stage==='tempPin');
  const pullAt=shots.findIndex(s=>s.stage==='tempPull');
  const middle=shots.slice(pinAt+1,pullAt);
  assert.ok(pinAt>=0 && pullAt>pinAt && middle.some(s=>s.stage==='plate'));
  assert.equal(middle.filter(s=>s.stage==='plateHole').length,fx.plate.holes.length);
  update('hold',.5);
  const seated=snapshot();
  const checked=new Set();
  for (const s of middle) {
    if (!['plate','plateHole'].includes(s.stage)) continue;
    plate.update(s.stage,1,s);
    update('hold',1);
    assert.deepEqual(snapshot(),seated);
    plate.root.traverseVisible(m=>{
      if (!m.isMesh || checked.has(m)) return;
      checked.add(m);
      const gap=clearance(m.geometry,spec.length-spec.wireLength,spec.length,m.matrixWorld);
      assert.ok(gap>.8*spec.scale,m.name+' swept distance '+gap);
    });
  }
  assert.ok(checked.size>=fx.plate.holes.length+2);
});

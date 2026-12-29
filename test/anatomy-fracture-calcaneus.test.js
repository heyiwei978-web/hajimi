import assert from 'node:assert/strict';
import {test} from 'node:test';
import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import * as T from 'three';
import {loadSources} from '../scripts/anatomy/fractures/sources.mjs';
import {fractureRig} from '../js/anatomy-fracture-rig.mjs';
import {projectionSet} from '../js/anatomy-fracture-film.mjs';

const board=JSON.parse(readFileSync(new URL('../content/anatomy/fractures/fx-calcaneus-plate.json',import.meta.url)));
const {fx,shots}=board;
const {sources}=await loadSources(fileURLToPath(new URL('../',import.meta.url)));
const rig=fractureRig(board,sources);
const v=a=>new T.Vector3(...a);
const up=v(fx.heel.surface.normal).normalize(),out=v(fx.heel.joint.out).normalize();
const forward=up.clone().cross(out).normalize();
const step=(n,t)=>rig.pose(shots[n-1],t);
const part=name=>rig.nodes.get(name).group;
const obj=name=>rig.scene.getObjectByName(name);
const position=id=>part(id).position.clone();
const near=(a,b,e=1e-5)=>assert.ok(Math.abs(a-b)<e,a+' vs '+b);
const relative=(a,b)=>a.matrixWorld.clone().invert().multiply(b.matrixWorld);
const same=(a,b)=>a.elements.forEach((q,i)=>near(q,b.elements[i]));
const neutral=new T.Matrix4();

test('the posterior facet, lateral wall and tuberosity separate in different anatomical directions',()=>{
  step(1,0);
  for(const id of ['body','tuber','facet','wall']) same(part(id).matrixWorld,neutral);
  step(1,1);
  assert.ok(position('facet').dot(up)<0);
  assert.ok(position('wall').dot(out)>0);
  const center=v(fx.motions.find(t=>t.id==='tuber').pivot);
  const shortening=center.clone().applyMatrix4(part('tuber').matrixWorld).sub(center);
  assert.ok(shortening.dot(forward)>0 && shortening.dot(up)>0);
  assert.equal(rig.fragments.length,3);
  assert.ok(rig.fragments.every(f=>f.cut.loops.length===1));
  assert.ok(obj('facet-cortex').geometry.attributes.jointZone.array.some(x=>x===1));
});

test('the lateral reference follows the three cortical landmarks and returns when reduction is complete',()=>{
  const trace=shots.find(s=>s.stage==='angle');
  assert.ok(trace.compare);
  const planar=()=>trace.contour.map(([name,[p]])=>{
    const a=v(p).applyMatrix4(part(name).matrixWorld);
    return new T.Vector2(a.dot(forward),a.dot(up));
  });
  const slope=(a,b)=>Math.atan2(b.y-a.y,b.x-a.x);
  const signed=([a,b,c])=>slope(a,b)-slope(b,c);
  step(1,0);
  const before=planar();
  step(3,.72);
  assert.ok(signed(planar())<signed(before));
  step(18,1);
  planar().forEach((p,i)=>near(p.distanceTo(before[i]),0));
});

test('osteotome supports the same point of the wall while the flap is open, then clears the field',()=>{
  step(8,.276);
  const blade=obj('heel-osteotome');
  assert.ok(blade.visible);
  const initial=relative(part('wall'),blade);
  for(const t of [.331,.54,.64,.8,.835]) {
    step(8,t);
    same(relative(part('wall'),blade),initial);
  }
  assert.ok(part('wall').quaternion.angleTo(new T.Quaternion())>.5);
  step(9,.28);
  assert.equal(blade.visible,false);
  step(11,1);
  same(part('wall').matrixWorld,neutral);
});

test('real spherical tip pivots around the same window fulcrum and stays below the rising fragment',()=>{
  const {pivot,arm,raise}=fx.heel.joint;
  const jack=obj('elevator');
  const pole=v(pivot),worldY=new T.Vector3(0,1,0);
  const film=projectionSet(rig.scene);
  let y0,last;
  for(let i=0;i<=50;i++){
    step(9,.265+.488*i/50);
    const tip=jack.getWorldPosition(new T.Vector3());
    const direction=worldY.clone().applyQuaternion(jack.quaternion);
    near(tip.clone().addScaledVector(direction,arm).distanceTo(pole),0);
    if(!i) y0=tip.dot(up);
    else assert.ok(tip.dot(up)>last);
    last=tip.dot(up);
    near(last-y0,raise+position('facet').dot(up));
    film.sync();
    const actual=obj('elevator-tip');
    same(actual.matrixWorld,film.proxy.get(actual).matrixWorld);
  }
  near(last-y0,raise);
  step(9,1);
  assert.equal(jack.visible,false);
});

test('traction holds on the mobile tuberosity while the other two components have separate poses',()=>{
  const clamp=obj('heel-forceps');
  step(10,.255);
  const m=relative(part('tuber'),clamp);
  for(const f of [.362,.52,.69,.787,.82]) {
    step(10,f);
    same(relative(part('tuber'),clamp),m);
    same(part('facet').matrixWorld,neutral);
    assert.ok(part('wall').quaternion.angleTo(new T.Quaternion())>.5);
  }
  same(part('tuber').matrixWorld,neutral);
  step(10,1);
  assert.ok(!clamp.visible);
});

test('show only existing routes in the orientation shot and retain a fitted support source',()=>{
  assert.equal(fx.correctSupport,true);
  const list=['NRSU','NRLA','NRLD','TNPL','TNPB'];
  step(2,.52);
  for(const id of list) {
    assert.ok(obj(id).visible);
    assert.deepEqual(obj(id).geometry.attributes.position.array,sources.get(id).attributes.position.array);
  }
  step(6,.7);
  for(const id of list) assert.ok(!obj(id).visible);
  step(22,.6);
  assert.ok(obj('UM67').visible);
  assert.equal(fx.parts.filter(k=>k.startsWith('PH')).length,14);
  step(1,.75);
  assert.ok(obj('UM2').visible && obj('UM2').material.opacity>0 && obj('UM2').material.opacity<.2);
  step(18,.21);
  assert.match(step(18,.21).tools,/拔出/);
  assert.ok(!obj('UM67').visible);
});

test('hold the ankle, midfoot and toes at both ends of the seek bar',()=>{
  for (const [n,t] of [[22,1],[1,0],[22,.999],[1,.002]]) {
    step(n,t);
    for (const id of ['UM2','UM3','UM36','MT1','PH13','PH53']) {
      assert.equal(obj(id).visible,true);
      near(obj(id).material.opacity,.78);
    }
    assert.equal(obj('UM67').visible,n===22);
  }
});

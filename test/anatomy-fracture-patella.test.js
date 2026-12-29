import assert from 'node:assert/strict';
import {test} from 'node:test';
import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import * as T from 'three';
import {loadSources} from '../scripts/anatomy/fractures/sources.mjs';
import {fractureRig} from '../js/anatomy-fracture-rig.mjs';

const board=JSON.parse(readFileSync(new URL('../content/anatomy/fractures/fx-patella-tension-band.json',import.meta.url)));
const {fx,shots}=board;
const {sources}=await loadSources(fileURLToPath(new URL('../',import.meta.url)));
const rig=fractureRig(board,sources);
const part=id=>rig.nodes.get(id).group;
const obj=name=>rig.scene.getObjectByName(name);
const step=(n,t)=>rig.pose(shots[n-1],t);
const state=(n,t)=>step(n,t).labels.map(v=>v[0]);
const same=(a,b)=>assert.ok(a.elements.every((v,i)=>Math.abs(v-b.elements[i])<1e-7));
const gap=()=>part('upper').position.y-part('lower').position.y;

test('joint finish stays on both UM4 fragments and follows the UM6 cartilage footprint',()=>{
  assert.equal(fx.cuts[0].source,'UM4');
  assert.equal(fx.exam.art.source,'UM6');
  assert.ok(!fx.bones.some(b=>b.source==='UM6'));
  for(const [id,count] of [['upper',3378],['lower',2575]]) {
    const cortex=obj(id+'-cortex');
    const {position,jointZone}=cortex.geometry.attributes;
    assert.equal(jointZone.count,position.count);
    assert.equal(jointZone.array.reduce((a,v)=>a+v,0),count);
    assert.ok(position.count>count*2);
    assert.equal(cortex.material.clearcoat,.4);
  }
});

test('right extensor chain separates with the two poles and retains a real attachment at either end',()=>{
  assert.deepEqual(state(1,1),['股四头肌腱','髌骨','髌韧带']);
  assert.equal(part('quadriceps').parent,part('upper'));
  assert.equal(part('patellar-ligament').parent,part('lower'));
  const center=new T.Vector3(...fx.cuts[0].at);
  const distance=()=>center.clone().applyMatrix4(part('upper').matrixWorld)
    .distanceTo(center.clone().applyMatrix4(part('lower').matrixWorld));
  assert.ok(distance()>10);
  step(1,0);
  assert.ok(distance()<1e-6);
});

test('suction reaches the small clot before it recedes and the ball probe takes its place only after withdrawal',()=>{
  const nozzle=obj('patella-aspirator'),ball=obj('patella-examiner'),clot=obj('clot-upper');
  step(8,.09);
  assert.ok(nozzle.visible && !ball.visible && clot.visible);
  assert.ok(nozzle.position.z>fx.exam.front[2]+20);
  step(8,.245);
  assert.ok(nozzle.position.distanceTo(new T.Vector3(...fx.exam.front))<1e-5);
  assert.ok(clot.visible);
  step(8,.45);
  assert.ok(nozzle.visible && !ball.visible && !clot.visible);
  assert.ok(state(8,.78).includes('探针球头'));
  assert.ok(!nozzle.visible && ball.visible && !clot.visible);
  assert.equal(ball.position.z,fx.exam.rear[2]);
  step(10,.31);
  const first=ball.position.clone();
  step(10,.765);
  assert.ok(first.y-ball.position.y>5);
  assert.ok(ball.position.z<fx.exam.mark[2]);
  step(8,.24);
  assert.ok(nozzle.visible && !ball.visible && clot.visible);
});

test('reduction leaves a small residual gap until tightening instead of closing early on a seek',()=>{
  const values=[.435,.61,.73,.85,.926].map(f=>{step(9,f);return gap();});
  assert.ok(values.every((v,i)=>!i || v<values[i-1]));
  for(const i of [15,10,14,12]) {
    step(i,.22);
    assert.ok(Math.abs(gap()-1.3)<1e-6);
  }
  step(15,.52);
  assert.ok(gap()>.5 && gap()<.8);
  step(15,.82);
  assert.ok(Math.abs(gap())<1e-6);
});

test('flexion keeps both poles and fixation in one rigid frame while the tibia and fibula rotate together',()=>{
  for(const [n,t] of [[22,.57],[18,.53]]) {
    step(n,t);
    const patella=part('patellar-unit').matrixWorld;
    for(const item of ['upper','lower','patella-pins','patella-tension-band']) same(patella,obj(item).matrixWorld);
    same(part('tibia').matrixWorld,part('fibula').matrixWorld);
    same(part('femur').matrixWorld,new T.Matrix4());
    assert.ok(part('tibia').matrixWorld.elements[6]>patella.elements[6]);
    assert.ok(patella.elements[6]>.1);
    step(n,1);
    same(part('tibia').matrixWorld,new T.Matrix4());
    same(part('upper').matrixWorld,new T.Matrix4());
  }
});

test('patellar exposure and repair use their own labels without inventing a retinaculum',()=>{
  assert.ok(state(6,.69).includes('髌前纤维层'));
  assert.ok(state(7,.87).includes('髌旁深面'));
  assert.ok(state(19,.65).includes('髌旁囊缝合'));
  assert.match(shots[18].caption,/支持带/);
  assert.ok(fx.window.patellar);
  assert.ok(!fx.bones.some(b=>b.type==='muscle'));
});

import assert from 'node:assert/strict';
import {test} from 'node:test';
import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import * as T from 'three';
import {loadSources} from '../scripts/anatomy/fractures/sources.mjs';
import {fractureRig} from '../js/anatomy-fracture-rig.mjs';
import {compressionProgress} from '../js/anatomy-fracture-plate.mjs';
import {shotFrame} from '../js/anatomy-fracture-stage.mjs';

const board=JSON.parse(readFileSync(new URL('../content/anatomy/fractures/fx-forearm-both-bone-plate.json',import.meta.url)));
const {fx,shots}=board;
const {sources}=await loadSources(fileURLToPath(new URL('../',import.meta.url)));
const rig=fractureRig(board,sources);
const part=name=>rig.nodes.get(name).group;
const step=(key,t)=>rig.pose(shots.find(s=>s.key===key || s.stage===key),t);
const obj=name=>rig.scene.getObjectByName(name);
const point=xyz=>new T.Vector3(...xyz);
const position=name=>new T.Vector3().setFromMatrixPosition(part(name).matrixWorld);
const inView=name=>{
  for(let n=obj(name);n;n=n.parent) if(!n.visible) return false;
  return Boolean(obj(name));
};
const screws=k=>[1,2,3,4].filter(i=>inView(k+'-plate-screw-'+i));

test('keep the first two ulna screws and its wire during radius work, even on a reverse seek',()=>{
  for(const key of ['final','break','rHole3','uHole3','rAccess','rAlign','rPlate','rHole1','rHole2']) {
    step(key,.74);
    if(key==='break') {
      assert.deepEqual(screws('u'),[]);
      assert.deepEqual(screws('r'),[]);
    } else if(key.startsWith('r')) {
      assert.deepEqual(screws('u'),[1,2]);
      assert.ok(inView('u-plate-temp'));
    }
  }
  for(const key of ['locked','final','confirm']) {
    step(key,.3);
    for(const k of ['r','u']) {
      assert.deepEqual(screws(k),[1,2,3,4]);
      assert.equal(inView(k+'-plate-temp'),false);
    }
  }
});

test('each eccentric hole takes up exactly the remaining gap with its own distal segment',()=>{
  for(const {prefix:k,slide} of fx.plates) {
    const stage=k+'Hole1';
    let prev=Infinity;
    for(let j=0;j<=100;j++) {
      const t=j/100;
      step(stage,t);
      const p=position(k+'Dist'),delta=point(slide).multiplyScalar(1-compressionProgress(1,t));
      assert.ok(p.distanceTo(delta)<1e-8);
      assert.ok(p.length()<=prev+1e-8);
      prev=p.length();
      assert.ok(position(k+'Prox').length()<1e-8);
      if(k==='r') assert.ok(position('carpus').distanceTo(p)<1e-8);
    }
  }
});

test('turn the radius, its implant and the wrist about one fixed line while preserving the ulnar side',()=>{
  const {pivot,axis}=fx.turn;
  const onAxis=[point(pivot),point(pivot).addScaledVector(point(axis),216)];
  let moved=false;
  for(let i=0;i<=100;i++) {
    step('final',i/100);
    const frame=part('rProx').matrixWorld;
    for(const p of onAxis) assert.ok(p.distanceTo(p.clone().applyMatrix4(frame))<1e-8);
    for(const m of [part('rDist'),part('carpus'),obj('r-anatomic-plate-system')]) {
      assert.ok(m.matrixWorld.equals(frame));
    }
    for(const m of [part('uProx'),part('uDist'),part('humerus'),obj('u-anatomic-plate-system')]) {
      assert.ok(m.matrixWorld.equals(new T.Matrix4()));
    }
    if(!frame.equals(new T.Matrix4())) moved=true;
  }
  assert.ok(moved);
  assert.ok(position('rDist').length()<1e-7);
});

test('radial bow uses the actual separate cortices, no synthetic interosseous tissue',()=>{
  step('break',0);
  const {contour,contrast}=shots.find(s=>s.stage==='rAlign');
  assert.ok(contrast);
  assert.deepEqual(contour.map(v=>v[0]),['rProx','rDist']);
  for(const [k,samples] of contour) {
    const mesh=obj(k+'-cortex');
    for(const xyz of samples) {
      const p=point(xyz),d=point([1,0,0]);
      const hit=new T.Raycaster(p.clone().addScaledVector(d,-8),d).intersectObject(mesh)[0];
      assert.ok(hit && p.distanceTo(hit.point)<.02);
    }
  }
  assert.equal(fx.skeletal,true);
  assert.deepEqual(fx.bones.map(b=>b.id),['humerus','carpus']);
});

test('paired plate cameras stay continuous at boundaries and exchanges of instruments',()=>{
  let end;
  for(const [i,s] of shots.entries()) {
    const frame=t=>shotFrame(shots,i,t,rig.pose(s,t));
    if(end) assert.ok(frame(0).every((v,j)=>Math.abs(v-end[j])<1e-6));
    if(s.stage.endsWith('Hole')) {
      for(const u of [.08,.18,.43,.61,.7,.88,.91]) {
        const t=s.index===3?.08+.92*u:u;
        const a=frame(t-1e-6),b=frame(t+1e-6);
        assert.ok(a.every((v,j)=>Math.abs(v-b[j])<.002));
      }
    }
    end=frame(1);
  }
});

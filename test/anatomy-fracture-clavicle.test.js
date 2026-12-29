import assert from 'node:assert/strict';
import {test} from 'node:test';
import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import * as T from 'three';
import {loadSources} from '../scripts/anatomy/fractures/sources.mjs';
import {fractureRig} from '../js/anatomy-fracture-rig.mjs';
import {shotFrame} from '../js/anatomy-fracture-stage.mjs';

const board=JSON.parse(readFileSync(new URL('../content/anatomy/fractures/fx-clavicle-plate.json',import.meta.url)));
const {fx,shots}=board;
const {sources}=await loadSources(fileURLToPath(new URL('../',import.meta.url)));
const rig=fractureRig(board,new Map(fx.parts.map(id=>[id,sources.get(id)])));
const step=(stage,t)=>rig.pose(shots.find(s=>s.stage===stage),t);
const node=name=>rig.nodes.get(name).group;
const point=xyz=>new T.Vector3(...xyz);
const mark=([id,at])=>point(at).applyMatrix4(node(id).matrixWorld);
const distance=()=>{
  const [p,q]=shots.find(s=>s.stage==='traction').spanGuide.points.map(mark);
  return p.distanceTo(q);
};

test('shortening and restored length follow the same bony landmarks, without moving the acromial articulation apart',()=>{
  step('break',0);
  const rest=distance();
  step('break',1);
  assert.ok(distance()<rest);
  for(const s of shots) {
    rig.pose(s,.61);
    for(const id of ['scapula','humerus'])assert.ok(node(id).matrixWorld.equals(node('lateral').matrixWorld));
  }
  step('align',1);
  assert.ok(Math.abs(distance()-rest)<1e-7);
  assert.ok(!node('medial').matrixWorld.equals(node('wedge').matrixWorld));
  step('wedge',1);
  assert.ok(node('medial').matrixWorld.equals(node('wedge').matrixWorld));
});

test('deep warning follows each inferior cortex sample independently and never supplies a soft tissue mesh',()=>{
  step('break',0);
  const paths=shots.find(s=>s.stage==='danger').deepMargin;
  assert.deepEqual(paths.map(([id])=>id),['lateral','medial']);
  for(const [id,points] of paths){
    const mesh=node(id).getObjectByName(id+'-cortex');
    for(const a of points) {
      const ray=new T.Raycaster(point(a).add(new T.Vector3(0,-70,0)),new T.Vector3(0,1,0));
      const hit=ray.intersectObject(mesh)[0];
      assert.ok(hit && hit.point.distanceTo(point(a))<.01);
    }
  }
  assert.equal(fx.skeletal,true);
  assert.ok(fx.bones.every(b=>['scapula','humerus'].includes(b.id)));
});

test('superior gauge framing stays continuous at each tool change and all lanes show the inferior cortex',()=>{
  const holes=shots.filter(s=>s.stage==='plateHole');
  assert.equal(holes.length,6);
  for(const s of holes){
    const frame=t=>shotFrame(shots,shots.indexOf(s),t,rig.pose(s,t));
    const time=t=>s.index===5?.08+.92*t:t;
    for(const t of [.18,.43,.61,.91]){
      const a=frame(time(t)-1e-6),b=frame(time(t)+1e-6);
      assert.ok(a.every((x,i)=>Math.abs(x-b[i])<.001));
    }
    for (const t of [.31,.79]) {
      const x=rig.pose(s,time(t));
      assert.ok(x.labels.some(([label])=>label==='下方皮质'));
      assert.ok(x.labels.length<=3);
    }
    assert.ok(frame(.5)[1]>s.camera[1]);
  }
});

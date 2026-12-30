import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import * as T from 'three';
import {fractureRig} from '../js/anatomy-fracture-rig.mjs';
import {loadSources} from '../scripts/anatomy/fractures/sources.mjs';

const board=JSON.parse(readFileSync(new URL('../content/anatomy/fractures/fx-proximal-humerus-plate.json',import.meta.url)));
const {fx,shots}=board;
const {sources}=await loadSources(fileURLToPath(new URL('../',import.meta.url)));
const rig=fractureRig(board,new Map(fx.parts.map(id=>[id,sources.get(id)])));
const matrix=id=>rig.nodes.get(id).group.matrixWorld.clone();
function parts(i,t) {
  rig.pose(shots[i-1],t);
  const visible=new Map();
  rig.scene.traverseVisible(m=>{
    if(m.isMesh && m.userData.partOf) visible.set(m.userData.partOf,m.matrixWorld.toArray());
  });
  return visible;
}
const mounted=map=>[...map.keys()].filter(k=>k.startsWith('plate-screw-')).sort();

test('one humerus has three independent islands, two distinct wound beds and staged reduction',()=>{
  parts(1,0);
  const rest=['shaft','head','tuberosity'].map(matrix);
  const original=rig.nodes.get('head').group;
  assert.equal(original.children.filter(m=>m.name==='head-cortex').length,1);
  assert.ok(original.getObjectByName('head-to-tuberosity-bed'));
  assert.ok(original.getObjectByName('head-bed'));
  assert.equal(rig.fragments.length,2);
  for(const {cut} of rig.fragments) assert.equal(cut.loops.length,1);
  parts(1,1);
  const displaced=matrix('tuberosity');
  assert.ok(!displaced.equals(rest[2]));
  parts(6,1);
  assert.ok(matrix('shaft').equals(rest[0]) && matrix('head').equals(rest[1]));
  assert.ok(matrix('tuberosity').equals(displaced));
  parts(8,1);
  assert.ok(matrix('tuberosity').equals(rest[2]));
  parts(21,.58);
  assert.ok(matrix('head').equals(rest[1]) && matrix('tuberosity').equals(rest[2]));
});

test('lever turns around a fixed lip on the moving head, retreats and replays without stale transforms',()=>{
  assert.equal(parts(4,1).has('shoulder-lever'),false);
  const sample=f=>{
    const seen=parts(5,f);
    assert.ok(seen.has('shoulder-lever'));
    const m=matrix('head'),object=rig.scene.getObjectByName('shoulder-lever');
    const tip=new T.Vector3().setFromMatrixPosition(object.matrixWorld);
    const contact=new T.Vector3(...fx.lever.point).applyMatrix4(m);
    assert.ok(tip.distanceTo(contact)<1e-7);
    return {pose:object.matrixWorld.clone(),head:m};
  };
  const a=sample(.34),b=sample(.78);
  assert.ok(!a.head.equals(b.head));
  assert.ok(!a.pose.equals(b.pose));
  assert.equal(parts(6,0).has('shoulder-lever'),false);
  assert.ok(sample(.34).pose.equals(a.pose));
});

test('tying the two eyelets retains four proximal screws and both wires without premature shaft locking',()=>{
  const prior=parts(14,1);
  for(const t of [0,.25,.66,1,.23]) {
    const v=parts(15,t);
    assert.deepEqual(mounted(v),[1,2,3,4].map(i=>'plate-screw-'+i));
    for(const key of ['plate-body','plate-temp','temporary-wire',...mounted(v)]) {
      assert.ok(v.has(key),key);
      assert.deepEqual(v.get(key),prior.get(key));
    }
    assert.ok(v.has('suture-thread') && !v.has('suture-pass-needle'));
  }
  assert.equal(mounted(parts(16,1)).length,5);
  assert.equal(mounted(parts(18,1)).length,7);
  const final=parts(22,1);
  assert.equal(mounted(final).length,7);
  assert.ok(final.has('suture-thread') && !final.has('plate-temp') && !final.has('temporary-wire'));
  assert.equal(mounted(parts(15,.5)).length,4);
  assert.ok(parts(7,.45).has('suture-pass-needle'));
  assert.deepEqual(parts(22,1),final);
});

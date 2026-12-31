import test from 'node:test';
import assert from 'node:assert/strict';
import * as T from 'three';
import {reductionClamp} from '../js/anatomy-fracture-clamp.mjs';
import {projectionAxis} from '../js/anatomy-fracture-film.mjs';
import {actionClock,rigidMotion} from '../js/anatomy-fracture-rig.mjs';

const spec={
  id:'forceps',name:'尖头复位钳',anchor:'distal',stage:'reduce',
  across:[1,0,0],approach:[0,-.54,1],center:[-50,-152,0],halfWidth:11,
  interval:[.448,.605,.685,.804,.872,.984]
};

test('reduction forceps are hinged, reach the configured moving contacts and release reversibly',()=>{
  const g=new T.Group();
  const pose=reductionClamp(g,spec);
  const tool=g.getObjectByName(spec.id);
  const shot={stage:'reduce'};
  g.rotation.set(.1,-.3,.5);
  g.position.set(4,3,2);
  function tips(f,phase=shot) {
    const info={labels:[]};
    pose(phase,f,info);
    g.updateMatrixWorld(true);
    const positions=['L','R'].map(s=>{
      const m=g.getObjectByName('forceps-tip-'+s);
      assert.equal(m.userData.partOf,spec.id);
      return m.getWorldPosition(new T.Vector3());
    });
    if (tool.visible) assert.equal(info.labels[0][4],'distal');
    return positions;
  }
  const parts=tips(.735);
  for (const [i,p] of parts.entries()) {
    const target=new T.Vector3(...spec.center);
    target.x+=spec.halfWidth*(2*i-1);
    assert.ok(g.localToWorld(target).distanceTo(p)<1e-9);
  }
  const open=tips(.87);
  assert.ok(open[0].distanceTo(open[1])>parts[0].distanceTo(parts[1])+9);
  tips(.735,{stage:'locked'});
  assert.equal(tool.visible,false);
  assert.deepEqual(tips(.735),parts);
  tips(.2);
  assert.equal(tool.visible,false);
});

test('a real projection rotates into the bore axis before guide entry and can be scrubbed',()=>{
  const view={axis:[-1,-.007,0],approach:[-.78,.12,.61],align:[.02,.29]};
  const target=new T.Vector3(...view.axis).normalize();
  let previous=0;
  for (let i=0;i<=200;i++) {
    const axis=projectionAxis(view,i/200);
    const dot=axis.dot(target);
    assert.ok(Math.abs(axis.length()-1)<1e-12);
    assert.ok(dot>=previous-1e-12);
    if (i>=58) assert.ok(1-dot<1e-12);
    previous=dot;
  }
  assert.ok(projectionAxis(view,.07).dot(target)<.9);
  assert.deepEqual(projectionAxis({axis:[0,0,1]},0).toArray(),[0,0,1]);
});

test('loaded fragment keys move about the intended pivot and settle at the source position',()=>{
  const g=new T.Group();
  const clock=actionClock([{stage:'show',seconds:4},{stage:'reduce',seconds:5}]);
  const pivot=[-7,-4,2], p=new T.Vector3(...pivot),zero=[0,0,0];
  const motion=rigidMotion(g,{pivot,keys:[[0,zero,zero],[3,[-3,2,4],[8,20,12]],
    ['reduce:0.75',[.28,0,0],zero],['reduce:0.95',zero,zero]]},clock);
  motion(3);
  assert.ok(g.localToWorld(p.clone()).distanceTo(p.clone().add(new T.Vector3(-3,2,4)))<1e-9);
  motion(9);
  assert.ok(g.localToWorld(p.clone()).distanceTo(p)<1e-9);
  motion(7.75);
  assert.ok(Math.abs(g.position.x-.28)<1e-9);
});

import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {test} from 'node:test';
import {fileURLToPath} from 'node:url';
import * as T from 'three';
import {sideSurface} from '../js/anatomy-fracture-bone.mjs';
import {filmLandmarks} from '../js/anatomy-fracture-film.mjs';
import {fractureRig} from '../js/anatomy-fracture-rig.mjs';
import {loadSources} from '../scripts/anatomy/fractures/sources.mjs';

const board=JSON.parse(readFileSync(new URL('../content/anatomy/fractures/fx-distal-radius-plate.json',import.meta.url)));
const {fx,shots}=board;
const {sources}=await loadSources(fileURLToPath(new URL('../',import.meta.url)));
const point=a=>new T.Vector3(...a);
const order=(g,select=()=>true)=>Array.from(g.index.array).filter(i=>select(g.attributes.position.getX(i)))
  .map(i=>new T.Vector3().fromBufferAttribute(g.attributes.position,i).toArray());

test('paired surfaces retain the original right hand, winding, coordinates and source',()=>{
  for (const b of fx.bones.filter(b=>b.side)) {
    const original=sources.get(b.source),all=order(original);
    const right=sideSurface(original,'right'),left=sideSurface(original,'left');
    assert.deepEqual(order(right),order(original,x=>x<0));
    assert.deepEqual(order(left),order(original,x=>x>0));
    assert.equal(right.index.count+left.index.count,all.length);
    assert.deepEqual(order(original),all);
  }
  const crossed=new T.BufferGeometry();
  crossed.setAttribute('position',new T.Float32BufferAttribute([-1,0,0,1,1,0,1,-1,0],3));
  crossed.setIndex([0,1,2]);
  assert.throws(()=>sideSurface(crossed,'right'),/midline/);
});

test('the hand follows the distal rigid body through displacement, traction, correction and reverse seeking',()=>{
  const rig=fractureRig(board,new Map(fx.parts.map(id=>[id,sources.get(id)])));
  const pose=(i,f)=>{
    rig.pose(shots[i-1],f);
    const m=id=>rig.nodes.get(id).group.matrixWorld;
    for (const id of ['carpus','metacarpals','digits']) assert.ok(m(id).equals(m('distal')));
    return m('distal').clone();
  };
  const first=pose(1,0),injured=pose(1,1),pulled=pose(5,.73);
  assert.ok(!injured.equals(first) && !injured.equals(pulled));
  assert.ok(!pose(6,.74).equals(pulled));
  assert.ok(pose(7,1).equals(first) && pose(21,1).equals(first));
  assert.ok(pose(5,.73).equals(pulled));
});

test('both wrist guides use the current projection, with a perpendicular baseline and no overlay on final check',()=>{
  const {lines,check}=fx.projections.regions;
  assert.ok(!check.views?.some(v=>v.guide));
  assert.equal(filmLandmarks(null,null,130),undefined);
  for (const view of lines.views) {
    const r=lines.span/2,focus=point(lines.focus);
    const camera=new T.OrthographicCamera(-r,r,r,-r,1,4800);
    camera.position.copy(point(view.axis).normalize().multiplyScalar(1600).add(focus));
    camera.up.copy(point(view.up));
    camera.lookAt(focus);
    camera.updateMatrixWorld();
    for (const diameter of [129,391]) {
      const marks=filmLandmarks(camera,view.guide,diameter);
      assert.equal(marks.length,3);
      const direction=([a,b])=>new T.Vector2(...a).sub(new T.Vector2(...b)).normalize();
      assert.ok(Math.abs(direction(marks[0]).dot(direction(marks[1])))<1e-8);
      const project=xyz=>{
        const p=point(xyz).project(camera);
        return [p.x*diameter/2,-p.y*diameter/2];
      };
      assert.deepEqual(marks[2],view.guide.rim.map(project).reverse());
      assert.ok(marks.flat().every(p=>Math.hypot(...p)<diameter*.48));
    }
  }
});

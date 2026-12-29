import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,existsSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
import * as T from 'three';
import {loadSources} from '../scripts/anatomy/fractures/sources.mjs';
import {fractureRig} from '../js/anatomy-fracture-rig.mjs';

const path=new URL('../content/anatomy/fractures/fx-tibial-plateau-plate.json',import.meta.url);
const point=x=>new T.Vector3(...x);
const digest=mesh=>createHash('sha256').update(mesh.geometry.attributes.position.array).digest('hex');
const near=(a,b,tol=.0001)=>assert.ok(Math.abs(a-b)<tol,`${a} differs from ${b}`);

test('the depressed segment has a separate socket, displaced rigidly before elevation',{skip:!existsSync(path)},async t=>{
  const board=JSON.parse(readFileSync(path,'utf8'));
  const {sources}=await loadSources(fileURLToPath(new URL('../',import.meta.url)));
  const rig=fractureRig(board,new Map(board.fx.parts.map(id=>[id,sources.get(id)])));
  const get=id=>rig.scene.getObjectByName(id);
  const stage=(name,f=0)=>rig.pose(board.shots.find(s=>s.stage===name),f);
  const spec=board.fx.elevation;
  const bed=get('bed-cortex'),axis=point(spec.port.out).normalize(),at=point(spec.port.at);
  const geometry=digest(bed);
  await t.test('the portal admits the tip through both cortex and cancellous floor, with a solid rim',()=>{
    stage('elevate',.17);
    const layers=['tibia-cortex','tibia-to-bed-rim','tibia-to-bed-bed'].map(get);
    const copies=layers.map(m=>{
      const check=new T.Mesh(m.geometry,new T.MeshBasicMaterial({side:T.DoubleSide}));
      check.matrix.copy(m.matrixWorld);
      check.matrixAutoUpdate=false;
      check.updateMatrixWorld();
      return check;
    });
    const hits=(u,v)=>{
      const a=point(spec.port.across);
      const b=axis.clone().cross(a);
      const start=at.clone().addScaledVector(axis,65).addScaledVector(a,u).addScaledVector(b,v);
      return new T.Raycaster(start,axis.clone().negate(),0,63.6).intersectObjects(copies,false);
    };
    assert.equal(hits(0,0).length,0);
    for (let i=0;i<20;i++) {
      const alpha=.1*Math.PI*i;
      assert.equal(hits(1.32*Math.cos(alpha),1.32*Math.sin(alpha)).length,0);
    }
    for (const u of [-2.1,2.1]) {
      const crossed=hits(u,0).map(hit=>copies.indexOf(hit.object));
      assert.ok(crossed.includes(0) && crossed.includes(2));
    }
  });
  await t.test('elevator rises with the rigid articular patch and retains the original cortex',()=>{
    for (const f of [.265,.34,.47,.66,.753]) {
      stage('elevate',f);
      const tip=get('elevator-tip').getWorldPosition(new T.Vector3());
      const surface=bed.getWorldPosition(new T.Vector3());
      near(tip.y-at.y,surface.y);
      assert.ok(surface.y>=-spec.travel-.0001 && surface.y<=.0001);
      assert.equal(digest(bed),geometry);
    }
    near(get('bed').position.y,0);
    assert.ok(bed.geometry.attributes.jointZone.array.some(n=>n>0));
  });
  await t.test('graft reverses, pin holds during reduction and leaves at first plate hole',()=>{
    stage('graft',.59);
    const middle=digest(get('graft-bed'));
    stage('reduce',.4);
    const retained=digest(get('graft-bed'));
    assert.notEqual(middle,retained);
    assert.equal(get('reduction-pin').visible,true);
    near(get('reduction-pin').position.x,spec.wire.origin[0]+spec.wire.depth);
    assert.ok(get('split').position.x<0);
    stage('plateHole',.87);
    assert.equal(get('reduction-pin').visible,true);
    stage('plateHole',1);
    assert.equal(get('reduction-pin').visible,false);
    stage('locked',.5);
    near(get('split').position.x,0);
    assert.equal(digest(get('graft-bed')),retained);
    stage('graft',.59);
    assert.equal(digest(get('graft-bed')),middle);
    stage('elevate',0);
    near(get('bed').position.y,-spec.travel);
    assert.equal(get('graft').visible,false);
  });
});

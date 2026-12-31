import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {test} from 'node:test';
import {fileURLToPath} from 'node:url';
import * as T from 'three';
import {loadSources} from '../scripts/anatomy/fractures/sources.mjs';
import {calcanealFlap} from '../js/anatomy-fracture-flap.mjs';
import {fractureRig} from '../js/anatomy-fracture-rig.mjs';

const file=new URL('../content/anatomy/fractures/fx-calcaneus-plate.json',import.meta.url);
const board=JSON.parse(readFileSync(file,'utf8'));
const {root,update}=calcanealFlap(board.fx.window);
const V=(...a)=>new T.Vector3(...a);
const get=name=>root.getObjectByName(name);
const names=['skin','fat','fascia'],sheets=names.map(k=>get('flap-'+k));
const near=(a,b,tol=1e-5)=>assert.ok(Math.abs(a-b)<tol,a+' vs '+b);
function step(stage,t,lite=false) {
  const info=update(stage,t,lite);
  root.updateMatrixWorld(true);
  return info;
}
// The two independent margins have the same 97 sampled stations.
// The centre station is on the quarter-circle, with 20 rows on each face.
const vertex=(m,b,offset,column=25,attr='position')=>V().fromBufferAttribute(
  m.geometry.attributes[attr],(97*b+48+offset)*46+column);
const gap=(m,i)=>vertex(m,1,i).distanceTo(vertex(m,0,i));
const tool=get('window-scalpel');

test('手术刀转向圆角并逐层开出 L 形切缘，刀前的组织保持闭合',()=>{
  for (const [i,stage] of names.entries()) {
    step(stage,.17);
    near(tool.position.x,-10);
    assert.ok(tool.position.y>9);
    const info=step(stage,.5);
    near(tool.position.x,-5-5/Math.SQRT2);
    near(tool.position.y,tool.position.x);
    assert.ok(tool.visible);
    assert.equal(get('window-scalpel-blade').userData.contact,stage);
    near(V(...info.focus).distanceTo(tool.position),0,1e-12);
    for (const [j,m] of sheets.entries()) {
      assert.equal(m.userData.role,names[j]);
      assert.equal(m.userData.partOf,m.name);
      assert.equal(gap(m,-20)>1,j<=i);
      assert.equal(gap(m,0)>1,j<i);
      assert.equal(gap(m,20)>1,j<i);
    }
    step(stage,.83);
    near(tool.position.y,-10);
    assert.ok(tool.position.x>9);
    const [end,corner]=step(stage,.91).labels;
    assert.ok(end[1][0]>corner[1][0] && end[2]==='right' && corner[2]==='left');
    step(stage,1);
    assert.equal(tool.visible,false);
    assert.ok(gap(sheets[i],20)>1);
  }
});

test('三层保留厚度和固定侧，全厚皮瓣沿同一未切缘翻转再回覆',()=>{
  step('fascia',1);
  const before=sheets.map(m=>m.geometry.attributes.position.array.slice());
  const thickness=sheets.map(m=>vertex(m,1,0,20).distanceTo(vertex(m,1,0)));
  const hinge=sheets.map(m=>vertex(m,1,0,41));
  step('flap',1);
  for (const [i,m] of sheets.entries()) {
    const p=m.geometry.attributes.position;
    assert.ok(m.visible && m.material.opacity>.9);
    assert.equal(p.count,2*97*46);
    assert.equal(m.geometry.index.count,17280*3);
    assert.deepEqual(p.array.slice(0,p.array.length/2),before[i].slice(0,p.array.length/2));
    near(vertex(m,1,0,41).distanceTo(hinge[i]),0);
    near(vertex(m,1,0,20).distanceTo(vertex(m,1,0)),thickness[i],.01);
    assert.ok(vertex(m,1,0).z>3);
    assert.ok(vertex(m,1,0,25,'normal').z<-.3);
  }
  step('closeFlap',1);
  sheets.forEach((m,i)=>assert.deepEqual(m.geometry.attributes.position.array,before[i]));
});

test('牵开针从两侧先后到位，轴线的外包络始终与皮瓣分离',()=>{
  const pins=[get('flap-pin-1'),get('flap-pin-2')];
  step('flap',.60);
  assert.deepEqual(pins.map(p=>p.visible),[true,false]);
  const info=step('flap',1);
  assert.match(info.tools,/无接触/);
  const samples=[];
  // Sample the whole approach ray, enclosing the shaft, point and etched
  // rings between samples in spheres of radius hypot(.32, half-step).
  for (const pin of pins) {
    assert.ok(pin.visible);
    for (const m of pin.children) {
      assert.equal(m.userData.partOf,pin.name);
      const p=m.geometry.attributes.position;
      for (let i=0;i<p.count;i++) {
        assert.ok(Math.hypot(p.getX(i)*pin.scale.x,p.getY(i)*pin.scale.y)<.32);
      }
    }
    const dir=V(0,0,-1).applyQuaternion(pin.quaternion);
    for (let i=0;i<=28;i++) samples.push(pin.position.clone().addScaledVector(dir,.4*i));
  }
  const box=new T.Box3(),triangle=new T.Triangle(),nearby=V();
  for (const m of sheets) {
    const p=m.geometry.attributes.position,ix=m.geometry.index;
    for (let j=0;j<ix.count;j+=3) {
      const corners=[triangle.a,triangle.b,triangle.c];
      corners.forEach((v,k)=>v.fromBufferAttribute(p,ix.getX(j+k)));
      box.setFromPoints(corners);
      assert.ok(box.max.z<9);
      box.expandByScalar(.39);
      for (const v of samples) {
        if (!box.containsPoint(v)) continue;
        triangle.closestPointToPoint(v,nearby);
        assert.ok(v.distanceTo(nearby)>.39);
      }
    }
  }
  step('closeFlap',.30);
  assert.deepEqual(pins.map(p=>p.visible),[false,false]);
  assert.ok(vertex(sheets[0],1,0).z>3);
});

test('由深至浅分针缝合，两处筋膜闭合后皮下回拢，皮肤逐针落结',()=>{
  const [skin,fat,fascia]=sheets;
  const stitches=()=>root.children.filter(m=>m.visible && m.userData.role==='suture');
  step('closeDeep',.42);
  assert.equal(stitches().length,1);
  assert.ok(gap(fascia,20)<.01 && gap(fascia,-20)>1);
  step('closeDeep',.65);
  assert.equal(get('window-holder-needle').userData.contact,'fascia');
  step('closeDeep',.81);
  assert.ok(gap(fascia,0)<.01 && gap(fat,0)>1);
  step('closeDeep',1);
  assert.ok(gap(fat,0)<.01 && gap(skin,0)>1);
  for (const [i,t] of [.35,.64,.94].entries()) {
    step('closeSkin',t);
    assert.equal(stitches().length,3+i);
    assert.ok(gap(skin,[22,0,-22][i])<.01);
    if (i<2) assert.ok(gap(skin,-22)>1);
  }
  step('closeSkin',1);
  assert.equal(get('window-holder').visible,false);
  for (const m of stitches()) {
    assert.ok(m.geometry.attributes.position.array.every(Number.isFinite));
    assert.equal(m.userData.contact,m.name.split('-')[2]);
  }
});

test('切面下方是真实跟骨外侧壁，覆盖前可见已就位的钢板',async()=>{
  const {sources}=await loadSources(fileURLToPath(new URL('../',import.meta.url)));
  const {pose,scene}=fractureRig(board,sources);
  for (const [stage,t,pattern] of [['flap',1,/^wall-cortex/],['closeFlap',0,/^plate-body/]]) {
    const {field}=pose(board.shots.find(s=>s.stage===stage),t);
    const meshes=[];
    scene.traverseVisible(m=>{if (m.isMesh) meshes.push(m);});
    const dir=V(0,0,-1).transformDirection(field.matrixWorld);
    const probe=(x,y)=>{
      const from=V(x,y,22).applyMatrix4(field.matrixWorld);
      return new T.Raycaster(from,dir).intersectObjects(meshes,false)[0]?.object.name;
    };
    assert.ok([[-6,-6],[-5,-7],[-8,-3],[-9,-5],[-7,-3]].some(([x,y])=>pattern.test(probe(x,y))));
  }
});

test('倒拖和低负载材质始终使用同一套切面几何',()=>{
  for (const stage of [...names,'flap','closeFlap','closeDeep','closeSkin']) {
    const info=step(stage,.54);
    const shape=sheets.map(m=>m.geometry.attributes.position.array.slice());
    step('closeSkin',1);
    step('skin',0);
    assert.deepEqual(step(stage,.54,true),info);
    sheets.forEach((m,i)=>assert.deepEqual(m.geometry.attributes.position.array,shape[i]));
  }
  assert.throws(()=>update('wire',.5));
  assert.throws(()=>calcanealFlap({extent:12}));
});

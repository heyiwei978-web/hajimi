import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,readdirSync} from 'node:fs';
import * as T from 'three';
import {actionClock,rigidMotion} from '../js/anatomy-fracture-rig.mjs';
import {buildFragments,fractureSection} from '../js/anatomy-fracture-bone.mjs';
import {projectionSet} from '../js/anatomy-fracture-film.mjs';
import {shotFrame} from '../js/anatomy-fracture-stage.mjs';
import {validateBoard} from '../scripts/anatomy-fractures.mjs';

const path = new URL('../content/anatomy/fractures/',import.meta.url);
const data = name => JSON.parse(readFileSync(new URL(name,path),'utf8'));
const {items} = data('registry.json');

test('fracture library keeps stable order, scoped sources and explicit medical review',()=>{
  assert.equal(items.length,12);
  assert.equal(new Set(items.map(x=>x.id)).size,items.length);
  items.forEach((r,i)=>{
    assert.equal(r.queue,i+1);
    assert.match(r.id,/^fx-[a-z0-9-]+$/);
    assert.ok(r.zh && r.en && r.side && r.disease && r.region && r.parts.length);
    assert.equal(r.review,'pending');
    assert.equal(r.reviewCount,r.reviewItems.length);
    assert.ok(r.status!=='完成');
    if (r.pr) assert.match(r.pr,/^https:\/\/github\.com\/heyiwei978-web\/hajimi\/pull\/\d+$/);
  });
  const boards = readdirSync(path).filter(x=>x.startsWith('fx-') && x.endsWith('.json'));
  for (const name of boards) {
    const b = data(name);
    const r = items.find(x=>x.id===b.id);
    assert.equal(name,b.id+'.json');
    validateBoard(b,r);
    assert.throws(()=>validateBoard({...b,review:'approved'},r));
    assert.throws(()=>validateBoard(b,{...r,duration:0}));
    assert.throws(()=>validateBoard(b,{...r,reviewCount:0}));
    assert.throws(()=>validateBoard(b,{...r,dependency:'结构缺失',dataset:'unavailable'}));
    if (r.dependency!=='结构齐全') assert.ok(b.fx.skeletal);
    for (const [i,s] of b.shots.entries()) {
      let last;
      let silent=0;
      for (let n=0;n<=60;n++) {
        const frame=shotFrame(b.shots,i,n/60,{});
        assert.ok(frame.every(Number.isFinite));
        if (last && frame.every((x,k)=>Math.abs(x-last[k])<1e-8)) silent+=s.seconds/60;
        else silent=0;
        assert.ok(silent<.8,'static authored camera in '+b.id+' #'+(i+1));
        last=frame;
      }
      assert.deepEqual(last.map(v=>+v.toFixed(5)),s.to);
      if (i && Boolean(s.window)===Boolean(b.shots[i-1].window)) {
        assert.deepEqual(shotFrame(b.shots,i,0,{}),b.shots[i-1].to);
      }
    }
  }
});

test('triangle clipping preserves the source and makes complementary irregular lips and two textures',()=>{
  const bone = new T.SphereGeometry(31,52,34);
  const before = bone.attributes.position.array.slice();
  const spec = {source:'sample',normal:[.19,1,.27],up:[0,0,1],at:[0,2,0],ids:['a','b'],margin:0};
  const root = new T.Scene();
  const {cut,groups,surfaces,ink} = buildFragments(root,bone,spec);
  assert.deepEqual(before,bone.attributes.position.array);
  assert.equal(cut.loops.length,1);
  const signed = cut.loops[0].map(p=>p.clone().sub(cut.at).dot(cut.n));
  assert.ok(signed.length>24 && Math.max(...signed)-Math.min(...signed)>.15);
  assert.equal(groups.length,2);
  assert.equal(surfaces.length,6);
  assert.equal(ink.length,2);
  for (const i of [1,2]) {
    const a=surfaces[i].geometry, b=surfaces[i+3].geometry;
    assert.deepEqual(a.attributes.position.array,b.attributes.position.array);
    for (let j=0;j<a.index.count;j+=3) {
      assert.equal(a.index.getX(j),b.index.getX(j+1));
      assert.equal(a.index.getX(j+1),b.index.getX(j));
      assert.equal(a.index.getX(j+2),b.index.getX(j+2));
    }
  }
  assert.ok(surfaces[2].material.roughness>surfaces[1].material.roughness);
  assert.throws(()=>fractureSection(bone,{...spec,up:spec.normal}));
});

test('absolute reduction follows the pivot, locks, and seeks in either direction',()=>{
  const shots=[{stage:'break',seconds:4},{stage:'reduce',seconds:5}];
  const clock=actionClock(shots);
  const obj=new T.Group();
  const pivot=[-14,7,8];
  const move=rigidMotion(obj,{pivot,keys:[[0,[0,0,0],[0,0,0]],
    ['break:0.6',[7,4,0],[44,0,0]],['reduce:0.8',[0,0,0],[0,0,0]]]},clock);
  assert.equal(clock.end,9);
  assert.equal(clock.time('reduce:0.8'),8);
  assert.throws(()=>clock.time('unknown'));
  move(2.4);
  const at = obj.localToWorld(new T.Vector3(...pivot));
  assert.ok(at.distanceTo(new T.Vector3(-7,11,8))<1e-8);
  move(5);
  obj.updateMatrix();
  const frame=obj.matrix.clone();
  move(9);
  obj.updateMatrix();
  assert.ok(obj.matrix.equals(new T.Matrix4()));
  move(5);
  obj.updateMatrix();
  assert.ok(obj.matrix.equals(frame));
});

test('orthographic projections reuse current world matrices and omit hidden instruments',()=>{
  const root = new T.Scene(),driver = new T.Group();
  const geo = new T.SphereGeometry(5,8,8);
  const mesh=new T.Mesh(geo);
  mesh.userData={role:'implant',xray:true};
  root.add(driver);
  driver.add(mesh);
  const {scene,proxy,sync}=projectionSet(root,[{source:'skin',geometry:geo,driver}]);
  for (const angle of [.9,0,1.7]) {
    driver.position.set(20,40,10);
    driver.rotation.y=angle;
    mesh.rotation.z=-angle;
    mesh.position.z=5*angle;
    root.updateMatrixWorld(true);
    sync();
    scene.updateMatrixWorld(true);
    assert.equal(proxy.get(mesh).geometry,mesh.geometry);
    assert.ok(proxy.get(mesh).matrixWorld.equals(mesh.matrixWorld));
    assert.ok(scene.getObjectByName('skin').matrixWorld.equals(driver.matrixWorld));
    assert.ok(proxy.get(mesh).visible);
  }
  driver.visible=false;
  sync();
  assert.equal(proxy.get(mesh).visible,false);
});

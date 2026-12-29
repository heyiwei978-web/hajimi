import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import * as T from 'three';
import {loadSources,hash} from '../scripts/anatomy/fractures/sources.mjs';
import {plateFrame,plateClearance,lead} from '../js/anatomy-fracture-plating.mjs';
import {plateSystem} from '../js/anatomy-fracture-plate.mjs';
import {fractureRig} from '../js/anatomy-fracture-rig.mjs';

const file=new URL('../content/anatomy/fractures/fx-clavicle-plate.json',import.meta.url);
const board=JSON.parse(readFileSync(file,'utf8'));
const spec=board.fx.plate;
const {sources}=await loadSources(fileURLToPath(new URL('../',import.meta.url)));
const bone=sources.get('FMA13322'),original=hash(bone.attributes.position.array);
const {root,update}=plateSystem(spec,bone);
const {holes,z,scale}=plateFrame(spec);
const part=id=>root.getObjectByName('plate-'+id);
const plate=part('body-contoured');
const rig=fractureRig(board,sources);
const shot=stage=>board.shots.find(s=>s.stage===stage);
const vec=(...v)=>new T.Vector3(...v);
const near=(a,b,e=1e-5)=>assert.ok(Math.abs(a-b)<e,a+' vs '+b);
const ray=(m,p,d=z,limit=Infinity)=>new T.Raycaster(p,d,0,limit).intersectObject(m,false).map(h=>h.point);
const step=(index,t)=>update('plateHole',index===spec.temporary?.08+.92*t:t,{index});
const twoSided=new T.MeshBasicMaterial({side:T.DoubleSide});
const proxy=m=>{
  const copy=new T.Mesh(m.geometry,twoSided);
  copy.matrixWorld.copy(m.matrixWorld);
  return copy;
};

function intersections(g,box) {
  const {index,attributes:{position}}=g;
  const p=Array.from({length:position.count},(_,i)=>vec().fromBufferAttribute(position,i));
  const vertex=i=>p[index?index.getX(i):i];
  let count=0;
  for(let k=0;k<(index?.count??position.count);k+=3) {
    if(box.intersectsTriangle(new T.Triangle(vertex(k),vertex(k+1),vertex(k+2)))) count++;
  }
  return count;
}

test('锁骨上方随形板跨中段，肩峰侧与胸骨侧各三孔，板底贴合且孔壁闭合',t=>{
  assert.equal(spec.source,'FMA13322');
  assert.deepEqual(spec.axis,[0,-1,0]);
  assert.equal(holes.length,6);
  const g=plate.geometry;
  const report=plateClearance(spec,bone,g);
  assert.equal(report.intrusions,0);
  assert.ok(report.min>.06 && report.min<.15);
  assert.ok(g.userData.maxVertexGap<.45);
  assert.ok(g.userData.details.every(h=>h.innerMin>2.725));
  const edges=new Map();
  for(let i=0;i<g.index.count;i+=3) for(let j=0;j<3;j++) {
    const a=g.index.getX(i+j),b=g.index.getX(i+(j+1)%3);
    const key=Math.min(a,b)*g.attributes.position.count+Math.max(a,b);
    const pair=edges.get(key)||[0,0];
    pair[0]++;
    pair[1]+=a<b?1:-1;
    edges.set(key,pair);
  }
  assert.ok([...edges.values()].every(([n,d])=>n===2 && d===0));
  assert.equal(g.attributes.position.count-edges.size+g.index.count/3,2-2*holes.length);
  update('locked',1);
  const mounted=proxy(plate);
  for(const h of holes) for(let k=0;k<12;k++) {
    const d=vec(Math.cos(k*Math.PI/6),0,Math.sin(k*Math.PI/6));
    assert.equal(ray(mounted,h.at(-5).addScaledVector(d,2.08*scale)).length,0);
    assert.ok(ray(mounted,h.at(-5).addScaledVector(d,3.33*scale)).length>=2);
  }
  assert.equal(hash(bone.attributes.position.array),original);
  t.diagnostic(JSON.stringify(report));
});

test('复位后六条通道按最远导针深度和最大螺纹直径验算，避开下方皮质、楔块与断面',t=>{
  rig.pose(shot('locked'),1);
  const fragments=new Map();
  rig.scene.traverseVisible(m=>{
    if(m.isMesh && m.userData.role==='fragment') {
      fragments.set(m.name,m.geometry.clone().applyMatrix4(m.matrixWorld));
    }
  });
  for(const name of ['medial-cortex','lateral-cortex','wedge-cortex','wedge-bed','wedge-rim']) {
    const report=plateClearance(spec,fragments.get(name),plate.geometry);
    assert.equal(report.intrusions,0);
    assert.ok(report.min>.06);
  }
  const margins=[];
  for(const [i,h] of holes.entries()) {
    const name=(i<3?'lateral':'medial')+'-cortex';
    const hits=ray(new T.Mesh(fragments.get(name),twoSided),h.at(0));
    assert.equal(hits.length,2);
    const [entry,exit]=hits;
    const tip=h.at(h.length+1.5);
    const detail=plate.geometry.userData.details[i];
    near(h.at(detail.entry-h.start).distanceTo(entry),0);
    near(h.at(detail.opposite-h.start).distanceTo(exit),0,.01);
    near(h.at(h.length).dot(z),spec.holes[i].end);
    margins.push(tip.y-exit.y);
    // The box encloses all three rotating profiles, extended to the
    // longest tip. Only the intended superior cortical entry is omitted.
    const r=1.9*scale;
    for(const [id,g] of fragments) {
      const high=id===name?entry.y-2.5:h.at(-50).y;
      const box=new T.Box3(vec(tip.x-r,tip.y,tip.z-r),vec(tip.x+r,high,tip.z+r));
      assert.equal(intersections(g,box.expandByScalar(.4)),0,id+' at hole '+(i+1));
    }
  }
  assert.ok(Math.min(...margins)>1.5);
  t.diagnostic(JSON.stringify(margins));
});

test('限深校验拦截过长导针，进退钻与旋钉标记锚定每孔实际下方皮质',()=>{
  const unsafe=structuredClone(spec);
  // A screw tip still inside the shell can leave insufficient guide clearance.
  unsafe.holes[3].end=plate.geometry.userData.details[3].opposite*scale-.5;
  assert.throws(()=>plateSystem(unsafe,bone),/inferior cortex at hole 4/);
  const native=new T.Mesh(bone,twoSided);
  for(const [i,h] of holes.entries()) {
    const end=ray(native,h.at(0))[1];
    const n=i+1;
    const drill=part('drill-'+n),wire=part('wire-'+n),screw=part('screw-'+n);
    for(const t of [.18+.25*.61,.18+.25*.76,.76,.85]) {
      const info=step(i,t);
      const marker=info.labels.find(l=>l[0]==='下方皮质');
      assert.ok(marker && info.labels.length<=3);
      near(vec(...marker[1]).distanceTo(end),0);
      assert.deepEqual(marker.slice(2,4),['left',.68]);
      if(t<.34) assert.match(info.tools,/限深钻入/);
      else if(t<.43) assert.match(info.tools,/反转退出/);
      else assert.match(info.tools,/旋入锁定钉/);
    }
    for(let k=0;k<=120;k++) {
      step(i,k/120);
      if(wire.visible) assert.ok(wire.position.z<=h.length+1.5);
      if(drill.visible) assert.ok(drill.position.z<=h.length+.45);
      if(screw.visible) assert.ok(screw.position.z<=0);
    }
  }
});

test('先定位再松钳，逐孔进针、钻孔、测深、拧入及撤针，最后保留一板六钉',()=>{
  assert.deepEqual(board.shots.filter(s=>s.stage==='plateHole').map(s=>s.index),[0,1,2,3,4,5]);
  assert.equal(spec.temporary,5);
  rig.pose(shot('release'),.5);
  const held=new Set();
  rig.scene.traverseVisible(m=>{
    if(m.isMesh && m.name.startsWith('plate-')) held.add(m.userData.partOf);
  });
  assert.deepEqual(held,new Set(['plate-body','plate-temp']));
  assert.match(update('plate',.26).tools,/锁骨上方/);
  update('plate',1);
  assert.ok(part('temp').visible);
  const mounted=proxy(plate);
  for(const [i,h] of holes.entries()) {
    const n=i+1,screw=part('screw-'+n),driver=part('driver-'+n);
    if(i===5) {
      update('plateHole',.04,{index:i});
      assert.ok(part('temp').visible && !part('wire-6').visible);
    }
    assert.match(step(i,.12).tools,i<3?/肩峰侧/:/胸骨侧/);
    assert.equal(part('temp').visible,i<5);
    step(i,.18+.25*.61);
    near(part('drill-'+n).getWorldPosition(vec()).distanceTo(h.at(h.length+.45)),0);
    near(part('wire-'+n).getWorldPosition(vec()).distanceTo(h.at(h.length+1.5)),0);
    step(i,.52);
    assert.ok(part('gauge-'+n).visible && !part('drill-'+n).visible);
    near(part('gauge-'+n).position.z,-.043);
    for(let k=0;k<=20;k++) {
      step(i,.61+.3*(.17+.64*k/20));
      near(screw.rotation.z,driver.rotation.z);
      near(screw.position.z,screw.rotation.z*lead/(2*Math.PI));
    }
    step(i,.96);
    assert.ok(!driver.visible && part('wire-'+n).visible);
    step(i,1);
    assert.ok(!part('wire-'+n).visible);
    near(screw.getWorldPosition(vec()).distanceTo(h.at(0)),0);
    const bolt=proxy(screw.children[0]);
    for(let k=0;k<12;k++) {
      const d=vec(Math.cos(2.37*k),0,Math.sin(2.37*k)),p=h.at(.4+1.8*k/11);
      const female=ray(mounted,p,d,2.5)[0].distanceTo(p);
      const head=ray(bolt,p,d,2.5).at(-1).distanceTo(p);
      assert.ok(female>head && head>1.5);
    }
  }
  assert.match(update('locked',1).tools,/锁骨上方/);
  let implants=0;
  root.traverseVisible(m=>{
    if(!m.isMesh) return;
    assert.equal(m.userData.role,'implant');
    assert.match(m.userData.contact,/FMA13322/);
    implants++;
  });
  assert.equal(implants,7);
  assert.equal(hash(bone.attributes.position.array),original);
});

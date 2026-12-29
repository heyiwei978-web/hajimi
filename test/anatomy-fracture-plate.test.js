import {test} from 'node:test';
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import * as T from 'three';
import {loadSources,hash} from '../scripts/anatomy/fractures/sources.mjs';
import {plateFrame,plateClearance,lead} from '../js/anatomy-fracture-plating.mjs';
import {plateSystem} from '../js/anatomy-fracture-plate.mjs';

const spec={
  source:'UM2',axis:[1,0,0],across:[0,0,1],layout:'lateral-t',temporary:4,
  holes:[{face:[-96.5,-353.4,-36],end:-28.8},{face:[-97.1,-353.4,-26],end:-27},
    {face:[-95.3,-353.4,-16],end:-31},{face:[-84.8,-385,-18],end:-40.1},{face:[-79.6,-417,-20],end:-44.9}]
};
const repo=fileURLToPath(new URL('../',import.meta.url));
const {sources}=await loadSources(repo);
const um=sources.get('UM2');
const original=hash(um.attributes.position.array);
const {root,update}=plateSystem(spec,um);
const frame=plateFrame(spec);
const part=id=>root.getObjectByName('plate-'+id);
const plate=part('body-contoured');
const V=(p=[0,0,0])=>new T.Vector3(...p);
const tau=2*Math.PI;
const near=(a,b,e=1e-5)=>assert.ok(Math.abs(a-b)<e,a+' vs '+b);
const visible=()=>{
  const items=[];
  root.traverseVisible(m=>{if(m.isMesh) items.push(m);});
  return items;
};
const groups=()=>new Set(visible().map(m=>m.userData.partOf.slice(6)));
const step=(index,t)=>update('plateHole',index===spec.temporary?.08+.92*t:t,{index});
const twoSided=new T.MeshBasicMaterial({side:T.DoubleSide});
const asMesh=m=>{
  const copy=new T.Mesh(m.geometry,twoSided);
  copy.matrixWorld.copy(m.matrixWorld);
  return copy;
};
function closed(geometry,expected) {
  const {index,attributes:{position}}=geometry;
  const edges=new Map();
  for(let f=0;f<index.count;f+=3) {
    const points=[];
    for(let k=0;k<3;k++) {
      const i=index.getX(f+k),j=index.getX(f+(k+1)%3);
      const key=Math.min(i,j)*position.count+Math.max(i,j);
      const p=edges.get(key)||[0,0];
      p[0]++;
      p[1]+=i<j?1:-1;
      edges.set(key,p);
      points.push(V().fromBufferAttribute(position,i));
    }
    assert.ok(new T.Triangle(...points).getArea()>1e-10);
  }
  assert.ok([...edges.values()].every(([n,d])=>n===2 && d===0));
  assert.equal(position.count-edges.size+index.count/3,expected);
}
function ray(mesh,origin,dir,limit=Infinity) {
  return new T.Raycaster(origin,dir,0,limit).intersectObject(mesh,false).map(h=>h.distance);
}

test('UM2 实模贴合，含内表面、外缘倒角及五个孔壁，原数据保持不变',t=>{
  const g=plate.geometry;
  const report=plateClearance(spec,um,g);
  assert.equal(report.intrusions,0);
  assert.ok(report.min>.04 && report.min<.09);
  assert.ok(g.userData.maxVertexGap<.22);
  assert.equal(g.userData.details.length,5);
  assert.ok(g.userData.details.every(h=>h.innerMin>3));
  assert.equal(hash(um.attributes.position.array),original);
  t.diagnostic(JSON.stringify({...report,vertices:g.userData.footprintSize,max:g.userData.maxVertexGap}));
});

test('板体为连通闭合双层，所有锁定孔贯通且五孔与轴位匹配',()=>{
  update('locked',1);
  const mounted=asMesh(plate);
  closed(plate.geometry,-8);
  const bone=new T.Mesh(um,twoSided);
  for(const [i,h] of frame.holes.entries()) {
    const hits=ray(bone,h.at(0),frame.z);
    assert.equal(hits.length,2);
    near(hits[0],plate.geometry.userData.details[i].entry-h.start);
    if(i<3) assert.ok(h.length+1.5<hits[1]);
    else assert.ok(h.length>hits[1] && h.length-hits[1]<2);
    for(let j=0;j<32;j++) {
      const radial=frame.x.clone().multiplyScalar(Math.cos(j*tau/32)).addScaledVector(frame.y,Math.sin(j*tau/32));
      const center=h.at(-6);
      assert.equal(ray(mounted,center.clone().addScaledVector(radial,2.08),frame.z).length,0);
      assert.ok(ray(mounted,center.clone().addScaledVector(radial,3.38),frame.z).length>=2);
    }
  }
});

test('先上板和克氏针临时固定，末孔换针；每孔有空心钻、测深、旋入和退针',()=>{
  update('idle',0);
  assert.equal(visible().length,0);
  update('plate',.33);
  assert.ok(part('body').position.z<0);
  assert.deepEqual(groups(),new Set(['body']));
  update('plate',1);
  near(part('body').position.z,0);
  assert.deepEqual(groups(),new Set(['body','temp']));
  for(let i=0;i<5;i++) {
    const j=i+1;
    if(i===4) {
      update('plateHole',.041,{index:i});
      assert.ok(groups().has('temp') && !groups().has('wire-5'));
    }
    step(i,.1);
    assert.ok(groups().has('wire-'+j) && !groups().has('drill-'+j));
    assert.equal(groups().has('temp'),i<4);
    step(i,.18+.25*.61);
    assert.ok(groups().has('drill-'+j) && groups().has('wire-'+j));
    near(part('drill-'+j).position.z,frame.holes[i].length+.45);
    const angle=part('drill-'+j).rotation.z;
    step(i,.18+.25*.75);
    assert.ok(part('drill-'+j).rotation.z<angle);
    step(i,.52);
    assert.ok(groups().has('gauge-'+j) && !groups().has('drill-'+j));
    near(part('gauge-'+j).position.z,-.043);
    step(i,.825);
    assert.ok(groups().has('screw-'+j) && groups().has('driver-'+j) && !groups().has('gauge-'+j));
    step(i,.97);
    assert.ok(groups().has('screw-'+j) && groups().has('wire-'+j) && !groups().has('driver-'+j));
    step(i,1);
    assert.ok(!groups().has('wire-'+j));
  }
  update('locked',1);
  assert.deepEqual(groups(),new Set(['body','screw-1','screw-2','screw-3','screw-4','screw-5']));
  assert.ok(visible().every(m=>m.userData.role==='implant'));
});

test('锁定钉和驱动在旋入段严格每圈一个螺距，五孔最终钉帽齐平',()=>{
  for(const [i,h] of frame.holes.entries()) {
    const screw=part('screw-'+(i+1)),driver=part('driver-'+(i+1));
    for(let k=0;k<=64;k++) {
      step(i,.61+.30*(.17+.64*k/64));
      near(screw.position.z,screw.rotation.z*lead/tau);
      near(driver.rotation.z,screw.rotation.z);
      near(driver.position.z-screw.position.z,1.49);
    }
    step(i,1);
    near(screw.position.z,0);
    near(screw.getWorldPosition(V()).distanceTo(h.at(0)),0);
    const g=screw.children[0].geometry;
    g.computeBoundingBox();
    near(g.boundingBox.min.z,0);
    near(g.boundingBox.max.z,h.length);
    closed(g,0);
  }
});

test('锁定头的真实外螺纹与孔壁内螺纹保持相位，细杆可沿内孔通过',t=>{
  const h=frame.holes[0];
  const bolt=part('screw-1-cannulated');
  const base=asMesh(plate);
  let gap=Infinity,samples=0;
  for(const offset of [-2.1,-1.63,-1.12,-.69,-.26,0]) {
    // Derive the shot time independently by inverting the easing curve.
    let lo=.17,hi=.81;
    for(let i=0;i<40;i++) {
      const mid=(lo+hi)*.5,u=(mid-.17)/.64;
      if(-(h.length+1)*(1-u*u*(3-2*u))<offset) lo=mid;
      else hi=mid;
    }
    step(0,.61+.30*hi);
    const screw=asMesh(bolt);
    base.matrixWorld.copy(plate.matrixWorld);
    for(let i=0;i<12;i++) {
      const z=.05+2.49*i/11;
      for(let k=0;k<8;k++) {
        const a=tau*(k+.17+.24*i)/8;
        const axis=frame.x.clone().multiplyScalar(Math.cos(a)).addScaledVector(frame.y,Math.sin(a));
        const female=ray(base,h.at(z),axis,3.4)[0];
        const male=ray(screw,h.at(z),axis,3.15).at(-1);
        assert.ok(female>male && male>1.38);
        gap=Math.min(gap,female-male);
        samples++;
      }
    }
  }
  t.diagnostic(JSON.stringify({samples,gap}));
});

test('倒播与跨镜定位不积累姿态偏差，零件命名、透视标志和轴序可追踪',()=>{
  const names=new Set();
  root.traverse(m=>{
    if(!m.isMesh) return;
    const {role,xray,partOf,axisIndex}=m.userData;
    assert.ok(m.name.startsWith(partOf+'-')&&!names.has(m.name));
    names.add(m.name);
    assert.ok(['implant','instrument','other'].includes(role));
    assert.equal(xray,role!=='other');
    assert.ok(partOf==='plate-body'?axisIndex===undefined:axisIndex>=0 && axisIndex<5);
  });
  function sample(i,t) {
    const info=update('plateHole',t,{index:i});
    assert.ok(info.focus.every(Number.isFinite));
    assert.ok(info.labels.every(([text,p,side,r])=>text && p.every(Number.isFinite) &&
      ['left','right'].includes(side) && r>=.24 && r<=.75));
    return [info,...visible().map(m=>[m.name,...m.matrixWorld.elements])];
  }
  const frames=frame.holes.flatMap((h,i)=>[0,.12,.24,.36,.52,.64,.72,.84,.96,1].map(t=>[i,t,sample(i,t)]));
  for(const [i,t,snap] of frames.reverse()) assert.deepEqual(sample(i,t),snap);
  assert.equal(hash(um.attributes.position.array),original);
});

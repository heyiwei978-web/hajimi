import {test} from 'node:test';
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import * as T from 'three';
import {loadSources,hash} from '../scripts/anatomy/fractures/sources.mjs';
import {plateFrame,plateClearance,lead} from '../js/anatomy-fracture-plating.mjs';
import {plateSystem} from '../js/anatomy-fracture-plate.mjs';

const spec={
  source:'UM3',axis:[.8,.6,0],across:[0,0,1],layout:'fibula-lateral',temporary:4,unitScale:.7,
  holes:[{face:[-87.56,-691.42,-68],end:-463.35,threadStart:-468.45},
    {face:[-84.68,-672.26,-66.6],end:-454.85},{face:[-88.96,-703.47,-68],end:-472.4},
    {face:[-84.48,-659.61,-67.6],end:-448.35},{face:[-85.62,-710.09,-67.4],end:-475.6}]
};
const {sources}=await loadSources(fileURLToPath(new URL('../',import.meta.url)));
const um=sources.get('UM3'),original=hash(um.attributes.position.array);
const {root,update}=plateSystem(spec,um);
const {x,y,z,holes,scale}=plateFrame(spec);
const part=id=>root.getObjectByName('plate-'+id);
const plate=part('body-contoured');
const material=new T.MeshBasicMaterial({side:T.DoubleSide});
const vector=()=>new T.Vector3();
const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-5,a+' vs '+b);
const mesh=m=>{
  const proxy=new T.Mesh(m.geometry,material);
  proxy.matrixWorld.copy(m.matrixWorld);
  return proxy;
};
const ray=(m,p,d,limit=Infinity)=>new T.Raycaster(p,d,0,limit).intersectObject(m,false).map(h=>h.distance);
const step=(index,t)=>update('plateHole',index===4?.08+.92*t:t,{index});

// Clip every neighbouring triangle at the furthest guide tip. Projecting the
// remaining polygon bounds the entire swept tool path, including approach.
function radialLimit(g,h) {
  const {index,attributes:{position}}=g;
  const tip=h.at(h.length+1.5);
  const vertices=Array.from({length:position.count},(_,i)=>{
    const p=vector().fromBufferAttribute(position,i).sub(tip);
    return new T.Vector3(p.dot(x),p.dot(y),p.dot(z));
  });
  let min=Infinity;
  for(let i=0;i<index.count;i+=3) {
    const pts=[];
    for(let k=0;k<3;k++) {
      const a=vertices[index.getX(i+k)],b=vertices[index.getX(i+(k+1)%3)];
      if(a.z<=0) pts.push(a);
      if((a.z<0 && b.z>0)||(b.z<0 && a.z>0)) pts.push(a.clone().lerp(b,a.z/(a.z-b.z)));
    }
    let left=false,right=false;
    for(const [k,a] of pts.entries()) {
      const b=pts[(k+1)%pts.length],dx=b.x-a.x,dy=b.y-a.y;
      const u=Math.max(0,Math.min(1,-(dx*a.x+dy*a.y)/(dx*dx+dy*dy||1)));
      min=Math.min(min,Math.hypot(a.x+dx*u,a.y+dy*u));
      const side=a.x*b.y-a.y*b.x;
      if(side>0) left=true;
      if(side<0) right=true;
    }
    if(pts.length>=3 && left!==right) return 0;
  }
  return min;
}

test('外踝板与腓骨贴合，五孔贯通，临时及正式导针不越过对侧皮质',t=>{
  update('locked',1);
  const body=mesh(plate),bone=new T.Mesh(um,material);
  const report=plateClearance(spec,um,plate.geometry);
  assert.equal(report.intrusions,0);
  assert.ok(report.min>.04 && report.min<.1);
  assert.ok(plate.geometry.userData.maxVertexGap<.4);
  assert.ok(plate.geometry.index.count/3<18000);
  const cut=-469.2;
  for(const [i,h] of holes.entries()) {
    const hits=ray(bone,h.at(0),z);
    assert.equal(hits.length,2);
    assert.ok(hits[1]>(h.length+1.5)*scale);
    near(h.at(h.length).dot(z),spec.holes[i].end);
    const start=h.at(0).dot(z)+hits[0];
    assert.equal((start-cut)*(h.at(h.length).dot(z)-cut)<0,i===0);
    for(let k=0;k<24;k++) {
      const a=k*Math.PI/12,d=x.clone().multiplyScalar(Math.cos(a)).addScaledVector(y,Math.sin(a));
      assert.equal(ray(body,h.at(-5).addScaledVector(d,2.08*scale),z).length,0);
      assert.ok(ray(body,h.at(-5).addScaledVector(d,3.29*scale),z).length>=2);
    }
  }
  assert.equal(hash(um.attributes.position.array),original);
  t.diagnostic(JSON.stringify(report));
});

test('外踝板与五条完整工具通道均避开胫骨、距骨和跟骨',t=>{
  for(const id of ['UM2','UM34','UM35']) {
    const g=sources.get(id),report=plateClearance(spec,g,plate.geometry);
    assert.ok(report.min>0 && !report.intrusions);
    const radii=holes.map(h=>radialLimit(g,h));
    assert.ok(Math.min(...radii)>7.36*scale);
    t.diagnostic(id+' '+JSON.stringify(radii));
  }
});

test('中孔拉力螺钉光杆跨过断面，远段起牙，光滑钉头落入独立承压窝',t=>{
  update('locked',1);
  const h=holes[0],bolt=mesh(part('screw-1-cannulated')),body=mesh(plate);
  const p=bolt.geometry.attributes.position;
  assert.ok(h.lag && holes.slice(1).every(l=>!l.lag));
  near(h.at(h.smooth).dot(z),spec.holes[0].threadStart);
  assert.ok(h.at(h.smooth).dot(z)>-469.2+.42);
  let crest=0,gap=Infinity;
  for(let i=29*24;i<p.count-10*24;i++) {
    const r=Math.hypot(p.getX(i),p.getY(i));
    if(p.getZ(i)<=h.smooth) near(r,1.51);
    else crest=Math.max(crest,r);
  }
  assert.ok(crest>1.88);
  for(let j=0;j<9;j++) for(let k=0;k<12;k++) {
    const pos=h.at(.39+j*.22),a=(k+.125)*Math.PI/6;
    const d=x.clone().multiplyScalar(Math.cos(a)).addScaledVector(y,Math.sin(a));
    const cup=ray(body,pos,d,2.4)[0],head=ray(bolt,pos,d,2.2).at(-1);
    assert.ok(cup>head && head>1.6);
    gap=Math.min(gap,cup-head);
  }
  t.diagnostic('gap '+gap);
});

test('腓骨专属标注、末孔换针、五钉按实际螺距同步旋入与锁定',()=>{
  assert.match(update('plate',.2).tools,/腓骨外侧钢板/);
  update('plate',1);
  assert.ok(part('temp').visible);
  for(const [i,h] of holes.entries()) {
    const screw=part('screw-'+(i+1));
    const driver=part('driver-'+(i+1));
    step(i,.18+.25*.61);
    near(part('drill-'+(i+1)).getWorldPosition(vector()).distanceTo(h.at(h.length+.45)),0);
    assert.equal(part('temp').visible,i<4);
    for(let k=0;k<=20;k++) {
      const info=step(i,.61+.3*(.17+.64*k/20));
      assert.match(info.tools,i===0?/拉力螺钉/:/锁定钉/);
      near(screw.rotation.z,driver.rotation.z);
      near(screw.getWorldPosition(vector()).sub(h.at(0)).dot(z),screw.rotation.z*lead*scale/(Math.PI*2));
    }
    step(i,1);
    near(screw.getWorldPosition(vector()).distanceTo(h.at(0)),0);
  }
  const info=update('locked',1);
  assert.match(info.tools,/腓骨外侧钢板/);
  assert.doesNotMatch(JSON.stringify(info),/近端排钉|干段锁定|胫骨/);
  let n=0;
  root.traverseVisible(m=>{
    if(!m.isMesh) return;
    assert.equal(m.userData.role,'implant');
    assert.match(m.userData.contact,/UM3/);
    n++;
  });
  assert.equal(n,6);
  assert.equal(hash(um.attributes.position.array),original);
});

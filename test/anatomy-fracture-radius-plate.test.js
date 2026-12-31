import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import * as T from 'three';
import {loadSources,hash} from '../scripts/anatomy/fractures/sources.mjs';
import {plateFrame,plateClearance,lead} from '../js/anatomy-fracture-plating.mjs';
import {plateSystem} from '../js/anatomy-fracture-plate.mjs';

const board=new URL('../content/anatomy/fractures/fx-distal-radius-plate.json',import.meta.url);
const {fx:{plate:spec,cuts},shots}=JSON.parse(readFileSync(board,'utf8'));
const {sources}=await loadSources(fileURLToPath(new URL('../',import.meta.url)));
const radius=sources.get('FMA23464');
const original=hash(radius.attributes.position.array);
const {root,update}=plateSystem(spec,radius);
const {x,y,z,holes,scale}=plateFrame(spec);
const part=id=>root.getObjectByName('plate-'+id);
const plate=part('body-contoured');
const material=new T.MeshBasicMaterial({side:T.DoubleSide});
const vector=()=>new T.Vector3();
const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-5,a+' vs '+b);
const mesh=m=>{
  const copy=new T.Mesh(m.geometry,material);
  copy.matrixWorld.copy(m.matrixWorld);
  return copy;
};
const ray=(m,p,d,limit=Infinity)=>new T.Raycaster(p,d,0,limit).intersectObject(m,false).map(h=>h.distance);
const step=(index,t)=>update('plateHole',index===spec.temporary?.08+.92*t:t,{index});

// Every arrival, in-place rotation and withdrawal is contained in the same
// coaxial swept volume. Clip all triangles to its axial interval and take
// the true radial distance to each projected polygon, including interiors.
function corridor(g,h,from,to) {
  const {index,attributes:{position}}=g;
  const origin=h.at(0);
  const verts=Array.from({length:position.count},(_,i)=>{
    const p=new T.Vector3().fromBufferAttribute(position,i).sub(origin);
    return new T.Vector3(p.dot(x),p.dot(y),p.dot(z));
  });
  function clip(points,depth,sign) {
    const result=[];
    for(const [j,a] of points.entries()) {
      const b=points[(j+1)%points.length];
      const u=sign*(a.z-depth),v=sign*(b.z-depth);
      if(u>=0) result.push(a);
      if(u*v<0) result.push(a.clone().lerp(b,u/(u-v)));
    }
    return result;
  }
  let min=Infinity;
  for(let i=0;i<index.count;i+=3) {
    let poly=[verts[index.getX(i)],verts[index.getX(i+1)],verts[index.getX(i+2)]];
    poly=clip(clip(poly,from,1),to,-1);
    let left=false,right=false;
    for(const [k,a] of poly.entries()) {
      const b=poly[(k+1)%poly.length],dx=b.x-a.x,dy=b.y-a.y;
      const u=Math.max(0,Math.min(1,-(dx*a.x+dy*a.y)/(dx*dx+dy*dy||1)));
      min=Math.min(min,Math.hypot(a.x+dx*u,a.y+dy*u));
      const side=a.x*b.y-a.y*b.x;
      if(side>0) left=true;
      if(side<0) right=true;
    }
    if(poly.length>=3 && left!==right) return 0;
  }
  return min;
}

test('桡骨掌侧板有六个贯通孔，随形内表面、倒角和孔壁均避开原始骨面',t=>{
  assert.equal(spec.source,'FMA23464');
  assert.equal(holes.length,6);
  assert.ok(z.z<-.9 && z.y<0);
  const g=plate.geometry;
  const report=plateClearance(spec,radius,g);
  assert.equal(report.intrusions,0);
  assert.ok(report.min>.07 && report.min<.13);
  assert.ok(g.userData.maxVertexGap<.21);
  assert.ok(g.userData.details.every(d=>d.innerMin>2.72));
  const edges=new Map();
  for(let i=0;i<g.index.count;i+=3) for(let k=0;k<3;k++) {
    const a=g.index.getX(i+k),b=g.index.getX(i+(k+1)%3);
    const key=Math.min(a,b)*g.attributes.position.count+Math.max(a,b);
    const e=edges.get(key)||[0,0];
    e[0]++;
    e[1]+=a<b?1:-1;
    edges.set(key,e);
  }
  assert.ok([...edges.values()].every(([n,d])=>n===2 && d===0));
  assert.equal(g.attributes.position.count-edges.size+g.index.count/3,2-2*holes.length);
  update('locked',1);
  const mounted=mesh(plate);
  for(const h of holes) for(let k=0;k<12;k++) {
    const a=k*Math.PI/6,d=x.clone().multiplyScalar(Math.cos(a)).addScaledVector(y,Math.sin(a));
    assert.equal(ray(mounted,h.at(-5).addScaledVector(d,2.08*scale),z).length,0);
    assert.ok(ray(mounted,h.at(-5).addScaledVector(d,3.36*scale),z).length>=2);
  }
  assert.equal(hash(radius.attributes.position.array),original);
  t.diagnostic(JSON.stringify(report));
});

test('远近两排分处断面两侧，六孔导针、钻头和锁钉的工作圆周不越过背侧皮质',t=>{
  const bone=new T.Mesh(radius,material);
  const cut=cuts.find(c=>c.source===spec.source);
  const normal=vector().fromArray(cut.normal).normalize();
  const at=vector().fromArray(cut.at);
  const remaining=[];
  let gap=Infinity;
  for(const [i,h] of holes.entries()) {
    const hits=ray(bone,h.at(0),z);
    assert.equal(hits.length,2);
    near(hits[0],(plate.geometry.userData.details[i].entry-h.start)*scale);
    const end=h.length*scale;
    remaining.push(hits[1]-end);
    assert.ok(hits[1]>end+1.5*scale);
    for(const depth of [hits[0],end+1.5*scale]) {
      const distance=h.at(depth/scale).sub(at).dot(normal);
      assert.ok((i<3?distance:-distance)>cut.amplitude+cut.thickness+1.9*scale);
    }
    // Exclude only the intended entry at the volar cortex.
    for(const [extra,r] of [[0,1.9],[.45,1.58],[1.5,.57]]) {
      const limit=corridor(radius,h,hits[0]+2,end+extra*scale);
      gap=Math.min(gap,limit-r*scale);
    }
  }
  assert.ok(gap>.5);
  assert.ok(Math.min(...remaining.slice(0,3))>2);
  t.diagnostic(JSON.stringify({remaining,gap}));
});

test('钢板、逐孔器械和手柄沿完整进退路径避开尺骨及腕骨',t=>{
  for(const id of ['FMA23467','FMA23889']) {
    const g=sources.get(id);
    const report=plateClearance(spec,g,plate.geometry);
    assert.ok(report.min>0 && !report.intrusions);
    const limits=holes.map(h=>corridor(g,h,-500,(h.length+1.5)*scale));
    assert.ok(Math.min(...limits)>7.36*scale);
    t.diagnostic(id+' '+JSON.stringify(limits));
  }
});

test('临时定位后依次进针、旋钻、测深、同步拧入与退针，六枚钉头均落入锁定孔',t=>{
  assert.deepEqual(shots.filter(s=>s.stage==='plateHole').map(s=>s.index),[0,1,2,3,4,5]);
  assert.equal(spec.temporary,5);
  assert.match(update('plate',.25).tools,/桡骨掌侧/);
  update('plate',1);
  assert.ok(part('temp').visible);
  let gap=Infinity;
  for(const [i,h] of holes.entries()) {
    const n=i+1,screw=part('screw-'+n),driver=part('driver-'+n);
    if(i===5) {
      update('plateHole',.04,{index:i});
      assert.ok(part('temp').visible && !part('wire-6').visible);
    }
    const info=step(i,.12);
    assert.match(info.tools,i<3?/远端排钉/:/近端锁定/);
    assert.equal(part('temp').visible,i<5);
    assert.ok(part('wire-'+n).visible);
    step(i,.18+.25*.61);
    const drill=part('drill-'+n),angle=drill.rotation.z;
    near(drill.getWorldPosition(vector()).distanceTo(h.at(h.length+.45)),0);
    near(part('wire-'+n).getWorldPosition(vector()).distanceTo(h.at(h.length+1.5)),0);
    step(i,.18+.25*.76);
    assert.ok(drill.rotation.z<angle);
    step(i,.52);
    assert.ok(!drill.visible && part('gauge-'+n).visible);
    near(part('gauge-'+n).position.z,-.043);
    for(let k=0;k<=20;k++) {
      step(i,.61+.3*(.17+.64*k/20));
      near(screw.rotation.z,driver.rotation.z);
      near(screw.getWorldPosition(vector()).sub(h.at(0)).dot(z),screw.rotation.z*lead*scale/(Math.PI*2));
    }
    step(i,.96);
    assert.ok(part('wire-'+n).visible && !driver.visible);
    step(i,1);
    assert.ok(!part('wire-'+n).visible);
    near(screw.getWorldPosition(vector()).distanceTo(h.at(0)),0);
    const male=mesh(screw.children[0]),female=mesh(plate);
    for(let k=0;k<16;k++) {
      const a=k*2.37,d=x.clone().multiplyScalar(Math.cos(a)).addScaledVector(y,Math.sin(a));
      const p=h.at(.4+1.8*k/15);
      const inside=ray(female,p,d,2.24)[0],outside=ray(male,p,d,2.24).at(-1);
      assert.ok(inside>outside && outside>1.38);
      gap=Math.min(gap,inside-outside);
    }
  }
  const locked=update('locked',1);
  assert.match(locked.tools,/掌侧锁定钢板/);
  assert.doesNotMatch(JSON.stringify(locked),/胫骨|腓骨|外踝|近端排钉/);
  let implants=0;
  root.traverseVisible(m=>{
    if(!m.isMesh) return;
    assert.equal(m.userData.role,'implant');
    assert.match(m.userData.contact,/FMA23464/);
    implants++;
  });
  assert.equal(implants,7);
  assert.equal(hash(radius.attributes.position.array),original);
  t.diagnostic('gap '+gap);
});

test('测深尺足抵近孔口倒角，六条通道倒拖及跨镜跳转不积累姿态',t=>{
  update('locked',1);
  const world=plate.geometry.clone().applyMatrix4(plate.matrixWorld);
  const local=part('basis').matrixWorld.clone().invert();
  function snapshot(index,u) {
    const info=step(index,u);
    const visible=[];
    root.traverseVisible(m=>{
      if(!m.isMesh) return;
      const {axisIndex,partOf}=m.userData;
      assert.ok(m.name.startsWith(partOf+'-'));
      if(partOf!=='plate-body') assert.ok(axisIndex>=0 && axisIndex<6);
      visible.push([m.name,...m.matrixWorld.elements]);
    });
    return [info,visible];
  }
  let min=Infinity;
  const poses=[];
  for(let i=0;i<6;i++) {
    step(i,.52);
    const toe=part('gauge-'+(i+1)+'-toe');
    const g=toe.geometry.clone().applyMatrix4(local.clone().multiply(toe.matrixWorld));
    const report=plateClearance(spec,world,g);
    assert.equal(report.intrusions,0);
    assert.ok(report.min>0 && report.min<.34);
    min=Math.min(min,report.min);
    for(const u of [.07,.28,.52,.67,.79,.96,1]) poses.push([i,u,snapshot(i,u)]);
  }
  update('idle',0);
  for(const [i,u,pose] of poses.reverse()) assert.deepEqual(snapshot(i,u),pose);
  assert.equal(hash(radius.attributes.position.array),original);
  t.diagnostic('gauge '+min);
});

import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import * as T from 'three';
import {loadSources,hash} from '../scripts/anatomy/fractures/sources.mjs';
import {plateFrame,plateClearance,lead} from '../js/anatomy-fracture-plating.mjs';
import {plateSystem} from '../js/anatomy-fracture-plate.mjs';

const board=new URL('../content/anatomy/fractures/fx-proximal-humerus-plate.json',import.meta.url);
const {fx:{plate:spec},shots}=JSON.parse(readFileSync(board,'utf8'));
const {sources}=await loadSources(fileURLToPath(new URL('../',import.meta.url)));
const humerus=sources.get('FMA23130');
const original=hash(humerus.attributes.position.array);
const {root,update}=plateSystem(spec,humerus);
const {holes,scale,z}=plateFrame(spec);
const part=id=>root.getObjectByName('plate-'+id);
const plate=part('body-contoured');
const material=new T.MeshBasicMaterial({side:T.DoubleSide});
const vector=(...p)=>new T.Vector3(...p);
const near=(a,b,e=1e-5)=>assert.ok(Math.abs(a-b)<e,a+' vs '+b);
const proxy=m=>{
  const copy=new T.Mesh(m.geometry,material);
  copy.matrixWorld.copy(m.matrixWorld);
  return copy;
};
const ray=(m,p,d,limit=Infinity)=>new T.Raycaster(p,d,0,limit).intersectObject(m,false).map(h=>h.distance);
const step=(index,t)=>update('plateHole',index===spec.temporary?.08+.92*t:t,{index});

// Distance from a finite centreline to all triangles, with rounded endcaps.
// The minimum is at a piercing, an endpoint, or a pair of closest edges.
function separation(g,a,b) {
  const {index,attributes:{position}}=g;
  const p=Array.from({length:position.count},(_,i)=>vector().fromBufferAttribute(position,i));
  const line=new T.Ray(a,b.clone().sub(a).normalize());
  const length2=a.distanceToSquared(b);
  const hit=vector(),r=vector();
  let d2=Infinity;
  for(let k=0;k<index.count;k+=3) {
    const tri=new T.Triangle(p[index.getX(k)],p[index.getX(k+1)],p[index.getX(k+2)]);
    if(line.intersectTriangle(tri.a,tri.b,tri.c,false,hit) && hit.distanceToSquared(a)<=length2) return 0;
    d2=Math.min(d2,tri.closestPointToPoint(a,hit).distanceToSquared(a),
      tri.closestPointToPoint(b,hit).distanceToSquared(b));
    const v=[tri.a,tri.b,tri.c];
    for(let i=0;i<3;i++) {
      const distance=line.distanceSqToSegment(v[i],v[(i+1)%3],r);
      if(r.distanceToSquared(a)<=length2) d2=Math.min(d2,distance);
    }
  }
  return Math.sqrt(Math.max(0,d2));
}

test('大结节外侧板体闭合，七个锁孔及两个缝线孔均贯通，内侧贴合区无穿入',t=>{
  assert.equal(spec.source,'FMA23130');
  assert.equal(holes.length,7);
  assert.equal(spec.eyelets.length,2);
  const g=plate.geometry,report=plateClearance(spec,humerus,g);
  assert.equal(report.intrusions,0);
  assert.ok(report.min>.075 && report.min<.2);
  assert.ok(g.userData.maxSeatGap<.7);
  assert.ok(g.userData.maxVertexGap>g.userData.maxSeatGap);
  assert.ok(g.userData.details.every(d=>d.innerMin>2.725));
  const edges=new Map();
  for(let i=0;i<g.index.count;i+=3) {
    const tri=[];
    for(let k=0;k<3;k++) {
      const a=g.index.getX(i+k),b=g.index.getX(i+(k+1)%3);
      const key=Math.min(a,b)*g.attributes.position.count+Math.max(a,b);
      const e=edges.get(key)||[0,0];
      e[0]++;
      e[1]+=a<b?1:-1;
      edges.set(key,e);
      tri.push(vector().fromBufferAttribute(g.attributes.position,a));
    }
    assert.ok(new T.Triangle(...tri).getArea()>1e-10);
  }
  assert.ok([...edges.values()].every(([n,d])=>n===2 && d===0));
  assert.equal(g.attributes.position.count-edges.size+g.index.count/3,2-2*(holes.length+spec.eyelets.length));
  assert.equal(hash(humerus.attributes.position.array),original);
  t.diagnostic(JSON.stringify(report));
});

test('两条独立缝线槽从后缘进入，穿孔与折返空间均避开钢板和骨面',t=>{
  update('locked',1);
  const mounted=proxy(plate),world=plate.geometry.clone().applyMatrix4(plate.matrixWorld);
  const paths=[];
  for(const e of spec.eyelets) {
    const [x,y,z]=e.face;
    const a=vector(-187.2,y,62),b=vector(-187.2,y,z),c=vector(x-1.15,y,z);
    const clear=[separation(world,a,b),separation(world,b,c),separation(humerus,a,b),separation(humerus,b,c)];
    assert.ok(clear[0]>.9 && clear[1]>1.14 && Math.min(...clear)>.72);
    paths.push(clear);
    for(let i=0;i<16;i++) {
      const angle=Math.PI*i/8;
      const p=r=>vector(x-4,y+r*Math.cos(angle),z+r*Math.sin(angle));
      assert.equal(ray(mounted,p(1.14),vector(1,0,0)).length,0);
      const hits=ray(mounted,p(1.86),vector(1,0,0));
      assert.equal(hits.length,2);
      near(hits[0],4,.035);
      near(hits[1],4+e.back-x,.035);
    }
  }
  t.diagnostic(JSON.stringify(paths));
});

test('四枚头内锁钉发散，导针、钻头与钉尖留在关节面内并避开肩胛骨与锁骨',t=>{
  const bone=new T.Mesh(humerus,material);
  const remaining=[];
  let gap=Infinity,adjacent=Infinity;
  for(const [i,h] of holes.entries()) {
    const hits=ray(bone,h.at(0),h.inward);
    assert.equal(hits.length,2);
    near(hits[0],(plate.geometry.userData.details[i].entry-h.start)*scale);
    near(h.at(h.length).dot(z),spec.holes[i].end);
    assert.ok(hits[1]>(h.length+1.5)*scale);
    if(i<4) {
      remaining.push(hits[1]-h.length*scale);
      for(let j=0;j<i;j++) {
        assert.ok(h.inward.angleTo(holes[j].inward)>.07);
        const start=h.at(0).distanceTo(holes[j].at(0));
        assert.ok(h.at(h.length).distanceTo(holes[j].at(holes[j].length))>start);
      }
    } else near(h.inward.angleTo(z),0);
    // Test the swept volume beyond the intended lateral cortical entry.
    const start=h.at((hits[0]+3.4)/scale);
    for(const [extra,r] of [[0,1.9],[.45,1.58],[1.5,.57]]) {
      gap=Math.min(gap,separation(humerus,start,h.at(h.length+extra))-r*scale);
    }
    for(const id of ['FMA13395','FMA13322']) {
      const g=sources.get(id);
      adjacent=Math.min(adjacent,separation(g,h.at(-520),h.at(0))-7.36*scale,
        separation(g,h.at(0),h.at(h.length+1.5))-1.9*scale);
    }
  }
  assert.ok(Math.min(...remaining)>3 && gap>.2 && adjacent>2);
  t.diagnostic(JSON.stringify({remaining,gap,adjacent}));
});

test('七个独立轴与板孔同轴，末孔换针，钻头退出、测深与锁定按真实螺距联动',t=>{
  assert.deepEqual(shots.filter(s=>s.stage==='plateHole').map(s=>s.index),[0,1,2,3,4,5,6]);
  assert.equal(spec.temporary,6);
  assert.match(update('plate',.23).tools,/大结节外侧/);
  update('plate',1);
  assert.ok(part('temp').visible);
  const world=plate.geometry.clone().applyMatrix4(plate.matrixWorld);
  const local=part('basis').matrixWorld.clone().invert();
  const mounted=proxy(plate);
  let gap=Infinity;
  for(const [i,h] of holes.entries()) {
    const n=i+1,screw=part('screw-'+n),driver=part('driver-'+n);
    const q=part('channel-'+n).getWorldQuaternion(new T.Quaternion());
    near(vector(0,0,1).applyQuaternion(q).distanceTo(h.inward),0);
    if(i===6) {
      update('plateHole',.04,{index:i});
      assert.ok(part('temp').visible && !part('wire-7').visible);
    }
    const info=step(i,.11);
    assert.match(info.tools,i<4?/肱骨头多方向锁定/:/骨干锁定/);
    assert.equal(part('temp').visible,i<6);
    step(i,.18+.25*.61);
    const drill=part('drill-'+n),angle=drill.rotation.z;
    near(drill.getWorldPosition(vector()).distanceTo(h.at(h.length+.45)),0);
    near(part('wire-'+n).getWorldPosition(vector()).distanceTo(h.at(h.length+1.5)),0);
    step(i,.18+.25*.76);
    assert.ok(drill.rotation.z<angle);
    step(i,.52);
    assert.ok(!drill.visible && part('gauge-'+n).visible);
    const toe=part('gauge-'+n+'-toe');
    const g=toe.geometry.clone().applyMatrix4(local.clone().multiply(toe.matrixWorld));
    const report=plateClearance(spec,world,g);
    assert.ok(!report.intrusions && report.min>0 && report.min<.4);
    for(let k=0;k<=20;k++) {
      step(i,.61+.3*(.17+.64*k/20));
      near(screw.rotation.z,driver.rotation.z);
      const distance=screw.rotation.z*lead/(2*Math.PI);
      near(screw.getWorldPosition(vector()).distanceTo(h.at(distance)),0);
    }
    step(i,.96);
    assert.ok(part('wire-'+n).visible && !driver.visible);
    step(i,1);
    assert.ok(!part('wire-'+n).visible);
    near(screw.getWorldPosition(vector()).distanceTo(h.at(0)),0);
    const male=proxy(screw.children[0]);
    for(let k=0;k<12;k++) {
      const a=k*2.37,d=vector(Math.cos(a),Math.sin(a),0).applyQuaternion(q);
      const p=h.at(.4+1.8*k/11);
      const female=ray(mounted,p,d,3)[0],head=ray(male,p,d,3).at(-1);
      assert.ok(female>head && head>1.8);
      gap=Math.min(gap,female-head);
      assert.equal(ray(mounted,h.at(-5).addScaledVector(d,2.08*scale),h.inward).length,0);
    }
  }
  const info=update('locked',1);
  assert.match(info.tools,/肱骨近端/);
  assert.doesNotMatch(JSON.stringify(info),/桡骨|腓骨|胫骨|掌侧/);
  let implants=0;
  root.traverseVisible(m=>{
    if(!m.isMesh) return;
    assert.equal(m.userData.role,'implant');
    assert.match(m.userData.contact,/FMA23130/);
    implants++;
  });
  assert.equal(implants,8);
  assert.equal(hash(humerus.attributes.position.array),original);
  t.diagnostic('gap '+gap);
});

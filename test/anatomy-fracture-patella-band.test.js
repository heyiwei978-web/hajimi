import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {test} from 'node:test';
import {fileURLToPath} from 'node:url';
import * as T from 'three';
import {loadSources} from '../scripts/anatomy/fractures/sources.mjs';
import {fractureRig} from '../js/anatomy-fracture-rig.mjs';
import {tensionBand} from '../js/anatomy-fracture-band.mjs';

const file=new URL('../content/anatomy/fractures/fx-patella-tension-band.json',import.meta.url);
const board=JSON.parse(readFileSync(file,'utf8'));
const spec=board.fx.band;
const {sources}=await loadSources(fileURLToPath(new URL('../',import.meta.url)));
const rig=fractureRig(board,sources);
const shot=(stage,index)=>board.shots.find(s=>s.stage===stage && (index===undefined || s.index===index));
const step=(stage,t,index)=>rig.pose(shot(stage,index),t);
const get=id=>rig.scene.getObjectByName(id);
const wire=get('patella-band-wire'),tool=get('patella-twister');
const positions=wire.geometry.getAttribute('position');
const vertices=()=>positions.array.slice();
const vec=(...v)=>new T.Vector3(...v);
const near=(a,b,tol=1e-6)=>assert.ok(Math.abs(a-b)<tol,a+' vs '+b);
const ring=i=>{
  const p=vec();
  for (let j=0;j<10;j++) p.add(vec().fromBufferAttribute(positions,i*10+j));
  return p.multiplyScalar(.1);
};
const centers=()=>Array.from({length:481},(_,i)=>ring(i));
const arc=path=>path.slice(1).reduce((s,p,i)=>s+path[i].distanceTo(p),0);

test('钢丝为单根闭合表面的连续管，两端封口且环间共用顶点',()=>{
  step('wrap',.21,0);
  assert.equal(wire.userData.role,'implant');
  assert.equal(wire.userData.partOf,'patella-band');
  assert.ok(wire.userData.xray);
  assert.equal(positions.count,4810);
  const ix=wire.geometry.index;
  assert.equal(ix.count,9616*3);
  const edges=new Set(),used=new Set();
  for (let i=0;i<ix.count;i+=3) {
    const face=[ix.getX(i),ix.getX(i+1),ix.getX(i+2)];
    const triangle=new T.Triangle(...face.map(k=>vec().fromBufferAttribute(positions,k)));
    assert.ok(triangle.getArea()>0);
    for (const [j,a] of face.entries()) {
      const b=face[(j+1)%3];
      used.add(a);
      const key=a*positions.count+b;
      assert.ok(!edges.has(key));
      edges.add(key);
    }
  }
  assert.equal(used.size,positions.count);
  for (const key of edges) {
    const a=Math.floor(key/positions.count),b=key%positions.count;
    assert.ok(edges.has(b*positions.count+a));
  }
  assert.equal(used.size-edges.size/2+ix.count/3,2);
  step('tight',.56);
  assert.equal(wire.geometry.index,ix);
  assert.equal(wire.geometry.attributes.position,positions);
});

test('绕下极与回绕上极连续增长，起止静止，跨镜进给方向和速度一致',()=>{
  step('wrap',0,0);
  assert.equal(wire.parent.visible,false);
  let length=0;
  for (const i of [0,1]) {
    if (i===1) {
      const before=vertices();
      step('wrap',0,1);
      assert.deepEqual(vertices(),before);
    }
    for (let k=1;k<=24;k++) {
      const info=step('wrap',k/24,i);
      const path=centers();
      near(vec(...info.focus).distanceTo(path.at(-1)),0,2e-5);
      const now=arc(path);
      assert.ok(now>length);
      length=now;
    }
  }
  const before=vertices();
  step('tight',0);
  assert.deepEqual(vertices(),before);
  const speed=(i,a,b)=>vec(...step('wrap',b,i).focus).sub(vec(...step('wrap',a,i).focus))
    .divideScalar(shot('wrap',i).seconds*(b-a));
  const dt=.00001;
  assert.ok(speed(0,dt,2*dt).length()<.003);
  assert.ok(speed(1,1-dt,1).length()<.003);
  const exit=speed(0,1-dt,1),entry=speed(1,0,dt);
  assert.ok(exit.length()>10 && exit.distanceTo(entry)<.01);
});

test('下极在原始髌韧带深面，绕行段和针轴保持净空，交叉两股分层',()=>{
  const tendon=new T.Mesh(sources.get('UM13'),new T.MeshBasicMaterial({side:T.DoubleSide}));
  for (const t of [0,.37,.54,.71,1]) {
    step('tight',t);
    const path=centers();
    const lower=rig.nodes.get('lower').group;
    const pivot=vec(...spec.route[spec.deep]).applyMatrix4(lower.matrixWorld);
    const p=path.reduce((a,b)=>a.distanceTo(pivot)<b.distanceTo(pivot)?a:b);
    assert.ok(p.distanceTo(pivot)<.19);
    tendon.matrixWorld.copy(lower.matrixWorld);
    const hits=new T.Raycaster(p,vec(0,0,1)).intersectObject(tendon,false);
    assert.equal(hits.length,2);
    assert.ok(hits[0].distance>spec.radius && hits[1].distance>hits[0].distance+1);
    for (const {entry:[x,,z]} of board.fx.pins.axes) {
      const d=q=>Math.hypot(q.x-x,q.z-z)-spec.radius-board.fx.pins.radius;
      for (const side of [-1,1]) {
        const gaps=path.filter(q=>side*(q.y+304)>12).map(d);
        const gap=Math.min(...gaps);
        assert.ok(gap>.02 && gap<.35);
      }
    }
    const crossing=path.slice(55,99).flatMap(a=>path.slice(260,312).map(b=>a.distanceTo(b)));
    const distance=Math.min(...crossing);
    assert.ok(distance>2*spec.radius && distance<1.5);
  }
});

test('拧紧器两钳口与双股同步旋转，加压全程不跳股或异常拉长',()=>{
  const n=36;
  const lengths=[];
  let angle=0,previous;
  for (let k=0;k<=n;k++) {
    const info=step('tight',.23+.59*k/n);
    assert.ok(tool.visible);
    const anchor=info.labels.find(l=>l[0]==='拧紧器');
    near(tool.worldToLocal(vec(...anchor[1])).z,5.5,1e-5);
    const path=centers();
    lengths.push(arc(path));
    for (const [side,p] of [[-1,path[0]],[1,path.at(-1)]]) {
      const tip=tool.worldToLocal(p.clone());
      near(tip.x,0,2e-5);
      near(tip.y,side*.46,2e-5);
      near(tip.z,1.25,2e-5);
    }
    if (previous) angle+=previous.angleTo(tool.quaternion);
    previous=tool.quaternion.clone();
    for (let j=0;j<50;j++) for (let i=431;i<481;i++) {
      assert.ok(path[i].distanceTo(path[j])>2*spec.radius);
    }
  }
  near(angle,2*Math.PI*spec.turns,1e-5);
  assert.ok(Math.max(...lengths)/Math.min(...lengths)<1.002);
  step('tight',1);
  assert.equal(tool.visible,false);
});

test('剪弯与屈伸保持收紧后的同一根钢丝，倒拖重建相同姿态',()=>{
  step('tight',.48);
  const partial=vertices(),grip=tool.matrixWorld.clone();
  step('tight',1);
  const locked=vertices();
  const parent=rig.nodes.get(board.fx.construct).group;
  for (const [stage,index] of [['trim',0],['trim',1],['locked'],['final']]) {
    for (const t of [0,.49,.85,1]) {
      step(stage,t,index);
      assert.equal(tool.visible,false);
      assert.deepEqual(vertices(),locked);
      assert.deepEqual(wire.matrixWorld.elements,parent.matrixWorld.elements);
      if (stage==='final' && t===.49) assert.ok(parent.quaternion.angleTo(new T.Quaternion())>.05);
    }
  }
  step('tight',.48);
  assert.deepEqual(vertices(),partial);
  assert.deepEqual(tool.matrixWorld.elements,grip.elements);
  const band=tensionBand(spec);
  assert.throws(()=>band.update('wrap',1,{index:2}));
  assert.throws(()=>band.update('tight',NaN));
});

test('钢丝下穿与回绕区不切入原始髌韧带、股四头肌腱表面',()=>{
  // The swept segment lies inside the convex hull of its two section disks.
  // Any point within r of that segment is within hypot(r,step/2) of an end.
  for (const [source,node] of [['UM13','lower'],['UM14','upper']]) {
    const g=sources.get(source),ix=g.index,p=g.getAttribute('position');
    const vertex=i=>vec().fromBufferAttribute(p,ix?ix.getX(i):i);
    for (const t of [.23,.525,.82]) {
      step('tight',t);
      const inverse=rig.nodes.get(node).group.matrixWorld.clone().invert();
      const path=centers().map(q=>q.applyMatrix4(wire.matrixWorld).applyMatrix4(inverse));
      const span=Math.max(...path.slice(1).map((q,i)=>q.distanceTo(path[i])));
      const bound=Math.hypot(spec.radius,span/2);
      const close=vec(),box=new T.Box3();
      for (let k=0;k<(ix?.count??p.count);k+=3) {
        const tri=new T.Triangle(vertex(k),vertex(k+1),vertex(k+2));
        box.setFromPoints([tri.a,tri.b,tri.c]).expandByScalar(bound);
        for (const point of path) {
          if (!box.containsPoint(point)) continue;
          tri.closestPointToPoint(point,close);
          assert.ok(close.distanceTo(point)>bound,source+' face '+k/3+' at '+t);
        }
      }
    }
  }
});

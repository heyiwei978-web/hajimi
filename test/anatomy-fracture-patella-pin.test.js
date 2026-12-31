import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import * as T from 'three';
import {loadSources,hash} from '../scripts/anatomy/fractures/sources.mjs';
import {patellaPins} from '../js/anatomy-fracture-patella-pin.mjs';
import {tensionBand} from '../js/anatomy-fracture-band.mjs';
import {fractureRig} from '../js/anatomy-fracture-rig.mjs';
import {projectionSet} from '../js/anatomy-fracture-film.mjs';

const board=JSON.parse(readFileSync(new URL('../content/anatomy/fractures/fx-patella-tension-band.json',import.meta.url),'utf8'));
const spec=board.fx.pins;
const {sources}=await loadSources(fileURLToPath(new URL('../',import.meta.url)));
const source=sources.get('UM4'),original=hash(source.attributes.position.array);
const bone=new T.Mesh(source,new T.MeshBasicMaterial({side:T.DoubleSide}));
const v=(...p)=>new T.Vector3(...p);
const near=(a,b,e=1e-5)=>assert.ok(Math.abs(a-b)<e,a+' vs '+b);
const point=(m,i=0)=>v().fromBufferAttribute(m.geometry.attributes.position,i).applyMatrix4(m.matrixWorld);
const tip=m=>point(m,m.geometry.attributes.position.count-1);
const wire=(root,i)=>root.getObjectByName('patella-pin-'+(i+1)+'-wire');
const ray=(p,d)=>new T.Raycaster(v(...p),v(...d)).intersectObject(bone,false).map(h=>h.point);
const visible=root=>{
  const names=new Set();
  root.traverseVisible(m=>{if(m.isMesh) names.add(m.userData.partOf);});
  return [...names].sort();
};

function closed(m) {
  const {index,attributes:{position:p}}=m.geometry;
  const edges=new Map(),a=v(),b=v(),c=v();
  let volume=0;
  for(let i=0;i<index.count;i+=3) {
    a.fromBufferAttribute(p,index.getX(i));
    b.fromBufferAttribute(p,index.getX(i+1));
    c.fromBufferAttribute(p,index.getX(i+2));
    assert.ok(new T.Triangle(a,b,c).getArea()>1e-7);
    volume+=a.dot(b.cross(c))/6;
    for(let k=0;k<3;k++) {
      const u=index.getX(i+k),w=index.getX(i+(k+1)%3);
      const key=Math.min(u,w)*p.count+Math.max(u,w);
      const edge=edges.get(key)||[0,0];
      edge[0]++;
      edge[1]+=u<w?1:-1;
      edges.set(key,edge);
    }
  }
  assert.ok([...edges.values()].every(([count,direction])=>count===2 && !direction));
  assert.equal(p.count-edges.size+index.count/3,2);
  assert.ok(volume>0);
  return volume;
}

function centers(m,count,skip=0) {
  const p=m.geometry.attributes.position,out=[];
  for(let j=skip;j<p.count-skip;j+=count) {
    const a=v();
    for(let i=0;i<count;i++) a.add(v().fromBufferAttribute(p,j+i));
    out.push(a.multiplyScalar(1/count).applyMatrix4(m.matrixWorld));
  }
  return out;
}

// Segment to segment, including the long central shaft between the poles.
function distance(a,b) {
  let min=Infinity;
  const at=v(),r=new T.Ray(),l=new T.Line3();
  for(let i=1;i<a.length;i++) {
    r.origin.copy(a[i-1]);
    const len=r.direction.subVectors(a[i],a[i-1]).lengthSq();
    r.direction.normalize();
    for(let j=1;j<b.length;j++) {
      const p=b[j-1],q=b[j];
      if(Math.max(p.y,q.y)<Math.min(a[i-1].y,a[i].y)-min ||
         Math.min(p.y,q.y)>Math.max(a[i-1].y,a[i].y)+min) continue;
      let d=r.distanceSqToSegment(p,q,at);
      if(at.distanceToSquared(a[i-1])>len) d=l.set(p,q).closestPointToPoint(a[i],true,at).distanceToSquared(a[i]);
      min=Math.min(min,Math.sqrt(Math.max(0,d)));
    }
  }
  return min;
}

test('右髌骨实模两条纵行通道各只穿过上下极，横断面上偏前且保持后方余量',()=>{
  assert.equal(spec.source,'UM4');
  assert.deepEqual(spec.direction,[0,-1,0]);
  assert.equal(spec.axes.length,2);
  for(const {entry,exit,tip} of spec.axes) {
    const [x,,z]=entry;
    const hits=ray([x,-260,z],spec.direction);
    assert.equal(hits.length,2);
    near(hits[0].distanceTo(v(...entry)),0);
    near(hits[1].distanceTo(v(...exit)),0);
    const [front,back]=ray([x,-304,56],[0,0,-1]);
    assert.ok(front.z-z>spec.radius && front.z-z<z-back.z);
    assert.ok(z-back.z-spec.radius>12);
    assert.ok(exit[1]+board.fx.band.travel[1]-tip[1]>4);
    for(let i=0;i<24;i++) {
      const a=i*Math.PI/12,r=spec.radius;
      const path=ray([x+r*Math.cos(a),-260,z+r*Math.sin(a)],spec.direction);
      assert.equal(path.length,2);
      assert.ok(path[0].y>-304 && path[1].y<-304);
    }
  }
  assert.equal(hash(source.attributes.position.array),original);
});

test('双针依次旋转推进，三爪夹头退出，透视沿用同一闭合网格且倒播可重复',()=>{
  const {root,update}=patellaPins(spec);
  const film=projectionSet(root);
  const names=new Set(),snapshots=[];
  root.traverse(m=>{
    if(!m.isMesh) return;
    const {partOf,role,axisIndex,xray}=m.userData;
    assert.ok(m.name.startsWith(partOf+'-') && !names.has(m.name));
    assert.ok(['implant','instrument'].includes(role) && [0,1].includes(axisIndex));
    assert.equal(typeof xray,'boolean');
    names.add(m.name);
  });
  assert.deepEqual(visible(root),[]);
  for(let i=0;i<2;i++) {
    const m=wire(root,i),g=m.geometry,axis=spec.axes[i];
    const chuck=root.getObjectByName('patella-chuck-'+(i+1));
    update('pin',.18,{index:i});
    near(point(m).distanceTo(v(...axis.entry)),0);
    near(tip(m).distanceTo(point(m)),spec.wireLength);
    const start=m.parent.rotation.y;
    const volume=closed(m);
    let last=Infinity;
    for(const t of [.18,.25,.32,.45,.52,.68,.72,.8,1]) {
      const info=update('pin',t,{index:i});
      assert.ok(info.labels.length<=2 && info.focus.every(Number.isFinite));
      const p=point(m);
      near(p.x,axis.entry[0]);
      near(p.z,axis.entry[2]);
      assert.ok(p.y<=last && p.y>=axis.tip[1]);
      last=p.y;
      near(m.parent.rotation.y,chuck.rotation.y);
      if(i===1) near(point(wire(root,0)).distanceTo(v(...spec.axes[0].tip)),0);
      film.sync();
      const proxy=film.proxy.get(m);
      assert.ok(proxy.visible && proxy.geometry===g);
    }
    assert.ok(!chuck.visible && m.parent.rotation.y-start>2*Math.PI);
    near(point(m).distanceTo(v(...axis.tip)),0);
    snapshots.push([hash(g.attributes.position.array),hash(g.attributes.color.array),volume]);
  }
  update('hold',1);
  assert.deepEqual(visible(root),['patella-pin-1','patella-pin-2']);
  update('locked',1);
  update('trim',.67,{index:1});
  update('hold',.47);
  snapshots.forEach(([p,c,volume],i)=>{
    const m=wire(root,i);
    assert.equal(hash(m.geometry.attributes.position.array),p);
    assert.equal(hash(m.geometry.attributes.color.array),c);
    near(closed(m),volume);
  });
  update('idle',0);
  assert.deepEqual(visible(root),[]);
});

test('剪切时针尾局部被压扁，夹片带走断尾后双辊再进场',()=>{
  const {root,update}=patellaPins(spec);
  for(let i=0;i<2;i++) {
    const m=wire(root,i),n=i+1;
    const offcut=root.getObjectByName('patella-offcut-'+n+'-end');
    const right=root.getObjectByName('patella-cutter-'+n+'-knife-right');
    const left=root.getObjectByName('patella-cutter-'+n+'-knife-left');
    const gap=()=>new T.Box3().setFromObject(right,true).min.x-new T.Box3().setFromObject(left,true).max.x;
    update('trim',.13,{index:i});
    const long=tip(m),wide=gap();
    assert.ok(wide>2*spec.radius);
    update('trim',.2349,{index:i});
    assert.ok(gap()<.15 && gap()>0);
    near(tip(m).distanceTo(long),0);
    closed(m);
    assert.ok(!visible(root).includes(offcut.userData.partOf));
    update('trim',.235,{index:i});
    assert.ok(visible(root).includes(offcut.userData.partOf));
    near(tip(offcut).distanceTo(long),0);
    near(point(offcut).distanceTo(tip(m)),.04);
    const cut=tip(m),clip=point(offcut);
    closed(offcut);
    update('trim',.335,{index:i});
    assert.ok(point(offcut).z-clip.z>10);
    near(tip(m).distanceTo(cut),0);
    update('trim',.43,{index:i});
    assert.deepEqual(visible(root),['patella-pin-1','patella-pin-2']);
    update('trim',.56,{index:i});
    assert.ok(visible(root).includes('patella-bender-'+n));
    near(tip(m).distanceTo(cut),0);
  }
});

test('绕行、拧紧、回弯保持针间与针丝间隙，贴骨回弯段弧长守恒',t=>{
  const {root,update}=patellaPins(spec);
  const band=tensionBand(board.fx.band);
  const strand=band.root.getObjectByName('patella-band-wire');
  const axes=()=>[0,1].map(i=>centers(wire(root,i),36,1));
  update('hold',1);
  const straight=axes();
  const space=[Infinity,Infinity];
  for(const [stage,index] of [['wrap',0],['wrap',1],['tight',0]]) {
    for(let k=1;k<=16;k++) {
      band.update(stage,k/16,{index});
      band.root.updateMatrixWorld(true);
      const line=centers(strand,10);
      straight.forEach((points,i)=>{space[i]=Math.min(space[i],distance(points,line));});
    }
  }
  band.update('locked',1);
  const loop=centers(strand,10);
  const p=source.attributes.position,idx=source.index,upper=[];
  for(let j=0;j<(idx?.count??p.count);j+=3) {
    const vertices=[0,1,2].map(k=>v().fromBufferAttribute(p,idx?idx.getX(j+k):j+k));
    if(vertices.some(a=>a.y>-292)) upper.push(new T.Triangle(...vertices));
  }
  const nearPoint=v();
  for(let i=0;i<2;i++) {
    const {tip:start,end}=spec.axes[i];
    const m=wire(root,i),geometry=m.geometry,index=geometry.index;
    const length=2*spec.bendY-start[1]-end[1]+Math.PI*spec.bendRadius;
    let closest=Infinity,baseline;
    const roll=root.getObjectByName('patella-bender-'+(i+1)+'-forming-roll');
    const mandrel=root.getObjectByName('patella-bender-'+(i+1)+'-mandrel');
    for(let k=0;k<=40;k++) {
      update('trim',.565+.325*k/40,{index:i});
      const [a,b]=axes(),path=i?b:a;
      closest=Math.min(closest,distance(a,b));
      space[i]=Math.min(space[i],distance(path,loop));
      const arclength=path.reduce((sum,q,j)=>sum+q.distanceTo(j?path[j-1]:v(...start)),0);
      near(arclength,length,.0011);
      const center=mandrel.getWorldPosition(v()),follower=roll.getWorldPosition(v());
      near(follower.distanceTo(center),spec.bendRadius+spec.radius+.855);
      if(k===0) baseline=closed(m);
      if(k===20 || k===40) near(closed(m),baseline,.01);
      assert.ok(m.geometry===geometry && geometry.index===index);
    }
    assert.ok(closest>2*spec.radius && space[i]>spec.radius+board.fx.band.radius);
    near(tip(m).distanceTo(v(...end)),0);
    let nearest=Infinity;
    for(let j=0;j<=36;j++) {
      const q=point(m,geometry.attributes.position.count-1-j);
      for(const tr of upper) nearest=Math.min(nearest,tr.closestPointToPoint(q,nearPoint).distanceTo(q));
    }
    assert.ok(nearest>.07 && nearest<.18);
    t.diagnostic('针 '+(i+1)+'，回弯针端骨面间隙 '+nearest.toFixed(4)+'，双针间隙 '+
      (closest-2*spec.radius).toFixed(4)+'，针丝间隙 '+(space[i]-spec.radius-board.fx.band.radius).toFixed(4));
  }
  update('locked',1);
  assert.deepEqual(visible(root),['patella-pin-1','patella-pin-2']);
});

test('两次屈伸时双针和钢丝都随髌骨运动，切换至早期画面后不残留器械',()=>{
  const rig=fractureRig(board,sources);
  const shot=stage=>board.shots.find(s=>s.stage===stage);
  const parent=rig.nodes.get(board.fx.construct).group;
  const members=[wire(rig.scene,0),wire(rig.scene,1),rig.scene.getObjectByName('patella-band-wire')];
  rig.pose(shot('locked'),0);
  const initial=members.map(m=>[parent.worldToLocal(point(m)),parent.worldToLocal(tip(m))]);
  const rest=point(members[0]);
  for(const stage of ['locked','final']) {
    for(const t of [.1,.32,.55,.77,.95,1]) {
      rig.pose(shot(stage),t);
      if(t===.55) assert.ok(point(members[0]).distanceTo(rest)>.15);
      members.forEach((m,i)=>{
        near(parent.worldToLocal(point(m)).distanceTo(initial[i][0]),0);
        near(parent.worldToLocal(tip(m)).distanceTo(initial[i][1]),0);
      });
    }
  }
  rig.pose(shot('check'),.4);
  const shown=new Set();
  rig.scene.traverseVisible(m=>{if(m.isMesh) shown.add(m);});
  assert.ok(members.every(m=>!shown.has(m)));
  assert.equal(hash(source.attributes.position.array),original);
});

test('拒绝错位、非平行与无法形成回弯的针道参数',()=>{
  const bad=structuredClone(spec);
  bad.axes[0].tip[2]+=.4;
  assert.throws(()=>patellaPins(bad),/geometry/);
  assert.throws(()=>patellaPins({...spec,wireLength:23}),/geometry/);
  assert.throws(()=>patellaPins({...spec,direction:[0,1,0]}),/geometry/);
  const {update}=patellaPins(spec);
  assert.throws(()=>update('pin',.5,{index:2}),/phase/);
  assert.throws(()=>update('trim',NaN,{index:0}),/phase/);
});

import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import * as T from 'three';
import {loadSources,hash} from '../scripts/anatomy/fractures/sources.mjs';
import {fractureRig} from '../js/anatomy-fracture-rig.mjs';
import {projectionAxis,projectionSet} from '../js/anatomy-fracture-film.mjs';

const board=JSON.parse(readFileSync(new URL('../content/anatomy/fractures/fx-pelvis-external-fixator.json',import.meta.url)));
const {shots,fx}=board;
const {sources}=await loadSources(fileURLToPath(new URL('../',import.meta.url)));
const before=fx.parts.map(id=>hash(sources.get(id).attributes.position.array));
const rig=fractureRig(board,sources);
const pose=(i,f)=>rig.pose(shots[i-1],f);
const find=id=>rig.scene.getObjectByName(id);
const point=([part,xyz])=>new T.Vector3(...xyz).applyMatrix4(rig.nodes.get(part).group.matrixWorld);
const gap=()=>point(shots[0].chain[0].at(-1)).distanceTo(point(shots[0].chain[1][0]));

test('two distinct rami, one rigid lateral fragment and an intact obturator opening',()=>{
  assert.equal(fx.skeletal,true);
  assert.deepEqual(fx.parts,['FMA16586','FMA16587','FMA16202','FMA24474','FMA24475']);
  assert.equal(rig.fragments.length,1);
  const {ink,cut}=rig.fragments[0];
  assert.equal(cut.loops.length,2);
  const [upper,lower]=cut.loops.map(loop=>new T.Box3().setFromPoints(loop));
  assert.ok(upper.min.y>lower.max.y+10);
  assert.equal(ink.length,4);
  pose(1,0);
  assert.equal(gap(),0);
  assert.ok(ink.every(m=>!m.visible));
  pose(1,.35);
  assert.equal(gap(),0);
  assert.ok(ink.every(m=>m.visible && m.geometry.drawRange.count>0 &&
    m.geometry.drawRange.count<m.geometry.index.count));
  pose(1,.98);
  assert.ok(gap()>20);
  assert.ok(find('FMA24474').matrixWorld.equals(find('rightWing').matrixWorld));
  assert.ok(find('FMA24475').matrixWorld.equals(new T.Matrix4()));
  assert.equal(find('clot-rightWing').visible,true);
});

test('sacral correction is local to the cloned preview, with the contralateral side unchanged',()=>{
  const source=sources.get('FMA16202'),copy=find('FMA16202').geometry;
  assert.notEqual(source,copy);
  const a=source.attributes.position,b=copy.attributes.position;
  let adjusted=0,unchanged=0;
  for(let i=0;i<a.count;i++) {
    assert.equal(a.getY(i),b.getY(i));
    assert.equal(a.getZ(i),b.getZ(i));
    const d=b.getX(i)-a.getX(i);
    if(a.getX(i)>=-12) {
      assert.equal(d,0);
      unchanged++;
    } else if(a.getX(i)<=-38) {
      assert.ok(Math.abs(d-1.8)<1e-5);
      adjusted++;
    } else assert.ok(d>=0 && d<=1.80001);
  }
  assert.ok(adjusted>0 && unchanged>0);
  assert.deepEqual(fx.parts.map(id=>hash(sources.get(id).attributes.position.array)),before);
  assert.ok(board.pending.some(s=>s.includes('骶骨右侧')));
});

test('the binder is a closed, reversible moving mesh and releases before the pin series',()=>{
  const belt=find('pelvic-binder'),g=belt.geometry,edges=new Map();
  const face=g.index,attrs=g.attributes;
  for(let j=0;j<face.count;j+=3) for(let k=0;k<3;k++) {
    const a=face.getX(j+k),b=face.getX(j+(k+1)%3);
    const edge=Math.min(a,b)*attrs.position.count+Math.max(a,b);
    edges.set(edge,(edges.get(edge)||0)+1);
  }
  assert.ok([...edges.values()].every(n=>n===2));
  const width=(i,f)=>{
    pose(i,f);
    assert.equal(belt.parent.visible,true);
    g.computeBoundingBox();
    return g.boundingBox.getSize(new T.Vector3()).x;
  };
  const wide=width(5,.91);
  const mid=width(6,.53),snapshot=hash(attrs.position.array);
  const narrow=width(6,.95);
  assert.ok(narrow<mid && mid<wide);
  assert.ok(Math.abs(g.boundingBox.getCenter(new T.Vector3()).y-fx.pelvis.belt.level)<.01);
  pose(8,.2);
  assert.equal(belt.parent.visible,false);
  width(6,.53);
  assert.equal(hash(attrs.position.array),snapshot);
  pose(4,1);
  assert.equal(belt.parent.visible,false);
});

test('rotation, closing, and alignment finish before all four pins and survive a reverse seek',()=>{
  const points=[[5,.3],[5,.9],[6,.4],[6,.9],[7,.5],[7,.9]].map(([i,t])=>{
    pose(i,t);
    return [gap(),find('rightWing').quaternion.angleTo(new T.Quaternion())];
  });
  assert.ok(points[1][1]<points[0][1]);
  for(let j=2;j<6;j++) assert.ok(points[j][0]<points[j-1][0]);
  assert.equal(points.at(-1)[0],0);
  for(const i of [22,8,11,14,18,19,21,20,22]) {
    pose(i,.74);
    assert.equal(gap(),0);
    assert.ok(find('rightWing').matrixWorld.equals(new T.Matrix4()));
    assert.equal(find('clot-rightWing').visible,false);
    assert.equal(find('leftWing').children[0].material.opacity,find('rightWing-cortex').material.opacity);
  }
  pose(3,.57);
  assert.ok(gap()>20);
  assert.equal(find('pelvic-frame').visible,false);
});

test('three pelvic views project identical world transforms including fasteners on both sides',()=>{
  const {sync,proxy}=projectionSet(rig.scene);
  const axis=fx.projections.views.map(v=>projectionAxis(v,1));
  assert.deepEqual(axis[0].toArray(),[0,0,1]);
  assert.ok(axis[1].y>0 && axis[2].y<0 && axis.every(v=>v.z>0));
  assert.deepEqual(shots.slice(17,20).map(s=>s.projection),['ap','lateral','axial']);
  const frozen=new Map();
  for(const i of [18,20,19,22]) {
    pose(i,.58);
    sync();
    const active=[];
    for(const [m,q] of proxy) {
      if(!q.visible) continue;
      assert.equal(m.geometry,q.geometry);
      assert.ok(q.matrixWorld.equals(m.matrixWorld));
      if(frozen.has(m)) assert.ok(frozen.get(m).equals(m.matrixWorld));
      else frozen.set(m,m.matrixWorld.clone());
      active.push(m);
    }
    assert.ok(active.some(m=>m.name==='FMA16202'));
    assert.equal(active.filter(m=>m.name.match(/^pelvic-pin-\d-threaded$/)).length,4);
    assert.equal(active.filter(m=>m.name.endsWith('-socket-head')).length,4);
    assert.ok(active.some(m=>m.name.endsWith('-beam')));
    assert.ok(!active.some(m=>m.name.includes('wrench') || m.name.includes('chuck')));
  }
  assert.ok(shots.at(-1).caption.includes('临时固定示意，后续确定性治疗待医学审核'));
});

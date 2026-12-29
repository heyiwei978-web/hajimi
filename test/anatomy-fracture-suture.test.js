import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {test} from 'node:test';
import {fileURLToPath} from 'node:url';
import * as T from 'three';
import {loadSources} from '../scripts/anatomy/fractures/sources.mjs';
import {fractureRig} from '../js/anatomy-fracture-rig.mjs';
import {sutureSystem} from '../js/anatomy-fracture-suture.mjs';

const path=new URL('../content/anatomy/fractures/fx-proximal-humerus-plate.json',import.meta.url);
const board=JSON.parse(readFileSync(path,'utf8'));
const {suture,plate}=board.fx;
const {sources}=await loadSources(fileURLToPath(new URL('../',import.meta.url)));
const {scene,nodes,pose}=fractureRig(board,sources);
const at=(stage,t)=>pose(board.shots.find(s=>s.stage===stage),t);
const root=scene.getObjectByName('tuberosity-suture');
const needle=root.getObjectByName('suture-pass-needle');
const [upper,lower,tunnel]=['upper','lower','tunnel'].map(id=>root.getObjectByName('suture-thread-'+id));
const vec=(...a)=>new T.Vector3(...a);
const near=(a,b,epsilon=1e-5)=>assert.ok(Math.abs(a-b)<epsilon,a+' vs '+b);
const length=points=>points.slice(1).reduce((sum,p,i)=>sum+p.distanceTo(points[i]),0);

// Sample the actual swept rings in world space; no copy of the animation's
// centreline or its easing functions is used to validate the poses.
function centers(m) {
  const columns=m===needle ? 12 : 8;
  const p=m.geometry.attributes.position;
  return Array.from({length:p.count/columns},(_,i)=>{
    const c=vec();
    for (let j=0;j<columns;j++) c.add(vec().fromBufferAttribute(p,i*columns+j));
    return c.divideScalar(columns).applyMatrix4(m.matrixWorld);
  });
}

test('弧形针针尾沿弧牵引，针尖离场后经骨线仍与两个游离端相接',()=>{
  at('align',1);
  assert.equal(root.visible,false);
  at('suturePass',.2);
  near(needle.material.roughness,.28);
  near(needle.material.metalness,.9);
  let last=0;
  for (let i=0;i<=70;i++) {
    const t=.14+i*.01;
    const info=at('suturePass',t);
    assert.ok(needle.visible && info.labels.every(l=>l[1].every(Number.isFinite)));
    const eye=centers(needle).at(-1);
    const tip=lower.visible ? centers(lower).at(-1)
      : tunnel.visible ? centers(tunnel).at(-1) : centers(upper)[0];
    const gap=eye.distanceTo(tip);
    assert.ok(gap>.09 && gap<.15,'tail gap '+gap+' at '+t);
    const draw=tunnel.visible ? length(centers(tunnel)) : 0;
    assert.ok(draw>=last-1e-6);
    last=draw;
  }
  at('suturePass',1);
  assert.equal(needle.visible,false);
  for (const m of [upper,lower,tunnel]) {
    assert.ok(m.visible && !m.userData.xray);
    assert.equal(m.userData.role,'suture');
    assert.equal(m.userData.partOf,'suture-thread');
  }
  near(centers(upper)[0].distanceTo(centers(tunnel)[0]),0);
  near(centers(lower)[0].distanceTo(centers(tunnel).at(-1)),0);
});

test('大结节移动时穿骨弧与骨块保持相对静止，双股张紧后释放',()=>{
  const fragment=nodes.get(suture.anchor).group;
  const origin=vec(...suture.center);
  let initial,slack;
  for (let i=0;i<=30;i++) {
    at('suturePull',i/30);
    const inv=fragment.matrixWorld.clone().invert();
    const arc=centers(tunnel).map(p=>p.applyMatrix4(inv));
    for (const p of arc) {
      near(p.distanceTo(origin),suture.radius);
      near(p.z,origin.z);
    }
    const start=centers(tunnel)[0];
    const line=centers(upper);
    const ratio=line[0].distanceTo(line.at(-1))/length(line);
    if (!i) {initial=start;slack=ratio;}
    if (i===15) assert.ok(ratio>slack+.04);
    if (i===30) {
      assert.ok(start.distanceTo(initial)>8);
      near(ratio,slack);
    }
  }
  const surface=fragment.getObjectByName('tuberosity-cortex');
  const cortex=new T.Mesh(surface.geometry,new T.MeshBasicMaterial({side:T.DoubleSide}));
  cortex.matrixWorld.copy(surface.matrixWorld);
  const curve=centers(tunnel);
  let hits=0;
  for (let i=1;i<curve.length;i++) {
    const d=curve[i].clone().sub(curve[i-1]);
    const span=d.length();
    hits+=new T.Raycaster(curve[i-1],d.normalize(),0,span).intersectObject(cortex,false).length;
  }
  assert.equal(hits,2);
});

test('针尾进入与离开通道时只共享接缝端环，短段和两根外线不越过端面',()=>{
  for (const [lo,hi] of [[.35,.38],[.69,.77]]) {
    for (let i=0;i<=40;i++) {
      at('suturePass',lo+(hi-lo)*i/40);
      if (!tunnel.visible) continue;
      for (const m of [tunnel,upper,lower]) {
        if (!m.visible) continue;
        const p=m.geometry.attributes.position;
        const sign=m===tunnel ? 1 : -1;
        for (let j=0;j<p.count;j++) {
          const x=sign*p.getX(j);
          assert.ok(Number.isFinite(x) && x>=-1e-7);
          if (j>=8 && j<p.count-8) assert.ok(x>0);
        }
      }
    }
  }
});

test('松弛段逐步送入两个实体孔，结扎后双股错开，线尾和已装钢板保留到终镜',()=>{
  const metal=scene.getObjectByName('plate-body-contoured');
  let platePose;
  for (let i=0;i<=50;i++) {
    const t=i/50;
    at('sutureTie',t);
    if (!i) platePose=metal.matrixWorld.clone();
    assert.deepEqual(metal.matrixWorld.elements,platePose.elements);
    const ends=[centers(upper),centers(lower)];
    for (const [j,points] of ends.entries()) {
      assert.ok(length(points)>21 && length(points)<22.4);
      const {face,back,radius}=plate.eyelets[j];
      const inside=points.filter(p=>p.x>=face[0] && p.x<=back && p.z>face[2]-1.2);
      if (t>=.56) assert.ok(inside.length>8);
      for (const v of inside) assert.ok(Math.hypot(v.y-face[1],v.z-face[2])+.16<radius);
    }
    if (i>=30) {
      for (const a of ends[0]) for (const b of ends[1]) assert.ok(a.distanceToSquared(b)>.32**2);
    }
  }
  const tied=[centers(upper),centers(lower)];
  for (const strand of tied) {
    const turns=strand.filter(p=>p.x<plate.eyelets[0].face[0]-1 && Math.abs(p.y-suture.center[1])<.6);
    assert.ok(turns.length>18);
  }
  at('final',1);
  assert.deepEqual([centers(upper),centers(lower)],tied);
});

test('任意跳转重建相同针线姿态，缺少缝线孔或活动骨块时拒绝错误配置',()=>{
  const sample=()=>{
    at('sutureTie',.517);
    return [centers(upper),centers(lower),centers(tunnel)];
  };
  const frame=sample();
  at('suturePass',.37);
  at('tempPin',.81);
  at('final',1);
  assert.deepEqual(sample(),frame);
  assert.throws(()=>sutureSystem(suture,nodes,{eyelets:[]}));
  assert.throws(()=>sutureSystem(suture,new Map(),plate));
});

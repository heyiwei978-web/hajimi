import {test} from 'node:test';
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import {readFileSync} from 'node:fs';
import * as T from 'three';
import {loadSources,hash} from '../scripts/anatomy/fractures/sources.mjs';
import {pelvicPins,pelvicTracks} from '../js/anatomy-fracture-pelvis-pin.mjs';
import {projectionSet} from '../js/anatomy-fracture-film.mjs';
import {fractureRig} from '../js/anatomy-fracture-rig.mjs';

const file=new URL('../content/anatomy/fractures/fx-pelvis-external-fixator.json',import.meta.url);
const board=JSON.parse(readFileSync(file,'utf8'));
const {fx,shots}=board;
const {sources}=await loadSources(fileURLToPath(new URL('../',import.meta.url)));
const {root,update}=pelvicPins(fx.pelvis,shots);
const shot=i=>shots.find(s=>s.stage==='pelvicPin' && s.index===i);
const part=(name,i)=>root.getObjectByName('pelvic-'+name+'-'+(i+1));
const v=(...a)=>new T.Vector3(...a);
const near=(a,b,e=1e-5)=>assert.ok(Math.abs(a-b)<e,a+' vs '+b);
const material=new T.MeshBasicMaterial({side:T.DoubleSide});
const tracks=pelvicTracks.map(data=>{
  const origin=v(...data.entry),axis=v(...data.direction);
  const x=v(1,0,0).projectOnPlane(axis).normalize(),y=axis.clone().cross(x);
  const bone=new T.Mesh(sources.get(data.source),material);
  const original=hash(bone.geometry.attributes.position.array);
  const at=t=>origin.clone().addScaledVector(axis,t);
  const hits=(r,a)=>new T.Raycaster(at(-20).addScaledVector(x,r*Math.cos(a)).addScaledVector(y,r*Math.sin(a)),
    axis).intersectObject(bone,false).map(h=>h.distance-20);
  return {...data,axis,origin,x,y,at,bone,original,hits};
});
const visible=node=>{
  const parts=new Set();
  node.traverseVisible(m=>{
    if(m.isMesh && /^pelvic-(?:pin|chips|chuck)-/.test(m.name)) parts.add(m.userData.partOf);
  });
  return [...parts].sort();
};

// Exact minimum over all triangle faces and edges for the finite portion
// of the pin inside the crest. The short entrance zone is tested separately.
function surfaceDistance(a,b,bone) {
  const {attributes:{position:p},index}=bone.geometry;
  const len=b.distanceTo(a),ray=new T.Ray(a,b.clone().sub(a).normalize());
  const tri=new T.Triangle(),pts=[tri.a,tri.b,tri.c],probe=v(),target=v();
  let result=Infinity;
  for(let i=0;i<(index?.count??p.count);i+=3) {
    pts.forEach((q,j)=>q.fromBufferAttribute(p,index?index.getX(i+j):i+j).applyMatrix4(bone.matrixWorld));
    if(ray.intersectTriangle(...pts,false,target) && target.distanceTo(a)<=len) return 0;
    for(const q of [a,b]) result=Math.min(result,q.distanceTo(tri.closestPointToPoint(q,target)));
    for(let j=0;j<3;j++) {
      ray.distanceSqToSegment(pts[j],pts[(j+1)%3],probe,target);
      if(probe.distanceTo(a)<=len+1e-9) result=Math.min(result,probe.distanceTo(target));
    }
  }
  return result;
}

test('右一右二左一左二的入点均来自独立髋骨表面，针身不穿出髂翼',t=>{
  assert.deepEqual(tracks.map(s=>s.source),['FMA16586','FMA16586','FMA16587','FMA16587']);
  for(const [i,{origin,axis,bone,at,hits,depth,radius,exposed,length}] of tracks.entries()) {
    assert.equal(Math.sign(origin.x),i<2?-1:1);
    assert.ok(origin.z>105 && origin.y>910 && axis.y<0 && axis.z<0);
    near(axis.length(),1);
    near(depth+exposed,length);
    near(hits(0,0)[0],0);
    const opening=[];
    for(const r of [radius/2,radius]) for(let k=0;k<96;k++) {
      const [front,back]=hits(r,k*Math.PI/48);
      assert.ok(front>-1.3 && front<1.4 && back>depth+10);
      opening.push(front);
    }
    const clearance=surfaceDistance(at(4),at(depth),bone)-radius;
    assert.ok(clearance>.45);
    if(i%2) {
      const prior=tracks[i-1];
      assert.ok(origin.y>prior.origin.y && origin.z<prior.origin.z);
      const segment=[prior.at(-prior.exposed),prior.at(prior.depth)];
      const outward=axis.clone().negate();
      const shaft=new T.Ray(at(depth),outward);
      const handle=new T.Ray(at(-exposed+9.5),outward);
      assert.ok(shaft.distanceSqToSegment(...segment)>(2*radius)**2);
      assert.ok(handle.distanceSqToSegment(...segment)>(17.5+radius)**2);
    }
    t.diagnostic('第'+(i+1)+'针入口轴向范围 '+Math.min(...opening).toFixed(3)+' 至 '+
      Math.max(...opening).toFixed(3)+'，针身与髂翼表面的最小余量 '+clearance.toFixed(4));
  }
});

test('外固定针有封闭螺旋工作段、夹持杆与尾部六方，部件和轴号可追踪',()=>{
  const names=new Set();
  root.traverse(m=>{
    if(!m.isMesh) return;
    const {role,partOf,axisIndex,xray}=m.userData;
    assert.ok([0,1,2,3].includes(axisIndex));
    assert.ok(['implant','instrument','other'].includes(role));
    assert.equal(xray,role!=='other');
    assert.ok(m.name.startsWith(partOf+'-') && !names.has(m.name));
    names.add(m.name);
  });
  for(const [i,{length,depth,radius}] of tracks.entries()) {
    const mesh=part('pin',i).children[0],g=mesh.geometry;
    const {index,attributes:{position:p}}=g;
    const edges=new Map();
    for(let j=0;j<index.count;j+=3) for(let k=0;k<3;k++) {
      const a=index.getX(j+k),b=index.getX(j+(k+1)%3);
      const key=Math.min(a,b)*p.count+Math.max(a,b);
      const e=edges.get(key)||[0,0];
      e[0]++;
      e[1]+=a<b?1:-1;
      edges.set(key,e);
    }
    assert.ok([...edges.values()].every(([n,d])=>n===2 && d===0));
    assert.equal(p.count-edges.size+index.count/3,2);
    near(g.boundingBox.min.z,-length);
    near(g.boundingBox.max.z,0);
    assert.ok(g.attributes.normal.array.every(Number.isFinite));
    const radial=i=>Math.hypot(p.getX(i),p.getY(i));
    const range=row=>{
      const values=Array.from({length:30},(_,k)=>radial(1+row*30+k));
      return Math.max(...values)-Math.min(...values);
    };
    assert.ok(range(1)>.2 && range(40)>.46);
    for(let j=0;j<p.count;j++) {
      assert.ok(radial(j)<radius+1e-5);
      if(p.getZ(j)>=-length+8 && p.getZ(j)<=-depth-2) near(radial(j),radius);
    }
    const proxy=new T.Mesh(g,material);
    for(let station=10;station<length-depth-9;station+=6) {
      const hit=new T.Raycaster(v(10,0,-depth-station),v(-1,0,0)).intersectObject(proxy)[0];
      near(hit.point.x,radius);
    }
  }
});

test('进入髂嵴后按导程旋进，夹头同轴同步，微小骨屑从实测皮质表面附近逸出',()=>{
  const film=projectionSet(root);
  for(const [i,{origin,axis,depth,at,pitch,length,hits}] of tracks.entries()) {
    const pin=part('pin',i),chuck=part('chuck',i),chips=part('chips',i);
    const active=shot(i);
    update(active,0);
    assert.equal(visible(root).length,i);
    update(active,.18);
    near(pin.getWorldPosition(v()).distanceTo(origin),0);
    const start=pin.rotation.z;
    let last=0,count=0;
    for(const t of [.18,.24,.32,.46,.53,.65,.78]) {
      const info=update(active,t);
      const leading=pin.getWorldPosition(v());
      const s=leading.clone().sub(origin).dot(axis);
      assert.ok(s>=last-1e-6 && s<=depth+1e-6);
      last=s;
      near(leading.distanceTo(at(s)),0);
      near((pin.rotation.z-start)*pitch/(2*Math.PI),s);
      near(chuck.rotation.z,pin.rotation.z);
      near(chuck.position.z,s-length+9.5);
      assert.ok(info.tools.includes(i<2?'右侧':'左侧') && info.labels.length===2);
      assert.ok(info.focus.every(Number.isFinite));
      chips.traverseVisible(m=>{
        if(!m.isMesh) return;
        count++;
        const {x,y,z}=m.position;
        const [entry]=hits(Math.hypot(x,y),Math.atan2(y,x));
        assert.ok(entry-z>.5*m.scale.x+.15);
      });
      film.sync();
      const proxy=film.proxy.get(pin.children[0]);
      assert.ok(proxy.visible && proxy.geometry===pin.children[0].geometry);
      assert.ok(proxy.matrix.equals(pin.children[0].matrixWorld));
    }
    assert.ok(count>0);
    near(last,depth);
    const before=chuck.position.z;
    update(active,.925);
    assert.ok(chuck.position.z<before-10);
    near(pin.position.z,depth);
    update(active,1);
    assert.ok(!chuck.visible && !chips.visible);
    assert.equal(visible(root).length,i+1);
  }
});

test('复位后在原始髋骨坐标置针，连接杆和锁紧工序保留四针，倒放清除后续器械',()=>{
  const rig=fractureRig(board,sources);
  const ready=shots.indexOf(shot(0))+3;
  const placements=tracks.map(({at,depth})=>at(depth));
  for(const s of shots.slice(ready)) {
    rig.pose(s,1);
    assert.equal(visible(rig.scene).length,4);
    placements.forEach((p,i)=>{
      const wire=rig.scene.getObjectByName('pelvic-pin-'+(i+1)+'-threaded');
      near(wire.getWorldPosition(v()).distanceTo(p),0);
    });
  }
  for(const i of [3,2,1,0]) {
    rig.pose(shot(i),.46);
    const bone=rig.scene.getObjectByName(i<2?'rightWing-cortex':'FMA16587');
    const {at,depth,axis,origin,radius}=tracks[i];
    const copy=new T.Mesh(bone.geometry,material);
    copy.matrixWorld.copy(bone.matrixWorld);
    const hit=new T.Raycaster(at(-12),axis,0,22).intersectObject(copy,false)[0];
    near(hit.point.distanceTo(origin),0,.0001);
    assert.ok(surfaceDistance(at(4),at(depth),copy)-radius>.45);
    assert.ok(!visible(rig.scene).includes('pelvic-pin-'+(i+2)));
  }
  rig.pose(shots[0],.53);
  assert.deepEqual(visible(rig.scene),[]);
  for(const {bone,original} of tracks) assert.equal(hash(bone.geometry.attributes.position.array),original);
  assert.throws(()=>pelvicPins(fx.pelvis,shots.filter(s=>s!==shot(1))),/sequence/);
  assert.throws(()=>update(shot(2),NaN),/progress/);
});

import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import * as T from 'three';
import {loadSources,hash} from '../scripts/anatomy/fractures/sources.mjs';
import {plateFrame,plateClearance,lead} from '../js/anatomy-fracture-plating.mjs';
import {plateSystem} from '../js/anatomy-fracture-plate.mjs';
import {fractureRig} from '../js/anatomy-fracture-rig.mjs';
import {projectionSet} from '../js/anatomy-fracture-film.mjs';

const file=new URL('../content/anatomy/fractures/fx-calcaneus-plate.json',import.meta.url);
const board=JSON.parse(readFileSync(file,'utf8'));
const {sources}=await loadSources(fileURLToPath(new URL('../',import.meta.url)));
const source=sources.get('UM35'),original=hash(source.attributes.position.array);
const spec=board.fx.plate,frame=plateFrame(spec),{holes,scale}=frame;
const [pin]=plateFrame({...spec,holes:[spec.pin]}).holes;
const {root,update}=plateSystem(spec,source);
const rig=fractureRig(board,sources);
const step=(stage,index)=>board.shots.find(s=>s.stage===stage && s.index===index);
const get=name=>root.getObjectByName('plate-'+name);
const v=(...p)=>new T.Vector3(...p);
const near=(a,b,e=1e-5)=>assert.ok(Math.abs(a-b)<e,a+' vs '+b);
const cover=new T.MeshBasicMaterial({side:T.DoubleSide});
const bone=new T.Mesh(source,cover);
const point=m=>m.getWorldPosition(v());
const visible=node=>{
  const parts=new Set();
  node.traverseVisible(m=>{
    if(m.isMesh && m.name.startsWith('plate-')) parts.add(m.userData.partOf);
  });
  return [...parts].sort();
};

// Exact finite segment versus triangle distance. Include endpoint projections
// and edge minima, so clearance is independent of screw spin and frame rate.
function distance(a,b,mesh) {
  const {index,attributes:{position:p}}=mesh.geometry;
  const length=b.distanceTo(a),ray=new T.Ray(a,b.clone().sub(a).normalize());
  const tri=new T.Triangle(),vertices=[tri.a,tri.b,tri.c],onAxis=v(),onFace=v();
  let min=Infinity;
  for(let i=0;i<(index?.count??p.count);i+=3) {
    vertices.forEach((q,k)=>q.fromBufferAttribute(p,index?index.getX(i+k):i+k).applyMatrix4(mesh.matrixWorld));
    if(ray.intersectTriangle(...vertices,false,onFace) && onFace.distanceTo(a)<=length) return 0;
    min=Math.min(min,a.distanceToSquared(tri.closestPointToPoint(a,onFace)),
      b.distanceToSquared(tri.closestPointToPoint(b,onFace)));
    for(let k=0;k<3;k++) {
      ray.distanceSqToSegment(vertices[k],vertices[(k+1)%3],onAxis,onFace);
      if(onAxis.distanceTo(a)<=length+1e-9) min=Math.min(min,onAxis.distanceToSquared(onFace));
    }
  }
  return Math.sqrt(min);
}

test('外侧板为单一闭合曲面，四个工作孔和两个板窗全部贯通',t=>{
  assert.equal(spec.source,'UM35');
  assert.equal(holes.length,4);
  update('locked',1);
  const body=get('body-contoured'),g=body.geometry;
  const {index,attributes:{position:p}}=g;
  const edges=new Map(),adjacent=Array.from({length:p.count},()=>[]);
  for(let i=0;i<index.count;i+=3) for(let k=0;k<3;k++) {
    const a=index.getX(i+k),b=index.getX(i+(k+1)%3);
    const key=Math.min(a,b)*p.count+Math.max(a,b);
    const edge=edges.get(key)||[0,0];
    edge[0]++;
    edge[1]+=a<b?1:-1;
    edges.set(key,edge);
    adjacent[a].push(b);
  }
  const seen=new Set([0]);
  for(const a of seen) for(const b of adjacent[a]) seen.add(b);
  assert.equal(seen.size,p.count);
  assert.ok([...edges.values()].every(([n,d])=>n===2 && !d));
  assert.equal(p.count-edges.size+index.count/3,2-2*(holes.length+2));
  const report=plateClearance(spec,source,g);
  assert.equal(report.intrusions,0);
  assert.ok(report.min>.07 && report.min<.16 && g.userData.maxVertexGap<.32);
  const radii=holes.map(h=>distance(h.at(0),h.at(h.length),body)/scale);
  assert.ok(radii.every(r=>r>2.17 && r<2.23));
  const pinGap=distance(pin.at(-190),pin.at(pin.length),body)-.485*scale;
  assert.ok(pinGap>3);
  const through=w=>frame.x.clone().multiplyScalar(-29).addScaledVector(frame.y,739).addScaledVector(frame.z,w);
  assert.ok(distance(through(-140),through(-60),body)>1.2);
  assert.equal(hash(source.attributes.position.array),original);
  t.diagnostic('板底最小投影间隙 '+report.min.toFixed(4)+'，临时针与板窗净间隙 '+pinGap.toFixed(4));
});

test('实模钉道分别覆盖后关节面骨块、外侧壁、结节与前段，远端留在骨内',t=>{
  rig.pose(step('locked'),1);
  const fragments=[];
  rig.scene.traverse(m=>{
    if(m.userData.role!=='fragment') return;
    const copy=new T.Mesh(m.geometry,cover);
    copy.name=m.name;
    copy.matrixWorld.copy(m.matrixWorld);
    fragments.push(copy);
  });
  const path=h=>new T.Raycaster(h.at(0),h.inward,0,h.length*scale).intersectObjects(fragments,false)
    .map(hit=>hit.object.name);
  const wall=['wall-cortex','wall-bed','body-to-wall-bed'];
  assert.deepEqual(path(pin),wall);
  assert.deepEqual(holes.map(path),[
    ['body-cortex','body-to-facet-rim','facet-rim'],wall,['tuber-cortex'],['body-cortex']
  ]);
  assert.ok(holes[1].inward.dot(frame.x)>.3 && holes[1].inward.dot(frame.z)>.9);
  const facet=fragments.find(m=>m.name==='facet-cortex'),talus=rig.scene.getObjectByName('UM34');
  const cube=rig.scene.getObjectByName('UM37');
  for(const [i,h] of holes.entries()) {
    // Use the longest feed (guide) with the maximum shaft radius (crest).
    const face=h.at(0),tip=h.at(h.length+1.5),r=1.9*scale;
    const joint=distance(face,tip,facet)-r,clear=distance(face,tip,talus)-r;
    const hits=new T.Raycaster(face,h.inward).intersectObject(bone,false);
    assert.equal(hits.length,2);
    assert.ok(hits[0].distance<h.length*scale && hits[1].distance>tip.distanceTo(face)+1.3);
    assert.ok(distance(h.at(h.length),tip,bone)>r+.75);
    assert.ok(joint>.58 && clear>3.3 && distance(face,tip,cube)>r+5);
    if(i<2) t.diagnostic('第'+(i+1)+'孔工作包络至后关节面外皮和距骨的余量 '+
      joint.toFixed(4)+' / '+clear.toFixed(4));
  }
});

test('临时针先固定外侧壁，钢板滑入时针不动，锁定四孔后沿同一板窗拔出',()=>{
  const names=new Set();
  root.traverse(m=>{
    if(!m.isMesh) return;
    const {partOf,role,xray}=m.userData;
    assert.ok(m.name.startsWith(partOf+'-') && !names.has(m.name));
    assert.ok(['implant','instrument','other'].includes(role) && typeof xray==='boolean');
    names.add(m.name);
  });
  const temp=get('temp-tri-point'),body=get('body-contoured');
  assert.equal(temp.userData.axisIndex,4);
  update('platePin',.53);
  assert.deepEqual(visible(root),['plate-temp','plate-temp-chuck']);
  update('platePin',1);
  const end=point(temp);
  near(end.distanceTo(pin.at(pin.length)),0);
  for(const t of [0,.18,.35,.6,.78,1]) {
    update('plate',t);
    assert.deepEqual(visible(root),['plate-body','plate-temp']);
    near(point(temp).distanceTo(end),0);
    assert.ok(point(body).cross(frame.z).length()<1e-6);
    assert.ok(distance(pin.at(-190),pin.at(pin.length),body)>3);
  }
  for(const i of [0,1,2,3]) for(const t of [0,.12,.32,.54,.78,.97,1]) {
    update('plateHole',t,{index:i});
    near(point(temp).distanceTo(end),0);
    assert.ok(visible(root).includes('plate-temp'));
  }
  const locked=['plate-body','plate-screw-1','plate-screw-2','plate-screw-3','plate-screw-4'];
  update('locked',0);
  assert.deepEqual(visible(root),locked.concat('plate-temp'));
  update('locked',.23);
  const travel=point(temp).sub(end);
  assert.ok(travel.dot(frame.z)<-20 && travel.cross(frame.z).length()<1e-6);
  update('locked',.38);
  assert.deepEqual(visible(root),locked);
  for(const stage of ['closeFlap','closeDeep','closeSkin','final']) {
    rig.pose(step(stage),.04);
    assert.deepEqual(visible(rig.scene),locked);
  }
  update('idle',0);
  assert.deepEqual(visible(root),[]);
});

test('逐孔推进、测深、按导程旋入和撤针可倒播，载距突方向带待审核标识',()=>{
  const film=projectionSet(root);
  for(const [i,h] of holes.entries()) {
    const k=i+1,shot={index:i};
    for(const [t,tool] of [[.12,'wire'],[.311,'drill'],[.535,'gauge'],[.755,'driver'],[.945,'wire']]) {
      const info=update('plateHole',t,shot);
      if(i===1) assert.match(info.tools,/载距突方向示意.*待审核/);
      assert.ok(visible(root).includes('plate-'+tool+'-'+k));
      assert.ok(info.labels.length<=3 && info.focus.every(Number.isFinite));
      const node=get(tool+'-'+k);
      assert.ok(point(node).sub(h.at(0)).cross(h.inward).length()<1e-5);
      film.sync();
      root.traverseVisible(m=>{
        if(m.isMesh && m.userData.xray) assert.equal(film.proxy.get(m).geometry,m.geometry);
      });
    }
    const poses=[];
    const bolt=get('screw-'+k),driver=get('driver-'+k);
    for(const t of [.71,.79]) {
      update('plateHole',t,shot);
      near(driver.rotation.z,bolt.rotation.z);
      poses.push([bolt.position.z,bolt.rotation.z]);
    }
    const [a,b]=poses;
    assert.ok(b[0]>a[0]);
    near((b[1]-a[1])*lead/(2*Math.PI),b[0]-a[0]);
    update('plateHole',1,shot);
    near(point(bolt).distanceTo(h.at(0)),0);
    assert.ok(!visible(root).includes('plate-wire-'+k));
    update('locked',1);
    update('plateHole',.71,shot);
    near(bolt.rotation.z,a[1]);
  }
  assert.throws(()=>update('plateHole',.5,{index:4}),/Unknown plate hole/);
  assert.equal(hash(source.attributes.position.array),original);
});

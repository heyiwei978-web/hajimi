// Run with node scripts/anatomy/fractures/case-data/forearm-axis.mjs [repo] [storyboard].
// Test the full swept angle independently of the timed collision audit. The two
// sets are rigid internally. Only distances across sets can change during a turn.
import {readFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {hash,loadSources,localImport,poseHash} from '../sources.mjs';

const repo=resolve(process.argv[2] ?? fileURLToPath(new URL('../../../../',import.meta.url)));
const id='fx-forearm-both-bone-plate';
const path=process.argv[3] ?? join(repo,'content/anatomy/fractures/'+id+'.json');
const board=JSON.parse(readFileSync(path,'utf8').replace(/^\uFEFF/,''));
const shot=board.shots.at(-1);
if (board.id!==id || shot.stage!=='final') throw Error('Expected the forearm turn');
const {sources,log}=await loadSources(repo);
const T=await localImport(repo,'node_modules/three/build/three.module.js');
const {fractureRig}=await localImport(repo,'js/anatomy-fracture-rig.mjs');
const {scene,pose,clock}=fractureRig(board,sources);
const turn=board.fx.turn;
const vec=(...v)=>new T.Vector3(...v);
const pivot=vec(...turn.pivot),axis=vec(...turn.axis).normalize();
const angles=turn.keys.map(([,angle])=>angle);
const range=[Math.min(...angles),Math.max(...angles)];
if (!(range[0]<0 && range[1]>0 && angles[0]===0 && angles.at(-1)===0 &&
    range[0]>-180 && range[1]<180)) throw Error('Turn must return to neutral');
const frameCount=Math.ceil(shot.seconds*24);
const frames=new Set(Array.from({length:frameCount+1},(_,i)=>i/frameCount));
const keys=new Map();
for (const [time,angle] of turn.keys) {
  const t=(clock.time(time)-clock.elapsed(shot,0))/shot.seconds;
  if (t < -1e-10 || t>1+1e-10) throw Error('Turn outside final shot');
  keys.set(t,angle);
  frames.add(t);
}

const fixed=[],rotating=[],references=new Map();
const group=scene.getObjectByName('axial-turn');
const fingerprint=g=>hash(g.attributes.position.array)+(g.index?hash(g.index.array):'');
let radius=0;
pose(shot,0);
scene.traverseVisible(m=>{
  if (!m.isMesh) return;
  const moves=!!group.getObjectById(m.id);
  const g=m.geometry,p=g.attributes.position,ix=g.index;
  references.set(m,{moves,base:m.matrixWorld.clone(),shape:fingerprint(g)});
  const vertices=Array.from({length:p.count},(_,i)=>vec().fromBufferAttribute(p,i).applyMatrix4(m.matrixWorld));
  const point=i=>vertices[ix?ix.getX(i):i];
  const faces=[];
  if (moves) for (const v of vertices) {
    radius=Math.max(radius,v.clone().sub(pivot).projectOnPlane(axis).length());
  }
  for (let i=0;i<(ix?.count??p.count);i+=3) {
    const points=[point(i),point(i+1),point(i+2)];
    const tri=new T.Triangle(...points);
    if (!tri.getArea()) continue;
    const item={points,tri,box:new T.Box3().setFromPoints(points),name:m.name};
    if (moves) faces.push(item);
    else fixed.push(item);
  }
  if (moves) rotating.push({name:m.name,vertices,faces,original:vertices.map(v=>v.clone())});
});
const names=rows=>[...new Set(rows.map(r=>r.name))].sort();
function verifySet(rows,prefix,adjacent) {
  const expected=[adjacent,prefix+'-plate-body-contoured'];
  for (const segment of ['Prox','Dist']) for (const layer of ['cortex','rim','bed']) {
    expected.push(prefix+segment+'-'+layer);
  }
  for (let i=1;i<=4;i++) expected.push(prefix+'-plate-screw-'+i+'-cannulated');
  if (names(rows).join()!==expected.sort().join()) throw Error('Unexpected mesh set for '+prefix);
}
verifySet(rotating,'r','FMA23889');
verifySet(fixed,'u','FMA23130');

// Check the actual rig at frame times and all extrema before using a rigid sweep.
let maxError=0;
for (const t of frames) {
  pose(shot,t);
  const q=group.quaternion;
  const angle=2*Math.atan2(axis.dot(vec(q.x,q.y,q.z)),q.w);
  const degrees=angle*180/Math.PI;
  if (degrees<range[0]-1e-8 || degrees>range[1]+1e-8 ||
      (keys.has(t) && Math.abs(degrees-keys.get(t))>1e-8)) throw Error('Angle mismatch at '+t);
  const rotation=new T.Matrix4().makeRotationAxis(axis,angle);
  rotation.setPosition(pivot.clone().sub(pivot.clone().applyMatrix4(rotation)));
  let count=0;
  scene.traverseVisible(m=>{
    if (!m.isMesh) return;
    const ref=references.get(m);
    if (!ref || ref.shape!==fingerprint(m.geometry)) throw Error('Unexpected surface '+m.name);
    const predicted=ref.moves?rotation.clone().multiply(ref.base):ref.base;
    const error=Math.max(...predicted.elements.map((v,i)=>Math.abs(v-m.matrixWorld.elements[i])));
    if (!(error<1e-8)) throw Error('Rigid transform mismatch '+m.name+' at '+t);
    maxError=Math.max(maxError,error);
    count++;
  });
  if (count!==references.size) throw Error('Missing mesh at '+t);
}

function tree(rows) {
  const box=new T.Box3();
  for (const item of rows) box.union(item.box);
  if (rows.length<10) return {box,rows};
  const size=box.getSize(vec()).toArray();
  const key=['x','y','z'][size.indexOf(Math.max(...size))];
  const center=p=>p.box.min[key]+p.box.max[key];
  rows.sort((a,b)=>center(a)-center(b));
  const i=rows.length>>1;
  return {box,left:tree(rows.slice(0,i)),right:tree(rows.slice(i))};
}
const staticTree=tree(fixed);
const ray=new T.Ray(),hit=vec(),u=vec(),v=vec(),n=vec(),d=vec(),cross=vec();
// Check segment/triangle crossings and all vertex/face distances. The only
// remaining interior minima are perpendiculars common to two skew edges.
function distance2(a,b) {
  let best=Infinity;
  for (const [x,y] of [[a,b],[b,a]]) for (let i=0;i<3;i++) {
    const from=x.points[i],to=x.points[(i+1)%3];
    ray.origin.copy(from);
    ray.direction.subVectors(to,from).normalize();
    if (ray.intersectTriangle(...y.points,false,hit) &&
        from.distanceToSquared(hit)<=from.distanceToSquared(to)) return 0;
    best=Math.min(best,y.tri.closestPointToPoint(from,hit).distanceToSquared(from));
    if (x!==a) continue;
    u.subVectors(to,from);
    for (let j=0;j<3;j++) {
      d.subVectors(y.points[j],from);
      v.subVectors(y.points[(j+1)%3],y.points[j]);
      const denominator=n.crossVectors(u,v).lengthSq();
      if (!denominator) continue;
      const s=cross.crossVectors(d,v).dot(n);
      const t=cross.crossVectors(d,u).dot(n);
      if (s>=0 && s<=denominator && t>=0 && t<=denominator) {
        best=Math.min(best,d.dot(n)**2/denominator);
      }
    }
  }
  return best;
}
function boxDistance2(a,b) {
  const x=Math.max(0,a.min.x-b.max.x,b.min.x-a.max.x);
  const y=Math.max(0,a.min.y-b.max.y,b.min.y-a.max.y);
  const z=Math.max(0,a.min.z-b.max.z,b.min.z-a.max.z);
  return x*x+y*y+z*z;
}
function measure(degrees) {
  const q=new T.Quaternion().setFromAxisAngle(axis,degrees*Math.PI/180);
  let best=Infinity,pair;
  function visit(node,face) {
    if (boxDistance2(node.box,face.box)>=best) return;
    if (!node.rows) {
      visit(node.left,face);
      visit(node.right,face);
      return;
    }
    for (const row of node.rows) {
      if (boxDistance2(row.box,face.box)>=best) continue;
      const d2=distance2(face,row);
      if (!Number.isFinite(d2)) throw Error('Invalid triangle pair');
      if (d2<best) {best=d2;pair=[face.name,row.name];}
    }
  }
  for (const m of rotating) {
    for (const [i,p] of m.vertices.entries()) {
      p.copy(m.original[i]).sub(pivot).applyQuaternion(q).add(pivot);
    }
    for (const f of m.faces) {
      f.box.setFromPoints(f.points);
      visit(staticTree,f);
    }
  }
  if (!pair || !(best>0)) throw Error('Contact at '+degrees+' '+pair);
  return {degrees,pair,distance:Math.sqrt(best)};
}

const intervals=Math.ceil((range[1]-range[0])/.25);
const step=(range[1]-range[0])/intervals;
let closest;
for (let i=0;i<=intervals;i++) {
  const sample=measure(range[0]+i*step);
  if (!closest || sample.distance<closest.distance) closest=sample;
}
// Every triangle lies within the same radial bound as its vertices. The turn
// to the nearest sample is at most step/2, giving a maximum chord length.
const maxMotion=2*radius*Math.sin(step*Math.PI/720);
const lowerBound=closest.distance-maxMotion;
if (!(lowerBound>1e-6)) throw Error('Insufficient clearance to bound the full arc');
console.log(JSON.stringify({id,poseSha256:poseHash(board),sourceSha256:log.sources.body.sha256,
  units:log.units,axis:axis.toArray(),pivot:turn.pivot,angles,range,frames:frames.size,maxError,
  step,poses:intervals+1,radius,maxMotion,closest,lowerBound,moving:names(rotating),fixed:names(fixed)}));

import * as T from 'three';
import {painted,ramp,unit,vector} from './anatomy-fracture-bone.mjs';

// Cartilage and native bone in this specimen have overlapping triangles.
// Transfer a surface finish to the posterior cortex in the vicinity of
// the segmented cartilage. Never draw a second intersecting shell.
export function cartilageRegion(g,tolerance) {
  const points=g.attributes.position;
  const bins=new Map(), cell=3;
  const key=(x,y,z)=>x+1024*y+1048576*z;
  const add=(p,x,y,z)=>{
    const n=key(x,y,z);
    if(!bins.has(n)) bins.set(n,[]);
    bins.get(n).push(p);
  };
  for(let i=0;i<points.count;i++) {
    const p=new T.Vector3().fromBufferAttribute(points,i);
    const [x,y,z]=p.toArray().map(v=>Math.floor(v/cell));
    for(let a=-1;a<=1;a++) for(let b=-1;b<=1;b++) for(let c=-1;c<=1;c++) add(p,x+a,y+b,z+c);
  }
  return p=>{
    const n=key(Math.floor(p.x/cell),Math.floor(p.y/cell),Math.floor(p.z/cell));
    return bins.get(n)?.some(q=>p.distanceToSquared(q)<=tolerance*tolerance) || false;
  };
}

const z=unit([0,0,1]);
function handpiece(parent,id,suction) {
  const g=new T.Group();
  g.name='patella-'+id;
  parent.add(g);
  function part(name,geometry,kind) {
    const m=painted(geometry,g.name+'-'+name,kind,'instrument',g);
    m.userData.xray=true;
    return m;
  }
  const turn=(name,profile,kind='steel')=>part(name,
    new T.LatheGeometry(profile.map(p=>new T.Vector2(...p)),24).rotateX(Math.PI/2),kind);
  // Open annular suction lumen, blunt rolled lip and flared coupling.
  if(suction) {
    turn('cannula',[[.7,0],[.91,.085],[1.01,.36],[.99,.74],[.96,24],[1.1,25],[1.7,27.8],
      [1.77,29],[.78,29],[.68,27],[.62,.41],[.64,.12],[.7,0]]);
    turn('lumen',[[.62,.94],[.64,1.4],[.63,11],[.5,11],[.5,1],[.62,.94]],'grip');
  } else {
    const tip=part('ball',new T.SphereGeometry(.82,24,14),'edge');
    tip.scale.z=1.15;
    turn('probe',[[.43,.58],[.51,.89],[.45,6],[.58,22],[.62,31],[1.09,35],
      [1.51,36.21],[1.52,38],[.34,38],[.34,.61],[.43,.58]]);
  }
  const base=suction?29:38;
  const grip=turn('grip',[[1.22,0],[1.83,0],[2.35,.78],[2.61,2.7],[2.2,8],[2.2,17],
    [2.9,32],[2.78,34],[1.2,35],[.7,34],[.84,1],[1.22,0]],'grip');
  grip.position.z=base;
  for(const [i,d] of [1.52,2.6,6,7.4,8.8,10.2,11.6,13,14.4,15.8,31.6].entries()) {
    const collar=part('flute-'+i,new T.TorusGeometry(d>28?2.86:d<4?2.56:2.25,.146,8,24),'steel');
    collar.position.z=base+d;
  }
  return g;
}

function shift(f,from,to,incoming) {
  const u=T.MathUtils.clamp((f-from)/(to-from),0,1);
  return (incoming?1-u:u)**3;
}

export function jointInspection(spec) {
  const root=new T.Group();
  root.name='joint-exam';
  const nozzle=handpiece(root,'aspirator',true),probe=handpiece(root,'examiner',false);
  const front=vector(spec.front),rear=vector(spec.rear);
  const across=unit(spec.across);
  const point=new T.Vector3();
  function update(stage,t) {
    const clean=stage==='clean', check=stage==='check';
    root.visible=clean || check;
    nozzle.visible=clean && t>.005 && t<.525;
    probe.visible=clean && t>.526 && t<.994 || check && t>.005 && t<.996;
    if(nozzle.visible) {
      const offset=shift(t,.005,.245,true)+shift(t,.421,.525,false);
      nozzle.position.copy(front).addScaledVector(z,offset*142-.64*ramp(t,.269,.421));
      nozzle.rotation.z=.19*ramp(t,.17,.46);
    }
    if(!root.visible) return;
    if(clean) {
      const offset=shift(t,.526,.703,true)+shift(t,.865,.994,false);
      probe.quaternion.identity();
      probe.position.copy(rear).addScaledVector(z,offset*149);
      probe.position.x-=4.8*ramp(t,.692,.883);
      probe.position.y+=1.45*ramp(t,.696,.83);
      const first=t<.525;
      point.copy(first?nozzle.position:probe.position);
      if(!nozzle.visible && !probe.visible) return;
      return {tools:first?'吸引管 · 清理少量血肿':'球头探针 · 经断端间隙观察',
        labels:[[first?'吸引管口':'探针球头',point.toArray(),'right',.32],
          ['骨折间隙',spec.bed,'left',.64,'lower','#ffc584']]};
    }
    probe.quaternion.setFromUnitVectors(z,across);
    const sweep=ramp(t,.248,.762);
    const offset=shift(t,.005,.292,true)+shift(t,.766,.996,false);
    probe.position.copy(vector(spec.check)).addScaledVector(across,offset*143);
    probe.position.y-=5.6*sweep;
    probe.position.z+=.08*Math.sin(sweep*Math.PI);
    const labels=[['上段关节缘',spec.mark,'left',.32,'upper','#ffc584']];
    if(probe.visible) labels.push(['球头探针',probe.position.toArray(),'right',.61]);
    return {labels,tools:'髌后缘探查示意 · 保持夹持'};
  }
  return {root,update};
}

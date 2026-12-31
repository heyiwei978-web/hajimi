import * as T from 'three';
import {painted,vector,ramp,clamp} from './anatomy-fracture-bone.mjs';

// The broad, slightly cupped lip becomes a tapered shank. Each station is
// [distance along handle, half breadth, half depth, offset, flute depth].
export function loft(rows) {
  const xyz=[],index=[],n=48;
  rows.forEach(([z,w,h,offset=0,rib=0],j)=>{
    for(let i=0;i<n;i++) {
      const a=2*Math.PI*i/n;
      const radius=1-rib*(.5+.5*Math.cos(8*a));
      const x=w*radius*Math.cos(a),y=h*radius*Math.sin(a);
      xyz.push(x,y+offset,z);
      if(!j) continue;
      const k=(j-1)*n+i,r=(j-1)*n+(i+1)%n;
      index.push(k,r,r+n,k,r+n,k+n);
    }
  });
  const last=xyz.length/3-n;
  for(let i=1;i<n-1;i++) index.push(0,i+1,i,last,last+i,last+i+1);
  const g=new T.BufferGeometry();
  g.setAttribute('position',new T.Float32BufferAttribute(xyz,3));
  g.setIndex(index);
  g.computeVertexNormals();
  return g;
}

export function leverSystem(spec,nodes) {
  const parent=nodes.get(spec.anchor).group;
  const root=new T.Group();
  root.name=spec.name;
  const origin=vector(spec.point);
  const attach=(part,rows,material)=>{
    const mesh=painted(loft(rows),root.name+'-'+part,material,'instrument',root);
    mesh.userData.xray=true;
  };
  attach('blade',[[0,.37,.105,.38],[.16,1,.21,.35],[.54,1.66,.27,.33],
    [1.25,2.12,.36,.22],[3,2.34,.48,.02],[6,2.47,.62,-.33],
    [9,2.25,.82,-.72],[14,1.89,1.07,-1.24],[19,1.78,1.49,-1.48],
    [22,1.78,1.78,-1.5],[45,2,2,-1.5],[46,2.36,2.36,-1.5],
    [48,2.45,2.45,-1.5]],'edge');
  const ring=(a,b,r)=>[[a,r-.35,r-.35,-1.5],[a+.24,r,r,-1.5],
    [b-.24,r,r,-1.5],[b,r-.35,r-.35,-1.5]];
  attach('ferrule',[...ring(48,51,3),...ring(51.1,52.5,3.5),...ring(52.6,54,4.4)],'steel');
  attach('handle',[[54,4.1,4.1,-1.5],[54.6,5,5,-1.5],[57,5.5,5.5,-1.5,.06],
    [61,5.15,5.15,-1.5,.08],[78,5.4,5.4,-1.5,.11],[91,5.65,5.65,-1.5,.095],
    [106,5.8,5.8,-1.5,.08],[110,5.1,5.1,-1.5,.035],[111,4.7,4.7,-1.5]],'grip');
  attach('cap',ring(111,113.3,4.85),'steel');
  root.visible=false;
  function update(active,t) {
    root.visible=active;
    if(!active) return;
    const contact=ramp(t,.19,.34)*(1-ramp(t,.78,.87));
    const pitch=spec.pitch[0]+(spec.pitch[1]-spec.pitch[0])*ramp(t,.34,.78);
    const free=clamp(1-t/.225)**3+clamp((t-.84)/.16)**3;
    parent.updateWorldMatrix(true,false);
    root.position.copy(origin);
    root.position.y-=2.15*(1-contact);
    root.position.z+=free*164;
    root.position.applyMatrix4(parent.matrixWorld);
    root.quaternion.copy(parent.getWorldQuaternion(new T.Quaternion()));
    root.rotateX(pitch*Math.PI/180);
    root.updateMatrixWorld(true);
    const at=z=>new T.Vector3(0,0,z).applyMatrix4(root.matrixWorld).toArray();
    return {tools:t<.34?'撬拨器 · 进入骨折间隙':t<.78?'扁头撬拨 · 头颈块随动':'撬拨器 · 撤出',
      labels:[['撬拨器',at(8),'right',.65,null,'#f7c68b'],
        ['头颈块',spec.label,'left',.36,spec.anchor]]};
  }
  return {root,update};
}

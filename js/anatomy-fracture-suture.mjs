import * as T from 'three';
import {finish} from './anatomy-studio.mjs';

const V=(...v)=>new T.Vector3(...v);
const half=Math.PI/2;
const clamp=t=>Math.max(0,Math.min(1,t));
function ease(t,a,b) {
  const u=clamp((t-a)/(b-a));
  return u*u*(3-2*u);
}
const circle=(r,a)=>V(r*Math.cos(a),r*Math.sin(a),0);
const blue='#99edff';
const phases=['idle','suturePass','threaded','suturePull','hold','sutureTie','locked'];

// Reuse the same buffers while the line bends. Parallel transport of the
// cross section keeps the diagonal strands continuous through both eyelets.
function strand(root,name,material,rows,needle=false) {
  const columns=needle ? 12 : 8;
  const geometry=new T.BufferGeometry();
  const position=new T.BufferAttribute(new Float32Array(rows*columns*3),3);
  position.setUsage(T.DynamicDrawUsage);
  const colors=new T.BufferAttribute(new Float32Array(rows*columns*3),3);
  const faces=[];
  for (let i=0;i<rows;i++) for (let j=0;j<columns;j++) {
    const a=i*columns+j,b=i*columns+(j+1)%columns;
    if (i) faces.push(a-columns,b-columns,a,b-columns,b,a);
    const v=.76+.24*Math.cos((j-i*.47)*4*Math.PI/columns);
    colors.setXYZ(a,v,.88*v+.12,1);
  }
  for (let j=1;j<columns-1;j++) {
    const end=(rows-1)*columns;
    faces.push(0,j+1,j,end,end+j,end+j+1);
  }
  geometry.setAttribute('position',position);
  if (!needle) geometry.setAttribute('color',colors);
  geometry.setIndex(faces);
  const mesh=new T.Mesh(geometry,material);
  mesh.name=name;
  mesh.userData={role:needle?'instrument':'suture',partOf:needle?name:'suture-thread',
    xray:needle,contact:name==='suture-thread-tunnel' || needle ? 'tuberosity' : 'free strand'};
  mesh.frustumCulled=false;
  mesh.castShadow=mesh.receiveShadow=true;
  root.add(mesh);
  const tangent=V(),normal=V(),binormal=V();
  function draw(path,radius) {
    mesh.visible=Boolean(path);
    if (!path) return;
    normal.set(0,0,1);
    for (let i=0;i<rows;i++) {
      const p=path[i];
      tangent.subVectors(path[Math.min(rows-1,i+1)],path[Math.max(0,i-1)]).normalize();
      // At the two shared rings the arc meets a free limb at X=0.
      // Align the cross sections there even when only a fraction of a
      // ring's diameter has emerged from the moving needle.
      if (!needle && Math.abs(p.x)<.38) {
        const keep=ease(Math.abs(p.x),0,.38);
        tangent.y*=keep;
        tangent.z*=keep;
        tangent.normalize();
      }
      normal.projectOnPlane(tangent).normalize();
      binormal.crossVectors(tangent,normal);
      const r=radius(i/(rows-1));
      for (let j=0;j<columns;j++) {
        const a=j*2*Math.PI/columns,c=r*Math.cos(a),s=r*Math.sin(a);
        position.setXYZ(i*columns+j,p.x+c*normal.x+s*binormal.x,
          p.y+c*normal.y+s*binormal.y,p.z+c*normal.z+s*binormal.z);
      }
    }
    position.needsUpdate=true;
    geometry.computeVertexNormals();
    geometry.boundingSphere=geometry.boundingBox=null;
  }
  return {mesh,draw,rows};
}

function sweep(part,r,a,b,thickness) {
  if (Math.abs(a-b)<.001) return part.draw(null);
  const path=Array.from({length:part.rows},(_,i)=>circle(r,a+(b-a)*i/(part.rows-1)));
  part.draw(path,thickness);
}

// The free limbs rest behind the posterior plate edge while it approaches.
// The traction interval takes up slack without moving either cortical bite.
function resting(r,sign,pull) {
  const path=[];
  for (let i=0;i<=8;i++) {
    const t=i/8,bend=Math.sin(t*Math.PI);
    path.push(V(-20*t+4*pull*t*t,
      sign*(r+1.6*bend*bend*(1-pull))-12*pull*t*t,
      -(1-pull)*(3.9*bend*bend+1.8*t*t*(1-t))-2.7*pull*t*t));
  }
  return path;
}

// Feed the exposed length out of the loose bight. Keep the free end and
// the part through the eyelet fixed while the reserve changes shape.
function slack(path) {
  const bias=[0,0,.07,.42,.85,1,.85,.42,0];
  function length(drop) {
    let sum=0;
    for (let i=1;i<path.length;i++) {
      const a=path[i-1],b=path[i];
      sum+=Math.hypot(a.x-b.x,a.y-b.y,a.z-b.z-drop*((bias[i-1]||0)-(bias[i]||0)));
    }
    return sum;
  }
  if (length(0)>=21.5) return path;
  let lo=0,hi=5;
  for (let i=0;i<10;i++) {
    const d=(lo+hi)*.5;
    if (length(d)<21.5) lo=d;
    else hi=d;
  }
  for (let i=2;i<8;i++) path[i].z-=bias[i]*hi;
  return path;
}

// Feed the two cut ends from the posterior edge under the plate, turn
// into the actual bores and interlace them on the exposed plate face.
function route(parked,eye,sign,t) {
  const y=eye.y,z=eye.z,turn=eye.back+.95,front=eye.x-1.24;
  const loop=1-ease(t,.22,.83);
  const b=parked[0].y;
  const feed=[V(0,b,0),V(-.64,b,0),V(-1.05,b,-.17-.5*loop),
    V(-1.34,b,-.24-3.65*loop),V(-1.55,b,-.23-6.7*loop),
    V(-1.89,(b+y)/2,-.16-7.6*loop),V(-2.28,y,-.03-7.3*loop),
    V(turn+.05,y,.16-5.02*loop),V(turn,y,.47-1.62*loop)];
  if (t<.22) return parked.map((p,i)=>p.lerp(feed[i],ease(t,0,.22)));
  const path=[V(turn,y,z-1.17),V(turn-.05,y,z-.63),V(turn-.46,y,z-.08),
    V(turn-1.02,y,z),V(eye.x-.4,y,z),V(front+.2,y-sign*.11,z),
    V(front,y-sign*.52,z),V(front,sign*2.1,z),V(front,sign*.94,z)];
  const wrap=ease(t,.76,.98);
  for (let i=0;i<=36;i++) {
    const u=i/36,angle=3*Math.PI*u;
    const r=sign*(.52-.16*wrap);
    path.push(V(front-u*(1.78-.28*wrap),r*Math.cos(angle),z+r*Math.sin(angle)));
  }
  const tip=path.at(-1);
  path.push(tip.clone().add(V(-.19,-sign*.4,-sign*.69)),
    tip.clone().add(V(-.08,-sign*1.42,-sign*1.48)),
    tip.clone().add(V(.2,-sign*2.17,-sign*1.8)));
  // Keep the live endpoint continuous between successive bend controls.
  const caps=[0,5,9,path.length];
  const clocks=[.22,.54,.67,.97];
  for (let k=0;k<3;k++) {
    const cursor=caps[k]+(caps[k+1]-caps[k])*ease(t,clocks[k],clocks[k+1]);
    for (let j=caps[k];j<caps[k+1];j++) {
      if (cursor-j<1) {
        if (cursor-j>.001) feed.push(feed.at(-1).clone().lerp(path[j],cursor-j));
        return feed;
      }
      feed.push(path[j]);
    }
  }
  return feed;
}

function limb(part,points,arrival) {
  if (!points) return part.draw(null);
  const curve=new T.CatmullRomCurve3(points);
  const path=curve.getSpacedPoints(part.rows-1);
  if (arrival) {
    const free=new T.CatmullRomCurve3(arrival.path).getSpacedPoints(part.rows-1);
    path.forEach((p,j)=>p.lerp(free[j],arrival.weight));
  }
  part.draw(path,u=>.16*(1-.5*ease(u,.99,1)));
  return path.at(-1);
}

export function sutureSystem(spec,nodes,plate) {
  const anchor=nodes.get(spec.anchor)?.group;
  const center=V(...spec.center),r=spec.radius;
  if (!anchor || !Number.isFinite(r) || r<=0 || plate?.eyelets?.length!==2) {
    throw Error('Expected one moving fragment and two suture eyelets');
  }
  const eyes=plate.eyelets.map(({face,back})=>{
    const local=V(...face).sub(center);
    return {x:local.x,y:local.y,z:local.z,back:back-center.x};
  }).sort((a,b)=>b.y-a.y);
  const root=new T.Group();
  root.name='tuberosity-suture';
  const steel=new T.MeshPhysicalMaterial({color:0xe1edf5,roughness:.28,metalness:.90});
  const braid=new T.MeshPhysicalMaterial({color:0x218bc0,roughness:.48,
    vertexColors:true,sheen:.24,sheenColor:0x99cbf1});
  const needle=strand(root,'suture-pass-needle',steel,49,true);
  const tunnel=strand(root,'suture-thread-tunnel',braid,65);
  const upper=strand(root,'suture-thread-upper',braid,153);
  const lower=strand(root,'suture-thread-lower',braid,153);
  const span=1.48;
  sweep(needle,r,0,span,u=>.26*(.036+.964*ease(u,0,.22))*(1-.32*ease(u,.91,1)));
  finish(steel,needle.mesh.geometry,{finish:'metal'},V());
  let last;
  function update(phase,fraction) {
    if (!phases.includes(phase) || !Number.isFinite(fraction)) throw Error('Invalid suture phase');
    const t=clamp(fraction);
    const pass=phase==='suturePass';
    root.visible=phase!=='idle' && !(pass && t===0);
    if (!root.visible) return {labels:[],tools:''};
    anchor.updateWorldMatrix(true,false);
    root.position.copy(center).applyMatrix4(anchor.matrixWorld);
    anchor.getWorldQuaternion(root.quaternion);
    root.updateMatrixWorld(true);
    const at=p=>p.clone().applyMatrix4(root.matrixWorld).toArray();
    const tag=(name,p,side='left',row=.31)=>[name,at(p),side,row,null,blue];
    const turning=pass ? ease(t,.14,.70) : 1;
    const offset=pass ? -42*(1-ease(t,0,.14)) : 0;
    const tail=pass ? 20*ease(t,.70,.9) : 20;
    const theta=half-(Math.PI+span+.12/r)*turning;
    const eye=theta+span+.12/r;
    const advance=pass ? eye : -half;
    const tension=phase==='suturePull' ? ease(t,.04,.3)*(1-ease(t,.74,.99)) : 0;
    const tie=phase==='locked'?1:phase==='sutureTie'?t:0;
    const key=[advance,offset,tail,tension,tie].join('/');
    needle.mesh.visible=pass && t<1;
    needle.mesh.rotation.z=theta;
    needle.mesh.position.x=offset-tail-(pass?48*ease(t,.9,1):0);
    if (key!==last) {
      last=key;
      const bend=Math.max(-half,Math.min(half,advance));
      sweep(tunnel,r,half,bend,()=>.16);
      for (const [i,part] of [upper,lower].entries()) {
        const sign=i ? -1 : 1;
        let arrival;
        let path=resting(r,sign,tension);
        if (pass && !i) {
          const follow=advance>half ? circle(r,advance).sub(path[0]) : V();
          const spare=20-tail+(bend+half)*r;
          path.forEach((p,j)=>{
            p.x+=offset-spare*j/8;
            p.addScaledVector(follow,1-j/8);
          });
          // Before the eye reaches the cortex the line must leave the
          // curved swage tangentially rather than cutting across its tip.
          if (advance>half) {
            if (advance<half+.4) arrival={path:path.slice(),weight:1-ease(advance,half,half+.4)};
            const tangent=V(-Math.sin(advance),Math.cos(advance),0);
            path.splice(1,0,path[0].clone().addScaledVector(tangent,.54),
              path[0].clone().addScaledVector(tangent,1.65),
              path[0].clone().addScaledVector(tangent,2.17).add(V(-.98,0,-.04)));
          }
        } else if (pass) {
          path=tail<.02 ? null : path.map(p=>p.sub(V(0,-r,0)).multiplyScalar(tail/20).add(V(0,-r,0)));
        } else if (tie>0) path=slack(route(path,eyes[i],sign,tie));
        limb(part,path,arrival);
      }
    }
    root.updateMatrixWorld(true);
    if (pass) {
      const tip=circle(r,theta).add(needle.mesh.position);
      return {tools:'弧形缝针 · 经骨牵引线',labels:[
        tag('大结节',V(r,0,0),'right',.34),
        tag(t<.9?'弧形缝针':'牵引线',t<.9 ? tip : V(-6,-r,0),'left',.66)]};
    }
    if (phase==='suturePull') return {tools:'牵引线 · 大结节对位示意',labels:[
      tag('大结节',V(r,0,0),'right',.34),tag('牵引线',resting(r,-1,tension)[5],'left',.65)]};
    if (phase==='sutureTie') return {tools:'经钢板缝线孔 · 双股锁结示意',labels:[
      tag('缝线孔',V(eyes[0].x,eyes[0].y,eyes[0].z),'right',.34),
      tag(t<.67?'穿线':'锁结',t<.67?V(eyes[1].x,eyes[1].y,eyes[1].z):V(eyes[0].x-2,0,eyes[0].z),'left',.66)]};
    return {labels:[],tools:''};
  }
  update('idle',0);
  return {root,update};
}

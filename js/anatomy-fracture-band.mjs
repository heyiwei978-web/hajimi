import * as T from 'three';
import {clamp,painted,ramp,unit,vector} from './anatomy-fracture-bone.mjs';

const rings=481, sides=10, tau=2*Math.PI;
const V=(...p)=>new T.Vector3(...p);
const tint='#f8cf8e';
const windingRadius=.46;

// One indexed, capped tube from one free tip to the other. Transport a
// section along the curve, preserving its winding even through both turns.
function steelWire(parent,radius) {
  const g=new T.BufferGeometry();
  const p=new T.BufferAttribute(new Float32Array(rings*sides*3),3);
  p.setUsage(T.DynamicDrawUsage);
  g.setAttribute('position',p);
  const indices=[];
  for (let row=1;row<rings;row++) for (let j=0;j<sides;j++) {
    const a=row*sides+j,b=row*sides+(j+1)%sides;
    indices.push(a-sides,b-sides,a,b-sides,b,a);
  }
  const end=(rings-1)*sides;
  for (let j=1;j<sides-1;j++) indices.push(0,j+1,j,end,end+j,end+j+1);
  g.setIndex(indices);
  const mesh=painted(g,'patella-band-wire','steel','implant',parent);
  mesh.userData.partOf='patella-band';
  // Keep the sub-pixel wire legible against the warm anterior cortex.
  // Only the metal is shaded. Its silhouette and x-ray stay geometric.
  const m=mesh.material,studio=m.onBeforeCompile;
  m.color.setHex(0x72afd2);
  m.customProgramCacheKey=()=>'patellar-wire';
  m.onBeforeCompile=shader=>{
    studio(shader);
    shader.fragmentShader=shader.fragmentShader.replace('#include <opaque_fragment>',
      'outgoingLight *= .21 + .75 * smoothstep(.42, .99, abs(normal.z));\n#include <opaque_fragment>');
  };
  const radial=V(),ortho=V(),tangent=V();
  const circle=Array.from({length:sides},(_,i)=>[Math.cos(tau*i/sides),Math.sin(tau*i/sides)]);
  return (curve,length)=>{
    const extent=clamp(length/curve.getLength());
    const path=Array.from({length:rings},(_,i)=>curve.getPointAt(extent*(i/(rings-1))));
    radial.set(0,1,0);
    for (let i=0;i<rings;i++) {
      const q=path[i];
      tangent.subVectors(path[Math.min(i+1,rings-1)],path[Math.max(0,i-1)]).normalize();
      radial.projectOnPlane(tangent).normalize();
      ortho.crossVectors(tangent,radial);
      const toEnd=Math.min(i,rings-1-i)*length/(rings-1);
      const r=radius*(.8+.2*ramp(toEnd,0,.19));
      for (let j=0;j<sides;j++) {
        const [a,b]=circle[j];
        p.setXYZ(i*sides+j,q.x+r*(a*radial.x+b*ortho.x),
          q.y+r*(a*radial.y+b*ortho.y),q.z+r*(a*radial.z+b*ortho.z));
      }
    }
    p.needsUpdate=true;
    g.computeVertexNormals();
    g.computeBoundingBox();
    g.computeBoundingSphere();
    return path.at(-1);
  };
}

// Opposed serrated inserts close on the straight tips. The split nose
// rotates together with the locking collar, fluted grip and recessed cap.
function twister(parent,radius) {
  const tool=new T.Group();
  tool.name='patella-twister';
  parent.add(tool);
  function part(holder,name,geometry,finish='steel') {
    const item=painted(geometry,tool.name+'-'+name,finish,'instrument',holder);
    item.userData.partOf=tool.name;
    item.userData.xray=true;
    return item;
  }
  const turned=(name,points,n=32,finish)=>part(tool,name,new T.LatheGeometry(
    points.map(p=>new T.Vector2(...p)),n).rotateX(Math.PI/2),finish);
  const jaws=[-1,1].map(side=>{
    const holder=new T.Group(),id=side<0?'a':'b';
    tool.add(holder);
    const gap=windingRadius+radius+.024;
    const shape=new T.Shape([[.12,.07],[1.26,.07],[2.3,.18],[5.45,-.1],[6.1,.05],
      [6.1,1.38],[3.65,1.26],[1.13,.92],[.12,.59]].map(([z,y])=>new T.Vector2(z,y+gap)));
    const jaw=new T.ExtrudeGeometry(shape,{depth:1.42,bevelSegments:3,bevelSize:.048,bevelThickness:.05});
    jaw.translate(0,0,-.71).rotateY(-Math.PI/2);
    part(holder,'jaw-'+id,jaw);
    for (let j=0;j<5;j++) {
      const ridge=new T.CylinderGeometry(.076,.076,1.36,10).rotateZ(Math.PI/2);
      part(holder,'bite-'+id+'-'+j,ridge,'edge').position.set(0,gap+.076,.19+j*.224);
    }
    if (side<0) holder.rotation.z=Math.PI;
    return {holder,side};
  });
  turned('ferrule',[[0,5.2],[2.43,5.2],[2.73,5.48],[2.91,7.36],[2.8,7.67],[2.2,7.86],[0,7.86]],12);
  turned('spindle',[[0,7.7],[1.9,7.7],[2.06,8.1],[1.74,9.6],[1.74,15.28],[2.38,16.5],[0,16.5]]);
  turned('collar',[[0,10],[1.86,10],[2.24,10.34],[2.24,12.16],[1.86,12.46],[0,12.46]],24,'edge');
  const grip=turned('grip',[[0,15.87],[2.7,15.87],[3.64,16.17],[3.95,16.9],[3.9,18.42],
    [3.47,20.32],[3.47,33.5],[3.87,35.13],[3.92,36.67],[3.41,37.54],[0,37.54]],40,'grip');
  grip.material.color.setHex(0x326875);
  for (let k=0;k<10;k++) {
    const a=tau*k/10;
    const flute=new T.CapsuleGeometry(.29,12.66,3,8).rotateX(Math.PI/2);
    part(tool,'flute-'+k,flute,k===0?'edge':'grip').position.set(3.37*Math.cos(a),3.37*Math.sin(a),26.89);
  }
  turned('cap',[[0,37.39],[3.23,37.39],[3.43,37.71],[3.14,38.43],[2.64,38.81],
    [1.2,38.81],[1.13,38.46],[0,38.46]],32);
  return {tool,setGap(open) {
    for (const {holder,side} of jaws) holder.position.y=side*.71*open;
  }};
}

// Integrate a trapezoidal angular speed along the free ends. Both ends
// remain straight at the rounded neck and at the serrated jaws.
function winding(z) {
  const t=clamp((z-.35)/7.2),a=.12;
  if (t<a) return t*t/(2*a*(1-a));
  if (t>1-a) return 1-(1-t)**2/(2*a*(1-a));
  return (t-.5*a)/(1-a);
}

export function tensionBand(spec) {
  const {radius,route,lower,turns,deep,crossing}=spec;
  if (!(radius>0 && turns>0 && route?.[lower] && route[deep] && route[crossing] &&
      deep<lower && lower<crossing)) {
    throw Error('Invalid patellar wire path');
  }
  const root=new T.Group();
  root.name='patella-tension-band';
  const draw=steelWire(root,radius);
  const {tool,setGap}=twister(root,radius);
  const origin=vector(spec.knot),axis=unit(spec.axis),travel=vector(spec.travel);
  const y=V(0,1,0).projectOnPlane(axis).normalize(),x=y.clone().cross(axis);
  const basis=new T.Quaternion().setFromRotationMatrix(new T.Matrix4().makeBasis(x,y,axis));
  const along=z=>origin.clone().addScaledVector(axis,z);
  const label=(name,p,side,row)=>[name,p.toArray(),side,row,null,tint];
  const steps=84;
  let prior,tip;
  function update(phase,fraction,shot={}) {
    if (!['idle','wrap','tight','locked'].includes(phase) || !Number.isFinite(fraction) ||
        phase==='wrap' && ![0,1].includes(shot.index)) throw Error('Invalid patellar band phase');
    const t=clamp(fraction),wrap=phase==='wrap',tight=phase==='tight';
    const first=wrap && shot.index===0;
    root.visible=phase!=='idle' && !(first && t===0);
    tool.visible=tight && t>0 && t<1;
    if (!root.visible) return {labels:[],tools:'',focus:spec.knot};
    const tension=tight?ramp(t,.23,.82):wrap?0:1;
    const spin=tau*turns*tension;
    // Early reduction takes up slack, then the two growing helices consume
    // the free ends. The full centreline length varies by under 0.2%.
    const reach=10.4+1.15*tension-2.25*tension*tension;
    const pull=1-tension;
    const key=wrap?[shot.index,shot.seconds,t].join(':'):'set:'+tension;
    if (key!==prior) {
      const tail=side=>Array.from({length:steps+1},(_,i)=>{
        const z=reach*i/steps,a=spin*winding(z),r=side*windingRadius;
        return along(z).addScaledVector(y,r*Math.cos(a)).addScaledVector(x,-r*Math.sin(a));
      });
      // A control carries the fraction of distal movement and anterior slack.
      // The lower return runs on the deep side of the original UM13 surface.
      const path=route.map(([a,b,c,weight=0,slack=0])=>
        V(a,b,c+pull*slack).addScaledVector(travel,pull*weight));
      const controls=[...tail(-1).reverse(),...path,...tail(1)];
      const curve=new T.CatmullRomCurve3(controls);
      curve.arcLengthDivisions=(controls.length-1)*8;
      const lengths=curve.getLengths();
      // Cut inside one arclength lookup cell, away from a change of slope
      // in the inverse table used by CatmullRomCurve3.getPointAt().
      const split=(steps+1+lower)*8;
      const half=(lengths[split]+lengths[split+1])*.5,full=lengths.at(-1);
      // Hermite interpolation in arclength gives the two shots one common
      // feed speed at the edit, starting and finishing at rest.
      const start=first ? .62 : half,end=first ? half : full;
      const speed=15.5*(shot.seconds ?? 3.44);
      const feed=(end-start)*t*t*(3-2*t)+speed*(first?t*t*(t-1):t*(1-t)**2);
      const length=wrap?start+feed:full;
      tip=draw(curve,length);
      prior=key;
    }
    if (tool.visible) {
      const distance=119*((1-clamp(t/.16))**3+clamp((t-.88)/.12)**3);
      tool.position.copy(along(reach-1.25+distance));
      tool.quaternion.copy(basis);
      tool.rotateZ(spin);
      setGap(1-ramp(t,.16,.23)+ramp(t,.82,.88));
    }
    const knot=along(reach-.66);
    if (wrap) {
      const labels=[label('钢丝前端',tip,first?'right':'left',first ? .33 : .41)];
      if (first && t>.70) labels.push(label('髌韧带深面',vector(route[deep]).add(travel),'left',.70));
      if (!first && t>.26) labels.push(label('交叉处',vector(route[crossing])
        .addScaledVector(travel,route[crossing][3]).add(V(0,0,route[crossing][4])),'right',.56));
      return {tools:first?'张力带钢丝 · 绕过下极双针':'钢丝交叉 · 绕回上极针尾',labels,focus:tip.toArray()};
    }
    if (tight) {
      const labels=[label('双股钢丝',along(3.65),'right',.31)];
      if (tool.visible && tool.position.distanceTo(knot)<18) {
        labels.push(label('拧紧器',tool.position.clone().addScaledVector(axis,5.5),'left',.6));
      }
      const action=t<.23?'夹住双股钢丝':t<.82?'双股绞紧与断端靠拢示意':'松开与退出';
      return {tools:'钢丝拧紧器 · '+action,labels,focus:knot.toArray()};
    }
    return {labels:[],tools:'',focus:spec.knot};
  }
  update('idle',0);
  return {root,update};
}

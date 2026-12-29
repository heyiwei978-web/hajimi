import * as T from 'three';
import {cannulatedSet} from './anatomy-fracture-screws.mjs';

const clamp=t=>Math.min(1,Math.max(0,t));
function ramp(t,a,b) {
  const u=clamp((t-a)/(b-a));
  return u*u*(3-2*u);
}
const vec=p=>new T.Vector3(...p);
const point=p=>Array.isArray(p) && p.length===3 && p.every(Number.isFinite);
const tau=2*Math.PI;

function fingerGeometry(angle) {
  const profile=[[.803,.04],[1.15,.04],[1.25,.16],[1.25,.36],[1.10,1.82],
    [1.05,2.14],[.92,2.4],[.84,2.42],[.803,2.3]];
  const cross=profile.map(v=>new T.Vector2(...v));
  const segments=16,width=1.84;
  const shape=new T.LatheGeometry([...cross,cross[0]],segments,angle-width/2,width).rotateX(Math.PI/2);
  // Close the radial cut faces on either side of the slot as well.
  const faces=[...shape.index.array],end=segments*(cross.length+1);
  for (const [i,j,k] of T.ShapeUtils.triangulateShape(cross,[])) {
    faces.push(i,j,k,end+k,end+j,end+i);
  }
  shape.setIndex(faces);
  shape.computeVertexNormals();
  return shape;
}

// Keep the same ground facets, bands, steel finish, fluted collet and grip
// as the cannulated set. Only the two detachable parts enter this scene.
function temporaryTools(source,length,travel) {
  const set=cannulatedSet({direction:[0,0,1],axes:[{entry:[0,0,0],length:80,seat:1}]},source,1);
  const {wire,feed}=set.lanes[0];
  for (const [part,name] of [[wire,'temporary-wire'],[feed,'temporary-chuck']]) {
    part.removeFromParent();
    const original=part.name;
    part.name=name;
    for (const m of part.children) {
      m.name=name+m.name.slice(original.length);
      m.userData.partOf=name;
    }
  }
  const tip=wire.getObjectByName('temporary-wire-tri-point').geometry;
  tip.computeBoundingBox();
  const shift=-length-tip.boundingBox.min.z;
  // Resize the long straight section only. Preserve the point and the
  // rounded rear shoulder. All six depth marks stay clear of the cortex
  // and of the fingers, including at the deepest seated pose.
  const p=tip.attributes.position;
  for (let i=0;i<p.count;i++) {
    if (p.getZ(i)<-8) p.setZ(i,p.getZ(i)+shift);
  }
  p.needsUpdate=true;
  tip.computeVertexNormals();
  tip.computeBoundingBox();
  tip.computeBoundingSphere();
  wire.getObjectByName('temporary-wire-rear-index').geometry.translate(0,0,shift);
  const bands=wire.getObjectByName('temporary-wire-depth-bands').geometry;
  const marks=bands.attributes.position;
  const spacing=(length-travel-20)/5;
  for (let i=0;i<marks.count;i++) {
    const z=marks.getZ(i)+168;
    const ring=Math.round(z/12);
    marks.setZ(i,-length+12+spacing*ring+(z-12*ring));
  }
  marks.needsUpdate=true;
  bands.computeBoundingBox();
  bands.computeBoundingSphere();

  // Three separate leaves, with a real central lumen. The taper is open
  // during approach and clears the gold tail ring when the grip releases.
  const metal=feed.getObjectByName('temporary-chuck-coupling').material;
  const fingers=Array.from({length:3},(_,i)=>{
    const a=i*tau/3;
    const leaf=new T.Mesh(fingerGeometry(a),metal);
    leaf.name='temporary-chuck-jaw-'+(i+1);
    leaf.userData={role:'instrument',axisIndex:0,partOf:feed.name,xray:true,contact:'Wire tail grip'};
    leaf.castShadow=leaf.receiveShadow=true;
    feed.add(leaf);
    return {leaf,outward:new T.Vector3(Math.sin(a),-Math.cos(a),0)};
  });
  const release=amount=>{
    for (const {leaf,outward} of fingers) leaf.position.copy(outward).multiplyScalar(.26*amount);
  };
  return {wire,feed,release};
}

// Scene coordinates on the reduced bone. The template never places an
// implant, alters a fracture fragment or assumes a particular camera axis.
export function temporarySystem(spec) {
  const {source,entry,direction,length,scale=.64,wireLength=85}=spec;
  if (!source || !point(entry) || !point(direction) || !vec(direction).lengthSq() ||
      ![length,scale,wireLength].every(Number.isFinite) || length<=0 || scale<=0 ||
      wireLength-length<=26*scale) throw Error('Incomplete temporary wire geometry');
  const axis=vec(direction).normalize();
  const at=z=>vec(entry).addScaledVector(axis,z).toArray();
  const root=new T.Group();
  root.name='temporary-fixation';
  root.position.copy(vec(entry));
  root.quaternion.setFromUnitVectors(new T.Vector3(0,0,1),axis);
  root.scale.setScalar(scale);
  const {wire,feed,release}=temporaryTools(source,wireLength/scale,length/scale);
  root.add(wire,feed);

  function update(phase,fraction) {
    if (!['idle','tempPin','hold','tempPull'].includes(phase) || !Number.isFinite(fraction)) {
      throw Error('Invalid temporary wire phase');
    }
    const t=clamp(fraction);
    const pin=phase==='tempPin',pull=phase==='tempPull';
    const advance=pin ? ramp(t,.22,.74) : pull ? 1-ramp(t,.25,.74) : 1;
    const off=pin ? clamp(1-t/.22) : pull ? clamp((t-.74)/.26) : 0;
    const tip=length*advance-1.65*wireLength*off**3;
    const free=pin ? ramp(t,.75,.82) : pull ? 1-ramp(t,.16,.23) : 1;
    const retreat=pin ? clamp((t-.82)/.18) : pull ? clamp(1-t/.16) : 1;
    const spin=pin ? tau*9*(ramp(t,.105,.74)-1) : 0;
    const tail=tip-wireLength+6*scale-1.3*wireLength*retreat**3;
    root.visible=phase==='hold' || pin && t>0 || pull && t<1;
    wire.visible=root.visible;
    feed.visible=root.visible && (pin && t<1 || pull && t>0);
    wire.position.z=tip/scale;
    feed.position.z=tail/scale;
    wire.rotation.z=feed.rotation.z=spin;
    release(free);
    root.updateMatrixWorld(true);

    const labels=[];
    let tools='';
    if (root.visible && (pin || pull)) {
      tools=pin ? '克氏针 · 旋入示意' : '克氏针 · 沿原轴撤出';
      labels.push(['临时克氏针',at(tip),'right',.30,null,'#a7e1f4']);
      if (feed.visible) {
        tools+=' · 持针夹头';
        labels.push(['持针夹头',at(tail-4*scale),'left',.68,null,'#f1c791']);
      }
    }
    const follow=pin ? ramp(t,0,.18)*(1-ramp(t,.72,1))
      : pull ? ramp(t,0,.22)*(1-ramp(t,.74,1)) : 0;
    const target=Math.max(-length*.35,tip)*.63;
    return {labels,tools,focus:at(length*.25+follow*(target-length*.25))};
  }
  update('idle',0);
  return {root,update};
}

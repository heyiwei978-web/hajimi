import * as T from 'three';
import {finish} from './anatomy-studio.mjs';
import {bindCanal,nailPath} from './anatomy-fracture-imn.mjs';

// Aligned teaching mesh coordinates only. The local +Z axis goes from the
// seated nail's proximal face into the shaft. No patient dimensions or targets.
const tau=2*Math.PI;
const clamp=t=>Math.max(0,Math.min(1,t));
const span=(t,a,b)=>clamp((t-a)/(b-a));
const ease=(t,a,b)=>{
  const u=span(t,a,b);
  return u<.5 ? 2*u*u : 1-2*(1-u)**2;
};
const arrive=(t,end,d)=>-d*(1-span(t,0,end))**3;
const depart=(t,start,d)=>-d*span(t,start,1)**3;
const strikes=[[.46,.047],[.53,.043],[.60,.040],[.67,.034],[.74,.026]];

// Shared by the nail, insertion shoe and striking face. For the 4.6 s shot
// each blow takes .322 s. The slight recoil is 1.8% of that blow's travel.
export function nailFeed(t) {
  let s=.81*ease(t,.13,.41);
  for (const [at,step] of strikes) {
    s+=step*(1.018*ease(t,at,at+.012)-.018*ease(t,at+.012,at+.021));
  }
  return t>=.761 ? 1 : s;
}

export function nailOffset(t,length) {
  return (nailFeed(t)-1)*(length+12)+arrive(t,.13,178);
}

const steel=0xcdd9e6, edge=0xf6f8fb, blue=0x366786, ink=0x405267, brass=0xf1bb75;
const dark=0x5c7691;

// A section follows the outside from rear to front and returns down
// the bore. Each ring may be a function of angle, including its Z value.
// This keeps the cutting edge, relief, bevel and bore a single closed part.
function turned(section,sides=48) {
  const xyz=[],rgb=[],tri=[],colors=new Map();
  const rings=section.map(row=>{
    const ring=[];
    for (let j=0;j<sides;j++) {
      const a=tau*j/sides;
      const [z,r,tint=steel]=typeof row==='function'?row(a):row;
      if (j && !r) {
        ring.push(ring[0]);
        continue;
      }
      ring.push(xyz.length/3);
      xyz.push(r*Math.cos(a),r*Math.sin(a),z);
      if (!colors.has(tint)) colors.set(tint,new T.Color(tint));
      const color=colors.get(tint);
      rgb.push(color.r,color.g,color.b);
    }
    return ring;
  });
  for (const [i,left] of rings.entries()) {
    const right=rings[(i+1)%rings.length];
    for (let j=0;j<sides;j++) {
      const k=(j+1)%sides;
      if (left[j]!==left[k]) tri.push(left[j],left[k],right[j]);
      if (right[j]!==right[k]) tri.push(left[k],right[k],right[j]);
    }
  }
  const g=new T.BufferGeometry();
  g.setAttribute('position',new T.Float32BufferAttribute(xyz,3));
  g.setAttribute('color',new T.Float32BufferAttribute(rgb,3));
  g.setIndex(tri);
  g.computeVertexNormals();
  return g;
}

const lobes=(z,r,count,tint=steel,phase=0)=>a=>[z,r*(.953+.047*Math.cos(a*count+phase)),tint];

function collet(z,bore,width,tint) {
  const section=[[-33,width*.62],[-32.6,width*.77],[-31.8,width*.80],[-31,width*.81],
    [-30,width*.91,tint],lobes(-29,width,12,tint),lobes(-17,width,12,tint),
    lobes(-16,width*.96,12,tint),[-15.4,width*.82],[-14,width*.82],
    [-13.6,width*.74],[-9.6,width*.74],[-9.2,width*.66,ink],[-8.4,width*.66,ink],
    [-8.2,width*.66],[-6.4,width*.62],[-1.2,bore+.9],[-.22,bore+.74],[0,bore+.48],
    [0,bore+.23,ink],[-.38,bore,ink],[-32.4,bore,ink],[-33,bore+.6]];
  return turned(section,60).translate(0,0,z);
}

// Graduations are recessed in the shaft itself. Every fifth one has a
// wider land, so advancing past the entry also advances the visible scale.
function markedShaft(back,front,r,step) {
  const rows=[[back,r-.14],[back+.4,r]];
  for (let d=step*Math.floor((-back-5)/step);d>-front+3;d-=step) {
    const w=d%(step*5)===0 ? 1 : .38;
    rows.push([-d-.08,r],[-d,r-.019,ink],[-d+w,r-.019,ink],[-d+w+.08,r]);
  }
  rows.push([front,r]);
  return rows;
}

// Sample the curved sections between graduations without moving the marks.
// With the long guide, 25-unit chords alone would cut across the centreline.
function subdivide(rows,spacing) {
  const result=[];
  for (const [i,row] of rows.entries()) {
    if (i) {
      const [z,r]=rows[i-1];
      const n=Math.ceil(Math.abs(row[0]-z)/spacing);
      for (let j=1;j<n;j++) result.push([z+(row[0]-z)*j/n,r+(row[1]-r)*j/n]);
    }
    result.push(row);
  }
  return result;
}

function wire(length,curved) {
  const shaft=markedShaft(-length,-7,1.05,25);
  const section=curved ? subdivide(shaft,6.25) : shaft;
  section.unshift([-length,0],[-length,.76]);
  for (const [z,r] of [[-5,1.045],[-4.6,1.04],[-.32,.11]]) {
    section.push(a=>[z,r*.5/Math.cos(a%(tau/3)-tau/6),edge]);
  }
  section.push([0,0,edge]);
  return turned(section,24);
}

// Four tapered cutting ridges converge to a point; the recessed gullets
// wind back onto a shoulder. The opening instrument precedes the long wire.
function opener() {
  const section=[[-111,0],...markedShaft(-111,-25,3.94,10),[-23,4.4]];
  for (let i=0;i<=46;i++) {
    const z=-22.6+22.38*i/46;
    const outside=6.6*(.69+.31*ease(z,-22.6,-19))*(1-.985*span(z,-13,0)**1.55);
    section.push(a=>{
      const valley=(.5+.5*Math.cos(4*a-.48*z))**1.42;
      const cut=valley*ease(z,-22.6,-19);
      return [z,outside*(1-.35*cut),cut>.54?dark:edge];
    });
  }
  section.push([0,0,edge]);
  return turned(section);
}

// Six helical cutting lands, each with a relieved end face. The inside
// radius never drops below 1.42, including at the lip and the coupling.
function reamer(length,radius,band,curved) {
  const bore=curved ? 1.54 : 1.42;
  const shaft=markedShaft(-length,-27,2.46,10);
  const rows=curved ? subdivide(shaft,8) : shaft;
  // Identify successive sizes even when the proximal coupling is outside
  // the close-up. Colour the existing shoulder without any extra surface.
  rows.push([-26.3,2.51,band],[-25.4,2.79,band],[-24,2.86,band]);
  const groove=(a,z)=>(.5+.5*Math.cos(6*a-.49*z))**1.4;
  for (let i=0;i<=48;i++) {
    const z=-23.8+22*i/48;
    const amount=ease(z,-23.8,-20.2);
    rows.push(a=>{
      const valley=groove(a,z);
      return [z,2.87+amount*(radius-2.87-1.26*valley),valley>.47?dark:edge];
    });
  }
  for (const [z,r,drop,depth] of [[-.42,radius,.98,1.26],[0,radius-.22,.93,1.12],
    [-.09,1.85,.54,.19],[-.38,bore,.42,0]]) {
    rows.push(a=>{
      const valley=groove(a,-1.8);
      return [z-drop*valley,r-depth*valley,valley>.5?steel:edge];
    });
  }
  rows.push([-2,bore,ink]);
  // The bore needs its own intermediate rings. A single span between end
  // faces would fill the inside of the bend and run through the guide.
  if (curved) {
    for (const z of [-8,-16,-24,-25.4,-26.3,-27,-30,-34,-38]) rows.push([z,bore,ink]);
    for (let z=-46;z>-length+2;z-=8) rows.push([z,bore,ink]);
  }
  rows.push([-length+.4,bore,ink],[-length,1.79]);
  return turned(rows,48);
}

// The fluted cutter is rigid about its middle. Blend into the flexible
// shaft over the next fourteen units. Inner and outer rings use the same
// anchor rule, preserving the annulus during spin and withdrawal.
function flexibleCutter(geometry,path) {
  const anchors=[[-24,0,-12]];
  const p=geometry.attributes.position;
  const collar=new Set();
  for (let i=0;i<p.count;i++) {
    const z=p.getZ(i);
    if (z< -24 && z> -38) collar.add(z);
  }
  for (const z of collar) anchors.push([z,z,z+12*ease(z,-38,-24)]);
  return bindCanal(geometry,path,anchors);
}

function assembly(root,prefix) {
  const materials=new Map();
  function group(id) {
    const g=new T.Group();
    g.name=prefix+id;
    root.add(g);
    return g;
  }
  function part(g,name,geometry,contact) {
    const chip=g.name===prefix+'chips';
    const vertexColors=Boolean(geometry.getAttribute('color'));
    const kind=chip?'chip':vertexColors?'turned':'plain';
    if (!materials.has(kind)) {
      const m=new T.MeshPhysicalMaterial({vertexColors,color:chip?0xeddcbe:vertexColors?0xffffff:steel,
        roughness:chip ? .77 : .28,metalness:chip ? 0 : .90});
      finish(m,geometry,{finish:chip?'cut':'metal'},new T.Vector3());
      materials.set(kind,m);
    }
    const mesh=new T.Mesh(geometry,materials.get(kind));
    mesh.name=g.name+'-'+name;
    mesh.userData={role:chip?'other':'instrument',partOf:g.name,xray:!chip,contact};
    mesh.castShadow=mesh.receiveShadow=!chip;
    g.add(mesh);
    return mesh;
  }
  return {group,part};
}

const padX=21, padZ=-55;

// The impact pad sits to the side of a through-bored shoe so that neither
// the head nor the pad can touch the retained axial wire during a strike.
function insertionSet({group,part}) {
  const driver=group('driver');
  part(driver,'shoe',turned([[-43,3.2],[-42.6,5.42],[-42,5.81],[-40.2,5.81],
    [-39.8,6.58,blue],[-31,6.58,blue],[-30.4,6.16],[-30,5.53],
    lobes(-29.2,5.79,8),lobes(-15.4,5.79,8),[-14.7,5.23],[-14,5.23],[-13.3,4.73],
    [-7.3,4.73],[-6.7,5.54],[-5.1,5.54,brass],[-4.9,5.54],[-.34,5.54],
    [0,5.27],[0,2.26],[-.42,1.65,ink],[-42.4,1.65,ink],[-43,2]]),'nail proximal face');
  const profile=new T.Shape();
  profile.moveTo(3.3,-38.5);
  profile.quadraticCurveTo(10,-38,15,-42);
  profile.lineTo(20,-42);
  profile.lineTo(20,-33);
  profile.quadraticCurveTo(13,-35,8,-31.8);
  profile.lineTo(3.3,-31.8);
  profile.closePath();
  const bridge=new T.ExtrudeGeometry(profile,{depth:5.4,bevelThickness:.72,
    bevelSize:.6,bevelSegments:4,curveSegments:10}).rotateX(Math.PI/2).translate(0,2.7,0);
  part(driver,'bridge',bridge,'shoe to offset anvil');
  part(driver,'anvil',turned([[-55,0],[-55,8.8],[-54.5,9.42],[-53.7,9.67],
    [-51.3,9.67],[-50.5,9.04],[-50.1,7.38],[-49.5,6.84,brass],[-47.9,6.84,brass],
    [-47.1,6.84],[-45,6.84],[-44.4,6.49],[-43.9,6.3],[-33,6.3],[-31.7,5.87],
    [-31,4.83],[-31,0]]).translate(padX,0,0),'hammer face');
  const hammer=group('hammer');
  part(hammer,'head',turned([[-36,0],[-36,8.88],[-35.5,9.64],[-34.2,10],
    [-31,10],[-30,9.1],[-29,8.4],[-27,8.36,blue],[-26,8.93,blue],
    [-25.6,9.36],[-24,9.65],[-12,9.65],[-10.7,9.31],[-10,8.6,blue],
    [-8,8.6,blue],[-7.4,8.6],[-6,9.5],[-5,10],[-1.7,10],[-.5,9.54],
    [0,8.68],[0,0]]),'anvil face');
  const stem=[[7,0],[7,5.52],[9.4,5.52],[11,5.12],[12,4.25],[14,3.91],
    [15,3.86],[18,3.71],[55,3],[59,3.63],[60,4.36],[61,5.1],[62,5.67,blue],
    [64.7,5.67,blue],[65.6,5.86],[66.4,6.2]];
  for (let i=0;i<14;i++) {
    const d=67+3.36*i, r=6.31+.38*Math.sin(i*.23);
    stem.push(lobes(d,r,8,dark),lobes(d+2.42,r,8,dark),lobes(d+2.89,r-.44,8,ink));
  }
  stem.push([114.3,6.7],[115,6.99],[117.6,6.99],[118.6,6.32],[119.3,4.8],[119.3,0]);
  part(hammer,'shaft',turned(stem,32).rotateY(Math.PI/2).translate(0,0,-18),'mallet grip');
  return {driver,hammer};
}

function strikePose(gear,t,length) {
  const shoe=nailOffset(t,length)-.004+depart(t,.83,326);
  gear.driver.visible=t>0 && t<1;
  gear.driver.position.z=shoe;
  const h=gear.hammer;
  h.visible=t>.25 && t<.91;
  // The head swings about the grip, stays flush for the short compression
  // phase, then lifts away as the shoe follows the nail's slight recoil.
  let lift=1;
  for (const [at] of strikes) {
    lift=Math.min(lift,1-ease(t,at-.036,at)+ease(t,at+.012,at+.034));
  }
  const angle=.285*lift;
  const retreat=arrive(t-.25,.17,350)-350*span(t,.765,.91)**3;
  h.rotation.y=-angle;
  h.position.set(padX+104*(1-Math.cos(angle)),0,
    shoe+padZ-.004-104*Math.sin(angle)+retreat);
  return shoe;
}

function chipsAt(chips,t,radius) {
  if (t<=0 || t>=1) return;
  chips.visible=true;
  const fade=Math.min(1,14*t,10*(1-t));
  for (const [i,c] of chips.children.entries()) {
    const u=(t*2.1+.618034*i)%1;
    const a=i*2.39996+u*.31;
    const r=radius+.93+(3.6+i%4*.96)*u;
    const scale=fade*Math.sin(Math.PI*u)**.65*(.67+.19*(i%4));
    c.visible=scale>.001;
    c.scale.setScalar(Math.max(.001,scale));
    c.rotation.set(a+u*4.1,u*7.8-i,a+u*5.4);
    c.position.set(r*Math.cos(a),r*Math.sin(a),-.74-9*u+9.22*u*u);
  }
}

const stages=['idle','open','guide','reamSmall','reamLarge','nail','neckWire','neckBlade',
  'proximalWire','proximalLock','distalWire','distalDrill','distalLock','cap','locked',
  'closeDeep','closeSkin','final'];
const label=(text,p,side,row,color='#a7e1f4')=>[text,p,side,row,null,color];
const gold='#f1c791';
const xyz=p=>Array.isArray(p) && p.length===3 && p.every(Number.isFinite);

export function reamingSystem(spec) {
  const {origin,axis,length}=spec;
  if (!xyz(origin) || !xyz(axis) || !Number.isFinite(length) || length<=0) throw Error('Invalid nail axis');
  const z=new T.Vector3(...axis).normalize();
  if (!z.lengthSq()) throw Error('Empty nail direction');
  const curved=spec.path!==undefined;
  const prefix=curved ? 'imn-' : 'pfna-';
  const entry=curved ? 1.8818 : 1.874;
  const x=new T.Vector3(-1,0,0).projectOnPlane(z);
  if (x.lengthSq()<1e-7) x.set(0,0,1).projectOnPlane(z);
  x.normalize();
  const y=z.clone().cross(x);
  const root=new T.Group();
  root.name=prefix+'reaming';
  root.quaternion.setFromRotationMatrix(new T.Matrix4().makeBasis(x,y,z));
  root.position.set(...origin);
  // Keep the offset hammer lateral to the suspended guide. The roll about
  // the common axis changes only the tool frame, never the path or tangent.
  let path;
  if (curved) {
    const canal=nailPath(spec);
    const roll=canal.quaternion(0).invert().multiply(root.quaternion);
    path={...canal,quaternion:s=>canal.quaternion(s).multiply(roll)};
  }
  const at=(d,u=0,v=0)=>path ? new T.Vector3(u,v,0).applyQuaternion(path.quaternion(d)).add(path.point(d)).toArray()
    : new T.Vector3(u,v,d).applyQuaternion(root.quaternion).add(root.position).toArray();
  const tools=assembly(root,prefix),{group,part}=tools;
  const wireLength=length+248,wireEnd=length+8,drillLength=length+57;
  const guide=group('guide');
  const guideMesh=part(guide,'wire',wire(wireLength,curved),'axial guide');
  const flexWire=path && bindCanal(guideMesh.geometry,path);
  const chuck=group('guide-chuck');
  part(chuck,'drive',collet(0,1.22,5.85,blue),'wire tail');
  const cuts={};
  for (const [key,id,radius,depth,back,tint] of [
    // Stop the opener above the fracture bed. Only the subsequent guide
    // and reamers cross it in this aligned teaching specimen.
    ['open','opener',6.6,18,111,dark],
    ['reamSmall','ream-small',curved?4.1:3.7,length+3,drillLength,0x537f99],
    ['reamLarge','ream-large',curved?4.9:4.3,length+3,drillLength,0xb79562]
  ]) {
    const g=group(id);
    const cut=part(g,'cut',key==='open'?opener():reamer(back,radius,tint,curved),'axial cutting surface');
    part(g,'drive',collet(-back,1.52,8.1,tint),'drive coupling');
    const flex=path && key!=='open' ? flexibleCutter(cut.geometry,path) : null;
    cuts[key]={g,radius,depth,flex};
  }
  const gear=insertionSet(tools);
  const chips=group('chips');
  const flake=new T.IcosahedronGeometry(1,0).scale(.74,.27,.43);
  for (let i=0;i<13;i++) part(chips,'flake-'+i,flake,'brief entry debris');

  function cutting(stage,t) {
    const {g,radius,depth,flex}=cuts[stage];
    const open=stage==='open';
    const finishAt=open ? .58 : .63, clearAt=open ? .78 : .84;
    const forward=ease(t,.20,finishAt), back=ease(t,finishAt,clearAt);
    const spin=1-(1-span(t,.12,finishAt))**2;
    const tip=arrive(t,.20,295)+depth*(forward-back)+depart(t,clearAt,295);
    g.visible=t>0 && t<1;
    g.position.z=tip;
    g.rotation.z=tau*((open?8:15)*spin-(open?2:3)*back);
    if (g.visible && flex) flex(tip,g.rotation.z);
    // The centre of the aligned cortical surface is just past the nail
    // face. Wait for actual entry before releasing short-lived fragments.
    if (tip>entry && t<finishAt) chipsAt(chips,span(tip,entry,depth),radius);
    const name=open?'开口钻':stage==='reamSmall'?'小径扩髓钻':'大径扩髓钻';
    const anchor=open ? Math.min(tip-6,-5) : tip-9;
    const point=flex ? path.point(tip-12).addScaledVector(path.tangent(tip-12),3).toArray() : at(anchor);
    const labels=[label(name,point,'left',.32,gold)];
    if (!open) labels.push(label('髓腔导针',at(wireEnd),'right',.68));
    else labels.push(label('大转子尖',at(entry),'right',.66));
    const mode=t>finishAt?'反转退出示意':open?'大转子尖开口示意':'沿导针扩髓示意';
    return {tools:name+' · '+mode,labels,focus:at(Math.max(-13,tip*(curved ? .94 : .69)))};
  }

  function update(stage,fraction) {
    const phase=stages.indexOf(stage);
    if (phase<0 || !Number.isFinite(fraction)) throw Error('Unknown reaming phase');
    const t=clamp(fraction);
    root.visible=phase>0 && phase<=5;
    for (const g of root.children) g.visible=false;
    let info={labels:[],tools:'',focus:at(0)};
    if (stage==='guide') {
      const tip=arrive(t,.18,298)+wireEnd*ease(t,.18,.82);
      guide.visible=t>0;
      guide.position.z=tip;
      guide.rotation.z=tau*12*(1-(1-span(t,.12,.82))**3);
      chuck.visible=t>0 && t<1;
      chuck.position.z=tip-wireLength+4+depart(t,.82,180);
      chuck.rotation.z=guide.rotation.z;
      info={tools:'髓腔导针 · 旋转进针示意',labels:[
        label('导针尖',at(tip),'right',.64),label('进针点',at(entry),'left',.29,gold)],
        focus:at(Math.max(-12,tip*(curved ? .94 : .74)))};
    } else if (phase>=3 && phase<=5) {
      guide.visible=stage!=='nail' || t<.98;
      guide.position.z=wireEnd-(stage==='nail'?(wireEnd+291)*ease(t,.79,.98):0);
      guide.rotation.z=0;
    }
    if (guide.visible && flexWire) flexWire(guide.position.z,guide.rotation.z);
    if (Object.hasOwn(cuts,stage)) info=cutting(stage,t);
    if (stage==='nail') {
      const shoe=strikePose(gear,t,length);
      const tail=nailOffset(t,length);
      const focus=Math.max(-47,Math.min(38,tail+length*.47))-46*ease(t,.31,.455);
      const labels=[label('主钉尾端',at(tail),'right',.33,gold)];
      if (gear.hammer.visible && t<.79) {
        const p=gear.hammer.position;
        labels.push(label('骨锤',at(p.z-16,p.x),'left',.22));
      } else if (guide.visible && t>=.79) {
        const row=.20+.50*ease(guide.position.z,-7,24);
        labels.push(label('退出导针',at(guide.position.z),'left',row));
      } else if (gear.driver.visible) {
        labels.push(label('打入器',at(shoe-35,padX*.62),'left',.28));
      }
      info={tools:t<.25?'主钉 · 中空打入器':t<.79?'骨锤 · 打入器 · 分次推进':'退出髓腔导针与打入器',
        labels,focus:at(focus,6*ease(t,.26,.42))};
    }
    root.updateMatrixWorld(true);
    return info;
  }
  update('idle',0);
  return {root,update};
}

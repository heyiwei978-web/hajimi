import * as T from 'three';
import {cannulatedSet} from './anatomy-fracture-screws.mjs';
import {weave} from './anatomy-tissue.mjs';
import {windowFinishes,windowBlade,windowHolder} from './anatomy-fracture-window.mjs';
import {clamp,ramp} from './anatomy-fracture-bone.mjs';

// A local teaching section. +X is anterior, +Y superior and +Z superficial.
// In the diagonal basis (s,n), the two legs and their tangent quarter-circle
// form a single graph n=edge(s). The intact diagonal margin is the hinge.
const stages=['skin','fat','fascia','flap','closeFlap','closeDeep','closeSkin'];
const layers=['skin','fat','fascia'];
const titles=['皮缘','皮下脂肪','筋膜'];
const top=[0,-1.94,-4.22],depth=[1.5,1.9,.38];
const root2=Math.SQRT2,cap=11*root2,hinge=root2;
const V=(...v)=>new T.Vector3(...v);
const point=(s,n,z)=>V((s+n)/root2,(n-s)/root2,z);
const edge=s=>Math.abs(s)<5/root2 ? -5*root2-Math.sqrt(25-s*s) : Math.abs(s)-10*root2;
const slope=s=>Math.abs(s)<5/root2 ? s/Math.sqrt(25-s*s) : Math.sign(s);
const contour=(s,n)=>-.00033*(s*s+n*n);
const smooth=t=>clamp(t)**2*(3-2*clamp(t));
const mix=(a,b,t)=>a+(b-a)*t;
const kernel=(x,width)=>smooth(.5+.5*x/width);
const span=k=>cap-[0,.96,1.91][k];
const cursor=(k,t)=>span(k)*(2*(.36*ramp(t,.17,.83)+.64*clamp((t-.17)/.66))-1);
const sites=[[8.3,0,-8.3],[],[7.25,-7.25]];
const sutures=(k,t)=>k===2?(t-5.06)*2/.74:(t-6.06)*3/.88;
const close=(k,t,s)=>{
  if (k===1) return ramp(t,5.834,5.992);
  const a=sutures(k,t);
  const bite=i=>ramp(a-i,.48,.78);
  if (k===2) return mix(bite(1),bite(0),kernel(s,4.55));
  return s>0 ? mix(bite(1),bite(0),kernel(s-4.15,2.1)) :
    mix(bite(2),bite(1),kernel(s+4.15,2.1));
};

function lip(k,t,s) {
  const w=span(k)-Math.abs(s);
  const d=hinge-edge(s);
  // Keep the entire triangle beneath the blade closed until the next row
  // is behind the tip. Finish releasing the last lip as the blade lifts.
  const pass=cursor(k,t-k)-.43+1.70*ramp(t-k,.83,.96);
  const opening=smooth((pass-s)/1.15)*smooth(w/1.2)*(1-close(k,t,s));
  const gap=Math.min([3.72,2.75,1.16][k],Math.max(0,d)*[.76,.63,.43][k]);
  return {opening,gap:gap*opening};
}

// Bend all three sheets around one continuous neutral surface. A material
// section rotates as a unit, maintaining its depth at the turned-back edge.
function bend(s,n,z,angle,out) {
  const d=hinge-n;
  if (angle>.00001 && d>0 && Math.abs(s)<cap) {
    const length=7.85,neutral=-2.46,r=length/angle;
    const a=angle*clamp(d/length),tail=Math.max(0,d-length);
    const sin=Math.sin(a),cos=Math.cos(a),rho=r-(z-neutral);
    n=hinge-rho*sin-tail*cos;
    z=neutral+r-rho*cos+tail*sin;
  }
  return out.set((s+n)/root2,(n-s)/root2,z+contour(s,n));
}

const wall=5,steps=20,cols=2*steps+wall+1;
function sheet(parent,tile,extent,k) {
  const max=extent*root2;
  const rows=[];
  for (let j=0;j<6;j++) rows.push(-max+.6+j*(max-.6-cap)/6);
  for (let j=-42;j<=42;j++) rows.push(cap*j/42);
  for (let j=6;j>0;j--) rows.push(max-.6-(j-1)*(max-.6-cap)/6);
  const count=rows.length*cols*2;
  const geometry=new T.BufferGeometry();
  const attribute=size=>new T.BufferAttribute(new Float32Array(size*count),size).setUsage(T.DynamicDrawUsage);
  const p=attribute(3),relief=attribute(4);
  geometry.setAttribute('position',p);
  geometry.setAttribute('relief',relief);
  const faces=[];
  for (let i=0;i<2;i++) for (let j=1;j<rows.length;j++) for (let c=1;c<cols;c++) {
    const a=(i*rows.length+j)*cols+c;
    if (i) faces.push(a-cols-1,a-1,a,a-cols-1,a,a-cols);
    else faces.push(a-cols-1,a,a-1,a-cols-1,a-cols,a);
  }
  geometry.setIndex(faces);
  const {pbr,fast}=windowFinishes(tile,k);
  const mesh=new T.Mesh(geometry,pbr);
  mesh.name='flap-'+layers[k];
  mesh.userData={role:layers[k],partOf:mesh.name};
  mesh.frustumCulled=false;
  mesh.receiveShadow=true;
  mesh.renderOrder=k===2 ? 4 : 1;
  parent.add(mesh);
  const pos=V();
  let prior;
  return (t,angle,lite)=>{
    mesh.material=lite?fast:pbr;
    const key=[clamp(t-k),angle,clamp(t-(k===0?6:5))].join('/');
    if (prior===key) return;
    prior=key;
    let index=0;
    for (const side of [-1,1]) for (const s of rows) {
      const border=max-Math.abs(s);
      const {opening,gap}=lip(k,t,s);
      const cut=Math.min(edge(s),hinge,border*.87);
      const margin=cut+side*(gap+.000085);
      const active=side===1 && Math.abs(s)<cap;
      const foldAngle=active?angle*smooth((cap-Math.abs(s)-2.3)/2.65):0;
      const closing=close(k,t,s);
      for (let i=0;i<cols;i++) {
        const h=clamp((steps+wall-i)/wall);
        const j=Math.max(steps-i,i-steps-wall,0);
        const u=j/steps;
        let n;
        if (active) {
          const fold=Math.min(1,j/16);
          n=mix(margin,hinge,fold)+Math.max(0,j-16)*(border-hinge)/4;
        } else {
          n=mix(margin,side*border,u*(.035+.965*u*u));
        }
        const distance=Math.abs(n-margin);
        const local=Math.exp(-distance/.96);
        const height=top[k]-depth[k]*h;
        const wave=Math.sin(3.21*s+2.63*n)*Math.cos(1.39*n-.67*s);
        const soft=opening*local;
        const raised=k===0 ? .29+.048*wave : k===1 ? .064*wave : .04;
        const z=height+soft*raised*(1-h);
        bend(s,n,z,foldAngle,pos);
        p.setXYZ(index,pos.x,pos.y,pos.z);
        const crease=closing*Math.exp(-distance/.125)*smooth((cap-Math.abs(s))/1.2);
        const wallTint=j===0 ? smooth(h*2) : 0;
        const shade=(1-.16*h)*(1-.095*soft-.19*crease);
        relief.setXYZW(index,1.43*(s+n),1.43*(n-s)+h*depth[k],Math.max(crease*.86,wallTint),shade);
        index++;
      }
    }
    p.needsUpdate=relief.needsUpdate=true;
    geometry.computeVertexNormals();
    const normal=geometry.attributes.normal;
    for (let base=0;base<count;base+=cols) for (const [j,inc] of [[steps,-1],[steps+wall,1]]) {
      const at=base+j;
      normal.setXYZ(at,normal.getX(at+inc),normal.getY(at+inc),normal.getZ(at+inc));
    }
    geometry.boundingBox=geometry.boundingSphere=null;
  };
}

// Use the library's ground tri-point wire, tail shoulder and depth etching.
// It approaches the raised flap without a simulated puncture or tissue grip.
function supports(root) {
  const rows=[-1,1].map((side,i)=>{
    const {lanes}=cannulatedSet({direction:[0,0,1],axes:[{entry:[0,0,0],length:80,seat:1}]},'UM35',1);
    const {wire}=lanes[0],id='flap-pin-'+(i+1);
    root.add(wire);
    const source=wire.name;
    wire.name=id;
    for (const m of wire.children) {
      m.name=id+m.name.slice(source.length);
      m.userData={role:'instrument',partOf:id,xray:true,contact:'clear'};
    }
    const tip=point(side*3.72,-5.02,.79);
    const out=point(side*.53,.015,.848).normalize();
    wire.quaternion.setFromUnitVectors(V(0,0,-1),out);
    wire.scale.set(.40,.40,.156);
    return {wire,tip,out};
  });
  return t=>{
    const first=3.52,last=4.29;
    let near;
    rows.forEach(({wire,tip,out},i)=>{
      const a=first+i*.16,b=last-i*.105;
      wire.visible=t>a && t<b;
      if (!wire.visible) return;
      const amount=ramp(t,a,a+.284)*(1-ramp(t,b-.173,b));
      wire.position.copy(tip).addScaledVector(out,93*(1-amount)**2);
      if (amount>.78) near=wire.position.clone().addScaledVector(out,3.6);
    });
    return near;
  };
}

const rings=65,sides=7;
function stitch(root,material,k,s,index) {
  const deep=k===2;
  const geometry=new T.BufferGeometry();
  const p=new T.BufferAttribute(new Float32Array(rings*sides*3),3).setUsage(T.DynamicDrawUsage);
  geometry.setAttribute('position',p);
  const faces=[];
  for (let i=1;i<rings;i++) for (let j=0;j<sides;j++) {
    const a=i*sides+j,b=i*sides+(j+1)%sides;
    faces.push(a-sides,b-sides,a,b-sides,b,a);
  }
  geometry.setIndex(faces);
  const mesh=new T.Mesh(geometry,material);
  mesh.name='flap-stitch-'+layers[k]+'-'+index;
  mesh.userData={role:'suture',partOf:mesh.name,contact:layers[k]};
  mesh.frustumCulled=false;
  root.add(mesh);
  const n=edge(s),slopeHere=slope(s);
  const forward=point(1,slopeHere,0).normalize();
  const across=point(-slopeHere,1,0).normalize();
  const heading=Math.atan2(across.y,across.x);
  const tangent=V(),radial=V(),binormal=V();
  let prior,tip;
  return t=>{
    const u=clamp(sutures(k,t)-index);
    if (prior===u) return {tip,heading};
    prior=u;
    const {gap,opening}=lip(k,u===0?(deep?5:6):t,s);
    const width=gap/Math.hypot(1,slopeHere)+(deep?.29:.54);
    const base=point(s,n,top[k]+contour(s,n)+(deep?.04:.29)*opening);
    const raise=.63*(1-ramp(u,.44,.78));
    const at=(a,b,z)=>base.clone().addScaledVector(across,a).addScaledVector(forward,b).add(V(0,0,z));
    const bite=deep?-.105:-.17;
    const path=[at(-width,0,bite),at(-width*.91,0,.042),at(-.6*width,0,.11+raise*.69),
      at(0,0,.135+raise),at(.61*width,0,.11+raise*.69),at(.95*width,0,.04),at(width,0,bite)];
    path.push(at(width+.085,.11,bite-.028),at(width+.105,.23,.057));
    const height=deep?.153:.285;
    for (let j=0;j<=22;j++) {
      const q=j/22,a=Math.PI*(2.5*q-.5);
      path.push(at(width+.105+.145*Math.cos(a),.408+.145*Math.sin(a),.10+height*q));
    }
    path.push(at(width-.13,.62,.11+height),at(width-.36,.78,.045+height));
    const curve=new T.CatmullRomCurve3(path);
    curve.arcLengthDivisions=8*(path.length-1);
    const lengths=curve.getLengths();
    const bridge=lengths[6*8],full=lengths.at(-1);
    const draw=ramp(u,.12,.495),tie=ramp(u,.52,.745);
    mesh.visible=draw>.0005;
    tip=path[0];
    if (!mesh.visible) return {tip,heading};
    const amount=clamp((bridge*draw+(full-bridge)*tie)/full);
    const positions=Array.from({length:rings},(_,i)=>curve.getPointAt(amount*i/(rings-1)));
    radial.copy(forward);
    const radius=(deep?.042:.057)*Math.min(1,draw*10);
    for (let i=0;i<rings;i++) {
      const q=positions[i];
      tangent.subVectors(positions[Math.min(rings-1,i+1)],positions[Math.max(0,i-1)]).normalize();
      radial.projectOnPlane(tangent).normalize();
      binormal.crossVectors(tangent,radial);
      for (let j=0;j<sides;j++) {
        const a=2*Math.PI*j/sides,c=radius*Math.cos(a),b=radius*Math.sin(a);
        p.setXYZ(i*sides+j,q.x+c*radial.x+b*binormal.x,
          q.y+c*radial.y+b*binormal.y,q.z+c*radial.z+b*binormal.z);
      }
    }
    p.needsUpdate=true;
    geometry.computeVertexNormals();
    geometry.boundingBox=geometry.boundingSphere=null;
    tip=positions.at(-1);
    return {tip,heading};
  };
}

function sew(driver,bites,k,t) {
  const q=sutures(k,t);
  if (!(q>0 && q<bites.length)) return;
  const i=Math.floor(q);
  let {tip,heading}=bites[i];
  const u=q-i;
  const a=u<.12?i-1:i;
  if (a>=0 && a+1<bites.length && (u<.12 || u>.80)) {
    const r=(q-a-.80)/.32;
    const from=bites[a],to=bites[a+1],w=ramp(r,.28,.72);
    tip=from.tip.clone().lerp(to.tip,w);
    tip.z=mix(tip.z,5.8,ramp(r,0,.27)*(1-ramp(r,.73,1)));
    heading=mix(from.heading,to.heading,w);
  } else if (q<.12 || q>bites.length-.20) {
    const r=q<.12 ? 1-q/.12 : 1-(bites.length-q)/.20;
    tip=tip.clone();
    tip.z=mix(tip.z,11,ramp(r,0,.58));
    tip.x+=(q<.12 ? 1:-1)*52*ramp(r,.58,1);
  }
  driver.show(tip.toArray(),layers[k]);
  driver.obj.rotation.z=heading+.19*Math.sin(2*Math.PI*clamp((u-.12)/.68));
  driver.obj.scale.setScalar(k===2?.69:.96);
  return bites[i].tip;
}

function incision(blade,k,t) {
  const q=cursor(k,t);
  const n=edge(q);
  const working=point(q,n,top[k]+contour(q,n)-.115);
  if (!(t>0 && t<1)) return working;
  const move=1-clamp(Math.min(t/.17,(1-t)/.17));
  const travel=ramp(move,.48,1);
  const pos=working.clone();
  pos.z+=18*ramp(move,0,.48);
  pos.x+=(t<.5?-1:1)*51*travel;
  pos.y+=(t<.5?1:-1)*24*travel;
  blade.show(pos.toArray(),layers[k]);
  const tangent=point(1,slope(q),0);
  const angle=Math.atan2(tangent.y,tangent.x);
  blade.obj.rotation.set(0,0,angle);
  blade.obj.rotateY(-[.61,.19,.08][k]*ramp(span(k)-Math.abs(q),0,3.3));
  blade.obj.scale.set(.85,k===0?.86:.52,.88);
  return working;
}

export function calcanealFlap(spec={}) {
  const extent=spec.extent ?? 36;
  if (!Number.isFinite(extent) || extent<21) throw Error('Invalid flap extent');
  const root=new T.Group();
  root.name='calcaneal-flap';
  const tile=weave();
  const sheets=layers.map((_,k)=>sheet(root,tile,extent,k));
  const knife=windowBlade(root),driver=windowHolder(root);
  const pins=supports(root);
  const blue=new T.MeshStandardMaterial({color:0x10496d,roughness:.53,side:T.DoubleSide});
  const threads=sites.map((places,k)=>places.map((s,i)=>stitch(root,blue,k,s,i)));
  const label=(name,p,side='left',row=.31,ink='#ffe19b')=>[name,p.toArray(),side,row,null,ink];
  const centre=V(-1,-1,-1);
  function update(stage,fraction,lite=false) {
    const index=stages.indexOf(stage);
    if (index<0 || !Number.isFinite(fraction)) throw Error('Invalid flap pose');
    const f=clamp(fraction),t=index+f;
    const angle=2.095*ramp(t,3.035,3.53)*(1-ramp(t,4.31,4.96));
    for (const render of sheets) render(t,angle,lite);
    const bites=threads.map(g=>g.map(draw=>draw(t)));
    const pin=pins(t);
    knife.show(null);
    driver.show(null);
    let tools,focus;
    const labels=[];
    if (index<3) {
      const tip=incision(knife,index,f);
      const follow=ramp(f,0,.13)*(1-ramp(f,.9,1));
      focus=centre.clone().lerp(tip,follow);
      tools='手术刀 · L 形切口 · '+['皮肤','皮下脂肪','筋膜'][index];
      labels.push(label(titles[index],tip,'right',mix(.35,.58,ramp(f,.34,.61))));
      if (f>.6) labels.push(label('转角',point(0,edge(0)-lip(index,t,0).gap,top[index]),'left',.73));
    } else if (index<5) {
      const d=edge(0)+lip(2,t,0).gap;
      const tip=bend(0,d,top[2],angle,V());
      const rising=index===3;
      focus=centre.clone().lerp(tip,.42);
      tools=pin?'克氏针 · 无接触牵开示意':rising?'全厚皮瓣 · 翻起与保护示意':'全厚皮瓣 · 覆盖示意';
      labels.push(label(rising?'全厚皮瓣保护':'皮瓣回覆',tip,'right',.32));
      if (pin) labels.push(label('克氏针牵开',pin,'left',.68,'#a1dbff'));
    } else {
      const k=index===5?2:0;
      const tip=sew(driver,bites[k],k,t);
      focus=tip || centre;
      tools=tip?'持针器 · 缝针 · 缝线':k===2 && f>.8?'皮下脂肪回拢示意':'切缘对合示意';
      labels.push(label(k===2 && f>.8?'皮下回拢':k===2?'筋膜缝合':'皮肤缝合',
        tip || point(0,edge(0),top[k]),'left',.34,'#a1dbff'));
    }
    return {labels,tools,focus:focus.toArray()};
  }
  update('skin',0);
  return {root,update};
}

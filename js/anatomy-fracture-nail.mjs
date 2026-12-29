import * as T from 'three';
import {finish} from './anatomy-studio.mjs';
import {nailOffset} from './anatomy-fracture-ream.mjs';
import {nailPath,bindCanal} from './anatomy-fracture-imn.mjs';

// Scene units on the registered teaching surface. No patient measurements.
const tau=2*Math.PI;
const V=(x=0,y=0,z=0)=>new T.Vector3(x,y,z);
const vec=p=>V(...p);
const unit=p=>vec(p).normalize();
const clamp=t=>Math.max(0,Math.min(1,t));
const span=(t,a,b)=>clamp((t-a)/(b-a));
const ease=(t,a,b)=>{const x=span(t,a,b); return x*x*(3-2*x);};
const arrive=(t,end,d=190)=>-d*(1-span(t,0,end))**3;
const depart=(t,start,end=1,d=190)=>-d*span(t,start,end)**3;
const pitch=2.6;
const capLead=1.75;
const phases=['idle','open','guide','reamSmall','reamLarge','nail','neckWire','neckBlade',
  'distalWire','distalDrill','distalLock','cap','locked'];

function surface(vertices,faces) {
  const g=new T.BufferGeometry();
  g.setAttribute('position',new T.Float32BufferAttribute(vertices,3));
  g.setIndex(faces);
  g.computeVertexNormals();
  return g;
}

// Intersect the outer wall and the full axial lumen with two inclined
// cylindrical bores. Each side of a bore is ruled in its own direction.
// Both cylinders share their boundary vertices with the new inside faces.
function nailBody(spec,orient,path) {
  const vertices=[], faces=[], index=new Map();
  function point(x,y,z) {
    const key=[x,y,z].map(q=>Math.round(q*1e6)).join('/');
    if (!index.has(key)) {
      index.set(key,vertices.length/3);
      vertices.push(x,y,z);
    }
    return index.get(key);
  }
  function tri(a,b,c,flip) {
    if (a!==b && b!==c && c!==a) faces.push(a,flip?c:b,flip?b:c);
  }
  function quad(a,b,c,d,flip) { tri(a,b,c,flip); tri(a,c,d,flip); }
  function bridge(a,b,flip=false) {
    for (let i=0;i<a.length;i++) {
      const j=(i+1)%a.length;
      quad(a[i],a[j],b[j],b[i],flip);
    }
  }
  // Join concentric loops whose angular samples differ. Use the shortest
  // available diagonal at each step to avoid slivers along the bevel.
  function cap(a,b,flip) {
    const distance=(i,j)=>{
      const p=3*a[i%a.length], q=3*b[j%b.length];
      return (vertices[p]-vertices[q])**2+(vertices[p+1]-vertices[q+1])**2;
    };
    let i=0,j=0;
    while(i<a.length || j<b.length) {
      const x=a[i%a.length], y=b[j%b.length];
      if (i<a.length && (j===b.length || distance(i+1,j)<distance(i,j+1))) tri(x,a[(++i)%a.length],y,flip);
      else tri(x,b[(++j)%b.length],y,flip);
    }
  }
  function window(channel,R,r,h,first,last) {
    const frame=path?path.quaternion(channel.at):orient.clone();
    const dir=unit(channel.axis).applyQuaternion(frame.invert());
    const tilt=dir.z, side=Math.hypot(dir.x,dir.y);
    const a=dir.x/side, b=dir.y/side;
    const ys=[0];
    for(let i=1;i<=10;i++) ys.push(r*Math.sin(Math.PI*i/20));
    for(let i=1;i<=10;i++) ys.push(r+(h-r)*Math.sin(Math.PI*i/20));
    for(let i=1;i<=8;i++) ys.push(h+(R-h)*Math.sin(Math.PI*i/16));
    const ordinates=ys.slice(1).reverse().map(v=>-v).concat(ys);
    const axisPoint=(x,y,z)=>point(a*x-b*y,b*x+a*y,z);
    const sqrt=x=>Math.sqrt(Math.max(0,x));
    const xy=(rad,y,s)=>s*sqrt(rad*rad-y*y);
    const wall=(rad,y,s,k)=>{
      const x=xy(rad,y,s);
      const z=channel.at+(tilt*x+k*sqrt(h*h-y*y))/side;
      return axisPoint(x,y,z);
    };
    function jacket(rad,inside) {
      const line=ordinates.filter(y=>Math.abs(y)<=rad+1e-7);
      const sides=line.slice(0,-1).map(y=>[y,1]).concat(line.slice(1).reverse().map(y=>[y,-1]));
      const ring=(z,size=rad)=>sides.map(([y,s])=>axisPoint(xy(rad,y,s)*size/rad,y*size/rad,z));
      const low=sides.map(([y,s])=>wall(rad,y,s,-1));
      const high=sides.map(([y,s])=>wall(rad,y,s,1));
      const start=ring(first), end=ring(last);
      bridge(start,low,inside);
      bridge(high,end,inside);
      return {start,end,ring};
    }
    const outer=jacket(R,false), inner=jacket(r,true);
    const line=ordinates.filter(y=>Math.abs(y)<=h+1e-7);
    for (const s of [-1,1]) for (const k of [-1,1]) {
      for (let i=1;i<line.length;i++) {
        const y=line[i-1], v=line[i];
        quad(wall(r,y,s,k),wall(R,y,s,k),wall(R,v,s,k),wall(r,v,s,k),s*k>0);
      }
    }
    return {outer,inner};
  }
  const top=path?window(spec.proximal,5.8,2.1,2.67,spec.proximal.at-7,spec.proximal.at+7):
    window(spec.neck,6.5,2.1,5.38,11,47);
  const end=path?window(spec.distal,4.5,1.75,2.67,spec.distal.at-7,spec.distal.at+7):
    window(spec.distal,4.1,1.75,2.67,128,149);
  const chain=(rows,flip)=>rows.slice(1).forEach((row,i)=>bridge(rows[i],row,flip));
  const o=top.outer.ring, i=top.inner.ring;
  const u=end.outer.ring, v=end.inner.ring, L=spec.length;
  if (path) {
    // Subdivide both the outside and the return through the central bore.
    // Long chords inside an otherwise curved shaft would clip the guide.
    const near=spec.proximal.at,distal=spec.distal.at;
    const rows=(a,b,ring)=>{
      const count=Math.ceil((b-a)/8);
      return Array.from({length:count-1},(_,j)=>ring(a+(j+1)*(b-a)/count));
    };
    const front=o(0,5.46),inside=i(0,2.47);
    cap(front,inside,true);
    chain([front,o(.13,5.63),o(.45),o(1.7),o(2,5.61),o(2.75,5.61),o(3.05),o(8),
      ...rows(8,near-7,o),top.outer.start]);
    chain([inside,i(.36),i(1.3),i(8),...rows(8,near-7,i),top.inner.start],true);
    chain([top.outer.end,o(near+11),o(near+14,5.49),o(near+19,4.8),o(near+22,4.53),
      u(near+28),...rows(near+28,distal-7,u),end.outer.start]);
    chain([top.inner.end,i(near+13,2.03),i(near+20,1.81),v(near+28),
      ...rows(near+28,distal-7,v),end.inner.start],true);
    const tip=u(L,2.44),lumen=v(L,1.96);
    chain([end.outer.end,...rows(distal+7,L-6,u),u(L-6),u(L-4,4.18),u(L-2,3.69),u(L-.4,2.94),tip]);
    chain([end.inner.end,...rows(distal+7,L-.36,v),v(L-.36),lumen],true);
    cap(tip,lumen,false);
    for(let k=0;k<vertices.length;k+=3) {
      const x=vertices[k],y=vertices[k+1],z=vertices[k+2];
      if(z<=near+28 || z>=distal-7 || Math.hypot(x,y)<4) continue;
      const fade=ease(z,near+28,near+44)*(1-ease(z,distal-23,distal-7));
      const hollow=.053*fade*(.5+.5*Math.cos(4*Math.atan2(y,x)))**8;
      vertices[k]*=1-hollow;
      vertices[k+1]*=1-hollow;
    }
    return surface(vertices,faces);
  }
  const front=o(0,5.91), frontInner=i(0,2.47);
  cap(front,frontInner,true);
  chain([front,o(.19,6.26),o(.62),o(2.1),o(2.44,6.29),o(3.04,6.29),o(3.4),o(5),top.outer.start]);
  chain([frontInner,i(.36),i(1.2),top.inner.start],true);
  chain([top.outer.end,o(49,6.36),o(53,5.58),o(59,4.26),o(61,4.1),u(103),end.outer.start]);
  chain([top.inner.end,i(53,1.98),i(61,1.75),v(103),end.inner.start],true);
  const far=u(L,2.44), farInner=v(L,1.96);
  chain([end.outer.end,u(L-6),u(L-3.4,3.85),u(L-1.3,3.23),u(L-.28,2.76),far]);
  chain([end.inner.end,v(L-.36),farInner],true);
  cap(far,farInner,false);
  return surface(vertices,faces);
}

const polygon=(r,a,n)=>r*Math.cos(Math.PI/n)/Math.cos(a%(tau/n)-Math.PI/n);
const hex=(z,r)=>a=>[z,polygon(r,a,6)];
const rib=(z,r,n=10)=>a=>[z,r*(.948+.052*Math.cos(n*a))];
function shell(rows,n=36) {
  const vertices=[],faces=[];
  const rings=rows.map(row=>{
    const ids=[];
    for (let i=0;i<n;i++) {
      const a=tau*i/n;
      const [z,r]=typeof row==='function'?row(a):row;
      if (i && r===0) ids.push(ids[0]);
      else {ids.push(vertices.length/3); vertices.push(r*Math.cos(a),r*Math.sin(a),z);}
    }
    return ids;
  });
  rings.forEach((A,j)=>{
    const B=rings[(j+1)%rings.length];
    for(let i=0;i<n;i++) {
      const k=(i+1)%n;
      if(A[i]!==A[k]) faces.push(A[i],A[k],B[i]);
      if(B[i]!==B[k]) faces.push(A[k],B[k],B[i]);
    }
  });
  return surface(vertices,faces);
}

function wire(length,r) {
  const tip=(z,size)=>a=>[z,polygon(size,a,3)];
  return shell([[-length,0],[-length,r*.75],[-length+.25,r],[-6,r],[-4,r*.96],
    tip(-3.5,r*.98),tip(-.25,.07),[0,0]],24);
}

function blade(end) {
  // Four broad, swept vanes converge on a cannulated core. Profile samples
  // rotate with z so the cutting edges stay sharp even at oblique views.
  // The most proximal point on the original UM1 disk of radius 4.93
  // sits at -19.184. Leave a small rendering tolerance at the shoulder.
  const rows=[[-23.4,4.34],[-23.15,4.82],[-22.9,4.98],[-19.52,4.98],
    [-19.215,4.93],[-19.215,4.54],[-19.01,4.32],[-18.85,4.32],[-18.65,4.44],
    [8,4.44],[10,4.41],[11,4.1],[12,3.72],[14,3.48]];
  const twist=z=>1.75*(z-14)/(end-14);
  const geo=shell([...rows,...Array.from({length:39},(_,k)=>a=>{
    const z=14.25+(end-14.25)*k/38;
    const u=span(z,14,22), bevel=span(z,end-3,end);
    const vane=clamp((Math.cos(4*a)+.15)/1.12);
    return [z-.55*bevel*(1-vane),3.48-u*1.08+u*2.60*vane**1.65-bevel*.44];
  }),[end-.55,1.42],[end-1,1.06],[end-12,1.06],[end-24,1.06],[end-36,1.06],[14,1.06],[-20.68,1.06],[-20.91,1.38],
  hex(-20.91,2.35),hex(-23.1,2.35),hex(-23.4,2.67)],64);
  const p=geo.attributes.position;
  for (let j=0;j<p.count;j++) {
    const z=p.getZ(j);
    if (z<=14) continue;
    const c=Math.cos(twist(z)),s=Math.sin(twist(z)),x=p.getX(j),y=p.getY(j);
    p.setXY(j,c*x-s*y,s*x+c*y);
  }
  geo.computeVertexNormals();
  return geo;
}

function threads(start,end,lead,r,height,count) {
  return Array.from({length:count+1},(_,k)=>a=>{
    const z=start+(end-start)*k/count;
    const phase=(z-start)/lead-a/tau;
    const u=phase-Math.floor(phase);
    const flank=clamp(Math.min((u-.10)/.42,(.92-u)/.26));
    return [z,r+height*flank*clamp(Math.min(k,count-k)/7)];
  });
}

function lockBolt(end,count=144) {
  return shell([[-15,3.07],[-14.86,3.54],[-14.39,3.77],[-12.18,3.8],[-11.33,3.8],
    [-11.2,3.65],[-11.2,2.43],[-11.01,1.91],[-10.86,1.75],
    ...threads(-10.7,end-.72,pitch,1.75,.53,count),[end-.34,1.55],[end,1.18],[end,.97],
    [end-.28,.82],[-12.56,.82],[-12.77,.99],hex(-12.77,1.94),hex(-14.75,1.94),hex(-15,2.19)],36);
}

function tailCap() {
  return shell([[-4.82,4.36],[-4.67,4.89],[-4.29,5.4],[-3.85,5.6],[-1.16,5.6],
    [-.52,5.47],[-.14,5.31],[-.03,5.12],[-.03,2.3],[.14,1.76],
    ...threads(.25,6.8,capLead,1.61,.37,64),[7.1,1.44],[7.36,1.14],[7.36,0],[-1.32,0],
    hex(-1.32,2.4),hex(-1.55,2.56),hex(-4.47,2.56),hex(-4.82,2.94)],36);
}

function drill() {
  const rows=[[-99,1.63],[-98.32,1.82],[-38,1.82]];
  for(let i=0;i<=72;i++) {
    const z=-37.8+37*i/72;
    rows.push(a=>[z,1.82-.54*ease(z,-38,-36)*(.5+.5*Math.sin(2*a-tau*z/8))**1.6]);
  }
  for(const [level,r] of [[-.26,1.82],[0,1.73],[-.12,.98],[-.29,.86]]) rows.push(a=>{
    const recess=(.5+.5*Math.sin(2*a+.46))**1.6;
    return [level-.47*recess,r-Math.max(0,r-1.29)*recess];
  });
  return shell([...rows,[-1.08,.86],[-98.7,.86],[-99,1.05]],32);
}

function driver(radius,shaft,hole,base) {
  return shell([[base,shaft-.21],[base+.3,shaft],[-11,shaft],[-8,shaft-.14],[-6,shaft-.26],
    hex(-4.8,radius),hex(-.21,radius),hex(0,radius-.18),[0,hole+.17],[-.25,hole],
    [base+.23,hole],[base,hole+.13]],36);
}
function collar(a,b,r,hole) {
  return shell([[a,r-.44],[a+.34,r],[b-.34,r],[b,r-.44],[b,hole+.25],[b-.24,hole],
    [a+.24,hole],[a,hole+.25]],40);
}

function handle(start,r,hole) {
  const z=start;
  return shell([[z-35,r*.7],[z-34.7,r*.82],[z-33,r*.92],rib(z-31,r),rib(z-25,r),
    rib(z-14,r*.95),rib(z-11,r*.88),[z-10,r*.69],[z-9,r*.67],[z-7,r*.67],
    [z-6,r*.83],[z-5,r*.83],[z-4.6,r*.7],[z-1.7,r*.57],[z,r*.49],
    [z,hole+.23],[z-.5,hole],[z-34.55,hole],[z-35,hole+.28]],60);
}

const colors={
  titanium:[0xb7c2ce,.36,.87], gold:[0xdab476,.34,.87], silver:[0xe3ecf5,.25,.94],
  blue:[0x5288a9,.33,.86], grip:[0x526d84,.37,.86], cutting:[0xd7e2ef,.23,.94],
  chip:[0xe6d8b5,.78,0]
};
function mounting(root,prefix='pfna') {
  const coatings=new Map();
  const axes=[];
  function frame(origin,direction) {
    const base=new T.Group();
    base.position.copy(origin);
    base.quaternion.setFromUnitVectors(V(0,0,1),direction);
    base.name=prefix+'-axis-'+axes.length;
    root.add(base);
    const axisIndex=axes.length;
    const at=z=>origin.clone().addScaledVector(direction,z);
    const lane={base,origin,direction,at,axisIndex};
    axes.push(lane);
    return lane;
  }
  function part(lane,name,contact,role='instrument') {
    const g=new T.Group();
    g.name=prefix+'-'+name;
    g.userData={role,axisIndex:lane.axisIndex,partOf:g.name,xray:role!=='other',contact};
    lane.base.add(g);
    return g;
  }
  function add(group,name,geo,coating) {
    if (!coatings.has(coating)) {
      const [color,roughness,metalness]=colors[coating];
      const m=new T.MeshPhysicalMaterial({color,roughness,metalness});
      finish(m,geo,{finish:metalness?'metal':'cut'},V());
      if (coating==='cutting') {
        const prior=m.onBeforeCompile;
        m.customProgramCacheKey=()=> 'pfna-etched';
        m.onBeforeCompile=shader=>{
          prior(shader);
          shader.fragmentShader=shader.fragmentShader.replace('#include <color_fragment>',
            '#include <color_fragment>\n'+
            'float indexLine=abs(mod(mm.z+2.5,5.)-2.5);\n'+
            'if(mm.z<-39.&&mm.z>-95.&&length(mm.xy)>1.5) diffuseColor.rgb*=.13+.87*smoothstep(.1,.29,indexLine);');
        };
      }
      coatings.set(coating,m);
    }
    const mesh=new T.Mesh(geo,coatings.get(coating));
    mesh.name=group.name+'-'+name;
    mesh.userData={...group.userData};
    mesh.castShadow=mesh.receiveShadow=mesh.userData.role!=='other';
    group.add(mesh);
    return mesh;
  }
  return {axes,frame,part,add};
}

function aimFrame(main,neck,far,part,add) {
  const group=part(main,'aim','External aiming arm with two open sleeves');
  const rotation=main.base.quaternion.clone().invert();
  const local=p=>p.clone().sub(main.origin).applyQuaternion(rotation);
  const anchor=main.at(-16);
  add(group,'mount',shell([[-21,4.62],[-20.6,5.5],[-19,5.88],[-9,5.88],[-8.5,4.26],
    [-3,4.24],[-2,5.41],[-.38,5.41],[-.05,5.12],[-.05,2.58],[-21,2.58]]),'silver');
  const lateral=V().crossVectors(main.direction,neck.direction).normalize();
  function sleeve(lane,z,R,hole,id) {
    const center=lane.at(z);
    const tip=local(center);
    const q=rotation.clone().multiply(lane.base.quaternion);
    const geo=shell([[-10,R-.8],[-9.4,R],[-6.8,R],[-6.28,R-.65],[-5.2,R-.65],[-4.65,R],
      [4.6,R],[5.1,R-.65],[6.6,R-.65],[7.2,R],[9.52,R],[10,R-.57],[10,hole+.47],
      [9.6,hole],[-9.5,hole],[-10,hole+.47]],48);
    add(group,id+'-sleeve',geo.applyQuaternion(q).translate(...tip.toArray()),'blue');
    const axis=lateral.clone().addScaledVector(lane.direction,-lateral.dot(lane.direction)).normalize();
    const arm=center.clone().addScaledVector(axis,R+10);
    const link=collar(R-.82,R+11,3.5,1.3);
    const align=rotation.clone().multiply(new T.Quaternion().setFromUnitVectors(V(0,0,1),axis));
    add(group,id+'-boss',link.applyQuaternion(align).translate(...tip.toArray()),'gold');
    return arm;
  }
  const upper=far?sleeve(neck,-55,8.64,5.61,'neck'):sleeve(neck,-55,7.31,4.44,'proximal');
  const nodes=[anchor.clone().addScaledVector(lateral,4.9),anchor.clone().addScaledVector(lateral,15)];
  if (far) {
    const lower=sleeve(far,-52,7.31,4.44,'distal');
    nodes.push(upper.clone().addScaledVector(main.direction,-58),upper,
      upper.clone().lerp(lower,.53).addScaledVector(lateral,4),lower,
      lower.clone().addScaledVector(main.direction,3));
  } else {
    nodes.push(upper.clone().addScaledVector(main.direction,-82),
      upper.clone().addScaledVector(main.direction,-54),upper,
      upper.clone().addScaledVector(main.direction,3));
  }
  const path=new T.CatmullRomCurve3(nodes.map(local));
  const tube=new T.TubeGeometry(path,72,3.67,12,false);
  add(group,'bridge',tube,'grip');
  for (const [i,p] of [nodes[0],nodes.at(-1)].entries()) {
    add(group,'fillet-'+i,new T.SphereGeometry(3.67,16,10).translate(...local(p).toArray()),'grip');
  }
  return group;
}

function place(group,z,angle=0) {
  group.visible=true;
  group.position.z=z;
  group.rotation.z=angle;
}
const strokes=[[.39,.115],[.48,.087],[.57,.064],[.665,.05]];
function bladeProgress(t) {
  let u=.655*ease(t,.18,.36);
  for(const [s,f] of strokes) u+=f*ease(t,s,s+.022);
  return u+.029*ease(t,.688,.72);
}
function makeWire(lane,title,length,r,part,add) {
  const needle=part(lane,title+'-wire','UM1 teaching guide channel');
  add(needle,'tri-point',wire(length,r),'silver');
  const chuck=part(lane,title+'-chuck','Proximal wire holder');
  add(chuck,'collet',shell([[-27,3.8],[-26.6,4.46],rib(-25,4.88),rib(-10,4.88),
    [-9,3.72],[-5,3.71],[-4.7,3.39],[-2,2.14],[0,1.54],[0,r+.21],[-.19,r+.12],
    [-26.58,r+.12],[-27,r+.38]],50),'grip');
  add(chuck,'trim',collar(-8.44,-6.2,4.6,3.68),'gold');
  function move(t,entry,end,start) {
    const drive=ease(t,start+.14,.8);
    const z=entry+arrive(t-start,.14,188)+(end-entry)*drive;
    const spin=9*tau*(1-(1-span(t,start+.04,.8))**2);
    if (t>start) place(needle,z,spin);
    if (t>start && t<1) place(chuck,z-length+5+depart(t,.81),spin);
    return z;
  }
  function pull(t,end,start) {
    const z=end-(end+171)*ease(t,start,1);
    if(t<1) place(needle,z);
  }
  return {needle,move,pull};
}

const blue='#a5e1f6', gold='#ffcf8d';
const label=(name,pos,side,y,color=blue)=>[name,pos.toArray(),side,y,null,color];

export function nailSystem(spec) {
  if (spec.path) return shaftNailSystem(spec);
  const root=new T.Group();
  root.name='pfna-system';
  const {axes,frame,part,add}=mounting(root);
  const main=frame(vec(spec.origin),unit(spec.axis));
  const neck=frame(main.at(spec.neck.at),unit(spec.neck.axis));
  const far=frame(main.at(spec.distal.at),unit(spec.distal.axis));
  const nail=part(main,'nail','Trochanteric entry and intramedullary passage','implant');
  add(nail,'fenestrated',nailBody(spec,main.base.quaternion),'titanium');
  const aim=aimFrame(main,neck,far,part,add);
  const neckWire=makeWire(neck,'neck',181,.79,part,add);
  const distalWire=makeWire(far,'distal',128,.62,part,add);
  const head=part(neck,'blade','UM1 lateral opening, through proximal bore','implant');
  add(head,'helical',blade(spec.neck.end),'gold');
  const lock=part(far,'lock','UM1 distal channel through both cortices','implant');
  add(lock,'threaded',lockBolt(spec.distal.end+1.34),'titanium');
  lock.userData.pitch=pitch;
  const cap=part(main,'cap','Seated on proximal nail shoulder','implant');
  add(cap,'threaded',tailCap(),'gold');
  cap.userData.pitch=capLead;
  function drive(lane,id,tip,r,hole) {
    const g=part(lane,id+'-driver','External drive in mating recess');
    const base=id==='blade'?-129:-93;
    add(g,'hex',driver(tip,r,hole,base),'silver');
    add(g,'grip',handle(base,7.94,hole),'grip');
    add(g,'trim',collar(-92.94,-90.12,r+1.12,r-.12),'gold');
    return g;
  }
  const headDriver=drive(neck,'blade',2.2,3.14,1.05);
  const ram=part(neck,'striker','Sliding blade impact collar');
  add(ram,'slider',shell([[-12,5.6],[-11.8,6.14],rib(-11,7.16),rib(-3,7.16),
    [-2,5.9],[-.35,5.79],[0,5.4],[0,3.49],[-.5,3.38],[-11.56,3.38],[-12,3.65]],60),'silver');
  const lockDriver=drive(far,'lock',1.78,2.43,.84);
  const capDriver=drive(main,'cap',2.36,3.12,.75);
  const cutter=part(far,'distal-drill','UM1 cannulated distal drill');
  add(cutter,'flutes',drill(),'cutting');
  add(cutter,'chuck',handle(-99,7.4,.89),'blue');
  const chips=part(far,'chips','Transient entry debris','other');
  for(let j=0;j<10;j++) add(chips,'flake-'+j,new T.IcosahedronGeometry(.5,0).scale(.83,.53,.36),'chip');

  const neckEnd=spec.neck.end+2;
  const farEnd=spec.distal.end+2.44;
  const guideLabel=(near=true)=>label('瞄准套筒',near?neck.at(-55):far.at(-52),'left',.68);
  function update(stage,fraction) {
    const phase=phases.indexOf(stage),t=clamp(fraction);
    if (phase<0 || !Number.isFinite(fraction)) throw new Error('Unknown nail phase');
    for (const lane of axes) for (const group of lane.base.children) group.visible=false;
    root.visible=phase>=5;
    let tools='',labels=[],focus=main.at(spec.neck.at);
    if(phase>5) place(nail,0);
    if(phase>7) place(head,0);
    if(phase>10) place(lock,0);
    if(phase>11) place(cap,0);
    if (phase>=6 && phase<=10) {
      const dz=stage==='neckWire'?arrive(t,.154,210):0;
      if (stage!=='neckWire' || t>0) place(aim,dz);
    }
    if(stage==='nail') {
      const z=nailOffset(t,spec.length);
      if (t>0) place(nail,z);
      tools='PFNA 主钉 · 沿髓内导针打入';
      if(t>0) labels=[label('PFNA 主钉',main.at(z+Math.min(spec.length-7,Math.max(18,-z+5))),'right',.37,gold)];
      focus=main.at(Math.max(-12,Math.min(58,z+spec.length*.52)));
    } else if(stage==='neckWire') {
      const z=neckWire.move(t,spec.neck.entry,neckEnd,.15);
      tools=t<.15?'连接瞄准架':'瞄准架 · 股骨颈导针';
      if(t>0) labels=[label('瞄准架',neck.at(-55).addScaledVector(main.direction,aim.position.z),'left',.65)];
      if(t>.15) labels.push(label('股骨颈导针',neck.at(z),'right',.31));
      focus=neck.at(Math.max(-26,z*.6));
    } else if(stage==='neckBlade') {
      const u=bladeProgress(t);
      const z=(spec.neck.end+20)*(u-1)+arrive(t,.18);
      const angle=1.75*Math.min(0,z)/(spec.neck.end-14);
      neckWire.pull(t,neckEnd,.842);
      if (t>0) place(head,z,angle);
      if(t>0 && t<.842) {
        const driverZ=z-21.02+depart(t,.73,.842,176);
        place(headDriver,driverZ,angle);
        let gap=0;
        for(const [s] of strokes) gap+=16*(ease(t,s-.061,s-.032)-ease(t,s-.032,s));
        place(ram,driverZ-93.05-gap,angle);
      }
      tools=t<.73?'沿导针打入螺旋刀片并加压 · 术式示意，待医学审核':
        t<.842?'退出刀片打入器':'拔出股骨颈导针';
      labels=[guideLabel(),label('螺旋刀片',neck.at(z+spec.neck.end-5),'right',.31,gold)];
      if(headDriver.visible) labels.push(label('刀片打入器',neck.at(headDriver.position.z-7),'left',.32));
      else if(neckWire.needle.visible) labels.push(label('股骨颈导针',neck.at(neckWire.needle.position.z),'left',.32));
      focus=neck.at(Math.max(-25,(z+spec.neck.end)*.57));
    } else if(stage==='distalWire') {
      const z=distalWire.move(t,spec.distal.entry,farEnd,0);
      tools='瞄准架 · 远端导针';
      labels=[guideLabel(false),label('远端导针',far.at(z),'right',.33)];
      focus=far.at(Math.max(-20,z*.5));
    } else if(stage==='distalDrill') {
      const feed=ease(t,.21,.61),back=ease(t,.63,.84);
      const z=spec.distal.entry+arrive(t,.21)+(farEnd-1-spec.distal.entry)*(feed-back)+depart(t,.84);
      const angle=tau*(10*ease(t,.1,.61)-3*back);
      place(distalWire.needle,farEnd);
      if(t>0 && t<1) place(cutter,z,angle);
      if (t>.21 && t<.61) {
        chips.visible=true;
        chips.children.forEach((chip,j)=>{
          const k=(2.57*feed+.618*j)%1,a=2.4*j+feed;
          const radius=2.5+(3+.34*j)*k;
          chip.position.set(radius*Math.cos(a),radius*Math.sin(a),spec.distal.entry-.86-k*6);
          chip.scale.setScalar(Math.max(.002,Math.sin(k*Math.PI)*Math.min(1,feed*15,(1-feed)*10)));
          chip.rotation.set(5*k,1.78*j,7*k);
        });
      }
      tools=t<.63?'远端空心钻 · 沿导针扩孔':'远端空心钻 · 反转退出示意';
      labels=[guideLabel(false),label('空心钻',far.at(z),'right',.32,gold)];
      focus=far.at(-4);
    } else if(stage==='distalLock') {
      const travel=spec.distal.end+1.34+11.4;
      const offset=travel*(ease(t,.18,.74)-1);
      const z=offset+arrive(t,.18), angle=tau*offset/pitch;
      distalWire.pull(t,farEnd,.85);
      if(t>0) place(lock,z,angle);
      if(t>0 && t<.85) place(lockDriver,z-12.9+depart(t,.74,.85,164),angle);
      tools=t<.74?'远端锁定钉 · 空心六角驱动':t<.85?'退出六角驱动':'拔出远端导针';
      labels=[guideLabel(false),label('远端锁定钉',far.at(z+6),'right',.32,gold)];
      if(lockDriver.visible) labels.push(label('六角驱动',far.at(lockDriver.position.z-7),'left',.32));
      else if(distalWire.needle.visible) labels.push(label('远端导针',far.at(distalWire.needle.position.z),'left',.32));
      focus=far.at(-4);
    } else if(stage==='cap') {
      if(t<.17) place(aim,depart(t,0,.17,211));
      const offset=7.45*(ease(t,.31,.8)-1);
      const z=offset+arrive(t-.17,.14),angle=tau*offset/capLead;
      if(t>.17) place(cap,z,angle);
      if(t>.17 && t<1) place(capDriver,z-1.65+depart(t,.81),angle);
      tools=t<.17?'移除瞄准架':'尾帽 · 六角驱动';
      labels=[label(t<.17?'瞄准架':'尾帽',main.at(t<.17?aim.position.z-6:z-3),'right',.36,gold)];
      focus=main.at(2);
    } else if(stage==='locked') {
      tools='PFNA 主钉 · 螺旋刀片 · 远端锁定钉 · 尾帽';
      labels=[label('螺旋刀片',neck.at(43),'right',.28,gold),label('主钉',main.at(74),'left',.46),
        label('远端锁定钉',far.at(-9),'right',.71,gold),label('尾帽',main.at(-2),'left',.25)];
      focus=main.at(62);
    }
    root.updateMatrixWorld(true);
    return {labels,tools,focus:focus.toArray()};
  }
  update('idle',0);
  return {root,update};
}

// The shaft study reuses the locking hardware, drivers, collar, wire and
// aiming attachment. Its distal axis is entirely free of targeting hardware.
const shaftStages=['idle','open','guide','reamSmall','reamLarge','nail','proximalWire','proximalLock',
  'distalWire','distalDrill','distalLock','cap','locked','closeDeep','closeSkin','final'];

function shaftNailSystem(spec) {
  const path=nailPath(spec);
  const root=new T.Group();
  root.name='imn-system';
  const {axes,frame,part,add}=mounting(root,'imn');
  const main=frame(path.point(0),path.tangent(0));
  const nail=part(main,'nail','UM1 teaching canal, entry and shaft fracture','implant');
  const geometry=nailBody(spec,main.base.quaternion,path);
  add(nail,'fenestrated',geometry,'titanium');
  const station=c=>[c.at-7,c.at+7,c.at];
  const bend=bindCanal(geometry,path,[[0,8,0],station(spec.proximal),station(spec.distal)]);
  function moveNail(s) {
    place(nail,s);
    bend(s);
  }
  function drive(lane,id,tip,r,hole) {
    const g=part(lane,id+'-driver','External drive in mating recess');
    add(g,'hex',driver(tip,r,hole,-93),'silver');
    add(g,'grip',handle(-93,7.94,hole),'grip');
    add(g,'trim',collar(-92.94,-90.12,r+1.12,r-.12),'gold');
    return g;
  }
  function makeLock(id,channel) {
    const lane=frame(path.point(channel.at),unit(channel.axis));
    const near=id==='proximal',name=near?'近端':'远端';
    const needle=makeWire(lane,id,188,.62,part,add);
    const cutter=part(lane,id+'-drill','UM1 cannulated '+id+' drill');
    add(cutter,'flutes',drill(),'cutting');
    add(cutter,'chuck',handle(-99,7.4,.89),'blue');
    const flakes=part(lane,id+'-chips','Transient entry debris','other');
    for(let j=0;j<10;j++) add(flakes,'flake-'+j,new T.IcosahedronGeometry(.5,0).scale(.83,.53,.36),'chip');
    const bolt=part(lane,id+'-lock','UM1 '+id+' locking channel, both cortices','implant');
    const bit=drive(lane,id+'-lock',1.78,2.43,.84);
    const wireEnd=channel.end+2.8, drillEnd=channel.end+1.9, boltEnd=channel.end+1.55;
    // Reuse the existing turned screw and only change its threaded length.
    const home=channel.seat+11.2;
    const travel=boltEnd-channel.seat+.24;
    add(bolt,'threaded',lockBolt(boltEnd-home,Math.ceil(travel/pitch)*17),'titanium');
    Object.assign(bolt.userData,{pitch,seat:channel.seat,home,tip:boltEnd});
    const sleeve=()=>near?[label('近端瞄准器',lane.at(-55),'left',.67)]:[];
    function wireShot(t) {
      const z=needle.move(t,channel.entry,wireEnd,0);
      const labels=sleeve();
      if(t>0) labels.push(label(name+'导针',lane.at(z),'right',.32));
      return {tools:near?'近端瞄准器 · 旋转进针':'徒手透视示意 · 远端导针',labels,
        focus:lane.at(Math.max(-20,z*.42))};
    }
    function drillShot(t) {
      const feed=ease(t,.21,.61),back=ease(t,.63,.84);
      const z=channel.entry+arrive(t,.21)+(drillEnd-channel.entry)*(feed-back)+depart(t,.84);
      place(needle.needle,wireEnd);
      if(t>0 && t<1) place(cutter,z,tau*(11*ease(t,.1,.61)-3*back));
      if(t>.21 && t<.61) {
        flakes.visible=true;
        flakes.children.forEach((chip,j)=>{
          const k=(2.57*feed+.618*j)%1,a=2.4*j+feed;
          const radius=2.5+(3+.34*j)*k;
          chip.position.set(radius*Math.cos(a),radius*Math.sin(a),channel.seat-.55-k*6);
          chip.scale.setScalar(Math.max(.002,Math.sin(k*Math.PI)*Math.min(1,feed*15,(1-feed)*10)));
          chip.rotation.set(5*k,1.78*j,7*k);
        });
      }
      const labels=sleeve();
      labels.push(label(name+'导针',lane.at(wireEnd),'right',.32));
      if(cutter.visible) labels.push(label('空心钻',lane.at(z-5),'left',.32,gold));
      return {tools:name+'空心钻 · '+(t<.63?'沿导针扩孔':'反转退出示意'),labels,focus:lane.at(-4)};
    }
    function lockShot(t) {
      const offset=travel*(ease(t,.18,.74)-1);
      const z=offset+arrive(t,.18),angle=tau*offset/pitch;
      needle.pull(t,wireEnd,.85);
      if(t>0) place(bolt,home+z,angle);
      if(t>0 && t<.85) place(bit,home+z-12.9+depart(t,.74,.85,175),angle);
      const labels=sleeve();
      if(bolt.visible) labels.push(label(name+'锁定钉',lane.at(z+boltEnd-4),'right',.32,gold));
      if(bit.visible) labels.push(label('六角驱动',lane.at(bit.position.z-7),'left',.32));
      else if(needle.needle.visible) labels.push(label(name+'导针',lane.at(needle.needle.position.z),'left',.32));
      const tools=t<.74?name+'锁定钉 · 沿导针旋入':t<.85?'退出空心六角驱动':'拔出'+name+'导针';
      return {tools,labels,focus:lane.at(-4)};
    }
    return {lane,wireShot,drillShot,lockShot,settle:()=>place(bolt,home)};
  }
  const proximal=makeLock('proximal',spec.proximal);
  const distal=makeLock('distal',spec.distal);
  const aim=aimFrame(main,proximal.lane,null,part,add);
  const cap=part(main,'cap','Seated in open proximal shoulder','implant');
  add(cap,'threaded',tailCap(),'gold');
  cap.userData.pitch=capLead;
  const capDriver=drive(main,'cap',2.36,3.12,.75);
  function update(stage,fraction) {
    const phase=shaftStages.indexOf(stage),t=clamp(fraction);
    if(phase<0 || !Number.isFinite(fraction)) throw new Error('Unknown shaft nail phase');
    for (const lane of axes) for(const g of lane.base.children) g.visible=false;
    root.visible=phase>=5;
    let info={tools:'',labels:[],focus:path.point(0)};
    if(phase>5) moveNail(0);
    if(phase>7) proximal.settle();
    if(phase>10) distal.settle();
    if(phase>11) place(cap,0);
    if(stage==='nail') {
      const s=nailOffset(t,spec.length);
      if(t>0) moveNail(s);
      info={tools:'顺行髓内钉 · 沿导针打入',
        labels:t>0?[label('髓内主钉',path.point(s+Math.min(spec.length-8,Math.max(25,-s+32))),'right',.55,gold)]:[],
        focus:path.point(Math.max(-18,Math.min(124,s+spec.length*.62)))};
    } else if(stage==='proximalWire') {
      if(t>0) place(aim,arrive(t,.1,220));
      if(t<.1) {
        info={tools:'安装近端瞄准器',labels:t>0?[label('近端瞄准器',main.at(aim.position.z-6),'left',.32)]:[],
          focus:path.point(24)};
      } else if(t<.54) info=proximal.wireShot(span(t,.1,.54));
      else info=proximal.drillShot(span(t,.54,1));
    } else if(stage==='proximalLock') {
      if(t<1) place(aim,depart(t,.89,1,220));
      if(t<=.89) info=proximal.lockShot(span(t,0,.89));
      else {
        proximal.settle();
        info={tools:'移除近端瞄准器',labels:[label('近端锁定钉',proximal.lane.at(-7),'right',.3,gold)],
          focus:proximal.lane.at(0)};
      }
    } else if(stage==='distalWire') {
      info=t<=.38?{tools:'远端锁定孔 · 徒手透视正圆示意，待医学审核',
        labels:[label('远端锁定孔',distal.lane.at(0),'left',.35,gold)],focus:distal.lane.at(0)}:
        distal.wireShot(span(t,.38,1));
    } else if(stage==='distalDrill') info=distal.drillShot(t);
    else if(stage==='distalLock') info=distal.lockShot(t);
    else if(stage==='cap') {
      const offset=7.45*(ease(t,.21,.78)-1);
      const z=offset+arrive(t,.21),angle=tau*offset/capLead;
      if(t>0) place(cap,z,angle);
      if(t>0 && t<1) place(capDriver,z-1.65+depart(t,.8),angle);
      const labels=[label('尾帽',main.at(z-3),'right',.36,gold)];
      if(capDriver.visible) labels.push(label('六角驱动',main.at(capDriver.position.z-11),'left',.33));
      info={tools:t<.8?'尾帽 · 六角驱动':'退出六角驱动',labels,focus:path.point(3)};
    } else if(phase>=12) {
      info={tools:'顺行髓内钉 · 近端及远端锁定钉 · 尾帽',
        labels:[label('近端锁定钉',proximal.lane.at(-8),'left',.25,gold),
          label('髓内主钉',path.point(178),'right',.47),label('远端锁定钉',distal.lane.at(-9),'left',.71,gold)],
        focus:path.point(spec.length*.5)};
    }
    root.updateMatrixWorld(true);
    return {...info,focus:info.focus.toArray()};
  }
  update('idle',0);
  return {root,update};
}

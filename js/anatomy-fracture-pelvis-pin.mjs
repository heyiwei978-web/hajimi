import * as T from 'three';
import {finish} from './anatomy-studio.mjs';

const tau=2*Math.PI;
const clamp=t=>Math.max(0,Math.min(1,t));
const ramp=(t,a,b)=>{
  const r=clamp((t-a)/(b-a));
  return r*r*(3-2*r);
};
const vector=p=>new T.Vector3(...p);
const lead=2.65;

// Each entry is an independent ray hit on its corrected BP3D4 surface.
// Values describe the teaching mesh, including the shaft outside the crest.
export const pelvicTracks=[
  [-133.07680222,916.16552147,126.08690777],
  [-136.35711155,933.62112623,109.34123992],
  [133.21820804,916.47027437,126.24691963],
  [136.38471992,933.66914564,109.36762126]
].map((entry,index)=>{
  const x=(index<2?1:-1)*(index%2?.45:.38);
  const direction=[x,-Math.sqrt(1-x*x-.43**2),-.43];
  const exposed=index%2?125:108,depth=42;
  return {source:index<2?'FMA16586':'FMA16587',entry,direction,exposed,depth,
    length:exposed+depth,radius:2.35,pitch:lead};
});

// Surface samples in each track frame at radius 2.75. Use the entry
// cortex as the origin of the small escaping flakes, including on rewind.
const margins=[
  [1.405,1.341,1.192,.662,-.273,-1.066,-1.059,.191],
  [1.49,1.184,.52,.293,-.126,-.457,-.455,.811],
  [.872,1.274,1.36,1.417,.972,-.707,-1.267,-.189],
  [.197,.537,.83,1.301,.937,-.296,-.67,-.101]
];

const finishes={
  shaft:[0xe2eef6,.22,.95],silver:[0xb8c6cd,.26,.88],ink:[0x526878,.34,.76],
  blue:[0x247895,.36,.67],brass:[0xe0b366,.31,.81],flake:[0xf1d3ac,.77,0]
};

// Sweep the outside in increasing Z and the bore in reverse. On a solid
// part both ends collapse to one vertex apiece, without duplicate faces.
function profile(rows,sides=32) {
  const pos=[],faces=[];
  const rings=rows.map(row=>{
    const ids=[];
    for(let i=0;i<sides;i++) {
      const a=tau*i/sides;
      const [z,r]=typeof row==='function'?row(a):row;
      if(r===0 && i) ids.push(ids[0]);
      else {
        ids.push(pos.length/3);
        pos.push(r*Math.cos(a),r*Math.sin(a),z);
      }
    }
    return ids;
  });
  for(let k=0;k<rings.length;k++) {
    const a=rings[k],b=rings[(k+1)%rings.length];
    for(let i=0;i<sides;i++) {
      const j=(i+1)%sides;
      if(a[i]!==a[j]) faces.push(a[i],a[j],b[i]);
      if(b[i]!==b[j]) faces.push(a[j],b[j],b[i]);
    }
  }
  const g=new T.BufferGeometry();
  g.setAttribute('position',new T.Float32BufferAttribute(pos,3));
  g.setIndex(faces);
  g.computeVertexNormals();
  return g;
}

const rib=(z,r,n=12)=>a=>[z,r*(.953+.047*Math.cos(a*n))];
const ring=(z,d,r,b)=>profile([[z,r-.13],[z+.13,r],[z+d-.13,r],[z+d,r-.13],[z+d,b],[z,b]]);
const flats=(z,r)=>a=>[z,r*Math.cos(tau/12)/Math.cos(a%(tau/6)-tau/12)];

function threaded(track) {
  const {radius:r,length:L,depth,pitch}=track;
  const rows=[[-L,0],flats(-L,1.85),flats(-L+.39,2.22),flats(-L+7,2.22),
    [-L+7.34,2.19],[-L+7.71,r],[-depth-4,r],[-depth-2.45,r],[-depth-.98,r],[-depth+.42,r]];
  const start=-depth+.94,last=-3.82;
  const divisions=Math.ceil((last-start)/pitch*12);
  // Positive single-start helical cutting thread. The flute scallops at
  // its leading end continue onto the three ground faces of the point.
  for(let i=0;i<=divisions;i++) {
    const z=start+(last-start)*i/divisions;
    rows.push(a=>{
      const phase=z/pitch-a/tau;
      const tooth=1-ramp(Math.abs(phase-Math.round(phase)),.064,.425);
      const flute=(.5+.5*Math.cos(3*a+.43*z))**4;
      const radius=r-(.54*(1-tooth)+.4*flute*ramp(z,-9,-4))*ramp(z,start,start+1.51);
      return [z,radius];
    });
  }
  for(const [z,size] of [[-3.68,1.76],[-3.26,1.77],[-1.2,1.19],[-.32,.41]]) {
    rows.push(a=>{
      const flute=(.5+.5*Math.cos(3*a+.43*z))**4;
      return [z,size*(1-.39*flute)];
    });
  }
  rows.push([0,0]);
  const g=profile(rows,30);
  // A longitudinal witness mark on the smooth shaft shows rotation
  // without adding a raised strip inside the sliding connector sleeve.
  const colors=new T.BufferAttribute(new Float32Array(3*g.attributes.position.count).fill(1),3);
  for(const row of [5,6]) colors.setXYZ(1+(row-1)*30,.1,.32,.53);
  g.setAttribute('color',colors);
  return g;
}

function holder(add) {
  // The three closing shoes sit inside the nose. They clear the driver
  // flats on release before the chuck retracts along the original axis.
  add('barrel',()=>profile([[-43,2.98],[-42.41,3.76],[-38.1,3.76],[-37.68,4.39],
    [-33.23,4.39],[-32.42,4.82],rib(-31.61,5.94),rib(-30.8,6.31),rib(-16.72,6.31),
    rib(-15.96,5.94),[-15.35,4.95],[-11.38,4.95],[-10.66,4.27],[-4.17,3.95],[-3.87,3.72],
    [-3.87,3.32],[-4.25,3.15],[-13.14,3.15],[-14,2.6],[-42.12,2.6],[-43,2.84]],48),'silver');
  add('collar',()=>ring(-36.84,2.93,4.53,4.38),'blue');
  add('stripe',()=>ring(-14.9,1.22,5.11,4.93),'brass');
  add('shank',()=>profile([[-54.8,0],[-54.8,3.1],[-53.9,3.72],[-47.3,3.72],
    [-46.47,3.43],[-43.43,3.43],[-42.42,2.43],[-42.42,0]]),'ink');
  add('crossbar',()=>profile([[-17.5,0],[-17.5,1.84],[-16.92,2.24],[-15.5,2.24],
    rib(-15.11,2.43,8),rib(-8.8,2.43,8),[-8.56,1.81],[-7.74,1.55],[7.74,1.55],[8.56,1.81],
    rib(8.8,2.43,8),rib(15.11,2.43,8),[15.5,2.24],[16.92,2.24],[17.5,1.84],[17.5,0]],32)
    .rotateY(Math.PI/2).translate(0,0,-51.07),'silver');
  add('bar-end',()=>ring(15.59,1.03,2.41,2.21).rotateY(Math.PI/2).translate(0,0,-51.07),'blue');
  const jaws=Array.from({length:3},(_,i)=>{
    const m=add('jaw-'+(i+1),()=>{
      const shape=new T.Shape([[2.13,-.88],[2.17,-1.01],[2.49,-1.12],[2.67,-.64],
        [2.72,0],[2.67,.64],[2.49,1.12],[2.17,1.01],[2.13,.88]].map(p=>new T.Vector2(...p)));
      return new T.ExtrudeGeometry(shape,{depth:6.99,bevelSize:.046,bevelThickness:.11,bevelSegments:2})
        .translate(0,0,-10.42);
    },'ink');
    m.rotation.z=tau*(i/3+1/12);
    return m;
  });
  return gap=>jaws.forEach(m=>{
    m.position.set(gap*Math.cos(m.rotation.z),gap*Math.sin(m.rotation.z),0);
  });
}

// A gently eased lead-in and release preserve readable motion through
// most of the advance. All poses are functions of the current shot alone.
function feed(t) {
  const s=clamp((t-.18)/.6),a=.14;
  const distance=s<a?s*s/(2*a):s>1-a?1-a-(1-s)**2/(2*a):s-a/2;
  return distance/(1-a);
}

function pinTrack(root,track,index,materials) {
  const frame=new T.Group();
  const n=index+1;
  frame.name='pelvic-track-'+n;
  const z=vector(track.direction),x=new T.Vector3(1,0,0).projectOnPlane(z).normalize();
  const y=z.clone().cross(x);
  frame.quaternion.setFromRotationMatrix(new T.Matrix4().makeBasis(x,y,z));
  frame.position.copy(vector(track.entry));
  root.add(frame);
  const at=s=>frame.position.clone().addScaledVector(z,s).toArray();
  function part(name,role,contact) {
    const group=new T.Group();
    group.name='pelvic-'+name+'-'+n;
    frame.add(group);
    function add(suffix,make,finishName) {
      const g=make();
      g.computeBoundingBox();
      if(!materials.has(finishName)) {
        const [color,roughness,metalness]=finishes[finishName];
        const m=new T.MeshPhysicalMaterial({color,roughness,metalness,vertexColors:finishName==='shaft'});
        finish(m,g,{finish:metalness?'metal':'cut'},new T.Vector3());
        materials.set(finishName,m);
      }
      const mesh=new T.Mesh(g,materials.get(finishName));
      mesh.name=group.name+'-'+suffix;
      mesh.userData={role,partOf:group.name,axisIndex:index,contact,xray:role!=='other'};
      mesh.castShadow=mesh.receiveShadow=role!=='other';
      group.add(mesh);
      return mesh;
    }
    return {group,add};
  }
  const pin=part('pin','implant',track.source+' iliac crest entry, between tables');
  pin.add('threaded',()=>threaded(track),'shaft');
  const chuck=part('chuck','instrument','External flats at free end of pin');
  const jaws=holder(chuck.add);
  const chips=part('chips','other','Local flakes at '+track.source+' entry');
  const flakes=margins[index].map((_,i)=>chips.add('flake-'+(i+1),()=>
    new T.IcosahedronGeometry(.53,0).scale(.55+.22*(i%3),.46,.38),'flake'));
  function scatter(s) {
    const u=clamp((s-1.5)/32);
    chips.group.visible=u>0 && u<1;
    for(const [i,m] of flakes.entries()) {
      const t=clamp((u-.062*i)/.55),a=.27+tau*i/8;
      const r=2.75+t*(3.17+.41*(i%3));
      m.position.set(r*Math.cos(a),r*Math.sin(a),margins[index][i]-.27-5.46*t+1.2*t*t);
      m.rotation.set(6*t+i,3*t,5.2*t);
      m.visible=t>0 && t<1;
      m.scale.setScalar(Math.max(.001,Math.sin(t*Math.PI)));
    }
  }
  return (status,t)=>{
    const active=status===0;
    frame.visible=status>=0 && (!active || t>0);
    chuck.group.visible=active && t>0 && t<1;
    const distance=active?track.depth*feed(t)-214*(1-clamp(t/.18))**3:track.depth;
    const spin=tau*(distance-track.depth)/track.pitch;
    pin.group.position.z=distance;
    pin.group.rotation.z=distance<0?-tau*track.depth/track.pitch:spin;
    chuck.group.rotation.z=pin.group.rotation.z;
    // Retract along the free end only after the jaws have released.
    chuck.group.position.z=distance-track.length+9.5-214*clamp((t-.835)/.165)**3;
    jaws(.23*ramp(t,.78,.835));
    scatter(active?distance:track.depth);
    if(!active) return null;
    const side=index<2?'右':'左',labelSide=index<2?'left':'right';
    const name=side+'侧第'+(index%2+1)+'枚外固定针';
    const labels=[[side+'髂嵴入点',track.entry,labelSide,.34,null,'#a9e5f6']];
    if(t>.12) labels.push([t<.78?'旋进针尖':'针尖位置示意',at(distance),index<2?'right':'left',.63,null,'#fac584']);
    const action=t<.18?'髂嵴定位':t<.78?'沿髂翼旋进示意':'松开夹头并退出';
    return {tools:name+' · '+action,labels,focus:at(Math.max(0,distance*.45))};
  };
}

export function pelvicPins(spec,shots) {
  const sequence=shots.filter(s=>s.stage==='pelvicPin');
  const start=shots.indexOf(sequence[0]);
  if(sequence.length!==4 || sequence.some((s,i)=>s.index!==i || shots[start+i]!==s)) {
    throw new Error('Invalid iliac pin sequence');
  }
  const root=new T.Group();
  root.name='pelvic-pins';
  const materials=new Map();
  const tracks=pelvicTracks.map((track,i)=>pinTrack(root,track,i,materials));
  function update(shot,fraction) {
    if(!Number.isFinite(fraction)) throw new Error('Invalid iliac pin progress');
    const i=shots.findIndex(s=>s===shot || (s.stage===shot.stage && s.index===shot.index));
    if(i<0) throw new Error('Unknown iliac pin shot');
    root.visible=i>=start;
    const t=clamp(fraction);
    let info;
    tracks.forEach((play,k)=>{
      const live=play(i-start-k,t);
      if(live) info=live;
    });
    root.updateMatrixWorld(true);
    return info || {tools:'',labels:[],focus:pelvicTracks[0].entry};
  }
  update(shots[0],0);
  return {root,update,tracks:pelvicTracks};
}

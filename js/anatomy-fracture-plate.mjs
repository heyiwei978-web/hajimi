import * as T from 'three';
import {finish} from './anatomy-studio.mjs';
import {plateFrame,plateGeometry,thread,cupRadius,coneRadius,headTravel} from './anatomy-fracture-plating.mjs';

const tau=2*Math.PI;
const clamp=t=>Math.max(0,Math.min(1,t));
const span=(t,a,b)=>clamp((t-a)/(b-a));
const ease=(t,a,b)=>{const v=span(t,a,b);return v*v*(3-2*v);};
const arrive=(t,d,k=186)=>-k*(1-span(t,0,d))**3;
const depart=(t,d,k=186)=>-k*span(t,d,1)**3;
const wireLength=162;
const polygon=(r,a,n)=>r*Math.cos(Math.PI/n)/Math.cos(a%(tau/n)-Math.PI/n);
const hex=(z,r)=>a=>[z,polygon(r,a,6)];
const rib=(z,r,n=8)=>a=>[z,r*(.95+.05*Math.cos(n*a))];
const gold='#fac584',blue='#a9e5f6';
const label=(name,p,side,y,color=blue)=>[name,p.toArray(),side,y,null,color];

// The eccentric head travels down the ramp while the drilled far fragment
// and all coaxial parts translate together. Match the rigid-motion keys.
export function compressionProgress(index,t) {
  if(index!==1) return index>1?1:0;
  const u=span(t,.70,.88);
  return u<.5?2*u*u:1-2*(1-u)**2;
}

// A revolved closed cross section, also used for the open viewing slot.
// The first surface goes forward, the return path goes back through the bore.
function shell(rows,sides=36,gap=0) {
  const xyz=[],index=[];
  const count=sides+Number(gap>0);
  const rings=rows.map(row=>{
    const ids=[];
    for(let i=0;i<count;i++) {
      const a=.5*gap+(tau-gap)*i/sides;
      const [z,r]=typeof row==='function'?row(a):row;
      if(!r && i) ids.push(ids[0]);
      else {
        ids.push(xyz.length/3);
        xyz.push(r*Math.cos(a),r*Math.sin(a),z);
      }
    }
    return ids;
  });
  rings.forEach((a,j)=>{
    const b=rings[(j+1)%rings.length];
    for(let i=0;i<sides;i++) {
      const k=(i+1)%count;
      if(a[i]!==a[k]) index.push(a[i],a[k],b[i]);
      if(b[i]!==b[k]) index.push(a[k],b[k],b[i]);
    }
  });
  if(gap>0) {
    const outline=rows.map(([z,r])=>new T.Vector2(r,z));
    for(const [a,b,c] of T.ShapeUtils.triangulateShape(outline,[])) {
      index.push(rings[a][0],rings[b][0],rings[c][0],rings[c][sides],rings[b][sides],rings[a][sides]);
    }
  }
  const g=new T.BufferGeometry();
  g.setAttribute('position',new T.Float32BufferAttribute(xyz,3));
  g.setIndex(index);
  g.computeVertexNormals();
  return g;
}
function band(z,size,r,bore) {
  return shell([[z,r-.1],[z+.08,r],[z+size-.08,r],[z+size,r-.1],[z+size,bore],[z,bore]]);
}
function needle(size,r) {
  const tip=(z,R)=>a=>[z,polygon(R,a,3)];
  return shell([[-size,0],[-size,.78*r],[-size+.14,r],[-4,r],[-3.65,.97*r],
    tip(-3.2,.99*r),tip(-.34,.082),[0,0]],24);
}
function plateBolt({length,lag,smooth,cortical,pitch}) {
  // Locking heads share the shaft thread phase. Cortical heads instead
  // bear on the smooth conical seat used to construct the plate.
  const rows=cortical?[[0,2.34],[.095,2.56],[.275,2.756],[.35,2.79]]:
    lag?[[0,2.47],[.095,2.66],[.29,2.775],[.35,2.79]]:
    [[0,2.22],[.095,2.36],[.29,2.415],[.35,2.38]];
  for(let i=0;i<=22;i++) {
    const z=.39+1.84*i/22;
    if(cortical) rows.push([z,Math.min(2.83,coneRadius(z))]);
    else rows.push(lag?[z,cupRadius(z)-.061]:a=>[z,2.325+.37*thread(z,a)]);
  }
  if(cortical) rows.push([2.31,coneRadius(2.31)],[2.48,coneRadius(2.48)],[2.68,1.51]);
  else rows.push([2.31,2.235],[2.48,1.89],[2.68,1.51]);
  // Keep the near fragment on the smooth glide segment. The first crest
  // forms beyond the cut, with the same insertion lead as the lock screws.
  const first=lag?smooth:2.82;
  const turns=Math.ceil((lag?length-smooth-.71:length-3.5)/pitch);
  const samples=turns*10;
  for(let i=0;i<=samples;i++) {
    const z=first+(lag?length-smooth-.71:length-3.53)*i/samples;
    rows.push(a=>[z,1.51+.39*thread(z,a,pitch)*clamp(Math.min(i,samples-i)/5)]);
  }
  rows.push([length-.36,1.35],[length,1.03],[length,.85],[length-.28,.748],
    [2,.748],[1.82,.865],hex(1.82,1.38),hex(1.66,1.51),hex(.2,1.51),hex(0,1.71));
  return shell(rows,24);
}
function cutter() {
  const rows=[[-107,1.43],[-106.77,1.58],[-34,1.58]];
  for(let i=0;i<=72;i++) {
    const z=-33.8+i*33.1/72;
    rows.push(a=>[z,1.58-.473*ease(z,-34,-32)*(.5+.5*Math.sin(2*a-tau*z/7.6))**1.52]);
  }
  for(const [z,r,w] of [[-.2,1.58,.43],[0,1.49,.42],[-.1,.9,.2],[-.26,.785,.14]]) rows.push(a=>{
    const q=(.5+.5*Math.sin(2*a+.53))**1.52;
    return [z-w*q,r-Math.max(0,r-1.115)*q];
  });
  return shell([...rows,[-1,.785],[-106.8,.785],[-107,.91]],32);
}
function driver() {
  return shell([[-109,2.06],[-108.69,2.24],[-12,2.24],[-8,2.11],[-5,1.86],
    hex(-3.44,1.38),hex(-.19,1.38),hex(0,1.22),[0,.93],[-.19,.793],
    [-108.72,.793],[-109,1.04]]);
}
function grip(z,r,hole) {
  return shell([[z-42,.65*r],[z-41,.83*r],rib(z-39,.98*r),rib(z-35,r),rib(z-20,.92*r),
    rib(z-16,.89*r),[z-14,.62*r],[z-11,.62*r],[z-10,.86*r],[z-9,.86*r],
    [z-8,.66*r],[z-4,.47*r],[z-1,.41*r],[z,.31*r],[z,hole+.18],
    [z-.4,hole],[z-41.75,hole],[z-42,hole+.21]],48);
}
function gaugeTube() {
  return shell([[-148,2.83],[-147.62,3.1],[-47,3.1],[-46.7,2.95],[-46.7,1.06],
    [-47.22,.89],[-147.68,.89],[-148,1.14]],40,1.17);
}
function graduations() {
  const coords=[],faces=[];
  for(let j=0;j<32;j++) {
    const z=-143+2.96*j,w=j%5?.31:.63;
    const arc=j%5?.35:.81;
    // The open slot faces the camera. Start the marks at its forward
    // lip so the index remains visible while the sleeve covers the wire.
    const g=shell([[z,3.096],[z+.035,3.132],[z+w-.035,3.132],[z+w,3.096],
      [z+w-.042,3.072],[z+.042,3.072]],6,tau-arc).rotateZ(.61+arc*.5-Math.PI);
    const offset=coords.length/3;
    for(const v of g.attributes.position.array) coords.push(v);
    for(const i of g.index.array) faces.push(offset+i);
  }
  const out=new T.BufferGeometry();
  out.setAttribute('position',new T.Float32BufferAttribute(coords,3));
  out.setIndex(faces);
  out.computeVertexNormals();
  return out;
}

const appearance={
  plate:[0xaebdce,.37,.87],bolt:[0xe2bf84,.35,.85],wire:[0xe4edf5,.23,.94],
  cutter:[0xe6eaf3,.25,.94],silver:[0xc8d7e5,.31,.9],brass:[0xcdaa64,.34,.86],
  grip:[0x546e85,.36,.84],blue:[0x427b9e,.34,.86],ink:[0x263847,.3,.84],chip:[0xeadab9,.77,0]
};
function etch(m) {
  const prior=m.onBeforeCompile;
  m.customProgramCacheKey=()=> 'plate-recessed-drill';
  m.onBeforeCompile=shader=>{
    prior(shader);
    shader.fragmentShader=shader.fragmentShader.replace('#include <color_fragment>',
      '#include <color_fragment>\n'+
      'float gap=abs(mod(mm.z+2.5,5.)-2.5);\n'+
      'if(mm.z< -35. && mm.z> -101. && length(mm.xy)>1.3) diffuseColor.rgb *= .13+.87*smoothstep(.09,.31,gap);');
  };
}
function hardware(source) {
  const materials=new Map(),parts=new Map();
  function part(parent,name,axisIndex,contact,role='instrument') {
    const group=new T.Group();
    group.name='plate-'+name;
    group.userData={partOf:group.name,role,axisIndex,contact,xray:role!=='other'};
    parent.add(group);
    return group;
  }
  function add(group,name,key,make,tint) {
    if(!parts.has(key)) parts.set(key,make());
    const g=parts.get(key);
    if(!materials.has(tint)) {
      const [color,roughness,metalness]=appearance[tint];
      const m=new T.MeshPhysicalMaterial({color,roughness,metalness});
      finish(m,g,{finish:metalness?'metal':'cut'},new T.Vector3());
      if(tint==='cutter') etch(m);
      materials.set(tint,m);
    }
    const mesh=new T.Mesh(g,materials.get(tint));
    mesh.name=group.name+'-'+name;
    mesh.userData={...group.userData};
    mesh.castShadow=mesh.receiveShadow=group.userData.role!=='other';
    group.add(mesh);
    return mesh;
  }
  return {part,add,source};
}

function mountWire(base,name,holder,i,length,r,kit) {
  const {part,add}=kit;
  const wire=part(base,name,i,kit.source+' guide passage');
  add(wire,'tri-point','wire-'+r,()=>needle(length,r),'wire');
  const chuck=part(base,holder,i,'External guide holder');
  add(chuck,'collet','collet',()=>shell([[-24,3.6],[-23.76,4.15],rib(-22,4.52),
    rib(-11,4.52),[-10.11,3.13],[-6.4,3.13],[-5.76,2.97],[-3,1.8],[-.21,1.27],
    [0,1.19],[0,.815],[-.28,.69],[-23.73,.69],[-24,1.04]],48),'grip');
  add(chuck,'index','collet-index',()=>band(-9.85,2.43,3.62,3.11),'brass');
  function advance(t,tip) {
    const z=arrive(t,.19)+tip*ease(t,.19,.82);
    const angle=tau*8*(1-(1-span(t,.12,.82))**2);
    if(t>0) place(wire,z,angle);
    if(t>0 && t<1) place(chuck,z-length+4+depart(t,.82),angle);
    return z;
  }
  function pull(t,tip) {
    const z=tip-(tip+138)*ease(t,.14,1);
    if(t<1) place(wire,z);
    if(t>0 && t<1) place(chuck,z-length+4+arrive(t,.14,79));
    return z;
  }
  return {wire,advance,pull};
}

function installLane(container,h,i,kit) {
  const wireEnd=h.length+1.5,drillEnd=h.length+.45;
  if(h.limit!==undefined && !(Math.max(wireEnd,drillEnd,h.length)<h.limit)) {
    throw new Error('Plate tool would cross the inferior cortex at hole '+(i+1));
  }
  const base=new T.Group();
  const k=i+1;
  base.name='plate-channel-'+k;
  base.position.set(...h.foot,h.start);
  if(h.tilt) base.quaternion.copy(h.tilt);
  container.add(base);
  const {part,add}=kit;
  const group=(id,contact,role)=>part(base,id+'-'+k,i,contact,role);
  const guide=mountWire(base,'wire-'+k,'chuck-'+k,i,wireLength,.57,kit);
  const drill=group('drill',kit.source+' guided pilot bore');
  add(drill,'flutes','cutter',cutter,'cutter');
  add(drill,'drive','drill-motor',()=>grip(-107,7.14,.84),'blue');
  const chips=group('chips','Brief debris at hole exit','other');
  for(let j=0;j<8;j++) add(chips,'flake-'+j,'chip',()=>new T.IcosahedronGeometry(.5,0).scale(.51,.33,.27),'chip');
  const gauge=group('gauge','External length reference at plate face');
  add(gauge,'toe','toe',()=>shell([[-46.7,2.76],[-46.5,2.95],[-44,2.95],[-42,2.33],
    [-9,2.33],[-7,2.61],[-3.12,3.34],[-1.14,3.34],[-.1,2.83],[0,2.7],
    [0,1.08],[-.33,.9],[-46.41,.9],[-46.7,1.12]]),'silver');
  add(gauge,'window','window',gaugeTube,'silver');
  add(gauge,'scale','graduations',graduations,'ink');
  const cursor=add(gauge,'cursor','cursor',()=>band(-1.17,2.34,3.86,3.24),'brass');
  add(gauge,'grip','gauge-grip',()=>grip(-148,5.62,.89),'blue');
  const contact=h.cortical?' cortical thread, smooth bearing head':
    h.lag?' smooth glide shank, distal lag thread':' threaded locking purchase, flush plate face';
  const screw=group('screw',kit.source+contact,'implant');
  const bolt=add(screw,'cannulated','bolt-'+h.length+'-'+h.smooth,()=>plateBolt(h),h.lag||h.cortical?'silver':'bolt');
  Object.assign(screw.userData,{pitch:h.pitch,length:h.length});
  if(h.cortical) {
    const kind=h.shift?'eccentric':'cortical';
    Object.assign(screw.userData,{kind});
    Object.assign(bolt.userData,{kind});
  }
  if(h.lag) {
    Object.assign(screw.userData,{kind:'lag',threadStart:h.smooth});
    Object.assign(bolt.userData,{kind:'lag',threadStart:h.smooth});
  }
  const bit=group('driver','Recessed hex drive over guide wire');
  add(bit,'hex','driver',driver,'silver');
  add(bit,'handle','drive-handle',()=>grip(-109,7.36,.86),'grip');
  add(bit,'trim','drive-index',()=>band(-108,2.12,2.8,2.22),'brass');
  const at=h.shift?t=>h.at(t).addScaledVector(kit.slide,(h.foot[1]-base.position.y)/h.shift):h.at;
  return {...h,at,base,guide,drill,chips,gauge,cursor,screw,bit,k,wireEnd,drillEnd};
}
function place(group,z,spin=0) {
  group.visible=true;
  group.position.z=z;
  group.rotation.z=spin;
}

function drillAdvance(l,t) {
  const progress=ease(t,.19,.61),back=ease(t,.64,.84);
  const z=arrive(t,.19)+l.drillEnd*(progress-back)+depart(t,.84);
  if(t>0 && t<1) place(l.drill,z,tau*(12*ease(t,.12,.61)-3*back));
  if(z>l.depth && t<.61) {
    l.chips.visible=true;
    l.chips.children.forEach((m,i)=>{
      const f=span(z,l.depth,l.drillEnd);
      const u=(f*2.38+i*.618)%1;
      const a=i*2.4+f;
      const r=1.92+(3.37+.21*i)*u;
      m.position.set(r*Math.cos(a),r*Math.sin(a)+1.8*u*u,-.55-4.5*u);
      m.rotation.set(5*u,4*i+u,u*7);
      m.scale.setScalar(Math.max(.001,Math.sin(Math.PI*u)*Math.min(1,13*f,(1-f)*8)));
    });
  }
  return z;
}

function measure(l,t) {
  const z=arrive(t,.3)+depart(t,.71)-.043;
  if(t>0 && t<1) place(l.gauge,z);
  l.cursor.position.z=-55+ease(t,.3,.7)*(l.wireEnd-wireLength+55);
  return z;
}
function insert(l,t) {
  const offset=l.shift?-(l.length+1-headTravel)*(1-ease(t,.075,.30))-headTravel*(1-l.progress):
    -(l.length+1)*(1-ease(t,.17,.81));
  const z=offset+arrive(t,l.shift?.075:.17),spin=tau*offset/l.pitch;
  if(t>0) place(l.screw,z,spin);
  if(t>0 && t<1) place(l.bit,z+1.49+depart(t,l.shift?.90:.81),spin);
  return z;
}

// All operations own their transforms. Seeking backward or jumping from a
// finished plate to a different hole requires no replay or accumulated angle.
function operate(l,t) {
  const id=l.shift?'第2孔 · 偏心位':'第'+l.k+'孔';
  const bolt=l.cortical?'皮质骨螺钉 '+l.k:l.lag?'拉力螺钉':'锁定钉 '+l.k;
  const focus=l.at(l.length*.33);
  const labels=[label(id,l.at(-.28),'left',.32)];
  let tools;
  if(t<.18) {
    const z=l.guide.advance(span(t,0,.18),l.wireEnd);
    if(l.guide.wire.visible) labels.push(label('导针',l.at(z),'right',.63));
    tools=l.row+' · '+id+' · 旋转进针';
  } else if(t<.43) {
    place(l.guide.wire,l.wireEnd);
    const u=span(t,.18,.43),z=drillAdvance(l,u);
    if(l.drill.visible) labels.push(label('空心钻',l.at(z-3),'right',.63,gold));
    const feed=l.limit!==undefined?'沿针限深钻入示意':'沿针钻入';
    tools=id+' · 空心钻'+(u<.64?feed:'反转退出示意');
    if(l.limit!==undefined) labels.push(label('下方皮质',l.at(l.limit),'left',.68,gold));
  } else if(t<.61) {
    place(l.guide.wire,l.wireEnd);
    const z=measure(l,span(t,.43,.61));
    if(l.gauge.visible) labels.push(label('测深尺',l.at(z-8),'right',.61,gold));
    tools=id+' · 测深尺对照导针尾端';
    focus.copy(l.at(-33));
  } else if(t<.91) {
    place(l.guide.wire,l.wireEnd);
    const z=insert(l,span(t,.61,.91));
    labels.length=0;
    if(l.screw.visible) labels.push(label(bolt,l.at(z+l.length-4),'right',l.shift?.502:.32,gold));
    if(l.bit.visible) labels.push(label('六角驱动',l.at(l.bit.position.z-9),'left',l.limit!==undefined?.37:.65));
    if(l.limit!==undefined) labels.push(label('下方皮质',l.at(l.limit),'left',.68,gold));
    if(l.lag && l.screw.visible) labels.push(label('光杆段',l.at(z+l.smooth*.57),'left',.33));
    if(l.cortical) {
      if(l.shift) labels.push(label('偏心滑孔',l.at(0),'left',.238,gold));
      tools=l.shift?'偏心孔 · 钉头沿斜面滑移加压示意':id+' · 旋入皮质骨螺钉';
    } else tools=l.lag?'拉力螺钉 · 远段螺纹与加压示意':id+' · 六角驱动旋入锁定钉';
  } else {
    place(l.screw,0);
    const z=l.guide.pull(span(t,.91,1),l.wireEnd);
    labels[0]=label(bolt,l.at(0),'left',.33,gold);
    if(l.guide.wire.visible) labels.push(label('拔出导针',l.at(z),'right',.68));
    tools=id+' · 钉尾齐平 · 拔出导针';
  }
  return {labels,tools,focus:focus.toArray()};
}

function captions(source,holes) {
  if(source==='UM35') return {
    center:holes[1],name:'跟骨外侧解剖型钢板',fitting:'外侧壁贴合 · 临时针穿过板窗',
    row:i=>['后关节面下支撑','载距突方向示意 · 待审核','跟骨结节固定','跟骨前部固定'][i],
    locked:()=>({tools:'跟骨外侧壁钢板 · 四孔锁定',labels:[
      label('关节面下支撑钉',holes[0].at(holes[0].length*.74),'left',.32,gold),
      label('载距突方向 · 待审核',holes[1].at(holes[1].length*.88),'right',.65)]})
  };
  if(holes[0].cortical) {
    const bone=source==='FMA23467'?'尺骨':'桡骨';
    const name=bone+'直型加压钢板';
    return {
      name,center:holes[0],fitting:name+' · 贴合',
      row:i=>bone+(i===1 || i===2?'远端固定':'近端固定'),
      locked:()=>({tools:name+' · 皮质骨螺钉固定示意',labels:[
        label(name,holes[0].at(0),'left',.32,gold),
        label('偏心加压孔',holes[1].at(0),'right',.65)]})
    };
  }
  if(source==='FMA13322') return {
    center:holes[0],name:'锁骨上方解剖型钢板',fitting:'锁骨上方钢板 · 随形贴合',
    row:i=>i<3?'肩峰侧锁定':'胸骨侧锁定',
    locked:()=>({tools:'锁骨上方钢板 · 骨折两侧锁定示意',labels:[
      label('肩峰侧锁定钉',holes[1].at(0),'left',.32,gold),
      label('胸骨侧锁定钉',holes[4].at(0),'right',.64)]})
  };
  if(source==='FMA23130') return {
    center:holes[2],name:'肱骨近端外侧锁定钢板',fitting:'大结节外侧 · 解剖型锁定钢板贴合',
    row:i=>i<4?'肱骨头多方向锁定':'骨干锁定',
    locked:()=>({tools:'肱骨近端钢板 · 多方向锁定与骨干固定示意',labels:[
      label('肱骨头内锁定钉',holes[0].at(holes[0].length*.79),'right',.31,gold),
      label('外侧锁定钢板',holes[4].at(0),'left',.64)]})
  };
  if(source==='FMA23464') return {
    center:holes[1],name:'桡骨掌侧锁定钢板',fitting:'桡骨掌侧锁定钢板 · 随形贴合',
    row:i=>i<3?'远端排钉':'近端锁定',
    locked:()=>({tools:'掌侧锁定钢板 · 远端排钉与近端锁定示意',labels:[
      label('关节面下排钉',holes[1].at(holes[1].length*.7),'right',.31,gold),
      label('掌侧钢板',holes[4].at(0),'left',.64)]})
  };
  if(source==='UM3') return {
    center:holes[0],name:'腓骨外侧钢板',fitting:'腓骨外侧钢板 · 随形贴合',
    row:i=>holes[i].lag?'跨骨折线拉力钉':'腓骨板锁定',
    locked:()=>({tools:'腓骨外侧钢板 · 拉力螺钉与锁定钉示意',labels:[
      label('拉力螺钉',holes[0].at(holes[0].smooth),'right',.31,gold),
      label('腓骨外侧钢板',holes[1].at(0),'left',.64)]})
  };
  return {
    center:holes[Math.floor(holes.length*.5)],name:'解剖型锁定钢板',fitting:'外侧解剖型锁定钢板 · 贴合',
    row:i=>i<3?'近端排钉':'干段锁定',
    locked:()=>({tools:'外侧解剖型锁定钢板 · 近端排钉与干段锁定示意',labels:[
      label('近端排钉',holes[1].at(17),'right',.29,gold),
      label('外侧钢板',holes.at(-1).at(0),'left',.67)]})
  };
}

export function plateSystem(spec,source) {
  const frame=plateFrame(spec);
  const root=new T.Group(),container=new T.Group();
  root.name='anatomic-plate-system';
  container.name='plate-basis';
  container.quaternion.copy(frame.q);
  container.scale.setScalar(frame.scale);
  root.add(container);
  const kit=hardware(spec.source);
  if(spec.slide) kit.slide=new T.Vector3(...spec.slide);
  const surface=frame.travel?' registered compression plate':' registered lateral surface';
  const body=kit.part(container,'body',undefined,spec.source+surface,'implant');
  delete body.userData.axisIndex;
  const geometry=plateGeometry(spec,source,frame);
  kit.add(body,'contoured','plate',()=>geometry,'plate');
  const text=captions(spec.source,frame.holes);
  const center=text.center;
  const holes=frame.holes.map((h,i)=>{
    const {entry,opposite}=geometry.userData.details[i];
    const limit=opposite===undefined?undefined:opposite-h.start;
    return installLane(container,{...h,row:text.row(i),depth:entry-h.start,limit},i,kit);
  });
  // A reduction wire through an open window stays still as the plate
  // slides down its normal. It never consumes a threaded working hole.
  const separate=spec.layout==='calcaneus-lateral';
  const temporary=separate?holes.length:(spec.temporary ?? holes.length-1);
  let pivot=holes[temporary];
  if(separate) {
    if(holes.length!==4 || !spec.pin?.face || spec.pin.axis || !Number.isFinite(spec.pin.end)) {
      throw new Error('Missing calcaneal reduction wire');
    }
    const [channel]=plateFrame({...spec,holes:[spec.pin]}).holes;
    const base=new T.Group();
    base.name='plate-reduction-track';
    base.position.set(...channel.foot,channel.start);
    container.add(base);
    pivot={...channel,base};
  } else if(!pivot || temporary!==holes.length-1) throw new Error('Reserve the last hole for temporary fixation');
  const pin=mountWire(pivot.base,'temp','temp-chuck',temporary,84,.485,kit);
  const tip=separate?pivot.length:pivot.length*.63;
  if(spec.prefix) root.traverse(m=>{
    if(m.name) m.name=spec.prefix+'-'+m.name;
    if(m.userData.partOf) m.userData.partOf=spec.prefix+'-'+m.userData.partOf;
  });
  function update(stage,fraction,shot={}) {
    if(!Number.isFinite(fraction) || (!['idle','plate','plateHole','locked'].includes(stage) &&
        !(separate && stage==='platePin'))) {
      throw new Error('Unknown plate phase');
    }
    const t=clamp(fraction);
    root.visible=stage!=='idle';
    for(const lane of holes) for(const g of lane.base.children) g.visible=false;
    if(separate) for(const g of pivot.base.children) g.visible=false;
    const index=shot.index ?? 0;
    if(frame.travel) {
      const l=holes[1];
      l.progress=stage==='locked'?1:stage==='plateHole'?compressionProgress(index,t):0;
      l.base.position.y=l.foot[1]-l.shift*(1-l.progress);
    }
    let info={tools:'',labels:[],focus:center.at(0).toArray()};
    place(body,stage==='plate'?arrive(t,separate?.78:frame.travel?.22:.48,159):0);
    if(stage==='platePin') {
      body.visible=false;
      const z=pin.advance(t,tip);
      info={tools:'克氏针 · 临时固定外侧壁',labels:[
        label('临时克氏针',pivot.at(Math.min(tip,Math.max(0,z))),'left',.34),
        label('跟骨外侧壁',pivot.at(5.4),'right',.66,gold)],focus:pivot.at(5.4).toArray()};
    } else if(stage==='plate' && separate) {
      place(pin.wire,tip);
      const anchor=center.at(0).addScaledVector(frame.z,body.position.z*frame.scale);
      info={tools:text.fitting,labels:[label(text.name,anchor,'left',.31,gold),
        label('临时克氏针',pivot.at(-4),'right',.68)],focus:center.at(0).toArray()};
    } else if(stage==='plate') {
      const anchor=center.tilt?center.at(0).addScaledVector(frame.z,body.position.z*frame.scale):
        center.at(body.position.z);
      const labels=[label(text.name,anchor,'left',.31,gold)];
      const begin=frame.travel?.24:.5;
      if(t>begin) {
        const z=pin.advance(span(t,begin,frame.travel?.64:1),tip);
        labels.push(label('临时克氏针',pivot.at(z),'right',.69));
      }
      info={tools:t<begin?text.fitting:'克氏针 · 临时固定钢板',labels,
        focus:(t<begin?center:pivot).at(0).toArray()};
    } else if(stage==='plateHole') {
      if(!Number.isInteger(index) || !holes[index]) throw new Error('Unknown plate hole');
      for(let i=0;i<index;i++) place(holes[i].screw,0);
      if(index<temporary) place(pin.wire,tip);
      if(index===temporary && t<.08) {
        const z=pin.pull(span(t,0,.08),tip);
        info={tools:'拔除临时克氏针 · 更换导针',labels:[
          label('临时克氏针',pivot.at(z),'left',.37)],focus:pivot.at(0).toArray()};
      } else {
        info=operate(holes[index],index===temporary?span(t,.08,1):t);
        if(separate && t>=.18) info.tools=text.row(index)+' · '+info.tools;
      }
    } else if(stage==='locked') {
      for(const l of holes) place(l.screw,0);
      info={...text.locked(),focus:center.at(0).toArray()};
      if(separate && t<.38) {
        const z=pin.pull(t/.38,tip);
        info={tools:'四孔锁定 · 拔出临时克氏针',labels:[
          label('拔出临时针',pivot.at(z),'left',.32),
          label('跟骨外侧钢板',center.at(0),'right',.64,gold)],focus:pivot.at(0).toArray()};
      }
    }
    root.updateMatrixWorld(true);
    return info;
  }
  update('idle',0);
  return {root,update};
}

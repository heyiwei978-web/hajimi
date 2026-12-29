import * as T from 'three';

// Local detail under a retracted single incision. No substitute floor:
// opening the two leaves reveals the registered articular mesh beneath.
const clamp=t=>Math.min(1,Math.max(0,t));
const ease=(t,a,b)=>{
  const u=clamp((t-a)/(b-a));
  return u*u*(3-2*u);
};
const stroke=(t,a,b)=>{
  const u=clamp((t-a)/(b-a));
  return u<.5 ? 2*u*u : 1-2*(1-u)**2;
};
const lerp=(a,b,u)=>a+(b-a)*u;
const thickness=3.2;
const halfCut=.36;
const surface=(x,y)=>-10.87-.0011*x*x-.00074*y*y;
const bites=[.22,0,-.22];

function membrane(tile) {
  const m=new T.MeshPhysicalMaterial({color:0xdbe3df,roughness:.45,metalness:0,
    transparent:true,opacity:.91,clearcoat:.23,clearcoatRoughness:.22,
    side:T.DoubleSide,vertexColors:true});
  m.forceSinglePass=true;
  m.customProgramCacheKey=()=>'window-capsule';
  m.onBeforeCompile=shader=>{
    shader.uniforms.capsuleWeave={value:tile};
    shader.vertexShader='varying vec2 sheetUV;\n'+shader.vertexShader.replace(
      '#include <begin_vertex>','#include <begin_vertex>\nsheetUV=uv;');
    shader.fragmentShader='uniform sampler2D capsuleWeave; varying vec2 sheetUV;\n'+
      shader.fragmentShader.replace('#include <color_fragment>',`#include <color_fragment>
        vec2 v=sheetUV+.32*sin(sheetUV.yx*1.37)+.09*cos(sheetUV*3.25);
        vec4 fibre=texture2D(capsuleWeave,v/vec2(22.,37.));
        float stria=texture2D(capsuleWeave,mat2(.73,-.68,.68,.73)*v/21.).g;
        diffuseColor.rgb*=1.+.14*(fibre.g-.5)+.15*(stria-.5)+.064*(fibre.a-.5);`);
  };
  return m;
}

// Each row runs from the inner edge up the rounded cut wall, along the
// superficial surface and back underneath. The edge turns outward while
// the underside stays darker, with no opacity-based removal of tissue.
function leaves(root,p,tile,shape) {
  const rows=[-.76,-.64,-.53,-.42];
  for (let i=-36;i<=36;i++) rows.push(i/100);
  rows.push(.42,.53,.64,.76);
  const wall=9,across=16,cols=wall+2*across;
  const indices=[],total=rows.length*cols,count=2*total+4;
  const g=new T.BufferGeometry();
  const pos=new T.BufferAttribute(new Float32Array(3*count),3).setUsage(T.DynamicDrawUsage);
  const uv=new T.BufferAttribute(new Float32Array(2*count),2);
  const rgb=new T.BufferAttribute(new Float32Array(3*count),3);
  g.setAttribute('position',pos);
  g.setAttribute('color',rgb);
  g.setAttribute('uv',uv);
  for (const side of [-1,1]) {
    const start=side<0?0:total;
    const face=(a,b,c)=>side<0 ? indices.push(a,c,b) : indices.push(a,b,c);
    for (const [r,u] of rows.entries()) {
      for (let j=0;j<cols;j++) {
        const i=start+r*cols+j;
        if (r<rows.length-1) {
          const next=start+r*cols+(j+1)%cols;
          face(i,next,next+cols);
          face(i,next+cols,i+cols);
        }
        const under=j>=wall+across;
        const h=under ? 1 : Math.max(0,1-j/(wall-1));
        const tone=1-.49*h+.009*Math.cos(53*u+.17*j);
        rgb.setXYZ(i,tone,tone*(1-.04*h),tone*(1-.025*h));
        uv.setXY(i,side*(j-wall+1)*.42,p.y+p.half*u);
      }
    }
    // Close both ends below intact muscle with independent centre vertices.
    for (const cap of [0,1]) {
      const i=start+cap*(rows.length-1)*cols;
      const center=2*total+(side<0?0:2)+cap;
      const x=p.x+side*(p.span*.95+.75);
      const y=p.y+p.half*(cap ? .76 : -.76);
      pos.setXYZ(center,x,y,surface(x,y)-thickness*.5);
      rgb.setXYZ(center,.72,.73,.72);
      for (let j=0;j<cols;j++) {
        const next=i+(j+1)%cols;
        if (cap) face(center,i+j,next);
        else face(center,next,i+j);
      }
    }
  }
  g.setIndex(indices);
  const mesh=new T.Mesh(g,membrane(tile));
  mesh.name='window-capsule';
  mesh.userData={role:'capsule',partOf:mesh.name};
  mesh.renderOrder=2;
  mesh.receiveShadow=true;
  mesh.frustumCulled=false;
  root.add(mesh);
  return ()=>{
    let i=0;
    for (const side of [-1,1]) for (const u of rows) {
      const s=shape(u);
      const width=Math.min(p.span*1.9+1.5,side<0?p.x-p.minX:p.maxX-p.x);
      for (let j=0;j<wall;j++) {
        const [x,y,z]=rim(p,s,1-j/(wall-1),side);
        pos.setXYZ(i++,x,y,z);
      }
      for (let j=1;j<=across;j++) {
        const d=(width-s.edge)*(j/across)**1.65;
        const x=p.x+side*(s.edge+d);
        pos.setXYZ(i++,x,s.y,surface(x,s.y)+s.lift*Math.exp(-1.62*d*d));
      }
      for (let j=across;j>0;j--) {
        const d=(width-s.gap)*(j/across)**1.56;
        const x=p.x+side*(s.gap+d);
        const fold=(s.lift+thickness-s.drop)*Math.exp(-1.1*d);
        pos.setXYZ(i++,x,s.y,surface(x,s.y)-thickness+fold);
      }
    }
    pos.needsUpdate=true;
    g.boundingBox=g.boundingSphere=null;
    g.computeVertexNormals();
    // The edges of the two volumes share a tangent before division.
    // Only a released wall gets a fold; only a repaired lip gets a crease.
    const normal=g.attributes.normal;
    const n=new T.Vector3(),flat=new T.Vector3();
    for (const offset of [0,total]) for (const [row,u] of rows.entries()) {
      const s=shape(u);
      const k=offset+row*cols+wall-1;
      const shade=1-.29*s.repaired;
      rgb.setXYZ(k,shade,shade,shade);
      flat.set(.0022*pos.getX(k),.00148*pos.getY(k),1).normalize();
      n.fromBufferAttribute(normal,k).lerp(flat,1-ease(s.amount,0,.34)).normalize();
      normal.setXYZ(k,n.x,n.y,n.z);
    }
    normal.needsUpdate=rgb.needsUpdate=true;
  };
}

function rim(p,s,h,side) {
  const curl=s.amount*Math.sin(Math.PI*h);
  const x=p.x+side*(lerp(s.edge,s.gap,h)+.115*curl);
  return [x,s.y,surface(x,s.y)+s.lift-s.drop*h+.095*curl];
}

function moisture(root,p,shape) {
  const material=new T.MeshPhysicalMaterial({color:0xf7df91,roughness:.35,metalness:0,
    transparent:true,opacity:.7,clearcoat:.54,clearcoatRoughness:.17,depthWrite:false});
  const drop=new T.SphereGeometry(1,14,10);
  const a=drop.attributes.position;
  for (let i=0;i<a.count;i++) {
    const r=1-.27*a.getY(i);
    a.setXYZ(i,a.getX(i)*r,a.getY(i),a.getZ(i)*r);
  }
  drop.computeVertexNormals();
  const paths=[[-1,.22,.38,.74],[1,.066,.48,.88],[-1,-.078,.55,.965]];
  const drops=paths.map((_,i)=>{
    const m=new T.Mesh(drop,material);
    m.name='window-capsule-fluid-'+i;
    m.userData={role:'fluid',partOf:m.name,contact:'capsule'};
    m.renderOrder=3;
    root.add(m);
    return m;
  });
  return t=>{
    for (const [i,[side,from,begin,end]] of paths.entries()) {
      const m=drops[i],v=ease(t,begin,end);
      const s=shape(from-.064*v);
      const size=Math.sin(Math.PI*v)**.68*s.amount;
      m.visible=size>.005;
      if (!m.visible) continue;
      const point=rim(p,s,.13+.7*v,side);
      m.position.set(point[0]-side*.055*size,point[1],point[2]+.048*size);
      const r=size*(1-.12*i);
      m.scale.set(.145*r,.245*r,.25*r);
      m.rotation.set(-.84,.52*side,0);
    }
  };
}

export function jointCapsule(root,p,joint,tile) {
  const floor=joint.floor ?? -16.3;
  if (!Number.isFinite(floor) || floor>=-14.3) throw Error('Invalid articular floor');
  const sealed=[0,0,0];
  let front=halfCut,previous;
  function shape(u) {
    const seal=u>=0 ? lerp(sealed[1],sealed[0],ease(u,0,.22))
      : lerp(sealed[1],sealed[2],ease(-u,0,.22));
    const taper=Math.max(0,1-(u/halfCut)**2)**.77;
    const amount=ease(u-front,0,.07)*taper*(1-seal);
    const y=p.y+p.half*u;
    const angle=(.627+.019*Math.cos(2.9*y))*amount;
    const gap=.00004+2.62*amount;
    return {y,amount,gap,repaired:seal*taper,edge:gap+thickness*Math.sin(angle),drop:thickness*Math.cos(angle),
      lift:amount*(.87+.047*Math.sin(y*2.6))};
  }
  const draw=leaves(root,p,tile,shape);
  const liquid=moisture(root,p,shape);
  const controller={
    bites,cursor:0,
    anchor(u) {
      const s=shape(u);
      const gap=s.edge+.24;
      return {gap,top:surface(p.x+gap,s.y)+s.lift+.14};
    },
    update(time) {
      const q=(time-4-.08)/.84;
      front=halfCut-(2*halfCut+.07)*stroke(q,.10,.82);
      controller.cursor=(time-5-.08)*3/.84;
      for (let i=0;i<3;i++) sealed[i]=stroke(controller.cursor-i,.40,.78);
      const key=[front,...sealed].join('|');
      if (key!==previous) draw();
      previous=key;
      liquid(time-4);
      const y=p.y+Math.max(-halfCut,front)*p.half;
      const s=shape(0);
      return {tip:[p.x,y,surface(p.x,y)-.37],lip:rim(p,s,.35,1),
        floor:[p.x,p.y,floor],amount:s.amount};
    }
  };
  return controller;
}

import * as T from 'three';
import {instrument, ribbon} from './anatomy-instruments.mjs';
import {finish} from './anatomy-studio.mjs';
import {tissue, weave} from './anatomy-tissue.mjs';
import {jointCapsule} from './anatomy-fracture-capsule.mjs';

export {finishes as windowFinishes, blade as windowBlade, holder as windowHolder};

// Local teaching section (+Z outwards). Profiles are illustrative, not a
// patient segmentation, a measurement scale or a prescribed access route.
const phases = ['skin','fat','fascia','muscle','deep','hold','closeDeep','closeSkin'];
const jointPhases = ['skin','fat','fascia','muscle','capsule','closeCapsule','closeDeep','closeSkin'];
const roles = ['skin','fat','fascia','muscle','periosteum'];
const z = [0,-2.58,-6.43,-7.38,-10.87];
const depth = [2.18,3.38,.42,2.84,.28];
const clamp = x=>Math.min(1,Math.max(0,x));
const blend = (a,b,t)=>a+(b-a)*t;
const smooth = x=>clamp(x)**2*(3-2*clamp(x));
const ease = (t,a,b)=>smooth((t-a)/(b-a));
const stroke = (t,a,b)=>{
  const u=clamp((t-a)/(b-a));
  return u<.5 ? 2*u*u : 1-2*(1-u)**2;
};
const bell = x=>Math.exp(-x*x);
const taper = x=>Math.max(0,1-x*x)**.72;
const sides = [-1,1];
const tau = 2*Math.PI;
const station = (t,n)=>(t-.08)*n/.84;
const travel = (t,from,to)=>(t-from)/(to-from);
const wound = (x,y)=>-.00074*y*y-.0011*x*x;
const slot = (stage,t)=>stage===6 ? travel(t-6,.20,.85) : t-stage;
const hookRow = side=>side*.145;

// The tip, trailing release and compression share the same state sampler.
// Every port is evaluated from the absolute edit time, including on a seek.
function state(t,index,n) {
  const cursor = stage=>station(slot(stage,t),n)-index;
  const skin=cursor(0), fat=cursor(1), fascia=cursor(2), muscle=cursor(3);
  const deep=cursor(6), stitch=station(slot(7,t),2*n)-2*index;
  const contact=ease(muscle,.105,.225)*(index===n-1 ? 1-ease(t,6,6.06) : 1-ease(muscle,.71,.82));
  const settle=Math.max(0,muscle-.64);
  const spring=.022*Math.sin(31*settle)*Math.exp(-11*settle)*(1-ease(settle,.25,.38));
  const hold=(stroke(muscle,.22,.66)+spring)*(1-ease(t,6.125,6.29));
  return {
    skin:1-2.18*stroke(skin,.1,.82),roll:ease(skin,.20,.93),
    fat:.80-1.60*stroke(fat,.1,.82),oil:ease(fat,.1,.84)*(1-ease(t,6.79+index*.05/n,6.98)),
    fascia:.65-1.30*stroke(fascia,.29,.81),
    lift:ease(fascia,.105,.25)*(1-ease(fascia,.40,.57)),
    film:ease(fascia,.29,.84)*(1-stroke(deep,.4,.78)),
    hold,contact,upper:stroke(stitch,.4,.77),lower:stroke(stitch-1,.4,.77),deep,stitch
  };
}

function row(p,u,side) {
  const s=p.state;
  const skinOpen=ease(u-s.skin,0,.18)*taper(u);
  const closed=blend(s.lower,s.upper,ease(u,-.36,.36));
  const roll=skinOpen*(.16+.84*s.roll)*(1-closed);
  const oil=ease(u-s.fat,0,.10)*taper(u/.80)*s.oil;
  const film=ease(u-s.fascia,0,.105)*taper(u/.65)*s.film;
  const pull=taper(u/.59)*s.hold;
  const pressure=bell((u-hookRow(side))/.15)*s.contact;
  const stretch=skinOpen*(1-closed);
  const w=p.span;
  return {
    gap:[w*stretch*(1.62+.48*s.oil+.29*s.film+.26*s.hold),
      w*oil*(1.73+.28*s.film+.29*s.hold),w*film*(1.42+.54*s.hold),
      w*(1.38*pull+.31*pressure),w*1.09*taper(u/.49)],
    roll,oil,film,pull,pressure,lift:s.lift*bell((u-.18)/.215),
    closed:closed*ease(1-Math.abs(u),0,.15)
  };
}

// Two tapered lips per port, joined into strips inside horizontal bands.
// Adjacent ports share their outer boundary, never two overlapping patches.
function ports(spec) {
  const locations=spec.ports || [[0,0]];
  const half=(spec.length ?? 8.8)/2;
  if (!Number.isFinite(half) || half<=0 || !locations.length) throw Error('Invalid teaching window');
  const rows=[...new Set(locations.map(a=>a[1]))].sort((a,b)=>a-b);
  const extent=spec.extent ?? 30;
  if (!Number.isFinite(extent) || extent<=half) throw Error('Invalid window extent');
  return locations.map(([x,y],i)=>{
    if (!Number.isFinite(x) || !Number.isFinite(y)) throw Error('Invalid port centre');
    const columns=locations.filter(a=>a[1]===y).map(a=>a[0]).sort((a,b)=>a-b);
    const iy=rows.indexOf(y), ix=columns.indexOf(x);
    const minY=iy ? (rows[iy-1]+y)/2 : -extent;
    const maxY=iy<rows.length-1 ? (rows[iy+1]+y)/2 : extent;
    const minX=ix ? (columns[ix-1]+x)/2 : -extent;
    const maxX=ix<columns.length-1 ? (columns[ix+1]+x)/2 : extent;
    const span=Math.min(2.8,Math.max(.7,half/4.4));
    if (Math.min(y-minY,maxY-y)<=half || Math.min(x-minX,maxX-x)<=span*2.7+1.7 ||
        columns.lastIndexOf(x)!==ix) throw Error('Overlapping teaching ports');
    const lines=[minY];
    for (const f of [8,5,3,2,1.5,1.15]) if (y-f*half>minY) lines.push(y-f*half);
    for (let j=-27;j<=27;j++) lines.push(y+half*j/27);
    for (const f of [1.15,1.5,2,3,5,8]) if (y+f*half<maxY) lines.push(y+f*half);
    lines.push(maxY);
    return {x,y,i,half,minX,maxX,minY,maxY,lines,span};
  });
}

// Keep #254's material-coordinate lobules and fibre tile. Full quality uses
// physical roughness, a subtle skin sheen and a separate fibrous membrane.
// Under load the original tissue shader uses the exact same moving buffers.
function finishes(tile,k) {
  const pbr=new T.MeshPhysicalMaterial({
    color:[0xe1a383,0xffdb86,0xdbe5e5,0xa4312d,0xbacbd2][k],
    roughness:[.55,.70,.45,.50,.45][k],metalness:0,
    transparent:k===2 || k===4,opacity:k===2 || k===4 ? .91 : 1,
    side:T.DoubleSide,sheen:k===0 ? .12 : 0,sheenColor:0xf0b09a,sheenRoughness:.74
  });
  pbr.forceSinglePass=true;
  pbr.defines={...pbr.defines,FX_LAYER:k};
  pbr.customProgramCacheKey=()=>'local-window-'+k;
  pbr.onBeforeCompile=shader=>{
    shader.uniforms.fxWeave={value:tile};
    shader.vertexShader='attribute vec4 relief; varying vec4 fxField;\n'+
      shader.vertexShader.replace('#include <begin_vertex>','#include <begin_vertex>\nfxField=relief;');
    shader.fragmentShader='uniform sampler2D fxWeave; varying vec4 fxField;\n'+shader.fragmentShader
      .replace('#include <color_fragment>', `#include <color_fragment>
        vec2 coord = fxField.xy;
        vec4 texel = texture2D(fxWeave,coord / vec2(33.,56.));
        float fibre = dot(texel.gb-vec2(.5),vec2(.66,.34));
        float wall = fxField.z;
        float grain = texel.a-.5;
        float reliefHeight = .018*grain;
        #if FX_LAYER == 0
          float speck = texture2D(fxWeave,coord/12.7).a-.5;
          float warmth = texture2D(fxWeave,coord/92.+.04*texel.gb).r-.5;
          diffuseColor.rgb = mix(diffuseColor.rgb,vec3(.47,.116,.071),wall*.92);
          diffuseColor.rgb *= 1.+.092*grain+.08*speck+.056*warmth;
          diffuseColor.rgb += vec3(.008,-.011,-.01)*wall*(grain+fibre);
          reliefHeight += .019*speck+.018*wall*fibre;
        #elif FX_LAYER == 1
          vec2 w=coord+.30*sin(coord.yx*1.58)+.22*cos(coord.xy*1.13);
          vec2 warped=mat2(.84,.54,-.54,.84)*w;
          float cell=texture2D(fxWeave,warped/vec2(15.8,11.4)+.026*texel.gb).r;
          float lobule=texture2D(fxWeave,coord/9.37+.014*texel.gb).r;
          float bulbs=.60*cell+.24*lobule+.16*texel.r;
          diffuseColor.rgb=mix(vec3(.62,.27,.04),diffuseColor.rgb,bulbs)*(1.-.21*wall);
          reliefHeight=.51*bulbs;
        #elif FX_LAYER == 3
          vec2 strand=coord+vec2(.12*sin(coord.y*.94)+.05*grain,0.);
          float cord=texture2D(fxWeave,strand/vec2(14.,39.)).g-.5;
          diffuseColor.rgb *= (1.+.79*fibre+.51*cord)*(1.-.31*wall);
          reliefHeight=.13*fibre+.085*cord;
        #else
          diffuseColor.rgb *= (1.+.32*fibre)*(1.-.28*wall);
          reliefHeight=.055*fibre;
        #endif
        diffuseColor.rgb *= fxField.w;`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        normal=normalize(normal-vec3(dFdx(reliefHeight),dFdy(reliefHeight),0.) /
          max(.11,fwidth(coord.x)+fwidth(coord.y)));`);
  };
  const fast=tissue(tile,k,new T.Vector3());
  fast.uniforms.moving.value=true;
  return {pbr,fast};
}

function stripNormals(st,positions,normals,indices) {
  // A strip has no vertices shared with its neighbour. Rebuild only the
  // triangles affected by this tip or suture, accumulating area weights.
  const {start,cols,p,face}=st;
  const begin=start*3, end=begin+3*cols*p.lines.length;
  normals.fill(0,begin,end);
  const stop=face+(cols-1)*(p.lines.length-1)*6;
  for (let j=face;j<stop;j+=3) {
    const a=indices[j]*3,b=indices[j+1]*3,c=indices[j+2]*3;
    const x=positions[c]-positions[b], y=positions[c+1]-positions[b+1], z=positions[c+2]-positions[b+2];
    const u=positions[a]-positions[b], v=positions[a+1]-positions[b+1], w=positions[a+2]-positions[b+2];
    const nx=y*w-z*v, ny=z*u-x*w, nz=x*v-y*u;
    normals[a]+=nx; normals[a+1]+=ny; normals[a+2]+=nz;
    normals[b]+=nx; normals[b+1]+=ny; normals[b+2]+=nz;
    normals[c]+=nx; normals[c+1]+=ny; normals[c+2]+=nz;
  }
  for (let j=begin;j<end;j+=3) {
    const x=normals[j],y=normals[j+1],z=normals[j+2];
    const weight=1/(Math.sqrt(x*x+y*y+z*z) || 1);
    normals[j]*=weight; normals[j+1]*=weight; normals[j+2]*=weight;
  }
}

function surface(parent,cells,tile,k,patellar) {
  const faces=[], strips=[];
  const wall=[1,.84,.63,.41,.24,.11,0];
  let count=0;
  for (const p of cells) for (const side of sides) {
    const limit=side<0 ? p.x-p.minX : p.maxX-p.x;
    const n=limit>10 ? 19 : 14;
    const profile=Array.from({length:n},(_,i)=>{
      const u=(i+1)/n;
      return u*(limit>10 ? .022+.978*u*u : .36+.64*u);
    });
    const cols=wall.length+n;
    strips.push({p,side,limit,profile,cols,start:count,face:faces.length});
    for (let i=1;i<p.lines.length;i++) for (let j=1;j<cols;j++) {
      const a=count+i*cols+j;
      if (side===1) faces.push(a-cols-1,a-cols,a,a-cols-1,a,a-1);
      else faces.push(a-cols-1,a,a-cols,a-cols-1,a-1,a);
    }
    count+=p.lines.length*cols;
  }
  const geometry=new T.BufferGeometry();
  const skinNormal=k===0 ? new Float32Array(count*2) : null;
  const pos=new T.BufferAttribute(new Float32Array(count*3),3).setUsage(T.DynamicDrawUsage);
  const normal=new T.BufferAttribute(new Float32Array(count*3),3).setUsage(T.DynamicDrawUsage);
  const relief=new T.BufferAttribute(new Float32Array(count*4),4).setUsage(T.DynamicDrawUsage);
  geometry.setIndex(faces);
  geometry.setAttribute('position',pos);
  geometry.setAttribute('normal',normal);
  geometry.setAttribute('relief',relief);
  const {pbr,fast}=finishes(tile,k);
  // At the anterior knee, the retracted sheet is fibrous. Do not
  // depict a split through a red muscle belly over the patella.
  const fibrous=patellar && k===3;
  if(fibrous) {
    pbr.color.setHex(0xbba69d);
    pbr.roughness=.49;
    pbr.sheen=.12;
    pbr.sheenColor.setHex(0xfff5dc);
    pbr.customProgramCacheKey=()=>'local-window-fibrous';
    const shade=pbr.onBeforeCompile;
    pbr.onBeforeCompile=shader=>{
      shade(shader);
      shader.fragmentShader=shader.fragmentShader.replace('float cord=texture2D(fxWeave,',
        'strand=mat2(.71,.704,-.704,.71)*strand; float cord=texture2D(fxWeave,');
    };
  }
  const mesh=new T.Mesh(geometry,pbr);
  mesh.name='window-'+roles[k];
  mesh.userData={role:roles[k],partOf:mesh.name};
  mesh.frustumCulled=false;
  mesh.receiveShadow=true;
  mesh.renderOrder=k===2 ? 4 : 1;
  parent.add(mesh);
  function fill({p,side,limit,profile,cols,start}) {
    let index=start;
    for (const y of p.lines) {
      const u=(y-p.y)/p.half;
      const r=row(p,u,side);
      const gap=r.gap[k]+.00004;
      const turn=k===0 ? r.roll*.817 : 0;
      const s=depth[k]*Math.sin(turn), c=depth[k]*Math.cos(turn);
      const border=ease(Math.min(y-p.minY,p.maxY-y),0,3.2);
      for (let j=0;j<cols;j++) {
        const h=wall[j] || 0;
        const d=j<wall.length ? 0 : (limit-gap-s)*profile[j-wall.length];
        const edge=Math.exp(-d/1.32);
        const fade=edge*ease(Math.min(y-p.minY,p.maxY-y),0,.46)*ease(limit-gap-s-d,0,.65);
        let a=gap+d+s*(1-h);
        let dz=-c*h;
        let uv=side*(d-gap-depth[k]*h);
        let shade=1;
        let crease=0;
        if (k===0) {
          const curl=r.roll*fade;
          dz+=curl*(1.05+.095*Math.sin(2.4*y+side)+.10*Math.sin(2.8*d)-.12*h*h);
          a+=curl*.11*Math.sin(h*Math.PI);
          const wave=Math.sin(1.9*y+side+.72*p.i)+.52*Math.cos(4.1*y-.5*side);
          const thread=bell((Math.abs(u)-.36)/.12)*r.closed;
          crease=.96*r.closed*Math.exp(-d/.12)+.22*curl*bell(d/.34);
          shade-=.23*crease+.13*curl*bell((d-.91)/.56)+.10*thread*bell((d-.56)/.28);
          shade+=.046*curl*wave+.034*r.roll*h*Math.sin(8.3*y+side+5*h);
          // Shade the uncut skin with one continuous tangent field across
          // all patch boundaries. Preserve rolled walls, local tension and
          // fine folds around a stitch without displacing collision meshes.
          skinNormal[2*index]=j<wall.length-1 ? 1 : ease(r.roll,0,.28)*fade;
          skinNormal[2*index+1]=side*(.078*curl*wave-.13*thread*bell((d-.53)/.28));
        } else if (k===1) {
          const bump=Math.sin(y*4.48+3.11*h+side)*Math.cos(d*3.49-y*2.36);
          a+=r.oil*fade*h*(.13+.10*bump);
          dz+=r.oil*fade*(-.40+.64*h)+.105*fade*bump*(1-h);
        } else if (k===2) {
          const free=ease(r.gap[1]-a,.12,.57);
          const tent=free*r.lift*bell((side*a+.56+r.gap[2])/.73);
          dz+=1.70*tent+.21*r.film*fade;
          uv+=.32*y;
          shade-=.12*tent;
        } else if (k===3) {
          a+=h*.16*fade*r.pull;
          dz+=fade*(-.47*r.pressure-.16*r.pull+.10*Math.cos(2.73*d+.71*y))*(1-h);
          uv=(side*(d-depth[k]*h)+.092*y+.09*Math.sin(.58*y))*(1+.21*r.pull);
        } else {
          dz+=.055*fade*Math.cos(y*3.8);
        }
        const x=p.x+side*a;
        const height=wound(x,y)+.0011*x*x*(1-border)+z[k]+dz;
        const shadow=k===0 ? 0 : .40*Math.exp(-Math.max(0,r.gap[k-1]-a)/1.23);
        const strength=(1-shadow)*(1-.13*h)*shade;
        const coord=k===2 || k===3 ? uv : x+side*depth[k]*h;
        pos.setXYZ(index,x,y,height);
        relief.setXYZW(index,2.05*coord,2.05*y,clamp(smooth(h*3)+crease),strength);
        index++;
      }
    }
  }
  return lite=>{
    mesh.material=lite && !fibrous ? fast : pbr;
    const changed=[];
    for (const strip of strips) {
      const stamp=strip.p.keys[k];
      if (strip.key===stamp) continue;
      strip.key=stamp;
      fill(strip);
      stripNormals(strip,pos.array,normal.array,geometry.index.array);
      changed.push(strip);
    }
    if (!changed.length) return;
    pos.needsUpdate=relief.needsUpdate=normal.needsUpdate=true;
    geometry.boundingBox=geometry.boundingSphere=null;
    for (const {start,cols,p} of changed) for (let r=0;r<p.lines.length;r++) {
      const i=start+r*cols+wall.length-1;
      normal.setXYZ(i,normal.getX(i+1),normal.getY(i+1),normal.getZ(i+1));
    }
    if (skinNormal) for (const {start,cols,p} of changed) for (let i=start;i<start+cols*p.lines.length;i++) {
      const w=skinNormal[2*i], fold=skinNormal[2*i+1];
      const a=blend(.0022*pos.getX(i),normal.getX(i),w)+fold;
      const b=blend(.00148*pos.getY(i),normal.getY(i),w)+fold*.42;
      const c=blend(1,normal.getZ(i),w);
      const scale=1/Math.max(.001,Math.sqrt(a*a+b*b+c*c));
      normal.setXYZ(i,a*scale,b*scale,c*scale);
    }
  };
}

// Reuse the machined blade, grip knurl, rounded strip profile and analytic
// metal reflections of the THA instrument library. The origin is the tip.
function device(root,id) {
  const obj=new T.Group();
  obj.name=id;
  root.add(obj);
  const pieces=[];
  function metal(name,g,grip=false,parent=obj) {
    const m=new T.MeshStandardMaterial({color:grip ? 0x426777 : 0xdae3ec,
      metalness:grip ? .46 : .90,roughness:grip ? .36 : .28,side:T.DoubleSide});
    finish(m,g,{finish:grip ? 'handle' : 'tool'},new T.Vector3());
    const mesh=new T.Mesh(g,m);
    mesh.name=id+'-'+name;
    mesh.userData={role:'instrument',partOf:id};
    mesh.castShadow=true;
    pieces.push(mesh);
    parent.add(mesh);
    return mesh;
  }
  function show(pos,target) {
    obj.visible=Boolean(pos);
    if (!pos) return;
    obj.position.set(...pos);
    for (const mesh of pieces) mesh.userData.contact=target;
  }
  return {obj,metal,show};
}

function blade(root) {
  const tool=device(root,'window-scalpel');
  tool.metal('blade',instrument({shape:'lancet'}).scale(.50,.45,.37).rotateX(Math.PI/2));
  const profile=[[0,8],[.50,8],[.62,8.27],[.61,9.2],[.79,9.6],[.86,10.5],[.88,20.3],
    [.74,22],[.77,23],[.74,26.7],[.58,27.3],[0,27.5]];
  tool.metal('handle',new T.LatheGeometry(profile.map(a=>new T.Vector2(...a)),28)
    .scale(.75,1,1.32).rotateX(Math.PI/2),true);
  tool.metal('grooves',instrument({shape:'knurl',start:25,count:9,step:2.12,radius:2.1})
    .scale(.315,.44,.56).rotateX(Math.PI/2));
  return tool;
}

function forceps(root) {
  const instrument=device(root,'window-forceps');
  const arms=sides.map((side,i)=>{
    const arm=new T.Group();
    arm.position.z=21;
    instrument.obj.add(arm);
    const path=[[0,0,0],[0,side*.14,1],[0,side*.22,6],[-.58,side*.57,9],
      [-3.65,side*.93,13],[-7.2,side*.82,17],[-9.7,0,21]];
    instrument.metal('jaw-'+i,ribbon(path,[1,0,0],.29,.095).translate(0,0,-21),false,arm);
    instrument.metal('grip-'+i,ribbon(path.slice(3),[1,0,0],.43,.17).translate(0,0,-21),true,arm);
    return arm;
  });
  instrument.bite=amount=>{
    for (const [i,arm] of arms.entries()) arm.rotation.x=sides[i]*(.004+.023*(1-amount));
  };
  return instrument;
}

function spread(root,side,hook) {
  const id='window-'+(hook?'hook-':'spatula-')+(side>0?'right':'left');
  const tool=device(root,id);
  const path=hook ? [[.07,0],[-.18,.13],[-.26,.68],[-.24,7.6],[.12,9.6],
    [1.40,10.7],[3.1,11.2],[6.4,11.5],[8.1,11.62]]
    : [[.05,0],[.005,.31],[.006,3.45],[.20,4.63],[1.42,6.65],[5,10],[7,11.35],[12,14.5]];
  tool.metal('shank',ribbon(path.map(([x,b])=>[side*x,0,b]),[0,1,0],hook ? .39 : .30,hook ? .14 : .11));
  if (hook) {
    tool.metal('handle',instrument({shape:'loop',sign:side}).scale(.22,.25,.29).translate(0,0,2.42),true);
    tool.metal('collar',ribbon([[5.4*side,0,11.44],[8*side,0,11.6],[10*side,0,11.7]],[0,1,0],.74,.32));
  } else {
    tool.metal('handle',ribbon([[side*4.7,0,9.75],[side*7,0,11.35],[side*11,0,13.95],
      [side*14.7,0,16.15]],[0,1,0],.74,.40),true);
  }
  return tool;
}

function holder(root) {
  const tool=device(root,'window-holder');
  const needle=Array.from({length:16},(_,i)=>{
    const a=i*.14;
    return [.65*Math.sin(a),-.04*a,.65*(1-Math.cos(a))];
  });
  tool.metal('needle',ribbon(needle,[0,1,0],.072,.061));
  for (const [i,side] of sides.entries()) {
    const jaw=[[.55,.07*side,.3],[.51,.12*side,1.3],[.30,.22*side,5.6],[.54,.24*side,8.5],
      [1.1,.15*side,9.6],[2.8,-.35*side,12.5],[5.15,-1.66*side,15.04],[7.92,-2.50*side,16.83]];
    tool.metal('arm-'+i,ribbon(jaw,[0,1,0],.20,.16));
    tool.metal('grip-'+i,ribbon(jaw.slice(4),[0,1,0],.33,.29),true);
    tool.metal('ring-'+i,new T.TorusGeometry(1.91,.276,10,36)
      .scale(1.38,1,1).rotateY(-.36).translate(9.49,-side*2.67,17.55));
    tool.metal('latch-'+i,ribbon([[5.3,-1.7*side,15.24],[5.37,-1.1*side,15.32],
      [5.76,.14*side,15.46]],[1,0,0],.21,.15));
  }
  tool.metal('hinge',new T.LatheGeometry([[0,-.47],[.36,-.45],[.44,-.36],[.44,.36],[.37,.44],[0,.47]]
    .map(p=>new T.Vector2(...p)),24).translate(1.04,0,9.54));
  return tool;
}

// Instruments come in from outside the frame. Between adjacent wounds,
// raise clear of the field before traversing, then lower onto the new lip.
function sweep(t,n,pose,side=1) {
  if (t<=0 || t>=1) return null;
  const q=station(t,n);
  const first=.10, last=.82;
  const i=Math.max(0,Math.min(n-1,Math.floor(q)));
  if (q<=first || q>=n-1+last) {
    const entry=q<=first;
    const time=entry ? t/(.08+.84*first/n) : (1-t)/(.08+.84*(1-last)/n);
    const d=1-clamp(time/.76);
    const target=pose(i);
    const pos=[target[0]+side*74*d**3,target[1]+39*d**3,blend(12,target[2],ease(time,.63,1))];
    return {i,pos,target,working:false};
  }
  if (q-i>=first && q-i<=last) {
    const pos=pose(i);
    return {i,pos,target:pos,working:true};
  }
  const a=q-i<first ? i-1 : i;
  const b=a+1;
  const u=travel(q-a,last,1+first);
  const from=pose(a), to=pose(b);
  const pick=stroke(u,.28,.72);
  const target=to.map((v,j)=>blend(from[j],v,pick));
  const height=u<.5 ? blend(from[2],3.5,ease(u,0,.34)) : blend(3.5,to[2],ease(u,.66,1));
  return {i:pick<.5 ? a : b,pos:[target[0],target[1],height],target,working:false};
}

// A pulled strand is grown along its centreline, followed by two small
// turns and a short free end. Its bite points follow the actual moving lips.
function suture(parent,p,deep,num,material,capsule) {
  const k=deep ? 2 : 0;
  const u=capsule ? capsule.bites[num] : deep ? 0 : num ? -.36 : .36;
  const y=p.y+p.half*u;
  const rows=43,segments=7;
  const g=new T.BufferGeometry();
  const pos=new T.BufferAttribute(new Float32Array(rows*segments*3),3).setUsage(T.DynamicDrawUsage);
  g.setAttribute('position',pos);
  const faces=[];
  for (let i=1;i<rows;i++) for (let j=0;j<segments;j++) {
    const a=i*segments+j,b=i*segments+(j+1)%segments;
    faces.push(a-segments,a,b,b,b-segments,a-segments);
  }
  g.setIndex(faces);
  const mesh=new T.Mesh(g,material);
  mesh.name='window-stitch-'+p.i+'-'+(capsule?'capsule-'+num:deep?'fascia':num);
  mesh.userData={role:'suture',partOf:mesh.name,contact:capsule?'capsule':roles[k]};
  mesh.frustumCulled=false;
  parent.add(mesh);
  let last,tip;
  return ()=>{
    const cursor=capsule ? capsule.cursor-num : deep ? p.state.deep : p.state.stitch-num;
    const draw=stroke(cursor,.10,.49);
    const knot=stroke(cursor,.55,.79);
    const tension=stroke(cursor,.43,.78);
    // Once the needle is clear, the free end of each deep stitch lays
    // back against its knot before the fat lips return over the fascia.
    const seated=deep ? ease(cursor,.92,1.10) : 0;
    const r=row(p,u,1);
    const anchor=capsule && capsule.anchor(u);
    const gap=anchor ? anchor.gap : r.gap[k]+(deep ? .22 : .58+depth[0]*Math.sin(.817*r.roll));
    const top=anchor ? anchor.top : z[k]+wound(p.x,y)+(deep ? .21*r.film : 1.03*r.roll)+.14;
    const key=[gap,top,draw,knot,tension,seated].join('|');
    if (key===last) return tip;
    last=key;
    mesh.visible=draw>.0005;
    if (!mesh.visible) {
      tip=[p.x-gap,y,top];
      return tip;
    }
    const path=[];
    const arch=.12+.95*(1-tension);
    for (let i=0;i<rows;i++) {
      const a=(draw+1.04*knot)*i/(rows-1);
      if (a<=1) {
        const height=top+arch*Math.sin(Math.PI*a)-.36*smooth(draw*8)*(bell(a/.046)+bell((1-a)/.046));
        path.push(new T.Vector3(p.x+gap*(2*a-1),y+.08*Math.sin(a*tau),height));
      } else {
        const b=a-1;
        const angle=Math.min(1,b/.79)*tau*1.78;
        const tail=ease(b,.79,1.04);
        path.push(new T.Vector3(p.x+gap+.135*Math.sin(angle)+tail*.57,
          y+.145*(1-Math.cos(angle))-tail*.52,top-.36+.52*ease(b,0,.19)+.12*b+(.1-.16*seated)*tail));
      }
    }
    const tangent=new T.Vector3(),a=new T.Vector3(),b=new T.Vector3();
    const axis=new T.Vector3(0,1,0);
    for (let i=0;i<rows;i++) {
      tangent.copy(path[Math.min(rows-1,i+1)]).sub(path[Math.max(0,i-1)]).normalize();
      a.crossVectors(tangent,axis).normalize();
      b.crossVectors(tangent,a).normalize();
      const radius=(deep ? .054 : .069)*Math.min(1,draw*8);
      for (let j=0;j<segments;j++) {
        const c=radius*Math.cos(tau*j/segments),s=radius*Math.sin(tau*j/segments);
        pos.setXYZ(i*segments+j,path[i].x+c*a.x+s*b.x,path[i].y+c*a.y+s*b.y,path[i].z+c*a.z+s*b.z);
      }
    }
    pos.needsUpdate=true;
    g.boundingBox=g.boundingSphere=null;
    g.computeVertexNormals();
    tip=path.at(-1).toArray();
    return tip;
  };
}

function operate(root,cells,capsule,ankle,patellar) {
  const n=cells.length;
  const centre=[cells.reduce((a,p)=>a+p.x,0)/n,cells.reduce((a,p)=>a+p.y,0)/n,-3.3];
  const knife=blade(root), pinch=forceps(root), driver=holder(root);
  const spatulas=sides.map(s=>spread(root,s,false));
  const hooks=sides.map(s=>spread(root,s,true));
  const blue=new T.MeshStandardMaterial({color:0x10496d,roughness:.53,side:T.DoubleSide});
  const deepThreads=cells.map(p=>suture(root,p,true,0,blue));
  const skinThreads=cells.flatMap(p=>[0,1].map(k=>suture(root,p,false,k,blue)));
  const capsuleThreads=capsule?.bites.map((_,i)=>suture(root,cells[0],true,i,blue,capsule));
  const muscleName=patellar ? '髌前纤维层' : ankle ? '深层软组织示意' : capsule ? '肌束示意' : '肌间隙';
  const blueInk='#9fdcff',warm='#ffe19b';
  function edge(p,k,u,side) {
    const r=row(p,u,side);
    const x=p.x+side*(r.gap[k]+(k===0 ? depth[k]*Math.sin(r.roll*.817) : 0));
    const y=p.y+u*p.half;
    const dz=k===0 ? r.roll : k===1 ? -.40*r.oil : k===2 ? .21*r.film : k===3 ? -.47*r.pressure : 0;
    return [x,y,wound(x,y)+z[k]+dz];
  }
  const tag=(text,at,side='left',line=.31,ink=warm)=>[text,at,side,line,null,ink];
  return t=>{
    const labels=[], tools=[];
    const joint=capsule?.update(t);
    const jointTips=capsuleThreads?.map(f=>f());
    const tips=deepThreads.map(f=>f());
    const bites=skinThreads.map(f=>f());
    const deep=t>=2;
    const phase=deep ? 2 : 0;
    const incision=sweep(t-phase,n,i=>{
      const p=cells[i];
      // The last .18 of skin release rolls the trailing lip. Once the tip
      // reaches the incision end it must not follow that release past it.
      const u=deep ? p.state.fascia : Math.max(-1,p.state.skin);
      const y=p.y+p.half*u;
      const r=row(p,u,1);
      const tent=deep ? 1.70*r.lift*bell(.56/.73)*ease(r.gap[1],.12,.57) : 0;
      const height=deep ? 7.6*(1-ease(station(t-2,n)-i,.16,.29)) : 0;
      return [p.x,y,wound(p.x,y)+z[phase]+tent-.13+height];
    });
    knife.show(incision?.pos,roles[phase]);
    const bladePhase=station(t-2,n);
    const turn=bladePhase-Math.floor(bladePhase);
    // Incline the proximal blade back towards the centre at either end so
    // the shank clears the two narrowing ends of the fat incision.
    const tilt=.092*(1-2*stroke(turn,.29,.81)+2*stroke(turn,.82,1));
    knife.obj.rotation.set(deep ? tilt : -.82,deep ? .07 : .53,deep ? -.04 : -.43);
    knife.obj.scale.x=deep ? .77 : 1;
    knife.obj.scale.y=deep ? .59 : 1;
    const tweezers=sweep(t-2,n,i=>{
      const p=cells[i];
      const u=station(t-2,n)-i;
      const x=p.x-.56-row(p,.18,-1).gap[2]-ease(u,.54,.72)*2.8;
      const y=p.y+.18*p.half;
      return [x,y,wound(x,y)+z[2]+1.70*p.state.lift-.06+ease(u,.4,.54)*8.5];
    },-1);
    pinch.show(tweezers?.pos,'fascia');
    if (tweezers) {
      const u=station(t-2,n)-tweezers.i;
      pinch.bite(ease(u,.035,.11)*(1-ease(u,.4,.52)));
    }
    let focus;
    if (incision) {
      const p=cells[incision.i];
      const tent=edge(p,2,.18,-1);
      tent[0]-=.56;
      tent[2]+=1.70*p.state.lift;
      const tip=incision.target.slice();
      if (deep) tip[2]=Math.min(z[2]+1.70*p.state.lift,tip[2]);
      const weight=deep ? ease(p.state.lift,0,.48) : 0;
      focus=tip.map((v,j)=>blend(v,tent[j],weight));
      tools.push(deep ? '镊子 · 手术刀' : '手术刀');
      if (weight>.45) labels.push(tag('筋膜提起',tent));
      else labels.push(tag(deep ? '深筋膜' : '切口',incision.working ? tip : edge(p,phase,0,-1)));
      if (!deep && p.state.roll>.49) labels.push(tag('皮缘',edge(p,0,.35,1),'right',.65,blueInk));
      if (deep && p.state.film>.46) labels.push(tag(muscleName,edge(p,3,.28,1),'right',.67));
    }
    const hooksEnd=.08+.84*(n-1+.69)/n;
    const hooksTime=t<4 ? Math.min(hooksEnd,t-3) : blend(hooksEnd,1,ease(t,6,6.19));
    for (const [i,side] of sides.entries()) {
      const spatula=sweep(t-1,n,j=>{
        const p=cells[j];
        const u=p.state.fat+.039;
        const tip=edge(p,1,u,side);
        tip[0]+=side*.205;
        tip[2]-=.43;
        return tip;
      },side);
      spatulas[i].show(spatula?.pos,'fat');
      if (spatula && !i) {
        tools.push('钝性分离器');
        focus=spatula.target;
        const p=cells[spatula.i];
        labels.push(tag('皮下脂肪',spatula.working ? focus : edge(p,1,0,-1)));
        if (p.state.oil>.64) labels.push(tag('深筋膜',edge(p,2,.35,1),'right',.65,blueInk));
      }
      const hook=sweep(hooksTime,n,j=>{
        const p=cells[j];
        const tip=edge(p,3,hookRow(side),side);
        tip[0]-=.07*side;
        tip[2]-=.24;
        return tip;
      },side);
      hooks[i].show(hook?.pos,'muscle');
      if (hook && !i) {
        tools.push(capsule && t<4 ? patellar ? '双拉钩 · 髌旁区' : '双拉钩 · 髂胫束区' : '双拉钩');
        focus=hook.target;
        const p=cells[hook.i];
        labels.push(tag(muscleName,hook.working ? focus : edge(p,3,hookRow(-1),-1)));
        if (p.state.hold>.57) labels.push(joint ? tag('关节囊',joint.lip,'right',.68,blueInk)
          : tag('骨膜边缘',edge(p,4,.18,1),'right',.68,blueInk));
      }
    }
    const closing=t>=7;
    const capsuleClosure=joint && t>=5 && t<6;
    const held=capsuleClosure ? jointTips : closing ? bites : tips;
    const clock=capsuleClosure ? t-5 : slot(closing ? 7 : 6,t);
    const stitch=sweep(clock,held.length,i=>held[i],1);
    driver.show(stitch?.pos,capsuleClosure ? 'capsule' : closing ? 'skin' : 'fascia');
    if (joint && t>=4 && t<6) {
      const cut=sweep(t-4,1,()=>joint.tip);
      knife.show(cut?.pos,'capsule');
      knife.obj.rotation.set(.16,-.32,-.19);
      const cutting=cut && t<4.785;
      const point=cutting ? joint.tip : stitch ? stitch.target : joint.lip;
      const follow=ease(t,4,4.13)*(1-ease(t,5.9,6));
      focus=focus.map((v,j)=>blend(v,point[j],follow));
      labels.length=0;
      if (cut) tools.push('手术刀');
      if (!stitch) labels.push(tag(cutting ? '切开关节囊' : '关节囊切缘',point));
      if (joint.amount>.57 && !stitch) labels.push(tag(patellar?'髌旁深面':'平台关节面',joint.floor,'right',.69,blueInk));
      else if (cut) labels.push(tag(patellar?'髌旁区':'髂胫束区',edge(cells[0],3,.16,1),'right',.69,blueInk));
    }
    if (stitch) {
      const cursor=station(clock,held.length)-stitch.i;
      const rock=stroke(cursor,.10,.47)-stroke(cursor,.5,.78);
      const u=cursor-Math.floor(cursor);
      const approach=stroke(u,.13,.43)-stroke(u,.80,1);
      driver.obj.rotation.z=closing ? -.38+.72*rock : Math.PI/2+.69*(2*approach-1);
      driver.obj.scale.set(closing ? 1 : .83,closing ? 1 : .80,capsuleClosure ? 1.15 : 1);
      tools.push('持针器 · 缝针 · 缝线');
      if (!capsuleClosure) focus=stitch.target;
      labels.push(tag(capsuleClosure ? patellar?'髌旁囊缝合':'关节囊缝合' : closing ? '皮肤缝合' : '筋膜缝合',
        held[stitch.i],'left',.29,blueInk));
    }
    if (!focus) {
      const p=cells[t>=6.8 && t<7 ? 0 : n-1];
      const k=t<1 || t>=7 ? 0 : t<2 || t>=6.8 ? 1 : t<3 ? 2 : 3;
      focus=edge(p,k,.14,-1);
      labels.push(tag(['皮缘','皮下脂肪','深筋膜',muscleName][k],focus));
    }
    // Travel between stages through a shared framing point, not the
    // off-screen handle. Keep a held pair of hooks steady until removal.
    const phaseTime=t<3 || t>=7 ? t-Math.floor(t) : slot(6,t);
    const follow=t>=3 && t<6.2 ? ease(t,3,3.1)*(1-ease(t,6.04,6.19))
      : ease(phaseTime,0,.095)*(1-ease(phaseTime,.92,1));
    if (follow<1) focus=focus.map((v,j)=>blend(centre[j],v,follow));
    return {tools:tools.join(' · '),labels,focus};
  };
}

export function surgicalWindow(spec={}) {
  const root=new T.Group();
  root.name='surgical-window';
  const cells=ports(spec);
  const tile=weave();
  let capsule;
  if (spec.joint && Object.keys(spec.joint).length) {
    if (cells.length!==1 || typeof spec.joint!=='object' || Array.isArray(spec.joint)) {
      throw Error('Expected a single joint window');
    }
    const p=cells[0];
    p.span=4.42;
    if (Math.min(p.x-p.minX,p.maxX-p.x)<=p.span*2.7+1.7) throw Error('Joint window too narrow');
    capsule=jointCapsule(root,p,spec.joint,tile);
  }
  const draw=(capsule ? roles.slice(0,4) : roles).map((_,k)=>surface(root,cells,tile,k,spec.patellar));
  const ankle=spec.ankle;
  if (ankle && (!['outer','inner'].includes(ankle) || cells.length!==1 || capsule)) {
    throw Error('Expected one independent ankle window');
  }
  const pose=operate(root,cells,capsule,ankle,spec.patellar);
  if (ankle) {
    root.name=ankle+'-surgical-window';
    root.traverse(mesh=>{
      if (mesh.userData.partOf) mesh.userData.partOf=ankle+'-'+mesh.userData.partOf;
    });
  }
  function update(stage,fraction,lite=false) {
    // The independent ankle views share the same absolute tissue clock.
    // Only the cut between shots changes: expose covers the three releases,
    // sew covers hook withdrawal, deep approximation and both skin bites.
    const combined=ankle && (stage==='expose' || stage==='sew');
    const index=combined ? stage==='expose' ? 1 : 6
      : capsule ? stage==='hold' ? 5 : jointPhases.indexOf(stage) : phases.indexOf(stage);
    if (index<0 || !Number.isFinite(fraction)) throw Error('Invalid window pose');
    const duration=combined ? stage==='expose' ? 3 : 2 : 1;
    const t=capsule && stage==='hold' ? 5 : index+duration*clamp(fraction);
    for (const p of cells) {
      const s=p.state=state(t,p.i,cells.length);
      // Keep static layers out of CPU buffer and normal recomputation.
      const skin=[s.skin,s.roll,s.oil,s.film,s.hold,s.upper,s.lower].join(',');
      const fat=[skin,s.fat].join(',');
      const fascia=[fat,s.fascia,s.lift].join(',');
      const muscle=[s.fascia,s.film,s.hold,s.contact].join(',');
      p.keys=[skin,fat,fascia,muscle,[s.hold,s.contact].join(',')];
    }
    for (const render of draw) render(lite);
    return pose(t);
  }
  update('skin',0);
  return {root,update};
}

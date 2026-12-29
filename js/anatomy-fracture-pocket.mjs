import * as T from 'three';

const vec = p=>new T.Vector3(...p);
function triangles(vertices) {
  const g=new T.BufferGeometry();
  g.setAttribute('position',new T.Float32BufferAttribute(vertices,3));
  g.computeVertexNormals();
  return g;
}

// The two sides of an impacted joint cannot share a complementary flat
// cut. Preserve the true articular perimeter and create a separate socket
// floor. This leaves room below the raised rigid segment for cancellous fill.
export function pocket(cut,spec,side) {
  if (cut.loops.length!==1) throw new Error('A single closed articular patch is required');
  const {n,u,a,at}=cut;
  const {depth,base,lip=.24}=spec.pocket;
  const vertices=[],core=[];
  const outer=cut.loops[0].map(v=>v.clone());
  const uv=p=>new T.Vector2(p.clone().sub(at).dot(u),p.clone().sub(at).dot(a));
  if (T.ShapeUtils.area(outer.map(uv))<0) outer.reverse();
  const down=side?depth:base;
  const level = p=>{
    const {x,y}=uv(p);
    return down+.054*Math.sin(x*1.12)*Math.cos(y*.94)+.04*Math.sin(y*1.43+.4*x);
  };
  const drop=(p,t,w)=>{
    const planar=p.clone().sub(at).projectOnPlane(n);
    const r=planar.length();
    const b=at.clone().addScaledVector(planar,1+w/r);
    const h=p.clone().sub(at).dot(n);
    return b.addScaledVector(n,h+(level(b)-h)*t);
  };
  const line=(t,width)=>outer.map(p=>drop(p,t,width));
  const inset=side?-lip:lip;
  const bands=[outer,line(.15,inset),line(.86,inset),line(1,inset+(side?-.23:.1))];
  const tri=(target,x,y,z)=>target.push(...x.toArray(),...(side?z:y).toArray(),...(side?y:z).toArray());
  const strip=(out,l,r)=>{
    for (let i=0;i<l.length;i++) {
      const j=(i+1)%l.length;
      tri(out,l[i],l[j],r[j]);
      tri(out,l[i],r[j],r[i]);
    }
  };
  for (let k=1;k<bands.length;k++) strip(vertices,bands[k-1],bands[k]);
  const centre=at.clone().addScaledVector(n,down);
  let prior=bands.at(-1);
  for (let k=1;k<8;k++) {
    const ring=bands.at(-1).map(v=>{
      const p=v.clone().lerp(centre,k/8);
      return p.addScaledVector(n,level(p)-p.clone().sub(at).dot(n));
    });
    strip(core,prior,ring);
    prior=ring;
  }
  prior.forEach((p,i)=>tri(core,p,prior[(i+1)%prior.length],centre));
  return [triangles(vertices),triangles(core)];
}

// Subtract a finite teaching portal by clipping each affected polygon
// against the faces of a convex prism. Preserve all outside triangles
// and their original smooth normals, including untouched fracture rims.
export function accessPortal(mesh,port) {
  const g=mesh.geometry;
  const axis=vec(port.out).normalize(),center=vec(port.at);
  const u=vec(port.across).projectOnPlane(axis).normalize();
  const v=axis.clone().cross(u);
  const planes=[[axis.clone().negate(),-port.start],[axis,port.end]];
  for (let i=0;i<24;i++) {
    const angle=2*Math.PI*i/24;
    const ratio=port.height ? port.radius/port.height : 1;
    planes.push([u.clone().multiplyScalar(Math.cos(angle)).addScaledVector(v,Math.sin(angle)*ratio),port.radius]);
  }
  const {position,normal}=g.attributes;
  const points=[],normals=[];
  function emit(poly) {
    for (let i=1;i+1<poly.length;i++) {
      for (const vert of [poly[0],poly[i],poly[i+1]]) {
        points.push(...vert.p.toArray());
        normals.push(...vert.n.toArray());
      }
    }
  }
  const vertex=i=>{
    const k=g.index?g.index.getX(i):i;
    return {p:new T.Vector3().fromBufferAttribute(position,k),n:new T.Vector3().fromBufferAttribute(normal,k)};
  };
  let trimmed=0;
  for (let i=0;i<(g.index?.count || position.count);i+=3) {
    const face=[vertex(i),vertex(i+1),vertex(i+2)];
    const dot=([d,h],a)=>d.dot(a.p)+d.dot(mesh.position)-d.dot(center)-h;
    if (planes.some(q=>face.every(p=>dot(q,p)>0))) {
      emit(face);
      continue;
    }
    let poly=face;
    for (const plane of planes) {
      const inside=[],outside=[];
      for (let k=0;k<poly.length;k++) {
        const a=poly[k],b=poly[(k+1)%poly.length];
        const sa=dot(plane,a),sb=dot(plane,b);
        (sa>0?outside:inside).push(a);
        if ((sa>0)!==(sb>0)) {
          const f=sa/(sa-sb);
          const crossing={p:a.p.clone().lerp(b.p,f),n:a.n.clone().lerp(b.n,f).normalize()};
          inside.push(crossing);
          outside.push(crossing);
        }
      }
      emit(outside);
      poly=inside;
      if (!poly.length) break;
    }
    if (poly.length>=3) trimmed++;
  }
  if (!trimmed) return false;
  const result=new T.BufferGeometry();
  result.setAttribute('position',new T.Float32BufferAttribute(points,3));
  result.setAttribute('normal',new T.Float32BufferAttribute(normals,3));
  mesh.geometry=result;
  return true;
}

// Reuse the articular faces themselves. No second segmented structure is
// draped over a depressed fragment or attached to a different specimen.
export function jointFinish(mesh,art,near) {
  const geo=mesh.geometry,p=geo.attributes.position,n=geo.attributes.normal;
  const normal=vec(art.normal).normalize(),origin=vec(art.at);
  const vertex=new T.Vector3(),direction=new T.Vector3();
  const chosen=i=>vertex.fromBufferAttribute(p,i).sub(origin).dot(normal)>art.limit &&
    direction.fromBufferAttribute(n,i).dot(normal)>art.facing && (!near || near(vertex.add(origin)));
  const zone=Float32Array.from({length:p.count},(_,i)=>Number(chosen(i)));
  geo.setAttribute('jointZone',new T.BufferAttribute(zone,1));
  const m=mesh.material,finish=m.onBeforeCompile;
  m.clearcoat=.4;
  m.customProgramCacheKey=()=>'fracture-joint-finish';
  m.onBeforeCompile=shader=>{
    finish(shader);
    shader.vertexShader='attribute float jointZone; varying float wet;\n'+
      shader.vertexShader.replace('#include <begin_vertex>','#include <begin_vertex>\nwet = jointZone;');
    shader.fragmentShader='varying float wet;\n'+shader.fragmentShader
      .replace('#include <roughnessmap_fragment>','#include <roughnessmap_fragment>\n'+
        'roughnessFactor = mix(roughnessFactor, .25, wet); diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.94,.93,.87), wet);')
      .replace('#include <lights_physical_fragment>','#include <lights_physical_fragment>\nmaterial.clearcoat *= wet;');
  };
}

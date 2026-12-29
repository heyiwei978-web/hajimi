import * as T from 'three';
import {alpha,clamp,painted,ramp} from './anatomy-fracture-bone.mjs';

// The two original right SI surfaces cross before any motion. Apply a
// constant lateral clearance on the affected patch of the cloned sacrum
// only. The transition vanishes before reaching the midline. All frames
// use the same geometry, including the radiographic projections.
export function seatSacrum(copy,[start,end,shift]) {
  const p=copy.attributes.position;
  for (let i=0;i<p.count;i++) {
    const x=p.getX(i);
    const t=clamp((-x-start)/(end-start));
    if (t>0) p.setX(i,x+shift*t*t*(3-2*t));
  }
  p.needsUpdate=true;
  copy.computeVertexNormals();
  copy.computeBoundingSphere();
  copy.computeBoundingBox();
  return copy;
}

// A padded open strap. The end tabs unroll from behind the trochanters,
// then converge as the ring closes. This is a position cue, not a skin
// surface, a measurement of cavity volume, or a model of applied pressure.
export function pelvicBelt(spec,clock) {
  const root=new T.Group();
  root.name='binder';
  const n=160;
  const contour=[
    [-23,-.75],[-23.6,.24],[-23.45,1.38],[-22.5,2.4],[-20.6,2.35],
    [-19.8,1.58],[-18,1.4],[-17.1,1.7],[-16.3,1.35],[-6,1.23],
    [6,1.23],[16.3,1.35],[17.1,1.7],[18,1.4],[19.8,1.58],[20.6,2.35],
    [22.5,2.4],[23.45,1.38],[23.6,.24],[23,-.75],[21,-1.2],[0,-1.7],[-21,-1.2]
  ];
  const w=contour.length;
  const vertices=new T.BufferAttribute(new Float32Array((n+1)*w*3),3);
  vertices.setUsage(T.DynamicDrawUsage);
  const colors=[],faces=[];
  for(let i=0;i<=n;i++) {
    const edge=Math.min(i,n-i);
    for(let j=0;j<w;j++) {
      const [y]=contour[j];
      const seam=Math.abs(y)===17.1 || Math.abs(y)===20.6;
      const tone=seam || edge===3 ? 0x8ce0d1 : edge<5 || Math.abs(y)>20 ? 0x285266 :
        edge%4===0 && Math.abs(y)<10 ? 0x3e7886 : 0x427181;
      colors.push(...new T.Color(tone).toArray());
      if(i===n) continue;
      const a=i*w+j,b=i*w+(j+1)%w;
      faces.push(a,b,a+w,b,b+w,a+w);
    }
  }
  const cap=T.ShapeUtils.triangulateShape(contour.map(x=>new T.Vector2(...x)),[]);
  for(const [a,b,c] of cap) faces.push(a,b,c,n*w+c,n*w+b,n*w+a);
  const g=new T.BufferGeometry();
  g.setAttribute('position',vertices);
  g.setAttribute('color',new T.Float32BufferAttribute(colors,3));
  g.setIndex(faces);
  const strap=painted(g,'pelvic-binder','grip','instrument',root,.74);
  Object.assign(strap.material,{vertexColors:true,roughness:.74,metalness:0});
  strap.material.color.set(0xffffff);
  const wrap=clock.time('draw:.19'),closed=clock.time('draw:.83');
  const tighten=clock.time('closeRing:.15'),held=clock.time('closeRing:.86');
  const release=clock.time('alignRing:.43'),end=clock.time('alignRing:.92');
  function update(t) {
    const amount=ramp(t,wrap,closed)*(1-ramp(t,release,end));
    root.visible=amount>.002;
    if(!root.visible && vertices.version) return;
    const squeeze=ramp(t,tighten,held);
    const arc=2.09+(Math.PI-2.10)*amount;
    const a=spec.loose+(spec.held-spec.loose)*squeeze;
    const b=spec.depth+7*(1-squeeze);
    for(let i=0;i<=n;i++) {
      const phi=(i/n*2-1)*arc;
      const sx=Math.sin(phi),cz=-Math.cos(phi);
      const edge=Math.min(i,n-i);
      for(let j=0;j<w;j++) {
        const [y,r]=contour[j];
        const lift=edge<5 && r>0 ? (5-edge)*.37 : 0;
        vertices.setXYZ(i*w+j,(a+r+lift)*sx,spec.level+y*(edge===0?.89:edge===1?.975:1),
          spec.center+(b+r+lift)*cz);
      }
    }
    vertices.needsUpdate=true;
    g.computeVertexNormals();
    g.computeBoundingSphere();
    alpha(strap,.72*ramp(amount,0,.23));
  }
  update(0);
  return {root,update};
}

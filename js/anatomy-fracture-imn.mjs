import * as T from 'three';

// Cubic Hermite interpolation of teaching-space diaphyseal section centres.
// A negative station is outside the model on the straight instrument axis.
const zAxis=new T.Vector3(0,0,1);
const vector=p=>new T.Vector3(...p);
export function nailPath(spec) {
  const origin=vector(spec.origin),axis=vector(spec.axis).normalize();
  const initial=new T.Quaternion().setFromUnitVectors(zAxis,axis);
  const step=spec.step,knots=spec.path.map(vector),last=knots.length-1;
  if (!(step>0) || last<2 || knots[0].distanceTo(origin)>1e-5 || spec.length>step*last) {
    throw new Error('Invalid teaching canal');
  }
  const slopes=knots.map((p,i)=>i===0?axis.clone().multiplyScalar(step):
    i===last?p.clone().sub(knots[i-1]):knots[i+1].clone().sub(knots[i-1]).multiplyScalar(.5));
  const end=slopes[last].clone().normalize();
  function point(s) {
    if (s<=0) return origin.clone().addScaledVector(axis,s);
    if (s>=step*last) return knots[last].clone().addScaledVector(end,s-step*last);
    const k=Math.floor(s/step),u=s/step-k,w=1-u;
    return knots[k].clone().multiplyScalar((1+2*u)*w*w)
      .addScaledVector(knots[k+1],u*u*(1+2*w))
      .addScaledVector(slopes[k],u*w*w).addScaledVector(slopes[k+1],-u*u*w);
  }
  function tangent(s) {
    if (s<=0) return axis.clone();
    if (s>=step*last) return end.clone();
    const k=Math.floor(s/step),u=s/step-k;
    return knots[k+1].clone().sub(knots[k]).multiplyScalar(6*u*(1-u))
      .addScaledVector(slopes[k],1-4*u+3*u*u).addScaledVector(slopes[k+1],3*u*u-2*u).normalize();
  }
  // Parallel to the initial transverse frame even when the shaft curves.
  function quaternion(s) {
    return new T.Quaternion().setFromUnitVectors(axis,tangent(s)).multiply(initial);
  }
  return {point,tangent,quaternion};
}

// Keep the original axial Group transform. A row with local z is evaluated
// at station (advance+z); invert the parent transform after applying the path.
// Rigid zones preserve exact circular cross holes, shoulder faces and tapers.
// Always evaluate the pristine buffer, never the preceding animation frame.
export function bindCanal(geometry,path,rigid=[]) {
  const p=geometry.getAttribute('position'),n=geometry.getAttribute('normal');
  const source=p.clone(),normals=n.clone(),groups=new Map();
  const base=path.point(0),inverse=path.quaternion(0).invert();
  for (let i=0;i<p.count;i++) {
    const z=source.getZ(i);
    const anchor=rigid.find(([lo,hi])=>z>=lo && z<=hi)?.[2] ?? z;
    if (!groups.has(anchor)) groups.set(anchor,[]);
    groups.get(anchor).push(i);
  }
  p.setUsage(T.DynamicDrawUsage);
  n.setUsage(T.DynamicDrawUsage);
  const tmp=new T.Vector3(),spinQ=new T.Quaternion(),back=new T.Quaternion();
  let lastAdvance=NaN,lastSpin=NaN;
  return function bend(advance,spin=0) {
    if (advance===lastAdvance && spin===lastSpin) return;
    lastAdvance=advance;
    lastSpin=spin;
    spinQ.setFromAxisAngle(zAxis,spin);
    back.copy(spinQ).invert().multiply(inverse);
    for (const [z,ids] of groups) {
      const q=back.clone().multiply(path.quaternion(advance+z)).multiply(spinQ);
      const center=path.point(advance+z).sub(base).applyQuaternion(back);
      center.z-=advance;
      for (const i of ids) {
        tmp.fromBufferAttribute(source,i);
        tmp.z-=z;
        tmp.applyQuaternion(q).add(center);
        p.setXYZ(i,tmp.x,tmp.y,tmp.z);
        tmp.fromBufferAttribute(normals,i).applyQuaternion(q);
        n.setXYZ(i,tmp.x,tmp.y,tmp.z);
      }
    }
    p.needsUpdate=n.needsUpdate=true;
    geometry.computeBoundingBox();
    geometry.computeBoundingSphere();
  };
}

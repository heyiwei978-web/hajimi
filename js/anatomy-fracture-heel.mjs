import * as T from 'three';
import {clamp,painted,ramp,unit,vector} from './anatomy-fracture-bone.mjs';
import {accessPortal,jointFinish} from './anatomy-fracture-pocket.mjs';
import {loft} from './anatomy-fracture-lever.mjs';
import {jointElevator} from './anatomy-fracture-elevation.mjs';

const entry=(t,a)=>clamp(1-t/a)**3;
const exit=(t,b)=>clamp((t-b)/(1-b))**3;

// A beveled blade with a rolled edge, narrowing neck, knurled handle and
// striking cap. Cross sections share the fracture lever's indexed loft.
function osteotome(wall,spec) {
  const g=new T.Group();
  g.name='heel-osteotome';
  wall.add(g);
  const extension=unit(spec.axis);
  const width=unit(spec.top).projectOnPlane(extension).normalize();
  const normal=extension.clone().cross(width);
  g.quaternion.setFromRotationMatrix(new T.Matrix4().makeBasis(width,normal,extension));
  function part(name,profile,material) {
    const obj=painted(loft(profile),g.name+'-'+name,material,'instrument',g);
    obj.userData.xray=true;
  }
  part('edge',[[0,1.4,.048],[.18,1.92,.089],[.62,2.12,.15],[2.68,2.25,.482],
    [4.55,2.28,.525],[8,2.26,.6],[15,2.19,.82],[19,1.78,1.05],[22,1.62,1.38]],'edge');
  part('shank',[[22,1.62,1.38],[25,1.54,1.5],[43,1.67,1.64],[46,2.38,2.28],
    [46.45,2.78,2.76],[47.9,2.78,2.76],[48.1,2.6,2.6]],'steel');
  part('handle',[[48.1,2.59,2.59],[49,3.7,3.44],[51.4,3.91,3.71,0,.04],
    [54,3.61,3.14,0,.088],[66,3.68,3.27,0,.112],[75,3.91,3.7,0,.076],
    [78,4.02,3.88,0,.032],[79,3.6,3.57]],'grip');
  part('butt',[[79,3.72,3.72],[79.6,4.17,4.17],[81.16,4.17,4.17],[81.67,3.99,3.99]],'steel');
  return (active,t)=>{
    g.visible=active && t>.001 && t<.999;
    if (!g.visible) return;
    g.position.copy(vector(spec.origin)).addScaledVector(extension,151*(entry(t,.276)+exit(t,.835)));
    const point=g.position.clone().addScaledVector(extension,5);
    return {tools:'骨刀 · 沿外侧壁间隙托开示意',labels:[
      ['外侧壁',spec.wallLabel,'left',.34,wall.name],
      ['骨刀',point.toArray(),'right',.61,wall.name,'#ffd089']
    ]};
  };
}

export function heelReduction(spec,nodes,scene) {
  const {base,patch,door,port,surface,joint}=spec;
  const group=id=>nodes.get(id).group;
  const cortex=id=>group(id).getObjectByName(id+'-cortex');
  jointFinish(cortex(patch),surface);
  // Carve a teaching corridor only in the fixed bed behind the raised
  // lateral wall. The wall itself and the mobile joint surface stay intact.
  const cuts=[patch,door].map(id=>['rim','bed'].map(layer=>{
    const mesh=group(base).getObjectByName(base+'-to-'+id+'-'+layer);
    return accessPortal(mesh,port);
  }));
  if (cuts.some(pair=>!pair.some(Boolean))) throw Error('Disconnected lifting corridor');
  const blade=osteotome(group(door),spec.chisel);
  const out=unit(joint.out),up=unit(surface.normal),pivot=vector(joint.pivot);
  const jack=jointElevator(scene,out);
  const localY=new T.Vector3(0,1,0);
  return (shot,t,info)=>{
    const open=blade(shot.stage==='unroof',t);
    jack.visible=shot.stage==='jack' && t>.001 && t<.999;
    if(!jack.visible) return open || info;
    // Pivot about the side window. The lever tip moves on an arc whose
    // vertical travel matches the fragment, including intermediate seeks.
    const h=joint.rest-joint.raise*(1-ramp(t,.265,.753));
    const arm=Math.sqrt(joint.arm**2-h*h);
    const direction=out.clone().multiplyScalar(arm).addScaledVector(up,-h).normalize();
    const travel=158*(entry(t,.265)+exit(t,.753));
    jack.quaternion.setFromUnitVectors(localY,direction);
    jack.position.copy(pivot).addScaledVector(direction,travel-joint.arm);
    info.tools=t<.265?'撬拨器 · 从外侧壁下方进入':t<=.753?'撬拨器 · 绕支点缓慢抬起':'撬拨器退出 · 留空腔示意';
    info.labels.push(['撬拨器',jack.position.clone().addScaledVector(direction,14).toArray(),'right',.69,null,'#ffd089']);
    return info;
  };
}

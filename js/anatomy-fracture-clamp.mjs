import * as T from 'three';
import {ribbon} from './anatomy-instruments.mjs';
import {painted,ramp,unit,vector} from './anatomy-fracture-bone.mjs';

// The contact line and approach are authored on the moving cortex. The
// two pointed jaws are small independent revolute bodies, not a texture.
export function reductionClamp(parent,spec) {
  const root = new T.Group();
  root.name = spec.id;
  parent.add(root);
  const cross = unit(spec.across);
  const approach = unit(spec.approach).projectOnPlane(cross).normalize();
  const normal = approach.clone().cross(cross);
  const center = vector(spec.center);
  const scale = spec.scale || 1;
  root.scale.setScalar(scale);
  root.quaternion.setFromRotationMatrix(new T.Matrix4().makeBasis(cross,normal,approach));
  const radius = spec.halfWidth/scale;
  const pivot = radius+24;
  function part(holder,geo,suffix,material='steel') {
    const m = painted(geo,spec.id+'-'+suffix,material,'instrument',holder);
    m.userData.partOf = spec.id;
    m.userData.xray = true;
    return m;
  }
  const profile = (p,n=24)=>new T.LatheGeometry(p.map(a=>new T.Vector2(...a)),n);
  const bearing = part(root,profile([[0,-2.3],[2.2,-2.3],[3,-1.6],[3.2,0],[3,1.6],[2.3,2.3],[0,2.3]]),'hinge');
  bearing.position.z = pivot;
  const bolt = part(root,profile([[0,-2.58],[1.2,-2.58],[1.65,-2.47],[1.65,2.47],[1.2,2.58],[0,2.58]],8),'bolt','edge');
  bolt.position.z = pivot;
  const levers = [-1,1].map(side=>{
    const id=side===1?'R':'L';
    const joint=new T.Group();
    root.add(joint);
    joint.position.z=pivot;
    const edge = radius+6.4;
    const line = (rows,width,depth,key,material)=>part(joint,
      ribbon(rows.map(([x,y,z])=>[side*x,side*y,z-pivot]),[0,1,0],width,depth),key+'-'+id,material);
    line([[edge-.84,0,0],[edge+.72,0,.6],[edge+1.4,0,2],[edge+1.22,0,6],
      [edge-.1,0,12],[edge-2.6,.25,17],[edge-5,.57,21],[5,.97,pivot-7],
      [1,1.01,pivot-2],[0,1.03,pivot],[-1.3,1.01,pivot+2],[-6,.82,pivot+11],
      [-10,.42,pivot+25],[-11,0,pivot+32]],2.25,1.64,'lever');
    const tip = part(joint,profile([[0,0],[.17,-.13],[.63,-1.44],[.94,-3.5],
      [1.25,-5.4],[1.08,-6.2],[0,-6.6]]),'tip-'+id,'edge');
    tip.rotation.z=side*Math.PI/2;
    tip.position.set(side*radius,0,-pivot);
    const ring=part(joint,new T.TorusGeometry(7.28,1.16,10,40),'ring-'+id);
    ring.position.set(-side*11.6,0,40);
    ring.rotation.x=Math.PI/2;
    ring.scale.y=1.28;
    const spring = line([[-9,0,pivot+23],[-7,0,pivot+23.8],[-3,.66,pivot+23.7],[.2,.78,pivot+23.6]],1.1,.78,'ratchet');
    spring.material.roughness=.31;
    for (let i=0;i<5;i++) {
      const ridge = part(joint,new T.CylinderGeometry(.36,.45,.83,5),'ridge-'+id+'-'+i,'edge');
      ridge.position.set(-side*(2.1+i*1.07),side*.64,24.27);
      ridge.rotation.x=Math.PI/2;
    }
    return {joint,side};
  });
  const [start,near,grip,release,depart,end]=spec.interval;
  const stages=spec.stages;
  if (stages && (stages.length<2 || new Set(stages).size!==stages.length ||
    (spec.displacement && !spec.closeDuringFirst))) {
    throw Error('Expected distinct stages for a clamp attached to one moving fragment');
  }
  return (shot,f,info)=>{
    // A staged clamp stays on the same cortical points between the two
    // action shots. Each side of the edit has its own local time interval.
    const index=stages?.indexOf(spec.keyed && shot.key || shot.stage);
    const entering=!stages || index===0;
    const leaving=!stages || index===stages.length-1;
    root.visible = (stages ? index>=0 : shot.stage===spec.stage) &&
      (!entering || f>start) && (!leaving || f<end);
    const sharedShot = stages && spec.releaseAfterFixation && leaving;
    if (sharedShot && f>=release) info.tools='复位钳撤出 · 保持临时固定';
    if (!root.visible) return;
    const distance = 174*scale*((entering ? (1-Math.min(1,(f-start)/(near-start)))**3 : 0)+
      (leaving ? Math.max(0,(f-depart)/(end-depart))**3 : 0));
    root.position.copy(center).addScaledVector(approach,distance);
    const open = (entering ? 1-ramp(f,near,grip) : 0)+(leaving ? ramp(f,release,depart) : 0);
    let turn=0;
    if (spec.displacement) {
      const keys=spec.displacement;
      const phase=entering?f:1;
      const k=Math.max(0,keys.findLastIndex(([at])=>at<=phase));
      const [a,x]=keys[k], [b,y]=keys[k+1] || keys[k];
      const delta=.5*(a===b?x:x+(y-x)*ramp(phase,a,b));
      turn=Math.asin((radius+delta/scale)/Math.hypot(pivot,radius))-Math.atan2(radius,pivot);
      root.position.addScaledVector(cross,-delta).addScaledVector(approach,
        -scale*(pivot*(1-Math.cos(turn))+radius*Math.sin(turn)));
    }
    for (const {joint,side} of levers) joint.rotation.y=-side*(open*.158+turn);
    if (!entering && !leaving) return;
    if (spec.closeDuringFirst && leaving) {
      if(f>=release) info.tools='克氏针留置 · 复位钳松开退出';
      if(f>=release && distance<pivot*scale) {
        const point=root.position.clone().addScaledVector(approach,pivot*scale);
        info.labels=[['复位钳',point.toArray(),'right',.59,spec.anchor]];
      }
      return;
    }
    // Share the last shot with the plate. Keep the wire callouts until
    // release, and restore them once the clamp clears the bone.
    if (sharedShot) {
      if (f<release || distance>pivot*scale) return;
      info.labels=[];
    }
    const key = root.position.clone().addScaledVector(approach,pivot*scale);
    info.labels=[...(info.labels || []),[spec.name,key.toArray(),spec.labelSide ?? 'left',
      spec.row ?? .58,spec.anchor,'#f6cd8e']];
    info.tools = stages ? '尖头复位钳 · '+(entering ? '分段夹持示意' : '松开与撤出')
      : spec.name+' · '+(open<.05?'轻夹示意':f<grip?'辅助夹持示意':'松开与撤出');
  };
}

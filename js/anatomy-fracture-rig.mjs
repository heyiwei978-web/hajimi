import * as T from 'three';
import {ribbon} from './anatomy-instruments.mjs';
import {alpha, buildFragments, clamp, painted, ramp, sideSurface, unit, vector} from './anatomy-fracture-bone.mjs';
import {screwSystem} from './anatomy-fracture-screws.mjs';
import {surgicalWindow} from './anatomy-fracture-window.mjs';
import {reamingSystem} from './anatomy-fracture-ream.mjs';
import {nailSystem} from './anatomy-fracture-nail.mjs';
import {reductionClamp} from './anatomy-fracture-clamp.mjs';
import {accessPortal,jointFinish} from './anatomy-fracture-pocket.mjs';
import {elevationSystem} from './anatomy-fracture-elevation.mjs';
import {plateSystem} from './anatomy-fracture-plate.mjs';
import {ankleSystem} from './anatomy-fracture-ankle.mjs';
import {temporarySystem} from './anatomy-fracture-temporary.mjs';
import {leverSystem} from './anatomy-fracture-lever.mjs';
import {sutureSystem} from './anatomy-fracture-suture.mjs';
import {cartilageRegion,jointInspection} from './anatomy-fracture-patella.mjs';
import {patellaPins} from './anatomy-fracture-patella-pin.mjs';
import {tensionBand} from './anatomy-fracture-band.mjs';
import {calcanealFlap} from './anatomy-fracture-flap.mjs';
import {heelReduction} from './anatomy-fracture-heel.mjs';
import {pelvicBelt,seatSacrum} from './anatomy-fracture-pelvis-belt.mjs';
import {pelvicPins} from './anatomy-fracture-pelvis-pin.mjs';
import {pelvicFrame} from './anatomy-fracture-pelvis-frame.mjs';

const rad = Math.PI/180;
const mix = (a,b,x) => a+(b-a)*x;

// A key may be absolute or relative to the start of a named operation.
// All tracks are sampled from scratch, even when the user jumps backwards.
export function actionClock(shots) {
  let end = 0;
  const starts = new Map(shots.map(s=>{
    const time = end;
    end += s.seconds;
    return [s,time];
  }));
  function time(code) {
    if (typeof code === 'number') return code;
    const [name,f='0'] = code.split(':');
    const s = shots.find(shot=>shot.key===name || shot.stage===name);
    if (!s || !(+f>=0 && +f<=1)) throw new Error('Invalid phase '+code);
    return starts.get(s)+s.seconds*Number(f);
  }
  return {end,time,elapsed:(s,f)=>starts.get(s)+f*s.seconds};
}

export function rigidMotion(group,track,clock) {
  const pivot = vector(track.pivot);
  const keys = track.keys.map(([code,offset,angles])=>({
    time:clock.time(code),p:vector(offset),
    q:new T.Quaternion().setFromEuler(new T.Euler(...angles.map(v=>v*rad),'ZXY'))
  }));
  if (keys.some((k,i)=>i && k.time<=keys[i-1].time)) throw new Error('Non-increasing rigid keys');
  const lever = new T.Vector3();
  return time=>{
    const i = keys.findLastIndex(k=>k.time<=time);
    const a = keys[Math.max(i,0)], b = keys[i+1] || a;
    const f = a===b ? 0 : ramp(time,a.time,b.time);
    group.quaternion.slerpQuaternions(a.q,b.q,f);
    group.position.lerpVectors(a.p,b.p,f).add(pivot).sub(lever.copy(pivot).applyQuaternion(group.quaternion));
  };
}

function exposure(times,t) {
  if (!times) return 1;
  return Math.max(0,...times.map(([from,to])=>ramp(t,from,from+.38)*(1-ramp(t,to-.4,to))));
}

function windows(board,clock,stages) {
  if (!stages) return;
  // Both extensor attachments are shown during separation and positioning.
  // Use one interval so the same tissue does not fade out between them.
  if (board.fx.band && stages.includes('break') && stages.includes('position')) {
    return [[-.4,clock.time('position:1')]];
  }
  const times=board.shots.filter(s=>stages.includes(s.stage)).map(s=>{
    const first=clock.elapsed(s,0),last=clock.elapsed(s,1);
    // Preserve the foot or adjacent knee at rest. Transitions into and
    // out of the operative site still take their normal eased course.
    if (board.fx.heel || board.fx.nail?.path || board.fx.elevation) {
      return [first===0?-.4:first,last===clock.end?last+.42:last];
    }
    return [first,last];
  });
  // The plateau meniscus is a single reference across elevation, graft,
  // temporary wires and reduction. Only fade it outside that sequence.
  if (!board.fx.elevation) return times;
  const intervals=[];
  for (const range of times) {
    const previous=intervals.at(-1);
    if (previous && Math.abs(previous[1]-range[0])<1e-7) previous[1]=range[1];
    else intervals.push(range);
  }
  return intervals;
}

function flesh(parent, cut, spec, groups, clock) {
  const {n,at,loops} = cut;
  const surface = loops[0], size = surface.length;
  const {separation,healingStage,radius} = spec.effects;
  const finish = clock.time(healingStage+':'+(spec.effects.fadeEnd ?? .88));
  const start = clock.time(healingStage+':0.25');
  const group = new T.Group();
  group.name = 'clot-'+spec.ids[0];
  parent.add(group);
  const pieces = [0,1,2].map(i=>{
    const geo = new T.IcosahedronGeometry(1,2);
    const p = geo.attributes.position;
    for (let j=0;j<p.count;j++) {
      const v = new T.Vector3().fromBufferAttribute(p,j);
      v.multiplyScalar(1+.115*Math.sin(3.8*v.x+4*v.z)*Math.cos(6*v.y-i));
      p.setXYZ(j,v.x,v.y,v.z);
    }
    geo.computeVertexNormals();
    return painted(geo,group.name+'-'+i,'hematoma','hematoma',group,.67);
  });
  const lips = [0,1].map(side=>{
    const flap = new T.Group();
    flap.name = 'periosteum-'+spec.ids[side];
    groups[side].add(flap);
    const vertices = [], faces = [];
    const steps = Math.min(17,Math.floor(size*.22));
    const direction = unit(spec.effects.lipDirection || [0,0,1]);
    const index = surface.reduce((best,p,i)=>p.dot(direction)>surface[best].dot(direction)?i:best,0);
    const sign = side===1 ? 1 : -1;
    for (let j=0;j<=steps;j++) {
      const p = surface[(index+j+size-Math.floor(steps/2))%size];
      const v = p.clone().sub(at).projectOnPlane(n).normalize();
      const width = Math.sin(j*Math.PI/steps);
      for (let k=0;k<6;k++) {
        const q = k/5;
        const spacing = spec.effects.lipSpacing?.[side] ?? .68;
        const b = p.clone().addScaledVector(v,spacing+width*(2.7*q*q+.24*q*Math.cos(j*2.6)))
          .addScaledVector(n,sign*(.56+1.7*(1-q)+.28*Math.cos(j*1.7)*q));
        vertices.push(...b.toArray());
        const i = j*6+k;
        if (j*k) faces.push(i-7,i-1,i,i-7,i,i-6);
      }
    }
    const g = new T.BufferGeometry();
    g.setAttribute('position',new T.Float32BufferAttribute(vertices,3));
    g.setIndex(faces);
    g.computeVertexNormals();
    return painted(g,flap.name+'-lip','membrane','periosteum',flap,.87);
  });
  const left = new T.Vector3(), right = new T.Vector3();
  return t=>{
    const strength = ramp(t,...separation)*(1-ramp(t,start,finish));
    group.visible = strength>.025;
    for (const flap of lips) alpha(flap,.87*strength);
    if (!group.visible) return;
    pieces.forEach((m,i)=>{
      const p = at.clone().addScaledVector(cut.u,(i-1)*radius*.76).addScaledVector(cut.a,(i-.5)*.95);
      left.copy(p).applyMatrix4(groups[0].matrixWorld);
      right.copy(p).applyMatrix4(groups[1].matrixWorld);
      m.position.lerpVectors(left,right,spec.effects.bias ?? .5);
      if (spec.effects.offset) {
        m.position.addScaledVector(vector(spec.effects.offset),ramp(left.distanceTo(right),9,25));
      }
      const w = Math.min(radius*(i===1?1:.76)*strength,.18*left.distanceTo(right));
      m.scale.set(w*1.13,w*.72,w*.96);
    });
  };
}

// A padded support, telescoping carriage, rim and threaded spindle. Only
// illustrates traction, never a reproduction of a particular frame.
function tractionFrame(parent,spec) {
  const g = new T.Group();
  g.name = 'traction';
  parent.add(g);
  g.position.copy(vector(spec.at));
  const part = (geo,key,type) => painted(geo,'traction-'+key,type,'instrument',g);
  const profile = [[46,-36],[51,-36],[54,-34],[55,-28],[55,13],[53,18],[50,19],[46,18],[45,15],[45,-33],[46,-36]];
  const pad = part(new T.LatheGeometry(profile.map(p=>new T.Vector2(...p)),52),'support','grip');
  pad.scale.z = 1.64;
  for (const [i,side] of [-1,1].entries()) {
    const rail = [[54,5],[58,-8],[61,-50],[59,-82],[45,-94],[15,-94],[0,-94]];
    part(ribbon(rail.map(([x,y])=>[x*side,y,-16]),[0,0,1],6,3.1),'rail-'+i,'steel');
    const hinge = part(new T.LatheGeometry([[0,-4],[8,-4],[10,-2],[10,2],[8,4],[0,4]].map(p=>new T.Vector2(...p)),24),'pivot-'+i,'edge');
    hinge.rotation.z = Math.PI/2;
    hinge.position.set(58*side,-19,-16);
  }
  const shaft = part(new T.LatheGeometry([[0,-61],[4,-61],[5,-57],[5,-7],[8,-6],[8,1],[0,1]].map(p=>new T.Vector2(...p)),24),'spindle','steel');
  shaft.position.set(0,-94,-16);
  const hand = part(new T.TorusGeometry(22,3.5,10,38),'wheel','grip');
  hand.rotation.x = Math.PI/2;
  hand.position.set(0,-149,-16);
  for (let i=0;i<3;i++) {
    const spoke = part(ribbon([[0,0,0],[10,0,0],[22,0,0]],[0,1,0],2.7,1.7),'spoke-'+i,'steel');
    spoke.position.copy(hand.position);
    spoke.rotation.y = i*2*Math.PI/3;
  }
  return fraction=>{
    g.visible = fraction>0 && fraction<1;
    // Approach from the free distal end. A transverse sweep through the
    // ankle would make the padded support pass through the calcaneus.
    g.position.y = spec.at[1]-470*((1-clamp(fraction/.27))**3+clamp((fraction-.78)/.22)**3);
  };
}

function fieldFor(spec,nodes) {
  const field = spec.flap ? calcanealFlap(spec) : surgicalWindow(spec);
  const out = unit(spec.normal);
  const up = unit(spec.up).projectOnPlane(out).normalize();
  const right = up.clone().cross(out);
  const mount = new T.Group();
  mount.name = 'window-mount';
  mount.userData.viewSpan = (spec.extent || 30)*1.6;
  mount.quaternion.setFromRotationMatrix(new T.Matrix4().makeBasis(right,up,out));
  mount.position.copy(vector(spec.center));
  mount.add(field.root);
  nodes.get(spec.anchor).group.add(mount);
  return {...field,mount};
}

// These landmarks are supplied by the same segmented specimen. Interpolate
// their end frames during the orientation shot only. This visual cue does
// not estimate soft-tissue strain or imply an intact ligament.
function attachmentCue(mesh,spec,nodes) {
  const distal = nodes.get(spec.anchor).group;
  const coords = mesh.geometry.attributes.position;
  const original = coords.clone();
  const [from,to] = spec.heights;
  const blend = Float32Array.from({length:coords.count},(_,i)=>ramp(-original.getY(i),-from,-to));
  const relative = new T.Matrix4();
  const prior = new T.Matrix4();
  const a = new T.Vector3(), b = new T.Vector3();
  return ()=>{
    if (!mesh.visible) return;
    relative.copy(mesh.matrixWorld).invert().multiply(distal.matrixWorld);
    if (relative.equals(prior)) return;
    prior.copy(relative);
    for (let i=0;i<coords.count;i++) {
      a.fromBufferAttribute(original,i);
      b.copy(a).applyMatrix4(relative);
      a.lerp(b,blend[i]);
      coords.setXYZ(i,a.x,a.y,a.z);
    }
    coords.needsUpdate = true;
    mesh.geometry.computeVertexNormals();
    mesh.geometry.computeBoundingSphere();
  };
}

// The fixed and moving parts share one axis at the end of a study.
// Its endpoints are supplied by the case, never inferred from a view.
function axialTurn(scene,nodes,spec,clock) {
  const moving=new T.Group(), axis=unit(spec.axis), pivot=vector(spec.pivot);
  moving.name='axial-turn';
  const frames=spec.keys.map(([when,degrees])=>[clock.time(when),degrees*rad]);
  if(frames.length<2 || frames.some(([t],i)=>i && t<=frames[i-1][0])) throw new Error('Invalid turn');
  for(const id of spec.roots) {
    const part=nodes.get(id).group;
    if(part.parent!==scene) throw new Error('Turn requires independent roots');
    moving.add(part);
  }
  scene.add(moving);
  return time=>{
    const i=frames.findLastIndex(([t])=>t<=time);
    const [a,x]=frames[Math.max(0,i)], [b,y]=frames[i+1] || frames.at(-1);
    moving.quaternion.setFromAxisAngle(axis,a===b?x:mix(x,y,ramp(time,a,b)));
    moving.position.copy(pivot).applyQuaternion(moving.quaternion).negate().add(pivot);
  };
}

// A partially fitted first plate can stay in place throughout reduction
// and fixation on the other side. Reconstruct the hold even on a seek.
function stagedPlate(spec,source,nodes,shots) {
  const fitting=spec.prefix+'Plate', hole=spec.prefix+'Hole';
  const actions=shots.filter(s=>s.stage===fitting || s.stage===hole);
  if(actions[0]?.stage!==fitting || actions.length!==spec.holes.length+1 ||
    actions.slice(1).some((s,i)=>s.stage!==hole || s.index!==i)) throw new Error('Invalid plate sequence');
  const kit=plateSystem(spec,source);
  nodes.get(spec.anchor).group.add(kit.root);
  let prior=null;
  const previous=shots.map(s=>{
    const held=prior;
    if(s.stage===fitting || s.stage===hole) prior=s;
    return held;
  });
  return (s,i,t)=>{
    if(s.stage===fitting) return kit.update('plate',t,s);
    if(s.stage===hole) return kit.update('plateHole',t,s);
    const last=previous[i];
    if(!last) kit.update('idle',0);
    else if(last===actions.at(-1)) kit.update('locked',1);
    else kit.update(last.stage===fitting?'plate':'plateHole',1,last);
  };
}

export function fractureRig(board,sources) {
  const {fx,shots} = board;
  const clock = actionClock(shots);
  const scene = new T.Scene();
  const nodes = new Map(), fragments = [], trackSurfaces = [], beds = [];
  const get = id=>{
    if (!sources.has(id)) throw new Error('Missing fracture mesh '+id);
    return sources.get(id);
  };
  for (const spec of fx.cuts) {
    // Secondary, closed island cuts are made on the first fragment's
    // native cortex. No duplicate outer skin is left under the chip.
    const parent = spec.on && nodes.get(spec.on).group;
    const cortex = parent && parent.getObjectByName(spec.on+'-cortex');
    if (parent && (!cortex || spec.ids[0]!==spec.on)) throw new Error('Missing parent cortex');
    const section = buildFragments(scene,cortex?.geometry || get(spec.source),spec);
    if (parent) {
      const temporary = section.groups[0];
      const [surface,rim,bed] = section.surfaces;
      cortex.geometry = surface.geometry;
      rim.name=spec.on+'-to-'+spec.ids[1]+'-rim';
      bed.name=spec.on+'-to-'+spec.ids[1]+'-bed';
      parent.add(rim,bed,section.ink[0]);
      scene.remove(temporary);
      section.groups[0]=parent;
      section.surfaces.shift();
      if (spec.carry) parent.add(section.groups[1]);
    }
    section.groups.forEach(g=>nodes.set(g.name,{group:g}));
    fragments.push({...section,spec});
    if (spec.effects) beds.push(flesh(scene,section.cut,spec,section.groups,clock));
  }
  if (fx.elevation) {
    const {port,base,patch,surface}=fx.elevation;
    const host=nodes.get(base).group;
    const layers=[base+'-cortex',base+'-to-'+patch+'-rim',base+'-to-'+patch+'-bed'];
    const portal=layers.map(name=>accessPortal(host.getObjectByName(name),port));
    if (!portal[0] || !portal[2]) throw new Error('Portal must connect cortex to socket');
    for (const id of surface.parts) jointFinish(nodes.get(id).group.getObjectByName(id+'-cortex'),surface);
  }
  for (const b of fx.bones || []) {
    const group = new T.Group();
    group.name = b.id;
    (b.parent ? nodes.get(b.parent).group : scene).add(group);
    nodes.set(b.id,{group});
    const kind = b.type || 'bone';
    const copy = sideSurface(get(b.source),b.side);
    if(fx.pelvis && b.source==='FMA16202') seatSacrum(copy,fx.pelvis.clearance);
    const mesh = painted(copy,b.source,kind,kind,group,b.opacity ?? 1,b.source);
    const times = windows(board,clock,b.show);
    trackSurfaces.push({mesh,times,spec:b});
  }
  const cues = trackSurfaces.filter(s=>s.spec.cue).map(s=>attachmentCue(s.mesh,s.spec.cue,nodes));
  for(const assembly of fx.assemblies || []) {
    const group=new T.Group();
    if(nodes.has(assembly.id)) throw new Error('Duplicate motion group');
    group.name=assembly.id;
    for(const id of assembly.roots) {
      const part=nodes.get(id).group;
      if(part.parent!==scene) throw new Error('Assembly requires independent roots');
      group.add(part);
    }
    scene.add(group);
    nodes.set(group.name,{group});
  }
  const motion = fx.motions.map(m=>rigidMotion(nodes.get(m.id).group,m,clock));
  const exam=fx.exam && jointInspection(fx.exam);
  if(exam) {
    const art=fx.exam.art;
    const near=cartilageRegion(get(art.source),art.proximity);
    for(const id of art.parts) jointFinish(nodes.get(id).group.getObjectByName(id+'-cortex'),art,near);
    scene.add(exam.root);
  }
  const pins=fx.pins && patellaPins(fx.pins);
  const band=fx.band && tensionBand(fx.band);
  const pinFirst=shots.findIndex(s=>s.stage==='pin');
  const wrapping=shots.findIndex(s=>s.stage==='wrap');
  const tighten=shots.findIndex(s=>s.stage==='tight');
  const finishTrim=shots.findLastIndex(s=>s.stage==='trim');
  if(pins || band) {
    if(!pins || !band || pinFirst<0 || wrapping!==pinFirst+2 || tighten!==wrapping+2 ||
      finishTrim!==tighten+2) throw new Error('Invalid tension band sequence');
    nodes.get(fx.construct).group.add(pins.root,band.root);
  }
  if(fx.turn) motion.push(axialTurn(scene,nodes,fx.turn,clock));
  const plates=(fx.plates || []).map(p=>stagedPlate(p,get(p.source),nodes,shots));
  const clamps = (fx.clamps || []).map(s=>reductionClamp(nodes.get(s.anchor).group,s));
  const heel=fx.heel && heelReduction(fx.heel,nodes,scene);
  const belt=fx.pelvis && pelvicBelt(fx.pelvis.belt,clock);
  const anchors=fx.pelvis && pelvicPins(fx.pelvis,shots);
  const frame=fx.pelvis && pelvicFrame(fx.pelvis,shots);
  if (belt) scene.add(belt.root,anchors.root,frame.root);
  const field = fx.window && fieldFor(fx.window,nodes);
  const fields = new Map(Object.entries(fx.windows || {}).map(([key,spec])=>{
    const site = fieldFor(spec,nodes);
    site.mount.name = 'window-mount-'+key;
    site.mount.visible = false;
    return [key,site];
  }));
  const screws = fx.screws && screwSystem(fx.screws);
  if (screws) scene.add(screws.root);
  const ream = fx.nail && reamingSystem(fx.nail);
  const nail = fx.nail && nailSystem(fx.nail);
  if (ream) scene.add(ream.root,nail.root);
  const beginNail = shots.findIndex(s=>s.stage==='open');
  const plate = fx.plate && plateSystem(fx.plate,get(fx.plate.source));
  const elevation = fx.elevation && elevationSystem(fx.elevation);
  const plateStart = shots.findIndex(s=>s.stage==='plate');
  const plateEnd = shots.findLastIndex(s=>s.stage==='plateHole');
  const temporary = fx.temporary && temporarySystem(fx.temporary);
  const lever = fx.lever && leverSystem(fx.lever,nodes);
  if (lever) scene.add(lever.root);
  const suture = fx.suture && sutureSystem(fx.suture,nodes,fx.plate);
  const [passAt,tensionAt,tieAt] = ['suturePass','suturePull','sutureTie'].map(k=>shots.findIndex(s=>s.stage===k));
  if (suture) {
    if (!(passAt>=0 && passAt<tensionAt && tensionAt<plateStart && plateStart<tieAt && tieAt<plateEnd &&
      shots[tieAt-1].stage==='plateHole')) throw new Error('Invalid sequence for plate sutures');
    scene.add(suture.root);
  }
  const pinAt = shots.findIndex(s=>s.stage==='tempPin');
  const pullAt = shots.findIndex(s=>s.stage==='tempPull');
  if (temporary) {
    if (pinAt<0 || pullAt<=pinAt) throw new Error('Temporary fixation requires a retrieval shot');
    scene.add(temporary.root);
  }
  const ankle = fx.ankle && ankleSystem(fx.ankle);
  const ankleStart = shots.findIndex(s=>s.stage==='mediaPin');
  const ankleEnd = shots.findLastIndex(s=>s.stage==='mediaScrew');
  if (ankle) scene.add(ankle.root);
  if (plate) scene.add(plate.root);
  if (elevation) scene.add(elevation.root);
  const finishNail = shots.findLastIndex(s=>s.stage==='cap');
  const traction = fx.traction && tractionFrame(nodes.get(fx.traction.anchor).group,fx.traction);
  const first = shots.findIndex(shot=>shot.stage==='wire');
  const last = shots.findLastIndex(shot=>shot.stage==='withdraw');
  function pose(shot,fraction,lite=false) {
    const time = clock.elapsed(shot,fraction);
    const i = shots.indexOf(shot);
    if (i<0) throw new Error('Unknown fracture shot');
    const ghost = Number(Boolean(shot.translucent));
    const before = Number(Boolean(shots[i-1]?.translucent));
    const clear = mix(before,ghost,ramp(fraction*shot.seconds,0,.72));
    for (const update of motion) update(time);
    for (const {mesh,times,spec} of trackSurfaces) {
      const veil=shot.contextFade,earlier=shots[i-1]?.contextFade;
      const contrast=veil?.parts.includes(spec.id) ? mix(1,veil.keep,ramp(fraction,veil.from,veil.to)) :
        earlier?.parts.includes(spec.id) ? mix(earlier.keep,1,ramp(fraction*shot.seconds,0,.7)) : 1;
      const opacity=spec.pinGhost ? mix(1,.34,clear) : (spec.opacity ?? 1);
      alpha(mesh,contrast*opacity*exposure(times,time));
    }
    for (const {ink,spec,surfaces} of fragments) {
      const [from,to] = spec.trace || [1,2];
      const glow = ramp(time,from,to);
      const highlight = glow*(1-.5*ramp(time,to+.2,to+1.4))*(1-ramp(time,to+2.6,to+3.8));
      for (const line of ink) {
        line.visible = highlight>.005;
        line.geometry.setDrawRange(0,3*Math.floor(line.geometry.index.count*glow/3));
        line.material.opacity = .9*highlight;
      }
      for (const mesh of surfaces) {
        alpha(mesh,mix(1,.34,clear));
        mesh.material.userData.accent.value = highlight*(mesh.name.endsWith('-rim') ? .62 : .024);
      }
    }
    let info = {labels:shot.labels.slice(),tools:shot.tools || ''};
    const cue = shot.cues?.findLast(([at])=>fraction>=at);
    if (cue) info.tools = cue[1];
    for(const update of plates) info=update(shot,i,fraction) || info;
    if (heel) info=heel(shot,fraction,info);
    if (belt) {
      belt.update(time);
      const pin=anchors.update(shot,fraction);
      const bar=frame.update(shot,fraction);
      if (shot.stage==='pelvicPin') info=pin;
      if (shot.stage==='pelvicBar' || shot.stage==='pelvicLock') info=bar;
    }
    if(exam) info=exam.update(shot.stage,fraction) || info;
    if(pins) {
      const drive=shot.stage==='pin' || shot.stage==='trim';
      const feed=shot.stage==='wrap' || shot.stage==='tight';
      const p=pins.update(drive?shot.stage:i<pinFirst?'idle':i>finishTrim?'locked':'hold',fraction,shot);
      const w=band.update(feed?shot.stage:i<wrapping?'idle':'locked',fraction,shot);
      if(drive || feed) info=drive?p:w;
    }
    if (plate) {
      const priorPin=heel && shot.stage==='platePin';
      const phase = i<plateStart && !priorPin?'idle':i>plateEnd?'locked':shot.stage;
      // Keep a partially fitted plate and its temporary wire unchanged
      // during a separate soft fixation action between the screw rows.
      const live = phase==='release' ? plate.update('plate',1) :
        phase==='sutureTie' ? plate.update('plateHole',1,shots[i-1]) :
        plate.update(phase,heel && i>plateEnd+1 ? 1 : fraction,shot);
      if (priorPin || i>=plateStart && i<=plateEnd && phase!=='release' ||
        heel && shot.stage==='locked' && fraction<.38) info = live;
      else if (phase==='locked' && !shot.window && !ankle && !info.tools) info.tools=live.tools;
    }
    if (temporary) {
      const active=i===pinAt || i===pullAt;
      const phase=active ? shot.stage : i>pinAt && i<pullAt ? 'hold' : 'idle';
      const live=temporary.update(phase,fraction);
      if (active) info=live;
    }
    if (lever) info=lever.update(shot.stage==='lever',fraction) || info;
    if (suture) {
      const active=i===passAt || i===tensionAt || i===tieAt;
      const phase=active ? shot.stage : i<passAt ? 'idle' :
        i<tensionAt ? 'threaded' : i<tieAt ? 'hold' : 'locked';
      nodes.get(fx.suture.anchor).group.updateWorldMatrix(true,false);
      const live=suture.update(phase,fraction);
      if (active) info=live;
    }
    if (ankle) {
      const active = shot.stage==='mediaPin' || shot.stage==='mediaScrew';
      const phase = active ? shot.stage : i<ankleStart ? 'idle' : i>ankleEnd ? 'locked' : 'hold';
      const live = ankle.update(phase,fraction,shot.index);
      if (active) info=live;
    }
    if (elevation) {
      const phase = i>plateEnd?'locked':shot.stage;
      elevation.update(phase,fraction,shot,info);
    }
    for (const apply of clamps) apply(shot,fraction,info);
    if (traction) traction(shot.position?fraction:0);
    if (screws) {
      const phase = i<first ? 'idle' : i>last ? 'locked' : shot.stage;
      const live = screws.update(phase,fraction,shot.index);
      if (i>=first && i<=last) info = live;
      else if (phase==='locked' && !shot.window) info.tools = live.tools;
    }
    if (ream) {
      const phase = i<beginNail ? 'idle' : i>finishNail ? 'locked' : shot.stage;
      const drive = ream.update(phase,fraction);
      const device = nail.update(phase,fraction);
      if (phase==='nail') {
        info={...drive,labels:[...drive.labels,...device.labels]};
      } else if (phase==='locked') {
        if (!shot.window) info.tools=device.tools;
      } else if (phase!=='idle') info = drive.tools ? drive : device;
    }
    const site = shot.window && (shot.field ? fields.get(shot.field) : field);
    if (field) field.mount.visible = field===site;
    for (const s of fields.values()) s.mount.visible = s===site;
    if (shot.window) {
      if (!site) throw new Error('Missing exposure site for '+shot.title);
      info = site.update(shot.stage,fraction,lite);
      info.labels = info.labels.map(([title,p,side,row,,color])=>[title,p,side,row,'window-mount',color]);
      nodes.set('window-mount',{group:site.mount});
    }
    scene.updateMatrixWorld(true);
    for (const apply of cues) apply();
    for (const bed of beds) bed(time);
    scene.updateMatrixWorld(true);
    return {...info,time,field:site ? site.mount : null};
  }
  return {scene,pose,clock,nodes,fragments,field};
}

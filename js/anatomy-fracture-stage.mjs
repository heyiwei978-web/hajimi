import * as T from 'three';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {cameraFrame,navigation} from './anatomy-stage.mjs';
import {procedureSurfaces} from './anatomy-viewer.mjs';
import {reorder} from './anatomy-transport.mjs';
import {lights} from './anatomy-studio.mjs';
import {fractureRig} from './anatomy-fracture-rig.mjs';
import {fluoroscope} from './anatomy-fracture-film.mjs';
import {overlay} from './anatomy-fracture-labels.mjs';
import {ramp} from './anatomy-fracture-bone.mjs';

async function extraSurfaces(asset,ids,signal) {
  const response = await fetch(asset.url,{signal});
  if (!response.ok) throw new Error('Missing fracture source');
  let buffer = await response.arrayBuffer();
  if (new DataView(buffer).getUint16(0)===0x1f8b) {
    buffer = await new Response(new Blob([buffer]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
  }
  if (asset.glbBytes && buffer.byteLength!==asset.glbBytes) throw new Error('Invalid source length');
  if (asset.packed) buffer = reorder(new Uint8Array(buffer),true,asset.locality).buffer;
  const {scene} = await new GLTFLoader().parseAsync(buffer,'');
  signal.throwIfAborted();
  const parts = new Map();
  scene.updateMatrixWorld();
  scene.traverse(m=>{
    if (!m.isMesh || !ids.has(m.name)) return;
    const g = m.geometry.clone().applyMatrix4(m.matrixWorld).scale(1000,1000,1000);
    if (!g.attributes.normal) g.computeVertexNormals();
    parts.set(m.name,g);
  });
  if (parts.size!==ids.size) throw new Error('Missing fracture geometry');
  return parts;
}

async function surfaces(board,leg,signal,progress) {
  const {parts,dataset} = board.fx;
  if (dataset==='BP3D4') {
    const source = JSON.parse(document.getElementById('anatomyData').content.textContent).models.body.bone;
    progress(0,1);
    const models = await extraSurfaces(source,new Set(parts),signal);
    progress(1,1);
    return models;
  }
  if (dataset!=='UM') throw new Error('Unknown fracture dataset');
  const base = new Set(parts);
  if (board.fx.correctSupport) {
    // Here the support file contains tendons corrected by the contact
    // overlay. Load them through the fitted atlas path. Only the unmodified
    // outer skin for the fluoroscope can use the raw GLB reader.
    if (!base.delete('SKFT')) throw new Error('Missing foot envelope');
    const result=await procedureSurfaces({...leg,skin:leg.support},base,signal,(n,total)=>progress(n,total+1));
    const skin=await extraSurfaces(leg.skin,new Set(['SKFT']),signal);
    result.set('SKFT',skin.get('SKFT'));
    progress(6,6);
    return result;
  }
  const extra = new Set(board.fx.support || []);
  for (const id of extra) base.delete(id);
  const result = await procedureSurfaces(leg,base,signal,(n,total)=>progress(n,total+(extra.size?1:0)));
  if (extra.size) {
    const more = await extraSurfaces(leg.support,extra,signal);
    more.forEach((g,id)=>result.set(id,g));
    progress(6,6);
  }
  return result;
}

const rad = Math.PI/180;
const basis = new T.Quaternion();
function setCamera(camera,frame,anchor,view,ratio,pan) {
  const [x,y,z,vertical,horizontal,azimuth,elevation] = frame;
  const {yaw,pitch,scale} = view(azimuth,elevation);
  const intended = Math.max(vertical,horizontal/ratio);
  const span = (anchor ? Math.min(intended,anchor.userData.viewSpan/Math.max(1,ratio)) : intended)/scale;
  const focus = new T.Vector3(x,y,z);
  camera.top = span*.5;
  camera.bottom = -span*.5;
  camera.left = (pan-.5)*span*ratio;
  camera.right = (pan+.5)*span*ratio;
  camera.updateProjectionMatrix();
  camera.position.setFromSphericalCoords(1600,(90-pitch)*rad,yaw*rad).add(focus);
  camera.up.set(0,1,0);
  camera.lookAt(focus);
  if (anchor) {
    camera.position.applyMatrix4(anchor.matrixWorld);
    camera.quaternion.premultiply(anchor.getWorldQuaternion(basis));
  }
  camera.updateMatrixWorld();
}

function switchSite(a,b) {
  return Boolean(a?.window)!==Boolean(b?.window) || a?.field!==b?.field;
}

// Follow a working tip, never an instantaneous switch of tools. The
// envelope uses the absolute shot clock so a seek has the same framing.
function trackingWeight(shots,current,t) {
  if (current.stage==='plateHole') {
    // The gauge is held off the plate along the screw axis. Ease back
    // to the authored view before each change of the tracked point.
    // The last hole starts with a temporary wire for .08 of the shot.
    // Hold the central framing through measurement for either timing.
    return ramp(t,.08,.2)*(1-ramp(t,.27,.42)+ramp(t,.65,.8));
  }
  // The proximal guide changes to a drill, while the distal view
  // changes from a sightline to a moving wire. Avoid following the
  // new instrument until it is on the same side of the guide.
  if (current.stage==='proximalWire') {
    return ramp(t,.1,.24)*ramp(Math.abs(t-.54),.018,.133);
  }
  if (current.stage==='proximalLock') return 1-ramp(t,.75,.89);
  if (current.stage==='distalWire' && current.region==='circle') {
    return ramp(Math.abs(t-.38),.024,.16);
  }
  if (current.stage==='drill' && current.index==='all') {
    // Three guide channels. Release the lens before extraction and pick
    // up the next axis only after the drill has approached the cortex.
    const u=t*3-Math.min(2,Math.floor(t*3));
    return ramp(u,.18,.4)*(1-ramp(u,.63,.85));
  }
  if (current.window && (current.stage==='closeSkin' || current.stage==='closeDeep') &&
      shots.some(s=>s.stage==='drill' && s.index==='all')) {
    // The three-port field changes the active suture twice. Fascia uses
    // the middle part of the shot, skin uses the whole interval.
    const u=current.stage==='closeSkin' ? t : (t-.2)/.65;
    return ramp(Math.min(Math.abs(u-.36),Math.abs(u-.64)),.032,.125);
  }
  return 1;
}

export function shotFrame(shots,i,t,info) {
  const current = shots[i], prev = shots[i-1];
  // Opposite windows have different world bases, but the lens and its
  // scale remain continuous in local coordinates throughout the wipe.
  const local = Boolean(current.window)!==Boolean(prev?.window);
  let frame = local ? cameraFrame([current],0,t) : cameraFrame(shots,i,t);
  if (i===0 && current.overview) {
    // A short establishing view of the entire bone, then an eased push
    // into the fracture before the separation animation starts.
    const {from,hold,zoom} = current.overview;
    const age = t*current.seconds;
    const course = hold+zoom;
    if (age<hold) {
      frame = from.slice();
      frame[5]-=1-ramp(age,0,hold);
    } else if (age<course) {
      frame = cameraFrame([{camera:from,to:current.camera,seconds:zoom}],0,(age-hold)/zoom);
    } else {
      const duration = current.seconds-course;
      frame = cameraFrame([{...current,seconds:duration}],0,(age-course)/duration);
    }
  }
  if (info.focus && current.follow) {
    // Keep arrival and departure transforms identical to the authored
    // endpoints. The camera never chases a withdrawing tool off screen.
    const action = current.follow*ramp(t,.05,.3)*(1-ramp(t,.72,1))*trackingWeight(shots,current,t);
    for (let k=0;k<3;k++) frame[k]+=(info.focus[k]-frame[k])*action;
  }
  if (current.travel) {
    // Leave room above the plate for the gauge and the entering driver.
    // The shot clock stays continuous through exchanges of instruments.
    const {times:[a,b,c,d],delta}=current.travel;
    const blend=ramp(t,a,b)*(1-ramp(t,c,d));
    for(let j=0;j<delta.length;j++) frame[j]+=blend*delta[j];
  }
  return frame;
}

export async function createStage(board,model,canvas,svg,signal,ui) {
  const renderer = new T.WebGLRenderer({canvas,alpha:true,antialias:true,powerPreference:'high-performance'});
  const sources = await surfaces(board,model,signal,ui.progress);
  const rig = fractureRig(board,sources);
  const {scene,nodes} = rig;
  const camera = new T.OrthographicCamera(-1,1,1,-1,1,4800);
  scene.add(camera);
  const shadows = lights(renderer,camera);
  renderer.shadowMap.type = T.PCFSoftShadowMap;
  const mark = overlay(svg,nodes);
  const outlines = (board.fx.projections.tissues || []).map(({source,parent,regions})=>({
    geometry:sources.get(source),driver:nodes.get(parent).group,source,regions
  }));
  const screen = fluoroscope(renderer,scene,board.fx.projections,outlines);
  const {shots} = board;
  let queued;
  const view = navigation(canvas,ui.reset,()=>{
    if (!queued) queued = requestAnimationFrame(()=>{queued=null;ui.refresh();});
  });
  let width, height, resolution, previous = 0, slow = 0;
  let tier = navigator.hardwareConcurrency<=4 || canvas.clientWidth<560 ? 1 : 0;
  shadows(!tier);
  const manual = (a,b)=>({yaw:a,pitch:b,scale:1});
  // Compile before starting the story clock. Otherwise Chrome can stall
  // on the first incision when all the tissue shaders enter together.
  ui.progress(0,1,'正在准备分层材质与器械');
  await renderer.compileAsync(scene,camera);
  signal.throwIfAborted();
  renderer.setSize(2,2,false);
  const prepared = new Set();
  for (const shot of shots) {
    const kind = shot.window ? 'detail' : shot.stage;
    if (prepared.has(kind)) continue;
    prepared.add(kind);
    const info = rig.pose(shot,.51);
    setCamera(camera,shot.camera,info.field,manual,1,0);
    renderer.render(scene,camera);
  }
  renderer.clear();
  signal.throwIfAborted();
  ui.progress(1,1,'正在准备分层材质与器械');
  function draw(shot,fraction,playing) {
    const w = canvas.clientWidth, h = canvas.clientHeight;
    if (!w || !h) return;
    const now = performance.now();
    if (playing && previous && tier<3) {
      slow = now-previous>34 ? slow+1 : Math.max(0,slow-1);
      if (slow>5) {
        shadows(false);
        tier++;
        slow=0;
      }
    }
    previous=playing?now:0;
    const dpr = Math.min(devicePixelRatio,[1.6,1.22,.94,.74][playing?tier:Math.min(tier,1)]);
    if (width!==w || height!==h || dpr!==resolution) {
      width=w;
      height=h;
      resolution=dpr;
      renderer.setPixelRatio(dpr);
      renderer.setSize(w,h,false);
    }
    const i = shots.indexOf(shot);
    const prev = shots[i-1];
    const age = fraction*shot.seconds;
    const transition = .68;
    // Selecting a shot or dragging its timeline should reveal the target
    // view immediately. Reserve the moving detail frame for playback.
    const wipe = playing && prev && switchSite(prev,shot) && age<transition;
    if (wipe) {
      const prior = rig.pose(prev,1,playing && tier>1);
      const close = ramp(age,0,transition);
      const outgoing = prev.to.slice();
      outgoing[3] *= 1-.14*close;
      outgoing[4] *= 1-.14*close;
      setCamera(camera,outgoing,prior.field,manual,w/h,prev.position?.06:0);
      renderer.render(scene,camera);
      renderer.setScissorTest(true);
      const a = (1-close)*.5;
      renderer.setScissor(w*a,h*a,w*close,h*close);
    }
    const info = rig.pose(shot,fraction,playing && tier>1);
    const frame = shotFrame(shots,i,fraction,info);
    if (wipe) {
      const widen = 1+.18*(1-ramp(age,0,transition));
      frame[3] *= widen;
      frame[4] *= widen;
    }
    const bias = s=>s?.projection ? (w<560?.132:.113) : s?.position ? .06 : 0;
    const old = switchSite(prev,shot) ? 0 : bias(prev);
    const pan = old+(bias(shot)-old)*ramp(age,0,.85);
    setCamera(camera,frame,info.field,view,w/h,pan);
    renderer.render(scene,camera);
    if (wipe) renderer.setScissorTest(false);
    const same = other=>other?.projection===shot.projection && other?.region===shot.region;
    const enter = same(prev) ? 1 : ramp(age,.18,.6);
    const leave = same(shots[i+1]) ? 1 : 1-ramp(age,shot.seconds-.24,shot.seconds);
    const level = enter*leave;
    const plates = screen(shot.projection,level,w,h,shot.region,fraction);
    const fade = playing ? ramp(age,wipe?.51:.05,wipe?.81:.34)*
      (i===shots.length-1?1:1-ramp(age,shot.seconds-.16,shot.seconds)) : 1;
    mark(shot,info,camera,w,h,plates,level,fade,board,age);
    if (ui.tools.textContent!==info.tools) ui.tools.textContent=info.tools;
    canvas.dataset.frame = shot.title;
  }
  return {draw};
}

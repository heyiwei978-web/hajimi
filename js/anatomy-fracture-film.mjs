import * as T from 'three';
import {ramp, unit, vector} from './anatomy-fracture-bone.mjs';

export function projectionAxis(view,fraction) {
  const end=unit(view.axis);
  if (!view.approach) return end;
  return unit(view.approach).lerp(end,ramp(fraction,...view.align)).normalize();
}

// These are orthographic projections, not simulated clinical measurements.
// Every instrument and fragment reuses the geometry and world transform of
// the current main pass, including intermediate rotations and withdrawals.
export function projectionSet(root,outlines=[]) {
  const scene = new T.Scene();
  const proxy = new Map();
  const materials = new Map();
  function material(key) {
    if (materials.has(key)) return materials.get(key);
    const weights = {bone:[.052,.214],metal:[.39,.48],soft:[.011,.025]};
    const m = new T.ShaderMaterial({
      uniforms:{density:{value:new T.Vector2(...weights[key])}},
      side:T.DoubleSide,depthTest:false,depthWrite:false,transparent:true,blending:T.AdditiveBlending,
      vertexShader:`
        varying vec3 facing;
        void main() {
          facing = normalMatrix * normal;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.);
        }`,
      fragmentShader:`
        varying vec3 facing;
        uniform vec2 density;
        void main() {
          float tangent = 1.-abs(normalize(facing).z);
          float signal = density.x+density.y*pow(tangent,1.8);
          gl_FragColor = vec4(vec3(signal),1.);
        }`
    });
    m.forceSinglePass = true;
    materials.set(key,m);
    return m;
  }
  const soft = outlines.map(({geometry,driver,source,regions})=>{
    if (!geometry || !driver) throw new Error('Missing projection outline '+source);
    const mesh = new T.Mesh(geometry,material('soft'));
    mesh.name = source;
    mesh.matrixAutoUpdate = false;
    scene.add(mesh);
    return {mesh,driver,regions};
  });
  function sync(region) {
    for (const {mesh,driver,regions} of soft) {
      mesh.visible = !regions || regions.includes(region);
      mesh.matrix.copy(driver.matrixWorld);
      mesh.matrixWorldNeedsUpdate = true;
    }
    for (const copy of proxy.values()) copy.visible = false;
    root.traverseVisible(original=>{
      if (!original.isMesh || !original.userData.xray) return;
      let copy = proxy.get(original);
      if (!copy) {
        const kind = original.userData.xray==='soft' ? 'soft' :
          ['implant','instrument'].includes(original.userData.role) ? 'metal' : 'bone';
        copy = new T.Mesh(original.geometry,material(kind));
        copy.matrixAutoUpdate = false;
        copy.frustumCulled = false;
        copy.name = original.name;
        scene.add(copy);
        proxy.set(original,copy);
      }
      copy.visible = true;
      copy.matrix.copy(original.matrixWorld);
      copy.matrixWorld.copy(original.matrixWorld);
      copy.matrixWorldNeedsUpdate = true;
    });
  }
  return {scene,sync,proxy};
}

// Reproject the designated landmarks through the film's actual camera.
// The line normal is derived in film space. Do not infer or display an
// angle from an uncalibrated teaching surface.
export function filmLandmarks(camera,guide,diameter) {
  if (!guide) return;
  const project=xyz=>{
    const p=vector(xyz).project(camera);
    return new T.Vector2(p.x*diameter/2,-p.y*diameter/2);
  };
  const [a,b]=guide.axis.map(project);
  const [p,q]=guide.rim.map(project);
  const d=b.clone().sub(a);
  if (d.length()<1 || p.distanceTo(q)<1) return;
  d.normalize();
  const n=new T.Vector2(-d.y,d.x);
  if (n.dot(q.clone().sub(p))<0) n.negate();
  const line=(x,y)=>[x.toArray(),y.toArray()];
  const through=a.clone().addScaledVector(d,q.clone().sub(a).dot(d));
  return [
    line(a,through.clone().addScaledVector(d,diameter*.04)),
    line(q.clone().addScaledVector(n,-p.distanceTo(q)-diameter*.06),q.clone().addScaledVector(n,diameter*.06)),
    line(q,p)
  ];
}

export function fluoroscope(renderer,scene,spec,outlines) {
  const {scene:plate,sync} = projectionSet(scene,outlines);
  const size = 384;
  const target = new T.WebGLRenderTarget(size,size,{depthBuffer:false,stencilBuffer:false});
  const output = new T.Scene();
  const camera = new T.OrthographicCamera(-1,1,1,-1,1,4800);
  const screen = new T.OrthographicCamera(-1,1,1,-1,.1,10);
  screen.position.z = 1;
  const film = new T.ShaderMaterial({
    uniforms:{plate:{value:target.texture},amount:{value:1}},
    transparent:true,depthTest:false,depthWrite:false,
    vertexShader:`
      varying vec2 coord;
      void main() {
        coord = uv;
        gl_Position = vec4(position.xy,0.,1.);
      }`,
    fragmentShader:`
      varying vec2 coord;
      uniform sampler2D plate;
      uniform float amount;
      float grain(vec2 p) { return fract(52.982*fract(dot(p,vec2(.06711056,.00583715)))); }
      void main() {
        float r = length(coord-.5)*2.;
        if (r>1.) discard;
        vec2 stepUV = vec2(.0024,0.);
        float v = texture2D(plate,coord).r*.66;
        v += .085*(texture2D(plate,coord+stepUV.xy).r+texture2D(plate,coord-stepUV.xy).r
                   +texture2D(plate,coord+stepUV.yx).r+texture2D(plate,coord-stepUV.yx).r);
        float field = .127+.834*(1.-exp(-2.64*v))+.09*(1.-r*r);
        field += .046*(grain(gl_FragCoord.xy)-.5);
        vec3 tone = vec3(.948,.991,1.)*field;
        tone *= 1.-.75*smoothstep(.899,.97,r);
        tone += vec3(.56,.68,.73)*(smoothstep(.973,.98,r)-smoothstep(.986,.994,r));
        gl_FragColor = vec4(tone,amount*(1.-smoothstep(.99,1.,r)));
      }`
  });
  output.add(new T.Mesh(new T.PlaneGeometry(2,2),film));
  return (mode,alpha,w,h,region,fraction=1)=>{
    if (!mode || alpha<=.001) return [];
    sync(region);
    const area = region ? spec.regions[region] : spec;
    const focus = vector(area.focus);
    const positions = area.views || spec.views;
    const views = mode==='pair' ? positions.slice(0,2) : [positions[mode==='lateral'?1:mode==='axial'?2:0]];
    const count = views.length;
    const diameter = Math.round(Math.min(w*(w<560?.332:.286),(h-32-(count-1)*9)/count));
    const x = Math.round(w-diameter-Math.max(8,w*.018));
    const top = count===2 ? (h-diameter*2-9)*.5 : Math.min(67,h*.105);
    const badges = [];
    const auto = renderer.autoClear;
    renderer.autoClear = false;
    film.uniforms.amount.value = alpha;
    for (const [i,view] of views.entries()) {
      const span = (view.span || area.span)/2;
      Object.assign(camera,{left:-span,right:span,bottom:-span,top:span});
      camera.position.copy(projectionAxis(view,fraction)).multiplyScalar(1600).add(focus);
      camera.up.copy(unit(view.up || [0,1,0]));
      camera.lookAt(focus);
      camera.updateProjectionMatrix();
      camera.updateMatrixWorld();
      renderer.setRenderTarget(target);
      renderer.clear();
      renderer.render(plate,camera);
      renderer.setRenderTarget(null);
      const y = Math.round(top+i*(diameter+9));
      renderer.setViewport(x,h-y-diameter,diameter,diameter);
      renderer.render(output,screen);
      const title = view.align && fraction<view.align[1] ? '调整投照' : view.title;
      const marks=filmLandmarks(camera,view.guide,diameter);
      badges.push({title,x,y,diameter,marks,fraction});
    }
    renderer.setViewport(0,0,w,h);
    renderer.autoClear = auto;
    return badges;
  };
}

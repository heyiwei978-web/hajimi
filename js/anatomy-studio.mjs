import * as T from 'three';
import {appearance, setFinish} from './anatomy-materials.mjs';

// Reuse the atlas' mip-mapped strand / grain tile and each UM muscle's
// individual teaching course. Section geometry is already in scene mm.
const channel = {bone:1, cut:2, red:3, muscle:3, rose:3, tissue:3, cup:4, capsule:5, cartilage:5};
const vary = 'varying vec3 mm; varying float cavity;\n';
const detail = `
  #include <normal_fragment_maps>
  vec2 uv = mm.xy + mm.z*vec2(.36, -.49);
  float bed = bedDepth * (1.-smoothstep(23.,28.,distance(mm, hipCenter)));
  if (kind == 3.) {
    vec3 u = normalize(cross(course.xyz, vec3(0.,0.,1.)));
    vec3 v = cross(course.xyz, u);
    float t = dot(mm-midpoint, course.xyz);
    vec2 f = vec2(dot(mm,u), dot(mm,v));
    f += .34*sin(.068*t + .15*f) + .09*sin(.23*t-.1*f);
    f *= 1. + course.w*clamp(t/190., -1., 1.);
    vec3 n = inverseTransformDirection(normal, viewMatrix);
    float w = smoothstep(.35,.91,abs(dot(u,n)));
    vec2 strands = mix(texture2D(grain, vec2(f.x/72.,t/105.)).rg,
                       texture2D(grain, vec2(f.y/74.,t/132.)).rg, w)-.5;
    float ridge = dot(strands,vec2(.66,.39));
    diffuseColor.rgb *= 1. + ridge;
    roughnessFactor = .49 - .15*ridge;
    normal = normalize(normal+.1*ridge*normalize(normalMatrixBasis));
  } else if (kind == 1. || kind == 2. || kind == 4.) {
    vec2 grit = texture2D(grain, uv/212.).ba-.5;
    float spot = texture2D(grain, uv/1240.).a-.5;
    float porous = max(bed, kind == 2. ? 1. : 0.);
    diffuseColor.rgb = mix(diffuseColor.rgb,vec3(.44,.21,.092),bed*.89);
    float pits = smoothstep(.02,.34,grit.y+.3*spot);
    diffuseColor.rgb *= (1. + .08*grit.x + .14*spot) * (1.+porous*(.11+.27*grit.x-.42*pits));
    roughnessFactor = clamp(roughnessFactor + .18*grit.y+.05*spot,.3,.94);
    normal = normalize(normal + vec3(grit,0.)*(.038+.125*porous+(kind == 4. ? .15 : 0.)));
  } else if (kind == 5.) {
    diffuseColor.rgb *= .94+.4*pow(1.-abs(normal.z),2.);
  }
`;

// Analytic soft boxes in view space. Spread the rectangular reflections
// as roughness increases instead of shipping a photographic HDR environment.
const studio = `
  if (metalnessFactor > .1 || polished > .5) {
    vec3 r = reflect(vec3(0.,0.,-1.),normal);
    float blur = roughnessFactor*roughnessFactor;
    float left = 1.-smoothstep(.04,.125+blur,abs(r.x+.48-.13*r.y));
    float right = 1.-smoothstep(.025,.09+blur,abs(r.x-.61+.22*r.y));
    float band = 1.-smoothstep(.035,.145+blur,abs(r.y-.66-.17*r.x));
    vec3 panel = vec3(.115,.148,.19) + vec3(.19,.21,.24)*smoothstep(-.6,.9,r.y);
    panel += (vec3(.86,.87,.81)*left + vec3(.71,.87,1.)*right + .69*band) * (1.-.85*blur);
    outgoingLight += panel * (metalnessFactor*diffuseColor.rgb + vec3(.13*polished));
  }
  outgoingLight *= 1.-.42*cavity;
  if (kind == 3.) outgoingLight *= .66+.34*smoothstep(0.,.46,abs(normal.z));
  outgoingLight += accent * vec3(.32,.23,.12) * (.22 + pow(1.-abs(normal.z),1.8));
  outgoingLight /= 1. + max(vec3(0.), outgoingLight-.58)*.83;
  #include <opaque_fragment>
`;

export function finish(m, g, spec, center) {
  const kind = channel[spec.finish] || 0;
  const input = appearance({name:spec.source || '', geometry:g}, 'muscle');
  setFinish(input, true, false);
  const info = m.userData;
  info.accent = {value:0};
  info.bed = {value:0};
  m.forceSinglePass = true;
  if (spec.finish === 'capsule' && spec.clip) m.side = T.FrontSide;
  m.defaultAttributeValues = {occlusion:[0]};
  m.customProgramCacheKey = () => 'procedure-studio';
  m.onBeforeCompile = shader => {
    Object.assign(shader.uniforms, {
      course: input.course, grain: input.surfaceTile, accent: info.accent, bedDepth: info.bed,
      midpoint: {value:g.boundingBox.getCenter(new T.Vector3())}, hipCenter: {value:center},
      kind: {value:kind}, polished: {value:Number(spec.finish === 'ball')}
    });
    shader.vertexShader = vary + 'attribute float occlusion; varying vec3 normalMatrixBasis;\n'
      + shader.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
        mm = position; cavity = occlusion; normalMatrixBasis = normalMatrix*vec3(1.,0.,0.);`);
    shader.fragmentShader = vary + `
      varying vec3 normalMatrixBasis;
      uniform float kind, polished, accent, bedDepth;
      uniform sampler2D grain;
      uniform vec4 course;
      uniform vec3 midpoint, hipCenter;
    ` + shader.fragmentShader.replace('#include <normal_fragment_maps>', detail)
      .replace('#include <opaque_fragment>', studio);
  };
}

export function lights(renderer, camera) {
  camera.add(new T.HemisphereLight(0xfff7ef, 0x8fa1b8, 1.2));
  function lamp(color, power, x, y, z) {
    const light = new T.DirectionalLight(color, power);
    camera.add(light, light.target);
    light.target.position.set(0,0,-1600);
    light.position.set(x,y,z-1600);
    return light;
  }
  const key = lamp(0xfff3e4, 2.02, -320,395,442);
  lamp(0xb7ddff, 2.16, 500,200,-630);
  lamp(0xd1e4ff, .63, 420,-260,550);
  key.shadow.mapSize.set(512,512);
  Object.assign(key.shadow.camera, {left:-161,right:161,top:161,bottom:-161,near:280,far:1000});
  key.shadow.camera.updateProjectionMatrix();
  key.shadow.normalBias = .65;
  key.shadow.bias = -.00045;
  key.shadow.intensity = .43;
  key.shadow.radius = 2;
  renderer.shadowMap.type = T.PCFShadowMap;
  return enabled => { renderer.shadowMap.enabled = key.castShadow = enabled; };
}

// On slow frames evaluate the key, fill and rim at vertices. Keep the
// same vertices, masks, section planes and instrument poses. No displacement
// or screen-space approximation of the cut. Paused views always use PBR.
export function motionFinish(source, spec, geometry, center) {
  const muscle = channel[spec.finish] === 3;
  const m = new T.MeshBasicMaterial({side:muscle ? T.FrontSide : source.side, vertexColors:source.vertexColors});
  m.color = source.color;
  m.clippingPlanes = source.clippingPlanes;
  m.forceSinglePass = true;
  m.defaultAttributeValues = {occlusion:[0]};
  const light = {value:0};
  const config = appearance({name:spec.source || '',geometry},'muscle');
  setFinish(config,true,true);
  m.customProgramCacheKey = () => 'motion-' + muscle;
  m.onBeforeCompile = shader => {
    Object.assign(shader.uniforms, {
      light, metal:{value:source.metalness}, gloss:{value:1-source.roughness}, axis:config.course,
      bed:source.userData.bed, hip:{value:center}, grain:config.surfaceTile
    });
    const vary = 'varying vec3 keyLight, softBox; varying vec2 thread;\n';
    shader.vertexShader = vary + `
      attribute float occlusion;
      uniform float metal, gloss, light, bed;
      uniform vec3 hip;
      uniform vec4 axis;
    ` + shader.vertexShader.replace('#include <begin_vertex>', `
      #include <begin_vertex>
      vec3 n = normalize(normalMatrix*normal);
      if (n.z < 0.) n = -n;
      float primary = max(0., dot(n,vec3(-.48,.55,.68)));
      float edge = max(0.,dot(n,vec3(.68,.27,-.68)));
      float fill = max(0.,dot(n,vec3(.6,-.4,.69)));
      float ambient = .28+.085*n.y;
      float gain = ambient+.66*primary+.19*fill+.48*edge;
      keyLight = vec3(gain+light)*(1.-.39*occlusion);
      keyLight *= mix(vec3(1.),vec3(.62,.39,.26),bed*(1.-smoothstep(21.,28.,distance(position,hip))));
      vec3 r = reflect(vec3(0.,0.,-1.),n);
      float strip = 1.-smoothstep(.05,.31,abs(abs(r.x)-.52));
      softBox = vec3(.75,.89,1.)*(metal*gloss*(.06+.36*strip)+.12*gloss*pow(primary,12.));
      thread = vec2(dot(position,normalize(cross(axis.xyz,vec3(0.,0.,1.))))/72.,dot(position,axis.xyz)/115.);
    `);
    shader.fragmentShader = vary + 'uniform sampler2D grain;\n'
      + shader.fragmentShader.replace('#include <opaque_fragment>', `
        outgoingLight = outgoingLight*keyLight + softBox;
        ${muscle ? 'outgoingLight *= .76 + .48*texture2D(grain,thread).g;' : ''}
        #include <opaque_fragment>
      `);
  };
  return () => {
    light.value = source.emissiveIntensity+.33*source.userData.accent.value;
    m.opacity = source.opacity;
    if (m.transparent !== source.transparent) {
      m.transparent = source.transparent;
      m.depthWrite = source.depthWrite;
      m.needsUpdate = true;
    }
    return m;
  };
}

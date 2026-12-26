import {DataTexture, LinearFilter, LinearMipmapLinearFilter, RepeatWrapping, Vector3, Vector4} from 'three';

// Teaching appearance only. Axes in each source's own XYZ frame indicate
// gross courses, not measured fascicles. See docs/anatomy-visual/README.md.
// [course, convergence].
const courses = {
  // Left MRI. X points laterally. Medialis and lateralis converge toward
  // the extensor apparatus. The lateral scan stops short of the tendon.
  SPL12: [[-.42,-1,.64], .16], SPL13: [[.92,-1,.42], .23],
  SPL15: [[.25,-1,-.14], .13],
  SPL16: [[-.20,-1,-.04], .18],
  SPL17: [[-.17,-1,-.11], .1],
  SPL18: [[-.16,-1,-.04], .07],
  SPL19: [[-.06,-1,0], .04],
  SPL20: [[-.16,-1,-.09], -.14], SPL21: [[.13,-1,-.18], -.11],
  SPL22: [[-.72,-1,.44], -.19],
  SPL23: [[-.27,-1,.14], .08],
  SPL24: [[-.22,-1,.17], .05], SPL25: [[-.14,-1,-.17], -.04], SPL26: [[.04,-1,-.37], -.05],
  SPL35: [[.17,-1,-.42], .06], SPL41: [[-.19,-1,-.09], .08],
  SPL42: [[.19,-1,.02], .08], SPL43: [[.016,-1,.07], .04],
  SPL44: [[-.35,-1,-.5], .07], SPL46: [[-.21,-1,.36], .05],
  SPL47: [[-.21,-1,-.04], .04], SPL48: [[-.025,-1,.09], .02],
  SPL31: [[-.09,-1,.48], -.08], SPL32: [[.32,-1,-.75], .08],
  SPL33: [[.32,-1,-.28], .02], SPL34: [[.34,-1,.15], -.04],
  // Added teaching surfaces. Multi-directional sheets and guides have
  // no unique course and use a weaker, non-directional response instead.
  EDQT: [[-.08,-1,.16], .06], EDVI: [[-.08,-1,.42], .14],
  EDAG: [[-.06,-1,.25], -.05], EDPL: [[-.21,-1,-.25], .09],
  EDIT: [[.016,-1,.07], .04], EDSM: [[.15,-1,.29], -.08], EDST: [[.84,-1,.45], -.03],
  EDOP: [[-1,-.84,.22], -.04], EDMC: [[.34,-1,.15], -.04],
  EDMD: [[.28,-1,.07], -.06], EDPO: [[.18,-1,-.46], -.05],
  // Independent right limb. X points medially. No left/right mirroring.
  UM9: [[-.13,-1,.41], -.06], UM10: [[-.12,-1,-.63], .05],
  UM11: [[-.28,-1,-.39], .03], UM12: [[-.32,-1, .08], -.04],
  UM13: [[-.02,-1,-.55], .06], UM14: [[.02,-1,.02], .08],
  UM15: [[-.11,-1,-.04], .11], UM16: [[-.08,-1,.01], .14],
  UM17: [[-.04,-1,.08], .18],
  UM18: [[-.07,-1,.12], .20],
  UM19: [[.32,-1,.27], .21],
  UM20: [[-.43,-1,.19], .24],
  UM21: [[-.16,-1,.13], .28], UM22: [[-.16,-1,-.09], .06],
  UM23: [[.25,-1,-.11], .03], UM24: [[-.16,-1,.11], .14],
  UM25: [[-.07,-1,-.03], .09], UM26: [[.03,-1,-.16], .18],
  UM27: [[.13,-1,-.11], .19], UM28: [[.41,-1,.21], -.16],
  UM29: [[.08,-1,-.07], .12], UM30: [[.11,-1,.04], .15],
  UM31: [[.09,-1,-.12], .11], UM32: [[.04,-1,-.04], .09]
};

// Representative ends of the near-contact strip of each muscle and
// its labelled tendon (rounded mm), plus an artistic blend radius.
// Proximity never implies a precise insertion. No bridge over a gap.
const blends = {
  SPL13: [-4,46,42,1,58,38,12],
  SPL15: [46,-19,-39,34,55,-37,8],
  SPL16: [-26,-32,-26,-29,-1,-37,8],
  SPL17: [-19,38,-45,-12,58,-42,4],
  SPL18: [-40,29,-23,-39,57,-24,4],
  SPL19: [-19,-43,2,-31,-32,-3,8],
  SPL22: [26,-34,-39,17,-22,-38,8],
  EDVI: [27,57,28,13,54,33,6],
  SPL23: [44,-41,-48,25,-56,-37,5],
  UM17: [-60,-204,32,-65,-204,32,15],
  UM18: [-52,-263,19,-63,-206,27,12],
  UM19: [-67,-206,29,-71,-246,21,17],
  UM20: [-51,-268,24,-59,-212,31,18]
};

// Medial turn of the pes anserinus and the long sartorius. XY offsets
// here act on model XZ, not screen coordinates. Last two entries are Y
// limits of the transition, estimated from transverse sections in mm.
const curves = {
  SPL19: [24, 17, 9,-44], SPL47: [24,31,16,-59],
  SPL48: [21,17,6,-46], UM23: [-55,-45,-45,-333]
};

const finishes = {
  bone: 1, muscle: 2, tendon: 3, ligament: 4, cartilage: 5, meniscus: 5,
  membrane: 6, retinaculum: 6, synovium: 6, bursa: 6, pad: 7, nerve: 8, vessel: 8
};

// A single original repeating tile. R and G vary across strands at two
// scales, B and A are independent grains. GPU mip levels integrate the
// bands as they recede. No photo, texture download or anatomical UV data.
let tile;
function pattern() {
  if (tile) return tile;
  const size = 512;
  const bytes = new Uint8Array(size * size * 4);
  let seed = 4621;
  const random = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
  function field(n) {
    const a = Array.from({length: n}, random);
    return x => {
      const p = n * (x / size + 2), i = Math.floor(p);
      const t = p - i;
      return a[i % n] + (a[(i + 1) % n] - a[i % n]) * t*t*(3-2*t);
    };
  }
  const wide = field(43), fine = field(161), hair = field(345);
  const bend = field(5), glint = field(17);
  for (let y = 0; y < size; ++y) {
    const offset = (bend(y) - .5) * 3;
    for (let x = 0; x < size; ++x) {
      const p = x + offset, i = (y * size + x) * 4;
      bytes[i] = 255 * (.75 * fine(p) + .25 * hair(p + glint(y)));
      bytes[i + 1] = 255 * wide(p);
      bytes[i + 2] = 256 * random();
      bytes[i + 3] = 256 * random();
    }
  }
  tile = new DataTexture(bytes, size, size);
  tile.wrapS = tile.wrapT = RepeatWrapping;
  tile.minFilter = LinearMipmapLinearFilter;
  tile.magFilter = LinearFilter;
  tile.generateMipmaps = true;
  tile.needsUpdate = true;
  return tile;
}

export function appearance(mesh, layer) {
  const id = mesh.name;
  const [direction, fan = 0] = courses[id] || [];
  const [x, y, z, u, v, w, radius] = blends[id] || [0,0,0,0,0,0,0];
  const axis = new Vector3(...(direction || [0,-1,0])).normalize();
  const kind = id.startsWith('GD') ? 0 : ['SPL35','UM13'].includes(id) ? 3 : finishes[layer] || 0;
  const geometry = mesh.geometry;
  if (!geometry.boundingBox) geometry.computeBoundingBox();
  const center = geometry.boundingBox.getCenter(new Vector3()).multiplyScalar(1000);
  const span = Math.max(27, geometry.boundingBox.getSize(new Vector3()).y * 500);
  return {
    finish: {value: 0},
    atlasKind: {value: !direction && [2,3,4].includes(kind) ? 6 : kind},
    midPoint: {value: new Vector4(center.x, center.y, center.z, span)},
    arc: {value: new Vector4(...(curves[id] || [0,0,1,0]))},
    course: {value: new Vector4(axis.x, axis.y, axis.z, fan)},
    junction: {value: new Vector4(x, y, z, radius)},
    track: {value: new Vector3(u - x, v - y, w - z)},
    surfaceTile: {value: null}
  };
}

export function setFinish(uniforms, enabled, lite) {
  uniforms.finish.value = enabled ? (lite ? 1 : 2) : 0;
  if (enabled) uniforms.surfaceTile.value = pattern();
}

export const declarations = `
  uniform sampler2D surfaceTile;
  uniform float finish, atlasKind;
  uniform vec3 track;
  uniform vec4 course, junction, midPoint, arc;
  // The geometry has no UV seam. Blend projections in object space.
  vec2 stipple(vec3 p, vec3 n) {
    vec3 a = n*n;
    return texture2D(surfaceTile, p.xy).ba * a.z
         + texture2D(surfaceTile, p.zy).ba * a.x
         + texture2D(surfaceTile, p.xz).ba * a.y - .5;
  }
`;

export const surface = `
  #include <normal_fragment_maps>
  if (finish > 0. && atlasKind > 0.) {
    vec3 p = localMm;
    vec3 n = inverseTransformDirection(normal, viewMatrix);
    float relief = 0.;
    if (atlasKind == 1.) {
      vec2 fleck = stipple(p / 178., n);
      vec2 mottling = stipple(p / 1910., n);
      diffuseColor.rgb *= vec3(1.,.997,.99) + .13*fleck.r + vec3(.05,.08,.135)*mottling.g;
      relief = .027*fleck.g + .052*mottling.r;
      roughnessFactor = .51 + .13*mottling.g;
    } else if (atlasKind >= 5.) {
      // Soft specular lobe on cartilage, grazing film on thin sheets,
      // low frequency breakup on fat. Keep fine vessels free of patterns.
      if (atlasKind == 5.) {
        roughnessFactor = .355;
        diffuseColor.rgb *= 1. + .065 * stipple(p/2100.,n).r;
      } else if (atlasKind == 6.) {
        vec2 weave = stipple(p/676., n);
        diffuseColor.rgb *= 1. + .11*weave.r;
        roughnessFactor = .485 + .08*weave.g;
        relief = .042*weave.g;
      } else if (atlasKind == 7.) {
        vec2 variation = stipple(p/1150., n);
        diffuseColor.rgb *= 1. + .24*variation.g;
        relief = .12*variation.r;
      } else {
        roughnessFactor = .54;
      }
    } else {
      vec3 axis = course.xyz;
      vec3 a = normalize(cross(axis, vec3(0.,0.,1.)));
      vec3 b = cross(axis, a);
      vec3 local = p - midPoint.xyz;
      local.xz -= arc.xy * (1. - smoothstep(arc.w, arc.z, p.y));
      vec2 crossSection = vec2(dot(local,a), dot(local,b));
      float along = dot(local, axis);
      vec2 pos = crossSection * (1. + course.w * clamp(along/midPoint.w, -1., 1.));
      pos += midPoint.xz;
      pos += .34 * sin(crossSection*.23 + along*.14) + .78 * sin(along*.066 - crossSection*.082);
      float weight = smoothstep(.23, .77, dot(n,a)*dot(n,a));
      vec2 uv = vec2(pos.x/62., along/102.);
      vec2 vw = vec2(pos.y/62., along/102.);
      vec2 streak = mix(texture2D(surfaceTile, uv).rg, texture2D(surfaceTile, vw).rg, weight);
      // Reduce contrast at projection transitions and near end-on
      // surfaces. A second fine band is reserved for wider displays.
      float roll = 4. * weight * (1. - weight);
      float grain = finish > 1. ? mix(texture2D(surfaceTile, uv * 2.58).r, texture2D(surfaceTile, vw * 2.58).r, weight) - .5 : 0.;
      float fade = (1. - .21 * roll) * (1. - smoothstep(.57, .92, abs(dot(n,axis))));
      float ridge = (streak.r - .5) * fade;
      float group = (streak.g - .5) * fade;
      float glow = smoothstep(.16,.40,ridge+.28*group+.24*grain*fade);
      vec3 tangent = axis - n*dot(n,axis);
      vec3 halfLight = normalize(vec3(-.33,.37,.87));
      float gloss = dot(mat3(viewMatrix) * tangent, halfLight);
      gloss = pow(max(0., 1. - gloss*gloss), 5.) * fade;
      if (atlasKind == 2.) {
        vec3 delta = p - junction.xyz;
        float t = clamp(dot(delta,track) / max(1.,dot(track,track)), 0., 1.);
        float distanceMm = length(delta - track*t);
        float nearEnd = junction.w > 0. ? 1. - smoothstep(0., junction.w, distanceMm) : 0.;
        nearEnd *= .86 + .35*group + .23*ridge;
        diffuseColor.rgb *= max(.24, 1. + 1.27*ridge + .59*group + .55*grain*fade);
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.82,.81,.75), (.145+.30*nearEnd)*glow + .5*nearEnd);
        roughnessFactor = .62 - .11*gloss - .10*ridge;
        relief = .093*ridge + .125*group + .03*grain*fade;
      } else if (atlasKind == 3.) {
        diffuseColor.rgb *= 1. + .62*ridge + .20*group + .22*grain*fade;
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.85,.91,.96), .29*glow + .085*gloss);
        roughnessFactor = .53 - .14*gloss - .12*ridge;
        relief = .043*ridge + .055*group;
      } else {
        diffuseColor.rgb *= 1. + .36*ridge + .15*group;
        roughnessFactor = .59 - .09*gloss;
        relief = .03*ridge + .045*group;
      }
    }
    // Surface gradient in mm. Bound the normal change and keep positions,
    // geometric normals, the silhouette, depth and picking completely intact.
    vec3 dx = -dFdx(vViewPosition)*1000., dy = -dFdy(vViewPosition)*1000.;
    vec3 a = cross(dy,normal), b = cross(normal,dx);
    float det = dot(dx,a);
    vec3 g = (dFdx(relief)*a + dFdy(relief)*b) * sign(det) / max(.000001, abs(det));
    normal = normalize(normal - g * min(1., .21 / max(.0001, length(g))));
  }
`;

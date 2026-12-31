import {BufferAttribute, DataTexture, LinearFilter, LinearMipmapLinearFilter, RepeatWrapping, Vector3, Vector4} from 'three';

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
  UM31: [[.09,-1,-.12], .11], UM32: [[.04,-1,-.04], .09],
  // Same UM limb. Approximate courses in its own L/S/−P frame. The sole is
  // oblique, so the short muscles of the foot run forward as well as down.
  UM43: [[-.54,-.84,.08], .12], UM44: [[-.51,-.74,.44], .24],
  UM45: [[-.51,-.77,.38], .20], UM46: [[-.11,-.99,.08], .19],
  UM47: [[-.12,-.94,.32], .08], UM48: [[-.36,-.91,-.21], .1],
  UM49: [[-.66,-.66,.38], .1], UM51: [[-.68,-.1,-.73], .12],
  UM52: [[-.89,-.18,.42], .04], UM53: [[-.88,.22,.42], .04],
  UM54: [[-1,.1,.12], .04], UM55: [[-.49,-.73,-.48], .10],
  UM56: [[-.48,-.78,-.4], .15], UM57: [[-.15,-.94,-.3], .15],
  UM58: [[.11,-.99,-.05], .07], UM59: [[.06,-.99,.08], .06],
  UM60: [[.06,-1,0], .08], UM61: [[.02,-1,-.08], .10],
  UM62: [[-.38,-.74,.56], .06], UM63: [[-.05,-.65,.76], .09],
  UM64: [[-.04,-.67,.74], -.13], UM65: [[-.22,-.7,.68], -.15],
  TNHB: [[.32,-.75,.75]], TNTA: [[.5,-1,.1]], TNTP: [[0,-.5,.65]], TNPL: [[-.3,-1,.36]],
  TNEH: [[.25,-1,.65]], TNFH: [[.12,-1,.86]], TNED: [[.1,-1,.9]],
  TNFD: [[.06,-1,.6]], TNFB: [[.2,-1,.8]], TNEB: [[.3,-1,.78]],
  TNAH: [[.04,-.5,1]], TNAM: [[-.1,-.75,.8]], TNBF: [[-.32,-1,.1]],
  TNSM: [[-.25,-1,.34]], TNPO: [[-.63,1,.93]], TNSA: [[-.68,-1,.4]],
  TNGR: [[-.39,-1,.37]], TNST: [[-.15,-1,.43]],
  UM66: [[-.25,-.75,.62], .12], UM67: [[-.01,-1,-.03], .07]
  // UM50 turns around the lesser sciatic notch. Leave the surface neutral
  // rather than running a single diagonal course across both segments.
};

// Explicit same-scene muscle / tendon pairs. Radii in mm control the
// illustration, not measured enthesis lengths. SPL12 ends short of EDQT.
// SPL35 and UM13 join bone to bone and must never acquire a muscle wash.
const pairs = [
  ['SPL13','EDQT', 15, 6], ['SPL15','SPL42', 6.5, 3],
  ['SPL16','EDSM', 9, 3], ['SPL17','SPL47', 3, 2.5],
  ['SPL18','SPL48', 3.5, 2.5], ['SPL19','EDST', 8, 3],
  ['SPL22','SPL44', 7, 3], ['EDVI','EDQT', 7, 3],
  ['SPL23','SPL46', 5, 2.5],
  ['UM17','UM14', 23, 10], ['UM18','UM14', 14, 9],
  ['UM19','UM14', 22, 10], ['UM20','UM14', 24, 10],
  ['UM26','UM67', 17, 8], ['UM27','UM67', 18, 9], ['UM29','UM67', 18, 9],
  ['UM30','TNTA', 18, 7], ['UM58','TNTP', 15, 6], ['UM31','TNPL', 19, 8],
  ['UM59','TNEH', 17, 8], ['UM60','TNFH', 16, 9], ['UM32','TNED', 20, 8],
  ['UM61','TNFD', 12, 7], ['UM65','TNFB', 9, 5], ['UM64','TNEB', 12, 6],
  ['UM64','TNHB', 10, 6],
  ['UM63','TNAH', 9, 5], ['UM62','TNAM', 9, 5], ['UM15','TNBF', 23, 10],
  ['UM16','TNBF', 14, 9], ['UM24','TNSM', 17, 9], ['UM28','TNPO', 14, 7],
  ['UM23','TNSA', 17, 9], ['UM22','TNGR', 17, 7], ['UM25','TNST', 20, 9]
];

// Hash each XYZ into all cells its search radius touches. Only eight
// inserts per point, one lookup per query. Coordinates are local metres
// in the identity-transformed GLBs. Keys have ample room for both limbs.
function key(x, y, z) {
  return (x * 4096 + y) * 4096 + z;
}

function neighbours(points, radius) {
  const cells = new Map(), step = radius * 2;
  for (let i = 0; i < points.length; i += 3) {
    const x = Math.floor((points[i] - radius)/step);
    const y = Math.floor((points[i+1] - radius)/step);
    const z = Math.floor((points[i+2] - radius)/step);
    for (let j = 0; j < 8; j++) {
      const k = key(x+(j&1), y+((j>>1)&1), z+(j>>2));
      const cell = cells.get(k);
      if (cell) cell.push(i);
      else cells.set(k, [i]);
    }
  }
  return (x, y, z) => {
    const cell = cells.get(key(Math.floor(x/step), Math.floor(y/step), Math.floor(z/step)));
    if (!cell) return -1;
    let best = radius*radius, nearest = -1;
    for (let k = 0; k < cell.length; k++) {
      const i = cell[k];
      const dx = points[i]-x, dy = points[i+1]-y, dz = points[i+2]-z;
      const d = dx*dx + dy*dy + dz*dz;
      if (d <= best) { best = d; nearest = i; }
    }
    return nearest;
  };
}

function contact(a, b) {
  // Reduce the dense shared surface to one midpoint per occupied 1.35 mm
  // cell. Only paired vertices within 1.5 mm can seed the transition.
  const spacing = .00135;
  const closest = neighbours(b, .0015), seen = new Set(), samples = [];
  for (let i = 0; i < a.length; i += 3) {
    const j = closest(a[i], a[i+1], a[i+2]);
    if (j < 0) continue;
    const x = (a[i]+b[j])*.5, y = (a[i+1]+b[j+1])*.5, z = (a[i+2]+b[j+2])*.5;
    const k = key(Math.round(x/spacing), Math.round(y/spacing), Math.round(z/spacing));
    if (seen.has(k)) continue;
    seen.add(k);
    samples.push(x, y, z);
  }
  return new Float32Array(samples);
}

function weights(geometry, samples, radius) {
  const {array: a, count} = geometry.attributes.position;
  const out = new Uint8Array(count);
  if (!samples.length) return out;
  const closest = neighbours(samples, radius);
  for (let i = 0; i < a.length; i += 3) {
    const j = closest(a[i], a[i+1], a[i+2]);
    if (j < 0) continue;
    const x = a[i]-samples[j], y = a[i+1]-samples[j+1], z = a[i+2]-samples[j+2];
    const t = 1 - Math.sqrt(x*x+y*y+z*z)/radius;
    out[i/3] = Math.round(t * 255);
  }
  return out;
}

// A belly may supply several tendon slips. Cache by both weak keys so
// neither a discarded level of detail nor a former partner stays alive.
const fields = new WeakMap();
function stampOf(g) {
  return g.uuid + ':' + g.attributes.position.version;
}

function addWeight(g, field) {
  const out = g.attributes.joinWeight.array;
  for (let i = 0; i < out.length; i++) out[i] = Math.max(out[i], field[i]);
}

// Baking a single normalised byte per participating vertex avoids a
// per-fragment search or another model request. Invalidate on a density
// or layer change. The same tendon can be shared by several muscles.
const prepared = new WeakMap();
export function bindJunctions(meshes) {
  const lookup = new Map(meshes.map(m => [m.name, m.geometry]));
  const active = pairs.filter(([a,b]) => lookup.has(a) && lookup.has(b));
  const ids = new Set(pairs.flatMap(([a,b]) => [a,b]).filter(id => lookup.has(id)));
  const stamp = [...ids].map(id => stampOf(lookup.get(id))).join('/');
  if ([...ids].every(id => prepared.get(lookup.get(id)) === stamp)) return;
  for (const id of ids) {
    const geometry = lookup.get(id);
    const {position, joinWeight} = geometry.attributes;
    if (!joinWeight) geometry.setAttribute('joinWeight', new BufferAttribute(new Uint8Array(position.count), 1, true));
    else {
      joinWeight.array.fill(0);
      joinWeight.needsUpdate = true;
    }
  }
  for (const [a,b,ra,rb] of active) {
    const muscle = lookup.get(a), tendon = lookup.get(b);
    const match = stampOf(muscle) + '/' + stampOf(tendon);
    if (!fields.has(muscle)) fields.set(muscle, new WeakMap());
    const partners = fields.get(muscle);
    let field = partners.get(tendon);
    if (field?.match !== match) {
      const samples = contact(muscle.attributes.position.array, tendon.attributes.position.array);
      field = {match, a: weights(muscle, samples, ra*.001), b: weights(tendon, samples, rb*.001)};
      partners.set(tendon, field);
    }
    addWeight(muscle, field.a);
    addWeight(tendon, field.b);
  }
  for (const id of ids) prepared.set(lookup.get(id), stamp);
}

// Medial turn of the pes anserinus and the long sartorius. XY offsets
// here act on model XZ, not screen coordinates. Last two entries are Y
// limits of the transition, estimated from transverse sections in mm.
const curves = {
  SPL19: [24, 17, 9,-44], SPL47: [24,31,16,-59],
  SPL48: [21,17,6,-46], UM23: [-55,-45,-45,-333]
};

const finishes = {
  bone: 1, muscle: 2, tendon: 3, ligament: 4, cartilage: 5, meniscus: 5,
  membrane: 6, retinaculum: 6, sheath: 6, synovium: 6, bursa: 6, pad: 7, nerve: 8, vessel: 8, skin: 11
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
  // Cross-fade independent bands along their length. Adjacent fibres
  // enter and leave phase at different distances, with no sine comb.
  function strands(n, rows) {
    const bands = Array.from({length: rows}, () => field(n));
    return (x, y) => {
      const r = y / size * rows, i = Math.floor(r), t = r - i;
      const a = bands[i](x), b = bands[(i + 1) % rows](x);
      return a + (b - a) * t*t*(3-2*t);
    };
  }
  const wide = strands(53, 4), fine = strands(187, 7), hair = strands(356, 13);
  const bend = field(5), glint = field(17), drift = strands(15, 3);
  for (let y = 0; y < size; ++y) {
    const offset = (bend(y) - .5) * 1.2;
    for (let x = 0; x < size; ++x) {
      const p = x + offset + 2.3 * (drift(x,y) - .5), i = (y * size + x) * 4;
      bytes[i] = 255 * (.68 * fine(p,y) + .32 * hair(p + glint(y),y));
      bytes[i + 1] = 255 * wide(p,y);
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
  const [direction, fan = 0] = courses[id] || [mesh.userData?.course];
  const tendon = pairs.find(([a,b]) => id === a || id === b)?.[1];
  const endAxis = tendon ? new Vector3(...courses[tendon][0]).normalize() : new Vector3();
  const axis = new Vector3(...(direction || [0,-1,0])).normalize();
  const kind = id.startsWith('GD') ? 0 : ['SPL35','UM13'].includes(id) ? 3 : finishes[layer] || 0;
  const geometry = mesh.geometry;
  if (!geometry.boundingBox) geometry.computeBoundingBox();
  const center = geometry.boundingBox.getCenter(new Vector3()).multiplyScalar(1000);
  const span = Math.max(27, geometry.boundingBox.getSize(new Vector3()).y * 500);
  const seed = [...id].reduce((s, c) => (31 * s + c.charCodeAt(0)) % 997, 0);
  return {
    warmth: {value: ((seed * 137) % 29) / 14 - 1},
    finish: {value: 0},
    atlasKind: {value: id.startsWith('TN') ? 9 : /^(LG|RT)/.test(id) ? 10 : !direction && [2,3,4].includes(kind) ? 6 : kind},
    midPoint: {value: new Vector4(center.x, center.y, center.z, span)},
    arc: {value: new Vector4(...(curves[id] || [0,0,1,0]))},
    endAxis: {value: endAxis},
    course: {value: new Vector4(axis.x, axis.y, axis.z, fan)},
    surfaceTile: {value: null}
  };
}

export function setFinish(uniforms, enabled, lite) {
  uniforms.finish.value = enabled ? (lite ? 1 : 2) : 0;
  if (enabled) uniforms.surfaceTile.value = pattern();
}

export const declarations = `
  uniform sampler2D surfaceTile;
  uniform float finish, atlasKind, warmth;
  varying vec2 strand;
  varying float localJoin;
  uniform vec4 course, midPoint, arc;
  uniform vec3 endAxis;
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
      diffuseColor.rgb *= vec3(1.,.987,.956) + .14*fleck.r + vec3(.135,.20,.26)*mottling.g;
      diffuseColor.rgb *= 1. + .11*stipple(p / 580., n).g;
      relief = .027*fleck.g + .052*mottling.r;
      roughnessFactor = .62 + .28*mottling.g + .11*fleck.r;
    } else if (atlasKind >= 5.) {
      // Soft specular lobe on cartilage, grazing film on thin sheets,
      // low frequency breakup on fat. Keep fine vessels free of patterns.
      if (atlasKind == 11.) {
        // One continuous teaching finish across all four peelable regions.
        vec2 fleck = stipple(p / 154., n);
        vec2 tint = stipple(p / 1840., n);
        diffuseColor.rgb *= 1. + .07*fleck.r + vec3(.08,.19,.21)*tint.g;
        roughnessFactor = .68 + .13*tint.g;
        relief = .018*fleck.g;
      } else if (atlasKind == 10.) {
        // The first coordinate of a swept ribbon crosses its width. Vary
        // the sheen along the actual fan while filtering unresolved bands.
        // This is an illustration of direction, not histological data.
        float s = clamp(strand.x,-1.,1.);
        float width = fwidth(s);
        vec2 fine = texture2D(surfaceTile, vec2(s*.137 + .28, dot(p,vec3(.002,.003,.001)))).rg - .5;
        float fascicle = sin(11.5*s + .36*sin(17.*s))*(1.-smoothstep(.09,.26,width));
        float rolled = smoothstep(.64,1.,abs(s));
        float striae = (.40*fine.r + .25*fine.g)*(1.-smoothstep(.04,.22,width)) + .105*fascicle;
        diffuseColor.rgb *= 1.06 - .17*rolled + striae;
        roughnessFactor = .46 - .09*striae;
        relief = .045*striae;
      } else if (atlasKind == 9.) {
        // Twelve parallel-transported stations around each teaching tendon.
        // Cos/sin avoids a longitudinal seam. Attenuate subpixel bands.
        float angle = atan(strand.y,strand.x);
        float phase = angle * 17.;
        float fade = 1. - smoothstep(.8,3.1,fwidth(phase));
        float fibre = (sin(phase) + .5*sin(2.*phase)) * fade;
        // Taper the longitudinal highlights into the broad proximal fan.
        // The angular coordinate follows each bend in the actual tendon.
        float band = sin(angle*5.) * (1.-smoothstep(.8,3.1,fwidth(angle)*5.));
        float root = smoothstep(.025,.92,localJoin + localJoin*(1.-localJoin)*(.52*band+.36*fibre));
        vec3 silk = mix(diffuseColor.rgb * 1.08, vec3(.51,.564,.63), root);
        diffuseColor.rgb = silk * (1. + .13*fibre + .075*band);
        roughnessFactor = mix(.415, .48, root) - .035*fibre;
        relief = .018*fibre + .015*band;
      } else if (atlasKind == 8.) {
        // A narrow, broken glint on the vessel wall and softer nerve sheath.
        vec2 grain = texture2D(surfaceTile, vec2(p.x + .46*p.z, p.y - .32*p.z) / 890.).ba - .5;
        roughnessFactor = (diffuseColor.g > .46 ? .46 : .345) + .12*grain.g;
        diffuseColor.rgb *= 1. + .085*grain.r;
        relief = .024*grain.r;
      } else if (atlasKind == 5.) {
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
      pos += vec2(12.3,7.7) * warmth;
      pos += .36 * sin(along*.039 + crossSection*.037 + warmth);
      pos += .32 * (texture2D(surfaceTile, vec2(pos.x+pos.y,along) / vec2(5600.,12300.)).ba - .5);
      float weight = smoothstep(.23, .77, dot(n,a)*dot(n,a));
      vec2 uv = vec2(pos.x/72., along/146.);
      vec2 vw = vec2(pos.y/69., along/167.);
      vec2 streak = mix(texture2D(surfaceTile, uv).rg, texture2D(surfaceTile, vw).rg, weight);
      // Reduce contrast at projection transitions and near end-on
      // surfaces. A second fine band is reserved for wider displays.
      float roll = 4. * weight * (1. - weight);
      float grain = finish > 1. ? mix(texture2D(surfaceTile, uv * 2.58).r, texture2D(surfaceTile, vw * 2.58).r, weight) - .5 : 0.;
      float fade = (1. - .21 * roll) * (1. - smoothstep(.57, .92, abs(dot(n,axis))));
      // Uneven reflection along a strand breaks up long, straight bands.
      vec2 sheen = texture2D(surfaceTile, vec2((pos.x + pos.y) / 376., along / 1460.)).ba - .5;
      float ridge = (streak.r - .5) * fade * (1. + .45*sheen.r);
      float group = (streak.g - .5) * fade;
      float glow = smoothstep(.13,.40,ridge+.28*group+.24*grain*fade+.10*sheen.g*fade);
      vec3 tangent = axis - n*dot(n,axis);
      vec3 halfLight = normalize(vec3(-.33,.37,.87));
      float gloss = dot(mat3(viewMatrix) * tangent, halfLight);
      gloss = pow(max(0., 1. - gloss*gloss), 5.) * fade;
      if (atlasKind == 2.) {
        // Vary the length of each pale, tapering streak along the
        // existing course. Pale tips reach farther than dark clefts.
        float strand = .72*group + .64*ridge + .25*grain*fade;
        float plume = smoothstep(.10, .94, localJoin + strand * localJoin * (1. - localJoin) * 2.45);
        float tips = smoothstep(.12, .41, strand) * smoothstep(.04, .68, localJoin);
        float silk = clamp(.79*plume + .28*tips + .22*glow, 0., .97);
        vec3 tint = vec3(1.06,1.12,1.08) + warmth * vec3(.077,.135,.088);
        vec3 belly = diffuseColor.rgb * tint * max(.33, 1. + 1.03*ridge + .38*group + .56*grain*fade + .24*sheen.r);
        vec3 pearl = mix(vec3(.80,.58,.45), vec3(.57,.60,.66), plume);
        pearl *= 1. + .54*ridge + .24*group + .12*gloss + .10*sheen.g;
        diffuseColor.rgb = mix(belly, pearl, silk);
        roughnessFactor = .62 - .11*gloss - .10*ridge - .10*plume;
        relief = (.119*ridge + .094*group + .045*grain*fade) * (1. - .45*plume);
      } else if (atlasKind == 3.) {
        float warmth = smoothstep(.08, .82, localJoin + (.28*group + .14*ridge) * localJoin);
        diffuseColor.rgb = mix(diffuseColor.rgb * vec3(1.17,1.06,1.), vec3(.54,.58,.65), .91*warmth);
        diffuseColor.rgb *= 1. + .56*ridge + .31*group + .31*grain*fade + .135*sheen.g;
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.89,.94,.97), .36*glow + .13*gloss);
        roughnessFactor = .53 - .14*gloss - .12*ridge;
        relief = .043*ridge + .055*group;
      } else {
        diffuseColor.rgb *= 1. + .36*ridge + .15*group;
        roughnessFactor = .59 - .09*gloss;
        relief = .03*ridge + .045*group;
      }
      // The terminal band on each side uses the same tendon frame and
      // the same phase in object space. Fade out the local projections
      // here, rather than sliding either texture as the knee rotates.
      if (endAxis.y < 0.) {
        vec3 across = normalize(cross(endAxis, vec3(0., 0., 1.)));
        vec3 deep = cross(endAxis, across);
        float s = dot(p, endAxis);
        vec2 fibre = vec2(dot(p, across), dot(p, deep));
        fibre += .39 * sin(.076*s + .17*fibre) + .14 * sin(.16*s - .08*fibre);
        float side = smoothstep(.19, .78, dot(n,across)*dot(n,across));
        vec2 uvEnd = vec2(fibre.x / 54., s / 118.);
        vec2 vwEnd = vec2(fibre.y / 54., s / 118.);
        vec2 warp = mix(texture2D(surfaceTile, uvEnd).rg, texture2D(surfaceTile, vwEnd).rg, side) - .5;
        float thread = (.54*warp.r + .27*warp.g) * (1. - smoothstep(.54,.95,abs(dot(n,endAxis))));
        float fan = (1. - localJoin)*localJoin;
        float tips = atlasKind == 2. ? 1.65*group + 1.32*ridge : .38*ridge;
        float join = smoothstep(.36, .87, localJoin + (tips + .42*thread)*fan);
        float weave = 1. + thread + .08*sheen.g;
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.51,.564,.63) * weave, join*.92);
        roughnessFactor = mix(roughnessFactor, .47-.08*thread, join);
        relief = mix(relief, .065*thread, join);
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

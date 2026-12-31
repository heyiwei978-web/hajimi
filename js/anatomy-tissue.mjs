import * as T from 'three';

// A periodic field in material coordinates. Red = cut lobules (cell
// ridges), green/blue = two scales of fibre bundles, alpha = pore grain.
// Mipmaps suppress shimmer while the camera moves. No bitmap requests.
export function weave() {
  const size = 192;
  const pixels = new Uint8Array(size*size*4);
  const tau = 2*Math.PI;
  const hash = n => (Math.sin(n*16.123+73.12)*4081.655 % 1 + 1) % 1;
  for (let i = 0; i < size*size; i++) {
    const u = (i%size)/size;
    const v = Math.floor(i/size)/size;
    let first = 9, second = 9;
    for (let x = Math.floor(7*u)-1; x <= Math.floor(7*u)+1; x++) {
      for (let y = Math.floor(7*v)-1; y <= Math.floor(7*v)+1; y++) {
        const index = (x+7)%7 + 7*((y+7)%7);
        const d = (x+.15+.7*hash(index)-7*u)**2 + (y+.15+.7*hash(index+49)-7*v)**2;
        second = Math.min(second,Math.max(first,d));
        first = Math.min(first,d);
      }
    }
    const a = tau*u + .032*Math.sin(tau*v) + .013*Math.cos(tau*(6*u+v));
    pixels[i*4] = 255*(1-Math.exp(-3.5*(second-first)));
    pixels[i*4+1] = 128+51*Math.sin(41*a)+42*Math.sin(29*a+tau*v)+29*Math.sin(65*a-tau*v);
    pixels[i*4+2] = 128+65*Math.sin(11*a)+36*Math.sin(15*a+tau*v)+25*Math.cos(3*a-tau*v);
    pixels[i*4+3] = 255*hash(i);
  }
  const tile = new T.DataTexture(pixels,size,size);
  tile.generateMipmaps = tile.needsUpdate = true;
  tile.magFilter = T.LinearFilter;
  tile.minFilter = T.LinearMipmapLinearFilter;
  tile.wrapS = tile.wrapT = T.RepeatWrapping;
  return tile;
}

// Coordinates travel with the tissue. The third component identifies the
// turned-in wall and the fourth stores a local fold / contact shadow.
const vertexShader = `
  attribute vec4 relief;
  varying vec4 field;
  varying vec3 N;
  varying vec3 local;
  varying vec3 tint;
  uniform float kind, accent;
  uniform vec3 head;
  uniform bool moving;
  void main() {
    field = relief;
    N = normalMatrix * normal;
    local = position;
    if (moving) {
      // Approximate the soft boxes per vertex only when the player has
      // exhausted its frame budget. Same surface, relief UVs and depth.
      vec3 n = normalize(N);
      if (n.z < 0.) n = -n;
      float lambert = .69+.32*max(dot(n,vec3(-.52,.61,.6)),0.)+.09*n.z;
      float reflection = pow(max(0.,dot(n,normalize(vec3(-.35,.18,1.)))),29.);
      float wall = field.z;
      vec3 pigment;
      if (kind == 0.) pigment = mix(vec3(.883,.65,.512),vec3(.69,.37,.29),wall);
      else if (kind == 1.) pigment = vec3(.97,.817,.453)*(1.-.17*wall);
      else if (kind == 2.) pigment = vec3(.855,.906,.922)*(1.-.22*wall);
      else if (kind == 3.) pigment = mix(vec3(.654,.235,.21),vec3(.39,.102,.08),wall);
      else if (kind == 4.) pigment = mix(vec3(.78,.83,.868),vec3(.42,.48,.55),wall);
      else {
        vec3 d = position-head;
        float wet = (1.-smoothstep(20.,26.,length(d)))*smoothstep(-17.,-7.,dot(d.xy,vec2(.75,.66)));
        pigment = mix(vec3(.845,.736,.565),vec3(.99,.961,.92),wet)*(.88+.12*accent);
      }
      tint = sqrt(max(0.,field.w))*(pigment*lambert+reflection*(kind>3. ? .23 : .056));
    }
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.);
  }
`;
const fragmentShader = `
  varying vec4 field;
  varying vec3 N;
  varying vec3 local;
  varying vec3 tint;
  uniform bool moving;
  uniform sampler2D cloth;
  uniform float kind;
  uniform float accent;
  uniform vec3 head;
  void main() {
    if (moving) {
      vec4 tile = texture2D(cloth,field.xy/(kind==1. ? vec2(13.) : vec2(33.,56.)));
      float factor = kind==1. ? .798+.29*tile.r :
        1.+(tile.g+tile.b-1.)*(kind==3. ? .21 : .038);
      gl_FragColor = vec4(tint*factor,kind==2. ? .88 : 1.);
      return;
    }
    vec3 n = normalize(N);
    if (n.z < 0.) n = -n;
    vec2 p = field.xy;
    float wall = field.z;
    float shade = field.w;
    vec4 grain = texture2D(cloth, p/vec2(33.,56.));
    float grit = grain.w-.5;
    float ridge = dot(grain.gb-.5,vec2(.68,.44));
    float bump = .022*grit;
    float gloss = .035, power = 19., alpha = 1.;
    vec3 color;
    if (kind == 0.) {
      color = mix(vec3(.74,.375,.227),vec3(.425,.084,.059),wall);
      shade *= 1.-.27*smoothstep(27.,90.,length(local.xy));
      color *= 1.+.068*grit+.027*(grain.r-.5);
    } else if (kind == 1.) {
      float lobe = texture2D(cloth,p/13.+.04*grain.gb).r*.62+grain.r*.29+.09*grain.g;
      color = mix(vec3(.56,.249,.028),vec3(1.,.737,.228),lobe);
      color *= 1.-.29*wall;
      bump = .51*lobe;
      gloss = .16;
      power = 44.;
    } else if (kind == 2.) {
      color = mix(vec3(.72,.795,.82),vec3(.41,.465,.51),wall);
      color *= 1.+.32*ridge;
      bump = .061*ridge;
      alpha = .87 + wall*.12;
      gloss = .14;
      power = 24.;
    } else if (kind == 3.) {
      color = mix(vec3(.382,.047,.038),vec3(.205,.018,.017),wall);
      color *= 1.+.79*ridge;
      bump = .104*ridge;
      gloss = .094;
      power = 47.;
    } else if (kind == 4.) {
      color = mix(vec3(.57,.645,.70),vec3(.14,.165,.20),wall);
      color *= 1.+.09*ridge;
      bump = .014*ridge;
      gloss = .52;
      power = 41.;
    } else {
      vec3 d = local-head;
      float cartilage = (1.-smoothstep(20.,26.,length(d)))*smoothstep(-17.,-7.,dot(d.xy,vec2(.75,.66)));
      color = mix(vec3(.74,.52,.306)*(1.+.085*grit),vec3(.965,.935,.834),cartilage);
      shade = (.74+.26*accent)*(.48+.52*smoothstep(-1.,16.,d.z));
      gloss = .034+.49*cartilage;
      power = 77.;
      bump *= 1.-cartilage;
    }
    n = normalize(n-vec3(dFdx(bump),dFdy(bump),0.) / max(.11,fwidth(p.x)+fwidth(p.y)));
    vec3 key = normalize(vec3(-.54,.63,.62));
    float light = .46+.64*max(dot(n,key),0.)+.14*max(dot(n,normalize(vec3(.58,-.4,.7))),0.);
    float shine = pow(max(0.,dot(n,normalize(key+vec3(0.,0.,1.)))),power);
    shine += .53*pow(max(0.,dot(n,normalize(vec3(.42,.14,1.)))),power*.73);
    gl_FragColor = vec4(shade*(color*light + vec3(gloss*shine)),alpha);
    #include <colorspace_fragment>
  }
`;

export function tissue(tile, kind, head) {
  const material = new T.ShaderMaterial({
    vertexShader, fragmentShader, side:T.DoubleSide, transparent:kind === 2,
    uniforms:{moving:{value:false},cloth:{value:tile},kind:{value:kind},accent:{value:0},head:{value:head}}
  });
  material.forceSinglePass = true;
  return material;
}

// A continuous rolled section and top surface share their bevel. The
// longitudinal rows do not move along the blade, only across the opening.
// Negative offsets parameterise the exposed wall (0 to 1 of its thickness).
const profile = [-1,-.83,-.64,-.45,-.25,-.11,0,.45,1.05,1.85,3,4.6,6.5,9,12,16,21,28,38,54,79,113,176];
export function sheet(parent, name, material, side, capsule) {
  const rows = capsule ? Array.from({length:81},(_,i)=>i-40)
    : [-180,-126,-92,-72,-62,-56,...Array.from({length:101},(_,i)=>i-55),50,57,70,90,126,180];
  const type = material.uniforms.kind.value;
  const offsets = profile.slice(0,[23,21,21,21,19][type]);
  const n = offsets.length;
  const geometry = new T.BufferGeometry();
  const point = new T.BufferAttribute(new Float32Array(3*n*rows.length),3);
  const relief = new T.BufferAttribute(new Float32Array(4*n*rows.length),4);
  geometry.setAttribute('position',point.setUsage(T.DynamicDrawUsage));
  geometry.setAttribute('relief',relief.setUsage(T.DynamicDrawUsage));
  const indices = [];
  for (let i = 1; i < rows.length; ++i) {
    for (let j = 1; j < n; ++j) {
      const k = i*n+j;
      indices.push(k-n-1,k-n,k,k-n-1,k,k-1);
    }
  }
  geometry.setIndex(indices);
  const mesh = new T.Mesh(geometry,material);
  mesh.name = name+(side > 0 ? '+' : '-');
  mesh.frustumCulled = false;
  mesh.renderOrder = material.uniforms.kind.value+1;
  parent.add(mesh);
  let last;
  return (key, section) => {
    if (key === last) return;
    last = key;
    let k = 0;
    for (const y of rows) {
      const draw = section(y,side);
      for (const offset of offsets) draw(k++,Math.max(0,offset),Math.max(0,-offset),point,relief);
    }
    point.needsUpdate = relief.needsUpdate = true;
    geometry.computeVertexNormals();
    // The two halves meet with a common tangent before cutting. Avoid
    // lighting an uncut boundary as if it were a pre-existing scar.
    const normal = geometry.attributes.normal;
    for (let i = 6; i < point.count; i += n) {
      normal.setXYZ(i,normal.getX(i+1),normal.getY(i+1),normal.getZ(i+1));
    }
  };
}

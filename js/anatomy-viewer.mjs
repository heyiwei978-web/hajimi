import {contactPositions, reorder} from './anatomy-transport.mjs';
import {
  Box3, BufferAttribute, DataTexture, FramebufferTexture, LinearFilter, ShaderMaterial, DirectionalLight, Group, HemisphereLight, Mesh, MeshBasicMaterial, MeshStandardMaterial,
  LoadingManager, OrthographicCamera, PCFSoftShadowMap, Plane, PlaneGeometry, Raycaster, SRGBColorSpace, Scene, Vector2, Vector3, WebGLRenderer, WebGLRenderTarget
} from 'three';
import {OrbitControls} from 'three/addons/controls/OrbitControls.js';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {appearance, bindJunctions, declarations, setFinish, surface} from './anatomy-materials.mjs';

// Read-only display correction, in the vertex order of one source LOD.
// On switching to the segmentation or section restore the original buffers.
function finishSurface(mesh, edge) {
  const {position, normal} = mesh.geometry.attributes;
  const row = edge.parts[mesh.name];
  if (!row || row.vertices !== position.count) throw new Error('Display mesh mismatch');
  const start = edge.start + row.offset;
  const pairs = new Uint32Array(edge.data, start, row.pairs*2);
  const deltas = row.deltas && new Int8Array(edge.data, start + pairs.byteLength, position.array.length);
  const geometry = mesh.geometry;
  const original = {position: deltas ? position.array.slice() : null, normal: normal.array.slice()};
  if (row.omit.length) {
    // The source index buffer is not altered. Only detached sub-mm tendon
    // flecks outside contact, insertion and cut-plane guards are suppressed.
    original.index = geometry.index;
    const faces = new Set(row.omit);
    const kept = original.index.array.filter((_, i) => !faces.has(Math.floor(i/3)));
    geometry.setIndex(new BufferAttribute(kept, 1));
  }
  if (deltas) {
    for (let i = 0; i < deltas.length; i++) position.array[i] += deltas[i]*edge.stepMm*.001;
    geometry.computeVertexNormals();
  }
  const n = normal.array;
  // Reconcile duplicate positions only if their two sheets face the same
  // way. Do not weld through an insertion, a thin sheet or a scan plane.
  for (let j = 0; j < pairs.length; j += 2) {
    const a = 3*pairs[j], b = 3*pairs[j+1];
    const alignment = n[a]*n[b] + n[a+1]*n[b+1] + n[a+2]*n[b+2];
    if (alignment < .36) continue;
    for (let k = 0; k < 3; k++) n[a+k] = n[b+k] = (n[a+k]+n[b+k])*.5;
  }
  // One local lighting pass. A crease veto excludes adjacent faces over
  // about 48 degrees apart. No blur across neighbouring anatomical parts.
  const index = geometry.index.array;
  const sum = new Float32Array(n.length);
  for (let i = 0; i < index.length; i += 3) {
    for (let k = 0; k < 3; k++) {
      const a = 3*index[i+k], b = 3*index[i+(k+1)%3];
      const w = n[a]*n[b]+n[a+1]*n[b+1]+n[a+2]*n[b+2];
      if (w < .67) continue;
      for (let j = 0; j < 3; j++) {
        sum[a+j] += n[b+j]*w;
        sum[b+j] += n[a+j]*w;
      }
    }
  }
  for (let i = 0; i < n.length; i++) n[i] += sum[i]*.14;
  geometry.normalizeNormals();
  mesh.userData.unmodified = original;
}
function displaySurface(mesh, edge) {
  const original = mesh.userData.unmodified;
  const geometry = mesh.geometry;
  if (edge && !original) finishSurface(mesh, edge);
  else if (!edge && original) {
    if (original.index) {
      // Dispose of GPU buffers belonging to this temporary index as well.
      geometry.dispose();
      geometry.setIndex(original.index);
    }
    if (original.position) geometry.attributes.position.array.set(original.position);
    geometry.attributes.normal.array.set(original.normal);
    delete mesh.userData.unmodified;
  } else return;
  geometry.attributes.position.needsUpdate = geometry.attributes.normal.needsUpdate = true;
  geometry.boundingSphere = geometry.boundingBox = null;
}

// Edge coverage at the display scale, after lighting and MSAA. Read only
// the current frame, in premultiplied sRGB. A pair of like-coloured samples
// across the centre protects continuous fine paths in any of four directions.
// No time accumulation, extrapolation of scan planes or edits to the pick mesh.
function edgeCoverage(renderer, camera) {
  let source;
  const uniforms = {frame: {value: null}, radius: {value: new Vector2()}, reach: {value: 1}};
  const pass = new Mesh(new PlaneGeometry(2, 2), new ShaderMaterial({
    uniforms, depthTest: false, depthWrite: false,
    vertexShader: `
      varying vec2 st;
      void main() {
        st = uv;
        gl_Position = vec4(position.xy, 0., 1.);
      }`,
    fragmentShader: `
      varying vec2 st;
      uniform sampler2D frame;
      uniform vec2 radius;
      uniform float reach;
      float diff(vec4 x) {
        vec4 d = abs(x);
        return max(max(d.r, d.g), max(d.b, d.a));
      }
      float chroma(vec3 c) {
        return max(c.r, max(c.g,c.b)) - min(c.r, min(c.g,c.b));
      }
      void pair(vec4 c, vec2 dir, inout vec4 sum, inout float keep) {
        vec4 a = texture2D(frame, st + dir);
        vec4 b = texture2D(frame, st - dir);
        keep = min(keep, max(diff(c-a), diff(c-b)));
        sum += a + b;
      }
      vec4 ring(vec4 c, vec2 r, out float keep) {
        vec4 sum = vec4(0.);
        keep = 1.;
        pair(c, vec2(r.x, 0.), sum, keep);
        pair(c, vec2(0., r.y), sum, keep);
        pair(c, vec2(.707, .707)*r, sum, keep);
        pair(c, vec2(.707, -.707)*r, sum, keep);
        return sum * .125;
      }
      void main() {
        vec4 centre = texture2D(frame, st);
        float keep;
        vec4 mean = ring(centre, radius, keep);
        float detail = smoothstep(.045, .24, diff(mean - centre));
        float isolated = smoothstep(.08, .42, keep);
        vec4 ink = mix(centre, mean, detail * (.22 + .48 * isolated));
        // At material boundaries, suppress isolated spurs at a second
        // scale. Preserve a continuous path and avoid spreading bright
        // colours into the background or across a transparent overlay.
        if (reach > 1. && chroma(centre.rgb) < .34 && diff(mean - centre) > .012) {
          float support;
          vec4 outer = ring(centre, radius*reach, support);
          float peak = smoothstep(.022, .107, diff(outer-centre));
          float spur = smoothstep(.018, .105, support);
          float thin = smoothstep(.012, .073, keep);
          float neutral = 1. - smoothstep(.21,.34,max(chroma(centre.rgb),chroma(outer.rgb)));
          float strength = neutral * peak * (.13 + .83 * spur) * (.27 + .73*thin);
          // On silhouettes use coverage alone. Keep the local surface
          // colour, protect narrow paths and don't extend beyond the
          // inner sampling ring. No dilation into empty background.
          if (centre.a > .98 && outer.a > .98) {
            ink = mix(ink, mix(mean, outer, .68), strength);
          } else if (abs(centre.a - mean.a) > .02) {
            vec4 local = centre + mean;
            vec3 colour = local.rgb / max(.001,local.a);
            float soft = 1. - smoothstep(.19,.33,chroma(colour));
            float continuity;
            vec4 distant = ring(centre, radius*reach*1.42, continuity);
            float coverage = smoothstep(.23,.77,.23*mean.a + .48*outer.a + .29*distant.a);
            float bend = smoothstep(.045,.33,min(support,continuity));
            float amount = soft * (.55 + .41*bend);
            ink = mix(ink, vec4(colour*coverage, coverage), amount);
          }
        }
        gl_FragColor = ink;
      }`
  }));
  pass.frustumCulled = false;
  return crisp => {
    const {width, height} = renderer.domElement;
    const scale = height * camera.zoom / (camera.top - camera.bottom);
    const pixels = crisp ? Math.min(2.35, .00031 * scale) : Math.min(4., .00050 * scale);
    if (pixels < .65) return;
    if (source?.image.width !== width || source.image.height !== height) {
      source?.dispose();
      source = new FramebufferTexture(width, height);
      source.minFilter = source.magFilter = LinearFilter;
      uniforms.frame.value = source;
    }
    uniforms.radius.value.set(pixels / width, pixels / height);
    uniforms.reach.value = crisp ? Math.min(6.5, .00067*scale) / pixels : 1;
    renderer.copyFramebufferToTexture(source);
    renderer.render(pass, camera);
  };
}

// Trace the visible fragments of the picked object, in CSS pixels. The dark
// outer stroke separates the light line from pale bone and tendon. No change
// to the tissue colour or the pickable meshes.
function selectionStroke(renderer, camera) {
  const target = new WebGLRenderTarget(1, 1);
  const step = new Vector2();
  const pass = new Mesh(new PlaneGeometry(2, 2), new ShaderMaterial({
    uniforms: {imageMask: {value: target.texture}, pixel: {value: step}},
    depthTest: false, depthWrite: false, transparent: true,
    vertexShader: `
      varying vec2 st;
      void main() {
        st = uv;
        gl_Position = vec4(position.xy, 0., 1.);
      }`,
    fragmentShader: `
      varying vec2 st;
      uniform sampler2D imageMask;
      uniform vec2 pixel;
      float ink(vec2 shift) {
        return texture2D(imageMask, st + pixel * shift).r;
      }
      float ring(float r) {
        vec2 a = vec2(r, 0.);
        vec2 b = vec2(.7071*r);
        return max(max(max(ink(a), ink(-a)), max(ink(a.yx), ink(-a.yx))),
                   max(max(ink(b), ink(-b)), max(ink(vec2(b.x, -b.y)), ink(vec2(-b.x, b.y)))));
      }
      void main() {
        float middle = ink(vec2(0.));
        if (middle > .99) discard;
        float light = smoothstep(.08, .65, max(ring(.85), ring(1.8)));
        float shade = smoothstep(.05, .7, ring(2.9));
        gl_FragColor = vec4(mix(vec3(.01,.09,.13), vec3(.21,1.,.94), light),
                            (1.-middle)*max(.84*shade, light));
      }`
  }));
  pass.frustumCulled = false;
  return renderMask => {
    const canvas = renderer.domElement;
    const w = canvas.clientWidth, h = canvas.clientHeight;
    if (!w || !h) return;
    const ratio = Math.min(1.7, 1800 / Math.max(w,h));
    target.setSize(Math.ceil(w * ratio), Math.ceil(h * ratio));
    renderMask(target);
    step.set(1/w, 1/h);
    renderer.autoClear = false;
    try {
      renderer.render(pass, camera);
    } finally {
      renderer.autoClear = true;
    }
  };
}

// The four windows share exact f32 border positions. Keep the lighting
// continuous across a seam even when only one neighbour is visible.
function joinSkinNormals(meshes) {
  const common = new Map();
  for (const mesh of meshes) {
    const {position, normal} = mesh.geometry.attributes;
    const bounds = mesh.geometry.boundingBox;
    for (let i = 0; i < position.count; i++) {
      const y = position.getY(i);
      if (y !== bounds.min.y && y !== bounds.max.y) continue;
      const key = position.getX(i) + ',' + y + ',' + position.getZ(i);
      const other = common.get(key);
      if (!other) {
        common.set(key, {normal, i});
        continue;
      }
      const n = new Vector3().fromBufferAttribute(normal, i)
        .add(new Vector3().fromBufferAttribute(other.normal, other.i)).normalize();
      normal.setXYZ(i, n.x, n.y, n.z);
      other.normal.setXYZ(other.i, n.x, n.y, n.z);
    }
  }
}

// Cached UM assets are also used by the original-source and knee views.
// Keep the topology unchanged and restore from a copy, never by subtraction.
function fitContact(mesh, overlay) {
  const geometry = mesh.geometry;
  const position = geometry.attributes.position;
  const part = overlay?.parts[mesh.name];
  if (Boolean(part) === Boolean(mesh.userData.fitted)) return;
  if (part) {
    const payload = new Uint8Array(overlay.data, overlay.start);
    if (part.ao != null) {
      const values = payload.slice(part.ao, part.ao + position.count);
      for (let i = 0; i < values.length; ++i) values[i] *= 36;
      geometry.setAttribute('occlusion', new BufferAttribute(values, 1, true));
    }
    if (part.offset != null) {
      const source = position.array.slice();
      position.array.set(contactPositions(source, payload, part));
      mesh.userData.basePosition = source;
    }
  } else {
    geometry.deleteAttribute('occlusion');
    if (mesh.userData.basePosition) position.array.set(mesh.userData.basePosition);
  }
  mesh.userData.fitted = Boolean(part);
  if (!mesh.userData.basePosition) return;
  if (!part) delete mesh.userData.basePosition;
  geometry.computeVertexNormals();
  position.needsUpdate = true;
  geometry.computeBoundingSphere();
  geometry.computeBoundingBox();
}

// Keep the tissue colour and baked visibility on the selected surface.
// With an orthographic camera the viewing direction is constant in eye space.
function tissue(mesh, layer, color) {
  const material = new MeshStandardMaterial({
    color,
    roughness: ['cartilage', 'bursa', 'meniscus'].includes(layer) ? .43 : .73,
    vertexColors: Boolean(mesh.geometry.attributes.color)
  });
  const uniforms = mesh.userData.ink = {
    ...appearance(mesh, layer),
    occlusionStrength: {value: 0}, accent: {value: 0}, slab: {value: 0}, pointMm: {value: new Vector3(0, 0, 1000)}
  };
  const swept = /^(TN|LG|RT)/.test(mesh.name);
  const film = ['retinaculum', 'sheath', 'membrane', 'synovium', 'bursa'].includes(layer);
  material.defaultAttributeValues = {joinWeight: [0], occlusion: [0]};
  material.onBeforeCompile = shader => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = 'attribute float joinWeight, occlusion; varying float localJoin, cavity; varying vec3 localMm; varying vec2 strand;\n' + shader.vertexShader.replace(
      '#include <begin_vertex>', '#include <begin_vertex>\nlocalMm = position * 1000.0; localJoin = joinWeight; cavity = occlusion;' + (swept ? 'float phi = float(gl_VertexID % 12) * .523598776; strand = vec2(cos(phi),sin(phi));' : 'strand = vec2(0.);')
    );
    shader.fragmentShader = declarations + 'varying vec3 localMm; uniform vec3 pointMm; uniform float accent, slab, occlusionStrength; varying float cavity;\n' +
      shader.fragmentShader.replace('#include <normal_fragment_maps>', surface).replace('#include <opaque_fragment>', `
        // Keep high-angle specular flashes and self-shadow from drawing
        // a serrated line at the interface. Use a shared, soft diffuse
        // shoulder only on the contacting portion of the two surfaces.
        if (finish > 0. && localJoin > .35) {
          float border = smoothstep(.35, .84, localJoin);
          vec3 soft = diffuseColor.rgb * (.77 + .164*max(0., normal.z));
          outgoingLight = mix(outgoingLight, soft, .86*border);
        }
        float rim = smoothstep(.49, .96, 1.0 - abs(normal.z));
        if (finish > 0.) {
          float border = atlasKind == 2. ? .265 * rim * (1. - localJoin) : 0.;
          outgoingLight *= (1. - border) * (1. - occlusionStrength * cavity);
        }
        outgoingLight *= 1.0 + accent * (.12 + rim * .28);
        outgoingLight += vec3(.19, .24, .26) * accent * rim;
        // A visual falloff at the acquisition planes. No extrapolated tissue.
        float edge = smoothstep(48., 63., abs(localMm.y));
        outgoingLight = mix(outgoingLight, vec3(.008, .027, .034), slab * edge * .985);
        float dist = distance(localMm, pointMm);
        outgoingLight = mix(outgoingLight, vec3(.96,.19,.026), 1.-smoothstep(3.0, 3.45, dist));
        outgoingLight = mix(outgoingLight, vec3(1.), 1.-smoothstep(.15,.43, abs(dist-3.15)));
        if (${film ? 'true' : 'false'}) {
          // Grazing light on a thin membrane. Preserve the user's opacity
          // at zero.
          float grazing = smoothstep(.22, .92, 1. - abs(normal.z));
          outgoingLight *= 1. + .35 * grazing;
          diffuseColor.a *= 1. - (1. - grazing) * .22 * (1. - diffuseColor.a);
        }
        #include <opaque_fragment>
      `);
  };
  material.customProgramCacheKey = () => (swept ? 'swept' : 'solid') + (film ? 'Film' : '');
  return material;
}

// The sagittal cut is the matching label grid, not a filled-in polygon or a
// diagnostic image. Pixel runs are lossless. The scan and segmentation have
// different spacings, so all positions below use the segmentation header.
function makeSection(data) {
  const {width, height, spacingMm, columns, planes} = data;
  if (width !== 512 || height !== 119 || planes.length !== 87) throw new Error('Invalid label grid');
  const ids = new Uint8Array(width * height);
  function surface() {
    const map = new DataTexture(new Uint8Array(width * height * 4), width, height);
    map.colorSpace = SRGBColorSpace;
    return new MeshBasicMaterial({map, alphaTest: .5});
  }
  const paint = surface(), mask = surface();
  const sheet = new Mesh(new PlaneGeometry(width * spacingMm / 1000, height / 1000), paint);
  sheet.rotation.y = Math.PI / 2;
  sheet.visible = false;
  function update(index, meshes, marked) {
    sheet.visible = index != null;
    if (!sheet.visible) return;
    const plane = (columns[index] - (width - 1) / 2) * spacingMm / 1000;
    sheet.position.x = plane - .000001;
    const colors = new Map();
    for (const mesh of meshes) {
      if (!mesh.visible || !mesh.userData.pickable || mesh.material.opacity < .5) continue;
      const rgb = mesh.material.color.getHex();
      const color = rgb;
      colors.set(Number(mesh.name.slice(3)), [color >> 16, (color >> 8) & 255, color & 255, 255]);
    }
    const runs = planes[index];
    const rgba = paint.map.image.data;
    const maskPixels = mask.map.image.data;
    ids.fill(0);
    rgba.fill(0);
    maskPixels.fill(0);
    for (let n = 0; n < runs.length; n++) {
      const label = runs[n] & 127;
      if (!colors.has(label)) continue;
      const start = runs[n] >> 7, end = n + 1 < runs.length ? runs[n+1] >> 7 : ids.length;
      ids.fill(label, start, end);
      const value = marked?.name === 'SPL' + label ? 255 : 0;
      const color = colors.get(label);
      for (let i = start * 4; i < end * 4; i += 4) {
        rgba.set(color, i);
        maskPixels[i] = value;
        maskPixels[i + 3] = 255;
      }
    }
    paint.map.needsUpdate = mask.map.needsUpdate = true;
    return plane;
  }
  function pick(ray, hit) {
    if (!sheet.visible) return;
    const point = ray.intersectObject(sheet, false)[0];
    if (!point || (hit && hit.distance < point.distance)) return;
    const index = Math.floor(point.uv.y * height) * width + Math.floor(point.uv.x * width);
    if (ids[index]) return 'SPL' + ids[index];
  }
  return {sheet, mask, paint, pick, update};
}

export function makeViewer(canvas, onPick, onLoss, onAnchor, onRotate, colorFor, byId, onProject) {
  const renderer = new WebGLRenderer({canvas, alpha: true, antialias: true});
  const pixelRatio = Math.min(2, window.devicePixelRatio || 1);
  const scene = new Scene();
  const camera = new OrthographicCamera(-1, 1, 1, -1, 0.01, 20);
  const controls = new OrbitControls(camera, canvas);
  controls.minZoom = 0.25;
  controls.maxZoom = 12;
  controls.screenSpacePanning = true;
  controls.zoomToCursor = true;
  const root = new Group();
  const light = new DirectionalLight(0xfffaf5, 2.25);
  // One camera-relative soft shadow. Only opaque surfaces cast into it.
  renderer.shadowMap.type = PCFSoftShadowMap;
  light.castShadow = true;
  light.shadow.mapSize.set(1024, 1024);
  light.shadow.normalBias = .00045;
  light.shadow.bias = -.00006;
  light.shadow.intensity = .52;
  Object.assign(light.shadow.camera, {near: .05, far: 1.8});
  const rim = new DirectionalLight(0xcce2fc, 1.7);
  rim.position.set(3, 2, -4);
  const fill = new HemisphereLight(0xffffff, 0xabbed6, 1.35);
  // Orbit the key and rim with the eye. In particular an inferior view of the
  // condyles should not leave every surface facing away from the key light.
  camera.add(rim);
  scene.add(root, fill, camera, light, light.target);

  // The outline stays on during motion. Only the label needs CPU readback.
  // A label on a bounding box could point outside the bone or through a muscle.
  const mask = new WebGLRenderTarget(1, 1);
  const white = new MeshBasicMaterial({color: 0xffffff});
  const black = new MeshBasicMaterial({color: 0});
  const stroke = selectionStroke(renderer, camera);
  let drawStroke, showLabel;
  let marked, pendingLabel, cutaway, location, mapPoints;
  const points = [...byId.values()].filter(p => p.parent);
  function pointName(hit) {
    if (!hit || !mapPoints) return;
    let closest, radius = .0046;
    for (const p of points) {
      if (p.parent !== hit.object.name) continue;
      const d = new Vector3().fromArray(p.positionMm).multiplyScalar(.001).distanceTo(hit.point);
      if (d < radius) {
        radius = d;
        closest = p.id;
      }
    }
    return closest;
  }
  function renderMask(target, pixels) {
    const saved = root.children.map(mesh => [mesh, mesh.material, mesh.visible]);
    try {
      for (const [mesh] of saved) {
        if (!mesh.userData.pickable || !mesh.material.opacity || (mesh !== marked && mesh.material.opacity < .35)) mesh.visible = false;
        mesh.material = mesh === marked ? white : black;
      }
      if (cutaway) cutaway.sheet.material = cutaway.mask;
      renderer.shadowMap.autoUpdate = false;
      renderer.setRenderTarget(target);
      renderer.render(scene, camera);
      if (pixels) renderer.readRenderTargetPixels(target, 0, 0, target.width, target.height, pixels);
    } finally {
      renderer.setRenderTarget(null);
      renderer.shadowMap.autoUpdate = true;
      if (cutaway) cutaway.sheet.material = cutaway.paint;
      for (const [mesh, material, visible] of saved) {
        mesh.material = material;
        mesh.visible = visible;
      }
    }
  }
  function label() {
    if (!marked || canvas.hidden || !marked.visible || !marked.material.opacity || !marked.userData.pickable) return;
    if (location) {
      const p = new Vector3().fromArray(location.positionMm).multiplyScalar(.001);
      const inView = p.clone().project(camera);
      ray.setFromCamera(inView, camera);
      const hit = ray.intersectObject(marked, false)[0];
      if (hit && hit.point.distanceTo(p) < .003 && Math.max(Math.abs(inView.x), Math.abs(inView.y)) < 1) {
        onAnchor(location.id, (inView.x + 1)/2, (1-inView.y)/2);
      }
      return;
    }
    const width = 312, height = Math.round(width * canvas.clientHeight / canvas.clientWidth);
    if (!Number.isFinite(height) || !height || height > 720) return;
    mask.setSize(width, height);
    const pixels = new Uint8Array(width * height * 4);
    renderMask(mask, pixels);
    // Distance to the silhouette, preferring the centre of the field on ties.
    const depth = new Uint16Array(width * height);
    for (let i = width; i < depth.length; i++) {
      if (pixels[i * 4] && i % width) depth[i] = 1 + Math.min(depth[i - 1], depth[i - width]);
    }
    // Keep a valid depth-tested anchor even on thin nerves and synovial folds.
    let best = 0, score = .18;
    for (let i = depth.length - width - 1; i >= 0; i--) {
      if (!depth[i]) continue;
      const x = i % width, y = Math.floor(i / width);
      depth[i] = Math.min(depth[i], 1 + depth[i + 1], 1 + depth[i + width], width - x, height - y);
      const weight = depth[i] - .002 * Math.hypot(x - width / 2, y - height / 2);
      if (weight > score) {
        score = weight;
        best = i;
      }
    }
    if (best) onAnchor(marked.name, (best % width + .5) / width, 1 - (Math.floor(best / width) + .5) / height);
    else onAnchor(marked.name);
  }

  const cover = edgeCoverage(renderer, camera);
  let refineEdges = false, polished = false;
  function projectPosition(position) {
    const {x,y,z} = new Vector3().fromArray(position).project(camera);
    if (Math.max(Math.abs(x),Math.abs(y),Math.abs(z)) <= 1) return [(x+1)/2,(1-y)/2];
  }

  function drawScene() {
    renderer.render(scene, camera);
    if (model?.regional && onProject) onProject(projectPosition);
    if (refineEdges) cover(polished);
    if (drawStroke && marked?.visible && marked.userData.pickable && marked.material.opacity > 0) stroke(renderMask);
  }

  // Static while idle. Controls, resize and state changes share a single frame.
  let frame = 0;
  let model;
  function redraw() {
    if (frame || canvas.hidden) return;
    frame = requestAnimationFrame(() => {
      frame = 0;
      if (canvas.hidden) return;
      clearTimeout(pendingLabel);
      onAnchor(null);
      if (!movingLeg) {
        light.target.position.copy(controls.target);
        light.position.set(-.48, .54, .52).applyQuaternion(camera.quaternion).add(controls.target);
      }
      const radius = Math.max(.09, Math.min(.75, Math.max(camera.top, camera.right) / camera.zoom));
      const shadow = light.shadow.camera;
      if (shadow.right !== radius) {
        Object.assign(shadow, {left: -radius, right: radius, top: radius, bottom: -radius});
        shadow.updateProjectionMatrix();
      }
      renderer.shadowMap.autoUpdate = !movingLeg;
      drawScene();
      renderer.shadowMap.autoUpdate = true;
      if (showLabel && marked && !movingLeg) pendingLabel = setTimeout(label, 110);
    });
  }
  let region;
  function resize() {
    if (!model || !canvas.clientHeight) return;
    const w = canvas.clientWidth, h = canvas.clientHeight;
    // The tall expanded view has no side panels beside the knee.
    const box = region || model;
    const width = model.spl && canvas.closest('dialog[open]') && h > w ? box.width * .91 : box.width;
    // Leave the hip below the toolbar without shrinking the foot into the bottom controls.
    const toolbar = model.extra || model.regional ? 50 : 0;
    const bottom = model.regional ? 50 : 0;
    const span = Math.max(box.height / Math.max(1, h-toolbar-bottom), width / w);
    const padding = model.regional ? 0 : toolbar;
    camera.top = span * (h + padding) / 2;
    camera.bottom = -span * (h - padding) / 2;
    camera.right = span * w / 2;
    camera.left = -camera.right;
    // Regional controls occupy two horizontal strips. Keep the hands clear
    // of the lower row without shifting the original limb or knee views.
    if (model.regional) camera.setViewOffset(w, h, 0, (bottom-toolbar)/2, w, h);
    else camera.updateProjectionMatrix();
    // Supersample small 1x viewports as well, with a bounded render budget.
    const density = movingLeg ? Math.min(1.25, pixelRatio) : Math.min(2, Math.max(pixelRatio, Math.sqrt(1_250_000 / (w * h))));
    renderer.setSize(Math.round(w * density), Math.round(h * density), false);
    redraw();
  }
  function orient(direction = 'front', side, extension, frameBox) {
    region = frameBox;
    const offset = camera.position.clone().sub(controls.target);
    controls.target.fromArray((region || model).center);
    // The left study is a true reflected instance. The loader, contact patch,
    // attachment fields and the independent THA viewer keep their right-hand data.
    const signX = model.mirrored ? -1 : 1;
    controls.target.x *= signX;
    if (region?.ankle && (direction === 'lateral' || direction === 'medial') && canvas.clientWidth < 500) {
      // Shift the ankle target 17 mm posteriorly in the malleolar frame.
      // This keeps the heel and both bursae clear of the side controls.
      controls.target.x += signX * .017 * .6;
      controls.target.z -= .017 * .8;
    }
    if (extension) controls.target.y = extension === 'proximal' ? .023 : -.031;
    camera.position.copy(controls.target);
    if (direction === 'free') camera.position.add(offset);
    else if (region?.ankle && ['lateral','medial','front','back'].includes(direction)) {
      // The foot is turned out in the source. Use the same orthogonal
      // malleolar axes as the teaching reconstruction in limb_ankle.py.
      const axis = direction === 'lateral' || direction === 'medial';
      const sign = direction === 'medial' || direction === 'front' ? 1 : -1;
      camera.position.x += signX * sign * (axis ? 2.4 : -1.8);
      camera.position.z += sign * (axis ? 1.8 : 2.4);
    } else if (direction === 'lateral' || direction === 'medial') {
      // Source X is positive towards the model's left. Look in from the
      // outside of the selected leg for a lateral view, inside for medial.
      camera.position.x += signX * (side === 'right' ? -3 : 3) * (direction === 'lateral' ? 1 : -1);
    } else if (direction === 'dorsal' || direction === 'plantar') {
      // The metatarsal row in this pose also rolls around the long axis.
      // View the foot along the normal of the local frame in limb.py.
      const sign = direction === 'dorsal' ? 3 : -3;
      camera.position.x -= signX * .6379 * sign;
      camera.position.y += .3762 * sign;
      camera.position.z += .672 * sign;
    } else if (direction === 'quarter') {
      camera.position.x -= signX * 3 * Math.SQRT1_2;
      camera.position.z += 3 * Math.SQRT1_2;
    } else if (direction === 'oblique') {
      // In direct posterior projection, the anterior tibial and fibular
      // paths can appear to meet even though their depths differ by 17 mm.
      camera.position.x += 1.28;
      camera.position.z -= 2.71;
    } else if (direction === 'top' || direction === 'bottom') {
      // Retain the full joint and the original depth relationships.
      camera.position.y += direction === 'top' ? 3 : -3;
      camera.position.z += .001;
    } else camera.position.z += direction === 'back' ? -3 : 3;
    camera.zoom = extension === 'proximal' ? .75 : extension ? .66 : 1;
    camera.far = 20;
    controls.update();
    resize();
  }
  const observer = new ResizeObserver(resize);
  observer.observe(canvas);
  // Reuse the static world-space shadow during a leg drag. A tap is
  // full-resolution, and the release restores the eye-relative key.
  let interacting = false, movingLeg = false;
  controls.addEventListener('start', () => { interacting = true; });
  controls.addEventListener('end', () => {
    interacting = false;
    if (movingLeg) {
      movingLeg = false;
      resize();
    }
  });
  controls.addEventListener('change', () => {
    if (interacting && (model?.extra || model?.regional) && !movingLeg) {
      movingLeg = true;
      resize();
    }
    if (interacting) onRotate();
    redraw();
  });
  canvas.addEventListener('webglcontextlost', onLoss);

  // One plane in the original world frame, shared by rendering, mask and picking.
  const section = new Plane(new Vector3(-1, 0, 0));
  const ray = new Raycaster();
  let start;
  canvas.addEventListener('pointerdown', event => {
    start = event.isPrimary && !event.button ? event : null;
  });
  canvas.addEventListener('pointercancel', () => { start = null; });
  canvas.addEventListener('pointermove', event => {
    if (start && Math.hypot(start.clientX - event.clientX, start.clientY - event.clientY) > 5) start = null;
  });
  canvas.addEventListener('pointerup', event => {
    if (!start || start.pointerId !== event.pointerId) return;
    start = null;
    const rect = canvas.getBoundingClientRect();
    const p = new Vector2((event.clientX - rect.left) / rect.width * 2 - 1,
      1 - (event.clientY - rect.top) / rect.height * 2);
    ray.setFromCamera(p, camera);
    ray.far = camera.far;
    const visible = root.children.filter(m => m.visible && m.userData.pickable && m.material.opacity >= .35);
    const hit = ray.intersectObjects(visible, false)
      .find(item => !renderer.clippingPlanes.length || section.distanceToPoint(item.point) >= 0);
    let name = cutaway?.pick(ray, hit) || pointName(hit) || hit?.object.name;
    // A hairline branch may cover part of the touch pixel, leaving its
    // centre on the translucent skeleton. Only in a foot dissection let
    // a closer, unambiguous branch take precedence over that backdrop.
    const backdrop = event.pointerType === 'touch' && region?.foot &&
      hit?.object.userData.layer === 'bone' && hit.object.material.opacity < .5;
    if ((!name || backdrop) && model?.support) {
      const nearby = [];
      // Cover subpixel twigs as well as the surrounding CSS pixels.
      // Sample a second, inner ring without widening the hit area.
      const offsets = [[1,0],[-1,0],[0,1],[0,-1], [.55,0],[-.55,0],[0,.55],[0,-.55],
        [.38,.38],[.38,-.38],[-.38,.38],[-.38,-.38]];
      for (const [dx,dy] of offsets) {
        ray.setFromCamera(new Vector2(p.x+dx*2/rect.width, p.y+dy*2/rect.height), camera);
        const first = ray.intersectObjects(visible, false)[0];
        if (!first || (backdrop && (first.object.userData.layer === 'bone' || first.distance >= hit.distance))) continue;
        nearby.push(first.object.name);
      }
      if (nearby.length > 1 && new Set(nearby).size === 1 && byId.get(nearby[0])?.limb === 'course') name = nearby[0];
    }
    if (name) onPick(name);
  });

  // Cache by content URL. A model swap replaces every layer in one operation,
  // so a slow muscle request cannot join bones from another source or side.
  const loader = geometryLoader();
  const cache = new Map();
  const edges = new Map();
  async function getEdges(asset, signal) {
    if (edges.has(asset.url)) return edges.get(asset.url);
    const data = await readBytes(asset, signal);
    const decoded = unpackOverlay(data);
    edges.set(asset.url, decoded);
    return decoded;
  }
  async function load(asset, layer, signal) {
    if (cache.has(asset.url)) {
      const found = cache.get(asset.url);
      cache.delete(asset.url);
      cache.set(asset.url, found);
      return found;
    }
    const bytes = await readBytes(asset, signal);
    const gltf = await loader.parseAsync(bytes, '');
    const meshes = [];
    gltf.scene.traverse(mesh => {
      if (!mesh.isMesh) return;
      if (!mesh.geometry.attributes.normal) mesh.geometry.computeVertexNormals();
      const part = byId.get(mesh.name);
      const kind = ['teaching','context','extra','support','routes','regional'].includes(layer) ? part?.layer : layer;
      if (layer === 'regional' && part?.direction) mesh.userData.course = part.direction;
      if (!kind) throw new Error('Unknown tissue');
      mesh.material = tissue(mesh, kind, colorFor(kind, mesh.name));
      mesh.userData.layer = kind;
      meshes.push(mesh);
    });
    if (layer === 'regional' && (meshes.length !== asset.parts.length || meshes.some((m, i) =>
      m.name !== asset.parts[i] || m.userData.layer !== asset.layer))) throw new Error('Regional part mismatch');
    if (layer === 'skin') joinSkinNormals(meshes);
    if (!meshes.length) throw new Error('Empty model');
    signal.throwIfAborted();
    cache.set(asset.url, meshes);
    return meshes;
  }
  async function regionPacks(packs, signal) {
    const results = [];
    let cursor = 0;
    const worker = async () => {
      while (cursor < packs.length) {
        signal.throwIfAborted();
        const i = cursor++;
        results[i] = await load(packs[i], 'regional', signal);
      }
    };
    await Promise.all(Array.from({length: Math.min(4, packs.length)}, worker));
    return results;
  }
  async function show(next, layers, signal, sectionRequested, teaching) {
    if (sectionRequested && !cutaway) {
      const data = await readSagittal(next.sagittal, signal);
      signal.throwIfAborted();
      cutaway = makeSection(data);
      scene.add(cutaway.sheet);
    }
    const required = next.context ? ['context'] : layers.filter(layer => next[layer]);
    if (next.extra) required.push('extra');
    if (next.skin && layers.includes('skin')) required.push('skin');
    if (next.support) required.push('support');
    if (next.routes && (layers.includes('vessel') || layers.includes('nerve'))) required.push('routes');
    if (teaching && !sectionRequested && [...byId.values()].some(p =>
      p.teaching && layers.includes(p.layer))) required.push('teaching');
    const useEdges = teaching && next.spl && !sectionRequested;
    const [sets, edge, contact] = await Promise.all([
      next.regional ? regionPacks(next.packs, signal) : Promise.all(required.map(async layer => {
        try {
          return await load(next[layer], layer, signal);
        } catch (cause) {
          if (layer === 'skin') throw Object.assign(new Error('Skin unavailable', {cause}), {optionalSkin: true});
          if (layer !== 'support' && layer !== 'routes') throw cause;
          throw Object.assign(new Error('Limb teaching layer unavailable', {cause}), {optionalLimb: true});
        }
      })),
      useEdges && getEdges(next.edges, signal).catch(() => null),
      next.support && getEdges(next.contact, signal).catch(cause => {
        throw Object.assign(new Error('Limb contact overlay unavailable', {cause}), {optionalLimb: true});
      })
    ]);
    signal.throwIfAborted();
    const sourceMeshes = sets.flat().filter(mesh => mesh.name.startsWith('SPL'));
    let unavailable = useEdges && !edge;
    try {
      for (const mesh of sourceMeshes) displaySurface(mesh, edge);
    } catch {
      unavailable = true;
      for (const mesh of sourceMeshes) displaySurface(mesh, null);
    }
    // Select one representation per ID before binding muscle attachments.
    // The source cache retains all five original foot muscles for UM mode.
    const active = sets.flatMap((set, i) => next.support && required[i] === 'extra'
      ? set.filter(m => m.name !== 'UM41' && !next.retracted.includes(m.name)) : set);
    if (next.context) for (const mesh of active) fitContact(mesh, contact);
    if (useEdges || next.context) bindJunctions(active);
    root.clear();
    root.scale.x = next.mirrored ? -1 : 1;
    for (const mesh of active) {
      if (layers.includes(mesh.userData.layer) && (!next.ids || next.ids.has(mesh.name))) root.add(mesh);
    }
    // Cap inactive regional cache by buffer sizes. Current visible packs
    // stay resident, including a whole-body set explicitly chosen by the user.
    if (next.regional) {
      const current = new Set(next.packs.map(asset => asset.url));
      let free = 20 * 1024 * 1024;
      for (const [url, meshes] of [...cache].reverse()) {
        if (current.has(url)) continue;
        for (const {geometry} of meshes) {
          free -= geometry.index.array.byteLength;
          for (const value of Object.values(geometry.attributes)) free -= value.array.byteLength;
        }
        if (free >= 0) continue;
        cache.delete(url);
        for (const mesh of meshes) {
          mesh.geometry.dispose();
          mesh.material.dispose();
        }
      }
    }
    // Only keep large SPL geometries for the active density. Never mount
    // two subjects or both resolutions just to swap between them.
    if (next !== model) {
      for (const [url, meshes] of cache) {
        if (!meshes[0].name.startsWith('SPL') || next[meshes[0].userData.layer]?.url === url) continue;
        cache.delete(url);
        for (const mesh of meshes) {
          mesh.geometry.dispose();
          mesh.material.dispose();
        }
      }
    }
    if (model !== next) {
      const previous = model;
      model = next;
      region = null;
      controls.maxZoom = next.extra || next.regional ? 48 : 12;
      renderer.shadowMap.enabled = Boolean(model.fine);
      if (previous) {
        // Keep the orbit and zoom for direct density comparisons. Each scene
        // uses its own measured joint centre, with no registration of meshes.
        const offset = new Vector3().fromArray(next.center).sub(new Vector3().fromArray(previous.center));
        controls.target.add(offset);
        camera.position.add(offset);
        controls.update();
      } else orient();
    }
    return unavailable;
  }
  function style({selected, hidden, solo, opacity, pierce, reveal, labels, highlight, slice, landmark, teaching, preset, atlas}) {
    const cut = slice != null;
    polished = Boolean(atlas && (teaching || model.context || model.regional) && !cut);
    fill.intensity = polished ? 1.15 : model.fine ? 1.04 : 1.25;
    light.intensity = polished ? 2.53 : model.fine ? 2.48 : 2.4;
    rim.intensity = polished ? 1.52 : model.fine ? 1.55 : 1.45;
    light.shadow.intensity = polished ? .57 : .52;
    refineEdges = Boolean(teaching && model.spl && !cut && !landmark);
    location = landmark;
    mapPoints = teaching && (preset === 'skeleton' || Boolean(landmark));
    renderer.clippingPlanes = cut ? [section] : [];
    marked = root.children.find(mesh => mesh.name === selected);
    showLabel = labels;
    // A landmark belongs to a small region, never highlight the whole bone.
    drawStroke = !landmark && highlight === selected;
    for (const mesh of root.children) {
      mesh.visible = !hidden.has(mesh.name) && (!solo || selected === mesh.name);
      // Reuse the same indexed surface for display, labels and picking.
      // Restore both margins for solo, search and the full nerve layer.
      const web = byId.get(mesh.name)?.firstWeb;
      if (web) {
        const deep = !solo && !reveal && hidden.has('NRDC') && hidden.has('NRCW') && !hidden.has('NRDD');
        mesh.geometry.setDrawRange(deep ? web[0] : 0, deep ? web[1] : Infinity);
      }
      const material = mesh.material;
      material.color.setHex(colorFor(mesh.userData.layer, mesh.name));
      setFinish(mesh.userData.ink, polished, canvas.clientWidth < 500);
      const through = reveal ? mesh.name !== selected : pierce && mesh.userData.layer !== 'bone';
      mesh.userData.pickable = !through;
      const {accent, slab, pointMm} = mesh.userData.ink;
      mesh.userData.ink.occlusionStrength.value = solo || reveal || through ? 0 : hidden.size ? .22 : .38;
      accent.value = drawStroke && mesh === marked ? 1 : 0;
      slab.value = teaching && !cut && !solo && !landmark && !byId.get(mesh.name)?.guideType ? 1 : 0;
      if (landmark && mesh.name === selected) pointMm.value.fromArray(landmark.positionMm);
      else pointMm.value.set(0, 0, 1000);
      const alpha = (opacity.get(mesh.name) ?? 100) / 100;
      material.opacity = through ? Math.min(alpha, reveal ? (mesh.userData.layer === 'bone' ? .16 : .045) : .12) : alpha;
      // Three's OPAQUE shader forces alpha=1. Recompile only on transitions
      // across that boundary, never while dragging within the translucent range.
      const translucent = material.opacity < 1;
      if (material.transparent !== translucent) {
        material.transparent = translucent;
        material.needsUpdate = true;
      }
      material.depthWrite = !material.transparent;
      mesh.castShadow = mesh.receiveShadow = Boolean(model.fine) && !material.transparent;
    }
    if (cutaway) section.constant = cutaway.update(slice, root.children, marked) ?? 0;
    redraw();
  }
  function zoom(factor) {
    camera.zoom = Math.min(controls.maxZoom, Math.max(controls.minZoom, camera.zoom * factor));
    camera.updateProjectionMatrix();
    redraw();
  }
  function fit(id) {
    const mesh = root.children.find(child => child.name === id);
    if (!mesh) return;
    const box = new Box3().setFromObject(mesh);
    const radius = box.min.distanceTo(box.max) / 2;
    const delta = camera.position.clone().sub(controls.target);
    box.getCenter(controls.target);
    camera.position.copy(controls.target).add(delta);
    controls.update();
    const room = Math.min(camera.right, model.regional
      ? camera.top * (1 - 50 / Math.max(100, canvas.clientHeight)) : camera.top);
    zoom(.85 * room / (radius * camera.zoom));
  }
  function surface(id, tibia) {
    const mesh = root.children.find(child => child.name === id);
    const vertices = mesh.geometry.attributes.position;
    const box = new Box3(), point = new Vector3();
    const level = model.center[1];
    for (let i = 0; i < vertices.count; i++) {
      point.fromBufferAttribute(vertices, i);
      if (Math.abs(point.y - level) < .05) box.expandByPoint(point);
    }
    box.getCenter(controls.target);
    controls.target.y = level;
    camera.position.copy(controls.target);
    camera.position.y += tibia ? 3 : -3;
    camera.position.z += .001;
    // Limit this view to the joint end. Otherwise orthographic projection
    // also shows the femoral head behind the condyles. Geometry is unmodified.
    camera.far = 3.055;
    controls.update();
    zoom(Math.min(camera.right, camera.top) / (.067 * camera.zoom));
  }
  function isSurface() {
    return camera.far < 20;
  }
  return {show, style, orient, zoom, resize, fit, surface, isSurface};
}

export function geometryLoader() {
  // All registered models carry a single embedded buffer, with no linked textures.
  const manager = new LoadingManager().setURLModifier(() => {
    throw new Error('Anatomy files cannot load external resources');
  });
  return new GLTFLoader(manager);
}

async function verifiedBytes(asset, signal, name) {
  if (!name || !/^[a-f0-9]{64}$/.test(asset.transportSha256) ||
      asset.transportSha256.slice(0, 16) !== name[1] ||
      !Number.isSafeInteger(asset.bytes) || asset.bytes <= 0 || asset.bytes > 8_000_000) {
    throw new Error('Unexpected anatomy model URL or digest');
  }
  const response = await fetch(asset.url, {signal, mode: 'same-origin', credentials: 'omit',
    redirect: 'error', referrerPolicy: 'no-referrer'});
  if (response.status !== 200 || !response.body) throw new Error('GLB request failed');
  const reader = response.body.getReader();
  const data = new Uint8Array(asset.bytes);
  let offset = 0;
  try {
    while (true) {
      const {done, value} = await reader.read();
      if (done) break;
      if (value.byteLength > data.length - offset) {
        await reader.cancel();
        throw new Error('Invalid anatomy model bytes');
      }
      data.set(value, offset);
      offset += value.byteLength;
    }
  } finally {
    reader.releaseLock();
  }
  if (offset !== asset.bytes) throw new Error('Invalid anatomy model bytes');
  const bytes = data.buffer;
  // Verify the exact transport before passing any geometry to the decoder.
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
  const hex = Array.from(digest, n => n.toString(16).padStart(2, '0')).join('');
  if (hex !== asset.transportSha256) throw new Error('Invalid anatomy model bytes');
  return bytes;
}

export async function readSagittal(asset, signal) {
  if (asset.codec === undefined) {
    const response = await fetch(asset.url, {signal});
    if (!response.ok) throw new Error('Section unavailable');
    return response.json();
  }
  if (asset.codec !== 'spl-run-delta-v1') throw new Error('Unknown SPL sagittal codec');
  const name = /^\/assets\/anatomy-spl-sagittal-([a-f0-9]{16})\.json$/.exec(asset.url);
  const bytes = await verifiedBytes(asset, signal, name);
  signal.throwIfAborted();
  const {planeDeltas, ...grid} = JSON.parse(new TextDecoder().decode(bytes));
  grid.planes = planeDeltas.map(deltas => {
    let run = 0;
    return deltas.map(delta => (run += delta));
  });
  return grid;
}

export async function readBytes(asset, signal) {
  const name = /^\/assets\/anatomy-[a-z0-9-]+-([a-f0-9]{16})\.(?:glb(?:\.pack\.gz|\.gz)?|bin\.gz)$/.exec(asset.url);
  // The regional controller verifies its full SHA-256 for both R2 and local bundles.
  let bytes = asset.read ? await asset.read(signal) : await verifiedBytes(asset, signal, name);
  if (new DataView(bytes).getUint16(0) === 0x1f8b) {
    const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
    bytes = await new Response(stream).arrayBuffer();
  }
  if (asset.glbBytes && bytes.byteLength !== asset.glbBytes) throw new Error('Unexpected GLB length');
  signal.throwIfAborted();
  return asset.packed ? reorder(new Uint8Array(bytes), true, asset.locality).buffer : bytes;
}

function unpackOverlay(data) {
  const size = new DataView(data).getUint32(0, true);
  const {parts, stepMm} = JSON.parse(new TextDecoder().decode(new Uint8Array(data, 4, size)));
  const decoded = {data, parts, stepMm, start: size+4};
  return decoded;
}

// A procedure owns its geometry. It can section or animate it without
// invalidating the atlas cache or touching the original mesh buffers.
export async function procedureSurfaces(model, ids, signal, progress) {
  let received = 0;
  const meshes = new Map();
  const loader = geometryLoader();
  const [contact, ...groups] = await Promise.all(['contact', 'context', 'extra', 'routes', 'skin'].map(async layer => {
    const bytes = await readBytes(model[layer], signal);
    progress?.(++received, 5);
    return layer === 'contact' ? unpackOverlay(bytes) : (await loader.parseAsync(bytes, '')).scene;
  }));
  signal.throwIfAborted();
  for (const group of groups) group.traverse(mesh => {
    if (!mesh.isMesh || !ids.has(mesh.name)) return;
    fitContact(mesh, contact);
    const geometry = mesh.geometry;
    if (!geometry.attributes.normal) geometry.computeVertexNormals();
    geometry.scale(1000, 1000, 1000);
    meshes.set(mesh.name, geometry);
  });
  if (meshes.size !== ids.size) throw new Error('Missing procedure surface');
  return meshes;
}

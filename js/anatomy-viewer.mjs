import {
  Box3, DirectionalLight, Group, HemisphereLight, MeshBasicMaterial, MeshStandardMaterial,
  OrthographicCamera, PCFSoftShadowMap, Plane, Raycaster, Scene, Vector2, Vector3, WebGLRenderer, WebGLRenderTarget
} from 'three';
import {OrbitControls} from 'three/addons/controls/OrbitControls.js';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';

// Keep the tissue colour and baked visibility on the selected surface.
// With an orthographic camera the viewing direction is constant in eye space.
function tissue(mesh, layer) {
  const material = new MeshStandardMaterial({
    color: {bone: 0xf0dfc8, muscle: 0xb94e42, fascia: 0xf3cc86}[layer],
    roughness: layer === 'bone' ? .64 : .69,
    vertexColors: Boolean(mesh.geometry.attributes.color)
  });
  const accent = mesh.userData.accent = {value: 0};
  material.onBeforeCompile = shader => {
    shader.uniforms.accent = accent;
    shader.fragmentShader = 'uniform float accent;\n' + shader.fragmentShader.replace(
      '#include <opaque_fragment>',
      'float rim = 1.0 - abs(normal.z);\n' +
      'outgoingLight = mix(outgoingLight, vec3(0.017, 0.68, 0.63), accent * (0.09 + 0.84 * smoothstep(0.24, 0.83, rim)));\n' +
      '#include <opaque_fragment>'
    );
  };
  return material;
}

export function makeViewer(canvas, onPick, onLoss, onAnchor, onRotate) {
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
  const light = new DirectionalLight(0xfff4e2, 2.25);
  // One camera-relative soft shadow. Only opaque surfaces cast into it.
  renderer.shadowMap.type = PCFSoftShadowMap;
  light.castShadow = true;
  light.shadow.mapSize.set(1024, 1024);
  light.shadow.normalBias = .00045;
  light.shadow.bias = -.00006;
  light.shadow.intensity = .58;
  Object.assign(light.shadow.camera, {near: .05, far: 1.8});
  const rim = new DirectionalLight(0xc4eaff, 1.7);
  rim.position.set(3, 2, -4);
  const fill = new HemisphereLight(0xffffff, 0xabbed6, 1.35);
  // Orbit the key and rim with the eye. In particular an inferior view of the
  // condyles should not leave every surface facing away from the key light.
  camera.add(rim);
  scene.add(root, fill, camera, light, light.target);

  // At rest only, render the pickable surfaces to a small depth-tested mask.
  // A label on a bounding box could point outside the bone or through a muscle.
  const mask = new WebGLRenderTarget(1, 1);
  const white = new MeshBasicMaterial({color: 0xffffff});
  const black = new MeshBasicMaterial({color: 0});
  let marked, pendingLabel;
  function label() {
    if (!marked || canvas.hidden || !marked.visible || !marked.userData.pickable) return;
    const width = 180, height = Math.round(width * canvas.clientHeight / canvas.clientWidth);
    if (!Number.isFinite(height) || !height || height > 720) return;
    mask.setSize(width, height);
    const pixels = new Uint8Array(width * height * 4);
    const saved = root.children.map(mesh => [mesh, mesh.material, mesh.visible]);
    try {
      for (const [mesh] of saved) {
        if (!mesh.userData.pickable) mesh.visible = false;
        mesh.material = mesh === marked ? white : black;
      }
      renderer.shadowMap.autoUpdate = false;
      renderer.setRenderTarget(mask);
      renderer.render(scene, camera);
      renderer.readRenderTargetPixels(mask, 0, 0, width, height, pixels);
    } finally {
      renderer.setRenderTarget(null);
      renderer.shadowMap.autoUpdate = true;
      for (const [mesh, material, visible] of saved) {
        mesh.material = material;
        mesh.visible = visible;
      }
    }
    // Distance to the silhouette, preferring the centre of the field on ties.
    const depth = new Uint16Array(width * height);
    for (let i = width; i < depth.length; i++) {
      if (pixels[i * 4] && i % width) depth[i] = 1 + Math.min(depth[i - 1], depth[i - width]);
    }
    // Leave room for a 5 CSS pixel marker even at a thin occlusion edge.
    let best = 0, score = Math.max(1, 6 * width / canvas.clientWidth);
    for (let i = depth.length - width - 1; i >= 0; i--) {
      if (!depth[i]) continue;
      const x = i % width, y = Math.floor(i / width);
      depth[i] = Math.min(depth[i], 1 + depth[i + 1], 1 + depth[i + width], width - x, height - y);
      const weight = depth[i] - .01 * Math.hypot(x - width / 2, y - height / 2);
      if (weight > score) {
        score = weight;
        best = i;
      }
    }
    if (best) onAnchor(marked.name, (best % width + .5) / width, 1 - (Math.floor(best / width) + .5) / height);
    else onAnchor(marked.name);
  }

  // Static while idle. Controls, resize and state changes share a single frame.
  let frame = 0;
  let model, inspecting = false;
  function redraw() {
    if (frame || canvas.hidden) return;
    frame = requestAnimationFrame(() => {
      frame = 0;
      if (canvas.hidden) return;
      clearTimeout(pendingLabel);
      onAnchor(null);
      light.target.position.copy(controls.target);
      light.position.set(-.48, .54, .52).applyQuaternion(camera.quaternion).add(controls.target);
      const radius = Math.max(.09, Math.min(.75, Math.max(camera.top, camera.right) / camera.zoom));
      const shadow = light.shadow.camera;
      if (shadow.right !== radius) {
        Object.assign(shadow, {left: -radius, right: radius, top: radius, bottom: -radius});
        shadow.updateProjectionMatrix();
      }
      renderer.render(scene, camera);
      if (marked) pendingLabel = setTimeout(label, 110);
    });
  }
  function resize() {
    if (!model || !canvas.clientHeight) return;
    const w = canvas.clientWidth, h = canvas.clientHeight;
    const half = Math.max(model.height, model.width * h / w) / 2;
    camera.top = half;
    camera.bottom = -half;
    camera.right = half * w / h;
    camera.left = -camera.right;
    camera.updateProjectionMatrix();
    // Supersample small 1x viewports as well, with a bounded render budget.
    const density = Math.min(2, Math.max(pixelRatio, Math.sqrt(1_250_000 / (w * h))));
    renderer.setSize(Math.round(w * density), Math.round(h * density), false);
    redraw();
  }
  function orient(direction = 'front', side) {
    controls.target.fromArray(model.center);
    camera.position.copy(controls.target);
    if (direction === 'lateral' || direction === 'medial') {
      // Source X is positive towards the model's left. Look in from the
      // outside of the selected leg for a lateral view, inside for medial.
      camera.position.x += (side === 'right' ? -3 : 3) * (direction === 'lateral' ? 1 : -1);
    } else camera.position.z += direction === 'back' ? -3 : 3;
    camera.zoom = 1;
    camera.far = 20;
    controls.update();
    resize();
  }
  const observer = new ResizeObserver(resize);
  observer.observe(canvas);
  let interacting = false;
  controls.addEventListener('start', () => { interacting = true; });
  controls.addEventListener('end', () => { interacting = false; });
  controls.addEventListener('change', () => {
    if (interacting && !inspecting) onRotate();
    redraw();
  });
  canvas.addEventListener('webglcontextlost', onLoss);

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
    if (inspecting || !start || start.pointerId !== event.pointerId) return;
    start = null;
    const rect = canvas.getBoundingClientRect();
    const p = new Vector2((event.clientX - rect.left) / rect.width * 2 - 1,
      1 - (event.clientY - rect.top) / rect.height * 2);
    ray.setFromCamera(p, camera);
    ray.far = camera.far;
    const hit = ray.intersectObjects(root.children.filter(m => m.visible && m.userData.pickable), false)[0];
    if (hit) onPick(hit.object.name);
  });

  // Cache by content URL. A model swap replaces every layer in one operation,
  // so a slow muscle request cannot join bones from another source or side.
  const loader = new GLTFLoader();
  const cache = new Map();
  async function load(asset, layer, signal, store = cache) {
    if (store.has(asset.url)) return store.get(asset.url);
    const response = await fetch(asset.url, {signal});
    if (!response.ok) throw new Error('GLB request failed');
    let bytes = await response.arrayBuffer();
    // Some static hosts already decode gzip on the wire.
    if (new DataView(bytes).getUint16(0) === 0x1f8b) {
      const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
      bytes = await new Response(stream).arrayBuffer();
    }
    if (asset.glbBytes && bytes.byteLength !== asset.glbBytes) throw new Error('Unexpected GLB length');
    signal.throwIfAborted();
    const gltf = await loader.parseAsync(bytes, '');
    const meshes = [];
    gltf.scene.traverse(mesh => {
      if (!mesh.isMesh) return;
      if (!mesh.geometry.attributes.normal) mesh.geometry.computeVertexNormals();
      mesh.material = tissue(mesh, layer);
      mesh.userData.layer = layer;
      meshes.push(mesh);
    });
    if (!meshes.length) throw new Error('Empty model');
    signal.throwIfAborted();
    store.set(asset.url, meshes);
    return meshes;
  }
  async function show(next, layers, signal) {
    const sets = await Promise.all(layers.map(layer => load(next[layer], layer, signal)));
    signal.throwIfAborted();
    root.clear();
    root.add(...sets.flat());
    if (model !== next) {
      const previous = model;
      model = next;
      const fine = model.fine;
      renderer.shadowMap.enabled = Boolean(fine);
      fill.intensity = fine ? .85 : 1.25;
      light.intensity = fine ? 2.88 : 2.4;
      rim.intensity = fine ? 1.9 : 1.65;
      if (previous) {
        // Keep the orbit and zoom for direct density comparisons. Each scene
        // uses its own measured joint centre, with no registration of meshes.
        const offset = new Vector3().fromArray(next.center).sub(new Vector3().fromArray(previous.center));
        controls.target.add(offset);
        camera.position.add(offset);
        controls.update();
      } else orient();
    }
  }
  function style({selected, hidden, solo, opacity, pierce, labels}) {
    marked = labels ? root.children.find(mesh => mesh.name === selected) : null;
    for (const mesh of root.children) {
      mesh.visible = !hidden.has(mesh.name) && (!solo || selected === mesh.name);
      const material = mesh.material;
      const through = pierce && mesh.userData.layer !== 'bone';
      mesh.userData.pickable = !through;
      mesh.userData.accent.value = mesh.name === selected && !solo ? 1 : 0;
      material.opacity = through ? .12 : (opacity.get(mesh.name) ?? 100) / 100;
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
    zoom(.85 * Math.min(camera.right, camera.top) / (radius * camera.zoom));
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
  // Move the existing canvas into the dialog. Only one mesh is attached,
  // including during rapid switches or when returning to the three-layer view.
  const surfaces = new Map();
  function closeUp(part, slot) {
    const meshes = root.children.slice();
    const original = meshes.find(m => m.name === part.id);
    const snapshot = {
      model, target: controls.target.clone(), position: camera.position.clone(),
      zoom: camera.zoom, far: camera.far, parent: canvas.parentNode, next: canvas.nextSibling
    };
    const bone = part.layer === 'bone';
    const level = model.center[1];
    const baseline = original.clone(false);
    baseline.material = tissue(baseline, part.layer);
    const key = part.key, sign = part.side === 'right' ? -1 : 1;
    let current, centre;
    const span = {patella: .058, fibula: .063, tibia: .108, femur: .115}[key] || .105;
    const direction = new Vector3(0, 0, 1);
    if (key === 'patella' || /^(popliteus|semimembranosus|semitendinosus|gastrocnemius)/.test(key)) direction.z = -1;
    if (key === 'tibia' || key === 'femur') direction.set(0, key === 'tibia' ? 1 : -1, .001);
    if (key === 'fibula') direction.set(sign, .5, .25);
    if (/^(iliotibial|biceps|vastus-lateralis)/.test(key)) direction.set(sign, 0, .15);
    if (/^(sartorius|vastus-medialis)/.test(key)) direction.set(-sign, 0, .4);
    direction.normalize().multiplyScalar(3);
    inspecting = true;
    clearTimeout(pendingLabel);
    marked = null;
    slot.append(canvas);
    renderer.localClippingEnabled = true;
    model = {width: span, height: bone ? span : .128, fine: true};

    function reset() {
      controls.target.copy(centre);
      camera.position.copy(centre).add(direction);
      camera.zoom = 1;
      camera.far = 20;
      controls.update();
      resize();
    }
    function display(mesh) {
      const geometry = mesh.geometry;
      if (!geometry.boundingBox) geometry.computeBoundingBox();
      const box = geometry.boundingBox;
      const end = key === 'femur' ? box.min.y : box.max.y;
      const low = !bone ? level - .075 : key === 'femur' ? end : end - .075;
      const high = !bone ? level + .075 : key === 'femur' ? end + .075 : end;
      const planes = [new Plane(new Vector3(0, 1, 0), -low), new Plane(new Vector3(0, -1, 0), high)];
      mesh.material.clippingPlanes = key === 'patella' ? null : planes;
      mesh.material.clipShadows = true;
      mesh.visible = mesh.castShadow = mesh.receiveShadow = true;
      root.clear();
      root.add(mesh);
      // For 3.0 soft tissue keep exactly the same camera. Each independent
      // 2009 bone is centred from its own extrema, never registered to 3.0.
      if (bone || !centre) {
        const local = new Box3(), point = new Vector3();
        const positions = geometry.attributes.position;
        for (let i = 0; i < positions.count; i++) {
          point.fromBufferAttribute(positions, i);
          if (point.y >= low && point.y <= high) local.expandByPoint(point);
        }
        const next = local.getCenter(new Vector3());
        if (centre) {
          const delta = next.clone().sub(centre);
          camera.position.add(delta);
          controls.target.add(delta);
        }
        centre = next;
      }
      if (!current) reset();
      else {
        controls.update();
        redraw();
      }
      current = mesh;
    }
    display(baseline);
    return {
      reset,
      standard: () => display(baseline),
      async replace(asset, signal) {
        const loaded = await load(asset, part.layer, signal, surfaces);
        signal.throwIfAborted();
        if (loaded.length !== 1 || loaded[0].name !== part.id) throw new Error('Structure mismatch');
        display(loaded[0]);
        // Bounded GPU cache. Eviction never disposes the main atlas buffers.
        surfaces.delete(asset.url);
        surfaces.set(asset.url, loaded);
        while (surfaces.size > 2) {
          const oldest = surfaces.keys().next().value;
          for (const mesh of surfaces.get(oldest)) {
            mesh.material.dispose();
            mesh.geometry.dispose();
          }
          surfaces.delete(oldest);
        }
      },
      close() {
        root.clear();
        root.add(...meshes);
        baseline.material.dispose();
        renderer.localClippingEnabled = false;
        snapshot.parent.insertBefore(canvas, snapshot.next);
        model = snapshot.model;
        controls.target.copy(snapshot.target);
        camera.position.copy(snapshot.position);
        camera.zoom = snapshot.zoom;
        camera.far = snapshot.far;
        controls.update();
        inspecting = false;
        resize();
      }
    };
  }
  return {show, style, orient, zoom, resize, fit, surface, isSurface, closeUp};
}

import {
  Box3, Color, DirectionalLight, Group, HemisphereLight, MeshStandardMaterial,
  OrthographicCamera, Raycaster, Scene, Vector2, Vector3, WebGLRenderer
} from 'three';
import {OrbitControls} from 'three/addons/controls/OrbitControls.js';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';

export function makeViewer(canvas, onPick, onLoss) {
  const renderer = new WebGLRenderer({canvas, alpha: true, antialias: true});
  renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
  const scene = new Scene();
  const camera = new OrthographicCamera(-1, 1, 1, -1, 0.01, 20);
  const controls = new OrbitControls(camera, canvas);
  controls.minZoom = 0.25;
  controls.maxZoom = 12;
  controls.screenSpacePanning = true;
  const root = new Group();
  const light = new DirectionalLight(0xfff4e2, 2.25);
  light.position.set(-4, 6, 5);
  const rim = new DirectionalLight(0xc4eaff, 1.7);
  rim.position.set(3, 2, -4);
  const fill = new HemisphereLight(0xffffff, 0xabbed6, 1.35);
  // Orbit the key and rim with the eye. In particular an inferior view of the
  // condyles should not leave every surface facing away from the key light.
  camera.add(light, rim);
  scene.add(root, fill, camera);

  // Static while idle. Controls, resize and state changes share a single frame.
  let frame = 0;
  let model;
  function redraw() {
    if (frame || canvas.hidden) return;
    frame = requestAnimationFrame(() => {
      frame = 0;
      if (!canvas.hidden) renderer.render(scene, camera);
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
    renderer.setSize(w, h, false);
    redraw();
  }
  function orient(back = false) {
    controls.target.fromArray(model.center);
    camera.position.copy(controls.target);
    camera.position.z += back ? -3 : 3;
    camera.zoom = 1;
    camera.far = 20;
    controls.update();
    resize();
  }
  const observer = new ResizeObserver(resize);
  observer.observe(canvas);
  controls.addEventListener('change', redraw);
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
    if (!start || start.pointerId !== event.pointerId) return;
    start = null;
    const rect = canvas.getBoundingClientRect();
    const p = new Vector2((event.clientX - rect.left) / rect.width * 2 - 1,
      1 - (event.clientY - rect.top) / rect.height * 2);
    ray.setFromCamera(p, camera);
    const hit = ray.intersectObjects(root.children, false).find(item => item.object.visible);
    if (hit) onPick(hit.object.name);
  });

  // Cache by content URL. A model swap replaces every layer in one operation,
  // so a slow muscle request cannot join bones from another source or side.
  const loader = new GLTFLoader();
  const cache = new Map();
  async function load(asset, layer, signal) {
    if (cache.has(asset.url)) return cache.get(asset.url);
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
      mesh.material = new MeshStandardMaterial({
        roughness: layer === 'bone' ? .62 : .74,
        vertexColors: Boolean(mesh.geometry.attributes.color)
      });
      mesh.userData.layer = layer;
      mesh.userData.base = new Color(layer === 'bone' ? 0xf1dfc7 : 0xc8564d);
      meshes.push(mesh);
    });
    if (!meshes.length) throw new Error('Empty model');
    signal.throwIfAborted();
    cache.set(asset.url, meshes);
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
      fill.intensity = fine ? 1.0 : 1.35;
      light.intensity = fine ? 2.65 : 2.25;
      rim.intensity = fine ? 2.15 : 1.7;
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
  function style({selected, hidden, solo, opacity, layers}) {
    for (const mesh of root.children) {
      mesh.visible = !hidden.has(mesh.name) && (!solo || selected === mesh.name);
      const material = mesh.material;
      if (mesh.name === selected && !solo) material.color.setHex(0x39c9cb);
      else material.color.copy(mesh.userData.base);
      const muscle = mesh.userData.layer === 'muscle';
      const overlay = muscle && layers.has('bone') && selected !== mesh.name;
      const baseOpacity = overlay ? (model.fine ? 84 : 65) : 100;
      material.opacity = (opacity.get(mesh.name) ?? baseOpacity) / 100;
      material.transparent = material.opacity < 1;
      material.depthWrite = !material.transparent;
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
  return {show, style, orient, zoom, resize, fit, surface, isSurface};
}

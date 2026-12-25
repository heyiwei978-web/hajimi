import {createHash} from 'node:crypto';
import {existsSync, mkdirSync, readFileSync, renameSync, writeFileSync} from 'node:fs';

const read = path => readFileSync(new URL(path, import.meta.url), 'utf8');
const digest = bytes => createHash('sha256').update(bytes).digest('hex');

// Native ESM, no inline import map or runtime CDN. Pin the five transitive
// modules to their actual bytes, including the resolved child URLs.
function publishViewer(emit) {
  const root = '../node_modules/three/';
  // The navigation audit also builds a clean copy with no node_modules.
  if (!existsSync(new URL('../node_modules/', import.meta.url))) return null;
  const license = '/*\n' + read(root + 'LICENSE') + '*/\n';
  const core = emit('core.js', license + read(root + 'build/three.core.min.js'));
  const three = emit('three.js', read(root + 'build/three.module.min.js').replaceAll('./three.core.min.js', core));
  const addon = file => read(root + 'examples/jsm/' + file).replaceAll("from 'three'", "from '" + three + "'");
  const utils = emit('geometry.js', addon('utils/BufferGeometryUtils.js'));
  const loader = emit('gltf.js', addon('loaders/GLTFLoader.js').replace('../utils/BufferGeometryUtils.js', utils));
  const orbit = emit('orbit.js', addon('controls/OrbitControls.js'));
  return emit('viewer.js', read('../js/anatomy-viewer.mjs')
    .replace("from 'three'", "from '" + three + "'")
    .replace('three/addons/loaders/GLTFLoader.js', loader)
    .replace('three/addons/controls/OrbitControls.js', orbit));
}

export function publishAnatomy(directory) {
  const assets = new URL('assets/', directory);
  mkdirSync(assets, {recursive: true});
  function emit(file, bytes) {
    const name = 'anatomy-' + file.replace('.', '-' + digest(bytes).slice(0, 16) + '.');
    writeFileSync(new URL(name, assets), bytes);
    return '/assets/' + name;
  }
  const manifest = JSON.parse(read('../content/anatomy/manifest.json'));
  if (manifest.tree !== 'IS-A' || manifest.review !== 'pending' ||
      Object.keys(manifest.models).sort().join() !== 'body,left,right') {
    throw new Error('Incomplete anatomy manifest');
  }
  const viewer = publishViewer(emit);
  for (const [view, model] of Object.entries(manifest.models)) {
    if (!['body','left','right'].includes(view)) throw new Error('Unknown anatomy view');
    for (const layer of view === 'body' ? ['bone','poster'] : ['bone','muscle','poster']) {
      const file = view + '-' + layer + (layer === 'poster' ? '.webp' : '.glb');
      const bytes = readFileSync(new URL('../content/anatomy/' + file, import.meta.url));
      if (digest(bytes) !== model[layer].sha256) throw new Error('Anatomy digest mismatch: ' + file);
      model[layer].url = emit(file, bytes);
    }
  }
  const url = emit('manifest.json', JSON.stringify(manifest));
  // Keep the small bilingual directory available even if model requests fail.
  const parts = manifest.parts.map(({id, representation, en, zh, side, region, layer, key, sources}) =>
    ({id, representation, en, zh, side, region, layer, key,
      elements: sources.length === 1 ? sources[0].element : sources.length + ' 个元素'}));
  const data = JSON.stringify({viewer, parts, models: manifest.models}).replaceAll('<', '\\u003c');
  const page = new URL('anatomy.html', directory);
  const html = readFileSync(page, 'utf8').replace('MANIFEST_URL', url).replace('ANATOMY_DATA', () => data);
  writeFileSync(page, html);
  mkdirSync(new URL('anatomy/', directory), {recursive: true});
  renameSync(page, new URL('anatomy/index.html', directory));
}

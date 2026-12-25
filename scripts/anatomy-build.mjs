import {createHash} from 'node:crypto';
import {gunzipSync} from 'node:zlib';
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
  const detail = JSON.parse(read('../content/anatomy/detail/manifest.json'));
  if (detail.archive !== '20110915' || detail.review !== 'pending' || detail.parts.length !== 34 ||
      !/^[0-9a-f]{64}$/.test(detail.inputs['BodyParts3D_3.0_obj_95.zip']) ||
      Object.keys(detail.models).sort().join() !== 'left,right') {
    throw new Error('Incomplete detailed anatomy manifest');
  }
  function publishModels(source, fine) {
    for (const [view, model] of Object.entries(source.models)) {
      const layers = view === 'body' ? ['bone','poster'] : ['bone','muscle','fascia','poster'];
      for (const layer of layers) {
        const compressed = fine && (layer === 'muscle' || layer === 'fascia');
        const ext = layer === 'poster' ? '.webp' : compressed ? '.glb.gz' : '.glb';
        const name = view + '-' + layer + ext;
        const file = (fine ? 'detail/' : '') + name;
        const bytes = readFileSync(new URL('../content/anatomy/' + file, import.meta.url));
        const asset = model[layer];
        if (digest(bytes) !== asset.sha256 || bytes.length !== asset.bytes ||
            (compressed && digest(gunzipSync(bytes)) !== asset.glbSha256)) {
          throw new Error('Anatomy digest mismatch: ' + file);
        }
        asset.url = emit((fine ? 'detail-' : '') + name, bytes);
      }
    }
  }
  publishModels(manifest, false);
  publishModels(detail, true);
  // Keep metadata and the 34 optional surfaces out of the initial request.
  const focus = JSON.parse(read('../content/anatomy/focus/manifest.json'));
  if (focus.review !== 'pending' || Object.keys(focus.parts).length !== detail.parts.length) {
    throw new Error('Incomplete anatomy close-ups');
  }
  for (const part of detail.parts) {
    const entry = focus.parts[part.id];
    const name = part.id + '.glb.gz';
    const bytes = readFileSync(new URL('../content/anatomy/focus/' + name, import.meta.url));
    if (entry.review !== 'pending' || entry.layer !== part.layer || entry.side !== part.side ||
        entry.source !== (part.layer === 'bone' ? '20090209' : '20110915') ||
        bytes.length !== entry.bytes || digest(bytes) !== entry.digest ||
        digest(gunzipSync(bytes)) !== entry.glbSha256) {
      throw new Error('Anatomy close-up mismatch: ' + name);
    }
    entry.url = emit('focus-' + name, bytes);
  }
  const focusUrl = emit('focus.json', JSON.stringify(focus));
  const url = emit('manifest.json', JSON.stringify(manifest));
  const detailedUrl = emit('detail-manifest.json', JSON.stringify(detail));
  // Keep the small bilingual directory available even if model requests fail.
  const parts = manifest.parts.map(({id, representation, en, zh, side, region, layer, key, sources}) =>
    ({id, representation, en, zh, side, region, layer, key,
      elements: sources.length === 1 ? sources[0].element : sources.length + ' 个元素'}));
  for (const model of Object.values(detail.models)) model.fine = true;
  const data = JSON.stringify({viewer, parts, models: manifest.models, detailed: detail.models}).replaceAll('<', '\\u003c');
  const page = new URL('anatomy.html', directory);
  const html = readFileSync(page, 'utf8').replace('MANIFEST_URL', url)
    .replace('FOCUS_URL', focusUrl).replace('DETAIL_URL', detailedUrl).replace('ANATOMY_DATA', () => data);
  writeFileSync(page, html);
  mkdirSync(new URL('anatomy/', directory), {recursive: true});
  renameSync(page, new URL('anatomy/index.html', directory));
}

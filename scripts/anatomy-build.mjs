import {createHash} from 'node:crypto';
import {publishRegional} from './anatomy-body.mjs';
import {writeStudy} from './anatomy-data.mjs';
import {reorder} from '../js/anatomy-transport.mjs';
import {gunzipSync} from 'node:zlib';
import {modelInventory, packLimb, verifyBytes} from './anatomy-models.mjs';
import {existsSync, mkdirSync, readdirSync, readFileSync, renameSync, writeFileSync} from 'node:fs';

const read = path => readFileSync(new URL(path, import.meta.url), 'utf8');
const digest = bytes => createHash('sha256').update(bytes).digest('hex');

// Native ESM, no inline import map or runtime CDN. Pin the transitive
// modules to their actual bytes, including the resolved child URLs.
function publishViewer(emit, reader) {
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
  const transport = emit('transport.js', read('../js/anatomy-transport.mjs'));
  const surface = emit('materials.js', read('../js/anatomy-materials.mjs').replace("from 'three'", "from '" + three + "'"));
  const viewer = emit('viewer.js', read('../js/anatomy-viewer.mjs')
    .replace('./anatomy-materials.mjs', surface)
    .replace('./anatomy-transport.mjs', transport)
    .replace("from 'three'", "from '" + three + "'")
    .replace('three/addons/loaders/GLTFLoader.js', loader)
    .replace('three/addons/controls/OrbitControls.js', orbit));
  const instruments = emit('instruments.js', read('../js/anatomy-instruments.mjs')
    .replace("from 'three'", "from '" + three + "'"));
  const studio = emit('studio.js', read('../js/anatomy-studio.mjs')
    .replace('./anatomy-materials.mjs', surface)
    .replace("from 'three'", "from '" + three + "'"));
  const tissue = emit('tissue.js', read('../js/anatomy-tissue.mjs')
    .replace("from 'three'", "from '" + three + "'"));
  const exposure = emit('exposure.js', read('../js/anatomy-exposure.mjs')
    .replace('./anatomy-tissue.mjs', tissue)
    .replace('./anatomy-instruments.mjs', instruments)
    .replace('./anatomy-studio.mjs', studio)
    .replace("from 'three'", "from '" + three + "'"));
  const stage = emit('stage.js', read('../js/anatomy-stage.mjs')
    .replace('./anatomy-exposure.mjs', exposure)
    .replace('./anatomy-instruments.mjs', instruments)
    .replace('./anatomy-studio.mjs', studio)
    .replace('./anatomy-viewer.mjs', viewer)
    .replace("from 'three'", "from '" + three + "'"));
  const player = emit('player.js', read('../js/anatomy-player.mjs')
    .replace('./anatomy-json.mjs', reader)
    .replace('./anatomy-stage.mjs', stage));
  return {viewer, player};
}

// Each run packs its first pixel and a seven-bit label. Differences are per
// plane, so no pixel or label is rounded and the first run stays absolute.
function sagittalDeltas(bytes, spl) {
  const {planes, ...header} = JSON.parse(bytes);
  const labels = new Set([0, ...spl.parts.map(part => part.label)]);
  if (header.notice !== spl.notice || header.width !== 512 || header.height !== 119 ||
      header.spacingMm !== spl.labelSpacingMm[0] || planes.length !== 87 ||
      JSON.stringify(header.columns) !== JSON.stringify(spl.sagittal.columns)) {
    throw new Error('Invalid SPL sagittal metadata');
  }
  const planeDeltas = planes.map(plane => {
    if (!plane.length) throw new Error('Empty SPL sagittal plane');
    return plane.map((run, i) => {
      const previous = i ? plane[i - 1] : 0;
      if (!Number.isSafeInteger(run) || run < 0 || run >= header.width * header.height * 128 ||
          !labels.has(run & 127) || (i ? (run >> 7) <= (previous >> 7) : (run >> 7) !== 0)) {
        throw new Error('Invalid SPL sagittal run');
      }
      return run - previous;
    });
  });
  return Buffer.from(JSON.stringify({...header, planeDeltas}));
}

// The independent SPL atlas has its own label namespace and paired levels of detail.
function publishKnee(emit, externalModels) {
  const root = '../content/anatomy/spl/';
  const spl = JSON.parse(read(root + 'manifest.json'));
  const notice = read(root + 'NOTICE.txt');
  if (spl.review !== 'pending' || spl.side !== 'left' || spl.parts.length !== 48 ||
      spl.notice !== notice || digest(notice) !== spl.noticeSha256 ||
      !notice.includes('PART B. DOWNLOADING AGREEMENT') || !notice.includes('PART C. MISCELLANEOUS')) {
    throw new Error('Invalid SPL source or notice');
  }
  const layers = [...new Set(spl.parts.map(p => p.layer))];
  const models = {};
  function asset(entry, name) {
    if (entry.file !== name) throw new Error('Unexpected SPL file');
    const bytes = readFileSync(new URL(root + name, import.meta.url));
    if (bytes.length !== entry.bytes || digest(bytes) !== entry.sha256 ||
        (name.endsWith('.gz') && digest(gunzipSync(bytes)) !== entry.glbSha256)) {
      throw new Error('SPL digest mismatch: ' + name);
    }
    if (externalModels && name === 'sagittal.json') {
      const packed = sagittalDeltas(bytes, spl);
      const url = emit('spl-' + name, packed);
      const codec = 'spl-run-delta-v1';
      entry.transport = {url, bytes: packed.length, sha256: digest(packed), codec};
      return {url, bytes: packed.length, transportSha256: entry.transport.sha256, codec};
    }
    entry.url = emit('spl-' + name, bytes);
    return {url: entry.url, bytes: entry.bytes, glbBytes: entry.glbBytes};
  }
  const poster = asset(spl.poster, 'poster.webp');
  const sagittal = asset(spl.sagittal, 'sagittal.json');
  for (const quality of ['native', 'mobile']) {
    const model = spl[quality];
    const {center, width, height} = model;
    const published = models[quality] = {center, width, height, poster, sagittal, fine: true, spl: true};
    for (const layer of layers) {
      const entry = model[layer];
      const parts = spl.parts.filter(p => p.layer === layer);
      if (Object.keys(entry.triangles).length !== parts.length || parts.some(p =>
        p.review !== 'pending' || p.side !== 'left' || p.id !== 'SPL' + p.label ||
        entry.triangles[p.id] !== (quality === 'native' ? p.triangles : p.mobileTriangles))) {
        throw new Error('SPL layer mismatch: ' + layer);
      }
      published[layer] = asset(entry, quality + '-' + layer + '.glb.gz');
    }
  }
  const parts = spl.parts.map(({id, key, en, zh, side, layer, region, aliases, plate, triangles, mobileTriangles}) =>
    ({id, key, en, zh, side, layer, region, aliases, plate, triangles, mobileTriangles, spl: true}));
  const url = emit('spl-manifest.json', JSON.stringify(spl));
  const supplement = JSON.parse(read(root + 'teaching.json'));
  if (supplement.review !== 'pending' || supplement.splArchiveSha256 !== spl.archiveSha256 ||
      supplement.notice !== notice || supplement.side !== 'left' ||
      new Set(supplement.parts.map(p => p.id)).size !== supplement.parts.length) {
    throw new Error('Unverified teaching surfaces');
  }
  const edgeInfo = JSON.parse(read(root + 'edges.json'));
  if (edgeInfo.notice !== notice || edgeInfo.source !== spl.archiveSha256 ||
      edgeInfo.model !== supplement.model.sha256 || edgeInfo.review !== 'pending') {
    throw new Error('Unmatched display corrections');
  }
  for (const quality of ['native', 'mobile']) {
    models[quality].edges = asset(edgeInfo[quality], 'edges-' + quality + '.bin.gz');
  }
  const teachingUrl = emit('spl-teaching.json', JSON.stringify(supplement));
  const teaching = asset(supplement.model, 'teaching.glb.gz');
  for (const model of Object.values(models)) model.teaching = teaching;
  for (const p of supplement.parts) {
    if (p.review !== 'pending' || p.side !== 'left' || (p.parent
      ? !parts.some(other => other.id === p.parent) || p.positionMm.length !== 3
      : !p.id.startsWith(p.guideType ? 'GD' : 'ED') || !supplement.references[p.reference] || !p.anchors.length)) {
      throw new Error('Invalid teaching part');
    }
    parts.push({id: p.id, en: p.en, zh: p.zh, plate: p.plate, layer: p.layer, side: p.side,
      guideType: p.guideType, positionMm: p.positionMm, parent: p.parent, note: p.note, view: p.view,
      ref: supplement.references[p.reference], teaching: true, spl: true});
  }
  return {parts, models, url, teachingUrl, notice};
}

// Independent long-segment comparison. No registration with the left knee.
function publishContext(emit) {
  const root = '../content/anatomy/context/';
  const info = JSON.parse(read(root + 'manifest.json'));
  const bytes = readFileSync(new URL(root + 'context.glb.gz', import.meta.url));
  if (info.review !== 'pending' || info.side !== 'right' || info.parts.length !== 32 ||
      info.parts.some(p => p.review !== 'pending' || p.side !== 'right') ||
      info.license !== 'https://creativecommons.org/licenses/by/4.0/' ||
      digest(bytes) !== info.model.sha256 || digest(gunzipSync(bytes)) !== info.model.glbSha256) {
    throw new Error('Invalid UM comparison');
  }
  // Keep the shared 32 surfaces byte-identical and fetch the other 35 only for the full limb.
  const extra = JSON.parse(read(root + 'leg.json'));
  const more = readFileSync(new URL(root + 'leg.glb.gz', import.meta.url));
  const all = [...info.parts, ...extra.parts];
  if (extra.review !== 'pending' || extra.side !== 'right' || extra.license !== info.license ||
      extra.archiveSha256 !== info.archiveSha256 || extra.transform !== info.transform ||
      extra.notice !== info.notice || extra.shared.sha256 !== info.model.sha256 ||
      bytes.length + more.length > 5e6 || more.length !== extra.model.bytes ||
      digest(more) !== extra.model.sha256 || digest(gunzipSync(more)) !== extra.model.glbSha256 ||
      extra.parts.length !== 35 || all.some((p, i) => p.id !== 'UM' + (i+1) || p.review !== 'pending' || p.side !== 'right') ||
      new Set(all.map(p => p.file)).size !== 67) throw new Error('Invalid UM lower limb');
  const parts = all.map(({id, en, zh, layer, side, triangles}, i) =>
    ({id, en, zh, layer, side, triangles, context: true, legOnly: i >= info.parts.length}));
  const limb = JSON.parse(read(root + 'limb.json'));
  if (limb.review !== 'pending' || limb.side !== 'right' || limb.license !== info.license ||
      limb.um[0] !== info.model.glbSha256 || limb.um[1] !== extra.model.glbSha256 ||
      limb.parts.some(p => p.review !== 'pending' || p.side !== 'right' || !p.plates.length || p.insideBoneSamples) ||
      new Set([...all, ...limb.parts].map(p => p.id)).size !== 67 + limb.parts.length) {
    throw new Error('Invalid teaching overlay');
  }
  const retracted = limb.retractions.map(p => p.id);
  if (retracted.join() !== 'UM62,UM63,UM65,UM66,UM64' || limb.retractions.some(p =>
    p.review !== 'pending' || parts.find(o => o.id === p.id)?.triangles !== p.triangles)) {
    throw new Error('Invalid foot display surfaces');
  }
  for (const {id, en, zh, layer, side, triangles, plates, zone, angle, kind, note, fma, vein, references, digit, dorsalDigit, target, runs} of limb.parts) {
    // Each digital nerve groups the two margins of one toe. In the deep
    // dissection only the twigs from NRDD belong in the first web.
    let firstWeb;
    if (layer === 'nerve' && dorsalDigit) {
      let start = 0;
      for (const run of runs) {
        // limb.py sweep_faces: 12-sided rings and two 10-triangle caps.
        const count = 3*(24*(run.stations-1)+20);
        if (run.joins.some(j => j.parent === 'NRDD')) firstWeb = [start, count];
        start += count;
      }
      if (start !== 3*triangles) throw new Error('Unrecognised digital nerve topology');
    }
    parts.push({id, en, zh, layer, side, triangles, context: true, legOnly: true, limb: kind,
      plates, zone, angle, note, fma, vein, references, digit, dorsalDigit, firstWeb, target});
  }
  function publish(file, locality = false) {
    const raw = readFileSync(new URL(root + file.file, import.meta.url));
    const glb = gunzipSync(raw);
    const stream = packLimb(glb, locality);
    if (digest(raw) !== file.sha256 || digest(glb) !== file.glbSha256 ||
        digest(reorder(gunzipSync(stream), true, locality)) !== file.glbSha256) {
      throw new Error('Limb transport round-trip failed');
    }
    const url = emit('um-' + file.file.replace('.glb.gz', '.glb.pack.gz'), stream);
    file.transport = {url, bytes: stream.length, sha256: digest(stream), codec: 'gzip + anatomy-transport ' + (locality ? 'v3' : 'v2')};
    return {url, bytes: stream.length, glbBytes: glb.length, packed: true, locality};
  }
  const skin = JSON.parse(read(root + 'skin.json'));
  const inputs = [info.model, extra.model, ...Object.values(limb.models)];
  if (skin.review !== 'pending' || skin.license !== limb.license || skin.side !== 'right' ||
      inputs.some(m => skin.inputs[m.file] !== m.glbSha256) ||
      skin.parts.map(p => p.id).join() !== 'SKTH,SKKN,SKCA,SKFT' ||
      skin.parts.some(p => p.review !== 'pending' || p.layer !== 'skin' || p.side !== 'right' ||
        parts.some(part => part.id === p.id))) throw new Error('Invalid skin envelope');
  for (const {id, en, zh, layer, side, triangles, zone, angle} of skin.parts) {
    parts.push({id, en, zh, layer, side, triangles, zone, angle, limb: 'envelope', context: true, legOnly: true});
  }
  const delta = readFileSync(new URL(root + 'contact.bin.gz', import.meta.url));
  const raw = gunzipSync(delta);
  const header = JSON.parse(raw.subarray(4, 4 + raw.readUInt32LE(0)));
  if (header.review !== 'pending' || header.format !== 1 ||
      [...inputs, skin.model].some(m => header.sources[m.file.split('.')[0]] !== m.glbSha256)) {
    throw new Error('Contact overlay does not match source surfaces');
  }
  const contact = {url: emit('um-contact.bin.gz', delta), bytes: delta.length, glbBytes: raw.length};
  limb.contact = {...contact, sha256: digest(delta), review: header.review, method: 'Teaching displacements and short-range ambient occlusion. Original UM view unchanged.'};
  const asset = publish(info.model, true);
  const model = {context: asset, fine: true, center: [-.055, -.325, -.017], height: .27, width: .18};
  const leg = {context: asset, extra: publish(extra.model, true), contact, support: publish(limb.models.support),
    routes: publish(limb.models.routes), skin: publish(skin.model), retracted, fine: true, center: [-.029, -.335, -.022], height: 1.13, width: .32};
  if (asset.bytes + leg.extra.bytes + leg.support.bytes + leg.routes.bytes + leg.skin.bytes + contact.bytes > 5e6) {
    throw new Error('Teaching leg exceeds transfer budget');
  }
  const url = emit('um-manifest.json', JSON.stringify(info));
  extra.shared.manifest = url;
  return {model, leg, parts, notice: info.notice, limbNotice: limb.notice,
    skinUrl: emit('um-skin.json', JSON.stringify(skin)), limbUrl: emit('um-limb.json', JSON.stringify(limb)), url, legUrl: emit('um-leg.json', JSON.stringify(extra))};
}

export function publishAnatomy(directory, {externalModels = false} = {}) {
  const assets = new URL('assets/', directory);
  mkdirSync(assets, {recursive: true});
  const models = modelInventory();
  const produced = new Set();
  function emit(file, bytes) {
    const name = 'anatomy-' + file.replace('.', '-' + digest(bytes).slice(0, 16) + '.');
    if (/\.(?:glb|bin|gz)$/.test(file)) {
      if (!models.has(name)) throw new Error('Unregistered model ' + name);
      verifyBytes(models.get(name), bytes);
      produced.add(name);
      if (externalModels) return '/assets/' + name;
    }
    writeFileSync(new URL(name, assets), bytes);
    return '/assets/' + name;
  }
  const manifest = JSON.parse(read('../content/anatomy/manifest.json'));
  if (manifest.tree !== 'IS-A' || manifest.review !== 'pending' ||
      Object.keys(manifest.models).sort().join() !== 'body,left,right') {
    throw new Error('Incomplete anatomy manifest');
  }
  const decoder = readdirSync(assets).find(file => /^atlas-inflate-[a-f0-9]{12}\.js$/.test(file));
  const reader = emit('json.js', read('../js/anatomy-json.mjs').replace('ATLAS_INFLATER', decoder ? '/assets/' + decoder : ''));
  const {viewer, player} = publishViewer(emit, reader) || {};
  const procedures = {};
  const folder = '../content/anatomy/procedures/';
  for (const file of readdirSync(new URL(folder, import.meta.url)).sort()) {
    if (!/^[a-z][a-z0-9-]*\.json$/.test(file)) continue;
    const id = file.split('.')[0];
    const board = JSON.parse(read(folder + file));
    if (board.review !== 'pending' || !board.shots.length || !/^[\u4e00-\u9fff]+$/.test(board.short)) {
      throw new Error('Invalid storyboard ' + id);
    }
    procedures[id] = {title: board.short, url: emit('procedure-' + file, JSON.stringify(board))};
  }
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
  const url = emit('manifest.json', JSON.stringify(manifest));
  const detailedUrl = emit('detail-manifest.json', JSON.stringify(detail));
  // Keep the small bilingual directory available even if model requests fail.
  const parts = manifest.parts.map(({id, representation, en, zh, side, region, layer, key, sources}) =>
    ({id, representation, en, zh, side, region, layer, key,
      elements: sources.length === 1 ? sources[0].element : sources.length + ' 个元素'}));
  for (const model of Object.values(detail.models)) model.fine = true;
  const knee = publishKnee(emit, externalModels);
  const context = publishContext(emit);
  const plates = JSON.parse(read('../content/anatomy/plates.json'));
  if (plates.review !== 'pending' || plates.plates.some(p =>
    p.ids.some(id => !knee.parts.some(part => part.id === id)) || new Set(p.ids).size !== p.ids.length)) {
    throw new Error('Unmatched plate inventory');
  }
  const projections = JSON.parse(read('../content/anatomy/projections.json'));
  for (const name of ['teaching', 'original', 'context', 'leg', 'limb']) {
    const file = 'projection-' + name + '.webp';
    const bytes = readFileSync(new URL('../content/anatomy/' + file, import.meta.url));
    if (digest(bytes) !== projections[name].sha256 || !bytes.includes(name === 'limb' ? context.limbNotice : name === 'context' || name === 'leg' ? context.notice : knee.notice)) {
      throw new Error('Invalid projection or missing rights');
    }
    const poster = {url: emit(file, bytes)};
    if (name === 'limb') context.leg.illustration = poster;
    else if (name === 'leg') context.leg.poster = poster;
    else if (name === 'context') context.model.poster = poster;
    else for (const model of Object.values(knee.models)) model[name === 'original' ? 'poster' : 'illustration'] = poster;
  }
  if (produced.size !== models.size) throw new Error('Incomplete model inventory');
  function withDigest(key, value) {
    const model = typeof value?.url === 'string' && value.url.startsWith('/assets/') &&
      models.get(value.url.slice('/assets/'.length));
    return model ? {...value, transportSha256: model.sha256} : value;
  }
  const regional = publishRegional((name, data) => {
    if (name.endsWith('.json')) return writeStudy(assets, name.slice(0, -5), data, externalModels);
    return emit(name, data.replace('./anatomy-json.mjs', reader));
  }, manifest);
  const data = JSON.stringify({viewer, player, procedures, regional, plates: plates.plates, parts: [...parts, ...knee.parts, ...context.parts], models: manifest.models,
    context: context.model, leg: context.leg,
    detailed: detail.models, specimen: knee.models}, withDigest).replaceAll('<', '\\u003c');
  const page = new URL('anatomy.html', directory);
  const html = readFileSync(page, 'utf8').replace('MANIFEST_URL', url)
    .replace('<!-- PROCEDURES -->', Object.entries(procedures).map(([id, entry]) =>
      '<a class="ana-movie" href="/anatomy?procedure=' + id + '" aria-label="播放' + entry.title + '手术演示">' + entry.title + '演示</a>').join(''))
    .replace('SPL_URL', knee.url)
    .replace('CONTEXT_URL', context.url)
    .replace('LIMB_URL', context.limbUrl)
    .replace('SKIN_URL', context.skinUrl)
    .replace('LEG_URL', context.legUrl)
    .replace('TEACHING_URL', knee.teachingUrl)
    .replace('SPL_LICENSE', () => knee.notice.replaceAll('&', '&amp;').replaceAll('<', '&lt;'))
    .replace('DETAIL_URL', detailedUrl).replace('ANATOMY_DATA', () => data);
  writeFileSync(page, html);
  mkdirSync(new URL('anatomy/', directory), {recursive: true});
  renameSync(page, new URL('anatomy/index.html', directory));
}

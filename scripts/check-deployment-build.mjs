import {existsSync, lstatSync, readFileSync, readdirSync} from 'node:fs';
import {basename, join, relative, sep} from 'node:path';
import {gunzipSync} from 'node:zlib';
import {createHash} from 'node:crypto';
import {fileURLToPath, pathToFileURL} from 'node:url';
import {listAtlasAssets, normalizeAtlasAssetBaseUrl} from './atlas-assets.mjs';
import {checkAnatomyRoutes, verifyAnatomyRelease} from './anatomy-delivery.mjs';

// The measured external bundle was 8,703,617 B. Leave 20% headroom, rounded up.
const budget = 10_444_341;
class DeploymentError extends Error {}

function externalBase(value) {
  try {
    const base = normalizeAtlasAssetBaseUrl(value);
    if (base && !/[?#]/.test(base) && !/^https:\/\/[^/]*@/i.test(base)) return base;
  } catch { /* Do not propagate configuration values from parser errors. */ }
  throw new DeploymentError('ATLAS_ASSET_BASE_URL must select an external HTTPS build');
}

function checkAtlas(page, base, names, read) {
  const expected = new Set(names.map(name => base + '/' + name));
  const seen = new Set();
  for (const limb of ['upper', 'lower']) {
    const pattern = new RegExp('<meta name="' + limb + '-atlas-index" content="/(assets/' + limb + '-atlas-[a-f0-9]{12}\\.json(?:\\.gz)?)">', 'g');
    const indexes = [...page.matchAll(pattern)];
    if (indexes.length !== 1) throw new DeploymentError('Missing or duplicate atlas index for ' + limb);
    let cards;
    try {
      const file = indexes[0][1];
      let content = read(file);
      if (file.endsWith('.gz')) {
        content = gunzipSync(content, {maxOutputLength: 2_000_000});
        const key = createHash('sha256').update(content).digest('hex').slice(0, 12);
        if (!file.endsWith('-' + key + '.json.gz')) throw new Error('Catalog digest mismatch');
      }
      cards = JSON.parse(content).cards;
    }
    catch { throw new DeploymentError('Unreadable atlas index for ' + limb); }
    if (!Array.isArray(cards) || !cards.length) throw new DeploymentError('Empty atlas index for ' + limb);
    for (const card of cards) {
      for (const url of [card?.src, card?.thumb]) {
        if (!expected.has(url) || seen.has(url)) throw new DeploymentError('Unknown or duplicate atlas image in ' + limb);
        seen.add(url);
      }
    }
  }
  if (seen.size !== expected.size) throw new DeploymentError('Incomplete atlas image inventory');
  // The patella images appear both in the lower index and in individual HTML slots.
  const patella = new Set(names.filter(n => n.startsWith('patella-')).map(n => base + '/' + n));
  const slots = [...page.matchAll(/\bdata-card="(\d+)"\s+data-src="([^"]+)"/g)];
  if (!patella.size || slots.length !== patella.size || new Set(slots.map(m => m[2])).size !== patella.size ||
      slots.some(([, id, url]) => !patella.has(url) || !url.startsWith(base + '/patella-' + id + '-'))) {
    throw new DeploymentError('Missing or mismatched patella atlas references');
  }
  return {images: seen.size, references: seen.size + slots.length};
}

export function checkDeployment({baseUrl, names, sizes, read, routes}) {
  const base = externalBase(baseUrl);
  const bytes = [...sizes.values()].reduce((a, b) => a + b, 0);
  if (bytes > budget) throw new DeploymentError('Deployment budget exceeded · ' + bytes + ' B > ' + budget + ' B');
  for (const file of ['index.html', 'home.html', '404.html', 'library.html', 'classification.html', ...routes.map(r => r.slice(1))]) {
    if (!sizes.get(file)) throw new DeploymentError('Missing or empty deployment page · ' + file);
  }
  const library = read('library.html');
  if (!library.includes('data-record-templates-paused') || !library.includes('病历模板暂时下架') ||
      ['library-loader.js', 'library-personal.js', 'library-ui.js'].some(file => sizes.has(file))) {
    throw new DeploymentError('Record templates must remain paused');
  }
  const images = new Set(names);
  for (const file of sizes.keys()) {
    if (images.has(basename(file)) || /(^|\/)(?:content\/fracture-atlas\/|(?:leg|arm|patella)-.*\.jpe?g$)/i.test(file)) {
      throw new DeploymentError('Detected a bundled atlas image');
    }
  }
  return {bytes, files: sizes.size, ...checkAtlas(read('classification.html'), base, names, read)};
}

export function deploymentPages(config) {
  const models = new Set(checkAnatomyRoutes(config).map(rule => rule.source));
  const pages = config.rewrites.filter(rule => !models.has(rule.source)).map(rule => rule.destination);
  if (pages.some(path => !path.startsWith('/') || !path.endsWith('.html'))) {
    throw new DeploymentError('Unexpected deployment destination');
  }
  return [...pages, '/anatomy/index.html'];
}

function inspectDist() {
  const dir = fileURLToPath(new URL('../dist/', import.meta.url));
  if (!existsSync(dir) || !lstatSync(dir).isDirectory()) throw new DeploymentError('Missing deployment directory');
  const sizes = new Map();
  for (const item of readdirSync(dir, {recursive: true, withFileTypes: true})) {
    if (item.isDirectory()) continue;
    if (!item.isFile()) throw new DeploymentError('Unexpected non-file in deployment directory');
    const file = join(item.parentPath, item.name);
    sizes.set(relative(dir, file).split(sep).join('/'), lstatSync(file).size);
  }
  const config = JSON.parse(readFileSync(new URL('../vercel.json', import.meta.url), 'utf8'));
  verifyAnatomyRelease(pathToFileURL(dir + sep), config);
  return checkDeployment({
    baseUrl: process.env.ATLAS_ASSET_BASE_URL,
    names: listAtlasAssets().map(a => a.name), sizes,
    routes: deploymentPages(config),
    read: file => readFileSync(join(dir, file), file.endsWith('.gz') ? null : 'utf8')
  });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try { console.log('Checked external deployment', inspectDist()); }
  catch (error) {
    console.error(error instanceof DeploymentError ? error.message : 'Could not inspect deployment files or configuration');
    process.exitCode = 1;
  }
}

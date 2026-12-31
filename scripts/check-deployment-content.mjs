// Complements the inventory in check-deployment-build.mjs. Exercise the real
// build in deployment-content.test.js and allow inspecting dist/ directly.
import {createHash} from 'node:crypto';
import {gunzipSync} from 'node:zlib';
import {readFileSync, readdirSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {isDeepStrictEqual} from 'node:util';
import {
  atlasImageUrl, limbImageName, limbThumbName, normalizeAtlasAssetBaseUrl, patellaImageName
} from './atlas-assets.mjs';
import {subtypeFigures} from './subtype-figures.mjs';

class ContentError extends Error {}

function checkPaused(files) {
  // clinical-compiler.mjs emits the hashed chunks; build-home.mjs emits the two case lists.
  const chunk = /^(?:records-[a-f0-9]+\.json|(?:catalog-[\w-]+|app-runtime|department-runtime|library-manifest)-[a-f0-9]+\.js)$/i;
  for (const path of files) {
    const name = path.split(/[\\/]/).pop();
    if (chunk.test(name) || /^(?:note-cases\.json|workstation-cases\.js)$/i.test(name)) {
      throw new ContentError('Record template output in paused deployment');
    }
  }
}

function readIndex(files, read, path, key) {
  const compressed = path?.endsWith('.json.gz');
  const hash = path?.match(/-([a-f0-9]{12})\.json(?:\.gz)?$/)?.[1];
  if (!hash || path !== 'assets/' + key + '-' + hash + (compressed ? '.json.gz' : '.json') || !files.has(path)) {
    throw new ContentError('Missing or mismatched atlas index');
  }
  let body = read(path);
  if (compressed) {
    try { body = gunzipSync(body, {maxOutputLength: 2_000_000}); }
    catch { throw new ContentError('Invalid compressed atlas'); }
  }
  if (createHash('sha256').update(body).digest('hex').slice(0, 12) !== hash) {
    throw new ContentError('Atlas index digest mismatch');
  }
  try { return JSON.parse(body); }
  catch { throw new ContentError('Invalid atlas JSON'); }
}

export function checkDeploymentContent({files, read, baseUrl, catalogs, figures}) {
  checkPaused(files);
  const base = normalizeAtlasAssetBaseUrl(baseUrl);
  if (!base) throw new ContentError('Expected external atlas');
  const links = new Map();
  // Count named tags before reading content. An empty first tag would hide a later valid one.
  for (const [tag] of read('classification.html').matchAll(/<meta\b[^>]*>/gi)) {
    const name = /\sname\s*=\s*(["']?)((?:lower|upper)-atlas-index|subtypes-[a-z0-9-]+)\1(?=[\s/>])/i.exec(tag);
    if (!name) continue;
    const key = name[2];
    if (links.has(key)) throw new ContentError('Duplicate atlas index');
    const path = /\scontent\s*=\s*(["'])\/([^"']+)\1/i.exec(tag)?.[2];
    if (!path) throw new ContentError('Empty atlas index');
    links.set(key, path);
  }
  const cards = new Map();
  for (const limb of ['upper', 'lower']) {
    const key = limb + '-atlas';
    const doc = readIndex(files, read, links.get(key + '-index'), key);
    const expected = new Map(catalogs[limb].map(row => [row.id, row]));
    const prefix = limb === 'upper' ? 'arm-' : 'leg-';
    if (!Array.isArray(doc?.cards) || doc.cards.length !== expected.size) {
      throw new ContentError('Incomplete limb atlas');
    }
    for (const card of doc.cards) {
      const row = expected.get(card?.id);
      if (!row || cards.has(row.id)) throw new ContentError('Unknown or duplicate card in limb atlas');
      const src = row.id.startsWith('P') ? patellaImageName(row.id.slice(1), row.sha) : limbImageName(prefix, row.id, row.sha);
      const thumb = limbThumbName(prefix, row.id, row.thumbSha);
      if (card.src !== atlasImageUrl(base, src) || card.thumb !== atlasImageUrl(base, thumb)) {
        throw new ContentError('Atlas card image or thumbnail mismatch');
      }
      cards.set(row.id, card);
    }
  }
  const slugs = Object.keys(figures);
  if (links.size !== slugs.length + 2) throw new ContentError('Unexpected subtype index count');
  for (const slug of slugs) {
    const key = 'subtypes-' + slug;
    const doc = readIndex(files, read, links.get(key), key);
    const ids = [...new Set(Object.values(figures[slug]).flat())];
    if (!isDeepStrictEqual(doc?.groups, figures[slug]) || ids.some(id => !cards.has(id)) ||
        !isDeepStrictEqual(doc?.cards, ids.map(id => cards.get(id)))) {
      throw new ContentError('Subtype index does not match the limb atlas');
    }
  }
  return {cards: cards.size, subtypes: slugs.length};
}

export function checkPublishedContent(dir, baseUrl) {
  const catalogs = {};
  for (const limb of ['upper', 'lower']) {
    const path = new URL('../content/fracture-atlas/' + limb + '-limb/catalog.json', import.meta.url);
    catalogs[limb] = JSON.parse(readFileSync(path, 'utf8')).cards;
  }
  return checkDeploymentContent({
    files: new Set(readdirSync(dir, {recursive: true}).map(path => path.replaceAll('\\', '/'))),
    read: file => readFileSync(new URL(file, dir), file.endsWith('.gz') ? null : 'utf8'),
    baseUrl, catalogs, figures: subtypeFigures
  });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try {
    const result = checkPublishedContent(new URL('../dist/', import.meta.url), process.env.ATLAS_ASSET_BASE_URL);
    console.log('Checked published content', result);
  } catch (error) {
    console.error(error instanceof ContentError ? error.message : 'Could not verify published content');
    process.exitCode = 1;
  }
}

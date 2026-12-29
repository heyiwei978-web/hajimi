// Fracture atlas image naming and inventory, shared by the site build
// (scripts/build-home.mjs, scripts/lower-atlas.mjs) and the R2 sync
// (scripts/sync-atlas-to-r2.mjs) so the two can never drift apart.
//
// Source images stay in content/fracture-atlas/. Published names are
// content-addressed: <prefix>-<id>-<sha256 first 12>.jpg. The same name is
// used in dist/assets/ (local mode) and as the R2 object key atlas/<name>
// (external mode, see ATLAS_ASSET_BASE_URL in scripts/build-home.mjs).
import {readFileSync} from 'node:fs';
import {PATELLA_CARDS} from './public-assets.mjs';

const ROOT = new URL('../', import.meta.url);

// ATLAS_ASSET_BASE_URL switch: empty means local mode (images copied into
// dist/assets/ as before); a non-empty value must be an https absolute URL
// without query or fragment, e.g. https://assets.wdyxzl.icu/atlas .
// A trailing slash is accepted and stripped.
export function normalizeAtlasAssetBaseUrl(value) {
  if (value === undefined || value === null || (typeof value === 'string' && !value.trim())) {
    console.warn('[构建告警] 缺少 ATLAS_ASSET_BASE_URL，本地模式会复制图谱大图，请勿部署此产物。');
    return null;
  }
  const invalid = 'ATLAS_ASSET_BASE_URL must be an https absolute URL without credentials, query, fragment or unsafe characters';
  if (typeof value !== 'string') throw new Error(invalid);
  const raw = value.trim().replace(/\/+$/, '');
  // URL parsing hides empty delimiters and normalizes whitespace and backslashes.
  // Patella URLs go through String.replace and an HTML attribute, while the
  // JSON indexes use the literal path. Reject HTML references and $& / $$.
  if (!/^https:\/\/[^/]/i.test(raw) || /^https:\/\/[^/]*@/i.test(raw) ||
      /[?#&\\\s"'<>\x60\u0000-\u001f\u007f]|\$\$/.test(raw)) throw new Error(invalid);
  // Avoid native parser errors that can carry the original input.
  if (!URL.canParse(raw)) throw new Error(invalid);
  return raw;
}

// Published URL for one atlas image name in either mode.
export function atlasImageUrl(assetBaseUrl, name) {
  return assetBaseUrl ? assetBaseUrl + '/' + name : '/assets/' + name;
}

export const limbImageName = (prefix, id, sha) => prefix + id + '-' + sha.slice(0, 12) + '.jpg';
export const limbThumbName = (prefix, id, thumbSha) => prefix + 'thumb-' + id + '-' + thumbSha.slice(0, 12) + '.jpg';
export const patellaImageName = (number, sha) => 'patella-' + number + '-' + sha.slice(0, 12) + '.jpg';

// Every atlas image that must exist in R2, derived from the two catalogs and
// the patella allowlist. Returns [{name, key, source, sha}] where source is a
// repo-relative path and key is the R2 object key. Patella cards are taken
// from the lower-limb catalog P-rows, which carry the same sha the build
// derives from the source file, so names match publishPatellaCards exactly.
export function listAtlasAssets() {
  const assets = [];
  const seen = new Set();
  const add = (name, source, sha) => {
    if (seen.has(name)) throw new Error('Duplicate atlas asset name: ' + name);
    seen.add(name);
    assets.push({name, key: 'atlas/' + name, source, sha});
  };
  for (const limb of ['lower', 'upper']) {
    const prefix = limb === 'upper' ? 'arm-' : 'leg-';
    const dir = 'content/fracture-atlas/' + limb + '-limb/';
    const catalog = JSON.parse(readFileSync(new URL(dir + 'catalog.json', ROOT), 'utf8'));
    for (const card of catalog.cards) {
      if (card.id.startsWith('P')) {
        if (!PATELLA_CARDS.includes(card.file)) {
          throw new Error('Patella reference not in allowlist: ' + card.id);
        }
        add(patellaImageName(card.id.slice(1), card.sha),
          'content/fracture-atlas/patella/' + card.file, card.sha);
      } else {
        add(limbImageName(prefix, card.id, card.sha), dir + 'cards/' + card.file, card.sha);
      }
      add(limbThumbName(prefix, card.id, card.thumbSha), dir + 'thumbs/' + card.id + '.jpg', card.thumbSha);
    }
  }
  const patella = assets.filter(asset => asset.name.startsWith('patella-'));
  if (patella.length !== PATELLA_CARDS.length) {
    throw new Error('Expected ' + PATELLA_CARDS.length + ' patella assets, got ' + patella.length);
  }
  return assets;
}

// The browser keeps same-origin model URLs. Only the approved immutable objects may
// leave the application, and none of the session-bearing request headers are needed.
import {existsSync, readFileSync, readdirSync} from 'node:fs';
import {isDeepStrictEqual} from 'node:util';
import {modelInventory, origin, prefix} from './anatomy-models.mjs';
import {checkStudy} from './anatomy-data.mjs';
import {publishRegional} from './anatomy-body.mjs';

export function anatomyRewrites() {
  return Array.from(modelInventory().keys(), name => ({
    source: '/assets/' + name,
    destination: origin + prefix + name,
    missing: ['cookie', 'authorization', 'referer'].map(key => ({type:'header', key}))
  }));
}

export function checkAnatomyRoutes(config) {
  const rules = anatomyRewrites();
  const external = config.rewrites.filter(rule =>
    rule.source.startsWith('/assets/anatomy-') || !rule.destination.startsWith('/'));
  if (!isDeepStrictEqual(external, rules)) throw new Error('Unexpected model proxy, path or request condition');
  return rules;
}

export function verifyAnatomyRelease(directory, config) {
  const rules = checkAnatomyRoutes(config);
  const html = readFileSync(new URL('anatomy/index.html',directory), 'utf8');
  const index = JSON.parse(/<template id="anatomyData">([^<]+)<\/template>/.exec(html)?.[1] || 'null');
  const assets = new URL('assets/', directory);
  if (!index?.player || !index.viewer || !index.fractureStage || !index.regional?.ready ||
      [index.player,index.viewer,index.fractureStage,index.regional.module].some(s => !/^\/assets\/anatomy-[a-z-]+-[a-f0-9]{16}\.js$/.test(s) ||
        !existsSync(new URL(s.slice(1),directory)))) throw new Error('Missing teaching viewer modules');
  const content = new URL('../content/anatomy/', import.meta.url);
  const studies = new Set();
  const overview = JSON.parse(readFileSync(new URL('manifest.json', content)));
  const reference = publishRegional((file, source) => {
    if (file === 'body-study.js') return index.regional.module;
    const path = file === 'body-catalog.json' ? index.regional.url : index.regional.crossings;
    studies.add(checkStudy(directory, path, file.slice(0, -5), source));
    return path;
  }, overview);
  if (!isDeepStrictEqual(reference, index.regional) || studies.size !== 2) throw new Error('Incomplete regional study');
  const paths = new Set(rules.map(rule => rule.source));
  const inventory = modelInventory();
  const found = new Set();
  function visit(value) {
    if (!value || typeof value !== 'object') return;
    if (typeof value.url === 'string' && /\.(?:glb|bin|gz)$/.test(value.url) &&
        value !== index.regional && !Object.values(index.procedures).includes(value)) {
      const item = inventory.get(value.url.slice('/assets/'.length));
      if (!paths.has(value.url) || !item || item.sha256 !== value.transportSha256 ||
          item.bytes !== value.bytes) throw new Error('Unexpected model referenced by the teaching viewer');
      found.add(value.url);
    }
    for (const child of Object.values(value)) visit(child);
  }
  visit(index);
  if (paths.size !== found.size) throw new Error('Model coverage incomplete');
  const registry = JSON.parse(readFileSync(new URL('../content/anatomy/fractures/registry.json', import.meta.url)));
  const ids = ['tha', ...registry.items.map(item => item.id)];
  if (ids.length !== 13 || registry.items.some(item => item.review !== 'pending' || item.approved ||
      !['待医学审核','半成品-待结构'].includes(item.status)) ||
      !isDeepStrictEqual(Object.keys(index.procedures),ids)) throw new Error('Unexpected procedure or review state');
  for (const id of ids) {
    const source = index.procedures[id].url;
    const fracture = id.startsWith('fx-');
    const board = JSON.parse(readFileSync(new URL((fracture ? 'fractures/' : 'procedures/') + id + '.json', content)));
    if (fracture) {
      studies.add(checkStudy(directory, source, 'procedure-' + id, JSON.stringify(board)));
    } else if (!/^\/assets\/anatomy-procedure-tha-[a-f0-9]{16}\.json$/.test(source) ||
        !isDeepStrictEqual(JSON.parse(readFileSync(new URL(source.slice(1), directory))), board)) {
      throw new Error('Unexpected procedure path or data');
    }
    if (board.review !== 'pending' || !board.shots?.length || !board.pending?.length ||
        !html.includes('href="/anatomy?procedure=' + id + '"')) throw new Error('Teaching status missing for ' + id);
  }
  if (studies.size !== 14 || readdirSync(assets).some(s => /^anatomy-.*\.(?:glb|bin|gz)$/.test(s) && !studies.has(s))) {
    throw new Error('Model binary in external anatomy build');
  }
  return {models:found.size, procedures:ids.length};
}

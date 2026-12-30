import {test} from 'node:test';
import assert from 'node:assert/strict';
import {copyFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {join, sep} from 'node:path';
import {tmpdir} from 'node:os';
import {pathToFileURL} from 'node:url';
import {publishAnatomy} from '../scripts/anatomy-build.mjs';
import {publishFractures} from '../scripts/anatomy-fractures.mjs';
import {checkAnatomyRoutes, verifyAnatomyRelease} from '../scripts/anatomy-delivery.mjs';
import {digest, modelInventory} from '../scripts/anatomy-models.mjs';
import {geometryLoader, readBytes} from '../js/anatomy-viewer.mjs';
import {deploymentPages} from '../scripts/check-deployment-build.mjs';

const config = JSON.parse(readFileSync(new URL('../vercel.json', import.meta.url)));
const models = modelInventory();

test('deployment checks keep every existing page plus the atlas and validate every remote route', () => {
  const expected = config.rewrites.filter(rule => rule.destination.startsWith('/')).map(rule => rule.destination);
  assert.ok(expected.includes('/study.html') && expected.includes('/materials-books.html'));
  assert.deepEqual(deploymentPages(config), [...expected, '/anatomy/index.html']);
  const altered = structuredClone(config);
  altered.rewrites.find(rule => rule.source === '/study').destination = 'https://example.invalid/study.html';
  assert.throws(() => deploymentPages(altered), /Unexpected model proxy/);
  const missing = structuredClone(config);
  missing.rewrites.find(rule => rule.source.startsWith('/assets/anatomy-')).destination = '/study.html';
  assert.throws(() => deploymentPages(missing), /Unexpected model proxy/);
});

test('only the 40 fixed teaching models use the R2 origin, without session or referrer headers', () => {
  assert.equal(config.buildCommand, 'npm run build -- --external-anatomy');
  const rules = checkAnatomyRoutes(config);
  assert.equal(rules.length, 40);
  for (const rule of rules) {
    const name = rule.source.slice('/assets/'.length);
    assert.ok(models.has(name));
    assert.equal(rule.source, '/assets/' + name);
    assert.equal(rule.destination, 'https://assets.wdyxzl.icu/anatomy/v1/' + name);
    assert.deepEqual(rule.missing, ['cookie', 'authorization', 'referer'].map(key => ({type: 'header', key})));
  }
  const csp = config.headers.flatMap(group => group.headers).find(h => h.key.toLowerCase() === 'content-security-policy');
  assert.ok(csp.value.split(';').map(v => v.trim()).includes("connect-src 'self'"));
  for (const mutate of [
    (all, rule) => all.push(rule),
    (all, rule) => all.splice(all.indexOf(rule), 1),
    (all, rule) => { rule.source = '/assets/:path*'; },
    (all, rule) => { rule.destination = 'https://example.invalid/:path*'; },
    (all, rule) => { rule.missing.pop(); },
    all => all.push({source: '/open', destination: 'https://example.invalid/'})
  ]) {
    const copy = structuredClone(config);
    mutate(copy.rewrites, copy.rewrites.find(rule => rule.source === rules[0].source));
    assert.throws(() => checkAnatomyRoutes(copy), /Unexpected model proxy/);
  }
});

test('external builds require the full pending library, model coverage and zero bundled models', t => {
  const temp = mkdtempSync(join(tmpdir(), 'anatomy-delivery-'));
  t.after(() => rmSync(temp, {recursive: true, force: true}));
  const directory = pathToFileURL(temp + sep);
  copyFileSync(new URL('../anatomy.html', import.meta.url), new URL('anatomy.html', directory));
  publishAnatomy(directory, {externalModels: true});
  publishFractures(directory);
  const verify = () => verifyAnatomyRelease(directory, config);
  assert.deepEqual(verify(), {models: 40, procedures: 13});
  const page = new URL('anatomy/index.html', directory);
  const html = readFileSync(page, 'utf8');
  const item = models.values().next().value;
  writeFileSync(page, html.replaceAll('"transportSha256":"' + item.sha256 + '"', '"transportSha256":"invalid"'));
  assert.throws(verify, /Unexpected model referenced/);
  writeFileSync(page, html.replace('href="/anatomy?procedure=tha"', 'href="/anatomy"'));
  assert.throws(verify, /Teaching status missing/);
  writeFileSync(page, html);
  writeFileSync(new URL('assets/' + item.name, directory), 'unexpected');
  assert.throws(verify, /Model binary in external/);
});

test('a model needs same-origin, credential-free transport and a full digest before decoding', async t => {
  const signal = new AbortController().signal;
  const bytes = Buffer.from('controlled fixture');
  const hash = digest(bytes);
  const asset = {url: '/assets/anatomy-test-' + hash.slice(0, 16) + '.glb', transportSha256: hash, bytes: bytes.length};
  let response = () => new Response(bytes);
  const fetcher = t.mock.method(globalThis, 'fetch', (url, options) => {
    assert.equal(url, asset.url);
    assert.deepEqual(options, {signal, mode: 'same-origin', credentials: 'omit', redirect: 'error', referrerPolicy: 'no-referrer'});
    return response();
  });
  for (const update of [{url: 'https://example.invalid' + asset.url}, {url: asset.url + '?query'},
    {url: asset.url + '.pack'}, {transportSha256: undefined}, {transportSha256: '0'.repeat(64)}, {bytes: 0}]) {
    await assert.rejects(readBytes({...asset, ...update}, signal), /Unexpected anatomy model/);
  }
  assert.equal(fetcher.mock.callCount(), 0);
  assert.deepEqual(Buffer.from(await readBytes(asset, signal)), bytes);
  await assert.rejects(readBytes({...asset, transportSha256: hash.slice(0, 16) + '0'.repeat(48)}, signal), /Invalid anatomy model bytes/);
  response = () => new Response(Buffer.alloc(bytes.length));
  await assert.rejects(readBytes(asset, signal), /Invalid anatomy model bytes/);
  response = () => new Response(bytes.subarray(1));
  await assert.rejects(readBytes(asset, signal), /Invalid anatomy model bytes/);
  response = () => new Response(Buffer.alloc(bytes.length + 1));
  await assert.rejects(readBytes(asset, signal), /Invalid anatomy model bytes/);
  response = () => new Response(bytes, {status: 206});
  await assert.rejects(readBytes(asset, signal), /GLB request failed/);
  assert.throws(() => geometryLoader().manager.resolveURL('/unexpected.bin'), /external resources/);
});

import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {copyFileSync, mkdtempSync, readFileSync, readdirSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join, sep} from 'node:path';
import {pathToFileURL} from 'node:url';
import {publishAnatomy} from '../scripts/anatomy-build.mjs';
import {readSagittal} from '../js/anatomy-viewer.mjs';

const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const source = readFileSync(new URL('../content/anatomy/spl/sagittal.json', import.meta.url));
const original = JSON.parse(readFileSync(new URL('../content/anatomy/spl/manifest.json', import.meta.url)));

function build(t, externalModels) {
  const temp = mkdtempSync(join(tmpdir(), 'spl-sagittal-'));
  t.after(() => rmSync(temp, {recursive: true, force: true}));
  const dir = pathToFileURL(temp + sep);
  copyFileSync(new URL('../anatomy.html', import.meta.url), new URL('anatomy.html', dir));
  publishAnatomy(dir, {externalModels});
  const html = readFileSync(new URL('anatomy/index.html', dir), 'utf8');
  const {specimen} = JSON.parse(/<template id="anatomyData">([^<]+)<\/template>/.exec(html)[1]);
  const load = url => readFileSync(new URL(url.slice(1), dir));
  const manifest = JSON.parse(load(/id="splManifest" download href="([^"]+)"/.exec(html)[1]));
  assert.equal(manifest.notice, original.notice);
  assert.equal(manifest.review, original.review);
  assert.equal(manifest.side, 'left');
  assert.deepEqual(specimen.mobile.sagittal, specimen.native.sagittal);
  const asset = specimen.native.sagittal;
  const files = readdirSync(new URL('assets/', dir)).filter(name => name.startsWith('anatomy-spl-sagittal-'));
  assert.deepEqual(files, [asset.url.slice('/assets/'.length)]);
  const bytes = load(asset.url);
  assert.equal(asset.bytes, bytes.length);
  assert.ok(asset.url.includes(hash(bytes).slice(0, 16)));
  return {asset, bytes, manifest};
}

test('external SPL transport preserves every source run and separates source and transfer digests', async t => {
  const {asset, bytes, manifest} = build(t, true);
  assert.ok(bytes.length < source.length);
  const {transport, ...record} = manifest.sagittal;
  assert.deepEqual(record, original.sagittal);
  assert.equal(record.sha256, hash(source));
  assert.equal(record.bytes, source.length);
  assert.equal(transport.url, asset.url);
  assert.equal(transport.bytes, bytes.length);
  assert.equal(transport.sha256, hash(bytes));
  assert.equal(transport.codec, asset.codec);
  const signal = new AbortController().signal;
  const served = Buffer.from(bytes);
  t.mock.method(globalThis, 'fetch', async () => new Response(served));
  assert.deepEqual(await readSagittal(asset, signal), JSON.parse(source));
  await assert.rejects(readSagittal({...asset, codec: 'unknown'}, signal), /codec/);
  served[served.length - 5] ^= 1;
  await assert.rejects(readSagittal(asset, signal), /Invalid anatomy model bytes/);
});

test('local SPL builds still publish and read the original uncompressed section', async t => {
  const {asset, bytes, manifest} = build(t, false);
  assert.deepEqual(bytes, source);
  assert.deepEqual(manifest.sagittal, {...original.sagittal, url: asset.url});
  t.mock.method(globalThis, 'fetch', async () => new Response(bytes));
  assert.deepEqual(await readSagittal(asset, new AbortController().signal), JSON.parse(source));
});

import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {modelInventory, modelPayloads, digest, prefix, origin} from '../scripts/anatomy-models.mjs';
import {synchronize} from '../scripts/sync-anatomy-to-r2.mjs';

const catalog = () => JSON.parse(readFileSync(new URL('../config/anatomy-r2.json', import.meta.url)));
const sample = s => {
  const data = Buffer.from(s);
  const sha256 = digest(data);
  return {name: 'anatomy-test-' + sha256.slice(0, 16) + '.glb', sha256, data, bytes: data.length};
};
const a = sample('first'), b = sample('second');
const accountId = '1'.repeat(32);
const options = {mode: 'upload', accountId, token: 'mock-test-only', assets: [a, b]};
const json = (result, info = {}) => Response.json({success: true, result, result_info: info});
const entry = file => ({key: prefix + file.name});

test('40 approved models and five packed transports are reproducible offline', async () => {
  const assets = modelPayloads();
  const r = await synchronize({assets, fetchImpl() { throw new Error('No network in check mode'); }});
  assert.deepEqual(r, {mode: 'check', total: 40, bytes: 39663750, uploaded: 0, existing: 0, verified: 0});
  assert.equal(assets.filter(x => x.sourceSha256).length, 5);
  assert.equal(assets.filter(x => x.name.endsWith('.bin.gz')).length, 3);
  assert.equal(assets.filter(x => x.name.endsWith('.glb')).length, 9);
});

test('incomplete, duplicate, unapproved and renamed models fail before any network request', async () => {
  for (const mutate of [r => r.pop(), r => r[0] = r[1], r => r[0].source = '../secret.glb',
    r => r[0].name += '.js', r => r[0].source = 'focus/raw.glb.gz',
    r => r[0].sha256 = 'a'.repeat(64), r => r[2].sourceSha256 = undefined]) {
    const rows = catalog();
    mutate(rows);
    assert.throws(() => modelInventory(rows));
  }
  let calls = 0;
  const fetchImpl = () => calls++;
  for (const bad of [{...b, data:a.data}, {...b, name:'../x.glb'}, a]) {
    await assert.rejects(synchronize({...options, assets:[a, bad], fetchImpl}));
  }
  await assert.rejects(synchronize({...options, accountId:'wrong', fetchImpl}));
  assert.equal(calls, 0);
});

test('pagination, existing bytes, one missing upload, credential isolation and public reads', async () => {
  const calls = [];
  const r = await synchronize({...options, fetchImpl: async (url, init) => {
    const u = new URL(url);
    const method = init.method || 'GET';
    calls.push(method);
    assert.equal(init.redirect, 'error');
    if (u.origin + '/' === origin) {
      assert.deepEqual(init.headers, {});
      assert.equal(method, 'GET');
      assert.ok(url === origin + prefix + a.name || url === origin + prefix + b.name);
      return new Response(url.endsWith(a.name) ? a.data : b.data);
    }
    assert.equal(u.origin, 'https://api.cloudflare.com');
    assert.equal(init.headers.Authorization, 'Bearer ' + options.token);
    assert.ok(u.pathname.startsWith('/client/v4/accounts/' + accountId + '/r2/buckets/hajimi-atlas/objects'));
    if (u.search) {
      assert.equal(u.searchParams.get('prefix'), prefix);
      return u.searchParams.get('cursor') === 'next+page' ? json([entry(b)]) :
        json([], {cursor:'next+page', is_truncated:true});
    }
    if (method === 'GET') {
      assert.ok(url.endsWith('/' + entry(b).key));
      return new Response(b.data);
    }
    assert.equal(method, 'PUT');
    assert.ok(url.endsWith('/' + entry(a).key));
    assert.equal(init.headers['If-None-Match'], '*');
    assert.equal(init.headers['Content-Type'], 'application/octet-stream');
    assert.equal(init.headers['Content-Encoding'], undefined);
    assert.deepEqual(init.body, a.data);
    return json(entry(a));
  }});
  assert.deepEqual(calls, ['GET', 'GET', 'GET', 'PUT', 'GET', 'GET']);
  assert.deepEqual(r, {mode:'upload', total:2, bytes:11, existing:1, uploaded:1, verified:2});
});

test('never overwrite mismatched existing content or upload on an ambiguous list', async () => {
  for (const reply of [() => json([entry(b)]), () => json([], {is_truncated:true}),
    () => json([], {cursor:'repeat'}), () => json([{key:'atlas/some.jpg'}]),
    () => Response.json({success:false, result:[]}), () => new Response('not json')]) {
    const calls = [];
    const fetchImpl = async (url, init) => {
      calls.push(init.method || 'GET');
      if (url.includes('?')) return reply();
      return new Response('wrong');
    };
    await assert.rejects(synchronize({...options, fetchImpl}));
    assert.ok(calls.every(m => m === 'GET') && calls.length <= 2);
  }
});

test('an interrupted PUT is not retried and an API error never echoes a URL, token or error body', async () => {
  for (const fail of [() => new Response('secret-body', {status:403}),
    () => new Response('secret-body', {status:503}), () => { throw new Error('secret-body'); },
    () => json({key:'wrong'})]) {
    let attempts = 0;
    await assert.rejects(synchronize({...options, fetchImpl: async (url, init) => {
      if (init.method !== 'PUT') return json([]);
      attempts++;
      return fail();
    }}), err => ![accountId, options.token, 'secret-body', 'https:'].some(s => err.message.includes(s)));
    assert.equal(attempts, 1);
  }
});

test('public verification needs no secrets and checks bytes, not HTTP status alone', async () => {
  await assert.rejects(synchronize({mode:'verify', assets:[a], fetchImpl:async (url, init) => {
    assert.equal(url, origin + prefix + a.name);
    assert.deepEqual(init.headers, {});
    return new Response('bad!!');
  }}), /differ/);
});

test('model workflow is isolated from pull requests and authenticates only after offline checks', () => {
  const source = readFileSync(new URL('../.github/workflows/anatomy-r2-sync.yml', import.meta.url),'utf8');
  assert.doesNotMatch(source, /pull_request|secrets: inherit|write-all/);
  assert.match(source, /github\.ref == 'refs\/heads\/main'/);
  assert.match(source, /persist-credentials: false/);
  assert.equal((source.match(/uses: actions\/[\w-]+@[a-f0-9]{40}/g) || []).length, 2);
  assert.ok(source.indexOf('--check') < source.indexOf('secrets.CLOUDFLARE_API_TOKEN'));
  assert.match(source, /contents: read/);
});

test('public reads retry a broken stream but reject oversized chunks', async () => {
  let calls = 0;
  const options = {mode:'verify', assets:[a]};
  const result = await synchronize({...options, fetchImpl: async () => {
    if (++calls === 1) return new Response(new ReadableStream({
      start(controller) { controller.error(new Error('broken')); }
    }));
    return new Response(a.data);
  }});
  assert.equal(result.verified, 1);
  assert.equal(calls, 2);
  await assert.rejects(synchronize({...options, fetchImpl: async () => new Response('too large')}), /unexpected size/);
});

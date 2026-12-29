// Run only on trusted main. The default is a local, offline integrity check.
// --verify reads the public host. --upload is reserved for the protected CI step.
import {fileURLToPath} from 'node:url';
import {setTimeout as delay} from 'node:timers/promises';
import {modelPayloads, origin, prefix, verifyBytes} from './anatomy-models.mjs';

async function request(fetchImpl, url, options, task) {
  const method = options.method || 'GET';
  for (let attempt = 0; attempt < 4; attempt++) {
    let response;
    try {
      response = await fetchImpl(url, {...options, redirect: 'error', signal: AbortSignal.timeout(45000)});
    } catch {
      if (method === 'PUT' || attempt === 3) throw new Error(task + ' failed during transport');
    }
    if (response?.ok) return response;
    await response?.body?.cancel();
    const status = response?.status;
    const transient = !status || status >= 500 || status === 429 || (task === 'Public read' && status === 404);
    // Never repeat a possibly committed write. A rerun re-inventories the bucket.
    if (method === 'PUT' || !transient || attempt === 3) throw new Error(task + ' HTTP ' + status);
    await delay(1500 * (attempt + 1));
  }
}

async function readBack(fetchImpl, asset, url, headers, task) {
  for (let attempt = 0; attempt < 2; attempt++) {
    const response = await request(fetchImpl, url, {headers}, task);
    const length = response.headers.get('content-length');
    if (length && Number(length) > 8_000_000) {
      await response.body?.cancel();
      throw new Error(task + ' unexpected size');
    }
    let size = 0;
    const chunks = [];
    try {
      for await (const chunk of response.body) {
        size += chunk.byteLength;
        if (size > asset.bytes) break;
        chunks.push(chunk);
      }
    } catch {
      if (!attempt) continue;
      throw new Error(task + ' incomplete response');
    }
    if (size > asset.bytes) throw new Error(task + ' unexpected size');
    verifyBytes(asset, Buffer.concat(chunks));
    return;
  }
}

export async function synchronize({mode = 'check', token, accountId, fetchImpl = fetch,
  assets = modelPayloads()} = {}) {
  if (!['check', 'verify', 'upload'].includes(mode)) throw new Error('Unknown anatomy sync mode');
  const result = {mode, total: assets.length, bytes: 0, existing: 0, uploaded: 0, verified: 0};
  const keys = new Set();
  for (const asset of assets) {
    if (!/^anatomy-[a-z0-9-]+-[a-f0-9]{16}\.(?:glb(?:\.pack)?(?:\.gz)?|bin\.gz)$/.test(asset.name) ||
        keys.has(asset.name)) throw new Error('Invalid or duplicate object name');
    keys.add(asset.name);
    verifyBytes(asset, asset.data);
    result.bytes += asset.bytes;
  }
  if (mode === 'check') return result;
  if (mode === 'upload') {
    if (!token || !/^[a-f0-9]{32}$/.test(accountId)) throw new Error('Missing or invalid R2 Actions configuration');
    const root = 'https://api.cloudflare.com/client/v4/accounts/' + accountId + '/r2/buckets/hajimi-atlas/objects';
    const headers = {Authorization: 'Bearer ' + token};
    const exists = new Set();
    const cursors = new Set();
    let cursor = '';
    do {
      const params = new URLSearchParams({prefix, per_page: '1000'});
      if (cursor) params.set('cursor', cursor);
      const response = await request(fetchImpl, root + '?' + params, {headers}, 'Object inventory');
      const page = await response.json().catch(() => null);
      if (page?.success !== true || !Array.isArray(page.result) ||
          page.result.some(obj => typeof obj?.key !== 'string' || !obj.key.startsWith(prefix))) {
        throw new Error('Invalid R2 object inventory');
      }
      for (const {key} of page.result) exists.add(key);
      cursor = page.result_info?.cursor || '';
      if ((page.result_info?.is_truncated && !cursor) || (cursor && cursors.has(cursor))) {
        throw new Error('Incomplete R2 object inventory');
      }
      if (cursor) cursors.add(cursor);
    } while (cursor);

    // Never repair or replace an existing object. Check it before the first PUT.
    for (const asset of assets) {
      const key = prefix + asset.name;
      if (!exists.has(key)) continue;
      await readBack(fetchImpl, asset, root + '/' + key, headers, 'Existing object');
      result.existing++;
    }
    for (const asset of assets) {
      const key = prefix + asset.name;
      if (exists.has(key)) continue;
      const put = await request(fetchImpl, root + '/' + key, {
        method: 'PUT', headers: {...headers, 'Content-Type': 'application/octet-stream',
          'Cache-Control': 'public, max-age=31536000, immutable', 'If-None-Match': '*'},
        body: asset.data
      }, 'Object upload');
      const meta = await put.json().catch(() => null);
      if (meta?.success !== true || meta.result?.key !== key) throw new Error('Missing R2 upload receipt');
      result.uploaded++;
      await delay(300);
    }
  }
  for (const asset of assets) {
    await readBack(fetchImpl, asset, origin + prefix + asset.name, {}, 'Public read');
    result.verified++;
  }
  return result;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const mode = process.argv[2] === '--upload' ? 'upload' : process.argv[2] === '--verify' ? 'verify' : 'check';
  if (process.argv.length > 3 || (process.argv.length === 3 && !['--verify', '--upload', '--check'].includes(process.argv[2]))) {
    throw new Error('Use --check, --verify or --upload');
  }
  if (mode === 'upload' && (process.env.GITHUB_ACTIONS !== 'true' || process.env.GITHUB_REF !== 'refs/heads/main' ||
      process.env.GITHUB_REPOSITORY !== 'heyiwei978-web/hajimi')) throw new Error('Upload requires the main workflow');
  const credentials = mode === 'upload' ? {
    token: process.env.CLOUDFLARE_API_TOKEN, accountId: process.env.CLOUDFLARE_ACCOUNT_ID
  } : {};
  synchronize({mode, ...credentials}).then(result => console.log(JSON.stringify(result))).catch(err => {
    // Never print an API URL, credential, response body or network stack.
    const reason = /^(?:Object |Public read|Existing object|Missing |Invalid R2|Incomplete R2|Anatomy bytes)/.test(err.message)
      ? err.message : 'Anatomy sync failed. Check the offline inventory and the connection.';
    console.error(reason);
    process.exitCode = 1;
  });
}

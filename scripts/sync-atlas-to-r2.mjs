// Sync fracture atlas images to the Cloudflare R2 bucket hajimi-atlas.
//
// Run by .github/workflows/atlas-r2-sync.yml after atlas changes land on
// main, or manually:  node scripts/sync-atlas-to-r2.mjs [--dry-run]
// Requires env CLOUDFLARE_API_TOKEN (Workers R2 Storage: Edit) and
// CLOUDFLARE_ACCOUNT_ID. Uploads only objects missing from the bucket and
// never deletes anything: old content-addressed objects are the rollback
// insurance. Names come from scripts/atlas-assets.mjs, shared with the
// site build, so a new image added under content/fracture-atlas/ and
// registered in a catalog is picked up automatically.
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {listAtlasAssets} from './atlas-assets.mjs';

const BUCKET = 'hajimi-atlas';
const ROOT = new URL('../', import.meta.url);
// Cloudflare REST API allows 1200 requests per 5 minutes; one upload every
// 300 ms stays well under that even for a full first sync.
const UPLOAD_INTERVAL_MS = 300;
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

export async function syncAtlasToR2({token, accountId, dryRun = false, fetchImpl = fetch, log = console.log} = {}) {
  const expected = listAtlasAssets();
  const base = 'https://api.cloudflare.com/client/v4/accounts/' + accountId + '/r2/buckets/' + BUCKET + '/objects';
  const headers = {Authorization: 'Bearer ' + token};

  async function request(url, options = {}) {
    for (let attempt = 1; ; attempt++) {
      const response = await fetchImpl(url, {...options, headers: {...headers, ...options.headers}});
      if (response.ok) return response;
      const retryable = response.status === 429 || response.status >= 500;
      if (!retryable || attempt >= 5) {
        throw new Error('R2 request failed: ' + (options.method || 'GET') + ' ' + url +
          ' -> HTTP ' + response.status + ' ' + (await response.text()).slice(0, 300));
      }
      await sleep(attempt * 5000);
    }
  }

  const existing = new Set();
  let cursor = '';
  do {
    const query = new URLSearchParams({prefix: 'atlas/', per_page: '1000'});
    if (cursor) query.set('cursor', cursor);
    const body = await (await request(base + '?' + query)).json();
    for (const object of body.result || []) existing.add(object.key);
    cursor = body.result_info?.cursor || '';
  } while (cursor);

  let uploaded = 0;
  let skipped = 0;
  for (const asset of expected) {
    if (existing.has(asset.key)) {
      skipped++;
      continue;
    }
    const buffer = readFileSync(new URL(asset.source, ROOT));
    const sha = createHash('sha256').update(buffer).digest('hex');
    if (buffer[0] !== 255 || buffer[1] !== 216 || buffer[2] !== 255 || sha !== asset.sha) {
      throw new Error('Atlas source failed integrity check: ' + asset.source);
    }
    if (!dryRun) {
      await request(base + '/' + asset.key.split('/').map(encodeURIComponent).join('/'), {
        method: 'PUT',
        headers: {
          'Content-Type': 'image/jpeg',
          'Cache-Control': 'public, max-age=31536000, immutable'
        },
        body: buffer
      });
      await sleep(UPLOAD_INTERVAL_MS);
    }
    uploaded++;
  }
  log('Atlas R2 sync: expected ' + expected.length + ', already present ' + skipped +
    ', ' + (dryRun ? 'would upload ' : 'uploaded ') + uploaded + '.');
  return {expected: expected.length, existing: skipped, uploaded};
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const dryRun = process.argv.includes('--dry-run');
  const token = process.env.CLOUDFLARE_API_TOKEN;
  const accountId = process.env.CLOUDFLARE_ACCOUNT_ID;
  if (!token || !accountId) {
    console.error('Set CLOUDFLARE_API_TOKEN and CLOUDFLARE_ACCOUNT_ID (GitHub Secrets in CI) before syncing.');
    process.exit(1);
  }
  syncAtlasToR2({token, accountId, dryRun}).catch(error => {
    console.error(error.message);
    process.exit(1);
  });
}

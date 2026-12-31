// Only the content-addressed public BP3D teaching objects in the current
// manifest. No Blob, patient data, forwarded request headers or upload API.
import {createHash} from 'node:crypto';
import {existsSync, readFileSync} from 'node:fs';
import {withMonitoring} from './_monitoring.js';
import {guardRequest} from './_security.js';

const manifest = new URL('../content/anatomy/body/manifest.json', import.meta.url);
const comparison = new URL('../content/anatomy/body/comparison/manifest.json', import.meta.url);
const models = existsSync(manifest) ? JSON.parse(readFileSync(manifest, 'utf8')).models : [];
if (models.length && existsSync(comparison)) {
  models.push(...JSON.parse(readFileSync(comparison, 'utf8')).models);
}
const maximum = 3800000;

async function content(response, size, hash, progress) {
  const length = response.headers.get('content-length');
  const encoding = response.headers.get('content-encoding');
  if (response.status !== 200 || !response.body || (length && Number(length) !== size) ||
      (encoding && encoding !== 'identity')) {
    await response.body?.cancel();
    return null;
  }
  const output = Buffer.alloc(size);
  let pos = 0;
  for await (const chunk of response.body) {
    if (pos + chunk.length > size) return null;
    if (chunk.length) progress();
    output.set(chunk, pos);
    pos += chunk.length;
  }
  return pos === size && createHash('sha256').update(output).digest('hex') === hash ? output : null;
}

export function createAnatomyModelHandler({objects = models, request = fetch} = {}) {
  const approved = new Map(objects.map(m => [m.sha256, m]));
  return async (req, res) => {
    if (!guardRequest(req, res, {methods: ['GET','HEAD']})) return;
    const sha = req.query?.sha;
    const item = approved.get(sha);
    if (typeof sha !== 'string' || !/^[a-f0-9]{64}$/.test(sha) || Object.keys(req.query).length !== 1 ||
        !item || item.key !== 'anatomy/v1/' + sha + '.glb.pack.gz' ||
        !Number.isSafeInteger(item.bytes) || item.bytes < 1 || item.bytes > maximum) {
      return res.status(404).end();
    }
    // Large packs can take longer than 12 s on a healthy connection. Bound
    // both inactivity and total time, including the initial request to R2.
    const controller = new AbortController();
    const cancel = () => controller.abort();
    const deadline = setTimeout(cancel, 45000);
    let idle = setTimeout(cancel, 12000);
    function progress() {
      controller.signal.throwIfAborted();
      clearTimeout(idle);
      idle = setTimeout(cancel, 12000);
    }
    try {
      const response = await request('https://assets.wdyxzl.icu/' + item.key, {
        redirect: 'error', signal: controller.signal, headers: {'Accept-Encoding': 'identity'}
      });
      const bytes = await content(response, item.bytes, sha, progress);
      controller.signal.throwIfAborted();
      if (!bytes) return res.status(response.status === 404 ? 404 : 502).end();
      res.setHeader('Content-Type', 'application/octet-stream');
      res.setHeader('Content-Length', String(bytes.length));
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Cache-Control', 'public, max-age=31536000, immutable, no-transform');
      res.setHeader('ETag', '"' + sha + '"');
      return res.status(200).end(req.method === 'HEAD' ? undefined : bytes);
    } catch {
      return res.status(502).end();
    } finally {
      clearTimeout(idle);
      clearTimeout(deadline);
    }
  };
}

export default withMonitoring('anatomy-model', createAnatomyModelHandler());

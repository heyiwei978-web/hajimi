// Frozen export for the 2026-12-30 review. Never derive upload targets from client input.
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {gunzipSync} from 'node:zlib';
import {reorder} from '../../js/anatomy-transport.mjs';

export const release = '03a698cfe01e714a0cdbddb69d9dfd94e211336779bb227363a094ca1f211f46';
export const bucket = 'hajimi-atlas';
export const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const full = '944629f412a9e7af43a8c3a92173b9684d22aa2e004884cc989faaeb723dad3c';
const bundle = 'bf1b1d3fcc9e7aaf14de74ebcef842ee15b1162ad92f57db372fe77a3fa83ff1';
export const mediaType = 'application/octet-stream';
export const validHex = s => typeof s === 'string' && /^[a-f0-9]{64}$/.test(s);

export function readRelease() {
  const root = new URL('../../content/anatomy/body/',import.meta.url);
  const rows = ['manifest.json','comparison/manifest.json'].flatMap(file =>
    JSON.parse(readFileSync(new URL(file,root),'utf8')).models);
  const hashes = rows.map(m => m.sha256);
  if (rows.length !== 368 || new Set(hashes).size !== 368 ||
      sha(JSON.stringify(rows)) !== full || sha(JSON.stringify(hashes)) !== release ||
      rows.reduce((n,m) => n+m.bytes,0) !== 134847982) {
    throw new Error('The two manifests must match the approved 368-object release');
  }
  return Object.freeze(rows.map(m => {
    if (!validHex(m.sha256) || !validHex(m.glbSha256) ||
        m.key !== 'anatomy/v1/' + m.sha256 + '.glb.pack.gz' ||
        !Number.isSafeInteger(m.bytes) || m.bytes <= 0 || m.bytes > 3800000 ||
        !Number.isSafeInteger(m.glbBytes) || m.glbBytes <= 0 || m.glbBytes > 20000000) {
      throw new Error('Invalid anatomy pack');
    }
    return Object.freeze(m);
  }));
}

export function checkBytes(m,bytes) {
  if (bytes.length !== m.bytes || sha(bytes) !== m.sha256) throw new Error('Packed SHA-256 mismatch');
  const raw = gunzipSync(bytes,{maxOutputLength:m.glbBytes});
  const glb = m.packed ? Buffer.from(reorder(raw,true,m.locality)) : raw;
  if (glb.length !== m.glbBytes || glb.toString('ascii',0,4) !== 'glTF' ||
      glb.readUInt32LE(4) !== 2 || glb.readUInt32LE(8) !== glb.length ||
      sha(glb) !== m.glbSha256) throw new Error('Decoded GLB mismatch');
  return bytes;
}

export function readLocal(folder,models = readRelease()) {
  const blobs = new Map();
  const head = Buffer.from(JSON.stringify(models.map(m => [m.sha256,m.bytes])));
  const prefix = Buffer.alloc(8);
  prefix.write('ABA1');
  prefix.writeUInt32LE(head.length,4);
  const digest = createHash('sha256').update(prefix).update(head);
  for (const m of models) {
    const bytes = readFileSync(join(folder,'objects',m.sha256+'.glb.pack.gz'));
    blobs.set(m.sha256,checkBytes(m,bytes));
    digest.update(bytes);
  }
  if (digest.digest('hex') !== bundle) throw new Error('Not the approved review container');
  return blobs;
}

export async function checkResponse(response,m) {
  const length = response.headers.get('content-length');
  const encoding = response.headers.get('content-encoding');
  if (response.status !== 200 || !response.body ||
      (length !== null && length !== String(m.bytes)) ||
      (encoding && encoding.toLowerCase() !== 'identity') ||
      response.headers.get('content-type')?.split(';')[0].trim().toLowerCase() !== mediaType) {
    await response.body?.cancel();
    throw new Error('Unexpected response metadata');
  }
  const out = Buffer.alloc(m.bytes);
  let pos = 0;
  for await (const chunk of response.body) {
    if (pos + chunk.length > m.bytes) throw new Error('Object too large');
    out.set(chunk,pos);
    pos += chunk.length;
  }
  return checkBytes(m,out.subarray(0,pos));
}

// One immutable file inventory for the anatomy build and the R2 publisher.
// Only model data is eligible. HTML, documentation and patient data never enter this list.
import {readFileSync, realpathSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {gzipSync, gunzipSync} from 'node:zlib';
import {join} from 'node:path';
import {reorder} from '../js/anatomy-transport.mjs';

export const prefix = 'anatomy/v1/';
export const origin = 'https://assets.wdyxzl.icu/';
export const digest = data => createHash('sha256').update(data).digest('hex');
const base = new URL('../content/anatomy/', import.meta.url);
const readInventory = () => JSON.parse(readFileSync(new URL('../config/anatomy-r2.json', import.meta.url)));
const hash = /^[0-9a-f]{64}$/;
const leaf = /^(?:(?:context|detail|spl)\/)?[a-z][a-z0-9-]*\.(?:glb(?:\.gz)?|bin\.gz)$/;
const packed = /^context\/(?:context|leg|routes|support|skin)\.glb\.gz$/;

export function modelInventory(rows = readInventory()) {
  if (!Array.isArray(rows) || rows.length !== 40) throw new Error('Incomplete anatomy model inventory');
  const byName = new Map();
  const sources = new Set();
  for (const row of rows) {
    const {name, source, bytes, sha256, sourceSha256} = row;
    if (typeof source !== 'string' || !leaf.test(source) || !hash.test(sha256) ||
        (packed.test(source) ? !hash.test(sourceSha256) : sourceSha256 !== undefined) ||
        !Number.isSafeInteger(bytes) || bytes <= 0 || bytes > 8_000_000 ||
        sources.has(source) || byName.has(name)) {
      throw new Error('Invalid or duplicate anatomy asset');
    }
    const stem = source.replace(/^context\//, 'um-').replace('/', '-')
      .replace(/^(um-[a-z]+)\.glb\.gz$/, '$1.glb.pack.gz');
    if (name !== 'anatomy-' + stem.replace('.', '-' + sha256.slice(0, 16) + '.')) {
      throw new Error('Unexpected anatomy object key');
    }
    sources.add(source);
    byName.set(name, Object.freeze({name, source, bytes, sha256, sourceSha256}));
  }
  return byName;
}

export function packLimb(glb, locality) {
  const coded = gzipSync(reorder(glb, false, locality), {level: 9});
  // Keep the original reviewed gzip OS byte on Windows, Linux and macOS.
  coded[9] = 10;
  return coded;
}

function checkGlb(glb) {
  if (glb.toString('ascii', 0, 4) !== 'glTF' || glb.readUInt32LE(4) !== 2 ||
      glb.readUInt32LE(8) !== glb.length || glb.toString('ascii', 16, 20) !== 'JSON') {
    throw new Error('Invalid glTF container');
  }
  const index = JSON.parse(glb.subarray(20, 20 + glb.readUInt32LE(12)));
  if (index.buffers?.length !== 1 || index.buffers[0].uri !== undefined ||
      index.images?.length || index.textures?.length || index.extensionsRequired?.length) {
    throw new Error('Only self-contained anatomy geometry may be published');
  }
}

export function verifyBytes(asset, data) {
  if (asset.bytes !== data.length || digest(data) !== asset.sha256) {
    throw new Error('Anatomy bytes differ from inventory for ' + asset.name);
  }
}

export function modelPayloads() {
  const assets = [];
  const dir = realpathSync(base);
  for (const asset of modelInventory().values()) {
    const source = new URL(asset.source, base);
    // Symlinks and junctions must not redirect the authenticated publisher.
    if (realpathSync(source) !== join(dir, asset.source)) {
      throw new Error('Unexpected anatomy asset location');
    }
    const raw = readFileSync(source);
    if (digest(raw) !== (asset.sourceSha256 || asset.sha256)) throw new Error('Invalid anatomy source digest');
    const unpacked = asset.source.endsWith('.gz') ? gunzipSync(raw, {maxOutputLength: 120_000_000}) : raw;
    if (asset.source.includes('.glb')) checkGlb(unpacked);
    const locality = /^context\/(?:context|leg)\./.test(asset.source);
    const data = asset.sourceSha256 ? packLimb(unpacked, locality) : raw;
    if (asset.sourceSha256 && digest(reorder(gunzipSync(data), true, locality)) !== digest(unpacked)) {
      throw new Error('Limb transport failed to round trip');
    }
    verifyBytes(asset, data);
    assets.push({...asset, data});
  }
  return assets;
}

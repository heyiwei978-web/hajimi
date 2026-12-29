// Offline only. Nothing from the object directory is copied into dist.
import {createHash} from 'node:crypto';
import {mkdirSync, readFileSync, writeFileSync, existsSync} from 'node:fs';
import {resolve, join} from 'node:path';
import {gzipSync, gunzipSync} from 'node:zlib';
import {reorder} from '../../js/anatomy-transport.mjs';

const sha = buf => createHash('sha256').update(buf).digest('hex');
const dir = resolve(process.argv[2]);
const out = join(dir, 'objects');
mkdirSync(out, {recursive: true});
const tag = process.argv.includes('--comparison') ? '-comparison' : '';
const entries = JSON.parse(readFileSync(join(dir, 'plan' + tag + '.json'), 'utf8'));
const index = new Map();
const objects = new Map();
for (const entry of entries) {
  const source = readFileSync(join(dir, entry.id + '.glb'));
  if (sha(source) !== entry.glbSha256) throw new Error('Input digest mismatch');
  const locality = entry.maxVertices <= 32752;
  const encoded = gzipSync(reorder(source, false, locality), {level: 9});
  const direct = entry.maxVertices < 65535 ? null : gzipSync(source, {level: 9});
  const packed = !direct || encoded.length < direct.length;
  const bytes = packed ? encoded : direct;
  const decoded = gunzipSync(bytes);
  if (sha(packed ? reorder(decoded, true, locality) : decoded) !== entry.glbSha256 ||
      bytes.length > 3800000) throw new Error('Transport or size check failed for ' + entry.id);
  const sha256 = sha(bytes);
  const file = sha256 + '.glb.pack.gz';
  const key = 'anatomy/v1/' + file;
  const path = join(out, file);
  if (existsSync(path)) {
    if (sha(readFileSync(path)) !== sha256) throw new Error('Conflicting local object');
  } else writeFileSync(path, bytes, {flag: 'wx'});
  Object.assign(entry, {packed, locality, bytes: bytes.length, sha256, key});
  const first = objects.get(sha256);
  if (first) {
    if (first.glbSha256 !== entry.glbSha256 || first.parts.join() !== entry.parts.join() ||
        first.version !== 'display' || entry.version !== 'source') throw new Error('Unexpected shared object');
    // All corrections in this pack were declined. Both views use exactly
    // the same source geometry and must transfer it only once.
    first.version = 'shared';
    first.sameSurfaces = true;
    continue;
  }
  objects.set(sha256,entry);
  index.set(sha256, bytes);
}
writeFileSync(join(dir, 'packed' + tag + '.json'), JSON.stringify([...objects.values()], null, 2) + '\n');

// A reviewer can load the very same object bytes offline. Files are sliced
// on demand by hash. Labels, HTML, code and target URLs never come from it.
const header = Buffer.from(JSON.stringify([...index].map(([id, bytes]) => [id, bytes.length])));
const prefix = Buffer.alloc(8);
prefix.write('ABA1');
prefix.writeUInt32LE(header.length, 4);
const bundle = Buffer.concat([prefix, header, ...index.values()]);
const name = 'atlas-' + sha(bundle).slice(0, 16) + '.a3d';
const path = join(dir, name);
if (!existsSync(path)) writeFileSync(path, bundle, {flag: 'wx'});
if (sha(readFileSync(path)) !== sha(bundle)) throw new Error('Bundle integrity');
console.log('Verified', index.size, 'objects, local bundle', name, bundle.length, 'bytes');

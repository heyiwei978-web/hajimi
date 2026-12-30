// Recheck the exact transport bytes through the same decoder as WebGL.
// Read-only network mode. No account credentials or writes to R2.
import {createHash} from 'node:crypto';
import {existsSync, openAsBlob, readFileSync, writeFileSync} from 'node:fs';
import {join, resolve} from 'node:path';
import {gunzipSync} from 'node:zlib';
import {regionalCatalog} from '../anatomy-body.mjs';
import {reorder} from '../../js/anatomy-transport.mjs';
import {openBundle} from '../../js/anatomy-body.mjs';

const sha = buf => createHash('sha256').update(buf).digest('hex');
const read = file => JSON.parse(readFileSync(new URL('../../content/anatomy/' + file, import.meta.url)));
const {index:{parts,packs,credit},models} = regionalCatalog(read('manifest.json'));
const area = new Map(parts.map(p => [p.id,p.stage]));
const output = resolve(process.argv[2]);
const remote = process.argv.includes('--verify-remote');
const index = sha(JSON.stringify(packs.map(p => p.sha256)));
const head = Buffer.from(JSON.stringify(packs.map(p => [p.sha256,p.bytes])));
const prefix = Buffer.alloc(8);
prefix.write('ABA1');
prefix.writeUInt32LE(head.length,4);
const inventory = [];
const bytesTotal = packs.reduce((sum, pack) => sum + pack.bytes, 0);
// Keep just one bundle buffer. Copy each object only after verifying it.
const checked = Buffer.alloc(prefix.length + head.length + bytesTotal);
let offset = prefix.copy(checked);
offset += head.copy(checked, offset);
const byStage = {};
for (const entry of models) {
  const {sha256,key,id,packed,locality,glbSha256,glbBytes,bytes,version} = entry;
  const stage = area.get(entry.parts[0]);
  if (!entry.parts.every(k => area.get(k) === stage)) throw new Error('Mixed stage pack ' + id);
  if (!/^[a-z0-9-]+-FMA\d+$/.test(id)) throw new Error('Invalid pack ID');
  const name = sha256 + '.glb.pack.gz';
  const blob = readFileSync(join(output,'objects',name));
  const source = readFileSync(join(output,id + '.glb'));
  if (blob.length !== bytes || sha(blob) !== sha256 || source.length !== glbBytes ||
      sha(source) !== glbSha256) throw new Error('Source or packed bytes changed ' + id);
  const raw = gunzipSync(blob,{maxOutputLength:glbBytes});
  const glb = packed ? Buffer.from(reorder(raw,true,locality)) : raw;
  if (!source.equals(glb) || glb.readUInt32LE(8) !== glbBytes) throw new Error('GLB mismatch ' + id);
  const doc = JSON.parse(glb.subarray(20,20+glb.readUInt32LE(12)));
  if (!doc.asset.copyright.includes(credit) || doc.nodes.length !== entry.parts.length ||
      doc.nodes.some((n,i) => n.name !== entry.parts[i] || n.mesh !== i || Object.keys(n).length !== 2) ||
      doc.buffers.length !== 1 || doc.buffers[0].uri) throw new Error('Unexpected glTF node or source');
  let count = 0;
  for (const mesh of doc.meshes) {
    const {attributes,indices} = mesh.primitives[0];
    const position = doc.accessors[attributes.POSITION], faces = doc.accessors[indices];
    if (!position.count || !faces.count || faces.count % 3 !== 0 || position.type !== 'VEC3' ||
        ![5123,5125].includes(faces.componentType)) throw new Error('Invalid geometry');
    const start = 28 + glb.readUInt32LE(12) + doc.bufferViews[faces.bufferView].byteOffset;
    const stride = faces.componentType === 5123 ? 2 : 4;
    for (let i=0; i<faces.count; i++) {
      if (glb.readUIntLE(start+i*stride,stride) >= position.count) throw new Error('Index outside vertex array');
    }
    count += faces.count / 3;
  }
  if (count !== entry.triangles) throw new Error('Triangle mismatch ' + id);
  const summary = byStage[stage] ||= {objects:0,bytes:0,sourceOnly:0,displayOnly:0,shared:0};
  summary.objects++;
  summary.bytes += bytes;
  summary[version === 'shared' ? 'shared' : version+'Only'] += bytes;
  offset += blob.copy(checked, offset);
  inventory.push({stage,key,file:'objects/' + name,bytes,sha256,glbSha256,
    contentType:'application/octet-stream',url:'https://assets.wdyxzl.icu/' + key});
}

if (offset !== checked.length) throw new Error('Bundle length mismatch');
const digest = sha(checked);
const bundle = 'atlas-' + digest.slice(0,16) + '.a3d';
if (byStage.comparison && !existsSync(join(output,bundle))) {
  // One offline container, two independently verified catalogues. Geometry
  // is still selected by release and region. Never overwrite old output.
  writeFileSync(join(output,bundle),checked,{flag:'wx'});
}
// Read the actual header and ordered slices back from disk through the viewer.
// Hash in file order so a reordered bundle still fails the full digest check.
const file = await openAsBlob(join(output,bundle));
const blobs = await openBundle(file,packs);
const readback = createHash('sha256');
readback.update(new Uint8Array(await file.slice(0, prefix.length + head.length).arrayBuffer()));
for (const [hash,blob] of blobs) {
  const slice = Buffer.from(await blob.arrayBuffer());
  readback.update(slice);
  if (sha(slice) !== hash) throw new Error('Bundle slice mismatch');
}
if (readback.digest('hex') !== digest) throw new Error('Bundle digest mismatch');
const receipt = {index, bundle, sha256:digest, fileBytes:file.size, parts:parts.length, byStage,
  count:inventory.length, bytes:bytesTotal};
console.log(JSON.stringify(receipt));
writeFileSync(join(output,'r2-inventory.json'),JSON.stringify({...receipt,objects:inventory},null,2) + '\n');
if (remote) {
  for (const {key,bytes,url,sha256} of inventory) {
    const response = await fetch(url,{redirect:'error',signal:AbortSignal.timeout(15000),
      headers:{'Accept-Encoding':'identity'}});
    if (response.status !== 200 || Number(response.headers.get('content-length')) !== bytes ||
        sha(Buffer.from(await response.arrayBuffer())) !== sha256) throw new Error('R2 unverified ' + key);
  }
  writeFileSync(new URL('../../content/anatomy/body/r2-verification.json',import.meta.url),
    JSON.stringify({index,checked:inventory.length},null,2) + '\n');
}

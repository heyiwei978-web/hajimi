// Read source GLBs directly. Do not fetch remote resources or build the site.
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {createHash} from 'node:crypto';
import {gunzipSync} from 'node:zlib';

export const hash = b => createHash('sha256').update(b).digest('hex');
export const localImport = (root, ...path) => import(pathToFileURL(join(root, ...path)).href);
export const sourceHash = path => hash(readFileSync(path, 'utf8').replace(/\r\n/g, '\n'));

// Match the parameters used by the pose functions, independent of the camera,
// captions and formatting. The full storyboard hash is reported separately.
export function poseHash(board) {
  const shots = board.shots.map(({seconds, stage, key, index, window, position, translucent, field}) =>
    ({seconds, stage, key, index, window, position, translucent, field}));
  return hash(JSON.stringify({id: board.id, fx: board.fx, shots}, (key, v) => key === 'note' ? undefined : v));
}

export async function loadSources(repo) {
  const {BufferAttribute, Matrix4} = await localImport(repo, 'node_modules/three/build/three.module.js');
  const {GLTFLoader} = await localImport(repo, 'node_modules/three/examples/jsm/loaders/GLTFLoader.js');
  const {contactPositions} = await localImport(repo, 'js/anatomy-transport.mjs');
  const base = join(repo, 'content/anatomy');
  const read = name => readFileSync(join(base, name));
  const packed = read('context/contact.bin.gz');
  const bin = gunzipSync(packed);
  const offset = bin.readUInt32LE() + 4;
  const overlay = JSON.parse(bin.subarray(4, offset));
  if (overlay.format !== 1 || overlay.review !== 'pending') throw Error('Unknown correction overlay');
  const payload = bin.subarray(offset);
  const body = JSON.parse(read('manifest.json')).models.body.bone;
  const loader = new GLTFLoader();
  const sources = new Map();
  const log = {overlaySha256: hash(packed), sources: {}, corrected: 0, units: 'scene ×1000'};
  const identity = new Matrix4();
  const retracted = new Set(JSON.parse(read('context/limb.json')).retractions.map(x => x.id));
  for (const name of ['context', 'leg', 'support', 'routes', 'skin', 'body']) {
    const isBody = name === 'body';
    const glb = isBody ? read('body-bone.glb') : gunzipSync(read('context/' + name + '.glb.gz'));
    const digest = hash(glb);
    if (digest !== (isBody ? body.sha256 : overlay.sources[name])) {
      throw Error('Unverified GLB digest for ' + name);
    }
    const {scene} = await loader.parseAsync(glb.buffer.slice(glb.byteOffset, glb.byteOffset + glb.length), '');
    scene.updateMatrixWorld(true);
    let count = 0;
    scene.traverse(m => {
      if (!m.isMesh) return;
      const id = m.name;
      if (name === 'leg' && (id === 'UM41' || retracted.has(id))) return;
      if (!id || sources.has(id) || !m.matrixWorld.equals(identity)) {
        throw Error('Ambiguous source coordinates for ' + id);
      }
      const g = m.geometry;
      const attr = g.getAttribute('position');
      const part = isBody ? undefined : overlay.parts[id];
      if (part && part.count !== attr.count) throw Error('Overlay vertex mismatch for ' + id);
      if (part?.ao != null) {
        const values = Uint8Array.from(payload.subarray(part.ao, part.ao + attr.count));
        if (values.length !== attr.count || values.some(x => x > 7)) throw Error('Invalid AO for ' + id);
        for (let i = 0; i < values.length; ++i) values[i] *= 36;
        g.setAttribute('occlusion', new BufferAttribute(values, 1, true));
      }
      if (part?.offset != null) {
        attr.array.set(contactPositions(attr.array.slice(), payload, part));
        attr.needsUpdate = true;
        log.corrected++;
      }
      if (part?.offset != null || !g.getAttribute('normal')) g.computeVertexNormals();
      g.scale(1000, 1000, 1000);
      g.computeBoundingSphere();
      g.computeBoundingBox();
      sources.set(id, g);
      count++;
    });
    log.sources[name] = {count, sha256: digest, decodedBytes: glb.length};
  }
  for (const key of Object.keys(overlay.parts)) {
    if (!sources.has(key)) throw Error('Missing source for overlay part ' + key);
  }
  if (!retracted.size || [...retracted].some(k => !sources.has(k))) {
    throw Error('Incomplete replacement support meshes');
  }
  log.count = sources.size;
  return {sources, log};
}

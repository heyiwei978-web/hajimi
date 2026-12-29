// Lossless UM transport v2. Predict each coordinate's raw IEEE-754 word
// from the same axis at the preceding vertex. For indices, predict each
// corner from the corresponding corner of the preceding triangle. Fold
// signed modular differences, then group byte lanes for gzip. The loader
// restores the original glTF bytes before parsing, with no quantisation.
// V3 for irregular UM triangulations. Predict the next unseen vertex
// or one of the 32 most recent neighbours, otherwise code a residual.
// The regular swept tubes and skin remain smaller with the v2 predictor.
function neighbours(words, restore) {
  const cache = new Int32Array(32).fill(-1);
  const seen = new Uint8Array(32752);
  let next = 0;
  for (let i = 0; i < words.length; ++i) {
    const code = words[i] - 32;
    const id = !restore ? words[i] : !words[i] ? next : code <= 0
      ? cache[words[i] - 1] : next + ((code >>> 1) ^ -(code & 1));
    if (id < 0 || id >= seen.length) throw new Error('Invalid limb vertex index');
    const key = cache.indexOf(id);
    const delta = id - next;
    words[i] = restore ? id : !delta ? 0 : key !== -1 ? key + 1 : 32 + ((delta << 1) ^ (delta >> 31));
    cache.copyWithin(1, 0, key === -1 ? 31 : key);
    cache[0] = id;
    seen[id] = 1;
    while (seen[next]) next++;
  }
}

export function reorder(data, restore, locality = false) {
  const view = new DataView(data.buffer, data.byteOffset, data.length);
  const start = 28 + view.getUint32(12, true);
  const json = new TextDecoder().decode(data.subarray(20, start-8));
  const {accessors, bufferViews} = JSON.parse(json);
  const out = new Uint8Array(data);
  for (const a of accessors) {
    const v = bufferViews[a.bufferView];
    // Regional meshes can exceed 65,535 vertices. Keep the 32-bit
    // triangle deltas lossless and the legacy short-index encoding intact.
    const short = a.type === 'SCALAR' && a.componentType === 5123;
    const indices = short || (a.type === 'SCALAR' && a.componentType === 5125);
    const predicted = short && locality;
    const stride = short ? 6 : 12;
    const count = indices ? a.count / 3 : a.count;
    const offset = start + v.byteOffset;
    if ((!indices && (a.type !== 'VEC3' || a.componentType !== 5126)) ||
        v.byteStride || a.byteOffset || !Number.isInteger(count) || v.byteLength !== stride*count ||
        !Number.isSafeInteger(offset) || offset < start || offset+v.byteLength > data.length) {
      throw new Error('Unexpected limb buffer layout');
    }
    const source = new Uint8Array(data.subarray(offset, offset+v.byteLength));
    const target = out.subarray(offset, offset+v.byteLength);
    const Word = short ? Uint16Array : Uint32Array;
    const first = indices ? 0 : 3;
    if (predicted && !restore) neighbours(new Uint16Array(source.buffer), false);
    else if (!restore) {
      const words = new Word(source.buffer);
      for (let i=words.length-1; i>=first; i--) {
        const delta = words[i] - (i < 3 ? 0 : words[i-3]);
        const signed = short ? (delta << 16) >> 16 : delta | 0;
        words[i] = (signed << 1) ^ (signed >> 31);
      }
    }
    const lanes = predicted ? 2 : stride;
    const n = v.byteLength / lanes;
    for (let lane=0; lane<lanes; lane++) {
      for (let i=0; i<n; i++) {
        const a = lane*n+i, b = i*lanes+lane;
        if (restore) target[b] = source[a];
        else target[a] = source[b];
      }
    }
    if (predicted && restore) neighbours(new Uint16Array(target.buffer, target.byteOffset, count*3), true);
    else if (restore) {
      const words = new Word(target.buffer, target.byteOffset, count*3);
      for (let i=first; i<words.length; i++) {
        const delta = (words[i] >>> 1) ^ -(words[i] & 1);
        words[i] = delta + (i < 3 ? 0 : words[i-3]);
      }
    }
  }
  return out;
}

// Teaching overlay only. A change of view always starts with the same
// unmodified float32 coordinates, even after many original/teaching swaps.
// Swept paths store one translation and one radius ratio per 12-vertex ring.
export function contactPositions(source, bytes, part) {
  const {count, offset, step, ring} = part;
  if (source.length !== 3 * count) throw new Error('Contact vertex count mismatch');
  const out = source.slice();
  const stride = ring ? 36 : 3, n = ring ? count / 3 : source.length;
  if (out.length % stride || !(step > 0) || !(offset >= 0) || offset + 2 * n > bytes.length) {
    throw new Error('Invalid contact patch');
  }
  let i = offset;
  function read() {
    const u = bytes[i] + 256 * bytes[i + n];
    ++i;
    return ((u >>> 1) ^ -(u & 1)) * step;
  }
  for (let j = 0; j < out.length; j += stride) {
    if (!ring) {
      for (let a = j; a < j + 3; ++a) out[a] += read() * .001;
      continue;
    }
    const move = [read(), read(), read()], ratio = read();
    for (let axis = j; axis < j + 3; axis++) {
      let sum = 0;
      for (let a = axis; a < j + stride; a += 3) sum += source[a];
      for (let a = axis; a < j + stride; a += 3) {
        out[a] += move[axis-j] * .001 + (ratio - 1) * (source[a] - sum / 12);
      }
    }
  }
  return out;
}

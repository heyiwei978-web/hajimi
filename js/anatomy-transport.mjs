// Lossless UM transport v2. Predict each coordinate's raw IEEE-754 word
// from the same axis at the preceding vertex. For indices, predict each
// corner from the corresponding corner of the preceding triangle. Fold
// signed modular differences, then group byte lanes for gzip. The loader
// restores the original glTF bytes before parsing, with no quantisation.
export function reorder(data, restore) {
  const view = new DataView(data.buffer, data.byteOffset, data.length);
  const start = 28 + view.getUint32(12, true);
  const json = new TextDecoder().decode(data.subarray(20, start-8));
  const {accessors, bufferViews} = JSON.parse(json);
  const out = new Uint8Array(data);
  for (const a of accessors) {
    const v = bufferViews[a.bufferView];
    const indices = a.type === 'SCALAR' && a.componentType === 5123;
    const stride = indices ? 6 : 12;
    const count = indices ? a.count / 3 : a.count;
    const offset = start + v.byteOffset;
    if ((!indices && (a.type !== 'VEC3' || a.componentType !== 5126)) ||
        v.byteStride || a.byteOffset || !Number.isInteger(count) || v.byteLength !== stride*count ||
        !Number.isSafeInteger(offset) || offset < start || offset+v.byteLength > data.length) {
      throw new Error('Unexpected limb buffer layout');
    }
    const source = new Uint8Array(data.subarray(offset, offset+v.byteLength));
    const target = out.subarray(offset, offset+v.byteLength);
    const Word = indices ? Uint16Array : Uint32Array;
    const first = indices ? 0 : 3;
    if (!restore) {
      const words = new Word(source.buffer);
      for (let i=words.length-1; i>=first; i--) {
        const delta = words[i] - (i < 3 ? 0 : words[i-3]);
        const signed = indices ? (delta << 16) >> 16 : delta | 0;
        words[i] = (signed << 1) ^ (signed >> 31);
      }
    }
    for (let lane=0; lane<stride; lane++) {
      for (let i=0; i<count; i++) {
        const a = lane*count+i, b = i*stride+lane;
        if (restore) target[b] = source[a];
        else target[a] = source[b];
      }
    }
    if (restore) {
      const words = new Word(target.buffer, target.byteOffset, count*3);
      for (let i=first; i<words.length; i++) {
        const delta = (words[i] >>> 1) ^ -(words[i] & 1);
        words[i] = delta + (i < 3 ? 0 : words[i-3]);
      }
    }
  }
  return out;
}

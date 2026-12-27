// Lossless transport for the tightly packed UM and teaching GLBs. Leave
// glTF metadata alone. Put matching byte positions together for gzip and
// delta-code indices per triangle corner. Reverse before GLTFLoader.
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
    if (indices && !restore) {
      const ids = new Uint16Array(source.buffer);
      for (let i=ids.length-1; i>=3; i--) ids[i] -= ids[i-3];
    }
    for (let lane=0; lane<stride; lane++) {
      for (let i=0; i<count; i++) {
        const a = lane*count+i, b = i*stride+lane;
        if (restore) target[b] = source[a];
        else target[a] = source[b];
      }
    }
    if (indices && restore) {
      const ids = new Uint16Array(target.buffer, target.byteOffset, count*3);
      for (let i=3; i<ids.length; i++) ids[i] += ids[i-3];
    }
  }
  return out;
}

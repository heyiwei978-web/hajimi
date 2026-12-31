const maximum = 1_000_000;

async function limited(stream, size) {
  const reader = stream.getReader();
  const data = new Uint8Array(size);
  let cursor = 0;
  while (true) {
    const {value, done} = await reader.read();
    if (done) return data.subarray(0, cursor);
    if (cursor + value.length > size) {
      await reader.cancel();
      throw new Error('Study too large');
    }
    data.set(value, cursor);
    cursor += value.length;
  }
}

async function unpack(bytes) {
  if (bytes.length < 18) throw new Error('Invalid gzip study');
  const length = new DataView(bytes.buffer, bytes.byteOffset, bytes.length).getUint32(bytes.length - 4, true);
  if (!length || length > maximum) throw new Error('Study too large');
  let data;
  if (typeof DecompressionStream === 'function') {
    const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
    data = await limited(stream, length);
  } else {
    // Use the same locally shipped decoder as the fracture atlas.
    const path = 'ATLAS_INFLATER';
    if (!/^\/assets\/atlas-inflate-[a-f0-9]{12}\.js$/.test(path)) throw new Error('Missing study decoder');
    const {gunzipSync} = await import(path);
    data = gunzipSync(bytes, {out:new Uint8Array(length)});
  }
  if (data.length !== length) throw new Error('Invalid gzip study');
  return data;
}

// Decompress only the requested directory or storyboard. The filename identifies
// the decoded data, including on hosts that already apply gzip decoding.
export async function readStudy(url) {
  const match = /^\/assets\/anatomy-(?:body-(?:catalog|crossings)|procedure-[a-z0-9-]+)-([0-9a-f]{16})\.json(\.gz)?$/.exec(url);
  if (!match) throw new Error('Invalid study path');
  const response = await fetch(url, {mode:'same-origin', credentials:'omit', redirect:'error', referrerPolicy:'no-referrer'});
  if (response.status !== 200 || !response.body) throw new Error('Study unavailable');
  let bytes = await limited(response.body, maximum);
  if (match[2] && bytes[0] === 31 && bytes[1] === 139) bytes = await unpack(bytes);
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
  const key = Array.from(digest.subarray(0, 8), n => n.toString(16).padStart(2, '0')).join('');
  if (key !== match[1]) throw new Error('Study data mismatch');
  return JSON.parse(new TextDecoder('utf-8', {fatal:true}).decode(bytes));
}

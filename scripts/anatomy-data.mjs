// Only the two regional indexes and registered storyboards use this transport.
// Hash the original JSON so local and deployed data have the same identity.
import {createHash} from 'node:crypto';
import {readFileSync, writeFileSync} from 'node:fs';
import {gzipSync, gunzipSync} from 'node:zlib';

const limit = 1_000_000;
const key = bytes => createHash('sha256').update(bytes).digest('hex').slice(0, 16);
const name = /^(body-(catalog|crossings)|procedure-fx-[a-z0-9-]+)$/;

export function writeStudy(assets, stem, json, compressed) {
  const bytes = Buffer.from(json);
  if (!name.test(stem) || bytes.length > limit) throw new Error('Unexpected anatomy study');
  const data = compressed ? gzipSync(bytes, {level: 9}) : bytes;
  const file = 'anatomy-' + stem + '-' + key(bytes) + (compressed ? '.json.gz' : '.json');
  writeFileSync(new URL(file, assets), data, {flag: 'wx'});
  return '/assets/' + file;
}

export function checkStudy(directory, path, stem, source) {
  const bytes = Buffer.from(source);
  if (!name.test(stem) || typeof path !== 'string' || bytes.length > limit ||
      path !== '/assets/anatomy-' + stem + '-' + key(bytes) + '.json.gz') {
    throw new Error('Unexpected anatomy data path');
  }
  const file = readFileSync(new URL(path.slice(1), directory));
  if (!gunzipSync(file, {maxOutputLength: limit}).equals(bytes)) throw new Error('Anatomy data mismatch');
  return path.slice('/assets/'.length);
}

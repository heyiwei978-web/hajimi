import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {gzipSync} from 'node:zlib';
import {checkDeployment} from '../scripts/check-deployment-build.mjs';

const base = 'https://atlas.example.test/atlas';
const url = name => base + '/' + name + '.jpg';
const index = limb => 'assets/' + limb + '-atlas-0123456789ab.json';
const card = (src, thumb) => JSON.stringify({cards: [{src: url(src), thumb: url(thumb)}]});

function fixture() {
  const names = ['patella-01-0123456789ab', 'leg-thumb', 'arm', 'arm-thumb'].map(name => name + '.jpg');
  const data = {
    'index.html': 'home',
    '404.html': 'missing',
    'home.html': 'home',
    'library.html': '<html data-record-templates-paused><h1>病历模板暂时下架</h1></html>',
    'study.html': 'study',
    'classification.html': ['upper', 'lower'].map(limb =>
      '<meta name="' + limb + '-atlas-index" content="/' + index(limb) + '">').join('') +
      '<img data-card="01" data-src="' + url('patella-01-0123456789ab') + '">',
    [index('upper')]: card('arm', 'arm-thumb'),
    [index('lower')]: card('patella-01-0123456789ab', 'leg-thumb')
  };
  const sizes = new Map(Object.entries(data).map(([file, text]) => [file, Buffer.byteLength(text)]));
  const run = (baseUrl = base + '/') => checkDeployment({baseUrl, names, sizes, read: file => data[file], routes: ['/study.html']});
  return {data, sizes, run};
}

test('complete paused external build at the exact budget passes, then one more byte fails', () => {
  const {sizes, run} = fixture();
  const padding = 10444341 - [...sizes.values()].reduce((a, b) => a + b);
  sizes.set('unrelated/file.dat', padding);
  assert.deepEqual(run(), {bytes: 10444341, files: sizes.size, images: 4, references: 5});
  sizes.set('unrelated/file.dat', padding + 1);
  assert.throws(run, /budget.*10444342.*10444341/);
});

test('compressed external indexes still require all images, intact data and a matching digest', () => {
  const {data, sizes, run} = fixture();
  function pack(limb, json) {
    const hash = createHash('sha256').update(json).digest('hex').slice(0, 12);
    const file = 'assets/' + limb + '-atlas-' + hash + '.json.gz';
    data[file] = gzipSync(json);
    data['classification.html'] = data['classification.html'].replace(index(limb), file);
    sizes.delete(index(limb));
    sizes.set(file, data[file].length);
    return file;
  }
  const file = pack('upper', data[index('upper')]);
  pack('lower', data[index('lower')]);
  assert.equal(run().references, 5);
  data[file] = data[file].subarray(0, -1);
  assert.throws(run, /Unreadable atlas/);
  data[file] = gzipSync(data[index('lower')]);
  assert.throws(run, /Unreadable atlas/);
  const other = fixture();
  const bad = card('unknown', 'arm-thumb');
  const badName = 'assets/upper-atlas-' + createHash('sha256').update(bad).digest('hex').slice(0, 12) + '.json.gz';
  other.data[badName] = gzipSync(bad);
  other.data['classification.html'] = other.data['classification.html'].replace(index('upper'), badName);
  assert.throws(other.run, /Unknown or duplicate atlas/);
});

test('reject missing routes, empty critical pages and reintroduced template assets', () => {
  for (const file of ['study.html', 'home.html', 'index.html', '404.html', 'library.html', 'classification.html']) {
    const {sizes, run} = fixture();
    sizes.set(file, 0);
    assert.throws(run, /Missing or empty/);
  }
  const {data, run} = fixture();
  data['library.html'] = '<html><h1>病历模板暂时下架</h1></html>';
  assert.throws(run, /paused/);
  const other = fixture();
  other.sizes.set('library-loader.js', 1);
  assert.throws(other.run, /paused/);
});

test('local images, broken atlas indexes and a missing image cannot pass', () => {
  const {sizes, run} = fixture();
  sizes.set('nested/arm.jpg', 1);
  assert.throws(run, /bundled atlas/);
  for (const replacement of ['{', '{}', '{"cards":[]}', card('arm', 'arm'), card('arm', 'unknown')]) {
    const f = fixture();
    f.data[index('upper')] = replacement;
    assert.throws(f.run, /atlas/);
  }
  const f = fixture();
  f.data['classification.html'] = f.data['classification.html'].replace('upper-atlas', 'unknown');
  assert.throws(f.run, /atlas/);
  const other = fixture();
  other.data['classification.html'] = other.data['classification.html'].replace('data-card="01"', 'data-card="02"');
  assert.throws(other.run, /patella atlas/);
});

test('local, mixed and malformed bases fail without echoing their values', () => {
  const {data, run} = fixture();
  for (const input of ['', 'http://fixture.invalid', 'https://fixture.invalid', 'https://fixture.invalid?q=1']) {
    assert.throws(() => run(input), error => !error.message.includes('fixture.invalid') && /ATLAS_ASSET_BASE_URL|atlas/.test(error.message));
  }
  data['classification.html'] = data['classification.html'].replace(base, '/assets');
  assert.throws(run, /atlas/);
});

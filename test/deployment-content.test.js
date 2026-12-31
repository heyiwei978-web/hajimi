import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {gzipSync} from 'node:zlib';
import {mkdtempSync, readFileSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {buildHome, buildSite} from '../scripts/build-home.mjs';
import {checkDeploymentContent, checkPublishedContent} from '../scripts/check-deployment-content.mjs';

const baseUrl = 'https://images.example.test/atlas';

// npm test runs this build in isolation, independent of dist/ and local atlas settings.
test('the published external build agrees with the source catalogs and contains no template output', t => {
  const root = mkdtempSync(join(tmpdir(), 'hajimi-deployment-'));
  t.after(() => rmSync(root, {recursive: true, force: true}));
  const dir = pathToFileURL(join(root, 'dist') + '/');
  const output = buildHome(readFileSync(new URL('../index.html', import.meta.url), 'utf8'));
  buildSite(dir, output, {atlasAssetBaseUrl: baseUrl, externalModels: true});
  const result = checkPublishedContent(dir, baseUrl);
  assert.ok(result.cards > 0 && result.subtypes > 0);
});

const row = id => ({id, sha: 'a'.repeat(64), thumbSha: 'b'.repeat(64)});
const catalogs = {upper: [row('U1'), row('U2')], lower: [row('P01')]};
const figures = {demo: {left: ['U1', 'U2'], right: ['U1']}};
function fixture() {
  const arm = id => ({id, src: baseUrl + '/arm-' + id + '-aaaaaaaaaaaa.jpg',
    thumb: baseUrl + '/arm-thumb-' + id + '-bbbbbbbbbbbb.jpg'});
  const docs = {
    'upper-atlas': {cards: [arm('U1'), arm('U2')]},
    'lower-atlas': {cards: [{id: 'P01', src: baseUrl + '/patella-01-aaaaaaaaaaaa.jpg',
      thumb: baseUrl + '/leg-thumb-P01-bbbbbbbbbbbb.jpg'}]},
    'subtypes-demo': {groups: structuredClone(figures.demo), cards: [arm('U1'), arm('U2')]}
  };
  const data = new Map();
  function render() {
    const links = [];
    for (const [key, doc] of Object.entries(docs)) {
      const body = JSON.stringify(doc);
      const digest = createHash('sha256').update(body).digest('hex').slice(0, 12);
      const file = 'assets/' + key + '-' + digest + '.json';
      data.set(file, body);
      links.push('<meta name="' + key + (key.endsWith('-atlas') ? '-index' : '') + '" content="/' + file + '">');
    }
    data.set('classification.html', links.join('\n'));
  }
  const run = () => checkDeploymentContent({files: new Set(data.keys()), read: f => data.get(f), baseUrl, catalogs, figures});
  return {data, docs, render, run};
}

test('compressed limb indexes must expand to the original digest and card data', () => {
  const {data, render, run} = fixture();
  render();
  const plain = [...data.keys()].find(name => name.startsWith('assets/upper-atlas-'));
  const packed = plain + '.gz';
  data.set('classification.html', data.get('classification.html').replace(plain, packed));
  data.set(packed, gzipSync(data.get(plain)));
  assert.deepEqual(run(), {cards: 3, subtypes: 1});
  data.set(packed, gzipSync('{}'));
  assert.throws(run, /digest mismatch/);
  data.set(packed, Buffer.from('uncompressed'));
  assert.throws(run, /Invalid compressed atlas/);
});

test('paused bundles reject template chunks and case lists even when the landing page is intact', () => {
  const {data, render, run} = fixture();
  render();
  data.set('note-case.js', '');
  assert.deepEqual(run(), {cards: 3, subtypes: 1});
  const hash = '0123456789abcdef0123';
  for (const name of ['records-' + hash + '.json', 'library-manifest-' + hash + '.js', 'catalog-demo-' + hash + '.js',
    'app-runtime-' + hash + '.js', 'department-runtime-' + hash + '.js', 'note-cases.json', 'workstation-cases.js']) {
    data.set(name, '');
    assert.throws(run, /template output/);
    data.delete(name);
  }
});

test('known image URLs cannot be swapped between limbs, cards or image roles', () => {
  for (const change of ['limb', 'id', 'role', 'duplicate']) {
    const {docs, render, run} = fixture();
    const [a, b] = docs['upper-atlas'].cards;
    const [p] = docs['lower-atlas'].cards;
    if (change === 'limb') [docs['upper-atlas'].cards[0], docs['lower-atlas'].cards[0]] = [p, a];
    if (change === 'id') [a.src, b.src] = [b.src, a.src];
    if (change === 'role') [p.src, p.thumb] = [p.thumb, p.src];
    if (change === 'duplicate') docs['upper-atlas'].cards[1] = a;
    render();
    assert.throws(run, /card/i);
  }
});

test('detail indexes require one matching reference, readable contents and the expected digest', () => {
  for (const change of ['duplicate', 'missing', 'path', 'content', 'tag']) {
    const {data, render, run} = fixture();
    render();
    const file = [...data.keys()].find(key => key.startsWith('assets/subtypes-'));
    const page = data.get('classification.html');
    if (change === 'missing') data.delete(file);
    if (change === 'duplicate') data.set('classification.html', page + '\n' + page.split('\n').at(-1));
    if (change === 'path') data.set('classification.html', page.replace(file, 'other/' + file));
    if (change === 'content') data.set(file, '{}');
    if (change === 'tag') data.set('classification.html', page.replace('name="subtypes-demo"', 'name="other"'));
    assert.throws(run, /index/);
  }
});

test('an earlier empty or reordered meta tag cannot shadow the verified index', () => {
  for (const tag of [
    '<meta name="subtypes-demo" content="">',
    '<meta content="/wrong.json" name="upper-atlas-index">',
    "<META name='lower-atlas-index' content='/wrong.json'>",
    '<meta name=subtypes-demo>'
  ]) {
    const {data, render, run} = fixture();
    render();
    data.set('classification.html', tag + '\n' + data.get('classification.html'));
    assert.throws(run, /index/);
  }
});

test('a freshly hashed detail index must still agree with the source groups and main card data', () => {
  for (const change of ['src', 'groups', 'extra']) {
    const {docs, render, run} = fixture();
    const doc = docs['subtypes-demo'];
    if (change === 'src') doc.cards[0].src = doc.cards[0].thumb;
    if (change === 'groups') doc.groups.right = ['U2'];
    if (change === 'extra') doc.cards.push(doc.cards[0]);
    render();
    assert.throws(run, /Subtype index/);
  }
});

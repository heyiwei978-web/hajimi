import test from 'node:test';
import assert from 'node:assert/strict';
import {atlasImageUrl,normalizeAtlasAssetBaseUrl} from '../scripts/atlas-assets.mjs';

const origin = 'https://atlas.example.test';
const marker = 'SYNTHETIC_MARKER_ONLY';

test('reject invalid or ambiguous bases without echoing any supplied text', () => {
  for (const value of [
    marker, 'http://atlas.example.test/' + marker, 'https:' + marker, 'https:////' + marker,
    'https://' + marker + '@atlas.example.test', 'https://:' + marker + '@atlas.example.test',
    'https://@atlas.example.test/' + marker, origin + '/?' + marker, origin + '/#' + marker,
    origin + '/' + marker + '?', origin + '/' + marker + '#', origin + '/a\n' + marker,
    origin + '/a\\' + marker, origin + '/"' + marker, origin + '/<' + marker
  ]) {
    assert.throws(() => normalizeAtlasAssetBaseUrl(value), error => {
      assert.match(error.message, /ATLAS_ASSET_BASE_URL.*https absolute URL/);
      assert.ok(!error.message.includes(marker) && !error.stack.includes(marker));
      assert.equal(error.cause, undefined);
      return true;
    });
  }
});

test('reject bases that HTML or replacement strings would reinterpret', () => {
  for (const token of ['&amp;', '&quest;', '&copy', '$&', '$$']) {
    assert.throws(() => normalizeAtlasAssetBaseUrl(origin + '/' + marker + '/' + token), error => {
      assert.match(error.message, /ATLAS_ASSET_BASE_URL/);
      assert.ok(!error.stack.includes(marker));
      return true;
    });
  }
  const escaped = origin + '/a%26b/%24%24/$value';
  assert.equal(normalizeAtlasAssetBaseUrl(escaped), escaped);
});

test('ordinary HTTPS hosts and paths retain their exact published spelling', t => {
  const warning = t.mock.method(console, 'warn', () => {});
  for (const base of [origin, origin + ':8443/a%20b', origin + '/sub/@atlas', 'https://[::1]:9443/images']) {
    const normalized = normalizeAtlasAssetBaseUrl('  ' + base + '/// ');
    assert.equal(normalized, base);
    assert.equal(atlasImageUrl(normalized, 'img.jpg'), base + '/img.jpg');
  }
  assert.equal(warning.mock.callCount(), 0);
});

test('the local fallback warns about bundle size without changing image URLs', t => {
  const warning = t.mock.method(console, 'warn', () => {});
  for (const base of [undefined, null, '', '  ']) {
    assert.equal(normalizeAtlasAssetBaseUrl(base), null);
  }
  assert.equal(warning.mock.callCount(), 4);
  assert.ok(warning.mock.calls.every(call => /ATLAS_ASSET_BASE_URL.*图谱.*部署/.test(call.arguments[0])));
  assert.equal(atlasImageUrl(null, 'img.jpg'), '/assets/img.jpg');
});

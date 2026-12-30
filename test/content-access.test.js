import assert from 'node:assert/strict';
import {randomBytes} from 'node:crypto';
import test from 'node:test';
import {createSession, sessionCookie} from '../api/_auth.js';
import {createContentStore} from '../api/_content-store.js';
import {createContentApi, createContentHandler, createHistoryHandler} from '../api/content.js';

function fixture(t, storage) {
  const previous = process.env;
  const user = 'content-test-user';
  // Keep the session and its signing material inside this isolated test process.
  process.env = {HAJIMI_ADMIN_USER: user, HAJIMI_SESSION_SECRET: randomBytes(32).toString('hex')};
  t.after(() => { process.env = previous; });
  const cookie = sessionCookie(createSession(user)).split(';')[0];
  const store = createContentStore(storage);
  const api = createContentApi(createContentHandler(store, {recordsEnabled: false}), createHistoryHandler(store));
  async function call({method = 'GET', query = {}, body, headers = {}} = {}) {
    const req = {method, query, body, headers: {
      host: 'cms.test', origin: 'https://cms.test', 'x-forwarded-proto': 'https',
      'content-type': 'application/json', 'x-hajimi-admin': '1', cookie, ...headers
    }};
    const res = {
      headers: {},
      setHeader(name, value) { this.headers[name.toLowerCase()] = value; },
      status(code) { this.code = code; return this; },
      json(data) { this.body = data; }
    };
    await api(req, res);
    assert.equal(res.headers['cache-control'], 'no-store');
    return res;
  }
  return {call, user};
}

test('paused content: signed PUT saves the loaded revision and records the session owner in private history', async t => {
  const files = new Map();
  const writes = [];
  const {call, user} = fixture(t, {
    async get(key) {
      const file = files.get(key);
      return file ? {statusCode: 200, blob: {etag: file.etag}, stream: new Response(file.text).body} : null;
    },
    async put(key, text, options) {
      writes.push(options);
      const etag = '"v' + writes.length + '"';
      files.set(key, {text, etag});
      return {etag};
    }
  });
  const initial = await call();
  assert.equal(initial.code, 200);
  const body = {revision: initial.body.revision, cases: [], templateOverrides: {demo: {body: 'A'}}};
  const first = await call({method: 'PUT', body: JSON.stringify(body)});
  assert.equal(first.code, 200);
  assert.notEqual(first.body.revision, body.revision);
  const next = {...body, revision: first.body.revision, templateOverrides: {demo: {body: 'B'}}};
  const second = await call({method: 'PUT', body: next});
  assert.equal(second.code, 200);
  assert.notEqual(second.body.revision, next.revision);
  assert.equal(writes[3].ifMatch, first.body.revision);
  assert.equal((await call({method: 'PUT', body})).code, 409);
  assert.equal(writes.length, 4);
  assert.ok(writes.every(options => options.access === 'private'));

  const current = await call();
  assert.equal(current.code, 200);
  assert.deepEqual(current.body, second.body);
  assert.deepEqual(current.body.templateOverrides, next.templateOverrides);
  assert.equal('_history' in current.body, false);
  const history = await call({query: {feed: 'history'}});
  assert.equal(history.code, 200);
  assert.equal(history.body.history.length, 2);
  const latest = history.body.history[0];
  assert.equal(latest.user, user);
  assert.equal(latest.action, 'save');
  const backup = await call({query: {feed: 'history', id: latest.id}});
  assert.equal(backup.code, 200);
  assert.deepEqual(backup.body.templateOverrides, body.templateOverrides);
});

test('paused content: rejected reads and writes do not reach storage', async t => {
  let calls = 0;
  const touch = async () => { calls++; throw new Error('unexpected storage access'); };
  const {call} = fixture(t, {get: touch, put: touch});
  const anonymous = {cookie: ''};
  const edit = {method: 'PUT', body: {revision: 'prior', cases: [], templateOverrides: {}}};
  assert.equal((await call({headers: anonymous})).code, 404);
  assert.equal((await call({...edit, headers: anonymous})).code, 401);
  assert.equal((await call({...edit, headers: {'x-hajimi-admin': ''}})).code, 403);
  assert.equal((await call({...edit, headers: {origin: 'https://other.test'}})).code, 403);
  const history = {query: {feed: 'history', id: 'unknown'}, headers: anonymous};
  assert.equal((await call(history)).code, 401);
  assert.equal((await call({...history, method: 'POST', body: {}})).code, 401);
  assert.equal(calls, 0);
});

test('paused content: read failures return a safe error for both views and prevent a write', async t => {
  let writes = 0;
  const {call} = fixture(t, {
    async get() { throw new Error('internal-adapter-marker'); },
    async put() { writes++; }
  });
  const edit = {method: 'PUT', body: {revision: 'prior', cases: [], templateOverrides: {}}};
  for (const request of [{}, {query: {feed: 'history'}}, edit]) {
    const response = await call(request);
    assert.equal(response.code, 503);
    assert.deepEqual(Object.keys(response.body), ['error']);
    assert.equal(typeof response.body.error, 'string');
    assert.ok(response.body.error.trim());
    assert.doesNotMatch(response.body.error, /internal-adapter-marker|\n\s*at /);
  }
  assert.equal(writes, 0);
});

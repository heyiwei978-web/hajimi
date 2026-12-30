import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {clean as cleanText, createMonitor, normalizeReport, withMonitoring, LIMITS} from '../api/_monitoring.js';
import {createClientErrorHandler, REPORT_BODY_LIMIT} from '../api/_client-error.js';
import {injectReporter, REPORTER_TAG} from '../scripts/error-reporter.mjs';
import {PUBLIC_SCRIPTS} from '../scripts/public-assets.mjs';

function memoryStorage() {
  const files = new Map();
  return {
    files,
    async get(name) { return files.has(name) ? {statusCode: 200, stream: files.get(name)} : null; },
    async put(name, body) { files.set(name, body); return {pathname: name}; }
  };
}
function response() {
  const res = {statusCode: 200, headers: {}, body: undefined, headersSent: false};
  res.setHeader = (k, v) => { res.headers[k.toLowerCase()] = v; };
  res.status = code => { res.statusCode = code; return res; };
  res.json = body => { res.body = body; res.headersSent = true; return res; };
  res.end = () => { res.headersSent = true; return res; };
  return res;
}
const report = (extra = {}) => ({kind: 'error', message: 'TypeError: x is undefined', file: '/app.js', line: 3, column: 9, page: '/bl/guke', ...extra});
const post = (body, headers = {}) => ({
  method: 'POST', url: '/api/login-log?feed=errors', body,
  headers: {host: 'wdyxzl.icu', origin: 'https://wdyxzl.icu', 'x-forwarded-proto': 'https', 'sec-fetch-site': 'same-origin',
    'content-type': 'application/json', 'x-hajimi-report': '1', 'x-forwarded-for': '203.0.113.9', ...headers}
});

test('上报内容逐项清理：去掉查询参数和片段、替换长数字、拒绝未知类型和伪造的 server 类型', () => {
  const clean = normalizeReport(report({message: '病历号 123456789 解析失败\n第二行', page: '/search?q=张三#top', file: 'https://evil.example/x.js'}));
  assert.equal(cleanText('row 123456789 input\nsecond', LIMITS.message), 'row # input second');
  assert.equal(clean.message, 'Error');
  assert.equal(clean.page, '/search');
  assert.equal(clean.file, '');
  assert.equal(normalizeReport(report({kind: 'server'})), null);
  assert.equal(normalizeReport(report({kind: 'debug'})), null);
  assert.equal(normalizeReport(report({message: ''})), null);
  assert.equal(normalizeReport([]), null);
  assert.equal(cleanText('x'.repeat(5000), LIMITS.message).length, LIMITS.message);
  assert.equal(normalizeReport(report({message: 'x'.repeat(5000)})).message, 'Error');
});

test('相同报错合并计数，只保留最近 100 种', async () => {
  let clock = Date.parse('2026-11-18T00:00:00Z');
  const monitor = createMonitor({storage: memoryStorage(), now: () => new Date(clock += 1000)});
  const req = {headers: {'user-agent': 'Test', 'x-vercel-ip-country': 'CN'}};
  await monitor.record(normalizeReport(report()), req);
  await monitor.record(normalizeReport(report()), req);
  let {entries} = await monitor.read();
  assert.equal(entries.length, 1);
  assert.equal(entries[0].count, 2);
  assert.equal(entries[0].country, 'CN');
  for (let i = 0; i < 120; i++) await monitor.record(normalizeReport(report({line: i + 10})), req);
  ({entries} = await monitor.read());
  assert.equal(entries.length, LIMITS.entries);
  assert.equal(entries[0].line, 129, 'newest first');
  await monitor.clear();
  assert.deepEqual((await monitor.read()).entries, []);
});

test('同一网络地址在窗口内最多上报 20 次', async () => {
  const monitor = createMonitor({storage: memoryStorage()});
  const req = {headers: {'x-forwarded-for': '198.51.100.1'}};
  const results = [];
  for (let i = 0; i < LIMITS.reportsPerWindow + 3; i++) results.push(await monitor.allowReport(req));
  assert.equal(results.filter(Boolean).length, LIMITS.reportsPerWindow);
  assert.equal(await monitor.allowReport({headers: {'x-forwarded-for': '198.51.100.2'}}), true, 'other addresses are unaffected');
});

test('公开上报接口：只接受同源、带标识、2 KB 以内的合法 JSON；其余一律不写入', async () => {
  const storage = memoryStorage(), monitor = createMonitor({storage}), handler = createClientErrorHandler(monitor);
  const run = async req => { const res = response(); await handler(req, res); return res; };
  assert.equal((await run(post(report(), {origin: 'https://evil.example', 'sec-fetch-site': 'cross-site'}))).statusCode, 403);
  assert.equal((await run(post(report(), {'x-hajimi-report': undefined}))).statusCode, 403);
  assert.equal((await run(post(report({message: 'x'.repeat(REPORT_BODY_LIMIT)})))).statusCode, 204);
  assert.equal((await run(post(report({kind: 'server'})))).statusCode, 204);
  assert.equal((await run(post('{broken', {}))).statusCode, 204);
  assert.equal((await run(post(report(), {'content-type': 'text/plain'}))).statusCode, 204);
  assert.deepEqual((await monitor.read()).entries, [], 'nothing invalid was stored');
  const ok = await run(post(report()));
  assert.equal(ok.statusCode, 204);
  assert.equal(ok.body, undefined, 'no echo');
  assert.equal((await monitor.read()).entries.length, 1);
});

test('查看和清空错误记录需要管理员登录', async () => {
  const handler = createClientErrorHandler(createMonitor({storage: memoryStorage()}));
  for (const method of ['GET', 'DELETE']) {
    const res = response();
    await handler({method, url: '/api/login-log?feed=errors', headers: {host: 'wdyxzl.icu', 'x-hajimi-admin': '1'}}, res);
    assert.equal(res.statusCode, 401, method);
  }
  const res = response();
  await handler({method: 'PUT', url: '/api/login-log?feed=errors', headers: {}}, res);
  assert.equal(res.statusCode, 405);
});

test('接口包装：5xx 和抛出的异常会被记录，正常响应不受影响', async () => {
  const monitor = createMonitor({storage: memoryStorage()});
  const ok = withMonitoring('demo', async (req, res) => res.status(200).json({ok: true}), monitor);
  const unavailable = withMonitoring('demo', async (req, res) => res.status(503).json({error: 'x'}), monitor);
  const broken = withMonitoring('demo', async () => { throw new RangeError('bad 1234567 input'); }, monitor);
  const req = {url: '/api/demo?secret=1', headers: {}};
  let res = response(); await ok(req, res); assert.equal(res.statusCode, 200);
  assert.deepEqual((await monitor.read()).entries, []);
  res = response(); await unavailable(req, res); assert.equal(res.statusCode, 503);
  res = response(); await broken(req, res); assert.equal(res.statusCode, 500);
  const {entries} = await monitor.read();
  assert.equal(cleanText('RangeError: bad 1234567 input', LIMITS.message), 'RangeError: bad # input');
  assert.deepEqual(entries.map(e => e.message).sort(), ['HTTP 503', 'RangeError']);
  assert.ok(!JSON.stringify(entries).includes('bad'));
  assert.ok(entries.every(e => e.kind === 'server' && e.file === '/api/demo' && e.page === '/api/demo'));
});

test('构建时把上报脚本注入每个页面 head 最前面，且只注入一次', () => {
  const html = '<!doctype html>\n<html lang="zh-CN">\n<head>\n<meta charset="utf-8">\n<title>x</title>\n</head></html>';
  const once = injectReporter(html);
  assert.ok(once.includes('<meta charset="utf-8">\n' + REPORTER_TAG + '\n<title>'));
  assert.equal(injectReporter(once), once);
  assert.throws(() => injectReporter('<html><head></head></html>'));
  assert.ok(PUBLIC_SCRIPTS.includes('error-report.js'));
});

test('前端上报脚本不读取页面内容、输入、存储或 Cookie', () => {
  const source = fs.readFileSync(new URL('../js/error-report.js', import.meta.url), 'utf8').replace(/^\s*\/\/.*$/gm, '');
  for (const forbidden of ['innerText', 'innerHTML', 'textContent', '.value', 'document.cookie', 'localStorage', 'sessionStorage', 'location.search', 'location.hash']) {
    assert.ok(!source.includes(forbidden), forbidden);
  }
  assert.match(source, /MAX_PER_PAGE = 5/);
  assert.match(source, /'\/api\/login-log\?feed=errors'/);
});

const marker = 'SYNTHETIC_MARKER_ONLY';

test('the browser sends no exception text, stack, query or arbitrary path', () => {
  const sent = [], listeners = {}, settings = [];
  const window = {addEventListener(name, fn) { listeners[name] = fn; }};
  const host = 'https://fixture.invalid';
  const context = {window, URL, location: new URL(host + '/materials/' + marker + '?q=' + marker),
    fetch: async (url, options) => {
      settings.push([options.credentials, options.referrerPolicy]);
      sent.push({url, body: JSON.parse(options.body)});
    }};
  vm.runInNewContext(fs.readFileSync(new URL('../js/error-report.js', import.meta.url), 'utf8'), context);
  const event = {target: window, filename: host + '/app.js?q=' + marker, message: marker, lineno: 7, colno: 3};
  listeners.error(event);
  listeners.error(event);
  listeners.error({...event, filename: 'https://other.invalid/app.js'});
  listeners.unhandledrejection({reason: {message: marker, stack: host + '/' + marker + ':4:8'}});
  listeners.error({target: {src: host + '/' + marker, tagName: marker}});
  assert.deepEqual(sent.map(x => x.body.kind), ['error', 'rejection', 'resource']);
  assert.ok(sent.every(x => x.url === '/api/login-log?feed=errors' && x.body.page === '/materials'));
  assert.ok(settings.every(([credentials, policy]) => credentials === 'omit' && policy === 'origin'));
  assert.equal(sent[0].body.file, '/app.js');
  assert.equal(sent[0].body.line, 7);
  assert.equal(sent[0].body.column, 3);
  assert.ok(!JSON.stringify(sent).includes(marker));
  for (const {body} of sent) assert.deepEqual(normalizeReport(body), body);
  listeners.error({...event, lineno: Number.MAX_SAFE_INTEGER, colno: -1});
  assert.equal(sent[3].body.line, 0);
  assert.equal(sent[3].body.column, 0);
  listeners.unhandledrejection({get reason() { throw new Error('must not inspect rejection'); }});
  for (let i = 20; i < 30; i++) listeners.error({...event, lineno: i});
  assert.equal(sent.length, 5);
});

test('public reports are filtered even when sent directly by a legacy client', async () => {
  const storage = memoryStorage(), monitor = createMonitor({storage});
  const handler = createClientErrorHandler(monitor);
  const data = report({message: marker, file: '/' + marker + '.js', page: '/note/' + marker, extra: marker});
  const req = post(data, {'user-agent': 'Windows Chrome/1 ' + marker, 'x-vercel-ip-country': marker});
  const res = response();
  await handler(req, res);
  assert.equal(res.statusCode, 204);
  assert.equal(res.body, undefined);
  const {entries} = await monitor.read();
  assert.equal(entries.length, 1);
  assert.equal(entries[0].message, 'Error');
  assert.equal(entries[0].file, '');
  assert.equal(entries[0].page, '/note');
  assert.equal(entries[0].country, '');
  assert.equal(entries[0].agent, 'Windows Chrome/');
  assert.ok(!JSON.stringify([...storage.files]).includes(marker));
  assert.equal(normalizeReport({...data, message: {text: marker}}), null);
  assert.equal(normalizeReport({...data, message: 'TypeError'}).message, 'TypeError');
  await monitor.record({...data, line: 12}, req);
  assert.equal((await monitor.read()).entries.length, 2);
  assert.ok(!JSON.stringify([...storage.files]).includes(marker));
});

test('repeat reports rebuild the matching legacy row without copying private fields', async () => {
  const storage = memoryStorage();
  const monitor = createMonitor({storage, pathname: 'fixture'});
  const entry = report({message: 'Error'});
  await monitor.record(entry, {});
  const original = JSON.parse(storage.files.get('fixture'));
  const [previous] = original.entries;
  const unrelated = {...previous, id: 'unrelated', page: '/other/' + marker};
  Object.assign(previous, {page: '/materials/' + marker, details: marker, count: 4});
  original.entries.push(unrelated);
  storage.files.set('fixture', JSON.stringify(original));

  const req = post({...entry, page: '/unknown/' + marker, column: 17});
  const res = response();
  await createClientErrorHandler(monitor)(req, res);
  assert.equal(res.statusCode, 204);
  const {entries} = await monitor.read();
  assert.equal(entries.length, 2);
  const updated = entries.find(row => row.id === previous.id);
  assert.ok(!JSON.stringify(updated).includes(marker));
  assert.equal(updated.page, '/materials');
  assert.equal(updated.count, 5);
  assert.equal(updated.first, previous.first);
  assert.equal(updated.column, 17);
  assert.deepEqual(entries.find(row => row.id === unrelated.id), unrelated);
});

test('legacy timestamps and paths cannot inject text into the next aggregate', async () => {
  const storage = memoryStorage();
  const now = new Date('2026-12-01T00:00:00.000Z');
  const monitor = createMonitor({storage, pathname: 'fixture', now: () => now});
  const entry = report({page: ''});
  await monitor.record(entry, {});
  const raw = JSON.parse(storage.files.get('fixture'));
  Object.assign(raw.entries[0], {first: marker, page: '/' + marker});
  storage.files.set('fixture', JSON.stringify(raw));

  assert.equal(await monitor.record(entry, {}), true);
  const {entries: [updated]} = await monitor.read();
  assert.equal(updated.first, now.toISOString());
  assert.equal(updated.page, '');
  assert.equal(updated.count, 2);
  assert.ok(!JSON.stringify(updated).includes(marker));
});

test('server errors expose only fixed metadata, including for throwing getters', async t => {
  const log = t.mock.method(console, 'error', () => {});
  const recorded = [];
  const target = {async record(entry) { recorded.push(entry); }};
  const req = {url: '/api/demo/' + marker, body: {text: marker}, headers: {}};
  for (const failure of [new RangeError(marker), {get message() { throw new Error(marker); }}, marker]) {
    const res = response();
    await withMonitoring('demo', async () => { throw failure; }, target)(req, res);
    assert.equal(res.statusCode, 500);
    assert.deepEqual(res.body, {error: '服务器暂时出错，请稍后重试'});
  }
  const res = response();
  await withMonitoring('demo', async (_, r) => r.status(503).json({error: 'busy'}), target)(req, res);
  assert.deepEqual(res.body, {error: 'busy'});
  assert.equal(res.statusCode, 503);
  assert.deepEqual(recorded.map(x => x.message), ['RangeError', 'Error', 'Error', 'HTTP 503']);
  assert.ok(recorded.every(x => x.page === '/api/demo' && x.file === '/api/demo'));
  assert.ok(!JSON.stringify(recorded).includes(marker));
  const logs = log.mock.calls.map(call => JSON.parse(call.arguments[0]));
  assert.deepEqual(logs.map(x => x.status), [500, 500, 500, 503]);
  assert.ok(logs.every(x => Number.isFinite(Date.parse(x.at)) && x.durationMs >= 0 && x.api === '/api/demo' && x.code));
  for (const item of logs) assert.deepEqual(Object.keys(item).sort(), ['api', 'at', 'code', 'durationMs', 'status']);
  assert.ok(!JSON.stringify(logs).includes(marker));
});

test('monitoring failures do not replace the handler response', async t => {
  t.mock.method(console, 'error', () => { throw new Error(marker); });
  const target = {async record() { throw new Error(marker); }};
  const res = response();
  await withMonitoring('demo', async (_, r) => r.status(503).json({error: 'busy'}), target)({}, res);
  assert.equal(res.statusCode, 503);
  assert.deepEqual(res.body, {error: 'busy'});
});

// Vercel 免费版每次部署最多 12 个函数；错误记录因此与登录记录共用 /api/login-log。
test('函数数量不超过 Vercel 免费版上限 12 个', () => {
  const functions = fs.readdirSync(new URL('../api/', import.meta.url)).filter(file => file.endsWith('.js') && !file.startsWith('_'));
  assert.ok(functions.length <= 12, `api/ 下有 ${functions.length} 个函数，超过 12 个会导致部署失败：${functions.join(', ')}`);
});

import crypto from 'node:crypto';
import {createMemoryLimiter} from './_memory-limit.js';

// 错误记录（2026-11-18）。两类来源：
//   - 前端：error-report.js 把本站脚本的报错摘要发到 /api/login-log?feed=errors（公开写入，限制见该文件）。
//   - 服务端：withMonitoring() 包住各接口，接口返回 5xx 或抛出异常时记录一条。
// 相同的报错合并为一条并累计次数，只保留最近 MAX_ENTRIES 条，存放在私有 Blob，
// 只有已登录的管理员能在 /admin「错误记录」中查看和清空。
//
// 从不记录：页面内容、输入框内容、请求正文、Cookie、会话、网址里的查询参数和片段。
// 异常和请求头可能含自由文本，只保留固定类别、公开路径和必要定位字段。
// @vercel/blob 在运行时才动态加载，未安装依赖的环境（本地单测）可注入内存存储。
const PATHNAME = 'monitoring/errors.json';
// dedupeMs：同一实例内，同一种前端报错在此时间内只写一次存储，其余次数先在内存累加，下次写入时并入。
// dailyReports：全站每天（UTC）最多写入的前端上报条数，超过后当天只丢弃、不写存储。
export const LIMITS = Object.freeze({entries: 100, message: 300, path: 200, reportsPerWindow: 20, windowMs: 10 * 60 * 1000,
  dedupeMs: 10 * 60 * 1000, dailyReports: 300, recentKinds: 500});
export const KINDS = new Set(['error', 'rejection', 'resource', 'server']);

const header = (req, name) => {
  const value = req?.headers?.[name];
  return typeof value === 'string' ? value : '';
};
export const clean = (value, max) => String(value ?? '')
  .replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\d{6,}/g, '#').replace(/\s+/g, ' ').trim().slice(0, max);
// 旧客户端或直接提交者也要经过与浏览器同样的公开名称限制。
export const cleanPath = value => {
  if (typeof value !== 'string') return '';
  const path = clean(value.split(/[?#]/, 1)[0], LIMITS.path);
  if (path === '/') return path;
  return path.match(/^\/(?:admin|api|app|bl|classification|clinical|duty|duty-orders|ecg|error-report|home|index|labs|library|materials|materials-books|materials-library|note|pathway|personal|search|study|tools|writer)(?:\.(?:js|css|html))?(?=\/|$)/)?.[0] || '';
};
const TYPES = new Set(['Error', 'TypeError', 'RangeError', 'ReferenceError', 'SyntaxError', 'URIError']);
const category = value => TYPES.has(value) ? value : 'Error';
const agentLabel = ua => ['iPhone', 'iPad', 'Android', 'Windows', 'Macintosh', 'Mac OS X', 'Linux',
  'MicroMessenger', 'Edg/', 'Firefox/', 'Chrome/', 'CriOS/', 'Safari/'].filter(label => ua.includes(label)).join(' ');
const endpoint = file => typeof file === 'string' && /^\/api\/[a-z][a-z0-9-]{0,63}$/.test(file) ? file : '/api';
const position = value => Number.isInteger(value) && value >= 0 && value < 10_000_000 ? value : 0;

// 校验并清理一条前端上报；不合格返回 null。
export function normalizeReport(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return null;
  const kind = body.kind;
  if (!KINDS.has(kind) || kind === 'server') return null;
  if (typeof body.message !== 'string' || !clean(body.message, LIMITS.message)) return null;
  const message = kind === 'resource' ? 'Resource load failed' : kind === 'rejection' ? 'Promise rejected' : category(body.message);
  return {kind, message, file: cleanPath(body.file), line: position(body.line), column: position(body.column), page: cleanPath(body.page)};
}

// record() 也供内部调用。单独挑选字段，避免把调用方附带的数据写入存储。
function storedEntry(entry) {
  if (entry?.kind !== 'server') return normalizeReport(entry);
  const file = endpoint(entry.file);
  const message = typeof entry.message === 'string' && /^HTTP 5\d\d$/.test(entry.message) ? entry.message : category(entry.message);
  return {kind: 'server', message, file, line: 0, column: 0, page: file};
}

const fingerprint = entry => crypto.createHash('sha256')
  .update([entry.kind, entry.message, entry.file, entry.line].join('\u0000')).digest('hex').slice(0, 16);
const isEntry = item => !!item && typeof item === 'object' && typeof item.id === 'string' && KINDS.has(item.kind);

async function defaultStorage() {
  try { return (await import('./_blob-auth.js')).blob; } catch { return null; }
}

export function createMonitor({storage, now = () => new Date(), pathname = PATHNAME} = {}) {
  const store = async () => storage || defaultStorage();
  async function readJson(name) {
    const s = await store();
    if (!s) return null;
    const result = await s.get(name, {access: 'private', useCache: false});
    if (!result || result.statusCode !== 200) return null;
    try { return JSON.parse(await new Response(result.stream).text()); } catch { return null; }
  }
  async function writeJson(name, value) {
    const s = await store();
    if (!s) return false;
    await s.put(name, JSON.stringify(value), {access: 'private', allowOverwrite: true, contentType: 'application/json; charset=utf-8'});
    return true;
  }
  const entriesOf = document => (Array.isArray(document?.entries) ? document.entries.filter(isEntry) : []).slice(0, LIMITS.entries);
  async function read() {
    return {entries: entriesOf(await readJson(pathname))};
  }
  // 尽力而为：记录失败不能影响正常请求。
  // extra：内存中尚未写入的同类次数；daily：计入并受全站每日上限约束（只用于公开的前端上报）。
  async function record(entry, req, {extra = 0, daily = false} = {}) {
    try {
      const date = now();
      const at = date.toISOString(), day = at.slice(0, 10);
      const safe = storedEntry(entry);
      if (!safe) return false;
      const item = {...safe, id: fingerprint(safe)};
      const document = await readJson(pathname);
      const entries = entriesOf(document);
      const dayWrites = document?.day === day ? Number(document.dayWrites) || 0 : 0;
      if (daily && dayWrites >= LIMITS.dailyReports) return false;
      const existing = entries.find(e => e.id === item.id);
      const added = 1 + Math.max(0, Math.floor(Number(extra) || 0));
      // A matching legacy row may still contain a full path or extra fields.
      // Carry over only validated aggregate metadata, never the entire row.
      const first = existing?.first;
      const merged = {...item, page: item.page || cleanPath(existing?.page),
        count: (existing ? Number(existing.count) || 1 : 0) + added,
        first: typeof first === 'string' && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(first) ? first : at,
        last: at};
      merged.agent = agentLabel(header(req, 'user-agent'));
      const country = header(req, 'x-vercel-ip-country');
      merged.country = /^[A-Z]{2}$/.test(country) ? country : '';
      const next = [merged, ...entries.filter(e => e.id !== item.id)]
        .sort((a, b) => String(b.last).localeCompare(String(a.last))).slice(0, LIMITS.entries);
      return await writeJson(pathname, {version: 1, entries: next, day, dayWrites: dayWrites + (daily ? 1 : 0)});
    } catch { return false; }
  }
  async function clear() {
    return writeJson(pathname, {version: 1, entries: []});
  }
  // 同一网络地址在窗口内最多上报 reportsPerWindow 次；存储不可用时拒绝（不记录不影响访客）。
  async function allowReport(req) {
    try {
      const ip = (header(req, 'x-forwarded-for').split(',')[0] || 'unknown').trim().slice(0, 128);
      const name = 'monitoring/rate/' + crypto.createHash('sha256').update(ip).digest('hex') + '.json';
      const nowMs = now().getTime();
      const state = await readJson(name);
      const same = state && nowMs - Number(state.windowStart) < LIMITS.windowMs;
      const count = same ? Number(state.count) || 0 : 0;
      if (count >= LIMITS.reportsPerWindow) return false;
      return await writeJson(name, {windowStart: same ? Number(state.windowStart) : nowMs, count: count + 1});
    } catch { return false; }
  }
  // 公开上报的入口，按花费从低到高检查，能在内存里拦下的就不碰存储：
  //   1. 同一种报错在 dedupeMs 内已写过 → 只在内存累加次数；
  //   2. 同一网络地址在本实例的窗口内已达上限 → 丢弃；
  //   3. 存储中的网络地址计数（allowReport）→ 4. 写入（record，受全站每日上限约束）。
  const recent = new Map();
  const ipMemory = createMemoryLimiter({windowMs: LIMITS.windowMs, now: () => now().getTime()});
  async function accept(entry, req) {
    const nowMs = now().getTime(), id = fingerprint(entry);
    const seen = recent.get(id);
    if (seen && nowMs - seen.at < LIMITS.dedupeMs) { seen.pending += 1; return false; }
    const ip = (header(req, 'x-forwarded-for').split(',')[0] || 'unknown').trim().slice(0, 128);
    const ipKey = crypto.createHash('sha256').update(ip).digest('hex');
    if (ipMemory.count(ipKey, nowMs) >= LIMITS.reportsPerWindow) return false;
    ipMemory.add(ipKey, nowMs);
    // 在任何 await 之前登记，同一实例里的并发重复上报也会被合并。
    const extra = seen ? seen.pending : 0;
    recent.delete(id);
    recent.set(id, {at: nowMs, pending: 0});
    while (recent.size > LIMITS.recentKinds) recent.delete(recent.keys().next().value);
    if (!(await allowReport(req))) { recent.get(id).pending += extra; return false; }
    return record(entry, req, {extra, daily: true});
  }
  return {read, record, clear, allowReport, accept};
}

export const monitor = createMonitor();

function exceptionType(error) {
  // 不读取对象上的 name、message 或 stack，它们可能包含输入，也可能是抛错的 getter。
  try {
    for (const Type of [TypeError, RangeError, ReferenceError, SyntaxError, URIError]) {
      if (error instanceof Type) return Type.name;
    }
  } catch { /* A thrown proxy can reject prototype access. */ }
  return 'Error';
}

export function withMonitoring(name, handler, target = monitor) {
  const api = endpoint('/api/' + name);
  return async function monitored(req, res) {
    const started = Date.now();
    let pending = null;
    function capture(status, code) {
      if (pending) return;
      const entry = {kind: 'server', message: code, file: api, line: 0, column: 0, page: api};
      // 日志和监控存储都只是辅助，失败时保留原接口的响应。
      try {
        console.error(JSON.stringify({at: new Date().toISOString(), api, status, code, durationMs: Math.max(0, Date.now() - started)}));
      } catch { /* best effort */ }
      try { pending = Promise.resolve(target.record(entry, req)).catch(() => false); }
      catch { pending = Promise.resolve(false); }
    }
    const status = typeof res?.status === 'function' ? res.status.bind(res) : null;
    if (status) {
      res.status = code => {
        const number = Number(code);
        if (Number.isInteger(number) && number >= 500 && number <= 599) capture(number, 'HTTP ' + number);
        return status(code);
      };
    }
    try {
      return await handler(req, res);
    } catch (error) {
      capture(500, exceptionType(error));
      if (status && !res.headersSent) status(500).json({error: '服务器暂时出错，请稍后重试'});
    } finally {
      if (pending) await pending;
    }
  };
}

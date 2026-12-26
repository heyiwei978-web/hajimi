import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import test from 'node:test';
import fs from 'node:fs';
import {createSession,readSession,renewSession,SESSION_TTL_MS,MAX_LIFETIME_MS,sha256,hashPassword,verifyPassword,securityChecks} from '../api/_auth.js';
import {guardRequest} from '../api/_security.js';
import login,{createLoginHandler} from '../api/login.js';
import {createLoginLog,describeRequest,LIMITS} from '../api/_login-log.js';
import {createLoginLogHandler} from '../api/login-log.js';
import session from '../api/session.js';
import content,{createContentApi,createContentHandler} from '../api/content.js';
import {createHistoryHandler} from '../api/_content-history.js';
import upload from '../api/upload.js';
import image,{createImageHandler} from '../api/image.js';

function response() {
  return {
    code:200, headers:{}, body:null,
    setHeader(key,value) { this.headers[key.toLowerCase()] = value; },
    status(code) { this.code = code; return this; },
    json(body) { this.body = body; return this; },
    end(body) { this.body = body; return this; }
  };
}

function request(extra = {}) {
  return {method:'POST',body:{},query:{},...extra,headers:{
    host:'wdyxzl.icu','x-forwarded-proto':'https','content-type':'application/json','x-hajimi-admin':'1',...extra.headers
  }};
}

function adminEnvironment(t) {
  const names = ['HAJIMI_ADMIN_USER','HAJIMI_ADMIN_PASSWORD_SHA256','HAJIMI_SESSION_SECRET'];
  const previous = Object.fromEntries(names.map(name => [name,process.env[name]]));
  process.env.HAJIMI_ADMIN_USER = 'test-admin';
  process.env.HAJIMI_ADMIN_PASSWORD_SHA256 = sha256('test-password');
  process.env.HAJIMI_SESSION_SECRET = crypto.randomBytes(32).toString('hex');
  t.after(() => names.forEach(name => {
    if (previous[name] === undefined) delete process.env[name];
    else process.env[name] = previous[name];
  }));
  return 'hajimi_session=' + createSession('test-admin');
}

test('same-origin admin login works and creates a protected cookie', async t => {
  adminEnvironment(t);
  const res = response();
  await login(request({headers:{origin:'https://wdyxzl.icu'},body:{username:'test-admin',password:'test-password'}}),res);
  assert.equal(res.code,200);
  assert.match(res.headers['set-cookie'],/HttpOnly; Secure; SameSite=Strict/);
  const cookie = res.headers['set-cookie'].split(';')[0];
  assert.equal(readSession(request({headers:{cookie}})).u,'test-admin');
  const sessionResponse = response();
  await session(request({method:'GET',headers:{cookie}}),sessionResponse);
  assert.equal(sessionResponse.body.authenticated,true);
});

test('missing signing secret rejects an empty-key forgery and prevents new sessions', async t => {
  adminEnvironment(t);
  delete process.env.HAJIMI_SESSION_SECRET;
  const payload = Buffer.from(JSON.stringify({u:'test-admin',exp:Date.now()+60000})).toString('base64url');
  const signature = crypto.createHmac('sha256','').update(payload).digest('base64url');
  assert.equal(readSession(request({headers:{cookie:'hajimi_session='+payload+'.'+signature}})),null);
  assert.throws(() => createSession('test-admin'));
  const res = response();
  await login(request({body:{username:'test-admin',password:'test-password'}}),res);
  assert.equal(res.code,503);
  assert.equal(res.headers['set-cookie'],undefined);
});

test('HAJIMI_SESSION_VERSION revokes every earlier session without rotating the signing secret', t => {
  const previous = process.env.HAJIMI_SESSION_VERSION;
  t.after(() => { if (previous === undefined) delete process.env.HAJIMI_SESSION_VERSION; else process.env.HAJIMI_SESSION_VERSION = previous; });
  delete process.env.HAJIMI_SESSION_VERSION;
  const legacy = adminEnvironment(t);
  const read = cookie => readSession(request({headers:{cookie}}));
  assert.ok(read(legacy), 'without a version, sessions stay valid');
  assert.equal(JSON.parse(Buffer.from(legacy.slice('hajimi_session='.length).split('.')[0],'base64url')).v, undefined);

  process.env.HAJIMI_SESSION_VERSION = '20261119';
  assert.equal(read(legacy), null, 'setting a version for the first time logs out older sessions');
  const current = 'hajimi_session=' + createSession('test-admin');
  assert.equal(read(current).v, '20261119');

  process.env.HAJIMI_SESSION_VERSION = ' 20261119 ';
  assert.ok(read(current), 'surrounding whitespace in the variable is ignored');

  process.env.HAJIMI_SESSION_VERSION = '20261120';
  assert.equal(read(current), null, 'changing the version logs out every session signed under the old one');

  delete process.env.HAJIMI_SESSION_VERSION;
  assert.equal(read(current), null, 'removing the version does not revive versioned sessions');
  const forgedPayload = Buffer.from(JSON.stringify({u:'test-admin',exp:Date.now()+60000,v:''})).toString('base64url');
  const forged = 'hajimi_session='+forgedPayload+'.'+crypto.createHmac('sha256','wrong-secret').update(forgedPayload).digest('base64url');
  assert.equal(read(forged), null);
});

test('sessions last 12 hours, slide on admin use, and stop renewing 7 days after login', t => {
  adminEnvironment(t);
  const hour = 60 * 60 * 1000, start = Date.UTC(2026, 10, 19, 0, 0, 0);
  assert.equal(SESSION_TTL_MS, 12 * hour); assert.equal(MAX_LIFETIME_MS, 7 * 24 * hour);
  const cookieOf = token => 'hajimi_session=' + token;
  const at = (cookie, now) => readSession(request({headers:{cookie}}), now);
  const first = cookieOf(createSession('test-admin', {now:start}));
  assert.ok(at(first, start + 12 * hour - 1));
  assert.equal(at(first, start + 12 * hour), null, 'expires after 12 hours without use');

  const quiet = response();
  assert.equal(renewSession(request({headers:{cookie:first}}), quiet, start + 10 * 60 * 1000), false, 'no renewal within the first 30 minutes');
  assert.equal(quiet.headers['set-cookie'], undefined);

  const renewed = response(), renewAt = start + 11 * hour;
  assert.equal(renewSession(request({headers:{cookie:first}}), renewed, renewAt), true);
  assert.match(renewed.headers['set-cookie'], /^hajimi_session=[^;]+; Path=\/; HttpOnly; Secure; SameSite=Strict; Max-Age=43200$/);
  const second = renewed.headers['set-cookie'].split(';')[0];
  assert.ok(at(second, renewAt + 12 * hour - 1), 'renewed session runs 12 hours from the renewal');
  assert.equal(at(second, renewAt).l, start, 'login time is carried over');

  // Keep renewing every 11 hours: the session never outlives login + 7 days.
  let cookie = first, now = start, last = null;
  while (true) {
    now += 11 * hour;
    const res = response();
    if (!at(cookie, now)) break;
    if (renewSession(request({headers:{cookie}}), res, now)) cookie = res.headers['set-cookie'].split(';')[0];
    last = now;
  }
  assert.ok(last < start + MAX_LIFETIME_MS && now >= start + MAX_LIFETIME_MS - 11 * hour);
  assert.equal(at(cookie, start + MAX_LIFETIME_MS), null, 'no session survives 7 days after login');

  const sign = payload => crypto.createHmac('sha256', process.env.HAJIMI_SESSION_SECRET).update(payload).digest('base64url');
  const token = data => { const payload = Buffer.from(JSON.stringify(data)).toString('base64url'); return cookieOf(payload + '.' + sign(payload)); };
  assert.equal(at(token({u:'test-admin', exp:start + 6 * 24 * hour}), start), null, 'old 7-day sessions without a login time are rejected');
  assert.equal(at(token({u:'test-admin', l:start, exp:start + 2 * SESSION_TTL_MS}), start), null, 'expiry beyond 12 hours is rejected');
  assert.equal(at(token({u:'test-admin', l:start + hour, exp:start + 2 * hour}), start), null, 'login time in the future is rejected');
});

test('admin requests through guardRequest and GET /api/session renew; anonymous requests never get a cookie', async t => {
  adminEnvironment(t);
  const old = 'hajimi_session=' + createSession('test-admin', {now:Date.now() - 2 * 60 * 60 * 1000});
  const guarded = response();
  assert.equal(guardRequest(request({method:'GET',headers:{cookie:old}}), guarded, {methods:['GET'],admin:true}), true);
  assert.match(guarded.headers['set-cookie'], /^hajimi_session=.+Max-Age=43200$/);
  const status = response();
  await session(request({method:'GET',headers:{cookie:old}}), status);
  assert.equal(status.body.authenticated, true); assert.match(status.headers['set-cookie'], /Max-Age=43200$/);
  const anonymous = response();
  await session(request({method:'GET',headers:{cookie:''}}), anonymous);
  assert.equal(anonymous.headers['set-cookie'], undefined);
  const publicRead = response();
  assert.equal(guardRequest(request({method:'GET',headers:{cookie:old}}), publicRead, {methods:['GET']}), true);
  assert.equal(publicRead.headers['set-cookie'], undefined, 'non-admin endpoints do not touch the session');
});

test('expired, tampered, extra-part and malformed-cookie sessions are rejected', t => {
  const cookie = adminEnvironment(t);
  const valid = cookie.slice('hajimi_session='.length);
  const expiredPayload = Buffer.from(JSON.stringify({u:'test-admin',exp:Date.now()-1000})).toString('base64url');
  const expired = expiredPayload+'.'+crypto.createHmac('sha256',process.env.HAJIMI_SESSION_SECRET).update(expiredPayload).digest('base64url');
  for (const token of [valid+'.extra','x'+valid,expired,'%E0%A4%A']) {
    assert.equal(readSession(request({headers:{cookie:'hajimi_session='+token}})),null);
  }
});

test('cross-site requests and spoofed origins cannot perform admin writes', async t => {
  const cookie = adminEnvironment(t);
  const history = createHistoryHandler();
  const writes = [[login,'POST'],[session,'DELETE'],[content,'PUT'],[history,'POST'],[upload,'POST']];
  for (const [handler,method] of writes) {
    for (const headers of [{origin:'https://attacker.example'},{origin:'null'},{'sec-fetch-site':'cross-site'},{origin:'https://wdyxzl.icu.attacker.example'}]) {
      const res = response();
      await handler(request({method,headers:{cookie,...headers}}),res);
      assert.equal(res.code,403);
      assert.equal(res.headers['set-cookie'],undefined);
    }
  }
});

test('login rejects unsupported methods, missing marker, non-JSON, malformed and oversized bodies', async () => {
  const inputs = [
    [request({method:'GET'}),405],
    [request({headers:{'x-hajimi-admin':undefined}}),403],
    [request({headers:{'content-type':'text/plain'}}),415],
    [request({body:'{"username":'}),400],
    [request({body:[]}),400],
    [request({body:{username:'admin',password:'x'.repeat(4096)}}),413],
    [request({headers:{'content-length':'5000'},body:{}}),413]
  ];
  for (const [req,code] of inputs) {
    const res = response(); await login(req,res); assert.equal(res.code,code);
    assert.equal(res.headers['set-cookie'],undefined);
  }
});

test('public session remains readable while admin writes require authentication', async () => {
  const res = response();
  await session(request({method:'GET',headers:{cookie:''}}),res);
  assert.equal(res.code,200); assert.equal(res.body.authenticated,false);
  for (const [handler,method] of [[content,'PUT'],[upload,'POST']]) {
    const denied = response(); await handler(request({method,headers:{cookie:''}}),denied);
    assert.equal(denied.code,401);
  }
});

test('logout is DELETE /api/session: clears the cookie, needs the admin marker, and POST is refused', async t => {
  const cookie = adminEnvironment(t);
  const res = response();
  await session(request({method:'DELETE',headers:{cookie,origin:'https://wdyxzl.icu'}}),res);
  assert.equal(res.code,200); assert.deepEqual(res.body,{ok:true});
  assert.match(res.headers['set-cookie'],/^hajimi_session=; Path=\/; HttpOnly; Secure; SameSite=Strict; Max-Age=0$/);
  const unmarked = response();
  await session(request({method:'DELETE',headers:{cookie,'x-hajimi-admin':undefined}}),unmarked);
  assert.equal(unmarked.code,403); assert.equal(unmarked.headers['set-cookie'],undefined);
  const post = response();
  await session(request({method:'POST',headers:{cookie}}),post);
  assert.equal(post.code,405); assert.equal(post.headers.allow,'GET, DELETE');
});

test('/api/content?feed=history reaches the admin-only history handler; other requests reach content', async t => {
  const anonymous = response();
  await content(request({method:'GET',query:{feed:'history'},headers:{cookie:''}}),anonymous);
  assert.equal(anonymous.code,401, 'history stays admin-only behind the shared function');
  const restore = response();
  await content(request({method:'POST',query:{feed:'history'},headers:{cookie:''}}),restore);
  assert.equal(restore.code,401);
  const calls = [];
  const api = createContentApi((req,res) => calls.push('content'),(req,res) => calls.push('history'));
  for (const req of [{query:{feed:'history'}},{url:'/api/content?feed=history&id=x'},{query:{}},{url:'/api/content'},{query:{feed:'other'}},{query:{feed:['history','x']}}]) api(req,response());
  assert.deepEqual(calls,['history','history','content','content','content','content']);
  assert.equal(fs.readdirSync(new URL('../api/', import.meta.url)).filter(file => /^(logout|content-history)\.js$/.test(file)).length,0,
    'merged endpoints must not come back as separate functions');
});

test('valid same-origin admin JSON passes the guard; wrong method and oversized writes do not', t => {
  const cookie = adminEnvironment(t);
  const req = request({method:'PUT',body:'{"cases":[]}',headers:{cookie,origin:'https://wdyxzl.icu'}});
  assert.equal(guardRequest(req,response(),{methods:['PUT'],admin:true,json:true}),true);
  assert.deepEqual(req.body,{cases:[]});
  const oversized = response();
  assert.equal(guardRequest(request({method:'PUT',headers:{cookie},body:{cases:['x'.repeat(5000)]}}),oversized,{methods:['PUT'],admin:true,json:true}),false);
  assert.equal(oversized.code,413);
});

test('upload rejects disguised SVG, invalid base64 and oversized bodies before contacting storage', async t => {
  const cookie = adminEnvironment(t);
  for (const [body,code] of [
    [{type:'image/png',data:Buffer.from('<svg onload="alert(1)"></svg>').toString('base64')},400],
    [{type:'image/svg+xml',data:'AAAA'},400],
    [{type:'image/jpeg',data:'not valid base64!'},400],
    [{type:'image/jpeg',data:'A'.repeat(4400000)},413]
  ]) {
    const res = response(); await upload(request({headers:{cookie},body}),res); assert.equal(res.code,code);
  }
});

test('upload reports a storage failure as a JSON 503 instead of throwing', async t => {
  const cookie = adminEnvironment(t);
  const previous = process.env.BLOB_READ_WRITE_TOKEN;
  delete process.env.BLOB_READ_WRITE_TOKEN;
  t.after(() => { if (previous !== undefined) process.env.BLOB_READ_WRITE_TOKEN = previous; });
  const png = Buffer.from([137,80,78,71,13,10,26,10,0,0,0,0]).toString('base64');
  const res = response();
  await upload(request({headers:{cookie},body:{type:'image/png',data:png}}),res);
  assert.equal(res.code,503);
  assert.equal(res.body.error,'图片保存失败，请稍后重试');
});

test('image paths cannot request other storage files, traversal or SVG content', async () => {
  for (const path of ['cms/content.json','cases/../content.json','cases/hidden.svg',['cases/a.jpg','cms/content.json']]) {
    const res = response(); await image(request({method:'GET',query:{path}}),res); assert.equal(res.code,400);
  }
  const wrongMethod = response();
  await image(request({method:'POST',query:{path:'cases/a.jpg'}}),wrongMethod);
  assert.equal(wrongMethod.code,405);
});

function imageFixture(cases) {
  const reads = {store:0};
  const store = {async read() { reads.store++; return {data:{templateOverrides:{},cases}}; }};
  const blob = {async get() {
    return {statusCode:200,blob:{contentType:'image/png'},stream:new Blob([Buffer.from([137,80,78,71,13,10,26,10])]).stream()};
  }};
  return {store,blob,reads};
}

test('anonymous viewers only get images referenced by a published case', async t => {
  const fixture = imageFixture([
    {id:'1',template:'t',images:['cases/public.png']},
    {id:'2',template:'t',published:false,images:['cases/draft.png']}
  ]);
  const handler = createImageHandler(fixture);
  const ok = response(); await handler(request({method:'GET',query:{path:'cases/public.png'}}),ok);
  assert.equal(ok.code,200);
  assert.equal(ok.headers['cache-control'],'private, max-age=600');
  for (const path of ['cases/draft.png','cases/orphan.png']) {
    const res = response(); await handler(request({method:'GET',query:{path}}),res); assert.equal(res.code,404);
  }
  assert.equal(fixture.reads.store,1,'published image index is cached between requests');
  const cookie = adminEnvironment(t);
  const admin = response(); await handler(request({method:'GET',query:{path:'cases/orphan.png'},headers:{cookie}}),admin);
  assert.equal(admin.code,200);
  assert.equal(admin.headers['cache-control'],'private, no-store');
});

test('paused library denies anonymous CMS contents and images while preserving admin access',async t=>{
  const cookie=adminEnvironment(t);
  const fixture=imageFixture([{id:'example',published:true,images:['cases/public.png']}]);
  const handlers=[
    [createContentHandler(fixture.store,{recordsEnabled:false}),{}],
    [createImageHandler({...fixture,recordsEnabled:false}),{path:'cases/public.png'}]
  ];
  for(const [handler,query] of handlers){
    const anonymous=response();
    await handler(request({method:'GET',query}),anonymous);
    assert.equal(anonymous.code,404);
  }
  assert.equal(fixture.reads.store,0);
  for(const [handler,query] of handlers){
    const admin=response();
    await handler(request({method:'GET',query,headers:{cookie}}),admin);
    assert.equal(admin.code,200);
  }
});

test('salted scrypt admin password hash is preferred and legacy SHA-256 still works', () => {
  const hash = hashPassword('correct horse battery');
  assert.match(hash,/^scrypt\$[A-Za-z0-9_-]+\$[A-Za-z0-9_-]{43}$/);
  assert.notEqual(hash,hashPassword('correct horse battery'),'each hash uses a fresh salt');
  assert.equal(verifyPassword('correct horse battery',{HAJIMI_ADMIN_PASSWORD_HASH:hash}),true);
  assert.equal(verifyPassword('wrong',{HAJIMI_ADMIN_PASSWORD_HASH:hash}),false);
  assert.equal(verifyPassword('legacy',{HAJIMI_ADMIN_PASSWORD_HASH:hash,HAJIMI_ADMIN_PASSWORD_SHA256:sha256('legacy')}),false,'new hash replaces the legacy value');
  assert.equal(verifyPassword('legacy',{HAJIMI_ADMIN_PASSWORD_SHA256:sha256('legacy')}),true);
  assert.equal(verifyPassword('x',{HAJIMI_ADMIN_PASSWORD_HASH:'garbage'}),false);
  assert.equal(verifyPassword('',{}),false);
});

test('browser-generated PBKDF2 hash (password-hash.js) is accepted by the login check', async () => {
  await import('../js/password-hash.js');
  const hash = await globalThis.hajimiMakePasswordHash('a long admin password');
  assert.match(hash,/^pbkdf2\$600000\$[A-Za-z0-9_-]{22}\$[A-Za-z0-9_-]{43}$/);
  assert.equal(verifyPassword('a long admin password',{HAJIMI_ADMIN_PASSWORD_HASH:hash}),true);
  assert.equal(verifyPassword('a long admin passwore',{HAJIMI_ADMIN_PASSWORD_HASH:hash}),false);
  const weak = hash.replace('pbkdf2$600000$','pbkdf2$100000$');
  assert.equal(verifyPassword('a long admin password',{HAJIMI_ADMIN_PASSWORD_HASH:weak}),false,'too few iterations are refused');
});

test('a sibling subdomain (Sec-Fetch-Site: same-site) cannot perform admin writes', async t => {
  const cookie = adminEnvironment(t);
  for (const site of ['same-site','cross-site','unexpected-value']) {
    const res = response();
    await content(request({method:'PUT',headers:{cookie,'sec-fetch-site':site},body:{revision:'x',templateOverrides:{},cases:[]}}),res);
    assert.equal(res.code,403,site);
  }
  for (const site of ['same-origin','none']) {
    const res = response();
    assert.equal(guardRequest(request({method:'PUT',headers:{cookie,'sec-fetch-site':site,origin:'https://wdyxzl.icu'}}),res,{methods:['PUT'],admin:true}),true,site);
  }
});

test('login self-check is shown to the administrator only and never contains configured values', async t => {
  const cookie = adminEnvironment(t);
  const anonymous = response();
  await session(request({method:'GET',headers:{cookie:''}}),anonymous);
  assert.deepEqual(anonymous.body,{authenticated:false,user:null},'anonymous visitors learn nothing about the configuration');
  const forged = response();
  await session(request({method:'GET',headers:{cookie:cookie.slice(0,-2)+'xx'}}),forged);
  assert.equal(forged.body.security,undefined);
  const admin = response();
  await session(request({method:'GET',headers:{cookie}}),admin);
  assert.equal(admin.body.authenticated,true);
  assert.deepEqual(admin.body.security.map(item => [item.id,item.ok]),[['password-hash',false],['session-secret',true],['admin-user',true]]);
  const serialized = JSON.stringify(admin.body);
  for (const name of ['HAJIMI_ADMIN_PASSWORD_SHA256','HAJIMI_SESSION_SECRET']) {
    assert.ok(!serialized.includes(process.env[name]),name+' value is never returned');
  }
});

test('login self-check recognises each configuration', () => {
  const status = env => Object.fromEntries(securityChecks(env).map(item => [item.id,item.ok]));
  const strong = 's'.repeat(32);
  assert.deepEqual(status({HAJIMI_ADMIN_PASSWORD_HASH:hashPassword('a-long-password'),HAJIMI_SESSION_SECRET:strong,HAJIMI_ADMIN_USER:'doctor'}),
    {'password-hash':true,'session-secret':true,'admin-user':true});
  assert.deepEqual(status({HAJIMI_ADMIN_PASSWORD_HASH:'pbkdf2$600000$'+'a'.repeat(22)+'$'+'b'.repeat(43),HAJIMI_ADMIN_PASSWORD_SHA256:sha256('x'),HAJIMI_SESSION_SECRET:strong,HAJIMI_ADMIN_USER:'doctor'}),
    {'password-hash':true,'legacy-hash-left':false,'session-secret':true,'admin-user':true});
  assert.deepEqual(status({HAJIMI_ADMIN_PASSWORD_HASH:'plain-text',HAJIMI_SESSION_SECRET:'short',HAJIMI_ADMIN_USER:'Admin'}),
    {'password-hash':false,'session-secret':false,'admin-user':false});
  assert.deepEqual(status({}),{'password-hash':false,'session-secret':false,'admin-user':false});
  for (const item of securityChecks({})) assert.ok(typeof item.message === 'string' && item.message.length > 0);
});

test('security response headers are present and not weakened', () => {
  const config = JSON.parse(fs.readFileSync(new URL('../vercel.json',import.meta.url),'utf8'));
  const headers = Object.fromEntries(config.headers.find(rule => rule.source === '/(.*)').headers.map(item => [item.key,item.value]));
  const csp = Object.fromEntries(headers['Content-Security-Policy'].split(';').map(part => part.trim().split(/\s+/)).map(([name,...values]) => [name,values.join(' ')]));
  assert.deepEqual(csp,{
    'default-src':"'self'",'script-src':"'self'",'style-src':"'self'",'img-src':"'self' data: blob: https://assets.wdyxzl.icu https://pub-44a77dbf41ca452fb88ddac9390ec321.r2.dev",'font-src':"'self'",
    'connect-src':"'self'",'frame-src':"'none'",'object-src':"'none'",'base-uri':"'self'",'form-action':"'self'",'frame-ancestors':"'none'"
  });
  assert.equal(headers['X-Content-Type-Options'],'nosniff');
  assert.equal(headers['X-Frame-Options'],'DENY');
  assert.equal(headers['Referrer-Policy'],'strict-origin-when-cross-origin');
  assert.match(headers['Strict-Transport-Security'],/^max-age=(\d+); includeSubDomains$/);
  assert.ok(Number(/max-age=(\d+)/.exec(headers['Strict-Transport-Security'])[1]) >= 31536000);
  assert.equal(headers['Cross-Origin-Opener-Policy'],'same-origin');
  assert.equal(headers['Cross-Origin-Resource-Policy'],'same-origin');
  assert.equal(headers['X-Permitted-Cross-Domain-Policies'],'none');
  assert.match(headers['X-Robots-Tag'],/noindex/);
  const denied = new Set(headers['Permissions-Policy'].split(',').map(part => part.trim()));
  for (const feature of ['camera','microphone','geolocation','payment','usb','serial','hid','midi','display-capture']) {
    assert.ok(denied.has(feature+'=()'),feature+' is disabled');
  }
  // Copying records to the clipboard is a core function and must stay allowed.
  assert.ok(![...denied].some(item => item.startsWith('clipboard')));
});

function memoryStorage() {
  const files = new Map();
  return {files,
    async get(pathname) {
      if (!files.has(pathname)) return null;
      return {statusCode:200,stream:new Response(files.get(pathname)).body,blob:{etag:'"e"'}};
    },
    async put(pathname,body) { files.set(pathname,String(body)); return {pathname,etag:'"e"'}; }
  };
}

test('login record keeps time, place and device, and never the credentials', async t => {
  adminEnvironment(t);
  const storage = memoryStorage(), log = createLoginLog(storage,{now:() => new Date('2026-11-11T08:00:00Z')});
  const handler = createLoginHandler({log});
  const from = {'x-forwarded-for':'203.0.113.7, 10.0.0.1','x-vercel-ip-country':'CN','x-vercel-ip-country-region':'SH',
    'x-vercel-ip-city':'Shang%20Hai','user-agent':'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) Safari/604.1'};
  const wrong = response();
  await handler(request({headers:from,body:{username:'typed-secret-by-mistake',password:'wrong-password'}}),wrong);
  assert.equal(wrong.code,401);
  const ok = response();
  await handler(request({headers:from,body:{username:'test-admin',password:'test-password'}}),ok);
  assert.equal(ok.code,200);
  const recorded = await log.read();
  assert.deepEqual(recorded.success,[{at:'2026-11-11T08:00:00.000Z',kind:'success',ip:'203.0.113.7',country:'CN',region:'SH',city:'Shang Hai',agent:from['user-agent']}]);
  assert.deepEqual(recorded.failure.map(item => item.kind),['failure']);
  const stored = [...storage.files.values()].join('');
  for (const secret of ['typed-secret-by-mistake','wrong-password','test-password','test-admin','hajimi_session']) {
    assert.ok(!stored.includes(secret),secret+' is never written to the login record');
  }
  assert.deepEqual([...storage.files.keys()],['security/login-log.json']);
});

test('login record is bounded, sanitised and never blocks a login', async t => {
  adminEnvironment(t);
  const storage = memoryStorage(), log = createLoginLog(storage);
  for (let index = 0; index < LIMITS.failure + 20; index++) await log.record('failure',request({headers:{'x-forwarded-for':'198.51.100.'+(index % 250)}}));
  await log.record('success',request({headers:{'x-forwarded-for':'203.0.113.9'}}));
  const recorded = await log.read();
  assert.equal(recorded.failure.length,LIMITS.failure,'old failed attempts are dropped');
  assert.equal(recorded.success.length,1,'failed attempts cannot push real sign-ins out');
  assert.equal(await log.record('unknown-kind',request()),false);
  const described = describeRequest(request({headers:{'x-forwarded-for':'1.2.3.4\r\nX: y','user-agent':'a'.repeat(500)+'\u0000','x-vercel-ip-city':'%E4%B8%8A%E6%B5%B7','x-vercel-ip-country':'%ZZ-bad'}}));
  assert.doesNotMatch(JSON.stringify(described),/\\r|\\n|\\u0000/);
  assert.equal(described.agent.length,200);
  assert.equal(described.city,'上海');
  // A broken store neither throws nor changes the login result.
  const broken = createLoginLog({async get() { throw new Error('offline'); },async put() { throw new Error('offline'); }});
  assert.equal(await broken.record('success',request()),false);
  const res = response();
  await createLoginHandler({log:broken})(request({body:{username:'test-admin',password:'test-password'}}),res);
  assert.equal(res.code,200);
  // A corrupted document reads as empty instead of failing the page.
  storage.files.set('security/login-log.json','{not json');
  assert.deepEqual(await log.read(),{success:[],failure:[]});
});

test('login record can only be read by a signed-in administrator', async t => {
  const cookie = adminEnvironment(t);
  const storage = memoryStorage(), log = createLoginLog(storage);
  await log.record('success',request({headers:{'x-forwarded-for':'203.0.113.9'}}));
  const handler = createLoginLogHandler(log);
  const anonymous = response();
  await handler(request({method:'GET',headers:{cookie:''}}),anonymous);
  assert.equal(anonymous.code,401);
  assert.equal(anonymous.body.success,undefined);
  const write = response();
  await handler(request({method:'POST',headers:{cookie}}),write);
  assert.equal(write.code,405,'the record cannot be edited or cleared through the API');
  const admin = response();
  await handler(request({method:'GET',headers:{cookie}}),admin);
  assert.equal(admin.code,200);
  assert.equal(admin.body.success[0].ip,'203.0.113.9');
  assert.equal(admin.headers['cache-control'],'private, no-store');
  const failing = response();
  await createLoginLogHandler({async read() { throw new Error('offline'); }})(request({method:'GET',headers:{cookie}}),failing);
  assert.equal(failing.code,503);
});


test('no inline styles or <style> blocks: CSP style-src stays without unsafe-inline', () => {
  // 脚本通过 element.style 修改样式不受 CSP 限制；页面和拼接的 HTML 里不能出现 style 属性或 <style> 块。
  const files = [...fs.readdirSync(new URL('../', import.meta.url)).filter(file => file.endsWith('.html')),
    ...fs.readdirSync(new URL('../js/', import.meta.url)).filter(file => file.endsWith('.js')).map(file => 'js/' + file),
    'app.js', 'departments.js', 'search-core.js', 'scripts/navigation-build.mjs', 'scripts/department-build.mjs', 'scripts/clinical-compiler.mjs', 'scripts/build-home.mjs'];
  for (const file of files) {
    const text = fs.readFileSync(new URL('../' + file, import.meta.url), 'utf8');
    assert.doesNotMatch(text, /<style[\s>]/i, file + ' has a <style> block');
    assert.doesNotMatch(text, /\sstyle\s*=\s*["'\\]/i, file + ' has an inline style attribute');
    assert.doesNotMatch(text, /setAttribute\(\s*["']style["']/, file + ' sets a style attribute');
  }
});

import assert from 'node:assert/strict';
import test from 'node:test';
import {createHash, createHmac, randomBytes, randomUUID} from 'node:crypto';
import {BlobPreconditionFailedError} from '@vercel/blob';
import {createSession} from '../api/_auth.js';
import {createContentStore} from '../api/_content-store.js';
import {
  CHUNK_SIZE, INDEX_PATH, INDEX_HISTORY, QUOTES_PATH, QUOTES_HISTORY,
  MAX_FILE_BYTES, createMaterialsStore
} from '../api/_materials-store.js';
import {createMaterialsHandler} from '../api/materials.js';
import {createBookService} from '../api/_book-service.js';
import {createBookFigures,parseFigurePack} from '../api/_book-figures.js';
import {SHARDS} from '../api/_book-terms.js';
import {gzipSync} from 'node:zlib';
import {createContentHandler} from '../api/content.js';
import {createImageHandler} from '../api/image.js';
import {createPrivateImageHandler} from '../api/private-image.js';

const PDF_CHUNK_0 = Buffer.concat([Buffer.from('%PDF-1.7\n1 0 obj\n<<>>\nendobj\n'), Buffer.alloc(64, 0x41)]);
const PDF_CHUNK_1 = Buffer.from('2 0 obj\n<<>>\nendobj\n%%EOF\n');

function res() {
  return {
    code: 200, headers: {}, body: undefined,
    setHeader(k, v) { this.headers[k.toLowerCase()] = v; },
    status(n) { this.code = n; return this; },
    json(b) { this.body = b; return this; },
    end(b) { this.body = b; return this; }
  };
}

function req(cookie = '', extra = {}) {
  return {
    method: 'GET', query: {}, ...extra,
    headers: {
      host: 'local.test', 'x-forwarded-proto': 'https',
      'content-type': 'application/json', 'x-hajimi-admin': '1',
      cookie, ...extra.headers
    }
  };
}

function auth(t) {
  const keys = ['HAJIMI_SESSION_SECRET', 'HAJIMI_ADMIN_USER'];
  const prior = keys.map(k => process.env[k]);
  process.env.HAJIMI_SESSION_SECRET = randomBytes(32).toString('hex');
  process.env.HAJIMI_ADMIN_USER = 'materials-owner';
  t.after(() => keys.forEach((k, i) => {
    if (prior[i] === undefined) delete process.env[k];
    else process.env[k] = prior[i];
  }));
  return 'hajimi_session=' + createSession('materials-owner');
}

function fixture() {
  const objects = new Map(), calls = [];
  let serial = 0;
  const backend = {
    objects, calls, failBackup: false, failIndex: false, failGet: false,
    async get(path, options) {
      calls.push(['get', path, options]);
      assert.equal(options.access, 'private');
      if (backend.failGet) throw new Error('offline');
      const value = objects.get(path);
      return value
        ? {statusCode: 200, blob: {etag: value.etag, contentType: value.type}, stream: new Response(value.body).body}
        : null;
    },
    async put(path, body, options) {
      calls.push(['put', path, options]);
      assert.equal(options.access, 'private');
      if ((path.startsWith(INDEX_HISTORY) || path.startsWith(QUOTES_HISTORY)) && backend.failBackup) throw new Error('offline');
      if ((path === INDEX_PATH || path === QUOTES_PATH) && backend.failIndex) throw new Error('offline');
      const prior = objects.get(path);
      if (prior && (!options.allowOverwrite || (options.ifMatch && options.ifMatch !== prior.etag))) {
        throw new BlobPreconditionFailedError();
      }
      const etag = '"' + (++serial) + '"';
      objects.set(path, {body: Buffer.isBuffer(body) ? Buffer.from(body) : String(body), type: options.contentType, etag});
      return {etag, pathname: path};
    }
  };
  const store = createMaterialsStore(backend);
  const handler = createMaterialsHandler({store});
  return {backend, store, handler};
}

async function call(handler, cookie, extra = {}) {
  const out = res();
  await handler(req(cookie, extra), out);
  return out;
}

async function uploadPdfMaterial(f, cookie, id = randomUUID(), revision = 'missing') {
  const up0 = await call(f.handler, cookie, {
    method: 'POST', query: {action: 'upload-chunk', id, index: '0'},
    headers: {'content-type': 'application/octet-stream'}, body: PDF_CHUNK_0
  });
  assert.equal(up0.code, 201);
  const up1 = await call(f.handler, cookie, {
    method: 'POST', query: {action: 'upload-chunk', id, index: '1'},
    headers: {'content-type': 'application/octet-stream'}, body: PDF_CHUNK_1
  });
  assert.equal(up1.code, 201);
  const textUp = await call(f.handler, cookie, {
    method: 'POST', query: {action: 'text-part'},
    body: {
      id, part: 0,
      pages: [
        {page: 1, text: '髋关节置换围手术期抗凝指南要点', initials: 'kgjzhwssqkgznyd'},
        {page: 2, text: '术后低分子肝素与利伐沙班方案对比', initials: 'shdfzgsylfsbfadb'}
      ]
    }
  });
  assert.equal(textUp.code, 201);
  const commit = await call(f.handler, cookie, {
    method: 'POST', query: {action: 'commit'},
    body: {
      id, kind: 'pdf', revision,
      title: '骨科围手术期抗凝教学指南（测试）',
      author: '合成测试组',
      category: '指南',
      department: '骨科',
      year: 2025,
      tags: ['抗凝', 'TKA', '抗凝'],
      notes: '仅用于单元测试的合成指南',
      pageCount: 2,
      fileSize: PDF_CHUNK_0.length + PDF_CHUNK_1.length,
      chunkSize: PDF_CHUNK_0.length,
      chunkCount: 2,
      textPartsCount: 1,
      outline: [{title: '第一章 术前评估', page: 1, level: 0}, {title: '第二章 术后抗凝', page: 2, level: 1}]
    }
  });
  return {id, commit};
}

test('personal materials deny missing, forged, expired and wrong-user sessions before storage', async t => {
  const cookie = auth(t), f = fixture(), id = randomUUID();
  const expiredPayload = Buffer.from(JSON.stringify({u: 'materials-owner', exp: Date.now() - 1000})).toString('base64url');
  const expired = 'hajimi_session=' + expiredPayload + '.' + createHmac('sha256', process.env.HAJIMI_SESSION_SECRET).update(expiredPayload).digest('base64url');
  const tokens = ['', cookie + 'x', expired, 'hajimi_session=' + createSession('other-admin')];
  const calls = [
    {method: 'GET'},
    {method: 'GET', query: {view: 'summary'}},
    {method: 'GET', query: {action: 'chunk', id, index: '0'}},
    {method: 'GET', query: {action: 'text', id, part: '0'}},
    {method: 'POST', query: {action: 'upload-chunk', id, index: '0'}, headers: {'content-type': 'application/octet-stream'}, body: PDF_CHUNK_0},
    {method: 'POST', query: {action: 'commit'}, body: {id}},
    {method: 'PUT', query: {action: 'meta'}, body: {id}},
    {method: 'DELETE', query: {action: 'quote', id, revision: 'missing'}}
  ];
  for (const token of tokens) {
    for (const extra of calls) {
      const out = await call(f.handler, token, extra);
      assert.equal(out.code, 401);
      assert.match(out.headers['cache-control'], /no-store/);
    }
  }
  assert.equal(f.backend.calls.length, 0);
});

test('authenticated writes reject CSRF, missing admin marker, wrong content-type, bad PDF magic and oversized chunks', async t => {
  const cookie = auth(t), f = fixture(), id = randomUUID();
  const cases = [
    [{method: 'PATCH'}, 405],
    [{method: 'POST', query: {action: 'commit'}, headers: {origin: 'https://evil.example'}, body: {}}, 403],
    [{method: 'POST', query: {action: 'commit'}, headers: {'x-hajimi-admin': undefined}, body: {}}, 403],
    [{method: 'POST', query: {action: 'commit'}, headers: {'content-type': 'text/plain'}, body: '{}'}, 415],
    [{method: 'POST', query: {action: 'upload-chunk', id, index: '0'}, headers: {'content-type': 'application/json'}, body: {}}, 415],
    [{method: 'POST', query: {action: 'upload-chunk', id, index: '0'}, headers: {'content-type': 'application/octet-stream'}, body: Buffer.from('not-a-pdf')}, 400],
    [{method: 'POST', query: {action: 'upload-chunk', id: '../escape', index: '0'}, headers: {'content-type': 'application/octet-stream'}, body: PDF_CHUNK_0}, 400],
    [{method: 'POST', query: {action: 'upload-chunk', id, index: '0'}, headers: {'content-type': 'application/octet-stream', 'content-length': String(CHUNK_SIZE + 1)}, body: PDF_CHUNK_0}, 413],
    [{method: 'POST', query: {action: 'commit'}, body: {id, kind: 'pdf', title: 'x', category: '指南', department: '骨科', pageCount: 1, fileSize: MAX_FILE_BYTES + 1, chunkSize: CHUNK_SIZE, chunkCount: 51, revision: 'missing'}}, 400],
    [{method: 'POST', query: {action: 'commit'}, body: {id, kind: 'pdf', title: 'x', category: '指南', department: '骨科'}}, 428]
  ];
  for (const [extra, status] of cases) {
    const out = await call(f.handler, cookie, extra);
    assert.equal(out.code, status, JSON.stringify(extra.query || extra.method));
  }
  assert.equal(f.backend.calls.length, 0);
});

test('multi-chunk PDF upload, commit, chunk/text reads, metadata update, archive and isolation work end to end', async t => {
  const cookie = auth(t), f = fixture();
  const {id, commit} = await uploadPdfMaterial(f, cookie);
  assert.equal(commit.code, 201);
  assert.deepEqual(commit.body.item.tags, ['抗凝', 'TKA']);
  assert.equal(commit.body.item.chunkCount, 2);

  // Post-commit overwrite of raw PDF chunks is blocked.
  const overwrite = await call(f.handler, cookie, {
    method: 'POST', query: {action: 'upload-chunk', id, index: '0'},
    headers: {'content-type': 'application/octet-stream'}, body: PDF_CHUNK_0
  });
  assert.equal(overwrite.code, 409);

  // List & summary return the committed material and stats.
  const list = await call(f.handler, cookie, {method: 'GET'});
  assert.equal(list.code, 200);
  assert.equal(list.body.items.length, 1);
  assert.equal(list.body.stats.itemCount, 1);
  assert.equal(list.body.stats.totalPdfBytes, PDF_CHUNK_0.length + PDF_CHUNK_1.length);

  const summary = await call(f.handler, cookie, {method: 'GET', query: {view: 'summary'}});
  assert.equal(summary.code, 200);
  assert.equal(summary.body.recentReads.length, 1);
  assert.equal(summary.body.recentReads[0].id, id);

  // Authorized chunk & text downloads work with private no-store headers.
  const c0 = await call(f.handler, cookie, {method: 'GET', query: {action: 'chunk', id, index: '0'}});
  assert.equal(c0.code, 200);
  assert.deepEqual(c0.body, PDF_CHUNK_0);
  assert.equal(c0.headers['cache-control'], 'private, no-store');
  assert.equal(c0.headers['x-content-type-options'], 'nosniff');
  assert.equal(c0.headers['content-type'], 'application/octet-stream');

  const c1 = await call(f.handler, cookie, {method: 'GET', query: {action: 'chunk', id, index: '1'}});
  assert.equal(c1.code, 200);
  assert.deepEqual(c1.body, PDF_CHUNK_1);

  const oob = await call(f.handler, cookie, {method: 'GET', query: {action: 'chunk', id, index: '2'}});
  assert.equal(oob.code, 404);

  const text = await call(f.handler, cookie, {method: 'GET', query: {action: 'text', id, part: '0'}});
  assert.equal(text.code, 200);
  assert.equal(text.body.pages.length, 2);
  assert.match(text.body.pages[0].text, /抗凝/);

  // Update reading progress & metadata with ETag revision.
  const updated = await call(f.handler, cookie, {
    method: 'PUT', query: {action: 'meta'},
    body: {id, revision: commit.body.revision, lastPage: 2, lastReadAt: '2026-11-28T10:00:00.000Z', notes: '已核对第 2 页'}
  });
  assert.equal(updated.code, 200);
  assert.equal(updated.body.item.lastPage, 2);
  assert.equal(updated.body.item.notes, '已核对第 2 页');

  // Public CMS & image endpoints remain completely isolated from personal-materials/.
  const cmsOut = res();
  await createContentHandler(createContentStore(f.backend))(req(), cmsOut);
  assert.deepEqual(cmsOut.body.cases, []);
  const pubImg = res();
  await createImageHandler({store: createContentStore(f.backend), blob: f.backend})(req(cookie, {query: {path: 'personal-materials/chunks/' + id + '/0000.bin'}}), pubImg);
  assert.equal(pubImg.code, 400);
  const privImg = res();
  await createPrivateImageHandler({store: createContentStore(f.backend), blob: f.backend})(req(cookie, {query: {path: 'personal-materials/chunks/' + id + '/0000.bin'}}), privImg);
  assert.equal(privImg.code, 400);

  // Soft-archiving hides the material and blocks chunk/text reads.
  const archived = await call(f.handler, cookie, {
    method: 'PUT', query: {action: 'meta'},
    body: {id, revision: updated.body.revision, archived: true}
  });
  assert.equal(archived.code, 200);
  assert.equal((await call(f.handler, cookie, {method: 'GET'})).body.items.length, 0);
  assert.equal((await call(f.handler, cookie, {method: 'GET', query: {action: 'chunk', id, index: '0'}})).code, 404);
  assert.equal((await call(f.handler, cookie, {method: 'GET', query: {action: 'text', id, part: '0'}})).code, 404);
});

test('pure text note commit, orphan chunk denial and quotes CRUD with ETag checks work', async t => {
  const cookie = auth(t), f = fixture();
  const orphanId = randomUUID();
  f.backend.objects.set('personal-materials/chunks/' + orphanId + '/0000.bin', {body: PDF_CHUNK_0, type: 'application/octet-stream', etag: '"o1"'});
  assert.equal((await call(f.handler, cookie, {method: 'GET', query: {action: 'chunk', id: orphanId, index: '0'}})).code, 404);

  // Commit a pure text/Markdown note without PDF chunks.
  const noteId = randomUUID();
  const noteCommit = await call(f.handler, cookie, {
    method: 'POST', query: {action: 'commit'},
    body: {
      id: noteId, kind: 'note', revision: 'missing',
      title: '骨科查房笔记（合成）', category: '个人笔记', department: '骨科', year: 2026,
      tags: ['查房'], pageCount: 1,
      pages: [{page: 1, text: '术后 24 小时引流量评估要点', initials: 'shxsyllpgyd'}]
    }
  });
  assert.equal(noteCommit.code, 201);
  assert.equal(noteCommit.body.item.fileSize, 0);
  assert.equal((await call(f.handler, cookie, {method: 'GET', query: {action: 'text', id: noteId, part: '0'}})).body.pages[0].text, '术后 24 小时引流量评估要点');

  // Create, update and delete quote bookmarks with ETag concurrency protection.
  const qCreate = await call(f.handler, cookie, {
    method: 'POST', query: {action: 'quote'},
    body: {materialId: noteId, page: 1, section: '术后引流', excerpt: '术后 24 小时引流量评估要点', note: '重点关注', tags: ['引流'], quotesRevision: 'missing'}
  });
  assert.equal(qCreate.code, 201);
  const quoteId = qCreate.body.quote.id;
  assert.equal(qCreate.body.quote.materialTitle, '骨科查房笔记（合成）');

  // Stale quotesRevision fails with 409.
  const staleQuote = await call(f.handler, cookie, {
    method: 'PUT', query: {action: 'quote'},
    body: {id: quoteId, note: '冲突更新', quotesRevision: 'missing'}
  });
  assert.equal(staleQuote.code, 409);

  const qUpdate = await call(f.handler, cookie, {
    method: 'PUT', query: {action: 'quote'},
    body: {id: quoteId, note: '已更新批注', quotesRevision: qCreate.body.quotesRevision}
  });
  assert.equal(qUpdate.code, 200);
  assert.equal(qUpdate.body.quote.note, '已更新批注');

  const qDelete = await call(f.handler, cookie, {
    method: 'DELETE', query: {action: 'quote', id: quoteId, revision: qUpdate.body.quotesRevision}
  });
  assert.equal(qDelete.code, 200);
  assert.equal((await call(f.handler, cookie, {method: 'GET'})).body.quotes.length, 0);
});

test('stale revisions, concurrent commits and backup failures protect existing index', async t => {
  const cookie = auth(t), f = fixture();
  const first = await uploadPdfMaterial(f, cookie, randomUUID(), 'missing');
  assert.equal(first.commit.code, 201);
  const second = await uploadPdfMaterial(f, cookie, randomUUID(), 'missing');
  assert.equal(second.commit.code, 409);

  const concurrent = fixture();
  const idA = randomUUID(), idB = randomUUID();
  for (const id of [idA, idB]) {
    await call(concurrent.handler, cookie, {method: 'POST', query: {action: 'upload-chunk', id, index: '0'}, headers: {'content-type': 'application/octet-stream'}, body: PDF_CHUNK_0});
  }
  const commitBody = id => ({
    method: 'POST', query: {action: 'commit'},
    body: {id, kind: 'pdf', revision: 'missing', title: '并发测试 ' + id.slice(0, 6), category: '指南', department: '骨科', pageCount: 1, fileSize: PDF_CHUNK_0.length, chunkSize: PDF_CHUNK_0.length, chunkCount: 1, textPartsCount: 0}
  });
  const results = await Promise.all([call(concurrent.handler, cookie, commitBody(idA)), call(concurrent.handler, cookie, commitBody(idB))]);
  assert.deepEqual(results.map(r => r.code).sort(), [201, 409]);

  const broken = fixture();
  broken.backend.failBackup = true;
  const failed = await uploadPdfMaterial(broken, cookie);
  assert.equal(failed.commit.code, 503);
  assert.equal((await broken.store.readIndex()).revision, 'missing');
});

const pixel='UklGRiIAAABXRUJQVlA4IBYAAAAwAQCdASoBAAEADsD+JaQAA3AAAAAA';
const lossless='UklGRhoAAABXRUJQVlA4TA0AAAAvAAAAEAcQERGIiP4HAA==';
const bookId='0123456789abcdef';
const imagePack={bookId,images:[{page:1,webp:pixel},{page:2,webp:lossless}]};
const packed=gzipSync(JSON.stringify(imagePack));
const digest=bytes=>createHash('sha256').update(bytes).digest('hex');
const part=digest(packed);
const packPath='personal-books/v1/figures/'+part+'.gz';
const figureHeader={'x-book-figure':'1'};
const figureQuery={action:'book-figure',bookId,part,page:'1',slot:'0'};
const catalogWith=(book={},shard='b'.repeat(64))=>({
  schema:1,books:[{id:bookId,title:'纸环',volume:'甲',pages:2,count:1,parts:['a'.repeat(64)],figures:[part],...book}],
  shards:Array(SHARDS).fill(shard)
});

test('book figures: require receipts, preserve safe references, keep packs and captions out of AI',async t=>{
  const cookie=auth(t);
  const {backend}=fixture();
  let aiBody;
  const books=createBookService({storage:backend,quota:async()=>({allowed:true}),
    env:{HAJIMI_SESSION_SECRET:process.env.HAJIMI_SESSION_SECRET,NOTE_AI_API_KEY:randomBytes(16).toString('hex')},
    fetchImpl:async (url,opts)=>{
      aiBody=opts.body;
      return Response.json({choices:[{message:{content:'{"items":[]}'}}]});
    }});
  const handler=createMaterialsHandler({books});
  const post=(action,body,headers={})=>call(handler,cookie,{method:'POST',query:{action},body,headers});
  const receipts={};
  async function put(value,headers={}) {
    const r=await post('book-part',gzipSync(JSON.stringify(value)),{'content-type':'application/octet-stream',...headers});
    assert.equal(r.code,201);
    receipts[r.body.hash]=r.body.signature;
    return r.body.hash;
  }
  const refs=[{page:1,part,slot:0,caption:'纸环图注',match:'reference'},
    {page:2,part,slot:1,caption:'',match:'nearby'},{page:1,part,slot:0,caption:'',match:'page'}];
  const parts=[await put([{id:bookId+'-123',section:['星图'],start:1,end:1,pageKind:'marked',kind:'text',
    text:'星球有纸做的环。',figures:[{...refs[0],webp:pixel},...refs.slice(1),
      {...refs[0],part:'f'.repeat(64)},{...refs[0],slot:256},{...refs[0],match:'url'},{...refs[0],page:3}]}])];
  const shard=await put([bookId,{'星球':[1]}]);
  const catalog=catalogWith({parts},shard);
  const commit={catalog,revision:'empty',receipts};
  for (const figures of [null,part,['../bad'],[[part]]]) {
    assert.equal((await post('book-catalog',{...commit,catalog:catalogWith({parts,figures},shard)})).code,400);
  }
  assert.equal((await post('book-catalog',commit)).code,409);
  assert.equal(await put(imagePack,figureHeader),part);
  assert.deepEqual(backend.objects.get(packPath).body,packed);
  assert.ok(!backend.objects.has('personal-books/v1/'+part+'.gz'));
  assert.equal((await call(handler,cookie,{query:figureQuery})).code,404);
  assert.deepEqual((await post('book-check',{hashes:[part]})).body,{receipts:{},missing:[part]});
  const checked=await post('book-check',{hashes:[part]},figureHeader);
  assert.deepEqual(checked.body,{receipts:{[part]:receipts[part]},missing:[]});
  assert.equal((await post('book-catalog',commit)).code,201);
  assert.ok((await books.list()).objects.includes(part));
  backend.calls.length=0;
  const result=await post('book-search',{question:'星球'});
  assert.deepEqual(result.body.rows[0].figures,refs);
  assert.ok(!JSON.stringify(result.body).includes(pixel));
  assert.equal((await post('book-answer',{question:'星球',confirmAI:true})).code,200);
  assert.ok(aiBody && [part,pixel,'纸环图注','figures'].every(s=>!aiBody.includes(s)));
  assert.ok(backend.calls.every(([,path])=>path!==packPath));
  assert.equal((await call(handler,cookie,{query:figureQuery})).code,200);
  const oldV1=catalogWith({parts,figures:undefined},shard);
  assert.equal((await post('book-catalog',{catalog:oldV1,revision:(await books.list()).revision})).code,201);
  assert.equal((await call(handler,cookie,{query:figureQuery})).code,404);
  assert.ok(!(await post('book-search',{question:'星球'})).body.rows[0].figures);
});

test('book figures: storage, receipts and prior catalog entries cannot cross part types',async t=>{
  const cookie=auth(t);
  const {backend}=fixture();
  const books=createBookService({storage:backend});
  const handler=createMaterialsHandler({books});
  const post=(action,body,headers={})=>call(handler,cookie,{method:'POST',query:{action},body,headers});
  const binary={'content-type':'application/octet-stream',...figureHeader};
  const ordinary='personal-books/v1/'+part+'.gz';
  backend.objects.set(ordinary,{body:packed});
  assert.deepEqual((await post('book-check',{hashes:[part]},figureHeader)).body,{receipts:{},missing:[part]});
  const textSig=(await post('book-check',{hashes:[part]})).body.receipts[part];
  assert.equal(textSig,createHmac('sha256',process.env.HAJIMI_SESSION_SECRET).update('book-part/v1:'+part).digest('base64url'));
  const figureSig=(await post('book-part',packed,binary)).body.signature;
  assert.ok(figureSig && figureSig!==textSig);
  const {hash,signature}=(await post('book-part',gzipSync('[]'),{'content-type':'application/octet-stream'})).body;
  const asText=catalogWith({parts:[part],figures:[]},hash);
  const asFigure=catalogWith({parts:[hash]},hash);
  async function commit(catalog,sig) {
    const {revision}=await books.list();
    return (await post('book-catalog',{catalog,revision,receipts:{[hash]:signature,[part]:sig}})).code;
  }
  assert.equal(await commit(catalogWith({parts:[part]},hash),figureSig),400);
  assert.equal(await commit(asText,figureSig),409);
  assert.equal(await commit(asText,textSig),201);
  assert.equal(await commit(asFigure,textSig),409);
  assert.equal(await commit(asFigure,figureSig),201);
  assert.equal(await commit(asFigure,undefined),201);
  assert.equal(await commit(asText,figureSig),409);
});

test('book figures: reject malformed flags and packs before writing or reissuing a receipt',async t=>{
  const cookie=auth(t);
  const {backend}=fixture();
  const handler=createMaterialsHandler({books:createBookService({storage:backend})});
  const post=(action,body,headers)=>call(handler,cookie,{method:'POST',query:{action},body,headers});
  const binary={'content-type':'application/octet-stream',...figureHeader};
  for (const flag of ['0','1, 1',['1']]) {
    assert.equal((await post('book-check',{hashes:[part]},{'x-book-figure':flag})).code,400);
    assert.equal((await post('book-part',packed,{...binary,'x-book-figure':flag})).code,400);
  }
  assert.equal((await post('book-part',packed,{...binary,origin:'https://other.test'})).code,403);
  assert.equal((await post('book-check',{hashes:['../figures']},figureHeader)).code,400);
  assert.equal(backend.calls.length,0);
  const animated=Buffer.from(pixel,'base64');
  animated.write('ANMF',12);
  for (const value of [[],{...imagePack,bookId:'bad'},{...imagePack,extra:true},
    {bookId,images:Array(257).fill(imagePack.images[0])},{bookId,images:[{page:1,webp:pixel,url:'unsafe'}]},
    {bookId,images:[{page:1,webp:animated.toString('base64')}]},{bookId,images:[{page:1,webp:'bad'}]}]) {
    const bytes=gzipSync(JSON.stringify(value));
    assert.equal((await post('book-part',bytes,binary)).code,400);
    const hash=digest(bytes);
    backend.objects.set('personal-books/v1/figures/'+hash+'.gz',{body:bytes});
    assert.equal((await post('book-check',{hashes:[hash]},figureHeader)).code,422);
  }
  assert.ok(backend.calls.every(([kind,path,opts])=>kind==='get' && path.startsWith('personal-books/v1/figures/') && !opts.useCache));
});

test('book-figure: authorize before storage, coalesce parallel reads and recheck active catalog on hits',async t=>{
  const cookie=auth(t);
  const {backend}=fixture();
  const handler=createMaterialsHandler({books:createBookService({storage:backend})});
  const read=(args={},headers={})=>call(handler,cookie,{query:{...figureQuery,...args},headers});
  const catalogPath='personal-books/v1/catalog.json';
  const setBook=book=>backend.objects.set(catalogPath,{body:JSON.stringify(catalogWith(book)),etag:'"abc"'});
  setBook({pages:1});
  backend.objects.set(packPath,{body:packed});
  for (const token of ['',cookie+'bad']) assert.equal((await call(handler,token,{query:figureQuery})).code,401);
  for (const headers of [{origin:'https://other.test'},{'sec-fetch-site':'same-site'}]) {
    assert.equal((await read({},headers)).code,403);
  }
  for (const args of [{bookId:'bad'},{part:'../catalog.json'},{part:[part]},{page:'0'},{page:'1.1'},
    {slot:'256'},{slot:'-1'},{page:'9223372036854775807'},{slot:''}]) {
    assert.equal((await read(args)).code,400);
  }
  assert.equal(backend.calls.length,0);
  assert.equal((await read({page:'2',slot:'1'})).code,404);
  assert.deepEqual(backend.calls.map(([,path])=>path),[catalogPath]);
  backend.calls.length=0;
  setBook({});
  const [one,two,again]=await Promise.all([read(),read({page:'2',slot:'1'}),read()]);
  assert.deepEqual(backend.calls,[catalogPath,packPath].map(p=>['get',p,{access:'private',useCache:false}]));
  for (const [r,encoded] of [[one,pixel],[two,lossless],[again,pixel]]) {
    assert.equal(r.code,200);
    assert.equal(r.headers['cache-control'],'private, no-store');
    assert.equal(r.headers['cross-origin-resource-policy'],'same-origin');
    assert.equal(r.headers['x-content-type-options'],'nosniff');
    assert.equal(r.headers['content-type'],'image/webp');
    assert.match(r.headers['x-robots-tag'],/noindex/);
    assert.deepEqual(r.body,Buffer.from(encoded,'base64'));
  }
  assert.equal((await read()).code,200);
  const other='e'.repeat(16);
  for (const args of [{bookId:other},{part:'a'.repeat(64)},{page:'2'},{slot:'2'}]) {
    assert.equal((await read(args)).code,404);
  }
  setBook({id:other});
  assert.equal((await read({bookId:other})).code,404);
  setBook({pages:1});
  assert.equal((await read({page:'2',slot:'1'})).code,404);
  setBook({figures:undefined});
  assert.equal((await read()).code,404);
  backend.failGet=true;
  assert.equal((await read()).code,503);
  assert.equal(backend.calls.filter(([,path])=>path!==catalogPath).length,1);
});

test('book-figure: invalid objects fail closed and failed reads do not poison the cache',async t=>{
  const cookie=auth(t);
  const {backend}=fixture();
  const handler=createMaterialsHandler({books:createBookService({storage:backend})});
  function read(body,hash=digest(body)) {
    backend.objects.set('personal-books/v1/catalog.json',{
      body:JSON.stringify(catalogWith({figures:[hash]})),etag:'"abc"'});
    if (body) backend.objects.set('personal-books/v1/figures/'+hash+'.gz',{body});
    return call(handler,cookie,{query:{...figureQuery,part:hash}});
  }
  backend.objects.set('personal-books/v1/'+part+'.gz',{body:packed});
  assert.equal((await read(null,part)).code,404);
  assert.equal((await read(gzipSync('tampered'),part)).code,422);
  for (const bytes of [Buffer.from('invalid'),gzipSync('not JSON'),gzipSync(Buffer.alloc(8*1024*1024+1))]) {
    assert.equal((await read(bytes)).code,422);
  }
  for (const images of [[],Array(257).fill(imagePack.images[0]),[{page:0,webp:pixel}],
    [{page:1,webp:pixel+'!'}],[{page:1,webp:pixel.slice(0,-4)}],[{page:1,webp:Buffer.alloc(32).toString('base64')}]]) {
    assert.equal((await read(gzipSync(JSON.stringify({bookId,images})))).code,422);
  }
  assert.equal((await read(packed)).code,200);
});

test('book-figure: packs exceeding the memory budget are evicted',async ()=>{
  let reads=0;
  const get=createBookFigures(async()=>({catalog:catalogWith()}),async()=>{
    reads++;
    return parseFigurePack(Buffer.from(JSON.stringify(imagePack)));
  },{cacheLimit:1});
  for (let i=0;i<2;i++) await get({bookId,part,page:1,slot:0});
  assert.equal(reads,2);
});

test('book-check: only an authenticated same-origin batch of 1–8 distinct digests reaches storage',async t=>{
  const cookie=auth(t);
  const {backend}=fixture();
  const handler=createMaterialsHandler({books:createBookService({storage:backend})});
  const post=(body,headers={})=>call(handler,cookie,{method:'POST',query:{action:'book-check'},body,headers});
  const hashes=Array.from({length:8},(_,i)=>String(i).repeat(64));
  assert.equal((await post({hashes},{origin:'https://other.test'})).code,403);
  assert.equal((await post({hashes},{'x-hajimi-admin':''})).code,403);
  assert.equal((await post({hashes},{'content-type':'text/plain'})).code,415);
  for (const invalid of [null,[],hashes[0],[hashes[0],hashes[0]],[...hashes,'a'.repeat(64)],
    ['../catalog.json'],['A'.repeat(64)],['f'.repeat(63)],['f'.repeat(65)],[null],[[hashes[0]]]]) {
    assert.equal((await post({hashes:invalid})).code,400);
  }
  assert.equal((await post({hashes,path:'other-file'})).code,400);
  assert.equal(backend.calls.length,0);
  const get=backend.get;
  let active=0,peak=0;
  backend.get=async (...args)=>{
    peak=Math.max(peak,++active);
    await new Promise(resolve=>setImmediate(resolve));
    active--;
    return get(...args);
  };
  const response=await post({hashes});
  assert.equal(response.code,200);
  assert.match(response.headers['cache-control'],/private, no-store/);
  assert.match(response.headers['x-robots-tag'],/noindex/);
  assert.deepEqual(response.body,{receipts:{},missing:hashes});
  assert.equal(peak,2);
  assert.deepEqual(backend.calls,hashes.map(hash=>['get','personal-books/v1/'+hash+'.gz',{access:'private',useCache:false}]));
});

test('book-check: a failed read or corrupt object never returns missing entries or partial receipts',async t=>{
  const cookie=auth(t);
  const {backend}=fixture();
  const handler=createMaterialsHandler({books:createBookService({storage:backend})});
  const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
  const check=digest=>call(handler,cookie,{method:'POST',query:{action:'book-check'},
    body:{hashes:['0'.repeat(64),digest]}});
  const valid=gzipSync('synthetic');
  for (const [bytes,digest] of [[valid,hash(gzipSync('other'))],[Buffer.from('not gzip')],[gzipSync(randomBytes(CHUNK_SIZE+1))]]) {
    const id=digest || hash(bytes);
    backend.objects.set('personal-books/v1/'+id+'.gz',{body:bytes});
    const response=await check(id);
    assert.equal(response.code,422);
    assert.deepEqual(Object.keys(response.body),['error']);
  }
  for (const read of [async()=>{throw new Error('offline');},async()=>undefined,async()=>({statusCode:404}),
    async()=>({statusCode:200,stream:new ReadableStream({start(controller){controller.error(new Error('failed'));}})})]) {
    backend.get=read;
    const response=await check(hash(valid));
    assert.equal(response.code,503);
    assert.deepEqual(Object.keys(response.body),['error']);
  }
  assert.ok(backend.calls.every(([kind])=>kind==='get'));
});

test('private books: auth before storage, signed upload, empty result and strictly extractive answer',async t=>{
  const cookie=auth(t);
  const {backend}=fixture();
  let calls=0,mode='ok';
  const env={HAJIMI_SESSION_SECRET:process.env.HAJIMI_SESSION_SECRET,NOTE_AI_API_KEY:randomBytes(16).toString('hex')};
  const books=createBookService({storage:backend,env,timeoutMs:150,quota:async()=>({allowed:true}),
    fetchImpl:async (url,opts)=>{
      calls++;
      if (mode==='timeout') return new Promise((_,reject)=>opts.signal.addEventListener('abort',()=>reject(new Error())));
      const {sources}=JSON.parse(JSON.parse(opts.body).messages[1].content);
      const content=JSON.stringify({items:[{topic:'其他要点',id:mode==='wrong' ? 'wrong' : sources[0].id,
        n:mode==='bad' ? 42 : 0,text:'不能采用自编答案'}]});
      return Response.json({choices:[{message:{content}}]});
    }});
  const handler=createMaterialsHandler({books});
  const post=(action,body,headers={})=>call(handler,cookie,{method:'POST',query:{action},body,headers});
  for (const action of ['books','book-search','book-answer','book-part','book-check','book-catalog']) {
    const blocked=await call(handler,'',{method:action==='books' ? 'GET' : 'POST',query:{action},body:{}});
    assert.equal(blocked.code,401);
    assert.match(blocked.headers['cache-control'],/no-store/);
    assert.match(blocked.headers['x-robots-tag'],/noindex/);
  }
  assert.equal((await post('book-search',{question:'星球'},{origin:'https://other.test'})).code,403);
  assert.equal((await post('book-search',{question:'星球'},{'x-hajimi-admin':''})).code,403);
  const stream={question:'星球',confirmAI:true,stream:true};
  assert.equal((await call(handler,'',{method:'POST',query:{action:'book-answer'},body:stream})).code,401);
  assert.equal((await post('book-answer',stream,{origin:'https://other.test'})).code,403);
  for (const filters of [{bookIds:['bad']},{chapter:'甲'.repeat(161)},{bookId:'0123456789abcdef',bookIds:['1111111111111111']}]) {
    assert.equal((await post('book-search',{question:'星球',...filters})).code,400);
  }
  assert.equal(backend.calls.length,0);
  const init=await call(handler,cookie,{query:{action:'books'}});
  assert.equal(init.body.books.length,0);
  assert.equal(Buffer.from(init.body.preferences,'base64').length,32);
  assert.notEqual(init.body.preferences,env.HAJIMI_SESSION_SECRET);
  assert.notEqual((await books.list('other-user')).preferences,init.body.preferences);
  assert.match(init.headers['cache-control'],/private, no-store/);
  const binary={'content-type':'application/octet-stream'};
  assert.equal((await post('book-part',Buffer.from('not gzip'),binary)).code,400);
  assert.equal((await post('book-part',Buffer.alloc(CHUNK_SIZE+1),binary)).code,413);
  const id='0123456789abcdef';
  const text='星球有纸做的环。';
  const receipts={};
  async function put(value) {
    const {body,code}=await post('book-part',gzipSync(JSON.stringify(value)),binary);
    assert.equal(code,201);
    receipts[body.hash]=body.signature;
    return body.hash;
  }
  const parts=[await put([{id:id+'-123',section:['星图'],start:1,end:1,pageKind:'marked',kind:'text',text}])];
  const shards=Array(SHARDS).fill(await put([id,{'星球':[1]}]));
  const catalog={schema:1,books:[{id,title:'纸环',volume:'甲',pages:1,count:1,parts}],shards};
  const writes=backend.calls.filter(([kind])=>kind==='put').length;
  const absent='f'.repeat(64);
  const recovered=await post('book-check',{hashes:[parts[0],absent,shards[0]]});
  assert.equal(recovered.code,200);
  assert.deepEqual(recovered.body,{receipts,missing:[absent]});
  assert.equal(backend.calls.filter(([kind])=>kind==='put').length,writes);
  const commit={catalog,revision:init.body.revision,receipts:recovered.body.receipts};
  assert.equal((await post('book-catalog',{...commit,receipts:{}})).code,409);
  assert.equal((await post('book-catalog',commit)).code,201);
  assert.equal((await post('book-catalog',commit)).code,409);
  assert.ok(backend.calls.every(([,path,options])=>path.startsWith('personal-books/v1/') && options.access==='private'));
  const body={question:'星球',confirmAI:true};
  const result=await post('book-search',body);
  assert.equal(result.body.rows[0].text,text);
  assert.match(result.headers['cache-control'],/private, no-store/);
  assert.equal((await post('book-answer',{question:'云海'})).body.message,'所查书籍未提及');
  assert.equal((await post('book-answer',{...stream,question:'云海'})).body.message,'所查书籍未提及');
  assert.equal((await post('book-answer',{...stream,confirmAI:false})).code,400);
  assert.equal((await post('book-answer',{question:'星球'})).code,400);
  assert.equal(calls,0);
  const answer=await post('book-answer',body);
  assert.equal(answer.body.items[0].text,text);
  assert.equal(answer.body.items[0].id,result.body.rows[0].id);
  for (mode of ['wrong','bad','timeout']) {
    const failed=await post('book-answer',body);
    assert.equal(failed.code,mode==='timeout' ? 504 : 502);
    assert.ok(!failed.body.items);
  }
});

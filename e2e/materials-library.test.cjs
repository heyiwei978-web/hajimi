const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const {pathToFileURL} = require('node:url');
const {createHash, randomBytes} = require('node:crypto');
const {gunzipSync, gzipSync} = require('node:zlib');
const {test, before, after} = require('node:test');
const {chromium} = require('playwright');

const root = path.resolve(__dirname, '..');
let server, browser, base, objects, priorEnv;
let finishSelection;

// Generates a minimal valid multi-page PDF with real Type1 Helvetica text streams
// so pdfjs-dist extracts text, counts pages and renders every page onto <canvas>.
function buildSyntheticPdf(pageTexts) {
  const objs = [];
  const add = body => { objs.push(body); return objs.length; };
  const catalogId = add('');
  const pagesId = add('');
  const fontId = add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>');
  const pageIds = [];
  for (const text of pageTexts) {
    const safe = text.replace(/[()\\]/g, ch => '\\' + ch);
    const stream = 'BT /F1 18 Tf 50 720 Td (' + safe + ') Tj ET';
    const contentId = add('<< /Length ' + Buffer.byteLength(stream, 'ascii') + ' >>\nstream\n' + stream + '\nendstream');
    const pageId = add('<< /Type /Page /Parent ' + pagesId + ' 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 ' + fontId + ' 0 R >> >> /Contents ' + contentId + ' 0 R >>');
    pageIds.push(pageId);
  }
  objs[catalogId - 1] = '<< /Type /Catalog /Pages ' + pagesId + ' 0 R >>';
  objs[pagesId - 1] = '<< /Type /Pages /Kids [' + pageIds.map(id => id + ' 0 R').join(' ') + '] /Count ' + pageIds.length + ' >>';

  let out = '%PDF-1.4\n';
  const offsets = [0];
  for (let i = 0; i < objs.length; i++) {
    offsets.push(Buffer.byteLength(out, 'ascii'));
    out += (i + 1) + ' 0 obj\n' + objs[i] + '\nendobj\n';
  }
  const xrefPos = Buffer.byteLength(out, 'ascii');
  out += 'xref\n0 ' + (objs.length + 1) + '\n0000000000 65535 f \n';
  for (let i = 1; i < offsets.length; i++) {
    out += String(offsets[i]).padStart(10, '0') + ' 00000 n \n';
  }
  out += 'trailer\n<< /Size ' + (objs.length + 1) + ' /Root ' + catalogId + ' 0 R >>\nstartxref\n' + xrefPos + '\n%%EOF\n';
  return Buffer.from(out, 'ascii');
}

function contentTypeFor(file) {
  if (file.endsWith('.html')) return 'text/html; charset=utf-8';
  if (file.endsWith('.css')) return 'text/css; charset=utf-8';
  if (file.endsWith('.js') || file.endsWith('.mjs')) return 'text/javascript; charset=utf-8';
  if (file.endsWith('.json')) return 'application/json; charset=utf-8';
  return 'application/octet-stream';
}

before(async () => {
  const load = p => import(pathToFileURL(path.join(root, p)).href);
  const {createMaterialsStore} = await load('api/_materials-store.js');
  const {createMaterialsHandler} = await load('api/materials.js');
  const {sha256} = await load('api/_auth.js');
  const {BlobPreconditionFailedError} = await import('@vercel/blob');

  const keys = ['HAJIMI_ADMIN_USER', 'HAJIMI_ADMIN_PASSWORD_SHA256', 'HAJIMI_ADMIN_PASSWORD_HASH', 'HAJIMI_SESSION_SECRET', 'BLOB_READ_WRITE_TOKEN'];
  priorEnv = Object.fromEntries(keys.map(key => [key, process.env[key]]));
  keys.forEach(key => delete process.env[key]);
  Object.assign(process.env, {
    HAJIMI_ADMIN_USER: 'fixture-owner',
    HAJIMI_ADMIN_PASSWORD_SHA256: sha256('fixture-only'),
    HAJIMI_SESSION_SECRET: randomBytes(32).toString('hex')
  });

  objects = new Map();
  let serial = 0;
  const storage = {
    async get(key) {
      const o = objects.get(key);
      return o ? {statusCode: 200, blob: {etag: o.etag, contentType: o.type}, stream: new Response(o.body).body} : null;
    },
    async put(key, body, options) {
      const old = objects.get(key);
      if (old && (!options.allowOverwrite || (options.ifMatch && options.ifMatch !== old.etag))) {
        throw new BlobPreconditionFailedError();
      }
      const etag = '"' + (++serial) + '"';
      objects.set(key, {body: Buffer.isBuffer(body) ? Buffer.from(body) : String(body), type: options.contentType, etag});
      return {etag, pathname: key};
    }
  };

  const {createBookService} = await load('api/_book-service.js');
  const books = createBookService({
    storage,env:{HAJIMI_SESSION_SECRET:process.env.HAJIMI_SESSION_SECRET,NOTE_AI_API_KEY:randomBytes(20).toString('hex')},
    quota:async()=>({allowed:true}),
    fetchImpl:async (url,options)=>{
      const request=JSON.parse(options.body);
      assert.equal(request.stream,true);
      const {sources}=JSON.parse(request.messages[1].content);
      assert.doesNotMatch(options.body,/蓝色圆片|"figures"|"webp"/,'keep private figure metadata out of the AI request');
      const items=sources.map(s=>({id:s.id,n:0,topic:'其他要点'}));
      const frame=(content,finish_reason=null)=>Buffer.from('data: '+JSON.stringify({choices:[{delta:{content},finish_reason}]})+'\n\n');
      return new Response(new ReadableStream({start(controller){
        controller.enqueue(frame('{"items":['+JSON.stringify(items[0])+','));
        finishSelection=()=>{
          controller.enqueue(frame(JSON.stringify(items.slice(1)).slice(1)+'}', 'stop'));
          controller.enqueue(Buffer.from('data: [DONE]\n\n'));
          controller.close();
        };
      }}),{headers:{'Content-Type':'text/event-stream'}});
    }
  });
  const routes = {
    '/api/materials': createMaterialsHandler({store: createMaterialsStore(storage),books}),
    '/api/login': (await load('api/login.js')).default,
    '/api/session': (await load('api/session.js')).default
  };

  const config = JSON.parse(fs.readFileSync(path.join(root, 'vercel.json'), 'utf8'));
  const distRoot = path.join(root, config.outputDirectory);
  const securityHeaders = config.headers.find(rule => rule.source === '/(.*)').headers;

  server = http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url, 'http://localhost');
      if (routes[url.pathname]) {
        req.query = Object.fromEntries(url.searchParams);
        const chunks = [];
        for await (const chunk of req) chunks.push(chunk);
        const raw = Buffer.concat(chunks);
        const ct = req.headers['content-type'] || '';
        req.body = ct.startsWith('application/octet-stream') ? raw : raw.toString('utf8');
        res.status = code => { res.statusCode = code; return res; };
        res.json = body => { res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify(body)); return res; };
        return await routes[url.pathname](req, res);
      }

      const rewrite = config.rewrites.find(r => r.source === url.pathname);
      const target = rewrite ? rewrite.destination : url.pathname;
      const resolved = path.resolve(distRoot, '.' + target);
      if (!resolved.startsWith(distRoot) || !fs.existsSync(resolved) || !fs.statSync(resolved).isFile()) {
        res.writeHead(404);
        return res.end();
      }
      for (const header of securityHeaders) res.setHeader(header.key, header.value);
      res.setHeader('Content-Type', contentTypeFor(resolved));
      fs.createReadStream(resolved).pipe(res);
    } catch {
      res.writeHead(500);
      res.end();
    }
  });

  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  base = 'http://127.0.0.1:' + server.address().port;
  browser = await chromium.launch({
    headless: true,
    ...(process.env.CHROMIUM_EXECUTABLE_PATH ? {executablePath: process.env.CHROMIUM_EXECUTABLE_PATH} : {}),
    args: ['--no-sandbox', ...(process.env.CHROMIUM_SINGLE_PROCESS === '1' ? ['--no-zygote', '--single-process', '--disable-gpu', '--disable-software-rasterizer'] : [])]
  });
});

after(async () => {
  await browser?.close();
  if (server) await new Promise(resolve => server.close(resolve));
  if (priorEnv) {
    for (const [key, value] of Object.entries(priorEnv)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
});

test('personal materials library: auth gate, PDF upload/preview/flip, pinyin search, quote bookmark, hub summary and expiry cleanup', async () => {
  const context = await browser.newContext({viewport: {width: 390, height: 850}});
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', err => errors.push(err.message));
  page.on('console', msg => {
    if (msg.type() === 'error' && /Content Security Policy/i.test(msg.text())) errors.push('CSP: ' + msg.text());
  });

  try {
    // 1. Anonymous visitors are gated out and API returns 401.
    await page.goto(base + '/materials/library', {waitUntil: 'networkidle'});
    await page.locator('#mlGateActions').waitFor({state: 'visible'});
    assert.equal(await page.locator('#mlWorkspace').isVisible(), false);
    assert.equal((await context.request.get(base + '/api/materials')).status(), 401);

    // 2. Sign in as fixture admin via /api/login inside browser context.
    const loginRes = await context.request.post(base + '/api/login', {
      headers: {'Content-Type': 'application/json', 'X-Hajimi-Admin': '1'},
      data: {username: 'fixture-owner', password: 'fixture-only'}
    });
    assert.equal(loginRes.status(), 200);

    await page.goto(base + '/materials/library', {waitUntil: 'networkidle'});
    await page.locator('#mlWorkspace').waitFor({state: 'visible'});

    // 3. Upload a real multi-page synthetic PDF (local PDF.js extraction + chunk upload + commit).
    const pdfBuffer = buildSyntheticPdf([
      'Ortho VTE Guideline Page One Rivaroxaban',
      'Postop LMWH Anticoagulation Page Two Followup'
    ]);
    await page.locator('#mlOpenUpload').click();
    await page.locator('#mlPdfFile').setInputFiles({
      name: 'ortho-vte-guideline.pdf',
      mimeType: 'application/pdf',
      buffer: pdfBuffer
    });
    await page.waitForFunction(() => document.getElementById('mlInspectStatus').textContent.includes('共 2 页'));
    await page.locator('#mlUploadForm [name=title]').fill('骨科静脉血栓预防指南（合成测试）');
    await page.locator('#mlUploadForm [name=year]').fill('2025');
    await page.locator('#mlUploadForm [name=tags]').fill('抗凝 VTE');
    await page.locator('#mlUploadSubmit').click();
    await page.locator('#mlList .ml-card').first().waitFor({state: 'visible'});
    assert.equal(await page.locator('#mlList .ml-card').count(), 1);

    // 4. Add a Chinese text note to verify pinyin initials search (ggjgz -> 股骨颈骨折).
    await page.locator('#mlOpenNote').click();
    await page.locator('#mlNoteForm [name=title]').fill('股骨颈骨折查房要点');
    await page.locator('#mlNoteForm [name=body]').fill('股骨颈骨折围手术期评估与术后康复注意要点');
    await page.locator('#mlNoteSubmit').click();
    await page.waitForFunction(() => document.querySelectorAll('#mlList .ml-card').length === 2);

    // Shelf pinyin initials filter works.
    await page.locator('#mlShelfQuery').fill('ggjgz');
    assert.equal(await page.locator('#mlList .ml-card').count(), 1);
    assert.match(await page.locator('#mlList .ml-card h3').first().textContent(), /股骨颈骨折/);
    await page.locator('#mlShelfQuery').fill('');

    // 5. Cross-book full-text search finds page 2 of the PDF and opens it directly at page 2!
    await page.locator('#mlTabSearch').click();
    await page.locator('#mlCrossQuery').fill('Rivaroxaban');
    await page.locator('#mlCrossSubmit').click();
    await page.locator('#mlCrossResults .ml-hit-card').first().waitFor({state: 'visible'});
    await page.locator('#mlCrossResults .ml-hit-card button').first().click();

    // 6. Verify real PDF.js Canvas rendering and page flip (Page 1 -> Page 2).
    await page.locator('#mlPdfStage').waitFor({state: 'visible'});
    await page.waitForFunction(() => document.getElementById('mlReaderStatus').textContent.includes('第 1 / 2 页'));
    const canvasDims = await page.evaluate(() => {
      const c = document.getElementById('mlPdfCanvas');
      return {w: c.width, h: c.height};
    });
    assert.ok(canvasDims.w > 100 && canvasDims.h > 100, 'PDF canvas rendered page 1');

    await page.locator('#mlNextPage').click();
    await page.waitForFunction(() => document.getElementById('mlReaderStatus').textContent.includes('第 2 / 2 页'));
    assert.equal(await page.locator('#mlPageInput').inputValue(), '2');

    // 7. Bookmark a quote on Page 2 and verify in Quotes tab.
    await page.locator('#mlAddQuoteBtn').click();
    await page.locator('#mlQuoteForm [name=section]').fill('术后抗凝');
    await page.locator('#mlQuoteForm [name=excerpt]').fill('Postop LMWH Anticoagulation Page Two Followup');
    await page.locator('#mlQuoteForm [name=note]').fill('测试批注');
    await page.locator('#mlQuoteForm button[type=submit]').click();
    await page.locator('#mlTabQuotes').click();
    await page.locator('#mlQuoteList .ml-quote-card').first().waitFor({state: 'visible'});
    assert.match(await page.locator('#mlQuoteList .ml-quote-card').first().textContent(), /第 2 页/);

    // 8. Check zero horizontal overflow at both 390px and 1280px.
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'no overflow at 390px');
    await page.setViewportSize({width: 1280, height: 900});
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'no overflow at 1280px');

    // 9. Verify /materials workstation hub shows live summary for signed-in admin.
    await page.goto(base + '/materials', {waitUntil: 'networkidle'});
    await page.waitForFunction(() => document.querySelector('[data-materials-hub]')?.textContent.includes('已收录 2 份资料'));

    // 10. Session expiry clears private state immediately.
    await page.goto(base + '/materials/library', {waitUntil: 'networkidle'});
    await page.locator('#mlWorkspace').waitFor({state: 'visible'});
    await context.clearCookies();
    await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
    await page.locator('#mlAuthGate').waitFor({state: 'visible'});
    assert.equal(await page.locator('#mlWorkspace').isVisible(), false);
    assert.equal(await page.locator('#mlList .ml-card').count(), 0);
    assert.deepEqual(errors, []);
  } finally {
    await context.close();
  }
});

// Only one volume has an illustration. The other two keep the text-only schema.
async function addSyntheticFigure(page,tmp) {
  const webp=await page.evaluate(()=>{
    const canvas=document.createElement('canvas');
    canvas.width=640;
    canvas.height=360;
    const ctx=canvas.getContext('2d');
    ctx.fillStyle='#f5f9ff';
    ctx.fillRect(0,0,640,360);
    ctx.fillStyle='#2178bd';
    ctx.beginPath();
    ctx.arc(320,180,144,0,2*Math.PI);
    ctx.fill();
    return canvas.toDataURL('image/webp').split(',')[1];
  });
  const original=path.join(tmp,'index');
  const dir=path.join(tmp,'illustrated','index');
  fs.mkdirSync(dir,{recursive:true});
  const catalog=JSON.parse(fs.readFileSync(path.join(original,'catalog.json')));
  const book=catalog.books.find(b=>b.volume==='上卷');
  for (const name of fs.readdirSync(original)) {
    if (!name.endsWith('.gz') || name===book.parts[0]+'.gz') continue;
    fs.writeFileSync(path.join(dir,name),fs.readFileSync(path.join(original,name)));
  }
  function pack(data) {
    const bytes=gzipSync(JSON.stringify(data));
    const hash=createHash('sha256').update(bytes).digest('hex');
    fs.writeFileSync(path.join(dir,hash+'.gz'),bytes);
    return hash;
  }
  const part=pack({bookId:book.id,images:[{page:7,webp}]});
  book.figures=[part];
  const rows=JSON.parse(gunzipSync(fs.readFileSync(path.join(original,book.parts[0]+'.gz'))));
  const paragraph=rows.find(row=>row.kind==='text' && row.start===7);
  paragraph.figures=[{page:7,part,slot:0,caption:'图 7 蓝色圆片',match:'page'}];
  book.parts[0]=pack(rows);
  fs.writeFileSync(path.join(dir,'catalog.json'),JSON.stringify(catalog));
  return {dir,figureUrl:base+'/api/materials?action=book-figure&bookId='+book.id+'&part='+part+'&slot=0&page=7'};
}

async function checkFigureViewer(page) {
  const button=page.locator('#bsList button.bs-figure');
  await button.scrollIntoViewIfNeeded({timeout:5000});
  assert.equal(await page.locator('#bsList details[open]').count(),0);
  assert.match(await button.textContent(),/同页插图.*7.*蓝色圆片/);
  const thumbnail=button.locator('img');
  await thumbnail.waitFor({state:'visible',timeout:5000});
  await thumbnail.evaluate(img=>img.decode());
  assert.equal(await thumbnail.evaluate(img=>img.naturalWidth),640);
  const viewer=page.locator('dialog#bsViewer');
  await button.click();
  const image=viewer.locator('.bs-view-img');
  await image.waitFor({state:'visible',timeout:5000});
  await image.evaluate(img=>img.decode());
  assert.match(await viewer.textContent(),/蓝色圆片/);
  const before=await image.boundingBox();
  await page.locator('#bsZoomIn').click();
  await page.waitForFunction(width=>document.querySelector('.bs-view-img').getBoundingClientRect().width>width,before.width,{timeout:3000});
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'only the viewer may scroll when zoomed');
  await page.keyboard.press('Escape');
  await viewer.waitFor({state:'hidden'});
  await button.click();
  await page.locator('#bsViewerClose').click();
  await viewer.waitFor({state:'hidden'});
}

test('private book library: import, desktop and mobile search, figures, citations, filter and logout',async ()=>{
  const {build}=await import('../scripts/build-book-index.mjs');
  const tmp=fs.mkdtempSync(path.join(require('node:os').tmpdir(),'synthetic-books-'));
  const context=await browser.newContext({viewport:{width:1280,height:870}});
  const page=await context.newPage();
  const errors=[];
  page.on('pageerror',err=>errors.push(err.message));
  page.on('dialog',dialog=>dialog.accept());
  try {
    for (const [name,volume] of [['纸星实验室','上卷'],['纸星实验室','下卷'],['月亮手工课','']]) {
      const dir=path.join(tmp,'新增书籍',name+volume);
      fs.mkdirSync(dir,{recursive:true});
      fs.writeFileSync(path.join(dir,'book.json'),JSON.stringify({title:name,volume}));
      const markers=Array.from({length:7},(_,i)=>'<!-- page: '+(i+1)+' -->\n').join('');
      fs.writeFileSync(path.join(dir,'merged.md'),markers+'# 模型展示\n## 折纸星球\n'+name+volume+'用蓝色纸张做星球。');
    }
    build(tmp);
    const {dir,figureUrl}=await addSyntheticFigure(page,tmp);
    await page.goto(base+'/materials/books');
    await page.locator('#bsLogin').waitFor({state:'visible'});
    assert.equal(await page.locator('#bsDesk').isVisible(),false);
    const response=await context.request.post(base+'/api/login',{headers:{'X-Hajimi-Admin':'1'},
      data:{username:'fixture-owner',password:'fixture-only'}});
    assert.equal(response.status(),200);
    await page.goto(base+'/materials');
    await page.locator('a[href="/materials/books"]').first().click();
    const sent=[], checks=[];
    let wrote=false, rejected, resuming=false, lost, checkedLoss=false;
    page.on('request',req=>{
      if (req.url()!==base+'/api/materials?action=book-check') return;
      const {hashes}=req.postDataJSON();
      checks.push(hashes);
      if (lost && hashes.includes(lost)) checkedLoss=true;
    });
    await page.route(base+'/api/materials?action=book-part',async route=>{
      const hash=createHash('sha256').update(route.request().postDataBuffer()).digest('hex');
      sent.push(hash);
      // Reject only after a confirmed write, independent of concurrent worker order.
      if (!resuming && wrote && !rejected) {
        rejected=hash;
        return route.fulfill({status:400,json:{error:'模拟拒绝分片'}});
      }
      const response=await route.fetch();
      if (response.ok()) {
        wrote=true;
        if (resuming && !lost) {
          lost=hash;
          return route.fulfill({status:504,json:{error:'模拟写入后回执丢失'}});
        }
      }
      return route.fulfill({response});
    });
    await page.locator('#bsFiles').setInputFiles(dir);
    await page.locator('#bsImport').click();
    await page.locator('#bsProgress').filter({hasText:'未完成'}).waitFor({timeout:10000});
    await page.locator('#bsImport:enabled').waitFor({timeout:5000});
    assert.ok(rejected);
    assert.equal(new Set(sent).size,sent.length,'a 400 must not trigger a retry');
    const paused=await context.request.get(base+'/api/materials?action=books');
    assert.deepEqual((await paused.json()).books,[],'partial upload must not switch the catalog');
    resuming=true;
    await page.locator('#bsImport').click();
    await page.locator('#bsProgress').filter({hasText:'导入成功'}).waitFor({timeout:30000});
    assert.ok(lost && checkedLoss,'recover a lost receipt by checking the written part');
    assert.ok(checks.every(batch=>batch.length>0 && batch.length<=8));
    const expected=fs.readdirSync(dir).filter(name=>name.endsWith('.gz')).map(name=>name.slice(0,-3));
    assert.deepEqual(sent.sort(),[...expected,rejected].sort(),'only the rejected part may be uploaded twice');
    // 模拟恢复仅含目录和文字的备份，按需补回缺失的插图包。
    const hash=new URL(figureUrl).searchParams.get('part');
    const key='personal-books/v1/figures/'+hash+'.gz';
    assert.ok(objects.delete(key));
    assert.equal(objects.has('personal-books/v1/'+hash+'.gz'),false);
    const previous=sent.length;
    await page.locator('#bsFiles').setInputFiles(dir);
    await page.locator('#bsRecheck').check();
    await page.locator('#bsImport').click();
    await page.locator('#bsProgress').filter({hasText:'上传确认 1 个。'}).waitFor({timeout:10000});
    assert.deepEqual(sent.slice(previous),[hash]);
    assert.ok(objects.has(key));
    await page.locator('#bsManage summary').click();
    for (const width of [1280,390]) {
      await page.setViewportSize({width,height:844});
      await page.locator('#bsReset').click();
      await page.locator('#bsQuestion').fill('折纸星球');
      await page.locator('#bsList summary').first().waitFor({state:'visible',timeout:5000});
      assert.equal(await page.locator('#bsList summary').count(),3);
      assert.equal(await page.locator('.bs-group').count(),2);
      assert.ok(await page.locator('.bs-excerpt mark').count()>=3);
      await checkFigureViewer(page);
      await page.locator('#bsAI').click();
      try {
        await page.locator('.bs-cite').first().waitFor({state:'visible',timeout:5000});
        assert.equal(await page.locator('.bs-cite').count(),1);
        assert.match(await page.locator('#bsAnswerTitle').textContent(),/正在逐条/);
      } finally { finishSelection?.(); }
      await page.locator('#bsAnswerTitle').filter({hasText:'原文摘录'}).waitFor({timeout:5000});
      assert.equal(await page.locator('.bs-cite').count(),3);
      assert.match(await page.locator('.bs-cite').first().textContent(),/标记页 7/);
      await page.locator('.bs-cite').last().click();
      await page.locator('#bsList details[open] .bs-copy').filter({hasText:'蓝色纸张'}).waitFor();
      assert.equal(page.url(),base+'/materials/books');
      await page.locator('#bsSize').selectOption('22');
      assert.equal(await page.locator('details[open] .bs-copy').evaluate(e=>getComputedStyle(e).fontSize),'22px');
      assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
      assert.equal(await page.evaluate(()=>[location.href,JSON.stringify(localStorage),JSON.stringify(sessionStorage)].join('').includes('星球')),false);
      await page.locator('#bsBook').selectOption('纸星实验室');
      await page.locator('#bsSubmit').click();
      await page.locator('#bsList summary').nth(1).waitFor();
      assert.equal(await page.locator('#bsList summary').count(),2);
      await page.locator('#bsVolume').selectOption({label:'上卷'});
      await page.locator('#bsChapter').fill('模型');
      await page.locator('#bsSubmit').click();
      await page.locator('#bsList summary').first().waitFor({state:'visible'});
      assert.equal(await page.locator('#bsList summary').count(),1);
      assert.match(await page.locator('#bsList summary').textContent(),/上卷/);
      await page.locator('#bsChapter').fill('拼图');
      await page.locator('#bsSubmit').click();
      await page.locator('#bsAnswer').filter({hasText:'换一种说法'}).waitFor();
      await page.locator('#bsChapter').fill('模型');
      await page.locator('#bsQuestion').fill('泡泡机');
      await page.locator('#bsSubmit').click();
      await page.locator('#bsAnswer').filter({hasText:'所查书籍未提及'}).waitFor();
      assert.equal(await page.locator('#bsAI').isVisible(),false);
      await page.reload();
      await page.locator('#bsRecent button').filter({hasText:'泡泡机'}).waitFor({timeout:5000});
      assert.equal(await page.locator('#bsBook').inputValue(),'纸星实验室');
      assert.equal(await page.locator('#bsVolume option:checked').textContent(),'上卷');
      assert.equal(await page.locator('#bsChapter').inputValue(),'模型');
      assert.equal(await page.locator('#bsSize').inputValue(),'22');
      await page.locator('#bsRecent button').filter({hasText:'折纸星球'}).click();
      await page.locator('#bsAnswer').filter({hasText:'取消筛选'}).waitFor();
      const sibling=await context.newPage();
      await sibling.goto(base+'/materials/books');
      await sibling.locator('#bsRecent button').first().waitFor();
      await page.locator('#bsClear').click();
      await sibling.locator('#bsHistory').waitFor({state:'hidden'});
      await sibling.close();
      await page.reload();
      await page.locator('#bsDesk').waitFor({state:'visible'});
      assert.equal(await page.locator('#bsRecent button').count(),0);
    }
    // Opening while the thumbnail is loading must reuse its pending image.
    const {promise:pending,resolve:release}=Promise.withResolvers();
    const isFigure=url=>url.searchParams.get('action')==='book-figure';
    let requests=0, responseReady;
    await page.route(isFigure,async route=>{requests++; await pending; await route.continue();});
    try {
      await page.locator('#bsReset').click();
      const card=page.locator('#bsList button.bs-figure');
      await Promise.all([
        page.waitForRequest(req=>isFigure(new URL(req.url())),{timeout:5000}),
        page.locator('#bsQuestion').fill('折纸星球').then(()=>card.scrollIntoViewIfNeeded({timeout:5000}))
      ]);
      await card.click();
      await page.locator('#bsViewer').waitFor({state:'visible'});
      responseReady=page.waitForResponse(r=>isFigure(new URL(r.url())));
    } finally { release(); }
    const picture=await responseReady;
    assert.equal(picture.status(),200);
    assert.match(picture.headers()['cache-control'],/no-store/);
    assert.match(picture.headers()['content-type'],/^image\/webp/);
    const full=page.locator('#bsViewer .bs-view-img');
    await full.waitFor({state:'visible',timeout:5000});
    await full.evaluate(img=>img.decode());
    assert.equal(requests,1,'the viewer and thumbnail must share a single request');
    const temporary=await full.getAttribute('src');
    assert.match(temporary,/^blob:/);
    await context.clearCookies();
    await page.evaluate(()=>document.dispatchEvent(new Event('visibilitychange')));
    await page.locator('#bsGate').waitFor({state:'visible'});
    assert.equal(await page.locator('#bsViewer').isVisible(),false);
    assert.equal(await page.locator('#bsList img, #bsViewer img[src^="blob:"]').count(),0);
    assert.doesNotMatch(await page.locator('#bsViewer').textContent(),/蓝色圆片/);
    assert.equal(await page.evaluate(async url=>{
      const image=new Image();
      image.src=url;
      return image.decode().then(()=>true,()=>false);
    },temporary),false,'the local image URL must be revoked on logout');
    assert.equal((await context.request.get(figureUrl)).status(),401,'a previously viewed image still requires a session');
    assert.equal(await page.locator('#bsBook option').count(),0);
    assert.equal(await page.locator('#bsVolume option').count(),0);
    assert.equal(await page.locator('#bsChapter').inputValue(),'');
    assert.equal(await page.locator('#bsQuestion').inputValue(),'');
    assert.deepEqual(errors,[]);
  } finally {
    await context.close();
    fs.rmSync(tmp,{recursive:true,force:true});
  }
});

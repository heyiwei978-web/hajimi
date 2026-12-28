const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const os = require('node:os');
const {pathToFileURL} = require('node:url');
const {test, before, after} = require('node:test');
const {chromium} = require('playwright');
const root = path.resolve(__dirname, '..');
let server, browser, base;

// The supplement pickers are folded above the record; open them before choosing.
async function openSupplements(page){
  const fold=page.locator('#supplementPickersFold');
  if(!(await fold.evaluate(el=>el.open)))await fold.locator(':scope > summary').click();
}

const config = JSON.parse(fs.readFileSync(path.join(root, 'vercel.json')));

async function serveSite(publicRoot) {
  const site = http.createServer((req, res) => {
    const pathname = new URL(req.url, 'http://localhost').pathname;
    const rewrite = config.rewrites.find(rule => rule.source.endsWith(':path*')
      ? pathname.startsWith(rule.source.slice(0, -':path*'.length)) : pathname === rule.source);
    const direct=pathname==='/'?'/index.html':/^\/anatomy\/?$/.test(pathname)?'/anatomy/index.html':pathname;
    // Match Vercel's filesystem precedence so the homepage cannot silently
    // fall back to the much heavier clinical entry point after deployment.
    const publicFile=/^\/(?:assets\/|anatomy\/)?[a-zA-Z0-9_-]+\.(?:html|js|css|json|jpg|webp|bin\.gz|glb(?:\.pack\.gz|\.gz)?)$/;
    const directFile=publicFile.test(direct)&&fs.existsSync(path.join(publicRoot,direct.slice(1)));
    const target = directFile?direct:rewrite?.destination || pathname;
    if (!publicFile.test(target)) {res.writeHead(404);res.end();return;}
    const file = path.join(publicRoot, target.slice(1));
    if (!fs.existsSync(file)) {res.writeHead(404);res.end();return;}
    for (const header of config.headers.find(rule=>rule.source==='/(.*)')?.headers || []) res.setHeader(header.key,header.value);
    const type = target.endsWith('.css') ? 'text/css' : target.endsWith('.js') ? 'application/javascript' : target.endsWith('.json')?'application/json':'text/html';
    const binary = {'.jpg':'image/jpeg', '.webp':'image/webp', '.glb':'model/gltf-binary', '.gz':'application/gzip'};
    res.setHeader('Content-Type', binary[path.extname(target)] || type+'; charset=utf-8');
    fs.createReadStream(file).pipe(res);
  });
  await new Promise(resolve=>site.listen(0,'127.0.0.1',resolve));
  return site;
}

const siteOrigin = site => 'http://127.0.0.1:'+site.address().port;
before(async () => {
  server = await serveSite(path.join(root,config.outputDirectory));
  base = siteOrigin(server);
  browser = await chromium.launch({headless:true,
    ...(process.env.CHROMIUM_EXECUTABLE_PATH ? {executablePath:process.env.CHROMIUM_EXECUTABLE_PATH} : {}),
    args:['--no-sandbox']});
});
after(async()=>{await browser?.close();if(server)await new Promise(resolve=>server.close(resolve));});

async function pageFor(width=1440, options={}) {
  const context = await browser.newContext({viewport:{width,height:900},reducedMotion:'reduce',...options});
  // Anonymous/read-only content fixtures keep these UI tests independent of private storage.
  // API authorization is exercised by test/security.test.js, rather than this static server.
  await context.route('**/api/session',route=>route.fulfill({json:{authenticated:false,user:null}}));
  await context.route('**/api/content',route=>route.fulfill({json:{version:1,revision:'fixture-v1',templateOverrides:{},cases:[]}}));
  const page = await context.newPage();
  const errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  // vercel.json 的 CSP 已加到每个响应上：被拦下的内联样式、脚本等只出现在控制台，这里一并当作页面错误。
  page.on('console',message=>{if(message.type()==='error'&&/Content Security Policy/i.test(message.text()))errors.push('CSP: '+message.text());});
  return {page, context, errors};
}
async function mockNote(page, handler, classify=()=>({route:'separate'})) {
  return page.route('**/api/note-generate', route => {
    if (route.request().method()==='GET') return route.fulfill({json:{defaultModel:'fixture-default',models:[{id:'deepseek-flash',name:'DeepSeek Flash'},{id:'deepseek-v4-pro',name:'DeepSeek Pro'}]}});
    const body=route.request().postDataJSON();
    return body.action==='classify' ? route.fulfill({json:classify(body)}) : handler(route,body);
  });
}
// Merged chapters hold several records; a "document" is a standalone chapter or one record inside a merged chapter.
const DOCS='#caseWorkspace .case-file-reader > .record-book-section:not(.record-book-merged), #caseWorkspace .record-merged-part';
const DOC_COPY=/^(复制本章节|复制这一份)$/;
const docTitles=page=>page.locator(DOCS).evaluateAll(items=>items.map(item=>item.querySelector('h3,h4').textContent));
const docBodies=page=>page.locator(DOCS).evaluateAll(items=>items.map(item=>item.querySelector('.record-book-body').textContent));
async function settle(page) {await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));}
async function openRecordDirectory(page){
  const panel=page.locator('#caseDirectoryPanel');
  if(await panel.count()&&!await panel.evaluate(element=>element.open))await page.locator('#caseDirectorySummary').click();
}
async function closeRecordDirectory(page){
  const summary=page.locator('#caseDirectorySummary');
  if(await summary.isVisible()&&await page.locator('#caseDirectoryPanel').evaluate(element=>element.open))await summary.click();
}

async function openNoteInputs(page, legacy=false) {
  for (const selector of legacy ? ['#noteSharedInputs','#noteLegacyTools'] : ['#noteSharedInputs']) {
    const fold=page.locator(selector);
    if (!await fold.evaluate(element=>element.open)) await fold.locator(':scope > summary').click();
  }
}

async function openNoteFrameSection(page, index) {
  const toggle=page.locator('#noteFrameDirectory button[aria-expanded]').nth(index);
  if (await toggle.getAttribute('aria-expanded')==='false') await toggle.click();
}

test('paused site serves a notice for old template links without publishing the library',async t=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'hajimi-paused-'));
  const {buildHome,buildSite}=await import('../scripts/build-home.mjs');
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  const source=fs.readFileSync(path.join(root,'index.html'),'utf8');
  buildSite(pathToFileURL(dir+'/'),buildHome(source));
  assert.ok(fs.readdirSync(dir).every(name=>!(/^(records-|catalog-|library-manifest-|app-runtime-|department-runtime-|note-cases[.]json|workstation-cases[.]js)/.test(name))));
  const site=await serveSite(dir);
  t.after(()=>new Promise(resolve=>site.close(resolve)));
  const origin=siteOrigin(site);
  for(const width of [390,1280]){
    const {context,page,errors}=await pageFor(width);
    try{
      const fetched=[];
      page.on('request',request=>fetched.push(new URL(request.url()).pathname));
      await mockNote(page,route=>route.fulfill({json:{label:'首程',text:'虚构示例'}}));
      for(const route of ['/bl','/bl/guke/TKA?case=old#record-0','/library.html']){
        await page.goto(origin+route);
        await page.getByRole('heading',{name:'病历模板暂时下架'}).waitFor();
        assert.equal(await page.locator('#libraryShell').count(),0);
      }
      const routes=[
        ['/'],['/clinical'],['/personal'],['/duty'],['/tools'],['/admin'],
        ['/pathway?p=tha','#dynamicPathway .pathway-title-card'],
        ['/classification/guke/femoral-neck','.class-more'],
        ['/search?q=完全无匹配的词','.site-search-empty'],
        ['/search?q=房颤','section[aria-labelledby="site-search-ecg"] .site-search-hit'],
        ['/note','#noteSharedInputs']
      ];
      for(const [route,ready] of routes){
        await page.goto(origin+route);
        if(ready) await page.locator(ready).first().waitFor({state:'visible'});
        assert.equal(await page.locator('a[href="/bl"],a[href^="/bl/"],a[href^="/bl?"]').count(),0,route);
        assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),route);
      }
      await openNoteInputs(page,true);
      assert.equal(await page.locator('#noteTemplateReference').isVisible(),false);
      assert.equal(await page.locator('[data-type="caseChapter"]').count(),0);
      await page.locator('[name=complaint]').fill('虚构患者右髋部疼痛三小时');
      await page.locator('[name=diagnosis]').fill('虚构教学诊断');
      await page.locator('[data-type=first]').click();
      await page.locator('#noteResult').waitFor({state:'visible'});
      assert.equal(await page.locator('#noteOutput').inputValue(),'虚构示例');
      assert.equal(fetched.includes('/note-cases.json'),false);
      assert.deepEqual(errors,[]);
    }finally{await context.close();}
  }
});

test('note draft preserves edited output and manual selection, and reports copy failure',async()=>{
  for(const width of [390,1280]){
    const {page,context,errors}=await pageFor(width);
    try{
      let requests=0;
      await mockNote(page,route=>{requests++;return route.fulfill({json:{label:'示例草稿',text:'虚构示例'}});});
      await page.goto(base+'/note',{waitUntil:'networkidle'});
      await openNoteInputs(page,true);
      await page.locator('#notePreset').selectOption('1');
      const complaint=await page.locator('[name=complaint]').inputValue();
      await page.locator('#notePreset').selectOption('');
      assert.equal(await page.locator('[name=complaint]').inputValue(),complaint);
      await page.locator('[data-type=spec]').click();
      await page.locator('#noteResult').waitFor({state:'visible'});
      await page.locator('#noteOutput').fill('已编辑的示例');
      await page.locator('[data-type=first]').click();
      await page.waitForFunction(()=>document.querySelector('#noteDocumentList').children.length===2);
      await page.locator('#noteDocumentList button').filter({hasText:'专科检查'}).click();
      page.once('dialog',dialog=>dialog.dismiss());
      await page.locator('[data-type=spec]').click();
      assert.equal(requests,2);
      assert.equal(await page.locator('#noteOutput').inputValue(),'已编辑的示例');
      await page.evaluate(()=>{Object.defineProperty(navigator,'clipboard',{value:{writeText:()=>Promise.reject(new Error('denied'))}});document.execCommand=()=>false;});
      await page.locator('#noteCopy').click();
      assert.match(await page.locator('#noteStatus').innerText(),/复制失败/);
      assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
      assert.deepEqual(errors,[]);
    }finally{await context.close();}
  }
});

test('note page warns about third-party AI and blocks common identifiers before sending',async()=>{
  for(const width of [390,1280]){
    const {page,context,errors}=await pageFor(width);
    try{
      let requests=0;
      await mockNote(page,route=>{requests++;return route.fulfill({json:{label:'示例',text:'虚构示例'}});});
      await page.goto(base+'/note',{waitUntil:'networkidle'});
      await openNoteInputs(page,true);
      assert.match(await page.locator('.note-privacy').innerText(),/第三方 AI 服务/);
      assert.match(await page.locator('.note-privacy').innerText(),/具体日期、医院名称和地址/);
      await page.locator('[name=complaint]').fill('虚构病例：摔伤致右髋疼痛3小时');
      await page.locator('[name=diagnosis]').fill('右股骨颈骨折');
      for(const [value,reason] of [
        ['张三，男，65岁，右膝痛3年',/患者姓名/],
        ['李四 男 65岁',/患者姓名/],
        ['王小明于2026-11-01入住XX市人民医院骨科',/医院名称/],
        ['住 上海市徐汇区XX路1号',/地址/],
        ['于XX市人民医院就诊',/医院名称/]
      ]){
        await page.locator('[name=history]').fill(value);
        await page.locator('[data-type=spec]').click();
        assert.match(await page.locator('#noteStatus').innerText(),reason);
        assert.equal(requests,0,value);
      }
      await page.locator('[name=history]').fill('患者，男，65岁，住院3天后行手术。');
      await page.locator('[data-type=spec]').click();
      await page.locator('#noteResult').waitFor({state:'visible'});
      assert.equal(requests,1);
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'no horizontal page scroll');
      assert.deepEqual(errors,[]);
    }finally{await context.close();}
  }
});

test('note page exposes published cases and generates daily notes without sending case bodies',async()=>{
  for(const width of [390,1280]){
    const {page,context,errors}=await pageFor(width);
    try{
      let sent;
      await mockNote(page,route=>{sent=route.request().postDataJSON();return route.fulfill({json:{label:'术后病程记录',text:'虚构示例草稿'}});},
        body=>body.type==='caseChapter'&&body.candidates.length?{route:'template',candidateId:body.candidates[0].id}:{route:'separate'});
      await page.goto(base+'/note',{waitUntil:'networkidle'});
      await openNoteInputs(page,true);
      const catalog=await (await page.request.get(base+'/note-cases.json')).json();
      assert.equal(await page.locator('#noteCase option').count(),catalog.length+1);
      const manifestFile=fs.readdirSync(path.join(root,'dist')).find(name=>/^library-manifest-.*\.js$/.test(name));
      const manifestText=fs.readFileSync(path.join(root,'dist',manifestFile),'utf8');
      const manifest=JSON.parse(manifestText.slice(manifestText.indexOf('=')+1,-1));
      assert.deepEqual(catalog.map(item=>item.id),manifest.caseTemplates.items.map(item=>item.caseId));
      assert.deepEqual(new Set(catalog.map(item=>item.department)),new Set(['骨科','普外科','肾内科','妇科']));
      const index=catalog.findIndex(item=>item.department==='普外科');
      await page.locator('#noteCase').selectOption(String(index));
      assert.equal(await page.locator('[name=department]').inputValue(),'普外科');
      const chapterIndex=catalog[index].chapters.findIndex(item=>item.hasBody);
      await page.locator('#noteChapter').selectOption(String(chapterIndex));
      await page.locator('#noteReferenceWrap').waitFor({state:'visible'});
      const reference=await page.locator('#noteReference').inputValue();
      assert(reference.length>0);
      await page.locator('[name=complaint]').fill('虚构主诉');
      await page.locator('[name=diagnosis]').fill('虚构诊断');
      await page.locator('[name=operation]').fill('虚构手术');
      await page.locator('[data-type=postDaily]').click();
      assert.match(await page.locator('#noteStatus').innerText(),/病程天数/);
      await page.locator('[name=day]').fill('2');
      await page.locator('[name=daily]').fill('虚构当日情况');
      await page.locator('[data-type=postDaily]').click();
      await page.locator('#noteResult').waitFor({state:'visible'});
      assert.equal(sent.type,'postDaily');assert.equal(sent.department,'普外科');
      assert.equal(sent.day,'2');assert.equal(sent.daily,'虚构当日情况');
      assert.equal(sent.caseReference,'');
      assert(!JSON.stringify(sent).includes(reference));
      await page.locator('[name=referenceText]').fill('虚构参考格式');
      await page.locator('[name=operation]').fill('');
      await page.locator('[data-type=caseChapter]').click();
      await page.waitForFunction(()=>document.querySelector('#noteStatus').textContent.includes('已生成'));
      assert.equal(sent.type,'caseChapter');assert.equal(sent.referenceText,'虚构参考格式');
      assert.equal(sent.chapterTitle,catalog[index].chapters[chapterIndex].title);
      assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
      assert.deepEqual(errors,[]);
    }finally{await context.close();}
  }
});

test('note matches standard templates and keeps per-document routing when special cases are generated separately',async()=>{
  const {validateInput}=await import('../api/note-generate.js');
  for(const width of [390,1280]){
    const {page,context,errors}=await pageFor(width);
    try{
      const sent=[], decisions=[];
      await mockNote(page,(route,body)=>{sent.push(body);return route.fulfill({json:{text:'虚构教学文书正文'}});},body=>{
        decisions.push(body);
        const candidate=body.candidates.find(item=>item.caseTitle==='股骨转子间骨折');
        return body.extra?{route:'separate'}:{route:'template',candidateId:candidate.id};
      });
      await page.goto(base+'/note',{waitUntil:'networkidle'});
      await openNoteInputs(page,true);
      await page.locator('[name=complaint]').fill('虚构示例：摔伤后髋部疼痛');
      await page.locator('[name=diagnosis]').fill('右股骨转子间骨折');
      await page.locator('[data-type=first]').click();
      await page.locator('#noteResult').waitFor({state:'visible'});
      assert.match(await page.locator('#noteRoute').innerText(),/已参考常规模板：股骨转子间骨折/);
      assert.match(decisions[0].candidates.find(item=>item.caseTitle==='股骨转子间骨折').operation,/髓内钉/);
      assert.equal(sent[0].caseReference,'股骨转子间骨折');
      assert.equal(sent[0].chapterTitle,'首次病程记录');
      assert(sent[0].referenceText.length>0);
      assert.doesNotMatch(sent[0].referenceText,/姓名|住院号|床号/);
      assert.equal(validateInput(sent[0]).error,undefined,'automatically selected excerpt must pass server identity validation');
      await page.locator('[name=extra]').fill('虚构示例：出现特殊情况');
      await page.locator('[name=referenceText]').fill('手动参考片段');
      await page.locator('[data-type=spec]').click();
      await page.waitForFunction(()=>document.querySelector('#noteDocumentList').children.length===2);
      assert.match(decisions[1].candidates.find(item=>item.caseTitle==='股骨转子间骨折').chapterTitle,/专科检查片段/);
      assert.equal(sent[1].referenceText,'');
      assert.equal(sent[1].caseReference,'');
      assert.match(await page.locator('#noteRoute').innerText(),/未使用手动参考片段/);
      await page.locator('#noteDocumentList button').filter({hasText:'首次病程记录'}).click();
      assert.match(await page.locator('#noteRoute').innerText(),/已参考常规模板/);
      await page.reload({waitUntil:'networkidle'});
      await openNoteInputs(page,true);
      assert.match(await page.locator('#noteRoute').innerText(),/已参考常规模板/);
      await page.locator('#noteDocumentList button').filter({hasText:'专科检查'}).click();
      assert.match(await page.locator('#noteRoute').innerText(),/单独生成/);
      assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
      assert.deepEqual(errors,[]);
    }finally{await context.close();}
  }
});

test('note classification failures pause the batch and preserve the existing document for resume',async()=>{
  const {page,context,errors}=await pageFor(390);
  try{
    let fail=false, generated=0;
    await page.route('**/api/note-generate',route=>{
      const body=route.request().postDataJSON();
      if(body.action==='classify')return fail?route.fulfill({status:429,json:{error:'识别请求过于频繁'}}):route.fulfill({json:{route:'separate'}});
      generated++;return route.fulfill({json:{text:'虚构教学文书正文'}});
    });
    await page.goto(base+'/note',{waitUntil:'networkidle'});
    await openNoteInputs(page,true);
    await page.locator('#notePreset').selectOption('0');
    await page.locator('[data-type=spec]').click();
    await page.locator('#noteResult').waitFor({state:'visible'});
    await page.locator('#noteOutput').fill('已核对的旧文书');
    fail=true;
    await page.locator('#noteGenerateSet').click();
    await page.waitForFunction(()=>document.querySelector('#noteStatus').textContent.includes('本套已暂停'));
    assert.equal(generated,1);
    assert.equal(await page.locator('#noteOutput').inputValue(),'已核对的旧文书');
    assert.match(await page.locator('#noteResume').innerText(),/4 份/);
    fail=false;
    await page.locator('#noteResume').click();
    await page.waitForFunction(()=>document.querySelector('#noteDocumentList').children.length===5&&document.querySelector('#noteForm').getAttribute('aria-busy')==='false');
    assert.equal(generated,5);
    await page.locator('#noteDocumentList button').filter({hasText:'专科检查'}).click();
    assert.equal(await page.locator('#noteOutput').inputValue(),'已核对的旧文书');
    assert.deepEqual(errors,[]);
  }finally{await context.close();}
});

test('note template loading timeout keeps the previous document and restores controls',async()=>{
  const {page,context,errors}=await pageFor(390);
  try{
    let match=false, generated=0,release,seen;
    const requestSeen=new Promise(resolve=>{seen=resolve;});
    const held=new Promise(resolve=>{release=resolve;});
    await mockNote(page,(route)=>{generated++;return route.fulfill({json:{text:'已有虚构正文'}});},body=>{
      const candidate=body.candidates.find(item=>item.caseTitle==='股骨转子间骨折');
      return match?{route:'template',candidateId:candidate.id}:{route:'separate'};
    });
    await page.goto(base+'/note',{waitUntil:'networkidle'});
    await openNoteInputs(page,true);
    await page.locator('[name=complaint]').fill('虚构示例：摔伤后髋部疼痛');
    await page.locator('[name=diagnosis]').fill('右股骨转子间骨折');
    await page.locator('[data-type=first]').click();
    await page.locator('#noteResult').waitFor({state:'visible'});
    await page.locator('#noteOutput').fill('已编辑的旧文书');
    await page.clock.install();
    await page.route('**/records-*.json',async route=>{seen();await held;await route.abort().catch(()=>{});});
    match=true;
    await page.locator('[data-type=spec]').click();
    await requestSeen;
    await page.clock.fastForward(66000);
    await page.waitForFunction(()=>document.querySelector('#noteStatus').textContent.includes('模板加载超时'));
    release();
    assert.equal(generated,1);
    assert.equal(await page.locator('#noteOutput').inputValue(),'已编辑的旧文书');
    assert(await page.locator('[name=diagnosis]').isEnabled());
    assert.deepEqual(errors,[]);
  }finally{await context.close();}
});

test('note edits and reference selection survive reload; copying pastes only the full edited body',async()=>{
  for(const width of [390,1280]){
    const {page,context,errors}=await pageFor(width);
    try{
      await context.grantPermissions(['clipboard-read','clipboard-write']);
      await mockNote(page,route=>route.fulfill({json:{label:'首次病程记录',text:'虚构教学病历正文'}}));
      await page.goto(base+'/note',{waitUntil:'networkidle'});
      await openNoteInputs(page,true);
      const catalog=await (await page.request.get(base+'/note-cases.json')).json();
      const caseIndex=catalog.findIndex(item=>item.chapters.some(chapter=>chapter.hasBody));
      await page.locator('#noteCase').selectOption(String(caseIndex));
      const chapterIndex=catalog[caseIndex].chapters.findIndex(item=>item.hasBody);
      await page.locator('#noteChapter').selectOption(String(chapterIndex));
      await page.locator('#noteReferenceWrap').waitFor({state:'visible'});
      await page.locator('[name=complaint]').fill('虚构测试：摔伤致右髋部疼痛3小时');
      await page.locator('[name=diagnosis]').fill('右股骨颈骨折');
      await page.locator('[name=referenceText]').fill('仅供测试的参考片段');
      await page.locator('[data-type=first]').click();
      await page.locator('#noteResult').waitFor({state:'visible'});
      const edited='首次病程记录（虚构测试）\n\n一、病例特点\n摔伤致右髋部疼痛3小时，右股骨颈骨折。Hb 108 g/L，CRP > 10 mg/L，足趾活动存在。\n\n二、拟诊讨论\n结合受伤经过、局部体征与影像分析。\n\n三、诊疗计划\n1. 根据评估完善检查。\n2. 右下肢暂不负重。\n\n医师签名：';
      await page.locator('#noteOutput').fill(edited);
      await page.reload({waitUntil:'networkidle'});
      await openNoteInputs(page,true);
      assert.equal(await page.locator('#noteOutput').inputValue(),edited);
      assert.equal(await page.locator('#noteCase').inputValue(),String(caseIndex));
      assert.equal(await page.locator('#noteChapter').inputValue(),String(chapterIndex));
      assert.equal(await page.locator('[name=referenceText]').inputValue(),'仅供测试的参考片段');
      assert.equal(await page.locator('[name=diagnosis]').inputValue(),'右股骨颈骨折');
      await page.locator('#noteCopy').click();
      assert.equal(await page.evaluate(()=>navigator.clipboard.readText()),edited);
      // 使用真正的剪贴板粘贴到独立 textarea，核对编号、符号和所有换行。
      await page.evaluate(()=>{const editor=document.createElement('textarea');editor.id='testTextEditor';editor.setAttribute('aria-label','测试文本编辑器');document.body.append(editor);});
      await page.locator('#testTextEditor').focus();
      await page.keyboard.press('Control+V');
      assert.equal(await page.locator('#testTextEditor').inputValue(),edited);
      assert.doesNotMatch(await page.locator('#testTextEditor').inputValue(),/医学审核提醒|本文为.*草稿/);
      await page.locator('#testTextEditor').evaluate(element=>element.remove());
      assert(await page.locator('#noteReview').isVisible());
      assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
      if(process.env.NOTE_EVIDENCE_DIR){
        fs.mkdirSync(process.env.NOTE_EVIDENCE_DIR,{recursive:true});
        // 给整张结果卡留足高度，避免长卡截图时被吸顶导航遮挡。
        await page.setViewportSize({width,height:1200});
        await page.locator('#noteResult').evaluate(element=>element.scrollIntoView({block:'start'}));
        await settle(page);
        await page.locator('#noteResult').screenshot({path:path.join(process.env.NOTE_EVIDENCE_DIR,'note-'+width+'.png')});
      }
      await page.locator('#noteOutput').fill('');
      await page.reload({waitUntil:'networkidle'});
      await openNoteInputs(page,true);
      assert(await page.locator('#noteResult').isHidden(),'deleting all text must not restore the previous body');
      assert.deepEqual(errors,[]);
    }finally{await context.close();}
  }
});

test('note failures preserve edited content and restore controls, including a client deadline',async()=>{
  const {page,context,errors}=await pageFor(390);
  try{
    await page.goto(base+'/note',{waitUntil:'networkidle'});
    await openNoteInputs(page,true);
    await page.locator('#notePreset').selectOption('0');
    await mockNote(page,route=>route.fulfill({json:{label:'手术记录',text:'原始生成正文'}}));
    await page.locator('[data-type=op]').click();
    await page.locator('#noteResult').waitFor({state:'visible'});
    const edited='已编辑正文：未输血，未放置引流管。';
    await page.locator('#noteOutput').fill(edited);
    page.on('dialog',dialog=>dialog.accept());
    for(const fulfill of [
      {status:401,json:{error:'未登录'}}, {status:429,json:{error:'生成请求过于频繁'}},
      {status:502,json:{error:'生成内容被截断'}}, {status:504,body:'upstream timeout'},
      {status:200,body:'<html>bad gateway</html>'}, {status:200,json:{text:''}}, {status:200,json:null}
    ]){
      await mockNote(page,route=>route.fulfill(fulfill));
      await page.locator('[data-type=op]').click();
      await page.waitForFunction(()=>document.querySelector('#noteForm').getAttribute('aria-busy')==='false');
      assert.equal(await page.locator('#noteOutput').inputValue(),edited);
      assert.equal(await page.locator('#noteOutput').getAttribute('readonly'),null);
      assert(await page.locator('#noteStatus').evaluate(element=>element.classList.contains('note-error')));
      assert(await page.locator('#noteClear').isEnabled());
      assert(await page.locator('#noteChapter').isDisabled());
    }
    await mockNote(page,route=>route.abort('failed'));
    await page.locator('[data-type=op]').click();
    await page.waitForFunction(()=>document.querySelector('#noteStatus').textContent.includes('网络连接失败'));
    assert.equal(await page.locator('#noteOutput').inputValue(),edited);
    // Playwright 虚拟时钟测试真实的 65 秒 deadline，不让回归等待 65 秒。
    await page.clock.install();
    let release,requestSeen;
    const seen=new Promise(resolve=>{requestSeen=resolve;});
    const held=new Promise(resolve=>{release=resolve;});
    await mockNote(page,async route=>{requestSeen();await held;await route.fulfill({json:{label:'迟到结果',text:'不得覆盖原文'}}).catch(()=>{});});
    await page.locator('[data-type=op]').click();
    await seen;
    assert(await page.locator('[name=diagnosis]').isDisabled());
    assert(await page.locator('#noteClear').isDisabled());
    assert.equal(await page.locator('#noteOutput').getAttribute('readonly'),'');
    await page.clock.fastForward(66000);
    await page.waitForFunction(()=>document.querySelector('#noteStatus').textContent.includes('等待超时'));
    release();
    assert.equal(await page.locator('#noteOutput').inputValue(),edited);
    assert(await page.locator('[name=diagnosis]').isEnabled());
    assert(await page.locator('#noteClear').isEnabled());
    // 响应头已到达但 JSON 正文流挂起，仍应正确提示超时而不是空正文。
    await page.evaluate(()=>{
      const originalFetch=window.fetch;
      window.fetch=(url,options)=>url==='/api/note-generate'?Promise.resolve(new Response(new ReadableStream({
        start(controller){
          controller.enqueue(new TextEncoder().encode('{"text":"未完整传输'));
          options.signal.addEventListener('abort',()=>controller.error(new DOMException('body aborted','AbortError')),{once:true});
        }
      }),{status:200,headers:{'Content-Type':'application/json'}})):originalFetch(url,options);
    });
    await page.locator('[data-type=op]').click();
    await page.clock.fastForward(66000);
    await page.waitForFunction(()=>document.querySelector('#noteStatus').textContent.includes('等待超时'));
    assert.equal(await page.locator('#noteOutput').inputValue(),edited);
    assert(await page.locator('#noteClear').isEnabled());
    await page.reload({waitUntil:'networkidle'});
    await openNoteInputs(page,true);
    assert.equal(await page.locator('#noteOutput').inputValue(),edited);
    assert.deepEqual(errors,[]);
  }finally{await context.close();}
});

test('note reports blocked session storage and selects the entire body when clipboard fails',async()=>{
  const {page,context,errors}=await pageFor(390);
  try{
    await context.addInitScript(()=>{
      Object.defineProperty(window,'sessionStorage',{get(){throw new DOMException('blocked','SecurityError');}});
      Object.defineProperty(navigator,'clipboard',{value:{writeText:()=>Promise.reject(new Error('blocked'))}});
      document.execCommand=()=>false;
    });
    await mockNote(page,route=>route.fulfill({json:{label:'手术记录',text:'虚构正文\n未输血。\n医师签名：'}}));
    await page.goto(base+'/note',{waitUntil:'networkidle'});
    await openNoteInputs(page,true);
    await page.locator('#notePreset').selectOption('0');
    await page.locator('[data-type=op]').click();
    await page.locator('#noteResult').waitFor({state:'visible'});
    assert(await page.locator('#noteStorageStatus').isVisible());
    await page.locator('#noteOutput').fill('手动修改\n完整正文\n医师签名：');
    await page.locator('#noteCopy').click();
    assert.match(await page.locator('#noteStatus').innerText(),/复制失败/);
    assert.deepEqual(await page.locator('#noteOutput').evaluate(element=>[element.selectionStart,element.selectionEnd,document.activeElement===element]),[0,'手动修改\n完整正文\n医师签名：'.length,true]);
    assert.deepEqual(errors,[]);
  }finally{await context.close();}
});

test('note sets resume only unfinished documents after reload and preserve separate edits, facts and clipboard',async()=>{
  for(const width of [390,1280]){
    const {page,context,errors}=await pageFor(width);
    try{
      await context.grantPermissions(['clipboard-read','clipboard-write']);
      const sent=[]; let fail=true;
      await mockNote(page,route=>{
        const body=route.request().postDataJSON();sent.push(body);
        if(body.type==='preop'&&fail){fail=false;return route.fulfill({status:429,json:{error:'生成请求过于频繁，请稍后重试'}});}
        return route.fulfill({json:{text:body.type+'（虚构测试）\n右股骨颈骨折。Hb 108 g/L，青霉素过敏。\n医师签名：'}});
      });
      await page.goto(base+'/note',{waitUntil:'networkidle'});
      await openNoteInputs(page,true);
      await page.locator('#notePreset').selectOption('0');
      await page.locator('.note-details').filter({has:page.locator('[name=allergies]')}).locator('summary').click();
      await page.locator('[name=allergies]').fill('青霉素过敏');
      await page.locator('[name=checks]').fill('Hb 108 g/L');
      await page.locator('#noteGenerateSet').click();
      await page.waitForFunction(()=>document.querySelector('#noteStatus').textContent.includes('本套已暂停'));
      assert.deepEqual(sent.map(body=>body.type),['first','preop']);
      const edited='首次病程记录（虚构测试）\nHb 108 g/L，青霉素过敏。\n1. 右下肢暂不负重。\n医师签名：';
      await page.locator('#noteOutput').fill(edited);
      await page.reload({waitUntil:'networkidle'});
      await openNoteInputs(page,true);
      assert.equal(sent.length,2,'refresh must not send an AI request');
      assert.equal(await page.locator('#noteOutput').inputValue(),edited);
      await page.locator('#noteResume').click();
      await page.waitForFunction(()=>document.querySelector('#noteDocumentList').children.length===4&&document.querySelector('#noteForm').getAttribute('aria-busy')==='false');
      assert.deepEqual(sent.map(body=>body.type),['first','preop','preop','op','postop']);
      for(const body of sent){assert.equal(body.diagnosis,sent[0].diagnosis);assert.equal(body.allergies,'青霉素过敏');assert.equal(body.checks,'Hb 108 g/L');assert(!JSON.stringify(body).includes(edited));}
      await page.locator('#noteDocumentList').getByRole('button',{name:'首次病程记录',exact:true}).click();
      assert.equal(await page.locator('#noteOutput').inputValue(),edited);
      await page.locator('#noteFacts summary').click();
      assert.match(await page.locator('#noteFactList').innerText(),/Hb 108 g\/L/);
      await page.locator('[name=diagnosis]').fill('右股骨颈骨折（输入已修改）');
      assert.doesNotMatch(await page.locator('#noteFactList').innerText(),/输入已修改/,'review must show the generation snapshot');
      await page.locator('#noteCopy').click();
      assert.equal(await page.evaluate(()=>navigator.clipboard.readText()),edited);
      await page.evaluate(()=>{const el=document.createElement('textarea');el.id='workflowPaste';document.body.append(el);});
      await page.locator('#workflowPaste').focus();await page.keyboard.press('Control+V');
      assert.equal(await page.locator('#workflowPaste').inputValue(),edited);
      await page.locator('#workflowPaste').evaluate(el=>el.remove());
      await page.reload({waitUntil:'networkidle'});
      await openNoteInputs(page,true);
      assert.equal(await page.locator('#noteDocumentList button').count(),4);
      assert.equal(await page.locator('#noteOutput').inputValue(),edited);
      if(process.env.NOTE_WORKFLOW_EVIDENCE_DIR){
        fs.mkdirSync(process.env.NOTE_WORKFLOW_EVIDENCE_DIR,{recursive:true});
        await page.locator('#noteFacts summary').click();
        await page.setViewportSize({width,height:2400});
        await page.locator('#noteResultTitle').click();
        await page.locator('#noteResult').evaluate(element=>element.scrollIntoView({block:'start'}));await settle(page);
        await page.locator('#noteResult').screenshot({path:path.join(process.env.NOTE_WORKFLOW_EVIDENCE_DIR,'workflow-'+width+'.png')});
      }
      for(const checkWidth of [320,390,768,1024,1280,1440]){
        await page.setViewportSize({width:checkWidth,height:900});
        assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),String(checkWidth));
      }
      assert.deepEqual(errors,[]);
    }finally{await context.close();}
  }
});

test('note next day clears changes, keeps baseline and earlier documents, and supports cancel and full case reset',async()=>{
  const {page,context,errors}=await pageFor(390);
  try{
    const sent=[];
    await mockNote(page,route=>{const body=route.request().postDataJSON();sent.push(body);return route.fulfill({json:{text:'虚构：术后第'+body.day+'天正文\n'+body.daily}});});
    await page.goto(base+'/note',{waitUntil:'networkidle'});
    await openNoteInputs(page,true);
    await page.locator('#notePreset').selectOption('0');
    await page.locator('[name=day]').fill('2');
    await page.locator('[name=daily]').fill('第2天新结果 Hb 98 g/L。');
    await page.locator('[data-type=postDaily]').click();
    await page.locator('#noteResult').waitFor({state:'visible'});
    await page.locator('#noteOutput').fill('第2天手动核对后的完整正文');
    await page.locator('[name=day]').fill('3');
    assert.equal(await page.evaluate(()=>JSON.parse(sessionStorage.getItem('hajimi-note-draft-v1')).day),'2','uncommitted day edits must not persist with old daily facts');
    await page.reload({waitUntil:'networkidle'});
    await openNoteInputs(page,true);
    assert.equal(await page.locator('[name=day]').inputValue(),'2');
    assert.equal(await page.locator('[name=daily]').inputValue(),'第2天新结果 Hb 98 g/L。');
    page.once('dialog',d=>d.dismiss());
    await page.locator('#noteNextDay').click();
    assert.equal(await page.locator('[name=day]').inputValue(),'2');
    assert.equal(await page.locator('[name=daily]').inputValue(),'第2天新结果 Hb 98 g/L。');
    page.once('dialog',d=>d.accept());
    await page.locator('#noteNextDay').click();
    assert.equal(await page.locator('[name=day]').inputValue(),'3');
    assert.equal(await page.locator('[name=daily]').inputValue(),'');
    await page.locator('[name=daily]').fill('第3天新结果 Hb 101 g/L。');
    await page.locator('[data-type=postDaily]').click();
    await page.waitForFunction(()=>document.querySelector('#noteDocumentList').children.length===2);
    assert.equal(sent[1].day,'3');assert.equal(sent[1].diagnosis,sent[0].diagnosis);
    assert(!JSON.stringify(sent[1]).includes('98 g/L'));assert(!JSON.stringify(sent[1]).includes('手动核对'));
    await page.locator('#noteDocumentList button').filter({hasText:'第2天'}).click();
    assert.equal(await page.locator('#noteOutput').inputValue(),'第2天手动核对后的完整正文');
    page.once('dialog',d=>d.dismiss());await page.locator('#noteNewCase').click();
    assert.equal(await page.locator('#noteDocumentList button').count(),2);
    page.once('dialog',d=>d.accept());await page.locator('#noteNewCase').click();
    await page.reload({waitUntil:'networkidle'});
    await openNoteInputs(page,true);
    assert(await page.locator('#noteResult').isHidden());
    assert.equal(await page.locator('[name=diagnosis]').inputValue(),'');
    assert.equal(await page.locator('[name=daily]').inputValue(),'');
    assert.equal(await page.locator('#noteDocumentList button').count(),0);
    assert.deepEqual(errors,[]);
  }finally{await context.close();}
});

test('note batch validates all requests before sending and stopping retains an explicit resumable queue',async()=>{
  const {page,context,errors}=await pageFor(1280);
  try{
    let count=0,release,seen;
    const requestSeen=new Promise(resolve=>{seen=resolve;});
    const held=new Promise(resolve=>{release=resolve;});
    await mockNote(page,async route=>{count++;seen();await held;await route.fulfill({json:{text:'虚构第一份正文'}});});
    await page.goto(base+'/note',{waitUntil:'networkidle'});
    await openNoteInputs(page,true);
    await page.locator('[name=complaint]').fill('虚构右髋疼痛');
    await page.locator('[name=diagnosis]').fill('右股骨颈骨折');
    await page.locator('#noteGenerateSet').click();
    assert.match(await page.locator('#noteStatus').innerText(),/手术方式/);assert.equal(count,0);
    await page.locator('[name=operation]').fill('右侧人工股骨头置换术');
    await page.locator('#noteGenerateSet').click();await requestSeen;
    assert(await page.locator('[name=diagnosis]').isDisabled());
    await page.locator('#noteStop').click();release();
    await page.waitForFunction(()=>document.querySelector('#noteStatus').textContent.includes('已停止'));
    assert.equal(count,1);assert.equal(await page.locator('#noteDocumentList button').count(),1);
    assert.match(await page.locator('#noteResume').innerText(),/3 份/);
    await page.reload({waitUntil:'networkidle'});
    await openNoteInputs(page,true);
    assert.equal(count,1);
    page.once('dialog',d=>d.dismiss());
    await page.locator('[data-type=spec]').click();
    assert.equal(count,1);
    assert.match(await page.locator('#noteResume').innerText(),/3 份/,'canceling a new task preserves the pending queue');
    page.once('dialog',d=>d.dismiss());
    await page.locator('[name=dailyPhase]').selectOption('pre');
    assert.equal(await page.locator('[name=dailyPhase]').inputValue(),'post');
    assert.match(await page.locator('#noteResume').innerText(),/3 份/,'canceling a stage change also preserves the queue');
    await page.locator('[name=diagnosis]').fill('新诊断');
    await page.locator('#noteResume').click();
    assert.match(await page.locator('#noteStatus').innerText(),/病情信息已变化/);assert.equal(count,1);
    assert.equal(await page.locator('#noteOutput').inputValue(),'虚构第一份正文');
    assert.deepEqual(errors,[]);
  }finally{await context.close();}
});

test('note migrates the previous single result and does not resurrect it after deletion',async()=>{
  const {page,context,errors}=await pageFor(390);
  try{
    await page.goto(base+'/note',{waitUntil:'networkidle'});
    await openNoteInputs(page,true);
    await page.evaluate(()=>{sessionStorage.removeItem('hajimi-note-documents-v1');sessionStorage.setItem('hajimi-note-result-v1',JSON.stringify({label:'旧版手术记录',text:'旧版本已编辑正文\n未输血。'}));});
    await page.reload({waitUntil:'networkidle'});
    await openNoteInputs(page,true);
    assert.equal(await page.locator('#noteOutput').inputValue(),'旧版本已编辑正文\n未输血。');
    page.once('dialog',d=>d.accept());await page.locator('#noteClear').click();
    await page.reload({waitUntil:'networkidle'});
    await openNoteInputs(page,true);
    assert(await page.locator('#noteResult').isHidden());assert.deepEqual(errors,[]);
  }finally{await context.close();}
});

test('note protects partial facts during preset changes and isolates preoperative from postoperative daily input',async()=>{
  const {page,context,errors}=await pageFor(390);
  try{
    let count=0;
    await mockNote(page,route=>{count++;return route.fulfill({json:{text:'虚构病程正文'}});});
    await page.goto(base+'/note',{waitUntil:'networkidle'});
    await openNoteInputs(page,true);
    await page.locator('.note-details').filter({has:page.locator('[name=allergies]')}).locator('summary').click();
    await page.locator('[name=allergies]').fill('青霉素过敏');
    page.once('dialog',d=>d.dismiss());await page.locator('#notePreset').selectOption('0');
    assert.equal(await page.locator('[name=allergies]').inputValue(),'青霉素过敏');
    assert.equal(await page.locator('#notePreset').inputValue(),'');
    page.once('dialog',d=>d.accept());await page.locator('#notePreset').selectOption('0');
    assert.equal(await page.locator('[name=allergies]').inputValue(),'');
    await page.locator('[name=day]').fill('2');
    await page.locator('[name=daily]').fill('术后第2天新情况');
    await page.locator('[data-type=preDaily]').click();
    assert.match(await page.locator('#noteStatus').innerText(),/阶段与文书不符/);assert.equal(count,0);
    page.once('dialog',d=>d.dismiss());await page.locator('[name=dailyPhase]').selectOption('pre');
    assert.equal(await page.locator('[name=dailyPhase]').inputValue(),'post');
    assert.equal(await page.locator('[name=daily]').inputValue(),'术后第2天新情况');
    page.once('dialog',d=>d.accept());await page.locator('[name=dailyPhase]').selectOption('pre');
    assert.equal(await page.locator('[name=day]').inputValue(),'');assert.equal(await page.locator('[name=daily]').inputValue(),'');
    await page.locator('[name=day]').fill('3');await page.locator('[name=daily]').fill('住院第3天术前新情况');
    await page.locator('[data-type=preDaily]').click();await page.locator('#noteResult').waitFor({state:'visible'});
    assert.equal(count,1);assert.deepEqual(errors,[]);
  }finally{await context.close();}
});

test('template totals count complete cases before and after catalogs load; utility records stay separate',async()=>{
  for(const width of [375,1440]){
    const {page,context,errors}=await pageFor(width);
    try{
      await page.goto(base+'/bl',{waitUntil:'networkidle'});
      assert.equal(await page.locator('#templateCount').innerText(),'14');
      assert.equal(await page.evaluate(()=>templates.length),0,'complete-case totals do not require chapter loading');
      assert.match(await page.locator('#resultCount').innerText(),/14 套完整病历模板/);
      assert.match(await page.locator('[data-department="骨科"]').innerText(),/11 套/);
      await page.goto(base+'/bl/guke',{waitUntil:'networkidle'});
      assert.equal(await page.locator('#templateCount').innerText(),'11');
      assert.deepEqual(await page.locator('.ortho-stats strong').allTextContents(),['11','9','2','1']);
      assert.doesNotMatch(await page.locator('#resultCount').innerText(),/5030|份模板/);
      assert.doesNotMatch(await page.locator('.ortho-category-head').allTextContents().then(xs=>xs.join(' ')),/份模板/);
      await page.goto(base+'/bl/puwai',{waitUntil:'networkidle'});
      assert.equal(await page.locator('#templateCount').innerText(),'1');
      await page.goto(base+'/bl/guke/'+encodeURIComponent('通用场景'),{waitUntil:'networkidle'});
      assert.equal(await page.locator('#templateCount').innerText(),'1 组');
      assert.match(await page.locator('#resultCount').innerText(),/4 条记录/);
      assert.doesNotMatch(await page.locator('.record-book-hero').innerText(),/1 套完整病历/);
      assert.deepEqual(errors,[]);
    }finally{await context.close();}
  }
});

test('search returns one standard TKA template and two distinct special templates with intact whole-case copying',async()=>{
  const {page,context,errors}=await pageFor(393);
  try{
    await page.goto(base+'/bl',{waitUntil:'networkidle'});
    await page.locator('#searchInput').fill('TKA');
    await page.waitForFunction(()=>document.querySelectorAll('.case-search-card').length===3);
    assert.match(await page.locator('#resultCount').innerText(),/3 套病历模板/);
    const entries=await page.evaluate(()=>window.HAJIMI.manifest.caseTemplates.items.filter(x=>x.group==='TKA'));
    const selected=entries.find(x=>x.caseType==='special');
    await page.locator('[data-case-id="'+encodeURIComponent(selected.caseId)+'"]').click();
    await page.waitForURL('**?case='+encodeURIComponent(selected.caseId));
    const book=page.locator('details.special-case-book').filter({has:page.locator('[data-special-key="'+selected.sourceCaseKey+'"]')});
    assert(await book.evaluate(el=>el.open));
    assert.equal(await book.locator('.record-book-section').count(),selected.chapterCount);
    assert.equal(await page.locator('#caseWorkspace .case-file-reader > .record-book-section').count(),21);
    assert.equal(await page.locator(DOCS).count(),40,'all 40 TKA records remain on the page');
    await page.evaluate(()=>Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:async value=>{window.__completeCaseCopy=value;}}}));
    await book.locator('.copy-special-case').click();
    await page.waitForFunction(()=>typeof window.__completeCaseCopy==='string');
    assert.equal((await page.evaluate(()=>window.__completeCaseCopy)).match(/^第\d+章/gm).length,selected.chapterCount);
    await page.locator('#copyWholeRecord').click();
    assert.equal((await page.evaluate(()=>window.__completeCaseCopy)).match(/^第\d+章/gm).length,21,'standard copy never includes special-case chapters');
    assert.deepEqual(errors,[]);
  }finally{await context.close();}
});

test('chronic-condition options open supplement boxes beside the record and never rewrite reviewed case copies',async()=>{
  for(const width of [375,1440]){
    const {page,context,errors}=await pageFor(width);
    try{
      await page.goto(base+'/bl/guke/'+encodeURIComponent('股骨转子间骨折'),{waitUntil:'networkidle'});
      await openSupplements(page);
      const panel=page.locator('#comorbidityPanel');await panel.waitFor();
      assert.equal(await panel.locator('input[data-comorbidity]').count(),8);
      const side=page.locator('#comorbiditySide');
      assert.equal(await side.isVisible(),false,'no supplement panel before a choice');
      const first=page.locator('.case-file-reader > .record-book-section').first().locator('.record-book-body');
      const baseline=await first.textContent();
      const surgery=page.locator('.case-file-reader > .record-book-section').filter({has:page.getByRole('heading',{name:'手术记录',exact:true})}).first().locator('.record-book-body');
      const operation=await surgery.textContent();
      await page.evaluate(()=>Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:async value=>{window.__comorbidityCopy=value;}}}));
      await panel.locator('input[data-comorbidity="cad"]').check();
      await panel.locator('input[data-comorbidity="htn"]').check();
      if(width<1280){
        const fab=page.locator('#openComorbiditySide');
        assert.equal(await fab.isVisible(),true,'phone shows the supplement button');
        assert.match(await fab.innerText(),/2/);
        await fab.click();
      }else{
        const [reader,aside]=await Promise.all([page.locator('.case-file-reader').boundingBox(),side.boundingBox()]);
        assert(aside.x>=reader.x+reader.width,'supplement panel sits beside the record');
      }
      await side.waitFor({state:'visible'});
      const notes=side.locator('#comorbidityNotes');
      assert.match(await notes.innerText(),/冠心病/);
      assert.match(await notes.innerText(),/高血压/);
      assert.match(await notes.innerText(),/入院记录与既往史/);
      await side.locator('[data-comorbidity-stage="preop"]').click();
      assert.match(await notes.innerText(),/心脏超声/);
      assert.equal(await first.textContent(),baseline,'original patient history must not change');
      assert.equal(await surgery.textContent(),operation,'original operation must not change');
      await side.locator('#copyComorbidities').click();
      await page.waitForFunction(()=>typeof window.__comorbidityCopy==='string');
      assert.match(await page.evaluate(()=>window.__comorbidityCopy),/冠心病/);
      assert.match(await page.evaluate(()=>window.__comorbidityCopy),/高血压/);
      if(width<1280)await side.locator('#closeComorbiditySide').click();
      await page.locator('#copyWholeRecord').click();
      assert.doesNotMatch(await page.evaluate(()=>window.__comorbidityCopy),/【冠心病｜独立补充模块】/,'full record copy must remain the original example');
      await panel.locator('#clearComorbidities').click();
      assert.equal(await side.isVisible(),false);
      assert.equal(await page.locator('#openComorbiditySide').isVisible(),false);
      assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
      assert.deepEqual(errors,[]);
    }finally{await context.close();}
  }
});

test('record page: supplement pickers fold above the record so phones reach it within one screen',async()=>{
  for(const width of [390,1440]){
    const {page,context,errors}=await pageFor(width);
    try{
      await page.goto(base+'/bl/guke/'+encodeURIComponent('股骨转子间骨折'),{waitUntil:'networkidle'});
      const fold=page.locator('#supplementPickersFold');
      assert.equal(await fold.evaluate(el=>el.open),false,'folded by default');
      assert.equal(await page.locator('#comorbidityPanel').isVisible(),false);
      const top=await page.locator('#caseWorkspace').evaluate(el=>el.getBoundingClientRect().top+scrollY);
      assert(top<page.viewportSize().height,'the record starts within the first screen ('+Math.round(top)+'px)');
      await openSupplements(page);
      await page.locator('#comorbidityPanel input[data-comorbidity="cad"]').check();
      assert.equal(await page.locator('#supplementFoldCount').innerText(),'已选 1 项');
      await fold.locator(':scope > summary').click();
      assert.equal(await page.locator('#supplementFoldCount').isVisible(),true,'the count stays visible when folded');
      assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
      assert.deepEqual(errors,[]);
    }finally{await context.close();}
  }
});

test('supplement panel follows the chapter being read',async()=>{
  const {page,context,errors}=await pageFor(1440);
  try{
    await page.goto(base+'/bl/guke/'+encodeURIComponent('股骨转子间骨折'),{waitUntil:'networkidle'});
    await openSupplements(page);
    await page.locator('#comorbidityPanel input[data-comorbidity="dm"]').check();
    const side=page.locator('#comorbiditySide');await side.waitFor({state:'visible'});
    const pressed=()=>side.locator('[data-comorbidity-stage][aria-pressed="true"]').getAttribute('data-comorbidity-stage');
    const go=async name=>{
      await page.locator('#caseWorkspace [data-case-record]').filter({hasText:name}).first().click();
      await settle(page);
    };
    // This case merges the attending and chief rounds into one 入院查房记录 chapter.
    await go('入院查房记录');
    assert.equal(await pressed(),'day1');
    assert.match(await side.locator('#comorbidityNotes').innerText(),/入院第1天 · 主治医师查房/);
    await side.locator('[data-comorbidity-stage="day2"]').click();
    assert.match(await side.locator('#comorbidityNotes').innerText(),/第2天 · 检查结果回报及会诊申请/);
    await side.locator('#comorbidityFollow').click();
    await go('多学科术前讨论');
    assert.equal(await pressed(),'consultRecord');
    assert.match(await side.locator('#comorbidityNotes').innerText(),/会诊记录（内科\/麻醉科）/);
    await go('麻醉术前访视记录');
    assert.equal(await pressed(),'day3');
    await go('手术记录');
    assert.equal(await pressed(),'preop');
    await go('术后首次病程记录');
    assert.equal(await pressed(),'postop');
    assert.match(await side.locator('#comorbidityNotes').innerText(),/术后病程与监测/);
    assert.match(await side.locator('#comorbidityFollowText').innerText(),/术后首次病程记录/);
    assert.deepEqual(errors,[]);
  }finally{await context.close();}
});

test('reviewed intertrochanteric case exposes 30 consistent teaching chapters on phone and desktop',async()=>{
  for(const width of [320,1440]){
    const {page,context,errors}=await pageFor(width);
    try{
      await page.goto(base+'/bl/guke/'+encodeURIComponent('股骨转子间骨折'),{waitUntil:'networkidle'});
      const chapters=page.locator('article.record-book-section:not(.record-book-reserved)');
      await chapters.first().waitFor();assert.equal(await chapters.count(),22);assert.equal(await page.locator(DOCS).count(),30);
      const bodies=await docBodies(page);
      assert(bodies.every(text=>text.startsWith('【完全虚构的教学标准病例｜第三轮修订】')));
      assert(!bodies.some(text=>/VAS|NRS|Hb\s*134|PLT\s*238|CRP\s*3\.6|手术日期：2026-09-08/.test(text)));
      const titles=await docTitles(page);
      assert(titles.indexOf('术后第2天病程')<titles.indexOf('术后第2天晚间双下肢静脉彩超结果分析记录'));
      assert(titles.indexOf('术后第4天病程记录')<titles.indexOf('术后第5天病程'));
      assert(titles.indexOf('出院小结')<titles.indexOf('出院医嘱单（单独复制版）'));
      await page.evaluate(()=>Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:async value=>{window.__reviewedCaseCopy=value;}}}));
      await chapters.first().getByRole('button',{name:'复制本章节',exact:true}).click();
      await page.waitForFunction(()=>typeof window.__reviewedCaseCopy==='string');
      assert.match(await page.evaluate(()=>window.__reviewedCaseCopy),/完全虚构的教学标准病例/);
      assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
      await openRecordDirectory(page);
      await page.locator('#recordBookToc a').filter({hasText:'出院医嘱单（单独复制版）'}).click();
      await settle(page);
      const last=chapters.filter({has:page.getByRole('heading',{name:'出院医嘱单（单独复制版）',exact:true})});
      assert(await last.isVisible());assert.deepEqual(errors,[]);
      if(process.env.HAJIMI_CASE_SCREENSHOT_ROOT){
        fs.mkdirSync(process.env.HAJIMI_CASE_SCREENSHOT_ROOT,{recursive:true});
        await page.screenshot({path:path.join(process.env.HAJIMI_CASE_SCREENSHOT_ROOT,'intertrochanteric-'+width+'.png')});
      }
    }finally{await context.close();}
  }
});

test('homepage is usable without JavaScript and avoids loading clinical data', async()=>{
  const {page,context}=await pageFor(393,{javaScriptEnabled:false});
  try {await page.goto(base+'/');assert(await page.locator('#portalHome').isVisible());
    assert.equal(await page.getByRole('link',{name:'病历书写台',exact:true}).getAttribute('href'),'/writer');
    assert.equal(await page.locator('script[src*="app.js"],script[src*="record-quality"],#libraryShell').count(),0);
    assert.equal(await page.locator('.home-quick-grid a').count(),4);
    assert.match(await page.locator('a.ws-row[href="/ecg"]').innerText(),/心电图基础.*围手术期/);
    assert.equal(await page.getByRole('navigation',{name:'主导航'}).getByRole('link').count(),5);
  } finally {await context.close();}
});

test('workspace routes, mobile bottom tabs and browser-local case history', async()=>{
  for(const width of [390,1440]){
    const {page,context,errors}=await pageFor(width);
    try {
      await page.goto(base+'/library.html');
      await page.waitForURL(base+'/');
      const nav=page.getByRole('navigation',{name:'主导航'});
      assert.deepEqual(await nav.getByRole('link').allTextContents(),['工作台','临床','资料','学习','我的']);
      const bounds=await nav.boundingBox();
      if(width<720) assert.ok(bounds.y>800&&Math.abs(bounds.y+bounds.height-900)<2,'tabs sit at the viewport bottom');
      else assert.ok(bounds.x+bounds.width<215&&bounds.y<120,'desktop navigation is in the left rail');
      for(const [label,route,title] of [['临床','clinical','临床'],['资料','materials','资料'],['学习','study','学习'],['我的','personal','我的'],['工作台','','个人工作台']]){
        await nav.getByRole('link',{name:label,exact:true}).click();
        await page.waitForURL(base+'/'+route);
        assert.equal(await page.locator('h1').innerText(),title);
        assert.equal(await nav.locator('[aria-current="page"]').innerText(),label);
        assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth===innerWidth),'no viewport overflow: '+route);
      }
      await page.getByRole('link',{name:'病历书写台',exact:true}).click();
      await page.waitForURL(base+'/writer');
      await page.goto(base+'/bl/guke/TKA',{waitUntil:'networkidle'});
      await page.locator('#favoriteDisease').click();
      await page.goto(base+'/');
      const resume=page.locator('[data-workstation-list="recent"] a[href="/bl/guke/TKA"]');
      await resume.waitFor();
      assert.match(await resume.innerText(),/全膝关节置换/);
      assert.equal(await page.locator('[data-workstation-list="recent"]').getByText('股骨颈骨折').count(),0,'history replaces the suggestions');
      // The favourite is also listed on the homepage itself.
      assert.match(await page.locator('#homeContent [data-workstation-list="favorites"] a[href="/bl/guke/TKA"]').innerText(),/全膝关节置换/);
      await page.locator('a[href="/personal#favorites"]').click();
      await page.waitForURL(base+'/personal#favorites');
      await page.locator('[data-workstation-list="favorites"] a[href="/bl/guke/TKA"]').waitFor();
      assert.deepEqual(errors,[]);
    } finally {await context.close();}
  }
});

test('ECG routes share the public layout, expose learning sections, case practice and report pages',async()=>{
  for(const width of [320,1440]){
    const {page,context,errors}=await pageFor(width);
    try{
      const requests=[];page.on('request',request=>requests.push(new URL(request.url()).pathname));
      for(const [route,title] of [['','心电图'],['basics','基础学习'],['atlas','图谱库'],['periop','围手术期专区'],['tools','心电图工具'],['quiz','病例练习'],['report','报告范例'],['phenomena','常见心电现象']]){
        const response=await page.goto(base+'/ecg'+(route?'/'+route:''),{waitUntil:'networkidle'});
        assert.equal(response.status(),200);
        assert.equal(await page.locator('h1').innerText(),title);
        // 心电图 belongs to 临床: that destination is highlighted (aria-current="true") and fully visible.
        assert.equal(await page.locator('header nav a.active').getAttribute('href'),'/clinical');
        assert.equal(await page.locator('header nav a.active').getAttribute('aria-current'),'true');
        assert(await page.locator('header nav a.active').evaluate(element=>{const r=element.getBoundingClientRect(),nav=element.closest('nav').getBoundingClientRect();return r.left>=nav.left-1&&r.right<=nav.right+1;}));
        assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
        assert.match(await page.locator('#ecgReviewFooter').innerText(),/仅供临床参考，不替代医生判断/);
        assert.equal(await page.title(),(route?title+'｜':'')+'心电图 · 哈基米工作站');
      }
      await page.goto(base+'/ecg.html',{waitUntil:'networkidle'});
      assert.equal(await page.locator('h1').innerText(),'心电图','direct /ecg.html opens the ECG home, not 页面未找到');
      await page.goto(base+'/ecg/quiz',{waitUntil:'networkidle'});
      assert.match(await page.locator('#ecgApp').innerText(),/示意病例/);
      const first=page.locator('[data-case]').first();
      await first.getByRole('button',{name:'提交答案'}).click();
      assert(await first.locator('.ecg-case-error').isVisible(),'an answer is required');
      await first.locator('input[value="1"]').check();await first.getByRole('button',{name:'提交答案'}).click();
      assert.match(await first.locator('.ecg-case-feedback').innerText(),/回答正确[\s\S]*规范报告写法/);
      const second=page.locator('[data-case]').nth(1);
      await second.locator('input[value="0"]').check();await second.getByRole('button',{name:'提交答案'}).click();
      assert.match(await second.locator('.ecg-case-feedback').innerText(),/正确答案是 C/);
      assert.match(await page.locator('#ecgQuizScore').innerText(),/已答 2 \/ \d+ 题 · 答对 1 题/);
      await page.getByRole('button',{name:'重新开始'}).click();
      assert.match(await page.locator('#ecgQuizScore').innerText(),/已答 0/);
      assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
      await page.goto(base+'/ecg/report',{waitUntil:'networkidle'});
      // 心律不预设：未选择时不能生成报告。
      assert.equal(await page.locator('#ecgRpRhythm').inputValue(),'');
      await page.getByRole('button',{name:'生成报告'}).click();
      assert.match(await page.locator('#ecgRpResult').innerText(),/请先选择心律/);
      assert.equal(await page.locator('#ecgRpRhythm').getAttribute('aria-invalid'),'true');
      // 心房颤动时 PR 间期停用，报告中不出现 PR。
      await page.locator('#ecgRpPr').fill('180');
      await page.locator('#ecgRpRhythm').selectOption('心房颤动');
      assert.equal(await page.locator('#ecgRpPr').isDisabled(),true);
      assert.equal(await page.locator('#ecgRpPr').inputValue(),'');
      assert.match(await page.locator('#ecgRpRhythmHint').innerText(),/PR 间期不能常规测量/);
      await page.locator('#ecgRpRate').fill('110');await page.getByRole('button',{name:'生成报告'}).click();
      const afText=await page.locator('#ecgRpResult').innerText();
      assert.match(afText,/心律：心房颤动。心率：110 次\/分/);assert.doesNotMatch(afText,/PR 间期/);
      // 「其他」必须在描述中写明。
      await page.locator('#ecgRpRhythm').selectOption({index:8});
      await page.getByRole('button',{name:'生成报告'}).click();
      assert.match(await page.locator('#ecgRpResult').innerText(),/请在「其他描述」中写明心律/);
      await page.locator('#ecgRpRhythm').selectOption('窦性心律');
      assert.equal(await page.locator('#ecgRpPr').isDisabled(),false);
      await page.locator('#ecgRpRate').fill('68');await page.locator('#ecgRpPr').fill('224');await page.locator('#ecgRpQt').fill('420');await page.locator('#ecgRpAxis').fill('75');
      await page.locator('#ecgRpConclusion').fill('窦性心律\n一度房室传导阻滞');
      await page.getByRole('button',{name:'生成报告'}).click();
      const reportText=await page.locator('#ecgRpResult').innerText();
      assert.match(reportText,/心率：68 次\/分/);assert.match(reportText,/QT\/QTc 420\/447 ms/);assert.match(reportText,/\+75°（正常电轴）/);assert.match(reportText,/2\. 一度房室传导阻滞/);
      await page.locator('#ecgRpRate').fill('');await page.getByRole('button',{name:'生成报告'}).click();
      assert.match(await page.locator('#ecgRpResult').innerText(),/需要同时填写心率/);
      await page.goto(base+'/ecg/basics',{waitUntil:'networkidle'});
      assert.equal(await page.locator('.ecg-steps>li').count(),6);
      for(const id of ['ecg-calibration','ecg-electrodes','ecg-axis','ecg-intervals','ecg-artifacts'])assert(await page.locator('#'+id).count()===1,id);
      assert(await page.locator('#ecg-artifacts svg[role="img"]').count()>=4);
      assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'basics stays within the viewport');
      assert.match(await page.locator('#ecg-leads').innerText(),/10 个电极/);
      assert.match(await page.locator('#ecg-paper').innerText(),/40 ms/);
      assert.match(await page.locator('#ecg-normal').innerText(),/120–200 ms/);
      await page.goto(base+'/ecg/periop',{waitUntil:'networkidle'});
      assert.equal(await page.locator('#ecg-scenarios .ecg-card').count(),6);
      assert(await page.locator('#ecg-abnormal .ecg-abnormal-item').count()>=15);
      assert(await page.locator('#ecg-anesthesia .ecg-abnormal-item').count()>=8);
      assert(await page.locator('#ecg-postop li').count()>=5);
      assert.match(await page.locator('#ecg-injury').innerText(),/肌钙蛋白/);
      assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'periop tables stay inside the page');
      assert.match(await page.locator('#ecg-oncall').innerText(),/术后胸痛/);
      assert.match(await page.locator('#ecg-oncall').innerText(),/术后气促/);
      assert.match(await page.locator('#ecg-oncall').innerText(),/术后心悸/);
      assert.equal(requests.filter(url=>/^\/(?:api\/|catalog-|records-|app-runtime-|department-runtime-)/.test(url)).length,0,'ECG remains independent of private administration and clinical-record loading');
      for(const route of ['/','/clinical']){
        await page.goto(base+route,{waitUntil:'networkidle'});
        await page.getByRole('main').locator('a[href="/ecg"]').click();
        await page.waitForURL(base+'/ecg');
      }
      // Every section reaches 临床 (which lists 心电图) from the same five-entry navigation.
      for(const route of ['/classification','/pathway','/tools','/duty']){
        await page.goto(base+route,{waitUntil:'networkidle'});
        assert.equal(await page.locator('header nav a[href="/clinical"]').count(),1,'临床 in the navigation on '+route);
      }
      await page.goto(base+'/bl/guke',{waitUntil:'networkidle'});
      assert.equal(await page.locator('#libraryShell .site-nav a[href="/clinical"]').count(),1);
      if(width===320){await page.locator('#menuBtn').click();await page.locator('.mobile-drawer-shortcuts a[href="/ecg"]').click();await page.waitForURL(base+'/ecg');}
      await page.goto(base+'/ecg/atlas/not-a-category',{waitUntil:'networkidle'});
      assert.equal(await page.locator('h1').innerText(),'页面未找到');
      assert.deepEqual(errors,[]);
    }finally{await context.close();}
  }
});

test('ECG atlas searches Chinese and exact abbreviations, keeps query on refresh and opens category deep links',async()=>{
  for(const width of [375,1440]){
    const {page,context,errors}=await pageFor(width);
    try{
      await page.goto(base+'/ecg/atlas',{waitUntil:'networkidle'});
      assert.equal(await page.locator('.ecg-category-grid a').count(),8);
      assert.equal(await page.locator('[data-ecg-entry]:not([hidden])').count(),94);
      const search=page.getByRole('searchbox',{name:'搜索心电图图谱'});
      const searchBounds=await search.boundingBox();assert(searchBounds.y>0&&searchBounds.y+searchBounds.height<900,'atlas search is visible before scrolling through categories');
      // Exact abbreviations match one entry; common Chinese terms rank the title/alias match first,
      // and a shared alias (文氏) ranks the entry named after it above the broader one.
      for(const [query,id,only] of [['房颤','atrial-fibrillation',false],['AF','atrial-fibrillation',true],['高钾','hyperkalemia',false],['低钾','hypokalemia',false],['文氏','mobitz-i',false],['LBBB','left-bundle-branch-block',false],['莫氏','second-degree-av-block',false],['PE','pulmonary-embolism',true],['Ｓ１Ｑ３Ｔ３','pulmonary-embolism',true]]){
        await search.fill(query);
        if(only)assert.equal(await page.locator('[data-ecg-entry]:not([hidden])').count(),1);
        assert.equal(await page.locator('[data-ecg-entry]:not([hidden])').first().getAttribute('data-ecg-entry'),id);
        assert.equal(new URL(page.url()).searchParams.get('q'),query);
      }
      await page.reload({waitUntil:'networkidle'});
      assert.equal(await search.inputValue(),'Ｓ１Ｑ３Ｔ３');
      assert.equal(await page.locator('[data-ecg-entry]:not([hidden])').count(),1);
      await search.fill('<img src=x onerror=alert(1)>');
      assert(await page.locator('#ecgSearchEmpty').isVisible());
      assert.equal(await page.locator('#ecgSearchResults img').count(),0);
      await page.getByRole('button',{name:'清空搜索'}).click();
      assert.equal(await page.locator('[data-ecg-entry]:not([hidden])').count(),94);
      assert.equal(new URL(page.url()).searchParams.has('q'),false);
      await page.locator('a[href="/ecg/atlas/conduction"]').click();
      await page.waitForURL(base+'/ecg/atlas/conduction',{waitUntil:'networkidle'});
      assert.equal(await page.locator('[data-ecg-entry]:not([hidden])').count(),15);
      assert(await page.locator('#ecgSearchEmpty').isHidden());
      await page.goto(base+'/ecg/atlas/pulmonary',{waitUntil:'networkidle'});
      await page.locator('a[href="/ecg/atlas/pulmonary/pulmonary-embolism"]').click();
      await page.waitForURL(base+'/ecg/atlas/pulmonary/pulmonary-embolism',{waitUntil:'networkidle'});
      assert.equal(await page.locator('h1').innerText(),'肺栓塞');
      await page.goBack();assert.equal(await page.locator('h1').innerText(),'肺循环与右心负荷');
      assert.deepEqual(errors,[]);
    }finally{await context.close();}
  }
});

test('ECG data bundle: a failed download shows a message, and a search typed before the data arrives still answers',async()=>{
  const {page,context,errors}=await pageFor(375);
  try{
    // Direct landing on a data page while the data bundle is unreachable.
    await context.route(/\/assets\/ecg-data-[0-9a-f]{20}\.js$/,route=>route.abort());
    await page.goto(base+'/ecg/atlas',{waitUntil:'networkidle'});
    await page.waitForFunction(()=>document.getElementById('ecgApp').textContent.includes('暂时无法加载'));
    await context.unroute(/\/assets\/ecg-data-[0-9a-f]{20}\.js$/);
    // The home page renders without the data; the search waits for it instead of failing.
    let release;const held=new Promise(resolve=>{release=resolve;});
    await context.route(/\/assets\/ecg-data-[0-9a-f]{20}\.js$/,async route=>{await held;await route.continue();});
    await page.goto(base+'/ecg',{waitUntil:'domcontentloaded'});
    await page.locator('#ecgApp .ecg-entry-grid').waitFor();
    await page.locator('#ecgGlobalSearch').fill('房颤');
    assert(await page.locator('#ecgGlobalResults').isHidden(),'no results before the data arrives');
    release();
    await page.locator('#ecgGlobalResults [role="option"]').first().waitFor();
    assert.match(await page.locator('#ecgGlobalResults').innerText(),/心房颤动/);
    assert.deepEqual(errors,[]);
  }finally{await context.close();}
});

test('ECG framework navigates in-page, searches the whole section from the keyboard and measures sketches with calipers',async()=>{
  for(const width of [375,1440]){
    const {page,context,errors}=await pageFor(width);
    try{
      const scripts=[];page.on('request',request=>{if(request.resourceType()==='script')scripts.push(new URL(request.url()).pathname);});
      await page.goto(base+'/ecg',{waitUntil:'networkidle'});
      const bundle=scripts.filter(item=>/^\/assets\/ecg-[0-9a-f]{20}\.js$/.test(item));
      assert.equal(bundle.length,1,'one hashed ECG shell bundle');
      assert.equal(scripts.filter(item=>/^\/ecg-(?:data|book-data)/.test(item)).length,0,'source data files are bundled');
      // P1-3：资料包单独成包，首页最多在空闲时预取一次，之后的站内跳转不再下载。
      assert(scripts.filter(item=>/^\/assets\/ecg-data-[0-9a-f]{20}\.js$/.test(item)).length<=1,'the data bundle is fetched at most once');
      const fetched=scripts.length;
      // In-section links render without another document load or data download.
      await page.evaluate(()=>{window.__ecgMarker=1;});
      await page.locator('#ecgApp a[href="/ecg/atlas"]').first().click();
      await page.waitForURL(base+'/ecg/atlas');
      assert.equal(await page.locator('h1').innerText(),'图谱库');
      assert.equal(await page.evaluate(()=>window.__ecgMarker),1,'no full page reload');
      assert(await page.locator('#ecgGlobalSearchForm').isHidden(),'atlas uses its own filter');
      assert(scripts.slice(fetched).every(item=>/^\/assets\/ecg-data-[0-9a-f]{20}\.js$/.test(item)),'in-section navigation loads nothing but (at most) the data bundle');
      await page.locator('a[href="/ecg/atlas/pulmonary"]').first().click();
      await page.locator('a[href="/ecg/atlas/pulmonary/pulmonary-embolism"]').click();
      await page.waitForURL(base+'/ecg/atlas/pulmonary/pulmonary-embolism');
      assert.equal(await page.locator('h1').innerText(),'肺栓塞');
      assert.equal(await page.evaluate(()=>document.activeElement.id),'ecgTitle','focus moves to the new page heading');
      assert.match(await page.locator('#ecgReviewFooter').innerText(),/参考文献：\d+ 条/);
      // Pager links to neighbours in the same category.
      const next=page.locator('.ecg-pager a[rel="next"]');
      if(await next.count()){const title=(await next.innerText()).replace(/^下一条\s*/,'');await next.click();await settle(page);assert.equal(await page.locator('h1').innerText(),title.trim());await page.goBack();await settle(page);}
      assert.equal(await page.locator('h1').innerText(),'肺栓塞');
      await page.goBack();await settle(page);
      assert.equal(await page.locator('h1').innerText(),'肺循环与右心负荷');
      await page.goBack();await settle(page);await page.goBack();await settle(page);
      assert.equal(await page.locator('h1').innerText(),'心电图');
      assert.equal(await page.locator('#ecgReviewFooter').innerText().then(text=>/参考文献：见各栏目及词条/.test(text)),true,'footer metadata resets');
      assert.equal(scripts.filter(item=>/^\/assets\/ecg-[0-9a-f]{20}\.js$/.test(item)).length,1,'shell bundle downloaded once');
      assert.equal(scripts.filter(item=>/^\/assets\/ecg-data-[0-9a-f]{20}\.js$/.test(item)).length,1,'data bundle downloaded once');
      // Global search: "/" focuses, results span long-form pages, keyboard opens the result.
      await page.keyboard.press('/');
      assert.equal(await page.evaluate(()=>document.activeElement.id),'ecgGlobalSearch');
      await page.keyboard.type('隐匿性传导');
      const listbox=page.getByRole('listbox',{name:'搜索结果'});
      assert(await listbox.isVisible());
      assert.equal(await page.locator('#ecgGlobalSearch').getAttribute('aria-expanded'),'true');
      assert.match(await listbox.locator('[role="option"]').first().innerText(),/心电现象[\s\S]*隐匿性传导/);
      assert(await listbox.locator('mark').count()>=1);
      await page.keyboard.press('ArrowDown');
      assert.equal(await page.locator('#ecgGlobalSearch').getAttribute('aria-activedescendant'),'ecgGlobalOption0');
      await page.keyboard.press('Enter');
      await page.waitForURL(base+'/ecg/phenomena#ecg-ph-concealed');
      assert.equal(await page.locator('h1').innerText(),'常见心电现象');
      await page.locator('#ecgGlobalSearch').fill('<img src=x onerror=alert(1)>');
      assert.match(await listbox.innerText(),/没有找到/);
      assert.equal(await page.locator('#ecgGlobalResults img').count(),0);
      await page.keyboard.press('Escape');
      assert(await listbox.isHidden());
      // Exact abbreviation + Enter jumps straight to the entry.
      await page.locator('#ecgGlobalSearch').fill('LBBB');await page.keyboard.press('Enter');
      await page.waitForURL(/\/ecg\/atlas\/conduction\/left-bundle-branch-block$/);
      // Calipers read the default RR and move one small box per arrow key.
      const caliper=page.locator('#ecg-basic .ecg-caliper-toggle');
      await caliper.click();
      assert.equal(await caliper.getAttribute('aria-pressed'),'true');
      assert.match(await page.locator('#ecg-basic .ecg-caliper-readout').innerText(),/800 ms · 相当于 75 次\/分/);
      assert.equal(await page.locator('#ecg-basic svg[role="img"] title').count(),1,'calipers add no second labelled image');
      await page.locator('#ecg-basic svg.is-measuring').focus();await page.keyboard.press('ArrowRight');
      assert.match(await page.locator('#ecg-basic .ecg-caliper-readout').innerText(),/840 ms/);
      const sketch=page.locator('#ecg-basic svg.is-measuring'),size=await sketch.boundingBox();
      await sketch.click({position:{x:size.width*90/640,y:size.height*0.75}});
      assert.match(await page.locator('#ecg-basic .ecg-caliper-readout').innerText(),/16[34]\d ms/);
      await caliper.click();
      assert.equal(await page.locator('#ecg-basic .ecg-caliper').count(),0);
      assert.equal(await page.locator('#ecgPrint').count(),1);
      assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
      assert.deepEqual(errors,[]);
    }finally{await context.close();}
  }
});

test('ECG navigation that waits for the data bundle still leaves focus in a search box the reader moved to',async()=>{
  const {page,context,errors}=await pageFor(1440);
  try{
    // Hold the data bundle so the navigation from the home page has to wait for it (as on a slow connection).
    let release;const held=new Promise(resolve=>{release=resolve;});
    await context.route(/\/assets\/ecg-data-[0-9a-f]{20}\.js$/,async route=>{await held;await route.continue();});
    await page.goto(base+'/ecg',{waitUntil:'domcontentloaded'});
    await page.locator('#ecgApp .ecg-entry-grid').waitFor();
    await page.locator('main a[href="/ecg/basics"]').first().click();
    await page.locator('#ecgGlobalSearch').focus();
    release();
    await page.locator('#ecgApp section').first().waitFor();
    await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
    assert.equal(await page.evaluate(()=>document.activeElement.id),'ecgGlobalSearch','focus stays where the reader put it');
    // Without that, the late render still moves focus to the new page title.
    await page.goto(base+'/ecg',{waitUntil:'networkidle'});
    await page.locator('main a[href="/ecg/periop"]').first().click();
    await page.waitForURL(base+'/ecg/periop');
    await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
    assert.equal(await page.evaluate(()=>document.activeElement.id),'ecgTitle');
    assert.deepEqual(errors,[]);
  }finally{await context.close();}
});

test('ECG in-page navigation does not pull focus away from a search started before the next frame',async()=>{
  const {page,context,errors}=await pageFor(1440);
  try{
    await page.goto(base+'/ecg',{waitUntil:'networkidle'});
    // Navigate and start a search in the same task, before the deferred title focus runs.
    await page.evaluate(()=>{
      document.querySelector('main a[href="/ecg/basics"]').click();
      const input=document.getElementById('ecgGlobalSearch');
      input.focus();input.value='LBBB';input.dispatchEvent(new Event('input',{bubbles:true}));
    });
    await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
    assert.equal(await page.evaluate(()=>document.activeElement.id),'ecgGlobalSearch','focus stays in the search box');
    await page.keyboard.press('Escape');
    assert(await page.getByRole('listbox',{name:'搜索结果'}).isHidden());
    // Ordinary navigation still moves focus to the new page title.
    await page.locator('#ecgGlobalSearch').blur();
    await page.evaluate(()=>document.querySelector('a[href="/ecg/atlas"]').click());
    await page.waitForFunction(()=>document.activeElement?.id==='ecgTitle');
    assert.deepEqual(errors,[]);
  }finally{await context.close();}
});

test('ECG entry review footer stays fixed and complete but compact on phones',async()=>{
  for(const [width,max] of [[320,90],[390,64],[1440,80]]){
    const {page,context,errors}=await pageFor(width);
    try{
      await page.goto(base+'/ecg/atlas/electrolytes/hyperkalemia',{waitUntil:'networkidle'});await settle(page);
      const footer=page.locator('#ecgReviewFooter');
      const text=await footer.innerText();
      for(const part of ['仅供临床参考，不替代医生判断','参考文献：','更新日期：','审核状态：待审核'])assert(text.includes(part),part);
      const box=await footer.boundingBox();
      assert(box.height<=max,'footer is '+Math.round(box.height)+'px at '+width+'px');
      assert(box.y+box.height<=page.viewportSize().height+1);
      assert.deepEqual(errors,[]);
    }finally{await context.close();}
  }
});

test('long ECG reading pages offer a button back to their contents once it has scrolled away',async()=>{
  for(const width of [390,1440]){
    const {page,context,errors}=await pageFor(width);
    try{
      await page.goto(base+'/ecg/basics',{waitUntil:'networkidle'});await settle(page);
      const button=page.getByRole('button',{name:'回到本页目录'});
      assert.equal(await button.isVisible(),false,'hidden while the contents are on screen');
      await page.evaluate(()=>window.scrollTo(0,document.documentElement.scrollHeight/2));
      await button.waitFor({state:'visible'});
      await button.click();
      await page.waitForFunction(()=>{const r=document.querySelector('nav.ecg-section-links').getBoundingClientRect();return r.top>=0&&r.top<innerHeight;});
      assert.equal(await page.evaluate(()=>document.activeElement.closest('nav')?.className),'ecg-section-links');
      await page.waitForFunction(()=>document.querySelector('.ecg-toc-jump').hidden);
      // In-page navigation to an entry removes it; entry pages keep only their fixed footer.
      await page.evaluate(()=>{const a=document.createElement('a');a.href='/ecg/atlas/arrhythmias/atrial-fibrillation';document.getElementById('ecgApp').appendChild(a);a.click();});
      await page.waitForURL(base+'/ecg/atlas/arrhythmias/atrial-fibrillation');
      await page.evaluate(()=>window.scrollTo(0,document.documentElement.scrollHeight));
      assert.equal(await page.locator('.ecg-toc-jump').count(),0);
      assert.deepEqual(errors,[]);
    }finally{await context.close();}
  }
});

test('ECG draft dossiers keep the basic layer visible, synchronize keyboard folding and keep fixed review metadata readable',async()=>{
  const dossiers=[['arrhythmias','atrial-fibrillation','房颤'],['electrolytes','hyperkalemia','高钾血症'],['pulmonary','pulmonary-embolism','肺栓塞'],['conduction','second-degree-av-block','二度房室传导阻滞'],['pacing','ventricular-pacing','心室起搏心电图'],['arrhythmias','brugada','Brugada 图形'],['ischemia','inferior-stemi','下壁 ST 段抬高型心肌梗死']];
  for(const width of [320,375,768,1440]){
    const {page,context,errors}=await pageFor(width);
    try{
      for(const [category,id,title] of dossiers){
        await page.goto(base+'/ecg/atlas/'+category+'/'+id,{waitUntil:'networkidle'});await settle(page);
        assert.equal(await page.locator('h1').innerText(),title);
        assert(await page.locator('#ecg-basic').isVisible());
        assert.equal(await page.locator('#ecgPeriopLayer').evaluate(element=>element.open),false);
        assert.equal(await page.locator('#ecgLayerToggle').getAttribute('aria-expanded'),'false');
        assert.equal(await page.locator('#ecg-basic svg[role="img"] title').count(),1);
        assert.equal(await page.locator('#ecg-basic img').count(),0);
        const footer=page.locator('#ecgReviewFooter');
        const footerText=await footer.innerText();
        for(const text of ['仅供临床参考，不替代医生判断','参考文献：','待审核'])assert(footerText.includes(text));
        assert.match(footerText,/20\d\d-\d\d-\d\d/);
        assert.doesNotMatch(footerText,/待补充/);
        assert(await page.locator('#ecg-references a[target="_blank"]').count()>=1);
        assert(await footer.evaluate(element=>{const r=element.getBoundingClientRect();return r.top>=0&&r.bottom<=innerHeight+1&&r.left>=0&&r.right<=innerWidth&&getComputedStyle(element).position==='fixed';}));
        await page.locator('#ecgLayerToggle').click();
        assert.equal(await page.locator('#ecgPeriopLayer').evaluate(element=>element.open),true);
        assert.equal(await page.locator('#ecgLayerToggle').getAttribute('aria-expanded'),'true');
        assert(await page.locator('#ecg-basic').isVisible());
        const summary=page.locator('#ecgPeriopLayer summary');await summary.focus();await page.keyboard.press('Enter');await settle(page);
        assert.equal(await page.locator('#ecgLayerToggle').getAttribute('aria-expanded'),'false');
        await summary.focus();await page.keyboard.press('Enter');await settle(page);
        assert.equal(await page.locator('#ecgLayerToggle').getAttribute('aria-expanded'),'true');
        assert.match(await page.locator('#ecgPeriopLayer').innerText(),/对手术时机的影响/);
        assert.match(await page.locator('#ecgPeriopLayer').innerText(),/何时会诊/);
        await page.locator('#ecgFooterReferences a').click();
        await page.waitForFunction(()=>{const r=document.querySelector('#ecg-references').getBoundingClientRect(),footer=document.querySelector('#ecgReviewFooter').getBoundingClientRect(),header=document.querySelector('header').getBoundingClientRect();return r.top>=header.bottom+8&&r.top+48<=footer.top;});
        assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'SVG scrolling stays inside the figure');
        assert(await page.locator('#ecg-basic p').first().evaluate(element=>parseFloat(getComputedStyle(element).fontSize)>=16));
      }
      assert.deepEqual(errors,[]);
    }finally{await context.close();}
  }
});

test('ECG related entries show both directions, own list first, compact on phones',async()=>{
  for(const width of [390,1440]){
    const {page,context,errors}=await pageFor(width);
    try{
      // 高钾血症 lists no related entries itself; entries that list it now appear.
      await page.goto(base+'/ecg/atlas/electrolytes/hyperkalemia',{waitUntil:'networkidle'});
      const links=page.locator('#ecg-related a');
      assert(await links.count()>=1,'entries that point to 高钾血症 are shown');
      // STEMI keeps its own related order first and adds back-links after, without duplicates.
      await page.goto(base+'/ecg/atlas/ischemia/stemi',{waitUntil:'networkidle'});
      const hrefs=await page.locator('#ecg-related a').evaluateAll(items=>items.map(item=>item.getAttribute('href')));
      const own=await page.evaluate(()=>window.HAJIMI_ECG_DATA.entries.find(entry=>entry.id==='stemi').related);
      assert.deepEqual(hrefs.slice(0,own.length).map(href=>href.split('/').pop()),own);
      assert.equal(new Set(hrefs).size,hrefs.length,'no duplicates');
      assert(!hrefs.some(href=>href.endsWith('/stemi')),'no self link');
      if(width<700){
        const box=await page.locator('#ecg-related a').first().boundingBox();
        assert(box.height<=110,'related item is a compact row ('+Math.round(box.height)+'px)');
      }
      await page.locator('#ecg-related a').first().click();
      await page.waitForURL(url=>url.pathname.startsWith('/ecg/atlas/')&&!url.pathname.endsWith('/stemi'));
      assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
      assert.deepEqual(errors,[]);
    }finally{await context.close();}
  }
});

test('ECG atlas lists categories and entries compactly on phones; search still filters them',async()=>{
  for(const width of [320,390,1440]){
    const {page,context,errors}=await pageFor(width);
    try{
      await page.goto(base+'/ecg/atlas',{waitUntil:'networkidle'});
      const entry=page.locator('[data-ecg-entry]:not([hidden]) a').first();
      const category=page.locator('.ecg-category-grid a').first();
      if(width<700){
        assert((await entry.boundingBox()).height<=110,'entry row is compact');
        const [a,b]=await Promise.all([category.boundingBox(),page.locator('.ecg-category-grid a').nth(1).boundingBox()]);
        assert(Math.abs(a.y-b.y)<2,'categories sit two per row');
        assert(await entry.locator('p').evaluate(el=>el.scrollHeight<=parseFloat(getComputedStyle(el).lineHeight)*1.5),'summary is one line');
        assert(await page.evaluate(()=>document.documentElement.scrollHeight)<14000,'atlas page is about half as long');
      }
      await page.getByRole('searchbox',{name:'搜索心电图图谱'}).fill('房颤');
      assert.equal(await page.locator('[data-ecg-entry]:not([hidden])').first().getAttribute('data-ecg-entry'),'atrial-fibrillation');
      await page.locator('[data-ecg-entry]:not([hidden]) a').first().click();
      await page.waitForURL(base+'/ecg/atlas/arrhythmias/atrial-fibrillation');
      assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
      assert.deepEqual(errors,[]);
    }finally{await context.close();}
  }
});

test('classic 12-lead ECGs: gallery, full tracing pages, entry links and search',async()=>{
  for(const width of [390,1440]){
    const {page,context,errors}=await pageFor(width);
    try{
      await page.goto(base+'/ecg/classic',{waitUntil:'networkidle'});
      const cards=page.locator('#ecgApp .ecg-card');
      assert.equal(await cards.count(),await page.evaluate(()=>window.HAJIMI_ECG_CLASSIC.items.length));
      assert(await cards.count()>=45);
      await page.locator('#ecgApp a[href="/ecg/classic/inferior-stemi"]').click();
      await page.waitForURL(base+'/ecg/classic/inferior-stemi');
      assert.equal(await page.locator('h1').innerText(),'急性下壁 ST 段抬高型心肌梗死');
      const svg=page.locator('svg.ecg-twelve');
      assert.equal(await svg.count(),1);
      const labels=await svg.locator('text').allTextContents();
      for(const lead of ['I','II','III','aVR','aVL','aVF','V1','V2','V3','V4','V5','V6'])assert(labels.includes(lead),lead);
      assert.equal(labels.filter(text=>text==='II').length,2,'II appears in the grid and as the rhythm strip');
      assert.match(await page.locator('#ecg-classic-points').innerText(),/对应性 ST 段压低/);
      assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true,'the tracing scrolls inside its own frame');
      // Reciprocity comes from Einthoven's law: III = II − I at every instant.
      assert(await page.evaluate(()=>{const C=window.HAJIMI_ECG_CLASSIC;return [100,1234,5678].every(t=>Math.abs(C.value('inferior-stemi','III',t)-(C.value('inferior-stemi','II',t)-C.value('inferior-stemi','I',t)))<1e-9);}));
      await page.locator('a[href="/ecg/atlas/ischemia/inferior-stemi"]').first().click();
      await page.waitForURL(base+'/ecg/atlas/ischemia/inferior-stemi');
      const layer=page.locator('#ecg-twelve');
      assert.equal(await layer.locator('svg').count(),0,'the entry page draws the tracing only when opened');
      await layer.locator('summary').click();
      await layer.locator('svg.ecg-twelve').waitFor();
      await page.goto(base+'/ecg',{waitUntil:'networkidle'});
      await page.fill('#ecgGlobalSearch','经典心电图 房颤');
      assert.match(await page.locator('#ecgGlobalResults').innerText(),/房颤/);
      assert.deepEqual(errors,[]);
    }finally{await context.close();}
  }
});

test('12-lead reading practice hides the answer, grades a choice and moves to the next tracing',async()=>{
  for(const width of [390,1440]){
    const {page,context,errors}=await pageFor(width);
    try{
      await page.goto(base+'/ecg/classic',{waitUntil:'networkidle'});
      await page.locator('a[href="/ecg/classic/practice"]').click();
      await page.waitForURL(base+'/ecg/classic/practice');
      const box=page.locator('#ecgClassicCase');
      const options=box.locator('input[type="radio"]');
      assert.equal(await options.count(),4);
      const titles=await box.locator('.ecg-option span').allTextContents();
      const svgText=await box.locator('svg.ecg-twelve title, svg.ecg-twelve desc').allTextContents();
      for(const title of titles)assert(!svgText.join(' ').includes(title.slice(3)),'the drawing does not name a diagnosis');
      await box.locator('button[type="submit"]').click();
      assert.equal(await box.locator('.ecg-case-error').isVisible(),true,'asks for a choice first');
      await options.first().check();
      await box.locator('button[type="submit"]').click();
      await box.locator('.ecg-case-verdict').waitFor();
      assert.equal(await box.locator('label.is-answer').count(),1);
      assert(await box.locator('.ecg-case-feedback li').count()>=2,'key points are shown');
      assert.match(await page.locator('#ecgClassicScore').innerText(),/已答 1 份/);
      await page.locator('#ecgClassicNext').click();
      assert.equal(await box.locator('.ecg-case-no').innerText(),'2');
      assert.equal(await box.locator('input:disabled').count(),0);
      assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
      assert.deepEqual(errors,[]);
    }finally{await context.close();}
  }
});

test('ECG tools calculate both QTc formulas and RR heart rate, discard stale results and link to the existing RCRI',async()=>{
  for(const width of [320,1440]){
    const {page,context,errors}=await pageFor(width);
    try{
      await page.goto(base+'/ecg/tools',{waitUntil:'networkidle'});
      await page.locator('#ecgQt').fill('400');await page.locator('#ecgQtRr').fill('800');await page.locator('#ecgQtRr').press('Enter');
      assert.match(await page.locator('#ecgQtResult').innerText(),/Bazett：447 ms/);
      assert.match(await page.locator('#ecgQtResult').innerText(),/Fridericia：431 ms/);
      assert.match(await page.locator('#ecgQtResult').innerText(),/Framingham：431 ms/);
      assert.match(await page.locator('#ecgQtResult').innerText(),/Hodges：426 ms/);
      await page.locator('#ecgQtRr').fill('1000');assert.equal(await page.locator('#ecgQtResult').isVisible(),false);
      await page.getByRole('button',{name:'计算 QTc'}).click();assert.match(await page.locator('#ecgQtResult').innerText(),/Bazett：400 ms/);
      await page.locator('#ecgQtRr').fill('0');await page.getByRole('button',{name:'计算 QTc'}).click();
      assert.match(await page.locator('#ecgQtResult').innerText(),/大于 0/);assert.doesNotMatch(await page.locator('#ecgQtResult').innerText(),/Infinity|NaN|400 ms/);
      await page.locator('#ecgHeartRr').fill('800');await page.getByRole('button',{name:'计算心率'}).click();
      assert.match(await page.locator('#ecgHeartResult').innerText(),/75.0 次\/分/);
      await page.locator('#ecgHeartRr').fill('');await page.getByRole('button',{name:'计算心率'}).click();assert.match(await page.locator('#ecgHeartResult').innerText(),/完整输入/);
      await page.locator('#ecgAxisI').fill('5');await page.locator('#ecgAxisF').fill('-5');await page.getByRole('button',{name:'计算电轴'}).click();
      assert.match(await page.locator('#ecgAxisResult').innerText(),/-45°[\s\S]*左偏/);
      await page.locator('#ecgGridBoxes').fill('5');await page.getByRole('button',{name:'换算间期'}).click();assert.match(await page.locator('#ecgGridResult').innerText(),/200 ms/);
      await page.locator('#ecgSixCount').fill('9');await page.getByRole('button',{name:'按 6 秒法计算'}).click();assert.match(await page.locator('#ecgSixResult').innerText(),/90 次/);
      assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
      await page.getByRole('link',{name:'打开现有 RCRI 工具 →'}).click();
      await page.locator('#dlg').waitFor({state:'visible'});
      assert.match(await page.locator('#dtitle').innerText(),/Revised Cardiac Risk Index/);
      assert.equal(await page.locator('#dbody input[type="checkbox"]').count(),6);
      assert.deepEqual(errors,[]);
    }finally{await context.close();}
  }
});

test('record library cards are real links: href deep links, in-page navigation on click or Enter, new tab with Ctrl',async()=>{
  const {page,context,errors}=await pageFor(390);
  try{
    await page.goto(base+'/bl',{waitUntil:'networkidle'});
    assert.equal(await page.locator('[role="button"].department-card,[role="button"].ortho-disease-card,[role="button"].disease-card,[role="button"].case-search-card,article.department-card').count(),0,'no clickable non-link cards');
    const dept=page.locator('a.library-department-card[href="/bl/puwai"]');
    assert.equal(await dept.count(),1);
    await page.evaluate(()=>{window.__libraryMarker=1;});
    await dept.click();await page.waitForURL(base+'/bl/puwai');
    assert.equal(await page.evaluate(()=>window.__libraryMarker),1,'plain click stays in the page');
    const disease=page.locator('a.disease-card').first();
    assert.match(await disease.getAttribute('href'),/^\/bl\/puwai\/[^/]+$/);
    // Ctrl/⌘/Shift/中键点击：卡片自己的处理器不能拦截（交给浏览器按 href 在新标签页打开），当前页面也不在页内跳转。
    // 不依赖浏览器真的打开新标签页（CI 上新标签页的导航时有时无，见 #158 的 CI）：在文档上记录点击是否已被拦截，
    // 然后由测试自己拦下默认行为，避免真的打开或跳转。
    const href=await disease.getAttribute('href');
    await page.evaluate(()=>{window.__clicks=[];document.addEventListener('click',event=>{if(event.target.closest('a.disease-card')){window.__clicks.push(event.defaultPrevented);event.preventDefault();}});});
    for(const modifiers of [[process.platform==='darwin'?'Meta':'Control'],['Shift']])await disease.click({modifiers});
    await disease.click({button:'middle'});
    // 卡片的点击处理是同步的（要拦截就必须当场 preventDefault），点击返回时结果已经记下，不需要再等。
    assert.deepEqual(await page.evaluate(()=>window.__clicks),[false,false],'modified clicks are left to the browser (middle clicks fire auxclick, not click)');
    assert.equal(new URL(page.url()).pathname,'/bl/puwai','no in-page navigation for modified clicks');
    assert.equal(await page.evaluate(()=>window.__libraryMarker),1);
    // Keyboard: Tab focus + Enter follows the link in-page.
    await disease.focus();await page.keyboard.press('Enter');
    await page.waitForURL(url=>url.pathname===new URL(base+href).pathname);
    assert.equal(await page.evaluate(()=>window.__libraryMarker),1);
    // Orthopaedic index and search results use links too.
    await page.goto(base+'/bl/guke',{waitUntil:'networkidle'});
    const ortho=page.locator('a.ortho-disease-card[href^="/bl/guke/"]');
    assert((await ortho.count())>0);
    await page.goto(base+'/bl?q=%E8%82%9D%E8%84%93%E8%82%BF',{waitUntil:'networkidle'});
    await page.locator('a.case-search-card').first().waitFor();
    assert.match(await page.locator('a.case-search-card').first().getAttribute('href'),/^\/bl\/puwai\//);
    assert.deepEqual(errors,[]);
  }finally{await context.close();}
});

test('classification renders correctly whichever script arrives first (async classification.js vs deferred data)',async()=>{
  const {page,context,errors}=await pageFor(390);
  try{
    for(const [slow,route,check] of [
      ['classification-data','/classification','.class-dept-card'],
      ['classification-data','/classification/guke/femoral-neck','.class-type-detailed'],
      ['classification.js','/classification/guke/femoral-neck','.class-type-detailed'],
      ['classification-detail-v2-lower','/classification/guke/femoral-neck','.class-type-detailed']]){
      await context.unroute('**/*');
      await context.route('**/api/session',route=>route.fulfill({json:{authenticated:false,user:null}}));
      await context.route(url=>new URL(url).pathname.startsWith('/'+slow),async route=>{await new Promise(resolve=>setTimeout(resolve,600));await route.continue();});
      await page.goto(base+route,{waitUntil:'networkidle'});
      await page.locator(check).first().waitFor({state:'attached'});
      assert.doesNotMatch(await page.locator('#classificationApp').innerText(),/暂时无法加载/,slow+' late on '+route);
    }
    assert.deepEqual(errors,[]);
  }finally{await context.close();}
});

test('classification is a separate department-first hub with 17 orthopedic dossiers, references, and deep links',async()=>{
 for(const width of [375,1440]){
  const {page,context,errors}=await pageFor(width);
  try{
    await page.goto(base+'/classification',{waitUntil:'networkidle'});
    assert.equal(await page.locator('.class-dept-card').count(),4);
    assert.equal(await page.locator('a.class-dept-card[href="/classification/guke"]').count(),1);
    assert.equal(await page.locator('.class-dept-card.is-pending').count(),3);
    assert.equal(await page.locator('.class-disease-card').count(),0,'root must first select a department');
    await page.locator('a.class-dept-card[href="/classification/guke"]').click();
    await page.waitForURL(/\/classification\/guke$/);
    assert.equal(await page.locator('.class-disease-card').count(),17);
    assert.equal(await page.locator('.class-area').count(),5);
    await page.locator('#diseaseFilter').fill('Schatzker');
    assert.equal(await page.locator('.class-disease-card:not([hidden])').count(),1);
    await page.locator('#diseaseFilter').fill('');
    await page.locator('a.class-disease-card[href="/classification/guke/femoral-neck"]').click();
    await page.waitForURL(/femoral-neck$/);
    assert.equal(await page.locator('.class-type').count(),4);
    assert.match(await page.locator('#class-images').innerText(),/Figure 1a/);
    assert.match(await page.locator('#class-sources').innerText(),/AAOS/);
    assert.equal(await page.locator('#class-images img').count(),0,'unlicensed clinical radiographs must not be embedded');
    assert.equal(await page.locator('.class-type-detailed .ll-examples img').count(),4);
    await page.goto(base+'/classification/shennei',{waitUntil:'networkidle'});
    assert.match(await page.locator('.class-error').innerText(),/待建设/);
    assert.deepEqual(errors,[]);
  }finally{await context.close();}
 }
});

test('every original orthopedic disease now explains fracture-line morphology and differentiates neighboring types', {timeout:120000}, async()=>{
 const {page,context,errors}=await pageFor(375);
 try{
  const cases=[
   ['femoral-neck',4,'Garden Ⅲ','骨折端'],
   ['intertrochanteric',8,'31A2.2','外侧壁'],
   ['distal-femur',9,'33B3','冠状'],
   ['tibial-plateau',7,'ⅢB型','皮质'],
   ['tibial-shaft',7,'42C3','节段'],
   ['pilon',6,'Rüedi–Allgöwer Ⅲ','粉碎'],
   ['patella',7,'儿童袖套型','软骨'],
   ['proximal-humerus',10,'四部分·外翻嵌插变型','内侧'],
   ['distal-humerus',9,'13C3','关节面'],
   ['clavicle',11,'Neer ⅡC（扩展型）','韧带'],
   ['distal-radius',11,'2R3A2.3','掌'],
   ['scaphoid',10,'Herbert B4','周月骨'],
   ['ankle',3,'Weber B','联合'],
   ['calcaneus',10,'Sanders ⅢBC','CT'],
   ['talus',5,'Hawkins ⅡB（修订）','距下'],
   ['pelvic-ring',8,'LC Ⅲ','对侧'],
   ['acetabulum',10,'联合型·双柱','关节']
  ];
  for(const [id,n,code,feature] of cases){
   await page.goto(base+'/classification/guke/'+id,{waitUntil:'domcontentloaded'});
   // 逐型详情按需加载（P1-3），渲染在 DOMContentLoaded 之后完成。
   await page.locator('#class-types').waitFor();
   const cards=page.locator('.class-type-detailed');
   const actual=await cards.count();
   if(actual!==n){
     const body=await page.locator('#classificationApp').innerText().catch(()=>'app-missing');
     throw new Error('incorrect detail count for '+id+' ('+actual+' instead of '+n+') '+page.url()+'; page='+body.slice(0,400)+'; errors='+errors.join(' // '));
   }
   assert.match(await page.locator('#class-types').innerText(),new RegExp(feature),'missing fracture morphology for '+id);
   assert.equal(await cards.getByRole('heading',{name:code,exact:true}).count(),1,'missing expected subtype '+code);
   assert.equal(await cards.locator('.class-type-treatment').count(),n,'every subtype needs treatment '+id);
   assert.equal(await page.locator('.class-type-navigation a').count(),n,'every subtype needs a jump link '+id);
   assert.equal(await page.locator('.class-treatment-sources').count(),1,'missing treatment scope '+id);
   assert((await page.locator('.class-differentials li').count())>=2,'missing adjacent-type comparisons for '+id);
   assert((await page.locator('.class-classification-refs a').count())>=1,'missing authoritative classification reference for '+id);
   assert.equal(await cards.locator('.ll-examples').count(),n,'a teaching example for each subtype '+id);
   assert.equal(await page.locator('#class-images img').count(),0,'do not embed candidate x-rays without image permission');
   assert.ok(await page.locator('img').evaluateAll(ims=>ims.every(im=>
    im.closest('.ll-examples')&&im.loading==='lazy'&&/^\/assets\/(leg|arm)-thumb-[PLU][0-9-]+-[a-f0-9]{12}\.jpg$/.test(im.getAttribute('src')))),id);
   const spill=await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth+2);
   assert.equal(spill,false,'mobile horizontal overflow at '+id);
  }
  assert.deepEqual(errors,[]);
 }finally{await context.close();}
});

test('inline fracture examples stay next to their subtype and return to the same entry',async()=>{
 for(const width of [390,1440]){
  const {page,context,errors}=await pageFor(width);
  try{
   await page.goto(base+'/classification/guke/femoral-neck#type-3');
   const type=page.locator('#type-3');
   await type.waitFor();
   const tile=type.locator('.ll-examples button');
   assert.equal(await tile.count(),1);
   assert.match(await tile.locator('img').getAttribute('src'),/leg-thumb-L108-03-/);
   assert.equal(await tile.locator('.ll-state').innerText(),'待医学审核');
   await tile.click();
   const dialog=page.locator('.ll-dialog[open]');
   await dialog.locator('img').evaluate(img=>img.decode());
   assert.equal(await dialog.locator('.ll-top strong').innerText(),'L108-03');
   assert.ok(await dialog.getByRole('button',{name:'下一张'}).isDisabled());
   await page.keyboard.press('Escape');
   await dialog.waitFor({state:'hidden'});
   assert.equal(new URL(page.url()).hash,'#type-3');
   assert.ok(await tile.evaluate(b=>document.activeElement===b));
   await page.locator('.class-comparison summary').click();
   assert.equal(await page.locator('.class-comparison tbody tr .ll-examples img').count(),4);
   await page.goto(base+'/classification/guke/upper-limb?q=Garnavos');
   const match=page.locator('.ll-tile').filter({has:page.locator('[data-card="U061-02"]')});
   await match.waitFor();
   assert.match(await match.innerText(),/Garnavos/);
   await match.locator('.ll-card').click();
   assert.match(await dialog.locator('.ll-current').innerText(),/Garnavos · M · 中段/);
   await page.keyboard.press('Escape');
   await dialog.waitFor({state:'hidden'});
   await page.locator('.ll-switch button').last().click();
   const row=page.locator('.ll-comparison').filter({hasText:'M · 中段'});
   const images=row.locator('.ll-examples img');
   assert.equal(await images.count(),2);
   assert.match(await images.nth(1).getAttribute('src'),/arm-thumb-U061-05-/);
   await images.nth(1).click();
   await dialog.locator('img').evaluate(img=>img.decode());
   assert.equal(await dialog.locator('.ll-top strong').innerText(),'U061-05');
   assert.match(await dialog.locator('.ll-side').innerText(),/Garnavos/);
   await page.keyboard.press('Escape');
   await dialog.waitFor({state:'hidden'});
   assert.equal(await page.locator('.ll-tools input').inputValue(),'Garnavos');
   assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
   await page.locator('.ll-tools input').fill('10-B5');
   const empty=page.locator('.ll-comparison').filter({hasText:'Tossy'});
   assert.match(await empty.innerText(),/暂无对应配图/);
   assert.equal(await empty.locator('img').count(),0);
   await page.locator('.ll-tools input').fill('U063-01');
   assert.equal(await page.locator('.ll-card').getAttribute('data-card'),'U063-01');
   await page.locator('.ll-switch button').first().click();
   await page.locator('.ll-tools input').fill('Herbert B2');
   assert.equal(await page.locator('.ll-card[data-card="U033-04"]').count(),1);
   assert.deepEqual(errors,[]);
  }finally{await context.close();}
 }
});

test('patella atlas shows 25 cards without a pending review label and preserves subtype links',async()=>{
  for(const width of [390,1440]){
    const {page,context,errors}=await pageFor(width);
    try{
      const requests=[];
      page.on('request',r=>{if(r.url().includes('/assets/patella-'))requests.push(r.url());});
      const path=base+'/classification/guke/patella';
      await page.goto(path+'#type-7');
      const panel=page.locator('#patella-atlas');
      await panel.locator('summary').waitFor();
      assert.equal(await page.locator('.class-type-detailed').count(),7);
      assert.equal(await panel.locator('img').count(),0);
      assert.equal(requests.length,0);
      assert.equal(await panel.locator('.patella-heading').textContent(),'髌骨骨折教学图谱');
      assert.doesNotMatch(await panel.textContent(),/待医学审核/);
      await panel.locator('summary').click();
      const pic=panel.locator('img');
      assert.equal(await panel.locator('optgroup').count(),6);
      assert.equal(await panel.locator('option').count(),25);
      await pic.waitFor();
      assert.ok(await panel.getByRole('button',{name:'上一张'}).isDisabled());
      for(let i=0;i<25;i++){
        const id=String(i+1).padStart(2,'0');
        if(i)await panel.locator('select').selectOption({index:i});
        await pic.evaluate(el=>el.decode());
        assert.equal(await pic.evaluate(el=>el.naturalWidth),i<15?1050:1400);
        assert.equal(await page.locator('#class-images img').count(),0);
        assert.ok((await pic.getAttribute('src')).startsWith('/assets/patella-'+id+'-'));
        assert.equal(await panel.locator('option:checked').getAttribute('data-card'),id);
        assert.equal(await pic.getAttribute('src'),await panel.locator('a').getAttribute('href'));
      }
      assert.ok(await panel.getByRole('button',{name:'下一张'}).isDisabled());
      await panel.getByRole('button',{name:'上一张'}).click();
      assert.equal(new URL(page.url()).hash,'#patella-24');
      await page.reload();
      await pic.waitFor();
      assert.equal(await panel.locator('select').evaluate(el=>el.selectedIndex),23);
      for(const id of ['01','16','21','15']){
        await page.goto(path+'#patella-'+id);
        await page.waitForFunction(card=>document.querySelector('#patella-atlas option:checked')?.dataset.card===card,id);
        await pic.evaluate(el=>el.decode());
        assert.ok((await pic.getAttribute('src')).startsWith('/assets/patella-'+id+'-'));
      }
      await panel.getByRole('button',{name:'下一张'}).click();
      assert.equal(new URL(page.url()).hash,'#patella-16');
      await pic.evaluate(el=>el.decode());
      assert.ok((await pic.getAttribute('src')).startsWith('/assets/patella-16-'));
      assert.doesNotMatch(await panel.innerText(),/待医学审核/);
      assert.match(await panel.locator('.patella-notice').innerText(),/AI 教学示意/);
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
      await page.goto(base+'/classification/guke/femoral-neck');
      await page.locator('.class-detail-intro').waitFor();
      assert.equal(await panel.count(),0);
      assert.deepEqual(errors,[]);
    }finally{await context.close();}
  }
});

test('upper atlas isolates image requests, keeps its review labels outside the cards and links from disease pages',async()=>{
  for(const width of [390,1440]){
    const {page,context,errors}=await pageFor(width);
    try{
      const seen=[];
      page.on('request',r=>{if(/\/assets\/(upper-atlas|lower-atlas|arm-|leg-)/.test(r.url()))seen.push(r.url());});
      await page.goto(base+'/classification/guke');
      const entry=page.locator('a.upper-entry');
      await entry.waitFor();
      assert.equal(seen.length,0);
      await entry.click();
      await page.locator('.ll-card').first().waitFor();
      assert.equal(await page.locator('.ll-card').count(),24);
      assert.equal(await page.locator('.ll-pending').count(),24);
      assert.equal(seen.filter(url=>url.includes('/assets/arm-U')).length,0);
      assert.match(await page.locator('.ll-intro h1').textContent(),/上肢/);
      await page.locator('.ll-tools input').fill('U063-01');
      await page.locator('.ll-card').click();
      const dialog=page.locator('.ll-dialog[open]');
      await dialog.locator('img').evaluate(img=>img.decode());
      assert.match(await dialog.locator('.ll-side').innerText(),/手术指征/);
      assert.equal(await dialog.locator('.ll-top .ll-state').innerText(),'待医学审核');
      assert.equal(new URL(page.url()).hash,'#upper-U063-01');
      await page.reload();
      assert.equal(await dialog.locator('.ll-top strong').innerText(),'U063-01');
      await page.keyboard.press('Escape');
      await dialog.waitFor({state:'hidden'});
      await page.locator('.ll-tools input').fill('Worland');
      await page.locator('.ll-switch button').last().click();
      await page.locator('.ll-examples button').first().click();
      await dialog.locator('img').evaluate(img=>img.decode());
      assert.match(await dialog.locator('img').getAttribute('src'),/^\/assets\/arm-U022-/);
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
      const exampleId=await dialog.locator('.ll-top strong').innerText();
      await page.keyboard.press('Escape');
      await page.locator('.ll-tools input').fill(exampleId);
      assert.ok(await page.locator('.ll-examples button').filter({hasText:exampleId}).count()>0);
      await page.locator('.ll-tools input').fill('Garnavos');
      const pair=page.locator('.ll-comparison').filter({hasText:'M · 中段'}).locator('.ll-examples button');
      const ids=(await pair.allTextContents()).map(value=>value.split(' · ')[0]);
      assert.equal(ids.length,2);
      await pair.first().click();
      await page.keyboard.press('ArrowRight');
      assert.equal(await dialog.locator('.ll-top strong').innerText(),ids[1]);
      await dialog.getByRole('button',{name:'上一张'}).click();
      assert.equal(await dialog.locator('.ll-top strong').innerText(),ids[0]);
      await page.keyboard.press('Escape');
      await page.goto(base+'/classification/guke/scaphoid#type-1');
      assert.equal(await entry.getAttribute('href'),'/classification/guke/upper-limb?item=33');
      await entry.click();
      await page.locator('.ll-card').first().waitFor();
      assert.ok(await page.locator('.ll-card').evaluateAll(cards=>cards.every(c=>c.dataset.card.startsWith('U033-'))));
      assert.equal(seen.filter(url=>/\/assets\/(lower-atlas|leg-)/.test(url)).length,0);
      assert.deepEqual(errors,[]);
    }finally{await context.close();}
  }
});

test('lower atlas keeps review labels outside images and respects crosswalk and deep links',async()=>{
  for(const width of [390,1440]){
    const {page,context,errors}=await pageFor(width);
    try{
      const path=base+'/classification/guke/lower-limb';
      await page.goto(base+'/classification/guke');
      await page.locator('a.lower-entry').click();
      const first=page.locator('.ll-card').first();
      await first.waitFor();
      assert.equal(await page.locator('.ll-card').count(),24);
      assert.equal(await first.locator('.ll-state').textContent(),'待医学审核');
      await first.click();
      const dialog=page.locator('dialog.ll-dialog[open]');
      await dialog.locator('img').evaluate(el=>el.decode());
      assert.match(await dialog.locator('.ll-side').innerText(),/手术指征/);
      assert.equal(await dialog.locator('.ll-top .ll-state').innerText(),'待医学审核');
      assert.match(new URL(page.url()).hash,/^#lower-L/);
      await page.keyboard.press('ArrowRight');
      const id=await dialog.locator('.ll-top strong').innerText();
      await page.reload();
      assert.equal(await dialog.locator('.ll-top strong').innerText(),id);
      await page.keyboard.press('Escape');
      await dialog.waitFor({state:'hidden'});
      await page.locator('.ll-tools input').fill('Garden');
      assert.match(await first.innerText(),/Garden/);
      await page.locator('.ll-switch button').last().click();
      await page.locator('.ll-comparison').first().waitFor();
      await page.locator('.ll-examples button').first().click();
      await dialog.locator('img').evaluate(el=>el.decode());
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
      await page.goto(path+'?review=approved#lower-P25');
      await dialog.locator('img').evaluate(el=>el.decode());
      assert.match(await dialog.locator('img').getAttribute('src'),/^\/assets\/patella-25-/);
      assert.doesNotMatch(await dialog.innerText(),/待医学审核/);
      await page.goto(base+'/classification/guke/femoral-neck');
      assert.equal(await page.locator('a.lower-entry').getAttribute('href'),'/classification/guke/lower-limb?item=108');
      assert.deepEqual(errors,[]);
    }finally{await context.close();}
  }
});

test('classification subtype search, comparison table and deep anchors work on phones and desktop',async()=>{
 for(const width of [320,375,1440]){
  const {page,context,errors}=await pageFor(width);
  try{
   await page.goto(base+'/classification/guke?q=Hoffa',{waitUntil:'networkidle'});
   assert.equal(await page.locator('.class-disease-card:not([hidden])').count(),1);
   assert.match(await page.locator('.class-disease-card:not([hidden])').innerText(),/股骨远端/);
   await page.locator('#diseaseFilter').fill('Garden IV');
   assert.equal(await page.locator('.class-disease-card:not([hidden])').count(),1,'ASCII roman numerals match the displayed Unicode subtype');
   await page.locator('.class-disease-card:not([hidden])').click();
   await page.locator('.class-type-navigation a').last().click();
   assert.equal(new URL(page.url()).hash,'#type-4');
   assert.equal(await page.evaluate(()=>document.activeElement.id),'type-4');
   await page.reload({waitUntil:'networkidle'});
   assert.equal(await page.evaluate(()=>document.activeElement.id),'type-4','refresh restores deep anchor focus');
   await page.locator('.class-comparison summary').click();
   assert.equal(await page.locator('.class-comparison tbody tr').count(),4);
   assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth+2),false,'open table must not widen the page');
   const type=page.locator('#type-4');
   assert.match(await type.innerText(),/保守条件与处理/);
   assert.match(await type.innerText(),/手术判断/);
   assert.match(await type.innerText(),/可选方案/);
   await type.locator('.class-type-citation').click();
   assert.equal(new URL(page.url()).hash,'#class-treatment-sources');
   assert.match(await page.locator('#class-treatment-sources').innerText(),/55岁/);
   assert.deepEqual(errors,[]);
  }finally{await context.close();}
 }
});

test('homepage search opens shareable clinical results and reset restores department selection',async()=>{
  for(const width of [320,375,1440]){
    const {page,context,errors}=await pageFor(width);
    try{
      const requests=[];page.on('request',request=>requests.push(new URL(request.url()).pathname));
      await page.goto(base+'/',{waitUntil:'networkidle'});
      assert.equal(requests.filter(url=>/^\/(?:catalog-|records-|app-runtime-|department-runtime-)/.test(url)).length,0,'landing stays independent of clinical data');
      const search=page.getByRole('searchbox',{name:'搜索全站资料',exact:true});
      const bounds=await search.boundingBox();assert(bounds.y>0&&bounds.y+bounds.height<900,'homepage search is in the initial viewport');
      assert.equal(await page.locator('.home-quick-grid a').count(),4);
      // A first visit suggests common diseases in place of the empty history.
      const suggested=page.locator('[data-workstation-list="recent"] a.ws-row');
      assert.deepEqual(await suggested.locator('strong').allInnerTexts(),['膝关节骨性关节炎','股骨颈骨折','股骨粗隆间骨折']);
      // "/" jumps to the search box, as on /search.
      await page.locator('body').click({position:{x:2,y:2}});await page.keyboard.press('/');
      assert(await search.evaluate(node=>node===document.activeElement),'"/" focuses the homepage search');
      assert.equal(await search.inputValue(),'','the shortcut key is not typed into the box');
      await search.fill('肝脓肿');await page.locator('.home-search button').click();
      // The homepage box searches every section; record-level search stays one link away.
      await page.waitForURL(/\/search\?q=/);
      await page.locator('.site-search-group a.site-search-more').click();
      await page.waitForURL(/\/bl\?q=/);await page.locator('.case-search-card').waitFor({state:'visible'});
      assert.equal(await page.locator('#searchInput').inputValue(),'肝脓肿');
      assert.equal(await page.locator('.case-search-card').count(),1);
      assert.match(await page.locator('.case-search-card').innerText(),/肝脓肿/);
      await page.locator('.library-guidance summary').click();
      assert(await page.locator('.library-guidance>span').isVisible(),'complete original usage instructions remain accessible');
      assert.match(await page.locator('.library-guidance>span').innerText(),/真实病历必须结合患者实际病史/);
      await page.reload({waitUntil:'networkidle'});await page.locator('.case-search-card').waitFor({state:'visible'});
      assert.equal(await page.locator('#searchInput').inputValue(),'肝脓肿','refresh restores the search query');
      await page.locator('#resetFilters').click();
      assert.equal(new URL(page.url()).searchParams.has('q'),false);
      assert.equal(await page.locator('[data-department]').count(),4);
      assert.equal(await page.locator('#searchInput').inputValue(),'');
      assert.deepEqual(errors,[]);
    }finally{await context.close();}
  }
});

test('every orthopedic card keeps both borders inside its category on phones and computers', {timeout:120000}, async()=>{
  for(const width of [320,375,393,768,1280,1440,1920]) {
    const {page,context,errors}=await pageFor(width);
    try {await page.goto(base+'/bl/guke',{waitUntil:'networkidle'});
      assert.equal(await page.locator('.ortho-disease-card').count(),10);
      const categories=page.locator('.ortho-category');
      for(let i=0;i<await categories.count();i++) {
        await categories.nth(i).scrollIntoViewIfNeeded();await settle(page);
        const cards=await categories.nth(i).evaluate(category=>{
          const parent=category.getBoundingClientRect();
          return [...category.querySelectorAll('.ortho-disease-card')].map(card=>{
            const r=card.getBoundingClientRect();return {left:r.left,right:r.right,parentLeft:parent.left,parentRight:parent.right,scroll:card.scrollWidth,client:card.clientWidth};
          });
        });
        for(const card of cards) {assert(card.left>card.parentLeft&&card.right<card.parentRight,`card border at ${width}px`);
          assert(card.right<width,`right border outside viewport at ${width}px`);assert(card.scroll<=card.client+1,`card text overflow at ${width}px`);}
      }
      assert.deepEqual(errors,[]);
    } finally {await context.close();}
  }
});

async function waitForOrthoCategory(page,key) {
  await page.waitForFunction(key=>{
    const target=document.getElementById('ortho-'+key);
    if(!target)return false;
    const top=target.getBoundingClientRect().top;
    const header=document.querySelector('.library-topbar').getBoundingClientRect().bottom;
    return top>=header+10&&top<=header+20;
  },key,{timeout:5000});
  await settle(page);
  assert(await page.locator('#ortho-'+key+' .ortho-category-head h3').isVisible());
}

test('orthopedic category links land on the selected heading without rebuilding the overview', {timeout:120000},async()=>{
  for(const width of [320,375,393,768,1440]){
    const {page,context,errors}=await pageFor(width,{reducedMotion:'no-preference',isMobile:width<=393,hasTouch:width<=393});
    try{
      await page.goto(base+'/bl/guke',{waitUntil:'networkidle'});
      await page.evaluate(()=>window.categoryOverview=document.querySelector('.ortho-sections'));
      // Jump to the last category first, before earlier cards have been scrolled into view.
      // Categories without templates are hidden, so walk whichever ones are listed.
      const listed=await page.locator('.ortho-jump a').evaluateAll(links=>links.map(link=>link.getAttribute('href').slice('#ortho-'.length)));
      assert(listed.includes('joint')&&listed.includes('trauma')&&listed.includes('soft'));
      assert.equal(await page.locator('.ortho-category').count(),listed.length);
      assert.equal(await page.locator('#sidebar .nav-label').count(),listed.length,'the drawer lists the same categories');
      for(const key of ['soft',...listed]){
        await page.locator('.ortho-jump a[href="#ortho-'+key+'"]').click();
        await waitForOrthoCategory(page,key);
        assert.equal(new URL(page.url()).hash,'#ortho-'+key);
        assert(await page.evaluate(()=>window.categoryOverview===document.querySelector('.ortho-sections')),'a fragment change preserves the existing overview');
      }
      assert.equal(await page.locator('#ortho-soft .ortho-disease-card h3').innerText(),'通用场景');
      assert.deepEqual(errors,[]);
    }finally{await context.close();}
  }
});

test('orthopedic department page reaches the first category quickly on phones',async()=>{
  const {page,context,errors}=await pageFor(390);
  try{
    await page.goto(base+'/bl/guke',{waitUntil:'networkidle'});
    const top=await page.locator('.ortho-sections').evaluate(el=>el.getBoundingClientRect().top+scrollY);
    assert(top<1100,'first category starts at '+Math.round(top)+'px');
    assert.equal(await page.locator('.ortho-stats').isVisible(),false,'duplicate counts are hidden on phones');
    assert.equal(await page.locator('.ortho-hero p').isVisible(),true,'the explanation stays');
    const jump=page.locator('.ortho-jump');
    assert((await jump.boundingBox()).height<=60,'category buttons form one scrolling row');
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
    assert.deepEqual(errors,[]);
  }finally{await context.close();}
});

test('orthopedic category deep links survive refresh and browser history, and open the matching records', {timeout:60000},async()=>{
  for(const width of [375,1440]){
    const {page,context,errors}=await pageFor(width,{reducedMotion:width===375?'no-preference':'reduce',isMobile:width===375,hasTouch:width===375});
    try{
      await page.goto(base+'/bl/guke#ortho-soft',{waitUntil:'networkidle'});
      await waitForOrthoCategory(page,'soft');
      await page.reload({waitUntil:'networkidle'});
      await waitForOrthoCategory(page,'soft');
      const joint=page.locator('.ortho-jump a[href="#ortho-joint"]');
      await joint.focus();await page.keyboard.press('Enter');
      await waitForOrthoCategory(page,'joint');
      await page.goBack();await waitForOrthoCategory(page,'soft');
      await page.goForward();await waitForOrthoCategory(page,'joint');
      await page.goBack();await waitForOrthoCategory(page,'soft');
      await page.locator('#ortho-soft .ortho-disease-card').click();
      await page.locator('#caseWorkspace').waitFor({state:'visible'});
      assert.equal(decodeURIComponent(new URL(page.url()).pathname),'/bl/guke/通用场景');
      assert.match(await page.title(),/通用场景/);
      await page.goBack();await waitForOrthoCategory(page,'soft');
      await page.goForward();await page.locator('#caseWorkspace').waitFor({state:'visible'});
      assert.equal(decodeURIComponent(new URL(page.url()).pathname),'/bl/guke/通用场景');
      assert.deepEqual(errors,[]);
    }finally{await context.close();}
  }
});

test('cross-department search groups templates into complete case files; filters and empty reset work',async()=>{
  const {page,context,errors}=await pageFor(393);
  try {
    await page.goto(base+'/bl',{waitUntil:'networkidle'});
    assert.equal(await page.evaluate(()=>templates.length),0);
    const search=page.getByRole('textbox',{name:'搜索病历模板'});
    await search.fill('肝脓肿');
    await page.waitForFunction(()=>document.querySelector('#resultTitle').textContent.includes('搜索结果'));
    assert.equal(await page.evaluate(()=>templates.length),348);
    assert.equal(await page.locator('.case-search-card').count(),1,'one case entry per disease, not fragmented records');
    assert.match(await page.locator('.case-search-card').first().innerText(),/肝脓肿/);
    assert(await page.locator('.case-search-card').evaluateAll(cards=>cards.every(card=>{
      const r=card.getBoundingClientRect();return r.left>=0&&r.right<=innerWidth&&card.scrollWidth<=card.clientWidth+1;
    })));
    await page.locator('.case-search-card').first().click();
    await page.locator('#caseWorkspace').waitFor({state:'visible'});
    await openRecordDirectory(page);
    assert.match(await page.locator('#caseWorkspace .case-nav-family').first().innerText(),/临床病历/);
    assert.match(await page.locator('#caseWorkspace .case-nav-family').nth(1).innerText(),/知情同意/);
    const chapters=page.locator('#caseWorkspace .case-file-reader > .record-book-section');
    assert((await chapters.count())>1);
    assert.equal(await chapters.filter({visible:true}).count(),await chapters.count(),'a case opens with every chapter visible');
    await page.goto(base+'/bl',{waitUntil:'networkidle'});
    await page.locator('#searchInput').fill('术前');
    await page.waitForFunction(()=>document.querySelectorAll('.case-search-card').length>0);
    const beforeMore=await page.locator('.case-search-card').count();
    const more=page.getByRole('button',{name:'显示更多',exact:true});
    if(await more.isVisible()){
      await more.click();
      assert((await page.locator('.case-search-card').count())>beforeMore,'show more reveals additional cases');
    }else{
      assert(beforeMore<24,'small filtered catalog does not require pagination');
    }
    await page.locator('#searchInput').fill('不存在的资料xyz');
    await page.waitForSelector('#emptyState:visible');
    assert.equal(await page.locator('.case-search-card').count(),0);
    await page.getByRole('button',{name:'重置',exact:true}).click();
    assert.equal(await page.locator('[data-department]').count(),4);
    assert.equal(await page.locator('#searchInput').inputValue(),'');
    await page.locator('#stageFilter').selectOption('术中');
    await page.waitForFunction(()=>document.querySelectorAll('.case-search-card').length>0);
    assert((await page.locator('.case-search-card').count())>0);
    assert.deepEqual(errors,[]);
  } finally {await context.close();}
});

test('department browsing loads only its catalog; record bodies arrive on demand and can retry',async()=>{
  const {page,context,errors}=await pageFor(393);
  try{
    const requests=[];page.on('request',request=>requests.push(new URL(request.url()).pathname));
    await page.goto(base+'/bl/puwai',{waitUntil:'networkidle'});
    assert.equal(await page.evaluate(()=>templates.length),9);
    assert.equal(requests.filter(url=>url.startsWith('/catalog-')).length,1);
    assert(requests.some(url=>url.startsWith('/catalog-puwai-')));assert(!requests.some(url=>url.startsWith('/records-')));
    let failed=false;
    await context.route('**/records-*.json',route=>{if(!failed){failed=true;return route.fulfill({status:503,json:{error:'Temporary failure'}});}return route.continue();});
    await page.locator('[data-disease]').first().click();await page.locator('#retryRecords').waitFor({state:'visible'});
    assert.equal(await page.locator('.record-book-body').count(),0);
    await page.getByRole('button',{name:'重试',exact:true}).click();await page.locator('.record-book-body').first().waitFor({state:'visible'});
    assert((await page.locator('.record-book-body').first().textContent()).length>100);assert.deepEqual(errors,[]);
  }finally{await context.close();}
});

test('search previews show actual matching document names and highlight terms without fetching bodies',async()=>{
  for(const width of [320,1440]){
    const {page,context,errors}=await pageFor(width);
    try{
      const requests=[];page.on('request',request=>requests.push(new URL(request.url()).pathname));
      await page.goto(base+'/bl?q='+encodeURIComponent('tka 术后'),{waitUntil:'networkidle'});
      const cards=page.locator('.case-search-card');await cards.first().waitFor({state:'visible'});
      assert.equal(await cards.count(),3,'standard and both special templates are distinct results');
      const card=cards.first();
      assert.equal(await card.locator('.case-search-code .search-hit').innerText(),'TKA');
      assert((await card.locator('.case-search-matches .search-hit').count())>0);
      const names=await card.locator('.case-search-matches li b').allTextContents();
      const expected=await page.evaluate(()=>createHajimiSearch(templates)({group:'all',stage:'all',type:'all',q:'tka 术后'}).slice(0,3).map(t=>t.short||t.name));
      assert.deepEqual(names,expected);
      assert.equal(requests.filter(url=>url.startsWith('/records-')).length,0,'search stays metadata-only');
      assert(await card.evaluate(element=>element.scrollWidth<=element.clientWidth+1&&element.getBoundingClientRect().right<innerWidth));
      await page.locator('#searchInput').fill('肝脓肿');await page.waitForFunction(()=>document.querySelector('.case-search-card h3')?.textContent==='肝脓肿');
      assert.equal(await page.locator('.case-search-card h3 .search-hit').innerText(),'肝脓肿');
      await page.locator('#searchInput').fill('');await page.locator('#stageFilter').selectOption('术中');
      await page.locator('.case-search-matches').first().waitFor({state:'visible'});
      assert.equal(await page.locator('.case-search-matches h4').first().innerText(),'符合筛选的章节');
      assert.equal(await page.locator('.case-search-card .search-hit').count(),0,'clearing the query clears highlighting');
      assert.deepEqual(errors,[]);
    }finally{await context.close();}
  }
});

test('reading sizes update directory and preview, persist and leave copied and printed records unchanged',async()=>{
  for(const width of [320,375,768,1440]){
    const {page,context,errors}=await pageFor(width,{isMobile:width<=375,hasTouch:width<=375});
    try{
      await context.addInitScript(()=>Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:async text=>{window.copiedClinicalText=text;}}}));
      await page.goto(base+'/bl/guke/TKA',{waitUntil:'networkidle'});
      const current=page.locator('#caseWorkspace .case-active'),body=current.locator('.record-book-body');
      const original=await body.textContent();
      const controls=page.locator('#recordBookToc .reading-font-controls');
      await openRecordDirectory(page);
      for(const size of [18,20,22]){
        await controls.locator('[data-reading-font="'+size+'"]').click();
        assert.equal(await body.evaluate(element=>getComputedStyle(element).fontSize),size+'px');
        assert.equal(await page.locator('.case-nav-item b').first().evaluate(element=>getComputedStyle(element).fontSize),size+'px');
        assert.equal(await controls.locator('[aria-pressed="true"]').count(),1);
        assert.equal(await body.textContent(),original);
      }
      const selected=page.locator('.case-nav-item[aria-current="location"]');
      assert(await selected.locator('.case-nav-current-label').isVisible(),'current selection has a text marker');
      await closeRecordDirectory(page);
      await current.locator('.copy').click();assert.equal(await page.evaluate(()=>window.copiedClinicalText),original);
      await current.locator('.preview').click();
      assert.equal(await page.locator('#previewContent').evaluate(element=>getComputedStyle(element).fontSize),'22px');
      await page.locator('#copyPreview').click();assert.equal(await page.evaluate(()=>window.copiedClinicalText),original);
      assert(await page.locator('#previewDialog').evaluate(dialog=>dialog.scrollWidth<=dialog.clientWidth+1));
      await page.emulateMedia({media:'print'});
      assert.equal(await page.locator('#previewContent').evaluate(element=>getComputedStyle(element).fontSize),'16px');
      assert.equal(await page.locator('#previewDialog .reading-font-slot').isVisible(),false);
      await page.emulateMedia({media:'screen'});await page.locator('#closePreview').click();
      await page.emulateMedia({media:'print'});
      assert.equal(await body.evaluate(element=>getComputedStyle(element).fontSize),'16px');
      assert.equal(await controls.isVisible(),false);
      await page.emulateMedia({media:'screen'});
      await page.reload({waitUntil:'networkidle'});
      assert.equal(await controls.locator('[data-reading-font="22"]').getAttribute('aria-pressed'),'true');
      assert.equal(await body.evaluate(element=>getComputedStyle(element).fontSize),'22px');
      assert.equal(await page.evaluate(()=>localStorage.getItem('hajimi-library-font-v1')),'22');
      assert(await page.locator('#caseWorkspace').evaluate(element=>element.scrollWidth<=element.clientWidth+1));
      assert.deepEqual(errors,[]);
    }finally{await context.close();}
  }
});

test('reading preferences synchronize between tabs and remain usable with invalid or blocked storage',async()=>{
  const {page,context,errors}=await pageFor(375);
  try{
    await page.goto(base+'/bl/guke/TKA',{waitUntil:'networkidle'});
    await page.evaluate(()=>localStorage.setItem('hajimi-library-font-v1','999; color:red'));
    await page.reload({waitUntil:'networkidle'});
    assert.equal(await page.locator('#recordBookToc [data-reading-font="18"]').getAttribute('aria-pressed'),'true');
    const other=await context.newPage();await other.goto(base+'/bl/puwai/'+encodeURIComponent('肝脓肿'),{waitUntil:'networkidle'});
    await openRecordDirectory(other);
    await other.locator('#recordBookToc [data-reading-font="20"]').click();
    await page.waitForFunction(()=>document.querySelector('#recordBookToc [data-reading-font="20"]').getAttribute('aria-pressed')==='true');
    await closeRecordDirectory(other);
    await other.locator('.record-book-section.case-active .preview').click();
    assert.equal(await other.locator('#previewContent').evaluate(element=>getComputedStyle(element).fontSize),'20px');
    await other.locator('#previewDialog [data-reading-font="22"]').click();
    await page.waitForFunction(()=>document.querySelector('#recordBookToc [data-reading-font="22"]').getAttribute('aria-pressed')==='true');
    await other.evaluate(()=>localStorage.removeItem('hajimi-library-font-v1'));
    await page.waitForFunction(()=>document.querySelector('#recordBookToc [data-reading-font="18"]').getAttribute('aria-pressed')==='true');
    assert.deepEqual(errors,[]);
  }finally{await context.close();}
  const blocked=await pageFor(320);
  try{
    await blocked.context.addInitScript(()=>{Storage.prototype.getItem=function(){throw new DOMException('Blocked','SecurityError');};Storage.prototype.setItem=function(){throw new DOMException('Blocked','SecurityError');};});
    await blocked.page.goto(base+'/bl/guke/TKA',{waitUntil:'networkidle'});
    await openRecordDirectory(blocked.page);
    await blocked.page.locator('#recordBookToc [data-reading-font="22"]').click();
    assert.equal(await blocked.page.locator('.case-active .record-book-body').evaluate(element=>getComputedStyle(element).fontSize),'22px');
    assert.equal(await blocked.page.locator('#recordBookToc .reading-font-note').innerText(),'仅本页生效');
    assert(await blocked.page.locator('#recordBookToc .reading-font-note').isVisible());
    assert.deepEqual(blocked.errors,[]);
  }finally{await blocked.context.close();}
});

test('a slow earlier disease request cannot replace the newer selection',async()=>{
  const {page,context,errors}=await pageFor(1440);
  try{
    await page.goto(base+'/bl/guke',{waitUntil:'networkidle'});
    const url=await page.evaluate(()=>window.HAJIMI.manifest.bodies['骨科\0TKA']);
    // 全膝的正文先扣住，等全髋显示出来再放行，保证它一定晚到。
    let release;const held=new Promise(resolve=>{release=resolve;});
    await context.route('**'+url,async route=>{await held;await route.continue();});
    await page.locator('[data-ortho-route="TKA"]').click();await page.locator('[data-ortho-route="THA"]').click();
    await page.waitForFunction(()=>document.querySelector('#resultTitle').textContent.includes('全髋'));
    release();
    // 等迟到的全膝正文真正载入完（和页面等的是同一个载入过程），再确认显示的仍是全髋。
    await page.evaluate(async()=>{await window.HAJIMI.ensureGroup('骨科','TKA');await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));});
    assert((await page.locator('#resultTitle').innerText()).includes('全髋'));
    assert.match(await page.title(),/全髋/);assert.deepEqual(errors,[]);
  }finally{await context.close();}
});

test('patient summary stays hidden until supplied and disappears after clearing',async()=>{
  const {page,context,errors}=await pageFor(375);
  try {await page.goto(base+'/bl',{waitUntil:'networkidle'});assert.equal(await page.locator('#patientStrip').isVisible(),false);
    await page.getByRole('button',{name:'患者信息',exact:true}).click();
    await page.locator('#patientForm input[name="name"]').fill('示例患者');
    await page.locator('#savePatient').click();assert(await page.locator('#patientStrip').isVisible());
    assert((await page.locator('#patientStrip').innerText()).includes('示例患者'));
    await page.getByRole('button',{name:'患者信息',exact:true}).click();await page.locator('#clearPatientBtn').click();
    assert.equal(await page.locator('#patientStrip').isVisible(),false);assert.deepEqual(errors,[]);
  }finally{await context.close();}
});

test('disease favorites persist, recent visits deduplicate and another tab reflects removal',async()=>{
  for(const width of [375,1440]){
    const {page,context,errors}=await pageFor(width);
    try{
      await page.goto(base+'/bl/guke/TKA',{waitUntil:'networkidle'});
      await page.getByRole('button',{name:'患者信息',exact:true}).click();await page.locator('#patientForm input[name="name"]').fill('仅会话内的示例姓名');await page.locator('#savePatient').click();
      const favorite=page.locator('#favoriteDisease');await favorite.click();assert.equal(await favorite.getAttribute('aria-pressed'),'true');
      await page.reload({waitUntil:'networkidle'});assert.equal(await favorite.getAttribute('aria-pressed'),'true');
      await page.goto(base+'/bl/guke/THA',{waitUntil:'networkidle'});
      const other=await context.newPage();await other.goto(base+'/bl',{waitUntil:'networkidle'});
      const columns=other.locator('#libraryPersonal .personal-column');assert.equal(await columns.nth(0).locator('a').count(),1);assert.equal(await columns.nth(1).locator('a').count(),2);
      assert.match(await columns.nth(1).locator('a').first().innerText(),/全髋/);
      const saved=await page.evaluate(()=>JSON.parse(localStorage.getItem('hajimi-library-personal-v1')));
      for(const value of [...saved.favorites,...saved.recent])assert.deepEqual(Object.keys(value).sort(),['department','group']);
      assert(!JSON.stringify(saved).includes('示例姓名'));
      await page.goto(base+'/bl/guke/TKA',{waitUntil:'networkidle'});
      await other.getByRole('button',{name:'取消收藏 全膝关节置换',exact:true}).click();await page.waitForFunction(()=>document.getElementById('favoriteDisease').getAttribute('aria-pressed')==='false');
      await other.getByRole('button',{name:'清空最近访问',exact:true}).click();assert.equal(await columns.nth(1).locator('a').count(),0);
      assert(await other.locator('#libraryPersonal').evaluate(panel=>panel.scrollWidth<=panel.clientWidth+1));assert.deepEqual(errors,[]);
    }finally{await context.close();}
  }
});

test('blocked browser storage leaves favorites usable in the current page',async()=>{
  const {page,context,errors}=await pageFor(375);
  try{
    await context.addInitScript(()=>{Storage.prototype.getItem=function(){throw new DOMException('Blocked','SecurityError');};Storage.prototype.setItem=function(){throw new DOMException('Blocked','SecurityError');};});
    await page.goto(base+'/bl/guke/TKA',{waitUntil:'networkidle'});await page.locator('#favoriteDisease').click();
    assert.equal(await page.locator('#favoriteDisease').getAttribute('aria-pressed'),'true');
    await page.locator('#departmentBack').click();await page.locator('#departmentBack').click();await page.locator('#libraryPersonal').waitFor();
    assert.match(await page.locator('.personal-storage-status').innerText(),/暂不允许保存/);assert.equal(await page.locator('#libraryPersonal .personal-column').first().locator('a').count(),1);
    assert.deepEqual(errors,[]);
  }finally{await context.close();}
});

test('Chinese composition completes before search results are replaced',async()=>{
  const {page,context}=await pageFor();
  try {await page.clock.install();await page.goto(base+'/bl',{waitUntil:'networkidle'});
    await page.locator('#searchInput').evaluate(input=>{input.value='肝脓肿';input.dispatchEvent(new InputEvent('input',{bubbles:true,isComposing:true}));});
    // 用可控时钟立即跑完 1 秒内到期的定时器：组字期间如果排了刷新，这里就会执行并被发现。
    await page.clock.runFor(1000);assert.equal(await page.locator('[data-department]').count(),4);
    await page.locator('#searchInput').dispatchEvent('compositionend');await page.waitForFunction(()=>document.querySelector('#resultTitle').textContent.includes('搜索结果'));
    assert((await page.locator('#templateGrid').innerText()).includes('肝脓肿'));
  } finally {await context.close();}
});

test('keyboard skip link, named dialogs and Enter calculation are usable',async()=>{
  const {page,context,errors}=await pageFor();
  try {await page.goto(base+'/tools',{waitUntil:'networkidle'});await page.keyboard.press('Tab');assert(await page.getByRole('link',{name:'跳到主要内容'}).evaluate(e=>e===document.activeElement));
    await page.keyboard.press('Enter');assert.equal(await page.evaluate(()=>document.activeElement.tagName),'MAIN');
    for(const [name,fields,result]of [
      ['打开 成人 BMI',{h:'180',w:'81'},/25\.0/],
      ['打开 体表面积 · Mosteller',{h:'180',w:'81'},/2\.01/],
      ['打开 阴离子间隙',{na:'140',cl:'104',hco3:'24'},/12/],
      ['打开 平均动脉压 MAP',{sbp:'120',dbp:'80'},/93\.3/],
      ['打开 休克指数 Shock Index',{hr:'90',sbp:'120'},/0\.75/]
    ]) {await page.getByRole('button',{name,exact:true}).click();assert(await page.locator('#dlg').isVisible());
      assert.equal(await page.evaluate(()=>document.activeElement.tagName),'INPUT');
      for(const [id,value]of Object.entries(fields))await page.locator('#'+id).fill(value);
      await page.keyboard.press('Enter');assert.match(await page.getByRole('status').filter({has:page.locator('strong')}).innerText(),result);await page.keyboard.press('Escape');}
    assert.deepEqual(errors,[]);
  } finally {await context.close();}
});

test('duty drafts survive refresh, export accurate handoffs and remain isolated to the tab',async()=>{
  for(const width of [320,375,1440]){
    const {page,context,errors}=await pageFor(width);
    try{
      const requests=[];page.on('request',request=>requests.push(new URL(request.url()).pathname));
      await page.goto(base+'/duty',{waitUntil:'networkidle'});assert(!requests.some(url=>url.startsWith('/catalog-')||url.startsWith('/records-')||url==='/api/content'));
      await page.locator('[data-check]').first().check();await page.locator('#dutyTaskForm input[name="title"]').fill('核对待回报检查');await page.locator('#dutyTaskForm input[name="due"]').fill('2020-01-01T09:00');await page.getByRole('button',{name:'添加待办',exact:true}).click();
      await page.locator('#dutyTaskForm input[name="title"]').fill('整理交班材料');await page.getByRole('button',{name:'添加待办',exact:true}).click();await page.getByRole('checkbox',{name:'完成 整理交班材料',exact:true}).check();await page.locator('#dutyNotes').fill('复评后更新交班记录');
      await page.reload({waitUntil:'networkidle'});assert(await page.locator('[data-check]').first().isChecked());assert.equal(await page.locator('#dutyTaskCount').innerText(),'1 项待办');assert.match(await page.locator('.time-due').innerText(),/时间已到/);assert.equal(await page.locator('#dutyNotes').inputValue(),'复评后更新交班记录');
      assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
      await page.getByRole('button',{name:'生成交班摘要',exact:true}).click();const summary=await page.locator('#dutySummaryText').inputValue();assert.match(summary,/交班核对：1 \/ 12 项/);assert.match(summary,/未完成事项：\n□ 核对待回报检查/);assert.match(summary,/已完成事项：\n✓ 整理交班材料/);assert.match(summary,/复评后更新交班记录/);
      const downloading=page.waitForEvent('download');await page.getByRole('button',{name:'下载文本',exact:true}).click();const download=await downloading;assert.equal(fs.readFileSync(await download.path(),'utf8'),summary);await page.keyboard.press('Escape');
      await page.evaluate(()=>window.dispatchEvent(new Event('beforeprint')));await page.emulateMedia({media:'print'});assert(await page.locator('#dutyPrintSummary').isVisible());assert.match(await page.locator('#dutyPrintSummary').innerText(),/核对待回报检查/);assert.equal(await page.locator('.duty-tasks').isVisible(),false);await page.emulateMedia({media:'screen'});
      const another=await context.newPage();await another.goto(base+'/duty',{waitUntil:'networkidle'});assert.equal(await another.locator('#dutyTaskList li').count(),0);assert.equal(await another.locator('#dutyNotes').inputValue(),'');assert.equal(await page.evaluate(()=>localStorage.getItem('hajimi-duty-session-v1')),null);
      page.once('dialog',dialog=>dialog.accept());await page.getByRole('button',{name:'清空本班草稿',exact:true}).click();assert.equal(await page.locator('#dutyTaskList li').count(),0);assert.equal(await page.locator('#dutyNotes').inputValue(),'');assert.deepEqual(errors,[]);
    }finally{await context.close();}
  }
});

test('duty tool links open the requested calculator, and blocked storage or clipboard is explained',async()=>{
  const {page,context,errors}=await pageFor(375);
  try{
    await context.addInitScript(()=>{Storage.prototype.setItem=function(){throw new DOMException('Blocked','SecurityError');};Object.defineProperty(navigator,'clipboard',{value:{writeText:async()=>{throw new Error('Blocked');}}});});
    await page.goto(base+'/duty',{waitUntil:'networkidle'});await page.locator('#dutyNotes').fill('示例交班备注');assert(await page.locator('#dutyStorageStatus').isVisible());
    await page.locator('#dutySummaryButton').click();await page.locator('#dutyCopy').click();assert.match(await page.locator('#dutyCopyStatus').innerText(),/系统复制/);await page.keyboard.press('Escape');
    await page.getByRole('link',{name:/NEWS2/}).click();await page.getByRole('dialog',{name:'NEWS2',exact:true}).waitFor({state:'visible'});assert.deepEqual(errors,[]);
    await page.goto(base+'/tools?tool=constructor',{waitUntil:'networkidle'});assert.equal(await page.locator('#dlg').isVisible(),false);
  }finally{await context.close();}
});

test('disease navigation starts at the top, preserves record content and chapter anchors',async()=>{
  const {page,context,errors}=await pageFor(1440);
  try {await page.goto(base+'/bl/guke',{waitUntil:'networkidle'});await page.locator('.ortho-disease-card').first().click();
    await page.locator('.record-book-body').first().waitFor({state:'visible'});
    assert.equal(await page.evaluate(()=>scrollY),0);assert.match(await page.title(),/全膝关节置换/);
    assert((await page.locator('.record-book-body').first().textContent()).length>100);
    const link=page.locator('.record-book-toc a').nth(10);await link.click();await settle(page);
    const selected=page.locator(await link.getAttribute('href'));assert(await selected.isVisible());assert.equal(await link.getAttribute('aria-current'),'location');assert.equal(await page.locator('#caseWorkspace .case-file-reader > .record-book-section:visible').count(),await page.locator('#caseWorkspace .case-file-reader > .record-book-section').count());
    await page.emulateMedia({media:'print'});assert.equal(await page.locator('.record-book-toc').evaluate(e=>getComputedStyle(e).display),'none');
    assert.equal(await page.locator('.record-book-body').first().evaluate(e=>getComputedStyle(e).fontSize),'16px');assert.deepEqual(errors,[]);
  } finally {await context.close();}
});

test('record library department and disease cards are compact on phones',async()=>{
  for(const width of [360,390,1440]){
    const {page,context,errors}=await pageFor(width);
    try{
      await page.goto(base+'/bl',{waitUntil:'networkidle'});
      const dept=page.locator('.library-department-card').first();
      const d=await dept.boundingBox();
      if(width<640){
        assert(d.height<=190,'department card '+Math.round(d.height)+'px');
        const [icon,title]=await Promise.all([dept.locator('.department-icon').boundingBox(),dept.locator('h3').boundingBox()]);
        assert(title.x>=icon.x+icon.width,'title sits right of the icon');
      }else assert(d.height>=250,'desktop department card keeps its size');
      await dept.click();
      await page.waitForURL(base+'/bl/guke');
      const card=page.locator('.ortho-disease-card').first();await card.waitFor();
      if(width<640)assert((await card.boundingBox()).height<=260,'disease card is compact');
      assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
      assert.deepEqual(errors,[]);
    }finally{await context.close();}
  }
});

test('legacy chapter URLs and same-name TKA numeric/stable identities survive refresh on desktop and phone',async()=>{
  for(const width of [375,1440]){
    const {page,context,errors}=await pageFor(width);
    try{
      const missing=[];page.on('response',response=>{if(response.status()>=400&&new URL(response.url()).origin===base)missing.push(response.url());});
      await page.goto(base+'/bl/guke/TKA#record-0-入院记录',{waitUntil:'networkidle'});
      assert.equal(await page.locator('#caseWorkspace .case-active').getAttribute('id'),'record-0-入院记录');
      await page.goto(base+'/bl/guke/TKA#record-999-入院记录',{waitUntil:'networkidle'});
      assert.equal(await page.locator('#caseWorkspace .case-active').getAttribute('id'),'record-0-入院记录','a changed presentation ordinal still resolves the unique original chapter');
      const links=await page.evaluate(()=>[5159,5359,5360].map(id=>{
        const record=window.HAJIMI.findRecord(id),stable=window.HAJIMI.findRecord('clinical-v1-r'+String(id).padStart(6,'0'));
        const article=[...document.querySelectorAll('.record-book-section')].find(a=>templates[Number(a.dataset.recordIndex)]===record);
        return {id,same:record===stable,name:record.name,key:record.specialCaseKey||null,anchor:article?.id,body:article?.querySelector('.record-book-body')?.textContent};
      }));
      assert.deepEqual(links.map(item=>item.key),[null,'tka-special-wound-202607','tka-special-hemarthrosis-202609']);
      for(const link of links){
        assert(link.same);assert(link.anchor);assert.equal(link.name,'全膝关节置换 · 出院当天查房记录');
        await page.goto(base+'/bl/guke/TKA#'+encodeURIComponent(link.anchor),{waitUntil:'networkidle'});
        const article=page.locator('[id="'+link.anchor+'"]');assert(await article.isVisible());
        assert.equal(await article.locator('.record-book-body').textContent(),link.body);
        await page.reload({waitUntil:'networkidle'});assert(await article.isVisible());
        assert.equal(await page.evaluate(id=>window.HAJIMI.findRecord(id)._id,link.id),link.id);
      }
      assert.deepEqual(missing,[]);assert.deepEqual(errors,[]);
    }finally{await context.close();}
  }
});

test('complete records stay visible while directory jumps, scrolling and refresh update the current chapter',async()=>{
  for(const width of [320,375,768,1440]){
    const {page,context,errors}=await pageFor(width,{isMobile:width<=375,hasTouch:width<=375});
    try{
      await page.goto(base+'/bl/guke/TKA',{waitUntil:'networkidle'});
      const records=page.locator('#caseWorkspace .case-file-reader > .record-book-section');
      const ids=await records.evaluateAll(items=>items.map(item=>item.id));
      const original=await records.first().locator('.record-book-body').textContent();
      const current=page.locator('#caseWorkspace .case-file-reader > .case-active');
      const visibleAll=async()=>assert.equal(await records.filter({visible:true}).count(),ids.length);
      assert(ids.length>2);await visibleAll();
      assert.equal(await current.getAttribute('id'),ids[0]);
      assert(await page.locator('#casePrevious').isDisabled());
      assert.equal(await page.locator('#caseDirectoryPanel').evaluate(element=>element.open),width>720);
      assert.equal(await page.locator('#caseShowAll,#caseShowSelectedBottom').count(),0);
      await page.locator('#caseNext').click();await settle(page);
      assert.equal(await current.getAttribute('id'),ids[1]);await visibleAll();
      assert.equal(decodeURIComponent(new URL(page.url()).hash.slice(1)),ids[1]);
      assert(await current.locator('h3').evaluate(element=>element===document.activeElement));
      const header=await page.locator('.library-topbar').boundingBox();
      assert((await current.boundingBox()).y>=header.y+header.height+10,'chapter clears the measured header');
      await records.nth(2).evaluate(element=>element.scrollIntoView({block:'start'}));await settle(page);
      assert.equal(await current.getAttribute('id'),ids[2],'manual scrolling updates the directory marker');
      if(width<=720){
        const directory=await page.locator('#recordBookToc').boundingBox();
        assert(directory.y>=header.y+header.height,'mobile directory stays below the header');
        await page.locator('#caseDirectorySummary').click();
      }
      await page.locator('[data-case-record="'+ids.at(-1)+'"]').click();await settle(page);
      assert.equal(await current.getAttribute('id'),ids.at(-1));await visibleAll();
      assert.equal(await page.locator('#caseDirectoryPanel').evaluate(element=>element.open),width>720,'mobile directory closes after a jump');
      await page.reload({waitUntil:'networkidle'});
      assert.equal(await current.getAttribute('id'),ids.at(-1),'refresh restores the anchored chapter');await visibleAll();
      await page.locator('.case-file-bottom-nav').scrollIntoViewIfNeeded();await settle(page);
      assert(await page.locator('#caseNextBottom').isDisabled());
      assert(await page.locator('.case-file-bottom-actions button:visible').evaluateAll(buttons=>buttons.every(button=>{
        const r=button.getBoundingClientRect(),text=document.createRange();text.selectNodeContents(button);
        return r.left>=0&&r.right<=innerWidth&&r.height>=48&&text.getClientRects().length===1;
      })),`readable bottom actions at ${width}px`);
      await page.locator('#casePreviousBottom').click();await settle(page);
      assert.equal(await current.getAttribute('id'),ids.at(-2));await visibleAll();
      // 病历目录 sits below the last chapter: scrolling down to reach it rightly moves the
      // reading position. Reach it first and let the marker settle, so the check below is
      // about opening the directory, not about whether the click beat the next frame.
      await page.locator('#caseBackToDirectory').scrollIntoViewIfNeeded();await settle(page);
      const beforeDirectory=await current.getAttribute('id');
      assert([ids.at(-2),ids.at(-1)].includes(beforeDirectory));
      await page.locator('#caseBackToDirectory').click();await settle(page);
      assert(await page.locator('#caseDirectoryPanel').evaluate(element=>element.open));
      assert.equal(await current.getAttribute('id'),beforeDirectory,'opening the directory keeps the current chapter');
      const directoryTop=(await page.locator('#recordBookToc').boundingBox()).y,topbar=await page.locator('.library-topbar').boundingBox();
      assert(directoryTop>=topbar.y+topbar.height-1,`directory heading stays on screen at ${width}px`);
      assert(await page.locator('.case-nav-item[aria-current="location"]').evaluate(element=>{
        const r=element.getBoundingClientRect(),parent=element.closest('aside').getBoundingClientRect();
        return element===document.activeElement&&r.top>=parent.top&&r.bottom<=parent.bottom;
      }),'directory action focuses the visible current chapter');
      if(width<=720){await page.keyboard.press('Escape');assert.equal(await page.locator('#caseDirectoryPanel').evaluate(element=>element.open),false);}
      await page.evaluate(()=>{window.print=()=>{};});await page.locator('#printWholeRecord').click();await visibleAll();
      await page.emulateMedia({media:'print'});await visibleAll();
      assert.equal(await page.locator('.case-file-bottom-nav').isVisible(),false);
      assert.equal(await page.locator('#previewDialog').isVisible(),false);
      assert.equal(await records.first().locator('.record-book-body').evaluate(element=>getComputedStyle(element).fontSize),'16px');
      await page.emulateMedia({media:'screen'});await visibleAll();
      assert.equal(await records.first().locator('.record-book-body').textContent(),original);
      await records.first().locator('.preview').click();
      assert.equal(await page.locator('#previewContent').evaluate(element=>getComputedStyle(element).fontSize),'18px');
      await page.emulateMedia({media:'print'});
      assert(await page.locator('#previewContent').isVisible());
      assert.equal(await records.filter({visible:true}).count(),0,'preview printing excludes the complete case file');
      assert.deepEqual(errors,[]);
    }finally{await context.close();}
  }
});

test('failed content loading keeps administrator editing unavailable',async()=>{
  const {page,context,errors}=await pageFor();
  try {await context.route('**/api/session',route=>route.fulfill({json:{authenticated:true,user:'fixture-admin'}}));
    await context.route('**/api/content',route=>route.fulfill({status:503,json:{error:'Temporary storage failure'}}));
    await page.goto(base+'/bl/guke/TKA',{waitUntil:'networkidle'});await page.locator('.record-book-section .preview').first().click();
    assert.equal(await page.locator('#cmsEditTemplate,#cmsAddCase').count(),0);assert((await page.locator('#toast').textContent()).includes('加载失败'));assert.deepEqual(errors,[]);
  } finally {await context.close();}
});

test('failed template saves preserve the draft and preview; successful retry carries the loaded revision',async()=>{
  const {page,context,errors}=await pageFor(393);
  try{
    await context.route('**/api/session',route=>route.fulfill({json:{authenticated:true,user:'fixture-admin'}}));
    let writes=0,payload;
    await context.route('**/api/content',route=>{
      if(route.request().method()==='PUT'){
        payload=route.request().postDataJSON();writes++;
        return route.fulfill(writes===1?{status:503,json:{error:'备份失败，未保存'}}:{json:{...payload,revision:'fixture-v2'}});
      }
      return route.fulfill({json:{version:1,revision:'fixture-v1',templateOverrides:{},cases:[]}});
    });
    await page.goto(base+'/bl/guke/TKA',{waitUntil:'networkidle'});await page.locator('.record-book-section .preview').first().click();
    const before=await page.locator('#previewContent').innerText();await page.getByRole('button',{name:'编辑正文',exact:true}).click();
    await page.locator('#cmsEditBody').fill('测试草稿：保存失败后仍保留。');await page.getByRole('button',{name:'保存修改',exact:true}).click();
    await page.waitForSelector('#cmsEditError:visible');assert.equal(payload.revision,'fixture-v1');
    assert.equal(await page.locator('#cmsEditBody').inputValue(),'测试草稿：保存失败后仍保留。');assert.equal(await page.locator('#previewContent').innerText(),before);
    await page.getByRole('button',{name:'保存修改',exact:true}).click();await page.waitForSelector('#cmsEditDialog:not([open])',{state:'attached'});
    assert.equal(await page.locator('#previewContent').innerText(),'测试草稿：保存失败后仍保留。');assert.deepEqual(errors,[]);
  }finally{await context.close();}
});

test('administrator can download a backup and restore it with revision protection on phones and computers',async()=>{
  for(const width of [375,1440]){
    const {page,context,errors}=await pageFor(width);
    try{
      await context.route('**/api/session',route=>route.fulfill({json:{authenticated:true,user:'fixture-admin'}}));
      let revision='fixture-v1',restored=false,restorePayload;
      const backup={id:'1791500000000-550e8400-e29b-41d4-a716-446655440000',createdAt:'2026-10-09T00:00:00Z',user:'fixture-admin',action:'save',templateCount:1,caseCount:0};
      await context.route('**/api/content',route=>route.fulfill({json:{version:1,revision,templateOverrides:restored?{}:{sample:{body:'Fixture record'}},cases:[]}}));
      await context.route(/\/api\/content\?feed=history/,route=>{
        if(route.request().method()==='POST'){restorePayload=route.request().postDataJSON();revision='fixture-v2';restored=true;return route.fulfill({json:{ok:true}});}
        if(new URL(route.request().url()).searchParams.has('id'))return route.fulfill({json:{version:1,templateOverrides:{},cases:[]}});
        return route.fulfill({json:{revision,history:[backup]}});
      });
      await page.goto(base+'/admin',{waitUntil:'networkidle'});await page.waitForSelector('.admin-history-item');
      assert.equal(await page.locator('#overrideCount').innerText(),'1');
      const downloadEvent=page.waitForEvent('download');await page.getByRole('button',{name:'下载当前资料备份',exact:true}).click();
      assert.match((await downloadEvent).suggestedFilename(),/^hajimi-content-.*\.json$/);
      page.once('dialog',dialog=>dialog.accept());await page.getByRole('button',{name:'恢复此版本',exact:true}).click();
      await page.waitForFunction(()=>document.querySelector('#overrideCount').textContent==='0');assert.deepEqual(restorePayload,{id:backup.id,revision:'fixture-v1'});
      assert(await page.locator('.admin-history-item').evaluateAll(items=>items.every(item=>item.getBoundingClientRect().right<=innerWidth)));
      assert.deepEqual(errors,[]);
    }finally{await context.close();}
  }
});

test('central management searches, paginates, edits templates and cases, and maintains image references',async()=>{
  for(const width of [320,1440]){
    const {page,context,errors}=await pageFor(width);
    try{
      let data={version:1,revision:'fixture-v1',templateOverrides:{'示例病种 · 入院记录':{body:'原有自定义正文'}},cases:Array.from({length:54},(_,index)=>({id:'case-'+index,template:'示例病种 · 入院记录',title:'案例 '+index,description:'经过脱敏的说明',published:index!==0,images:index<2?['cases/shared.jpg']:[],createdAt:'2026-01-01T00:00:00Z'}))},writes=0,uploads=[];
      await context.route('**/api/session',route=>route.fulfill({json:{authenticated:true,user:'fixture-admin'}}));
      await context.route(/\/api\/content\?feed=history/,route=>route.fulfill({json:{revision:data.revision,history:[]}}));
      await context.route('**/api/content',route=>{
        if(route.request().method()==='PUT'){const next=route.request().postDataJSON();assert.equal(next.revision,data.revision);writes++;data={...next,revision:'fixture-v'+(writes+1)};}
        return route.fulfill({json:data});
      });
      await context.route('**/api/upload',route=>{uploads.push(route.request().postDataJSON());return route.fulfill({json:{pathname:'cases/new-upload.jpg'}});});
      await context.route('**/api/image?*',route=>route.fulfill({status:404,body:''}));
      await page.goto(base+'/admin',{waitUntil:'networkidle'});await page.locator('#managerList .manager-item').waitFor();
      assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));await page.getByRole('button',{name:'编辑正文',exact:true}).click();assert(await page.getByRole('button',{name:'保存正文',exact:true}).evaluate(button=>button.getBoundingClientRect().bottom<=innerHeight));await page.locator('#managedTemplateBody').fill('更新后的自定义正文');await page.getByRole('button',{name:'保存正文',exact:true}).click();await page.waitForSelector('#managedTemplateDialog:not([open])',{state:'attached'});await page.waitForFunction(()=>!document.getElementById('managerControls').disabled);assert.equal(data.templateOverrides['示例病种 · 入院记录'].body,'更新后的自定义正文');
      page.once('dialog',dialog=>dialog.accept());await page.getByRole('button',{name:'恢复默认',exact:true}).click();await page.waitForFunction(()=>document.getElementById('overrideCount').textContent==='0');assert.equal(Object.keys(data.templateOverrides).length,0);
      await page.locator('#managerKind').selectOption('cases');assert.equal(await page.locator('#managerList .manager-item').count(),50);await page.locator('#managerMore').click();assert.equal(await page.locator('#managerList .manager-item').count(),54);await page.locator('#managerPublish').selectOption('draft');assert.equal(await page.locator('#managerList .manager-item').count(),1);
      await page.getByRole('button',{name:'编辑案例',exact:true}).click();await page.locator('#managedCaseForm input[name="title"]').fill('脱敏演示案例');await page.locator('#managedCaseForm textarea[name="description"]').fill('更新后的案例说明');await page.locator('#managedCaseForm input[name="published"]').check();await page.getByRole('button',{name:'移除引用',exact:true}).click();
      const png=await page.evaluate(()=>{const canvas=document.createElement('canvas');canvas.width=2000;canvas.height=1000;canvas.getContext('2d').fillRect(0,0,2000,1000);return canvas.toDataURL('image/png').split(',')[1];});
      await page.locator('#managedCaseForm input[name="images"]').setInputFiles({name:'演示图片.png',mimeType:'image/png',buffer:Buffer.from(png,'base64')});await page.getByRole('button',{name:'保存案例',exact:true}).click();await page.waitForSelector('#managedCaseDialog:not([open])',{state:'attached'});await page.waitForFunction(()=>!document.getElementById('managerControls').disabled);
      assert.equal(uploads.length,1);assert.equal(uploads[0].type,'image/jpeg');assert.deepEqual([...Buffer.from(uploads[0].data,'base64').subarray(0,3)],[255,216,255]);
      const size=await page.evaluate(async data=>{const image=await createImageBitmap(new Blob([Uint8Array.from(atob(data),char=>char.charCodeAt(0))],{type:'image/jpeg'}));const size=[image.width,image.height];image.close();return size;},uploads[0].data);assert.deepEqual(size,[1800,900]);
      assert.equal(data.cases.length,54);assert.equal(data.cases[0].published,true);assert.equal(data.cases[0].createdAt,'2026-01-01T00:00:00Z');assert.deepEqual(data.cases[0].images,['cases/new-upload.jpg']);assert.deepEqual(data.cases[1].images,['cases/shared.jpg']);
      await page.locator('#managerKind').selectOption('images');assert.equal(await page.locator('#managerList .manager-item').count(),2);await page.locator('#managerSearch').fill('shared');assert.equal(await page.locator('#managerList .manager-item').count(),1);assert.match(await page.locator('#managerList').innerText(),/1 个案例引用/);
      assert(await page.locator('#managerList .manager-item').evaluateAll(rows=>rows.every(row=>row.scrollWidth<=row.clientWidth+1&&row.getBoundingClientRect().right<=innerWidth)));
      await page.getByRole('button',{name:/案例 1 · 管理引用/}).click();assert.equal(await page.locator('#managedCaseForm input[name="title"]').inputValue(),'案例 1');await page.keyboard.press('Escape');
      await page.locator('#managerKind').selectOption('cases');await page.locator('#managerPublish').selectOption('all');await page.locator('#managerSearch').fill('脱敏演示案例');assert.equal(await page.locator('#managerList .manager-item').count(),1);page.once('dialog',dialog=>dialog.accept());await page.getByRole('button',{name:'删除案例',exact:true}).click();await page.waitForFunction(()=>document.getElementById('caseCount').textContent==='53');assert.equal(data.cases.some(item=>item.id==='case-0'),false);assert.deepEqual(errors,[]);
    }finally{await context.close();}
  }
});

test('central editor preserves a conflicting draft and exports it without overwriting newer data',async()=>{
  const {page,context,errors}=await pageFor(375);
  try{
    const name='示例病种 · 入院记录';let attempts=0,lastPayload;
    await context.route('**/api/session',route=>route.fulfill({json:{authenticated:true,user:'fixture-admin'}}));
    await context.route(/\/api\/content\?feed=history/,route=>route.fulfill({json:{revision:'fixture-v1',history:[]}}));
    await context.route('**/api/content',route=>{if(route.request().method()==='PUT'){attempts++;lastPayload=route.request().postDataJSON();return route.fulfill({status:409,json:{error:'资料已在其他页面更新'}});}return route.fulfill({json:{version:1,revision:'fixture-v1',templateOverrides:{[name]:{body:'旧正文'}},cases:[]}});});
    await page.goto(base+'/admin',{waitUntil:'networkidle'});await page.getByRole('button',{name:'编辑正文',exact:true}).click();await page.locator('#managedTemplateBody').fill('待核对的编辑草稿');await page.getByRole('button',{name:'保存正文',exact:true}).click();await page.waitForSelector('#managedTemplateError:visible');assert.equal(lastPayload.revision,'fixture-v1');assert.equal(await page.locator('#managedTemplateBody').inputValue(),'待核对的编辑草稿');assert.match(await page.locator('#managedTemplateError').innerText(),/下载本次草稿/);
    const downloading=page.waitForEvent('download');await page.getByRole('button',{name:'下载本次草稿',exact:true}).click();const downloaded=JSON.parse(fs.readFileSync(await (await downloading).path(),'utf8'));assert.deepEqual(downloaded,{template:name,body:'待核对的编辑草稿'});
    await page.getByRole('button',{name:'保存正文',exact:true}).click();await page.waitForFunction(()=>!document.querySelector('#managedTemplateForm button[type=submit]').disabled);assert.equal(attempts,2);assert.equal(lastPayload.revision,'fixture-v1');assert.deepEqual(errors,[]);
  }finally{await context.close();}
});

test('case retry reuses an uploaded image and logout clears private lists and editor drafts',async()=>{
  const {page,context,errors}=await pageFor(375);
  try{
    let authenticated=true,uploads=0,writes=0,data={version:1,revision:'fixture-v1',templateOverrides:{},cases:[{id:'private-case',template:'示例模板',title:'私有案例',description:'私有草稿说明',published:false,images:[]}]};
    await context.route('**/api/session',route=>{if(route.request().method()==='DELETE'){authenticated=false;return route.fulfill({json:{ok:true}});}return route.fulfill({json:{authenticated,user:'fixture-admin'}});});await context.route(/\/api\/content\?feed=history/,route=>route.fulfill({json:{revision:data.revision,history:[]}}));
    await context.route('**/api/content',route=>{if(route.request().method()==='PUT'){writes++;if(writes===1)return route.fulfill({status:503,json:{error:'备份失败，未保存'}});data={...route.request().postDataJSON(),revision:'fixture-v2'};}return route.fulfill({json:data});});
    await context.route('**/api/upload',route=>{uploads++;return route.fulfill({json:{pathname:'cases/upload-once.jpg'}});});await context.route('**/api/image?*',route=>route.fulfill({status:404}));
    await page.goto(base+'/admin',{waitUntil:'networkidle'});await page.locator('#managerKind').selectOption('cases');await page.getByRole('button',{name:'编辑案例',exact:true}).click();const png=await page.evaluate(()=>{const canvas=document.createElement('canvas');canvas.width=2;canvas.height=2;return canvas.toDataURL('image/png').split(',')[1];});await page.locator('#managedCaseForm input[name="images"]').setInputFiles({name:'retry.png',mimeType:'image/png',buffer:Buffer.from(png,'base64')});await page.locator('#managedCaseForm input[name="title"]').fill('保留的案例草稿');await page.getByRole('button',{name:'保存案例',exact:true}).click();await page.waitForSelector('#managedCaseError:visible');assert.equal(uploads,1);assert.equal(await page.locator('#managedCaseForm input[name="title"]').inputValue(),'保留的案例草稿');assert.equal(data.cases[0].title,'私有案例');
    await page.getByRole('button',{name:'保存案例',exact:true}).click();await page.waitForSelector('#managedCaseDialog:not([open])',{state:'attached'});await page.waitForFunction(()=>!document.getElementById('managerControls').disabled);assert.equal(uploads,1);assert.deepEqual(data.cases[0].images,['cases/upload-once.jpg']);assert.equal(data.cases[0].published,false);
    await page.getByRole('button',{name:'退出登录',exact:true}).click();await page.waitForSelector('#loginPanel:visible');assert.equal(await page.locator('#managerList .manager-item').count(),0);assert.equal(await page.locator('#managedCaseForm input[name="title"]').inputValue(),'');assert.equal(await page.locator('#managedCaseForm textarea[name="description"]').inputValue(),'');assert.equal(await page.locator('#managedCaseImages img').count(),0);assert.deepEqual(errors,[]);
  }finally{await context.close();}
});

test('failed admin reads disable management; late responses after logout cannot expose private data',async()=>{
  const {page,context,errors}=await pageFor(375);
  try{
    await context.route('**/api/session',route=>route.fulfill({json:{authenticated:true,user:'fixture-admin'}}));
    await context.route('**/api/content',route=>route.fulfill({status:503,json:{error:'资料读取失败'}}));await context.route(/\/api\/content\?feed=history/,route=>route.fulfill({status:503,json:{error:'历史读取失败'}}));
    await page.goto(base+'/admin',{waitUntil:'networkidle'});assert(await page.locator('#adminDataError').isVisible());assert.equal(await page.locator('#overrideCount').innerText(),'—');assert(await page.locator('#managerSearch').isDisabled());assert(await page.locator('#managerControls').evaluate(element=>element.disabled));assert(await page.locator('#downloadCurrent').isDisabled());assert.equal(await page.locator('#managerList .manager-item').count(),0);
    let release,authenticated=true;const pending=new Promise(resolve=>release=resolve);
    await context.route('**/api/session',route=>{if(route.request().method()==='DELETE'){authenticated=false;return route.fulfill({json:{ok:true}});}return route.fulfill({json:{authenticated,user:'fixture-admin'}});});
    await context.route('**/api/content',async route=>{await pending;return route.fulfill({json:{version:1,revision:'fixture-v1',templateOverrides:{private:{body:'私有模板正文'}},cases:[{id:'private',template:'private',title:'私有案例标题',published:false}]}});});
    await context.route(/\/api\/content\?feed=history/,async route=>{await pending;return route.fulfill({json:{revision:'fixture-v1',history:[]}});});
    await page.reload({waitUntil:'domcontentloaded'});await page.waitForSelector('#dashboardPanel:not([hidden])');await page.getByRole('button',{name:'退出登录',exact:true}).click();await page.waitForSelector('#loginPanel:visible');release();await page.waitForLoadState('networkidle');
    assert.equal(await page.locator('#dashboardPanel').isVisible(),false);assert.equal(await page.locator('#managerList .manager-item').count(),0);assert.equal(await page.locator('#managedTemplateBody').inputValue(),'');assert(!((await page.locator('body').innerText()).includes('私有案例标题')));assert.deepEqual(errors,[]);
  }finally{await context.close();}
});

test('record pages: same five-entry navigation, bottom tabs on phones, patient and sign-in controls in the header',async()=>{
  for(const width of [360,390,700,768,1280]){
    const {page,context,errors}=await pageFor(width);
    try{
      await page.goto(base+'/bl/guke/'+encodeURIComponent('股骨转子间骨折'),{waitUntil:'networkidle'});
      const nav=page.locator('#libraryShell nav[aria-label="主导航"]');
      assert.deepEqual(await nav.locator('a').allInnerTexts(),['工作台','临床','资料','学习','我的']);
      const active=nav.locator('a.active');
      assert.equal(await active.getAttribute('href'),'/clinical');
      const box=await active.boundingBox();
      assert(box&&box.width>0&&box.x>=0&&box.x+box.width<=width,'the current destination is shown in the navigation');
      assert.equal(await page.locator('#patientBtn').isVisible(),true);
      assert.equal(await page.locator('#libraryShell [data-auth-slot] [data-cms-login]').isVisible(),true);
      const [header,bar]=await Promise.all([page.locator('#libraryShell .library-topbar').boundingBox(),nav.boundingBox()]);
      if(width<=720){
        const viewport=await page.evaluate(()=>({width:document.documentElement.clientWidth,height:innerHeight}));
        // Pages that reserve a scrollbar gutter (styles.css) leave it beside fixed bars when scrollbars are not overlaid.
        assert(Math.abs(bar.y+bar.height-viewport.height)<2&&bar.x<=0&&bar.width>=viewport.width-16,`phones: tab bar along the bottom edge (${JSON.stringify(bar)} in ${JSON.stringify(viewport)})`);
      }else{
        assert(bar.y>=header.y-1&&bar.y+bar.height<=header.y+header.height+1,'wider screens: navigation inside the header');
      }
      assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
      assert.deepEqual(errors,[]);
    }finally{await context.close();}
  }
});

test('library logout reports failures, then removes unpublished cases and clears their editor drafts',async()=>{
  const {page,context,errors}=await pageFor(375);
  try{
    let logouts=0;await context.route('**/api/session',route=>{if(route.request().method()==='DELETE'){logouts++;return route.fulfill(logouts===1?{status:503,json:{error:'暂不可用'}}:{json:{ok:true}});}return route.fulfill({json:{authenticated:true,user:'fixture-admin'}});});
    await context.route('**/api/content',async route=>{const name=await page.evaluate(()=>templates[+document.querySelector('.record-book-section .preview').dataset.index].name);return route.fulfill({json:{version:1,revision:'fixture-v1',templateOverrides:{},cases:[{id:'private',template:name,title:'未发布测试案例',description:'待清理的私有草稿',published:false,images:[]},{id:'public',template:name,title:'公开案例',published:true,images:[]}]}});});
    await page.goto(base+'/bl/guke/TKA',{waitUntil:'networkidle'});await page.locator('.record-book-section .preview').first().click();const privateCase=page.locator('.cms-case-card').filter({hasText:'未发布测试案例'});await privateCase.getByRole('button',{name:'编辑：未发布测试案例',exact:true}).click();assert.equal(await page.locator('#cmsCaseForm input[name="title"]').inputValue(),'未发布测试案例');await page.keyboard.press('Escape');await page.keyboard.press('Escape');
    await page.locator('#libraryShell [data-cms-logout]').click();await page.waitForFunction(()=>document.getElementById('toast').textContent.includes('退出失败'));assert.match(await page.locator('#toast').innerText(),/退出失败/);assert(await page.locator('#libraryShell [data-cms-badge]').isVisible());
    await page.locator('#libraryShell [data-cms-logout]').click();await page.waitForSelector('#libraryShell [data-cms-login]:not([hidden])');assert.equal(await page.locator('#cmsCaseForm input[name="title"]').inputValue(),'');assert.equal(await page.locator('#cmsCaseForm textarea[name="description"]').inputValue(),'');
    await page.locator('.record-book-section .preview').first().click();assert.equal(await privateCase.count(),0);assert.match(await page.locator('#cmsCases').innerText(),/公开案例/);assert.equal(await page.locator('#cmsEditTemplate,#cmsAddCase').count(),0);assert.deepEqual(errors,[]);
  }finally{await context.close();}
});

test('clinical tools: category chips jump to a group, follow search, and phone cards stay compact',async()=>{
  for(const width of [390,1440]){
    const {page,context,errors}=await pageFor(width);
    try{
      await page.goto(base+'/tools',{waitUntil:'networkidle'});
      const chips=page.locator('.tool-jump a');
      const sections=await page.locator('.section:has(.card)').count();
      assert.equal(await chips.count(),sections,'one chip per tool group');
      const kidney=chips.filter({hasText:'肾功能'});
      await kidney.click();
      const target=page.locator(await kidney.getAttribute('href'));
      await page.waitForFunction(id=>{const r=document.querySelector(id).getBoundingClientRect();return r.top>=0&&r.top<innerHeight/2;},await kidney.getAttribute('href'));
      assert.match(await target.locator('h2').innerText(),/肾功能/);
      await page.locator('#formulaSearch').fill('eGFR');
      assert.equal(await chips.filter({hasText:'体格与基础'}).isVisible(),false,'groups without matches lose their chip');
      assert.equal(await kidney.isVisible(),true);
      await page.locator('#formulaSearch').fill('');
      if(width<640){
        const box=await page.locator('.card[data-tool="bmi"]').boundingBox();
        assert(box.height<=170,'phone tool cards are compact ('+Math.round(box.height)+'px)');
      }
      await page.locator('.card[data-tool="bmi"]').click();
      await page.locator('#dlg').waitFor({state:'visible'});
      assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
      assert.deepEqual(errors,[]);
    }finally{await context.close();}
  }
});

test('signed-in clinical headers, preview actions and editors remain usable on narrow and short screens',async()=>{
  for(const [width,height]of [[320,740],[375,812],[812,375],[1024,600]]){
    const {page,context,errors}=await pageFor(width,{viewport:{width,height},isMobile:width<400,hasTouch:width<400});
    try{
      await context.route('**/api/session',route=>route.fulfill({json:{authenticated:true,user:'fixture-admin'}}));
      await context.route('**/api/content',async route=>{
        const name=await page.evaluate(()=>templates[+document.querySelector('.record-book-section .preview').dataset.index].name);
        return route.fulfill({json:{version:1,revision:'fixture-v1',templateOverrides:{},cases:[{id:'long-title',template:name,title:'界面演示'+ 'A'.repeat(180),description:'https://example.invalid/'+ 'b'.repeat(240),published:true,images:[]}]}});
      });
      await page.goto(base+'/bl/guke/TKA',{waitUntil:'networkidle'});await settle(page);
      assert(await page.locator('.library-brand-copy strong').evaluate(element=>element.clientWidth>=element.scrollWidth),`visible signed-in title at ${width}px`);
      if(width<=900){
        await page.locator('#menuBtn').click();await settle(page);
        const header=await page.locator('.library-topbar').boundingBox(),drawer=await page.locator('#sidebar').boundingBox();
        assert(drawer.y>=header.y+header.height-1);assert(drawer.y+drawer.height<=height+1);
        await page.emulateMedia({media:'print'});assert.equal(await page.locator('#sidebar').isVisible(),false);assert.equal(await page.locator('#drawerMask').isVisible(),false);assert.equal(await page.evaluate(()=>getComputedStyle(document.body).overflow),'visible');
        await page.emulateMedia({media:'screen'});await page.keyboard.press('Escape');
      }
      await openRecordDirectory(page);
      await page.locator('.record-book-toc a').first().click();await settle(page);
      const record=await page.locator('#caseWorkspace .case-active').boundingBox(),header=await page.locator('.library-topbar').boundingBox();
      assert(record.y>=header.y+header.height+10,`case directory clears the signed-in header at ${width}px`);
      assert.equal(await page.locator('#caseWorkspace .case-active .record-book-body').evaluate(element=>getComputedStyle(element).fontSize),'18px');
      await page.locator('.record-book-section .preview').first().click();await settle(page);
      assert(await page.locator('.preview-tools button').evaluateAll(buttons=>buttons.every(button=>{
        const text=document.createRange();text.selectNodeContents(button);const r=button.getBoundingClientRect(),dialog=button.closest('dialog').getBoundingClientRect();
        return text.getClientRects().length===1&&r.height>=44&&r.left>=dialog.left&&r.right<=dialog.right;
      })),`readable preview buttons at ${width}px`);
      await page.locator('#cmsCases').scrollIntoViewIfNeeded();await settle(page);
      assert(await page.locator('.cms-case-card').evaluate(element=>element.scrollWidth<=element.clientWidth+1));
      if(width<400){
        const tools=await page.locator('.preview-tools').boundingBox(),head=await page.locator('#previewDialog .modal-head').boundingBox();
        assert(tools.y>=head.y+head.height-1,'sticky controls stay below the complete preview title');
      }
      await page.locator('#cmsEditTemplate').click();await settle(page);
      const editor=page.locator('#cmsEditDialog');
      assert.equal(await page.locator('#cmsEditBody').evaluate(element=>getComputedStyle(element).fontSize),'16px');
      const save=await editor.getByRole('button',{name:'保存修改',exact:true}).boundingBox(),dialog=await editor.boundingBox();
      assert(save.y>=dialog.y&&save.y+save.height<=dialog.y+dialog.height,`save is visible at ${width} × ${height}`);
      assert(await editor.evaluate(element=>element.scrollWidth<=element.clientWidth+1));
      await page.keyboard.press('Escape');await page.locator('#cmsAddCase').click();await settle(page);
      assert.equal(await page.locator('#cmsCaseForm input[name="title"]').evaluate(element=>getComputedStyle(element).fontSize),'16px');
      assert(await page.locator('#cmsCaseDialog').evaluate(element=>element.scrollWidth<=element.clientWidth+1));
      await page.keyboard.press('Escape');await page.keyboard.press('Escape');assert.deepEqual(errors,[]);
    }finally{await context.close();}
  }
});

test('pathway hero is compact on phones: metrics in one row, buttons never overflow',async()=>{
  for(const width of [320,360,390,1440]){
    const {page,context,errors}=await pageFor(width);
    try{
      await page.goto(base+'/pathway',{waitUntil:'networkidle'});
      const metrics=page.locator('.pathway-hero-metrics > div');
      const boxes=await metrics.evaluateAll(items=>items.map(item=>item.getBoundingClientRect().top));
      if(width<640)assert.equal(new Set(boxes.map(Math.round)).size,1,'four metrics share one row');
      for(const button of await page.locator('.pathway-hero-actions > *').all()){
        assert(await button.evaluate(el=>el.scrollWidth<=el.clientWidth+1),'button text fits at '+width+'px');
      }
      if(width===390){
        // Was about 1218px before the compact hero.
        const top=await page.locator('.pathway-main:not([hidden])').evaluate(el=>el.getBoundingClientRect().top+scrollY);
        assert(top<1100,'pathway content starts at '+Math.round(top)+'px');
      }
      assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
      assert.deepEqual(errors,[]);
    }finally{await context.close();}
  }
});

test('pathway directory selections and direct links leave their title cards below the current header',async()=>{
  for(const [width,height]of [[320,740],[375,812],[812,375],[1024,600],[1440,900]]){
    const {page,context,errors}=await pageFor(width,{viewport:{width,height},isMobile:width<400,hasTouch:width<400});
    try{
      await page.goto(base+'/pathway',{waitUntil:'networkidle'});await page.locator('#jumpTka').click();await settle(page);
      for(const target of ['#tkaPathway','#dynamicPathway']){
        if(target==='#dynamicPathway')await page.locator('[data-key="tha"]').click();await settle(page);
        const card=await page.locator(target+' .pathway-title-card').boundingBox(),header=await page.locator('header').boundingBox();
        assert(card.y>=header.y+header.height+10,`unobscured pathway title at ${width} × ${height}`);
        if(width>820){const sidebar=await page.locator('.pathway-sidebar').boundingBox();assert(sidebar.y>=header.y+header.height+10);assert(sidebar.y+sidebar.height<=height+1);}
      }
      await page.goto(base+'/pathway?p=tha',{waitUntil:'networkidle'});await settle(page);
      const card=await page.locator('#dynamicPathway .pathway-title-card').boundingBox(),header=await page.locator('header').boundingBox();assert(card.y>=header.y+header.height+10);
      assert.deepEqual(errors,[]);
    }finally{await context.close();}
  }
});

test('the highlighted destination stays visible after loading and resizing each standalone page',async()=>{
  const {page,context,errors}=await pageFor(320);
  try{
    for(const [route,hub] of [['/tools','/clinical'],['/admin','/personal'],['/pathway','/clinical'],['/duty','/clinical']]){
      await page.setViewportSize({width:320,height:740});await page.goto(base+route,{waitUntil:'networkidle'});
      for(const width of [320,768,1440,375]){
        await page.setViewportSize({width,height:740});await settle(page);
        const active=page.locator('header nav a.active');
        assert.equal(await active.getAttribute('href'),hub,route);
        const box=await active.boundingBox();
        assert(box&&box.x>=0&&box.x+box.width<=width&&box.y>=0&&box.y+box.height<=740,`visible highlighted destination on ${route} at ${width}px`);
        assert.equal(await page.evaluate(()=>scrollY),0,'the navigation does not scroll the page');
        assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
      }
      assert.equal(await page.locator('header nav a').count(),5);
    }
    assert.deepEqual(errors,[]);
  }finally{await context.close();}
});

test('phones: bottom-anchored controls and the end of each page stay clear of the tab bar',async()=>{
  const {page,context,errors}=await pageFor(390);
  try{
    await page.goto(base+'/ecg/atlas/arrhythmias/atrial-fibrillation',{waitUntil:'networkidle'});
    const [footer,tabs]=await Promise.all([page.locator('#ecgReviewFooter').boundingBox(),page.locator('header nav').boundingBox()]);
    assert(Math.abs(footer.y+footer.height-tabs.y)<2,'the ECG review footer sits directly on the tab bar');
    for(const route of ['/tools','/labs','/pathway','/duty','/note','/admin','/classification','/bl/guke']){
      await page.goto(base+route,{waitUntil:'networkidle'});
      // Lazily rendered sections (content-visibility) change the page height while scrolling: repeat until it settles.
      for(let attempt=0;attempt<20;attempt++){
        await page.evaluate(()=>window.scrollTo({top:document.documentElement.scrollHeight,behavior:'instant'}));await settle(page);
        if(await page.evaluate(()=>Math.abs(scrollY+innerHeight-document.documentElement.scrollHeight)<2))break;
      }
      // The page's own top-level blocks (not content inside panels that scroll on their own).
      const last=await page.evaluate(()=>{
        const nav=document.querySelector('nav[aria-label="主导航"]:not(.ws-nav)').getBoundingClientRect();
        const shell=document.querySelector('#libraryShell:not([hidden])')||document.body;
        const blocks=[...shell.querySelectorAll(':scope > *, :scope > .page > *, :scope > .page > * > main > *, :scope > main > *')]
          .filter(element=>{const r=element.getBoundingClientRect(),style=getComputedStyle(element);
            return r.height>0&&!['fixed','absolute','sticky'].includes(style.position)&&!element.matches('nav,header,script,dialog,aside,[hidden]');});
        return {bottom:Math.max(...blocks.map(element=>element.getBoundingClientRect().bottom)),tabs:nav.top};
      });
      assert(last.bottom<=last.tabs+1,`${route}: the last content ends above the tab bar (${last.bottom} > ${last.tabs})`);
    }
    assert.deepEqual(errors,[]);
  }finally{await context.close();}
});

test('elements carrying the hidden attribute are never displayed, and the password result appears only after generating',async()=>{
  for(const width of [375,1440]){
    const {page,context,errors}=await pageFor(width);
    try{
      for(const route of ['/','/bl','/bl/guke','/bl/guke/TKA','/classification','/ecg','/pathway','/tools','/duty','/admin','/admin/password']){
        await page.goto(base+route,{waitUntil:'networkidle'});
        const shown=await page.evaluate(()=>[...document.querySelectorAll('[hidden]')].filter(element=>getComputedStyle(element).display!=='none').map(element=>element.id||element.className));
        assert.deepEqual(shown,[],route+' shows hidden elements');
      }
      assert(!await page.locator('#hashResult').isVisible());
      await page.locator('#pw1').fill('correct horse battery');
      await page.locator('#pw2').fill('correct horse battery');
      await page.locator('#hashForm button[type=submit]').click();
      await page.locator('#hashResult').waitFor({state:'visible'});
      assert.match(await page.getByLabel('密码校验码').inputValue(),/^pbkdf2\$/);
      assert.deepEqual(errors,[]);
    }finally{await context.close();}
  }
});

test('reviewed TKA chronology and specified operative design survive chapter copying on phone and desktop',async()=>{
 for(const width of [375,1440]){
  const {page,context,errors}=await pageFor(width);
  try{
   await page.goto(base+'/bl/guke/TKA',{waitUntil:'networkidle'});
   const chapters=page.locator('#caseWorkspace .case-file-reader > .record-book-section');
   await chapters.first().locator('.record-book-body').waitFor();
   await page.evaluate(()=>Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:async value=>{window.__reviewCopy=value;}}}));
   for(const [name,expected] of [['术后第1天病程',/120mL[^。；]*本日未拔管/],['术后第2天病程',/55mL[^。；]*本日未拔管/],['术后第3天病程',/09:30拔除引流管/],['出院当天查房记录',/术后第14天/],['手术记录',/后交叉韧带保留型/]]){
    const chapter=page.locator(DOCS).filter({has:page.getByRole('heading',{name,exact:true})});
    const text=await chapter.locator('.record-book-body').textContent();assert.match(text,expected);
    assert(!text.includes('右膝切口及引流/拔管过程平稳'));
    await page.evaluate(()=>{window.__reviewCopy=null;});
    await chapter.getByRole('button',{name:DOC_COPY}).click();
    await page.waitForFunction(()=>typeof window.__reviewCopy==='string');
    assert.equal(await page.evaluate(()=>window.__reviewCopy),text);
   }
   assert.deepEqual(errors,[]);
  }finally{await context.close();}
 }
});

test('TKA full stay keeps forty records in 21 chapters, daily POD1-14 merged in order with exact copying',async()=>{
 for(const width of [375,1440]){
  const {page,context,errors}=await pageFor(width);
  try{
   await page.goto(base+'/bl/guke/TKA',{waitUntil:'networkidle'});
   const chapters=page.locator(DOCS);
   assert.equal(await page.locator('#caseWorkspace .case-file-reader > .record-book-section').count(),21);
   assert.equal(await chapters.count(),40);
   const merged=page.locator('#record-group-postop-days');
   assert.equal(await merged.locator('h3').textContent(),'术后病程（第1–14天）');
   assert.equal(await page.locator('#record-group-admission-rounds .record-merged-part').count(),3);
   const titles=await docTitles(page);
   const texts=await docBodies(page);
   assert(texts.every(t=>t.startsWith('【虚构教学标准病例')));
   assert(!texts.some(t=>/VAS|NRS|疼痛评分/.test(t)));
   assert(titles.indexOf('手术日术前查房记录')<titles.indexOf('手术记录'));
   assert(titles.indexOf('术后第2天病程')<titles.indexOf('术后第2天晚间右下肢静脉超声结果分析记录'));
   assert(titles.indexOf('术后第2天晚间右下肢静脉超声结果分析记录')<titles.indexOf('术后第3天病程'));
   assert(titles.indexOf('术后第14天病程')<titles.indexOf('出院当天查房记录'));
   assert(titles.indexOf('出院当天查房记录')<titles.indexOf('出院小结'));
   await page.evaluate(()=>Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:async t=>{window.__tkaDailyCopy=t;}}}));
   for(let d=1;d<=14;d++){
    const name='术后第'+d+'天病程';const i=titles.indexOf(name);assert(i>=0);
    const text=texts[i];assert(text.includes('记录时间：2026-09-'+String(d+4).padStart(2,'0')));
    assert(text.includes('主治医师查房后指出：'));
    await page.evaluate(()=>{window.__tkaDailyCopy=null;});
    await chapters.nth(i).getByRole('button',{name:DOC_COPY}).click();
    await page.waitForFunction(()=>typeof window.__tkaDailyCopy==='string');
    assert.equal(await page.evaluate(()=>window.__tkaDailyCopy),text);
   }
   await page.evaluate(()=>{window.__tkaDailyCopy=null;});
   await merged.getByRole('button',{name:'复制本章节',exact:true}).click();
   await page.waitForFunction(()=>typeof window.__tkaDailyCopy==='string');
   const parts=await merged.locator('.record-merged-part').evaluateAll(items=>items.map(item=>'【'+item.querySelector('h4').textContent+'】\n'+item.querySelector('.record-book-body').textContent));
   assert.equal(await page.evaluate(()=>window.__tkaDailyCopy),parts.join('\n\n'),'merged chapter copy is its records, unchanged and in order');
   await page.goto(base+'/bl/guke/TKA#record-99-术后第7天病程',{waitUntil:'networkidle'});
   assert.equal(await page.locator('#caseWorkspace .case-active').getAttribute('id'),'record-group-postop-days','an old link to a merged record opens its chapter');
   assert(await page.locator('.record-merged-part').filter({has:page.getByRole('heading',{name:'术后第7天病程',exact:true})}).isVisible());
   assert.deepEqual(errors,[]);
  }finally{await context.close();}
 }
});

test('THA displays its own complete stay and daily rounds with exact copying on phone and desktop',async()=>{
 for(const width of [375,1440]){
  const {page,context,errors}=await pageFor(width);
  try{
   await page.goto(base+'/bl/guke/THA',{waitUntil:'networkidle'});
   assert.equal(await page.locator('#caseWorkspace .case-file-reader > .record-book-section').count(),21);
   const chapters=page.locator(DOCS);assert.equal(await chapters.count(),32);
   const names=await docTitles(page),texts=await docBodies(page);
   assert(texts.every(t=>t.startsWith('【虚构教学标准病例｜THA')));assert(!texts.some(t=>/VAS|NRS|疼痛评分/.test(t)));
   assert(names.indexOf('手术日术前查房记录')<names.indexOf('手术记录'));
   assert(names.indexOf('术后第2天病程')<names.indexOf('术后第2天晚间右下肢静脉超声结果分析记录'));
   assert(names.indexOf('术后第2天晚间右下肢静脉超声结果分析记录')<names.indexOf('术后第3天病程'));
   assert(names.indexOf('出院当天查房记录')<names.indexOf('出院小结'));
   assert.match(texts[names.indexOf('出院小结')],/今日尚未拆线/);
   await page.evaluate(()=>Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:async t=>{window.__thaCopy=t;}}}));
   for(let d=1;d<=6;d++){
    const i=names.indexOf('术后第'+d+'天病程');assert(i>=0);assert(texts[i].includes('记录时间：2026-09-'+String(d+5).padStart(2,'0')));
    await page.evaluate(()=>{window.__thaCopy=null;});await chapters.nth(i).getByRole('button',{name:DOC_COPY}).click();await page.waitForFunction(()=>typeof window.__thaCopy==='string');assert.equal(await page.evaluate(()=>window.__thaCopy),texts[i]);
   }
   assert.deepEqual(errors,[]);
  }finally{await context.close();}
 }
});

test('clavicle complete case shows corrected chronology and exact chapter copying on desktop and phone',async()=>{
 for(const width of [375,1440]){
  const {page,context,errors}=await pageFor(width);
  try{
   await page.goto(base+'/bl/guke/'+encodeURIComponent('锁骨骨折'),{waitUntil:'networkidle'});
   assert.equal(await page.locator('#caseWorkspace .case-file-reader > .record-book-section').count(),21);
   const chapters=page.locator(DOCS);assert.equal(await chapters.count(),26);
   const names=await docTitles(page),texts=await docBodies(page);
   assert(texts.every(t=>t.startsWith('【虚构教学标准病例｜锁骨骨折')));assert(!texts.some(t=>/VAS|NRS|疼痛评分|假体|____|医师核实并记录/.test(t)));
   assert(names.indexOf('术后第2天病程')<names.indexOf('影像复查及结果分析'));assert(names.indexOf('影像复查及结果分析')<names.indexOf('康复评估与训练记录'));assert(names.indexOf('出院当天查房记录')<names.indexOf('出院小结'));
   assert.match(texts[names.indexOf('出院小结')],/今日尚未拆线/);
   await page.evaluate(()=>Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:async t=>{window.__clavicleCopy=t;}}}));
   for(const n of ['手术记录','术后第1天病程','术后第2天病程','术后第3天病程','影像复查及结果分析','康复评估与训练记录','出院当天查房记录','出院小结']){
    const i=names.indexOf(n);assert(i>=0);await page.evaluate(()=>{window.__clavicleCopy=null;});await chapters.nth(i).getByRole('button',{name:DOC_COPY}).click();await page.waitForFunction(()=>typeof window.__clavicleCopy==='string');assert.equal(await page.evaluate(()=>window.__clavicleCopy),texts[i]);
   }
   assert.deepEqual(errors,[]);
  }finally{await context.close();}
 }
});

test('orthopaedic and perioperative calculators return hand-checked results',async()=>{
  const {page,context,errors}=await pageFor(1440);
  try{
    await page.goto(base+'/tools',{waitUntil:'networkidle'});
    const run=async(tool,steps,expect)=>{
      await page.locator('.card[data-tool="'+tool+'"]').click();
      const dlg=page.locator('#dlg');await dlg.waitFor({state:'visible'});
      assert.match(await dlg.locator('.cite a').getAttribute('href'),/^https:\/\//,tool+' cites an https source');
      for(const [kind,target,value] of steps){
        if(kind==='sel')await dlg.locator('#'+target).selectOption(value);
        else if(kind==='fill')await dlg.locator('#'+target).fill(String(value));
        else if(kind==='id')await dlg.locator('#'+target).check();
        else await dlg.locator('label.check').filter({hasText:target}).first().locator('input').check();
      }
      await dlg.locator('#go').click();
      const text=await dlg.locator('#res').innerText();
      for(const pattern of expect)assert.match(text,pattern,tool+': '+text);
      await dlg.locator('#close').click();
    };
    await run('caprini',[['sel','age','2'],['chk','择期下肢大关节置换'],['chk','恶性肿瘤（现患或既往）']],[/Caprini 9 分/,/高危/]);
    await run('padua',[['chk','活动性肿瘤'],['chk','年龄 ≥70岁']],[/Padua 4 分/,/高风险/]);
    await run('hasbled',[['chk','卒中史'],['chk','年龄 >65岁'],['chk','抗血小板药或 NSAID']],[/HAS-BLED 3 分/,/出血高风险/]);
    await run('nhfs',[['sel','age','3'],['chk','男性'],['chk','入院血红蛋白']],[/NHFS 5 分/]);
    await run('mess',[['sel','inj','3'],['sel','isc','2'],['id','long'],['sel','shk','1'],['sel','age','2']],[/MESS 10 分/,/缺血分 4/]);
    await run('mirels',[['sel','site','3'],['sel','pain','3'],['sel','les','3'],['sel','size','2']],[/Mirels 11 分/,/预防性内固定/]);
    await run('sins',[['sel','loc','3'],['sel','pain','3'],['sel','les','2'],['sel','ali','0'],['sel','col','2'],['sel','pl','1']],[/SINS 11 分/,/潜在不稳定/]);
    await run('stopbang',[['id','s1'],['id','s2'],['id','b4']],[/STOP-Bang 3 分/,/OSA 高风险/]);
    await run('apfel',[['chk','女性'],['chk','非吸烟者']],[/Apfel 2 分/,/39%/]);
    await run('charlson',[['sel','dm','2'],['sel','liver','0'],['sel','tumor','0'],['chk','心肌梗死'],['sel','age','3']],[/CCI 3 分/,/年龄校正 CCI：6 分/]);
    await run('gcs',[['sel','e','3'],['sel','v','4'],['sel','m','5']],[/GCS 12 分（E3V4M5）/]);
    await run('ottawaankle',[['id','ma'],['id','lm']],[/建议拍片：踝关节系列/]);
    await run('ottawaankle',[['id','ma']],[/规则阴性/]);
    await run('ottawaknee',[['id','k1']],[/建议膝关节 X 线/]);
    await run('parkland',[['fill','w',70],['fill','tbsa',30]],[/24 小时 8400 mL/,/前 8 小时 4200 mL（约 525 mL\/h）/]);
    await run('abl',[['fill','w',70],['fill','hi',40],['fill','hf',30]],[/ABL 约 1400 mL/,/EBV = 4900 mL/]);
    await run('braden',[['sel','b1','1'],['sel','b2','1'],['sel','b3','1'],['sel','b4','1'],['sel','b5','1'],['sel','b6','1']],[/Braden 6 分/,/极高度风险/]);
    await run('morse',[['sel','m1','25'],['sel','m2','15'],['sel','m3','15'],['sel','m4','0'],['sel','m5','10'],['sel','m6','0']],[/Morse 65 分/,/高风险/]);
    // Untouched score items are never counted: the calculator asks for them instead.
    await run('sins',[['sel','loc','3']],[/请完成所有选择项/,/还有 5 项未选择/]);
    assert.equal(await page.locator('.card[data-tool]').count(),83);
    assert.deepEqual(errors,[]);
  }finally{await context.close();}
});

test('emergency and critical-care calculators return hand-checked results',async()=>{
  const {page,context,errors}=await pageFor(1440);
  try{
    await page.goto(base+'/tools',{waitUntil:'networkidle'});
    const run=async(tool,steps,expect)=>{
      await page.locator('.card[data-tool="'+tool+'"]').click();
      const dlg=page.locator('#dlg');await dlg.waitFor({state:'visible'});
      assert.match(await dlg.locator('.cite a').getAttribute('href'),/^https:\/\//,tool+' cites an https source');
      for(const [kind,target,value] of steps){
        if(kind==='sel')await dlg.locator('#'+target).selectOption(value);
        else if(kind==='fill')await dlg.locator('#'+target).fill(String(value));
        else if(kind==='id')await dlg.locator('#'+target).check();
        else await dlg.locator('label.check').filter({hasText:target}).first().locator('input').check();
      }
      await dlg.locator('#go').click();
      const text=await dlg.locator('#res').innerText();
      for(const pattern of expect)assert.match(text,pattern,tool+': '+text);
      await dlg.locator('#close').click();
    };
    await run('sofa',[['sel','resp','2'],['sel','coag','1'],['sel','liver','0'],['sel','cv','3'],['sel','cns','1'],['sel','renal','2']],[/SOFA 9 分/]);
    // GCS 14 → 4, SBP 80 → 3, RR 32 → 3: 0.9368×4 + 0.7326×3 + 0.2908×3 = 6.82
    await run('rts',[['fill','gcs',14],['fill','sbp',80],['fill','rr',32]],[/RTS 6\.82/,/T-RTS（编码相加）= 10/]);
    await run('abcd2',[['sel','a','1'],['sel','b','1'],['sel','c','2'],['sel','d1','2'],['sel','d2','0']],[/ABCD² 6 分/,/高风险/]);
    await run('heart',[['sel','h','1'],['sel','e','0'],['sel','a','1'],['sel','r','1'],['sel','t','0']],[/HEART 3 分/,/低危/]);
    await run('perc',[],[/PERC 阴性/]);
    await run('perc',[['id','p1']],[/PERC 阳性（1 项）/]);
    // Urea 9 → 3, male Hb 115 → 3, SBP 95 → 2, melaena 1 = 9
    await run('gbs',[['sel','sex','m'],['fill','urea',9],['fill','hb',115],['fill','sbp',95],['id','g2']],[/GBS 9 分/]);
    await run('gbs',[['sel','sex','f'],['fill','urea',5],['fill','hb',130],['fill','sbp',125]],[/GBS 0 分/,/极低危/]);
    await run('bisap',[['chk','意识障碍'],['chk','SIRS'],['chk','年龄 >60岁']],[/BISAP 3 分/,/≥3 分/]);
    await run('ciwa',[['sel','c1','4'],['sel','c2','4'],['sel','c3','2'],['sel','c4','3'],['sel','c5','1'],['sel','c6','0'],['sel','c7','0'],['sel','c8','0'],['sel','c9','1'],['sel','c10','0']],[/CIWA-Ar 15 分/,/中度/]);
    await run('ccsr',[['id','h1']],[/有高危因素/]);
    await run('ccsr',[['id','l2']],[/不能左右转颈 45°/]);
    await run('ccsr',[['id','l2'],['id','r1']],[/规则阴性/]);
    await run('ccsr',[['id','r1']],[/无低危因素/]);
    await run('nexus',[],[/5 项均阴性/]);
    await run('nexus',[['id','n0']],[/建议颈椎影像检查（1 项阳性）/]);
    await run('ccthead',[['id','t6']],[/中危：建议头颅 CT/]);
    await run('ccthead',[],[/规则阴性/]);
    await run('alvarado',[['chk','转移性右下腹痛'],['chk','右下腹压痛'],['chk','白细胞增多'],['chk','反跳痛'],['chk','厌食']],[/Alvarado 7 分/,/很可能/]);
    assert.deepEqual(errors,[]);
  }finally{await context.close();}
});

test('特殊检查 column offers grouped order reasons beside chronic conditions on phone and desktop',async()=>{
  for(const width of [375,1440]){
    const {page,context,errors}=await pageFor(width);
    try{
      await page.goto(base+'/bl/guke/'+encodeURIComponent('股骨转子间骨折'),{waitUntil:'networkidle'});
      await openSupplements(page);
      const exams=page.locator('#specialExamPanel');await exams.waitFor();
      assert.equal(await exams.locator('input[data-exam]').count(),18);
      if(width>=1100){
        const [a,b]=await Promise.all([page.locator('#comorbidityPanel').boundingBox(),exams.boundingBox()]);
        assert(b.x>=a.x+a.width-1,'特殊检查 sits beside the chronic-condition options');
      }
      const first=page.locator('.case-file-reader > .record-book-section').first().locator('.record-book-body');
      const baseline=await first.textContent();
      await exams.locator('.special-exam-group summary').first().click();
      await exams.locator('input[data-exam="mri-head"]').check();
      const side=page.locator('#comorbiditySide');
      if(width<1280)await page.locator('#openComorbiditySide').click();
      await side.waitFor({state:'visible'});
      assert.equal(await side.locator('.comorbidity-stage-tabs').isVisible(),false,'no stage buttons without chronic conditions');
      assert.match(await side.locator('#comorbidityNotes').innerText(),/头颅 MRI[\s\S]*申请理由/);
      await page.evaluate(()=>Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:async value=>{window.__examCopy=value;}}}));
      await side.locator('[data-copy-box="x~mri-head:reason"]').click();
      await page.waitForFunction(()=>typeof window.__examCopy==='string');
      assert.match(await page.evaluate(()=>window.__examCopy),/头颅MRI/);
      assert.equal(await first.textContent(),baseline,'original record text is untouched');
      assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
      assert.deepEqual(errors,[]);
    }finally{await context.close();}
  }
});

test('developer mode edits a supplement box in place, saves it to the CMS and can restore the default',async()=>{
  for(const width of [390,1440]){
    const context=await browser.newContext({viewport:{width,height:900},reducedMotion:'reduce'});
    let content={version:1,revision:'r1',templateOverrides:{},cases:[]};const puts=[];
    await context.route('**/api/session',route=>route.fulfill({json:{authenticated:true,user:'admin'}}));
    await context.route('**/api/content',async route=>{
      if(route.request().method()==='PUT'){
        const body=JSON.parse(route.request().postData());puts.push(body);
        content={version:1,templateOverrides:body.templateOverrides,cases:body.cases,...(body.supplementOverrides?{supplementOverrides:body.supplementOverrides}:{}),revision:'r'+(puts.length+1)};
      }
      await route.fulfill({json:content});
    });
    const page=await context.newPage();const errors=[];page.on('pageerror',error=>errors.push(error.message));
    page.on('dialog',dialog=>dialog.accept());
    try{
      await page.goto(base+'/bl/guke/'+encodeURIComponent('股骨转子间骨折'),{waitUntil:'networkidle'});
      await openSupplements(page);
      const record=page.locator('.case-file-reader > .record-book-section').first().locator('.record-book-body');
      const baseline=await record.textContent();
      const exams=page.locator('#specialExamPanel');
      await exams.locator('.special-exam-group summary').first().click();
      await exams.locator('input[data-exam="mri-head"]').check();
      const side=page.locator('#comorbiditySide');
      if(width<1280)await page.locator('#openComorbiditySide').click();
      await side.waitFor({state:'visible'});
      await side.locator('[data-edit-box="x:mri-head:reason"]').click();
      const editor=side.locator('.supplement-editor textarea');
      assert.match(await editor.inputValue(),/头颅MRI/);
      await editor.fill('本院自定义的头颅MRI申请理由');
      await side.locator('[data-edit-save="x:mri-head:reason"]').click();
      await page.waitForFunction(()=>document.querySelector('#comorbidityNotes')?.textContent.includes('本院自定义的头颅MRI申请理由'));
      assert.equal(puts.length,1);
      assert.equal(puts[0].revision,'r1','saves send the loaded revision');
      assert.equal(puts[0].supplementOverrides['x:mri-head:reason'].body,'本院自定义的头颅MRI申请理由');
      assert.match(await side.locator('#comorbidityNotes').innerText(),/已修改/);
      await side.locator('[data-edit-box="x:mri-head:reason"]').click();
      await side.locator('[data-edit-reset="x:mri-head:reason"]').click();
      await page.waitForFunction(()=>!document.querySelector('#comorbidityNotes')?.textContent.includes('本院自定义'));
      assert.equal(puts.length,2);
      assert.deepEqual(puts[1].supplementOverrides,{});
      assert.equal(await record.textContent(),baseline,'the sample record itself is never edited');
      assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
      assert.deepEqual(errors,[]);
    }finally{await context.close();}
  }
});

test('visitors see saved supplement edits but get no edit buttons',async()=>{
  const context=await browser.newContext({viewport:{width:1440,height:900},reducedMotion:'reduce'});
  await context.route('**/api/session',route=>route.fulfill({json:{authenticated:false,user:null}}));
  await context.route('**/api/content',route=>route.fulfill({json:{version:1,revision:'r9',templateOverrides:{},cases:[],supplementOverrides:{'c:cad:history':{body:'本院冠心病既往史写法'}}}}));
  const page=await context.newPage();
  try{
    await page.goto(base+'/bl/guke/'+encodeURIComponent('股骨转子间骨折'),{waitUntil:'networkidle'});
    await openSupplements(page);
    await page.locator('#comorbidityPanel input[data-comorbidity="cad"]').check();
    const notes=page.locator('#comorbiditySide #comorbidityNotes');
    await page.waitForFunction(()=>document.querySelector('#comorbidityNotes')?.textContent.includes('本院冠心病既往史写法'));
    assert.equal(await notes.locator('[data-edit-box]').count(),0);
  }finally{await context.close();}
});

test('classification and ECG entry cards are compact on phones and unchanged on desktop',async()=>{
  for(const width of [390,1440]){
    const {page,context,errors}=await pageFor(width);
    try{
      for(const [route,selector] of [['/classification','.class-dept-grid .class-dept-card'],['/ecg','.ecg-entry-grid .class-dept-card']]){
        await page.goto(base+route,{waitUntil:'networkidle'});
        const card=page.locator(selector).first();await card.waitFor();
        const [box,icon]=await Promise.all([card.boundingBox(),card.locator('.class-dept-symbol').boundingBox()]);
        if(width<640){
          assert(box.height<=210,route+' card is compact ('+Math.round(box.height)+'px)');
          const title=await card.locator('h3').boundingBox();
          assert(title.x>=icon.x+icon.width,route+' title sits right of the icon');
        }else assert(box.height>=200,route+' desktop card keeps its size');
        assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true,route);
      }
      assert.deepEqual(errors,[]);
    }finally{await context.close();}
  }
});

test('editors can be enlarged: supplement boxes open a full-size editor and CMS dialogs toggle full screen',async()=>{
  for(const width of [390,1440]){
    const context=await browser.newContext({viewport:{width,height:900},reducedMotion:'reduce'});
    let content={version:1,revision:'r1',templateOverrides:{},cases:[]};const puts=[];
    await context.route('**/api/session',route=>route.fulfill({json:{authenticated:true,user:'admin'}}));
    await context.route('**/api/content',async route=>{
      if(route.request().method()==='PUT'){const body=JSON.parse(route.request().postData());puts.push(body);content={...body,revision:'r'+(puts.length+1)};}
      await route.fulfill({json:content});
    });
    const page=await context.newPage();const errors=[];page.on('pageerror',error=>errors.push(error.message));
    try{
      await page.goto(base+'/bl/guke/'+encodeURIComponent('股骨转子间骨折'),{waitUntil:'networkidle'});
      await openSupplements(page);
      const exams=page.locator('#specialExamPanel');
      await exams.locator('.special-exam-group summary').nth(2).click();
      await exams.locator('input[data-exam="drug"]').check();
      const side=page.locator('#comorbiditySide');
      if(width<1280)await page.locator('#openComorbiditySide').click();
      await side.locator('[data-edit-box="x:drug:reason"]').click();
      await side.locator('[data-edit-expand="x:drug:reason"]').click();
      const dialog=page.locator('#supplementExpandDialog');await dialog.waitFor({state:'visible'});
      const box=await dialog.boundingBox();
      assert(box.width>=Math.min(width,1100)-30,'the enlarged editor uses most of the screen width');
      assert(box.height>=700,'and most of its height');
      await dialog.locator('#supplementExpandText').fill('生血宝 琥珀酸亚铁片：放大编辑后保存');
      await dialog.locator('[data-expand-save]').click();
      await page.waitForFunction(()=>document.querySelector('#comorbidityNotes')?.textContent.includes('放大编辑后保存'));
      assert.equal(puts.at(-1).supplementOverrides['x:drug:reason'].body,'生血宝 琥珀酸亚铁片：放大编辑后保存');
      // The existing record-template editor gets a full-screen toggle too.
      if(width<1280)await side.locator('#closeComorbiditySide').click();
      await page.locator('.case-file-reader .preview').first().click();
      await page.locator('#cmsEditTemplate').click();
      const editDialog=page.locator('#cmsEditDialog');await editDialog.waitFor({state:'visible'});
      await editDialog.locator('[data-dialog-expand]').click();
      assert.equal(await editDialog.evaluate(d=>d.classList.contains('is-expanded')),true);
      const full=await editDialog.boundingBox();
      assert(full.width>=width-30);
      await editDialog.locator('[data-dialog-expand]').click();
      assert.equal(await editDialog.evaluate(d=>d.classList.contains('is-expanded')),false);
      assert.deepEqual(errors,[]);
    }finally{await context.close();}
  }
});

test('order reference is locked without login; admins search, edit, insert, delete and restore', async () => {
  const SHEETS=[
    {title:'合成用药',columns:['长','内容','用法'],rows:[['','合成药物甲 10mg','口服'],['','分组标题',''],['是','合成药物乙 5mg','静脉注射']]},
    {title:'合成滴速',columns:['疾病','滴速'],rows:[['合成情形','20-30滴/分']]}
  ];
  for (const width of [390, 1280]) {
    const {page, context, errors} = await pageFor(width);
    await context.route('**/api/duty-orders**', route => route.fulfill({status:401,json:{error:'未登录或会话已失效'}}));
    await page.goto(base + '/duty/orders');
    await page.locator('#ordersLocked').waitFor();
    assert.equal(await page.isHidden('#ordersApp'), true);
    assert.equal(await page.getAttribute('#ordersLocked a', 'href'), '/admin?next=%2Fduty%2Forders');

    // Logged in: an in-memory stand-in for /api/duty-orders with revisions and backups.
    let current = structuredClone(SHEETS), revision = 'seed', history = [], puts = 0;
    await context.unroute('**/api/duty-orders**');
    await context.route('**/api/duty-orders**', async route => {
      const request = route.request(), method = request.method();
      if (method !== 'GET') assert.equal(request.headers()['x-hajimi-admin'], '1');
      if (method === 'GET') return route.fulfill({json:{sheets:current,revision,history,updatedAt:history.length?new Date().toISOString():null}});
      const body = request.postDataJSON();
      if (body.revision !== revision) return route.fulfill({status:409,json:{error:'资料已在其他页面更新'}});
      const id = Date.now() + '-00000000-0000-4000-8000-' + String(++puts).padStart(12, '0');
      history = [{id,createdAt:new Date().toISOString(),user:'fixture',action:method==='PUT'?'save':'restore',rowCount:current.reduce((n,s)=>n+s.rows.length,0),sheets:current},...history];
      current = method === 'PUT' ? body.sheets : history.find(item => item.id === body.id).sheets;
      revision = 'r' + puts;
      return route.fulfill({json:{sheets:current,revision,history,updatedAt:new Date().toISOString()}});
    });
    await page.reload();
    await page.locator('#ordersApp:not([hidden])').waitFor();
    assert.equal(await page.locator('#ordersToc a').count(), 2);
    assert.match(await page.textContent('#ordersStatus'), /共 2 个分页、4 条/);
    await page.fill('#ordersSearch', '药物乙');
    await page.waitForFunction(() => /找到 1 条/.test(document.querySelector('#ordersStatus').textContent));
    assert.equal(await page.textContent('.orders-table mark'), '药物乙');
    await page.fill('#ordersSearch', '');
    await page.waitForFunction(() => /共 2 个分页/.test(document.querySelector('#ordersStatus').textContent));
    assert.equal(await page.locator('.orders-action').count(), 0, 'no edit buttons outside edit mode');

    await page.click('#ordersEditToggle');
    assert.equal(await page.getAttribute('#ordersEditToggle', 'aria-pressed'), 'true');
    await page.click('button[data-action="edit"][data-sheet="0"][data-row="0"]');
    const fields = page.locator('#ordersEditFields textarea');
    assert.equal(await fields.count(), 3);
    await fields.nth(1).fill('合成药物甲 20mg');
    await page.click('#ordersEditForm button[type=submit]');
    await page.waitForFunction(() => /已保存修改/.test(document.querySelector('#ordersSaveStatus').textContent));
    assert.equal(current[0].rows[0][1], '合成药物甲 20mg');
    assert.ok(await page.locator('td', {hasText: '合成药物甲 20mg'}).count());

    await page.click('button[data-action="insert"][data-sheet="0"][data-row="0"]');
    await page.locator('#ordersEditFields textarea').nth(1).fill('新插入条目');
    await page.click('#ordersEditForm button[type=submit]');
    await page.waitForFunction(() => /已插入一行/.test(document.querySelector('#ordersSaveStatus').textContent));
    assert.equal(current[0].rows[1][1], '新插入条目');

    page.once('dialog', dialog => dialog.accept());
    await page.click('button[data-action="delete"][data-sheet="0"][data-row="1"]');
    await page.waitForFunction(() => /已删除一条/.test(document.querySelector('#ordersSaveStatus').textContent));
    assert.equal(current[0].rows.length, 3);

    await page.click('#ordersHistoryButton');
    assert.equal(await page.locator('#ordersHistoryList li').count(), 3);
    page.once('dialog', dialog => dialog.accept());
    await page.locator('#ordersHistoryList button').last().click();
    await page.waitForFunction(() => /已恢复备份/.test(document.querySelector('#ordersSaveStatus').textContent));
    assert.deepEqual(current, SHEETS, 'restored to the first backup');

    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'no horizontal page scroll');
    assert.equal(await page.getAttribute('header nav a[aria-current="true"]', 'href'), '/clinical', '值班资料 sits under 临床');
    assert.deepEqual(errors, []);
    await context.close();
  }
});

test('lab interpretation lists every item, searches, opens deep links and fits phones and desktops', async () => {
  for (const width of [390, 1280]) {
    const {page, context, errors} = await pageFor(width);
    await page.goto(base + '/labs', {waitUntil: 'networkidle'});
    const total = await page.locator('.labs-item').count();
    assert.ok(total >= 50);
    assert.match(await page.textContent('#labsResult'), new RegExp('共 ' + total + ' 项'));
    assert.equal(await page.getAttribute('header nav a[aria-current="true"]', 'href'), '/clinical', '检验解读 sits under 临床');
    await page.fill('#labsSearch', 'Cr');
    await page.waitForFunction(() => /找到 \d+ 项/.test(document.querySelector('#labsResult').textContent));
    assert.equal(await page.locator('#lab-cr').isVisible(), true);
    await page.fill('#labsSearch', '不存在的项目');
    await page.waitForFunction(() => /没有找到/.test(document.querySelector('#labsResult').textContent));
    await page.fill('#labsSearch', '');
    await page.goto(base + '/labs#lab-k', {waitUntil: 'networkidle'});
    assert.equal(await page.locator('#lab-k').evaluate(element => element.open), true);
    assert.match(await page.locator('#lab-k').innerText(), /危急值参考/);
    await page.locator('#lab-k a[data-lab="mg"]').click();
    await page.waitForFunction(() => document.getElementById('lab-mg').open);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'no horizontal page scroll');
    assert.deepEqual(errors, []);
    await context.close();
  }
});

test('lab calculators default to Chinese report units and give the same result after switching to US units', async()=>{
  const {page,context,errors}=await pageFor(390);
  try{
    await page.goto(base+'/tools',{waitUntil:'networkidle'});
    const run=async(tool,steps,expect)=>{
      await page.locator('.card[data-tool="'+tool+'"]').click();
      const dlg=page.locator('#dlg');await dlg.waitFor({state:'visible'});
      for(const [kind,target,value] of steps){
        if(kind==='sel')await dlg.locator('#'+target).selectOption(value);
        else await dlg.locator('#'+target).fill(String(value));
      }
      await dlg.locator('#go').click();
      const text=await dlg.locator('#res').innerText();
      for(const pattern of expect)assert.match(text,pattern,tool+': '+text);
      await dlg.locator('#close').click();
    };
    const base40=[['fill','age',40],['sel','sex','m'],['fill','w',70]];
    // (140−40)×70 / (72×1.0 mg/dL) = 97.2；88.4 μmol/L = 1.0 mg/dL
    await run('crcl',[...base40,['fill','cr',88.4]],[/97\.2 mL\/min/]);
    await run('crcl',[...base40,['sel','sys','us'],['fill','cr',1]],[/97\.2 mL\/min/]);
    // 2.00 mmol/L + 0.02×(40−30) = 2.20 mmol/L（≈ 8.82 mg/dL）
    await run('corrca',[['fill','ca',2],['fill','alb',30]],[/2\.20 mmol\/L/,/8\.82 mg\/dL/]);
    await run('corrca',[['sel','sys','us'],['fill','ca',8.016],['fill','alb',3]],[/8\.82 mg\/dL/,/2\.20 mmol\/L/]);
    // 2×140 + 5 + 5 = 290
    await run('osm',[['fill','na',140],['fill','glu',5],['fill','bun',5]],[/290\.0 mOsm/]);
    await run('osm',[['sel','sys','us'],['fill','na',140],['fill','glu',90],['fill','bun',14]],[/290\.0 mOsm/]);
    // 140 + 1.6×(360−100)/100 = 144.2；20 mmol/L = 360 mg/dL
    await run('corrna',[['fill','na',140],['fill','glu',20]],[/144\.2 mmol\/L/]);
    // 3.8 − 1.5×88.57/5/38.67 = 3.11 mmol/L
    await run('ldl',[['fill','tc',5],['fill','hdl',1.2],['fill','tg',1.5]],[/3\.11 mmol\/L/]);
    await run('ldl',[['fill','tc',5],['fill','hdl',1.2],['fill','tg',5]],[/不建议使用Friedewald/]);
    await run('nonhdl',[['fill','tc',5],['fill','hdl',1.2]],[/3\.80 mmol\/L/]);
    await run('tsat',[['fill','iron',15],['fill','tibc',60]],[/25\.0%/]);
    // 12 + 2.5×(4 − 30/10) = 14.5
    await run('corrag',[['fill','na',140],['fill','cl',104],['fill','hco3',24],['fill','alb',30]],[/14\.5 mEq\/L/]);
    // Label follows the unit switch and a stale result is hidden.
    await page.locator('.card[data-tool="crcl"]').click();
    const dlg=page.locator('#dlg');
    await dlg.locator('#age').fill('40');await dlg.locator('#w').fill('70');await dlg.locator('#cr').fill('88.4');await dlg.locator('#go').click();
    assert.match(await dlg.locator('label:has(#cr)').innerText(),/μmol\/L/);
    await dlg.locator('#sys').selectOption('us');
    assert.match(await dlg.locator('label:has(#cr)').innerText(),/mg\/dL/);
    assert.equal(await dlg.locator('#res').isHidden(),true,'switching units hides the old result');
    await dlg.locator('#close').click();
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'no horizontal page scroll');
    assert.deepEqual(errors,[]);
  }finally{await context.close();}
});

test('site-wide search finds every section, filters by section and links to the matching page',async()=>{
  for(const width of [390,1440]){
    const {page,context,errors}=await pageFor(width);
    try{
      const requests=[];page.on('request',request=>requests.push(new URL(request.url()).pathname));
      await page.goto(base+'/search',{waitUntil:'networkidle'});
      assert.equal(requests.filter(url=>/^\/(?:catalog-|records-|app-runtime-|department-runtime-|assets\/ecg-)/.test(url)).length,0,'search loads no clinical bodies or section bundles');
      assert(await page.locator('#siteSearchStart').isVisible());
      const input=page.getByRole('searchbox',{name:'搜索全站资料',exact:true});
      await input.fill('钾');
      await page.locator('.site-search-group').first().waitFor({state:'visible'});
      assert.match(await page.locator('#siteSearchStatus').innerText(),/找到 \d+ 条结果，分布在 2 个栏目/);
      assert.deepEqual(await page.locator('.site-search-group h2').evaluateAll(items=>items.map(item=>item.firstChild.textContent)),['检验解读','心电图'],'exact title match ranks its section first');
      assert(await page.locator('#siteSearchStart').isHidden());
      assert.equal(new URL(page.url()).searchParams.get('q'),'钾','query is shareable');
      assert.equal(await page.locator('.site-search-hit mark').first().innerText(),'钾');
      await page.getByRole('button',{name:/^心电图/}).click();
      assert.deepEqual(await page.locator('.site-search-group h2').evaluateAll(items=>items.map(item=>item.firstChild.textContent)),['心电图']);
      assert.equal(await page.getByRole('button',{name:/^心电图/}).getAttribute('aria-pressed'),'true');

      // Aliases and abbreviations reach the right entry; markup in a query stays text.
      await input.fill('AF');
      // Typing is debounced; wait for the new results rather than the previous ones.
      await page.waitForFunction(()=>document.querySelector('.site-search-hit-title')?.textContent==='房颤');
      await input.fill('<img src=x onerror=alert(1)>');
      await page.locator('.site-search-empty').waitFor({state:'visible'});
      assert.equal(await page.locator('#searchMain img').count(),0);
      assert.match(await page.locator('#siteSearchStatus').innerText(),/没有找到/);

      for(const [query,title,url,landing] of [
        ['TKA','全膝关节置换',/\/bl\/guke\/TKA$/,'#caseWorkspace'],
        ['股骨颈','股骨颈骨折',/\/classification\/guke\/femoral-neck$/,'.class-type'],
        ['肌酐清除率','Cockcroft–Gault 肌酐清除率',/\/tools\?tool=crcl$/,'#dlg[open]'],
        ['D-二聚体','D-二聚体',/\/labs#lab-ddimer$/,'#lab-ddimer[open]'],
        ['全髋','全髋关节置换术',/\/pathway\?p=tha$/,'#dynamicPathway:not([hidden])'],
        ['房颤','房颤',/\/ecg\/atlas\/arrhythmias\/atrial-fibrillation$/,'#ecgApp, main']
      ]){
        await page.goto(base+'/search?q='+encodeURIComponent(query),{waitUntil:'networkidle'});
        assert.equal(await input.inputValue(),query,'query restored from the URL');
        await page.locator('.site-search-hit',{has:page.locator('.site-search-hit-title',{hasText:new RegExp('^'+title.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')+'$')})}).first().click();
        await page.waitForURL(url);
        await page.locator(landing).first().waitFor({state:'visible'});
      }
      await page.goto(base+'/search?q='+encodeURIComponent('手术记录'),{waitUntil:'networkidle'});
      const shown=await page.locator('.site-search-hit').count();
      await page.getByRole('button',{name:/^显示全部/}).click();
      assert(await page.locator('.site-search-hit').count()>shown,'long groups expand in place');
      assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=document.documentElement.clientWidth),true,'no horizontal scroll');
      assert(await page.locator('.site-search-hit, .site-search-filter, .site-search-more').evaluateAll(items=>items.every(item=>item.getBoundingClientRect().height>=44)),'touch targets are at least 44px tall');
      assert.deepEqual(errors,[]);
    }finally{await context.close();}
  }
});

test('phone pages show no text smaller than 12px',async()=>{
  const {page,context,errors}=await pageFor(390);
  try{
    for(const url of ['/','/search?q=TKA','/bl','/bl/guke','/bl/guke/TKA','/classification','/classification/guke','/classification/guke/femoral-neck',
      '/ecg','/ecg/atlas/arrhythmias/atrial-fibrillation','/labs','/pathway','/pathway?p=tha','/duty','/tools','/tools?tool=caprini']){
      await page.goto(base+url,{waitUntil:'networkidle'});
      // Text hidden on purpose (font-size:0) and aria-hidden artwork are not reading text.
      const small=await page.evaluate(()=>[...document.querySelectorAll('body *')].filter(element=>{
        if(element.closest('svg,[aria-hidden="true"]'))return false;
        if(![...element.childNodes].some(node=>node.nodeType===3&&node.textContent.trim()))return false;
        const box=element.getBoundingClientRect(),size=parseFloat(getComputedStyle(element).fontSize);
        return box.width>0&&box.height>0&&size>0&&size<12;
      }).map(element=>element.tagName.toLowerCase()+'.'+element.className+' '+getComputedStyle(element).fontSize+' “'+element.textContent.trim().slice(0,12)+'”'));
      assert.deepEqual(small,[],url);
      assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=document.documentElement.clientWidth),true,url+' has no horizontal scroll');
    }
    assert.deepEqual(errors,[]);
  }finally{await context.close();}
});

test('admin dashboard shows the login self-check; signed-out visitors never see it',async()=>{
  for(const width of [390,1440]){
    const {page,context,errors}=await pageFor(width);
    try{
      await page.goto(base+'/admin',{waitUntil:'networkidle'});
      assert(await page.locator('#securityCheck').isHidden(),'hidden while signed out');
      await context.route('**/api/session',route=>route.fulfill({json:{authenticated:true,user:'fixture-admin',security:[
        {id:'password-hash',ok:false,message:'管理员密码仍使用无盐 SHA-256<img src=x onerror=alert(1)>'},
        {id:'session-secret',ok:true,message:'会话签名密钥长度符合要求。'}]}}));
      await context.route(/\/api\/content\?feed=history/,route=>route.fulfill({json:{revision:'fixture-v1',updatedAt:null,history:[]}}));
      await context.route('**/api/private-gallery',route=>route.fulfill({json:{items:[],revision:'missing'}}));
      await page.reload({waitUntil:'networkidle'});
      await page.locator('#securityCheck').waitFor({state:'visible'});
      assert.equal(await page.locator('#securityCheckSummary').innerText(),'有 1 项建议处理。');
      assert.deepEqual(await page.locator('#securityCheckList li strong').allInnerTexts(),['建议处理','通过']);
      assert.equal(await page.locator('#securityCheckList img').count(),0,'messages are rendered as text');
      assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=document.documentElement.clientWidth),true);
      assert.deepEqual(errors,[]);
    }finally{await context.close();}
  }
});

test('admin dashboard lists recent sign-ins and failed attempts as plain text',async()=>{
  for(const width of [390,1440]){
    const {page,context,errors}=await pageFor(width);
    try{
      const failure=Array.from({length:8},(_,index)=>({at:new Date(Date.now()-index*60000).toISOString(),kind:index===0?'blocked':'failure',ip:'198.51.100.'+index,country:'US',region:'',city:'',agent:'curl/8.0'}));
      await context.route('**/api/session',route=>route.fulfill({json:{authenticated:true,user:'fixture-admin',security:[]}}));
      await context.route(/\/api\/content\?feed=history/,route=>route.fulfill({json:{revision:'fixture-v1',updatedAt:null,history:[]}}));
      await context.route('**/api/private-gallery',route=>route.fulfill({json:{items:[],revision:'missing'}}));
      await context.route('**/api/login-log',route=>route.fulfill({json:{success:[{at:'2026-11-11T08:00:00.000Z',kind:'success',ip:'203.0.113.7',country:'CN',region:'SH',city:'上海<img src=x onerror=alert(1)>',
        agent:'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Version/18.0 Mobile/15E148 Safari/604.1'}],failure}}));
      await page.goto(base+'/admin',{waitUntil:'networkidle'});
      await page.locator('#loginLogSuccess li').first().waitFor({state:'visible'});
      assert.match(await page.locator('#loginLogStatus').innerText(),/已记录 1 次成功登录；最近 24 小时有 8 次失败尝试/);
      const first=await page.locator('#loginLogSuccess li').first().innerText();
      assert.match(first,/登录成功/);assert.match(first,/203\.0\.113\.7/);assert.match(first,/iPhone · Safari/);
      assert.equal(await page.locator('#loginLog img').count(),0,'log fields are rendered as text');
      assert.equal(await page.locator('#loginLogFailure li').count(),5);
      assert.match(await page.locator('#loginLogFailure li').first().innerText(),/失败并被暂时封锁[\s\S]*脚本程序/);
      await page.getByRole('button',{name:'显示全部 8 次失败尝试'}).click();
      assert.equal(await page.locator('#loginLogFailure li').count(),8);
      assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=document.documentElement.clientWidth),true);
      assert.deepEqual(errors,[]);
    }finally{await context.close();}
  }
});


test('complete case framework selects DeepSeek, edits chapters and saves a private full record',async()=>{
  for(const width of [390,1280]) {
    const {page,context,errors}=await pageFor(width);
    try {
      await page.route('**/api/session',route=>route.fulfill({json:{authenticated:true}}));
      const generated=[],records=new Map();let saves=0;
      await mockNote(page,(route,body)=>{
        generated.push(body);
        return route.fulfill({json:{text:body.chapterTitle+'\n虚构教学正文，右侧 3*4 cm。\n医师签名：________',model:body.model}});
      });
      await page.route('**/api/note-generate?resource=cases*',route=>{
        const url=new URL(route.request().url()),id=url.searchParams.get('id');
        if(route.request().method()==='POST') {
          const body=route.request().postDataJSON();saves++;
          const record={...body,template:'__note_case__',published:false,completedAt:'2026-11-17T12:00:00Z'};
          records.set(record.id,record);
          return route.fulfill({json:{record,revision:'"saved-v1"',indexed:true}});
        }
        if(id)return route.fulfill({json:{record:records.get(id),revision:'"saved-v1"'}});
        return route.fulfill({json:{items:[...records.values()].map(record=>({id:record.id,title:record.title,
          diagnosis:record.facts.diagnosis,department:record.facts.department,sectionCount:record.sections.length,completedAt:record.completedAt}))}});
      });
      await page.goto(base+'/note',{waitUntil:'networkidle'});
      await openNoteInputs(page);
      await page.locator('#noteModel').selectOption('deepseek-flash');
      await page.locator('[name=complaint]').fill('虚构教学主诉');
      await page.locator('[name=diagnosis]').fill('虚构教学诊断');
      await page.locator('[name=extraScope]').selectOption('');
      await page.locator('#noteFrameSettings > summary').click();
      await page.locator('#noteFrameMode').selectOption('medical');
      await page.locator('#noteFrameStayDays').fill('1');
      await page.locator('#noteFrameBuild').click();
      assert.equal(await page.locator('#noteFrameDirectory button[aria-expanded]').count(),5);
      await openNoteFrameSection(page,0);
      await page.locator('#noteFrameSectionNotes').fill('仅用于入院的虚构要点');
      await page.locator('#noteFrameGenerateMissing').click();
      await page.waitForFunction(()=>document.querySelector('#noteFrameStatus').textContent.includes('已生成 5 章'));
      assert.equal(generated.length,5);
      assert(generated.every(body=>body.model==='deepseek-flash'));
      assert.equal(generated[0].sectionNotes,'仅用于入院的虚构要点');
      assert(!JSON.stringify(generated.slice(1)).includes('仅用于入院的虚构要点'));
      assert(await page.locator('#noteFrameComplete').isDisabled());
      const manual='人工修改的虚构正文\n右侧 3*4 cm；> 5 mm\n医师签名：________';
      for(let index=0;index<5;index++) {
        await openNoteFrameSection(page,index);
        if(index===0)await page.locator('#noteFrameOutput').fill(manual);
        await page.locator('#noteFrameConfirmed').check();
      }
      await page.locator('#noteFrameTitle').fill('完整教学病历 <示例>');
      await page.locator('#noteFrameFinalConfirm').check();
      assert(await page.locator('#noteFrameComplete').isEnabled());
      await page.locator('#noteFrameComplete').click();
      await page.waitForFunction(()=>document.querySelector('#noteFrameStatus').textContent.includes('完整病历已保存到网站'));
      assert.equal(saves,1);
      const record=[...records.values()][0];assert.equal(record.sections[0].text,manual);
      assert(record.sections.every(item=>item.confirmed));assert.equal(record.published,false);
      // 保存提示先于已保存列表刷新出现（note-case.js 先 saveFeedback 再 await reloadSaved），等列表出现再计数。
      await page.locator('.note-frame-saved-item').first().waitFor({state:'attached'});
      assert.equal(await page.locator('.note-frame-saved-item').count(),1);
      await page.evaluate(()=>Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:async text=>{window.__copiedCase=text;}}}));
      await page.locator('#noteFrameCopy').click();
      assert((await page.evaluate(()=>window.__copiedCase)).includes(manual));
      assert((await page.evaluate(()=>window.__copiedCase)).includes('出院记录'));
      await page.evaluate(()=>{sessionStorage.removeItem('hajimi-note-case-frame-v1');sessionStorage.removeItem('hajimi-note-draft-v1');});
      await page.reload({waitUntil:'networkidle'});
      await page.waitForFunction(()=>document.querySelector('#noteFrameStatus').textContent.includes('已打开网站保存的整套病历'));
      assert.equal(await page.locator('#noteFrameOutput').inputValue(),manual);
      assert.equal(await page.locator('[name=diagnosis]').inputValue(),'虚构教学诊断');
      assert.equal(await page.locator('[name=extraScope]').inputValue(),'');
      assert(await page.locator('#noteChapter').isDisabled());
      assert(await page.locator('#noteFrameExtras input[value=anesthesiaConsult]').isDisabled());
      await openNoteInputs(page,true);
      await page.locator('[data-type=spec]').click();
      await page.locator('#noteResult').waitFor({state:'visible'});
      await page.locator('#noteOutput').fill('未保存的单份文书编辑');
      page.once('dialog',dialog=>dialog.dismiss());
      await page.locator('.note-frame-library > summary').click();
      await page.locator('.note-frame-saved-item').click();
      assert.equal(await page.locator('#noteOutput').inputValue(),'未保存的单份文书编辑');
      assert.equal(generated.length,6,'opening a saved case never regenerates chapters');
      assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
      assert.deepEqual(errors,[]);
    } finally {await context.close();}
  }
});

test('framework pauses failed generation, preserves edits and requires review after shared facts change',async()=>{
  const {page,context,errors}=await pageFor(390);
  try {
    let fail=true,count=0;
    await mockNote(page,(route,body)=>{
      count++;
      return fail&&count===2?route.fulfill({status:429,json:{error:'生成请求过于频繁，请约 10 分钟后再试'}}):
        route.fulfill({json:{text:'虚构正文 '+body.chapterTitle,model:'fixture-default'}});
    });
    await page.goto(base+'/note',{waitUntil:'networkidle'});
    await openNoteInputs(page);
    await page.locator('[name=complaint]').fill('虚构教学主诉');
    await page.locator('[name=diagnosis]').fill('虚构教学诊断');
    await page.locator('#noteFrameSettings > summary').click();
    await page.locator('#noteFrameMode').selectOption('medical');
    await page.locator('#noteFrameStayDays').fill('1');
    await page.locator('#noteFrameBuild').click();
    await page.locator('#noteFrameGenerateMissing').click();
    await page.waitForFunction(()=>document.querySelector('#noteFrameStatus').textContent.includes('可稍后继续'));
    assert.equal(count,2);
    await openNoteFrameSection(page,0);
    await page.locator('#noteFrameOutput').fill('保留人工编辑正文');
    await page.locator('#noteFrameConfirmed').check();
    await page.reload({waitUntil:'networkidle'});
    assert.equal(count,2,'restoring does not resume AI calls');
    assert.equal(await page.locator('#noteFrameOutput').inputValue(),'保留人工编辑正文');
    fail=false;
    await page.locator('#noteFrameGenerateMissing').click();
    await page.waitForFunction(()=>document.querySelector('#noteFrameStatus').textContent.includes('已生成 4 章'));
    await openNoteFrameSection(page,0);
    assert.equal(await page.locator('#noteFrameOutput').inputValue(),'保留人工编辑正文');
    await openNoteInputs(page);
    await page.locator('[name=diagnosis]').fill('修改后的虚构教学诊断');
    assert.match(await page.locator('#noteFrameDirectory .note-frame-row-status').first().textContent(),/输入已变化/);
    assert.equal(await page.locator('#noteFrameConfirmed').isChecked(),false);
    assert(await page.locator('#noteFrameComplete').isDisabled());
    assert.deepEqual(errors,[]);
  } finally {await context.close();}
});

test('ambiguous first save offers a recovery link and restores the revision without overwriting edits',async()=>{
  const {page,context,errors}=await pageFor(390);
  try {
    await page.route('**/api/session',route=>route.fulfill({json:{authenticated:true}}));
    let record=null,lost=true;
    await mockNote(page,(route,body)=>route.fulfill({json:{text:'完整虚构正文 '+body.chapterTitle,model:'deepseek-flash'}}));
    await page.route('**/api/note-generate?resource=cases*',route=>{
      if(route.request().method()==='POST') {
        const body=route.request().postDataJSON();
        if(record&&body.revision==='missing')return route.fulfill({status:409,json:{error:'已有更新'}});
        record={...body,published:false};
        if(lost){lost=false;return route.abort('failed');}
        return route.fulfill({json:{record,revision:'"saved-v2"',indexed:true}});
      }
      if(new URL(route.request().url()).searchParams.has('id'))return route.fulfill({json:{record,revision:'"saved-v1"'}});
      return route.fulfill({json:{items:[]}});
    });
    await page.goto(base+'/note',{waitUntil:'networkidle'});
    await openNoteInputs(page);
    await page.locator('[name=complaint]').fill('虚构主诉');
    await page.locator('[name=diagnosis]').fill('虚构诊断');
    await page.locator('#noteFrameSettings > summary').click();
    await page.locator('#noteFrameMode').selectOption('medical');
    await page.locator('#noteFrameStayDays').fill('1');
    await page.locator('#noteFrameBuild').click();
    await page.locator('#noteFrameGenerateMissing').click();
    await page.waitForFunction(()=>document.querySelector('#noteFrameStatus').textContent.includes('已生成 5 章'));
    for(let index=0;index<5;index++){
      await openNoteFrameSection(page,index);
      await page.locator('#noteFrameConfirmed').check();
    }
    await page.locator('#noteFrameFinalConfirm').check();
    await page.locator('#noteFrameComplete').click();
    await page.waitForFunction(()=>document.querySelector('#noteFrameStatus').textContent.includes('当前编辑内容已保留'));
    assert(await page.locator('#noteFrameSavedLink').isVisible());
    assert(await page.locator('#noteFrameVerifySave').isVisible());
    assert.equal(await page.locator('#noteFrameSavedLink').getAttribute('target'),'_blank');
    await page.locator('#noteFrameVerifySave').click();
    await page.waitForFunction(()=>document.querySelector('#noteFrameStatus').textContent.includes('已核实网站保存的正文'));
    await page.locator('#noteFrameComplete').click();
    await page.waitForFunction(()=>document.querySelector('#noteFrameStatus').textContent.includes('完整病历已保存到网站'));
    assert.equal(record.revision,'"saved-v1"');
    assert.deepEqual(errors,[]);
  } finally {await context.close();}
});

test('saved DeepSeek choice survives reference restoration before model discovery returns',async()=>{
  const {page,context,errors}=await pageFor(390);
  try {
    await page.route('**/api/session',route=>route.fulfill({json:{authenticated:true}}));
    await page.route('**/api/note-generate?resource=cases*',route=>route.fulfill({json:{items:[]}}));
    await page.route('**/api/note-generate',async route=>{
      await new Promise(resolve=>setTimeout(resolve,120));
      return route.fulfill({json:{defaultModel:'fixture-default',models:[{id:'deepseek-flash',name:'Flash'}]}});
    });
    await page.goto(base+'/note',{waitUntil:'networkidle'});
    await openNoteInputs(page);
    const catalog=await (await page.request.get(base+'/note-cases.json')).json();
    await page.evaluate(item=>sessionStorage.setItem('hajimi-note-draft-v1',JSON.stringify({
      model:'deepseek-flash',department:item.department,caseId:item.id,chapterId:item.chapters[0].id,
      complaint:'虚构主诉',diagnosis:'虚构诊断',extraScope:'shared',dailyPhase:'post'
    })),catalog[0]);
    await page.reload({waitUntil:'networkidle'});
    assert.equal(await page.locator('#noteModel').inputValue(),'deepseek-flash');
    assert.equal(await page.evaluate(()=>JSON.parse(sessionStorage.getItem('hajimi-note-draft-v1')).model),'deepseek-flash');
    assert.deepEqual(errors,[]);
  } finally {await context.close();}
});

test('note opens on a complete checklist with a direct DeepSeek action in every row',async()=>{
  for (const width of [390,1280]) {
    const {page,context,errors}=await pageFor(width);
    try {
      const requests=[];
      await mockNote(page,(route,body)=>{
        requests.push(body);
        return route.fulfill({json:{text:'虚构的入院文书',model:'deepseek-flash'}});
      });
      await page.goto(base+'/note',{waitUntil:'networkidle'});
      const rows=page.locator('#noteFrameDirectory .note-frame-row');
      assert.equal(await rows.count(),26);
      assert.equal(await rows.getByRole('button',{name:/用 DeepSeek 生成/}).count(),26);
      assert.match(await rows.first().innerText(),/入院记录[\s\S]*待完善/);
      assert.match(await rows.last().innerText(),/出院记录/);
      assert(!/知情同意书|医患沟通/.test(await page.locator('#noteFrameDirectory').innerText()));
      assert(!await page.locator('[name=complaint]').isVisible());
      assert.equal(requests.length,0);
      const admission=rows.first(), deepSeek=admission.getByRole('button',{name:'用 DeepSeek 生成：入院记录'});
      await deepSeek.click();
      await page.locator('[name=complaint]').waitFor({state:'visible'});
      assert(await page.locator('[name=complaint]').evaluate(node=>document.activeElement===node));
      assert.equal(requests.length,0);
      await page.locator('[name=complaint]').fill('虚构主诉');
      await page.locator('[name=diagnosis]').fill('虚构诊断');
      await page.locator('.note-back-to-checklist').click();
      await admission.locator('#noteFrameSectionNotes').fill('虚构入院要点');
      await deepSeek.click();
      await admission.getByRole('button',{name:'用 DeepSeek 重生成：入院记录'}).waitFor({state:'visible'});
      assert.equal(requests.length,1);
      assert.equal(requests[0].chapterTitle,'入院记录');
      assert.equal(requests[0].sectionNotes,'虚构入院要点');
      assert.equal(await admission.locator('#noteFrameOutput').inputValue(),'虚构的入院文书');
      await admission.locator('#noteFrameConfirmed').check();
      assert.match(await admission.innerText(),/已核对/);
      assert.match(await rows.nth(1).innerText(),/待完善/);
      await page.locator('#noteFrameSettings > summary').click();
      await page.locator('#noteFramePostDays').fill('2');
      await page.locator('#noteFrameBuild').click();
      assert.equal(await rows.count(),14);
      assert.match(await admission.innerText(),/已核对/);
      assert.equal(await admission.locator('#noteFrameOutput').inputValue(),'虚构的入院文书');
      assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
      assert.deepEqual(errors,[]);
    } finally {await context.close();}
  }
});

test('switching a preset or reference confirms before clearing manually entered checklist text',async()=>{
  const {page,context,errors}=await pageFor(390);
  try {
    await page.goto(base+'/note',{waitUntil:'networkidle'});
    await openNoteFrameSection(page,0);
    await page.locator('#noteFrameOutput').fill('手动填写的虚构入院记录');
    await openNoteInputs(page,true);
    assert.equal(await page.locator('[name=complaint]').inputValue(),'');
    const prompts=[];
    page.on('dialog',dialog=>{prompts.push(dialog.message());return dialog.dismiss();});
    await page.locator('#notePreset').selectOption('0');
    await page.locator('#noteCase').selectOption('0');
    assert.equal(prompts.length,2);
    assert.match(prompts[0],/切换常见病种/);
    assert.match(prompts[1],/切换参考病例/);
    assert.equal(await page.locator('#noteFrameOutput').inputValue(),'手动填写的虚构入院记录');
    assert.deepEqual(errors,[]);
  } finally {await context.close();}
});

test('checklist filters and review shortcuts keep the original AI generator accessible',async()=>{
  const {page,context,errors}=await pageFor(390);
  try {
    const requests=[];
    await mockNote(page,(route,body)=>{
      requests.push(body);
      return route.fulfill({json:{text:'虚构教学正文',model:'deepseek-flash'}});
    });
    await page.goto(base+'/note',{waitUntil:'networkidle'});
    await page.locator('#noteOpenLegacy').click();
    assert(await page.locator('[data-type=spec]').isVisible());
    await page.locator('[name=complaint]').fill('虚构主诉');
    await page.locator('[name=diagnosis]').fill('虚构诊断');
    await page.locator('.note-back-to-checklist').click();
    const review=page.locator('[data-frame-filter=review]');
    await review.click();
    assert(await page.locator('#noteFrameFilterEmpty').isVisible());
    await page.locator('[data-frame-filter=missing]').click();
    await page.getByRole('button',{name:'用 DeepSeek 生成：入院记录',exact:true}).click();
    await page.getByRole('button',{name:'用 DeepSeek 重生成：入院记录',exact:true}).waitFor();
    await review.click();
    assert.equal(await page.locator('.note-frame-row:visible').count(),1);
    assert.equal(requests.length,1);
    await page.evaluate(()=>Object.defineProperty(navigator,'clipboard',{
      configurable:true,value:{writeText:async text=>{window.__copiedChapter=text;}}
    }));
    await page.locator('#noteFrameCopySection').click();
    assert.equal(await page.evaluate(()=>window.__copiedChapter),'虚构教学正文');
    await page.locator('#noteFrameConfirmNext').click();
    assert.equal(await page.locator('[data-frame-filter=all]').getAttribute('aria-pressed'),'true');
    assert.equal(await page.locator('.note-frame-row.is-open').getAttribute('data-section'),'first');
    assert.match(await page.locator('#noteFrameProgress').textContent(),/已核对 1/);
    assert.equal(requests.length,1,'review does not call AI');
    assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
    assert.deepEqual(errors,[]);
  } finally {await context.close();}
});

test('custom not-found page keeps navigation usable on mobile and desktop',async()=>{
  for(const width of [390,1280]){
    const {page,context,errors}=await pageFor(width);
    try{
      await page.goto(base+'/404.html',{waitUntil:'networkidle'});
      assert(await page.getByRole('heading',{name:'这个页面找不到了'}).isVisible());
      assert.equal(await page.getByRole('link',{name:'返回首页'}).getAttribute('href'),'/');
      assert.equal(await page.getByRole('link',{name:'搜索站内资料'}).getAttribute('href'),'/search');
      assert.equal(await page.locator('a.skip-link[href="#main"]').count(),1,'skip link to the main content');
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'no horizontal page scroll');
      assert.deepEqual(errors,[]);
    }finally{await context.close();}
  }
});

test('orthopedic exam keeps sides and templates separate and fills only the exam chapter',async()=>{
  for (const width of [390,1280]) {
    const {page,context,errors}=await pageFor(width);
    try {
      let generated=0;
      await mockNote(page,route=>{generated++;return route.fulfill({json:{text:'虚构生成结果'}});});
      await page.goto(base+'/tools');
      await page.locator('#openOrthoExam').click();
      const dialog=page.getByRole('dialog',{name:'骨科专科查体'});
      const preset=dialog.getByLabel('查体模板');
      const side=dialog.getByLabel('检查侧别');
      const output=dialog.getByLabel('生成正文');
      const copy=dialog.getByRole('button',{name:'复制正文'});
      assert(await dialog.isVisible());
      assert(await copy.isDisabled());
      assert(await dialog.evaluate(el=>el.scrollWidth<=el.clientWidth));
      await preset.selectOption('ankle-fracture');
      const recording=dialog.getByText('逐项录入实际查体', {exact:true});
      if (!await output.isVisible()) await recording.click();
      await side.selectOption('left');
      await dialog.locator('fieldset[data-exam-side="left"]').getByLabel('远端动脉搏动').selectOption('减弱');
      assert.equal(await output.inputValue(),'左侧踝部查体：远端动脉搏动：减弱。');
      await side.selectOption('right');
      assert.equal(await output.inputValue(),'');
      await side.selectOption('both');
      assert(await copy.isDisabled());
      await dialog.locator('fieldset[data-exam-side="right"]').getByLabel('局部肿胀').check();
      const bilateral='左侧踝部查体：远端动脉搏动：减弱。\n右侧踝部查体：视诊：局部肿胀。';
      assert.equal(await output.inputValue(),bilateral);
      await page.evaluate(()=>Object.defineProperty(navigator,'clipboard',{
        configurable:true,value:{writeText:async value=>{window.__copiedExam=value;}}
      }));
      await copy.click();
      assert.equal(await page.evaluate(()=>window.__copiedExam),bilateral);
      page.once('dialog',prompt=>prompt.accept());
      await preset.selectOption('distal-radius');
      assert.equal(await output.inputValue(),'');
      await dialog.getByRole('button',{name:'关闭'}).click();
      await dialog.waitFor({state:'hidden'});

      await page.goto(base+'/note');
      await page.locator('#noteFrameSettings > summary').click();
      await page.locator('#noteFrameExtras input[value=specialExam]').check();
      await page.locator('#noteFrameBuild').click();
      const section=page.locator('#noteFrameDirectory .note-frame-row').filter({
        has:page.getByRole('heading',{name:'专科检查',exact:true})
      });
      await section.locator('button[aria-expanded]').click();
      const chapter=page.locator('#noteFrameOutput');
      await chapter.fill('原有虚构正文');
      await page.locator('#noteFrameConfirmed').check();
      await page.locator('#noteFrameOrthoExam').click();
      await preset.selectOption('knee-replacement');
      if (!await output.isVisible()) await recording.click();
      await side.selectOption('right');
      await dialog.locator('fieldset[data-exam-side="right"]').getByLabel('屈曲（主动 ROM）').fill('0°–90°');
      const insert=dialog.getByRole('button',{name:'填入本章'});
      page.once('dialog',prompt=>prompt.dismiss());
      await insert.click();
      assert.equal(await chapter.inputValue(),'原有虚构正文');
      page.once('dialog',prompt=>prompt.accept());
      await insert.click();
      await dialog.waitFor({state:'hidden'});
      assert.equal(await chapter.inputValue(),'右侧膝关节查体：活动度屈曲：主动0°–90°。');
      assert.equal(await page.locator('#noteFrameConfirmed').isChecked(),false);
      assert.equal(generated,0);
      assert.deepEqual(errors,[]);
    } finally {await context.close();}
  }
});

// 病历书写台原型（/writer）：本例只在内存，按栏核对后复制；全部使用虚构输入。
async function writerStatus(page, pattern) {
  await page.waitForFunction(source=>new RegExp(source).test(document.getElementById('writerStatus').textContent), pattern.source);
}
async function writerPage(width, authenticated=true, advanced=true) {
  const opened = await pageFor(width, {permissions:['clipboard-read','clipboard-write']});
  // 逐段核对、配件、栏目设置在「高级编辑」里；这些用例默认打开高级编辑。
  if (advanced) await opened.context.addInitScript(()=>{try{localStorage.setItem('hajimi-writer-ui-v1',JSON.stringify({advanced:true}));}catch{}});
  await opened.context.route('**/api/session',route=>route.fulfill({json:{authenticated,user:authenticated?'fixture':null}}));
  const requests=[];
  opened.page.on('request',request=>{const url=new URL(request.url());if(url.origin===base&&/^\/api\//.test(url.pathname))requests.push(url.pathname);});
  await opened.page.goto(base+'/writer',{waitUntil:'networkidle'});
  return {...opened, requests};
}

test('writer hides the workspace until signed in', async()=>{
  const {page, context, errors} = await writerPage(390, false);
  try {
    assert.equal(await page.locator('#writerApp').isVisible(), false);
    assert.equal(await page.locator('#writerLogin').isVisible(), true);
    assert.deepEqual(errors, []);
  } finally {await context.close();}
});

for (const width of [390, 1280]) test('writer fills, checks and copies a document at '+width+'px', async()=>{
  const {page, context, errors, requests} = await writerPage(width);
  try {
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth), true, 'no horizontal scroll');
    await page.locator('#writerCase [name=label]').fill('虚构甲床');
    await page.locator('#writerCase [name=diagnosis]').fill('虚构诊断甲');
    // 时间由院内系统记录：书写台不填时间、病情等级，也不提示时限。
    assert.equal(await page.locator('#writerApp input[type=datetime-local], #writerCase [name=severity]').count(), 0);
    assert.doesNotMatch(await page.locator('#writerApp').innerText(), /实际时间|病情等级|待补.{0,8}时间|小时内|下一份日常病程/);
    await page.locator('#writerTodo button').filter({has:page.locator('strong',{hasText:/^首次病程记录$/})}).click();
    assert.equal(await page.getByRole('button',{name:/保存为我的默认/}).count(), 0, '没用病种包时没有保存按钮');
    const card = label => page.locator('.writer-field-card').filter({has:page.locator('.writer-slot-title',{hasText:new RegExp('^'+label+'$')})});
    // 首次病程记录按院内格子排列；体征数值在院内直接填，不在这里。
    assert.deepEqual(await page.locator('#writerFields .writer-slot-title').allInnerTexts(), ['主诉', '现病史', '病种', '专科检查', '辅助检查', '中医初步诊断',
      '西医初步诊断', '中医诊断依据', '西医诊断依据', '中医鉴别诊断', '西医鉴别诊断', '诊疗计划']);
    await card('主诉').locator('.writer-input').fill('虚构主诉');
    await page.locator('#writerCheckCopy').click();
    await writerStatus(page, /还有待补的栏：现病史、病种、专科检查、中医初步诊断、西医初步诊断、中医诊断依据、西医诊断依据、中医鉴别诊断、西医鉴别诊断、诊疗计划/);
    for (const label of ['现病史', '专科检查', '中医初步诊断', '中医诊断依据', '西医诊断依据', '中医鉴别诊断', '西医鉴别诊断']) await card(label).locator('.writer-input').fill('虚构' + label);
    await card('病种').getByRole('button',{name:'带入主要诊断'}).click();
    await card('西医初步诊断').getByRole('button',{name:'带入主要诊断'}).click();
    await card('诊疗计划').locator('.writer-input').fill('虚构计划第一行\n虚构计划第二行');
    await page.locator('#writerCheckCopy').click();
    await writerStatus(page, /已复制整份/);
    assert.equal(await page.evaluate(()=>navigator.clipboard.readText()),
      '主诉：虚构主诉\n\n现病史：\n虚构现病史\n\n病种：虚构诊断甲\n\n专科检查：\n虚构专科检查\n\n中医初步诊断：虚构中医初步诊断\n\n西医初步诊断：虚构诊断甲\n\n'
      + '中医诊断依据：\n虚构中医诊断依据\n\n西医诊断依据：\n虚构西医诊断依据\n\n中医鉴别诊断：\n虚构中医鉴别诊断\n\n西医鉴别诊断：\n虚构西医鉴别诊断\n\n诊疗计划：\n虚构计划第一行\n虚构计划第二行',
      '留空的辅助检查不复制');
    assert.equal(await card('诊疗计划').getAttribute('data-status'), 'checked');
    assert.match(await page.locator('#writerTodo [aria-current=true]').innerText(), /已核对 11\/11 · 已复制/);
    // 改主要诊断后，带入诊断的栏回到待核对，其余保持。
    await page.locator('#writerCase [name=diagnosis]').fill('虚构诊断乙');
    assert.equal(await card('西医初步诊断').getAttribute('data-status'), 'pending');
    assert.equal(await card('现病史').getAttribute('data-status'), 'checked');
    await page.locator('#writerCopyDoc').click();
    await writerStatus(page, /还有未核对的栏：病种（待核对）、西医初步诊断（待核对）/);
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth), true, 'no horizontal scroll after filling');
    // 病例内容不进入浏览器存储，也不发给接口。
    const stored = await page.evaluate(()=>JSON.stringify({local:{...localStorage},session:{...sessionStorage}}));
    assert.doesNotMatch(stored, /虚构/);
    assert.deepEqual([...new Set(requests)], ['/api/session']);
    assert.deepEqual(errors, []);
  } finally {await context.close();}
});

test('writer keeps hospital field layout across reloads but never the case', async()=>{
  const {page, context, errors} = await writerPage(1280);
  try {
    await page.locator('#writerCase [name=side]').selectOption('左侧');
    const specialty = page.locator('.writer-field-card').filter({has:page.locator('.writer-slot-title',{hasText:/^专科检查$/})});
    await specialty.locator('.writer-input').fill('虚构专科所见');
    await specialty.getByRole('button',{name:'标为已核对'}).click();
    await page.locator('#writerCase [name=side]').selectOption('右侧');
    assert.equal(await specialty.getAttribute('data-status'), 'pending', '侧别变化后重新核对');
    await page.locator('#writerLayout > summary').click();
    const rename = page.getByRole('textbox',{name:'主诉 的院内栏名'});
    await rename.fill('主诉（院内）');
    await rename.press('Tab');
    await page.locator('#writerExtraName').fill('附加栏甲');
    await page.locator('#writerExtraAdd').click();
    assert.equal(await page.locator('.writer-slot-title').last().innerText(), '附加栏甲');
    await page.getByRole('button',{name:'上移 附加栏甲'}).click();
    let leaving='';
    page.once('dialog', dialog => {leaving=dialog.type();dialog.accept();});
    await page.reload({waitUntil:'networkidle'});
    assert.equal(leaving, 'beforeunload', '有未复制的内容时离开前提醒');
    assert.equal(await page.locator('#writerCase [name=side]').inputValue(), '');
    assert.equal(await page.locator('.writer-slot-title',{hasText:'主诉（院内）'}).count(), 1);
    const labels = await page.locator('.writer-slot-title').allInnerTexts();
    assert.deepEqual(labels.slice(-2), ['附加栏甲', '诊疗计划']);
    assert.equal(await page.locator('.writer-field-card .writer-input').evaluateAll(inputs=>inputs.every(input=>!input.value)), true);
    assert.deepEqual(errors, []);
  } finally {await context.close();}
});

test('writer lists post-operative days and hides surgery documents for non-surgical treatment', async()=>{
  const {page, context, errors} = await writerPage(390);
  try {
    await page.locator('#writerAddPostop').click();
    const todo = page.locator('#writerTodo');
    assert.match(await todo.innerText(), /术后第 1 天病程[\s\S]*术后第 2 天病程[\s\S]*术后第 3 天病程/);
    await page.locator('#writerCase [name=treatmentKind]').selectOption('medical');
    assert.doesNotMatch(await todo.innerText(), /手术记录|术后第/);
    assert.equal(await page.locator('#writerAddPostop').isVisible(), false);
    await page.locator('#writerCase [name=treatmentKind]').selectOption('surgery');
    assert.match(await todo.innerText(), /术后第 2 天病程/);
    assert.deepEqual(errors, []);
  } finally {await context.close();}
});

for (const width of [390, 1280]) test('writer adds a second operation in the same stay with its own fields at '+width+'px', async()=>{
  const {page, context, errors} = await writerPage(width);
  try {
    const todo = page.locator('#writerTodo');
    const secondEnd = page.locator('#writerCase [name=secondTreatmentName]');
    assert.equal(await secondEnd.isVisible(), false, '没有第二次手术时不显示');
    assert.equal(await page.locator('#writerAddSecondPostop').isVisible(), false);
    await page.locator('#writerAddSecond').click();
    await writerStatus(page, /已添加第二次手术的4份文书/);
    assert.equal(await page.locator('#writerDocTitle').innerText(), '术前讨论记录（第二次手术）');
    assert.match(await todo.innerText(), /术后首次病程记录[\s\S]*术前讨论记录（第二次手术）[\s\S]*术前小结（第二次手术）[\s\S]*手术记录（第二次手术）[\s\S]*术后首次病程记录（第二次手术）[\s\S]*出院记录/);
    assert.equal(await secondEnd.isVisible(), true);
    await page.locator('#writerTodo button').filter({has:page.locator('strong',{hasText:/^手术记录（第二次手术）$/})}).click();
    assert.equal(await page.locator('#writerDocTitle').innerText(), '手术记录（第二次手术）');
    await page.locator('#writerAddSecondPostop').click();
    await writerStatus(page, /已添加 3 份第二次手术后病程/);
    assert.match(await todo.innerText(), /第二次手术后第 1 天病程[\s\S]*第二次手术后第 3 天病程[\s\S]*出院记录/);
    await page.locator('#writerAddSecond').click();
    await writerStatus(page, /已经在清单里/);
    await page.locator('#writerCase [name=treatmentKind]').selectOption('medical');
    assert.doesNotMatch(await todo.innerText(), /第二次手术/);
    assert.equal(await secondEnd.isVisible(), false);
    await page.locator('#writerCase [name=treatmentKind]').selectOption('surgery');
    assert.equal(await secondEnd.isVisible(), true);
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth), true, 'no horizontal scroll');
    assert.deepEqual(errors, []);
  } finally {await context.close();}
});

test('writer adds and removes documents and segments around the case core', async()=>{
  const {page, context, errors} = await writerPage(390);
  try {
    await page.locator('#writerCase [name=diagnosis]').fill('虚构主要诊断');
    const todo = page.locator('#writerTodo');
    // 移除一份空白文书不需要确认内容；再从「添加文书」加回来。
    await page.locator('#writerTodo button').filter({has:page.locator('strong',{hasText:/^主治医师首次查房记录$/})}).click();
    page.once('dialog', dialog => dialog.accept());
    await page.locator('#writerRemoveDoc').click();
    assert.doesNotMatch(await todo.innerText(), /主治医师首次查房记录/);
    await page.locator('#writerAddDocType').selectOption('attending');
    await page.locator('#writerAddDoc').click();
    assert.match(await todo.innerText(), /主治医师首次查房记录/);
    assert.equal(await page.locator('#writerDocTitle').innerText(), '主治医师首次查房记录');
    // 查房记录在院内是一个框：一个槽装两段，逐段核对后整栏才算已核对。
    assert.deepEqual(await page.locator('.writer-field-card .writer-slot-title').allInnerTexts(), ['查房记录']);
    const record = page.locator('.writer-field-card').filter({has:page.locator('.writer-slot-title',{hasText:/^查房记录$/})});
    await record.locator('.writer-input').first().fill('虚构意见甲');
    await record.getByRole('button',{name:'查房记录 加一段'}).click();
    await record.getByRole('textbox',{name:'查房记录 第 2 段'}).fill('虚构意见乙');
    await record.getByRole('button',{name:'标为已核对 查房记录 第 1 段'}).click();
    assert.equal(await record.getAttribute('data-status'), 'pending');
    await record.getByRole('button',{name:'标为已核对 查房记录 第 2 段'}).click();
    assert.equal(await record.getAttribute('data-status'), 'checked');
    await record.getByRole('button',{name:'上移查房记录 第 2 段'}).click();
    assert.equal(await record.getByRole('textbox',{name:'查房记录 第 1 段'}).inputValue(), '虚构意见乙');
    await record.getByRole('button',{name:'复制本栏'}).click();
    assert.equal(await page.evaluate(()=>navigator.clipboard.readText()), '虚构意见乙\n虚构意见甲');
    // 只有一个框，整份复制不带栏名。
    await page.locator('#writerCheckCopy').click();
    await writerStatus(page, /已复制整份主治医师首次查房记录/);
    assert.equal(await page.evaluate(()=>navigator.clipboard.readText()), '虚构意见乙\n虚构意见甲');
    // 有内容的文书移除前确认；取消则保留。
    page.once('dialog', dialog => dialog.dismiss());
    await page.locator('#writerRemoveDoc').click();
    assert.match(await todo.innerText(), /主治医师首次查房记录/);
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth), true, 'no horizontal scroll');
    assert.deepEqual(errors, []);
  } finally {await context.close();}
});

test('writer installs an orthopaedic exam module into a slot and keeps it tied to the case side', async()=>{
  const {page, context, errors} = await writerPage(390);
  try {
    const specialty = page.locator('.writer-field-card').filter({has:page.locator('.writer-slot-title',{hasText:/^专科检查$/})});
    await specialty.getByRole('button',{name:'专科检查 装配件'}).click();
    // 未填侧别时分侧配件不能装。
    assert.equal(await page.locator('dialog .writer-module-pick',{hasText:'膝关节查体'}).isDisabled(), true);
    await page.locator('dialog').getByRole('button',{name:'关闭'}).click();
    await page.locator('#writerCase [name=side]').selectOption('左侧');
    await specialty.getByRole('button',{name:'专科检查 装配件'}).click();
    assert.equal(await page.locator('dialog .writer-module-pick',{hasText:'肩关节查体'}).isDisabled(), false, '审核通过的部位可以装');
    await page.locator('dialog .writer-module-pick',{hasText:'膝关节查体'}).click();
    const dialog = page.locator('dialog');
    assert.equal(await dialog.getByRole('button',{name:'装上'}).isDisabled(), true);
    await dialog.getByLabel('肿胀').check();
    await dialog.getByLabel('左侧 屈曲活动度').fill('90');
    await dialog.getByLabel('左侧 Lachman 试验').selectOption('阴性');
    assert.equal(await dialog.getByLabel('生成的文字').inputValue(), '左膝关节：视诊：肿胀，屈曲90°，Lachman 试验阴性。');
    await dialog.getByRole('button',{name:'装上'}).click();
    const segment = specialty.locator('.writer-segment');
    assert.equal(await segment.count(), 1, '替换原来的空白段落');
    assert.match(await segment.innerText(), /配件 · 膝关节查体/);
    assert.equal(await segment.locator('.writer-input').inputValue(), '左膝关节：视诊：肿胀，屈曲90°，Lachman 试验阴性。');
    await segment.getByRole('button',{name:/^标为已核对/}).click();
    assert.equal(await specialty.getAttribute('data-status'), 'checked');
    // 主体侧别改变后，配件段落回到待核对并提示改参数。
    await page.locator('#writerCase [name=side]').selectOption('右侧');
    assert.equal(await specialty.getAttribute('data-status'), 'pending');
    assert.match(await segment.locator('.writer-module-note').innerText(), /侧别与主体不一致/);
    await segment.getByRole('button',{name:'修改膝关节查体的参数'}).click();
    assert.equal(await dialog.getByLabel('右侧 屈曲活动度').inputValue(), '');
    await dialog.getByLabel('右侧 屈曲活动度').fill('100');
    await dialog.getByRole('button',{name:'更新这段'}).click();
    assert.equal(await segment.locator('.writer-input').inputValue(), '右膝关节：屈曲100°。');
    assert.equal(await segment.locator('.writer-module-note').innerText(), '');
    await segment.locator('.writer-input').fill('右膝关节：屈曲100°，手改。');
    assert.match(await segment.locator('.writer-module-note').innerText(), /已手改/);
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth), true, 'no horizontal scroll');
    assert.deepEqual(errors, []);
  } finally {await context.close();}
});

test('writer simple mode hides advanced controls and remembers the choice', async()=>{
  const {page, context, errors} = await writerPage(390, true, false);
  try {
    const specialty = page.locator('.writer-field-card').filter({has:page.locator('.writer-slot-title',{hasText:/^专科检查$/})});
    assert.equal(await page.locator('#writerAdvanced').isChecked(), false);
    assert.equal(await specialty.getByRole('button',{name:'专科检查 加一段'}).isVisible(), false);
    assert.equal(await specialty.getByRole('button',{name:/^标为已核对/}).isVisible(), false);
    assert.equal(await page.locator('#writerLayout').isVisible(), false);
    assert.equal(await page.locator('#writerCopyDoc').isVisible(), false);
    assert.equal(await specialty.getByRole('button',{name:'复制本栏'}).isVisible(), true);
    assert.equal(await page.locator('#writerCheckCopy').innerText(), '确认并复制整份');
    await page.locator('#writerAdvanced').check();
    assert.equal(await specialty.getByRole('button',{name:'专科检查 加一段'}).isVisible(), true);
    await page.reload({waitUntil:'networkidle'});
    assert.equal(await page.locator('#writerAdvanced').isChecked(), true, '界面偏好保留');
    assert.deepEqual(errors, []);
  } finally {await context.close();}
});

test('writer saves my default choices for a disease pack and applies them next time without storing case text', async()=>{
  const {page, context, errors} = await writerPage(390, true, false);
  try {
    assert.equal(await page.locator('#writerMineSave').isDisabled(), true, '生成前不能存');
    await page.locator('#writerPack').selectOption('pack-guke-tka');
    await page.locator('#writerCase [name=side]').selectOption('右侧');
    await page.locator('#writerApplyPack').click();
    await writerStatus(page, /已生成/);
    await page.locator('select.writer-chip[data-choice="病程"]').first().selectOption('8年');
    await page.locator('#writerMineSave').click();
    await writerStatus(page, /已保存「.+」的我的默认：自己写的 0 栏、改过的选项 1 处/);
    const stored = await page.evaluate(()=>localStorage.getItem('hajimi-writer-mine-v1'));
    assert.deepEqual(JSON.parse(stored), {'pack-guke-tka': {'#病程': '8年'}}, '只改选项时只记选项文字');
    assert.doesNotMatch(stored, /膝骨关节炎|右/, '不含病例内容');
    assert.equal(await page.evaluate(()=>localStorage.getItem('hajimi-writer-mine-text-v1')), '{}', '没有自己写的栏');

    await page.reload({waitUntil:'networkidle'});
    await page.locator('#writerPack').selectOption('pack-guke-tka');
    assert.match(await page.locator('#writerMineNote').innerText(), /我的默认」1 处/);
    await page.locator('#writerCase [name=side]').selectOption('左侧');
    await page.locator('#writerApplyPack').click();
    await writerStatus(page, /套用我的默认 1 处/);
    const chip = page.locator('select.writer-chip[data-choice="病程"]').first();
    assert.equal(await chip.inputValue(), '8年');
    assert.match(await chip.getAttribute('class'), /is-default/, '仍标黄提醒核对');

    page.once('dialog', dialog => dialog.accept());
    await page.locator('#writerMineClear').click();
    await writerStatus(page, /已清除/);
    assert.equal(await page.evaluate(()=>localStorage.getItem('hajimi-writer-mine-v1')), '{}');
    assert.deepEqual(errors, []);
  } finally {await context.close();}
});

for (const width of [390, 1280]) test('writer saves a field I rewrote and the diagnosis, and uses them for the other side next time at '+width+'px', async()=>{
  const {page, context, errors} = await writerPage(width, true, false);
  try {
    const card = label => page.locator('.writer-field-card').filter({has:page.locator('.writer-slot-title',{hasText:new RegExp('^'+label+'$')})});
    assert.equal(await page.locator('[data-mine="diagnosis"]').isVisible(), false, '生成前没有保存按钮');
    await page.locator('#writerPack').selectOption('pack-guke-tka');
    await page.locator('#writerCase [name=side]').selectOption('左侧');
    await page.locator('#writerApplyPack').click();
    await writerStatus(page, /已生成/);
    assert.equal(await card('现病史').getByRole('button',{name:'把现病史保存为我的默认'}).isVisible(), true, '每栏都有保存');
    assert.equal(await page.locator('#writerFields').getByRole('button',{name:/^把.+保存为我的默认$/}).count(), await page.locator('#writerFields .writer-field-card').count());
    await card('现病史').getByRole('button',{name:'现病史 改成自由编辑'}).click();
    await card('现病史').locator('textarea.writer-input').fill('虚构：患者左膝疼痛10年，右膝无不适');
    await card('现病史').getByRole('button',{name:'把现病史保存为我的默认'}).click();
    await writerStatus(page, /已保存「现病史」：以后选「.+」生成时，这一栏直接用你写的/);
    await page.locator('#writerCase [name=diagnosis]').fill('左膝关节骨性关节炎');
    await page.locator('[data-mine="diagnosis"]').click();
    await writerStatus(page, /已保存主要诊断/);
    const stored = JSON.parse(await page.evaluate(()=>localStorage.getItem('hajimi-writer-mine-text-v1')));
    assert.deepEqual(stored, {'pack-guke-tka': {'first.hpi': '虚构：患者{side}膝疼痛10年，{otherSide}膝无不适', 'case.diagnosis': '{side}膝关节骨性关节炎'}});
    assert.match(await page.locator('#writerMineNote').innerText(), /我的默认」2 处/);

    // 下一个病例是右侧：自己写的现病史和诊断换成右侧，其余栏仍是病种包原文。
    page.once('dialog', dialog => dialog.accept());
    await page.reload({waitUntil:'networkidle'});
    await page.locator('#writerPack').selectOption('pack-guke-tka');
    await page.locator('#writerCase [name=side]').selectOption('右侧');
    await page.locator('#writerApplyPack').click();
    await writerStatus(page, /套用我的默认 2 处/);
    assert.equal(await page.locator('#writerCase [name=diagnosis]').inputValue(), '右膝关节骨性关节炎');
    assert.equal(await card('现病史').locator('.writer-pack-text').innerText(), '虚构：患者右膝疼痛10年，左膝无不适');
    assert.match(await card('主诉').innerText(), /右膝/);
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth), true, 'no horizontal scroll');

    page.once('dialog', dialog => dialog.accept());
    await page.locator('#writerMineClear').click();
    await writerStatus(page, /已清除/);
    assert.equal(await page.evaluate(()=>localStorage.getItem('hajimi-writer-mine-text-v1')), '{}');
    assert.deepEqual(errors, []);
  } finally {await context.close();}
});

test('writer copy format follows the saved settings for slot and whole-document copy', async()=>{
  const {page, context, errors} = await writerPage(1280, true, false);
  try {
    assert.match(await page.locator('#writerFormatPreview').textContent(), /^主诉：虚构示例：膝痛5年\n\n诊疗计划：\n1\. 完善术前检查。/, '默认格式与原输出一致');
    await page.locator('.writer-format summary').click();
    await page.locator('#writerFormat [name=numbering]').selectOption('dun');
    await page.locator('#writerFormat [name=gap]').selectOption('line');
    await page.locator('#writerFormat [name=labelBreak]').selectOption('false');
    await writerStatus(page, /已保存复制格式/);
    assert.equal(await page.locator('#writerFormatPreview').textContent(), '主诉：虚构示例：膝痛5年\n诊疗计划：1、完善术前检查。\n2、计划手术治疗');
    assert.deepEqual(JSON.parse(await page.evaluate(()=>localStorage.getItem('hajimi-writer-format-v1'))),
      {labels: true, labelBreak: false, gap: 'line', numbering: 'dun', merge: false}, '只存格式开关');

    await page.reload({waitUntil:'networkidle'});
    assert.equal(await page.locator('#writerFormat [name=numbering]').inputValue(), 'dun', '刷新后保留');
    await page.locator('#writerPack').selectOption('pack-guke-tka');
    await page.locator('#writerCase [name=side]').selectOption('右侧');
    await page.locator('#writerApplyPack').click();
    await writerStatus(page, /已生成/);
    await page.locator('#writerTodo button').filter({has:page.locator('strong',{hasText:/^首次病程记录$/})}).click();
    const plan = page.locator('.writer-field-card').filter({has:page.locator('.writer-slot-title',{hasText:/^诊疗计划$/})});
    await plan.getByRole('button',{name:'复制本栏'}).click();
    await writerStatus(page, /已复制「诊疗计划」/);
    const copied = await page.evaluate(()=>navigator.clipboard.readText());
    assert.match(copied, /^1、骨科护理常规/);
    assert.doesNotMatch(copied, /^\d\. /m, '序号已改');

    await page.locator('#writerTodo button').filter({has:page.locator('strong',{hasText:/^出院记录$/})}).click();
    page.once('dialog', dialog => dialog.accept());
    await page.locator('#writerCheckCopy').click();
    await writerStatus(page, /已复制整份出院记录/);
    const whole = await page.evaluate(()=>navigator.clipboard.readText());
    assert.match(whole, /^诊疗经过：入院后/, '紧接栏名');
    assert.doesNotMatch(whole, /\n\n/, '栏与栏之间只换行');
    assert.match(whole, /\n出院医嘱：1、/);
    assert.deepEqual(errors, []);
  } finally {await context.close();}
});

test('writer turns pasted lab results into a sentence and appends it without storing the original', async()=>{
  const {page, context, errors} = await writerPage(390, true, false);
  try {
    await page.locator('#writerPack').selectOption('pack-guke-tka');
    await page.locator('#writerCase [name=side]').selectOption('右侧');
    await page.locator('#writerApplyPack').click();
    await writerStatus(page, /已生成/);
    await page.locator('#writerLabs summary').click();
    assert.equal(await page.locator('#writerLabTarget').inputValue(), 'aux', '默认追加到辅助检查');
    await page.locator('#writerLabInput').fill(['项目\t结果\t单位\t参考范围', '白细胞计数(WBC)\t6.50\t10^9/L\t3.50--9.50', '血红蛋白(HGB)\t98\tg/L\t130--175', 'D-二聚体 0.32 mg/L FEU <0.55'].join('\n'));
    assert.equal(await page.locator('#writerLabOutput').innerText(), '血常规示白细胞6.50×10⁹/L，血红蛋白98g/L↓；凝血功能示D-二聚体0.32mg/L FEU。');
    assert.match(await page.locator('#writerLabNote').innerText(), /识别 3 项；未识别 1 行/);
    await page.locator('#writerLabMode').selectOption('abnormal');
    assert.equal(await page.locator('#writerLabOutput').innerText(), '血常规示血红蛋白98g/L↓，余所列项目在参考范围内。');
    await page.locator('#writerLabInsert').click();
    await writerStatus(page, /已追加到「辅助检查」/);
    assert.equal(await page.locator('#writerLabInput').inputValue(), '', '追加后清空原文');
    const labs = page.locator('.writer-field-card').filter({has:page.locator('.writer-slot-title',{hasText:/^辅助检查$/})});
    assert.equal(await labs.locator('textarea.writer-input').last().inputValue(), '血常规示血红蛋白98g/L↓，余所列项目在参考范围内。');
    const stored = await page.evaluate(()=>JSON.stringify({local:{...localStorage}, session:{...sessionStorage}}));
    assert.doesNotMatch(stored, /血红蛋白|98|二聚体/, '化验内容不进浏览器存储');
    assert.deepEqual(errors, []);
  } finally {await context.close();}
});

test('writer generates an arthroplasty case from the disease pack with only the side chosen', async()=>{
  const {page, context, errors} = await writerPage(390, true, false);
  try {
    await page.locator('#writerApplyPack').click();
    await writerStatus(page, /请先选择病种包/);
    await page.locator('#writerPack').selectOption('pack-guke-tha-onfh');
    assert.match(await page.locator('#writerPackRelated').innerText(), /髋关节骨关节炎/, '列出关联病种包');
    await page.locator('#writerPackRelated').getByRole('button',{name:/髋关节骨关节炎/}).click();
    assert.equal(await page.locator('#writerPack').inputValue(), 'pack-guke-tha-oa');
    await page.locator('#writerPack').selectOption('pack-guke-tka');
    await page.locator('#writerApplyPack').click();
    await writerStatus(page, /请先选适用侧别/);
    await page.locator('#writerCase [name=side]').selectOption('右侧');
    await page.locator('#writerApplyPack').click();
    await writerStatus(page, /已生成：填入 \d+ 栏/);
    assert.equal(await page.locator('#writerCase [name=diagnosis]').inputValue(), '右膝骨关节炎');
    assert.equal(await page.locator('#writerCase [name=treatmentName]').inputValue(), '右全膝关节置换术');
    assert.match(await page.locator('#writerTodo').innerText(), /术后第 1 天病程[\s\S]*术后第 3 天病程/);
    assert.equal(await page.locator('.writer-blank').count(), 0, '没有要填写的空');
    // 入院记录由院内按首次病程记录生成，书写台不再单列；术前讨论记录跟着手术文书装上。
    assert.doesNotMatch(await page.locator('#writerTodo').innerText(), /入院记录/);
    assert.match(await page.locator('#writerTodo').innerText(), /首次病程记录[\s\S]*术前讨论记录[\s\S]*术前小结/);
    await page.locator('#writerTodo button').filter({has:page.locator('strong',{hasText:/^首次病程记录$/})}).click();
    // 改有名称的选项，其他栏同步。
    const hpi = page.locator('.writer-field-card').filter({has:page.locator('.writer-slot-title',{hasText:/^现病史$/})});
    const course = hpi.locator('.writer-chip').first();
    assert.match(await course.getAttribute('class'), /is-default/);
    await course.selectOption('10年');
    assert.doesNotMatch(await course.getAttribute('class'), /is-default/);
    // 嵌在院内固定文字里的格子单独复制：主诉写进「以“…”为主诉」，病种写进「以…收入我科」。
    const slotCopy = async label => {
      await page.locator('.writer-field-card').filter({has:page.locator('.writer-slot-title',{hasText:new RegExp('^'+label+'$')})}).getByRole('button',{name:'复制本栏'}).click();
      await writerStatus(page, new RegExp('已复制「'+label+'」'));
      return page.evaluate(()=>navigator.clipboard.readText());
    };
    assert.equal(await slotCopy('主诉'), '右膝关节疼痛伴活动受限10年');
    assert.equal(await slotCopy('病种'), '“右膝骨关节炎”');
    assert.match(await slotCopy('诊疗计划'), /于入院后第2天行右全膝关节置换术[\s\S]*\n7\. 中医治疗措施：以“补益肝肾、强筋健骨、通络止痛”为治疗原则/);
    // 中医各格由病种包写好，首次病程记录可整份核对复制。
    page.once('dialog', dialog => dialog.accept());
    await page.locator('#writerCheckCopy').click();
    await writerStatus(page, /已复制整份首次病程记录/);
    const firstNote = await page.evaluate(()=>navigator.clipboard.readText());
    assert.match(firstNote, /\n\n中医初步诊断：膝痹病（肝肾亏虚证）\n\n西医初步诊断：右膝骨关节炎\n\n中医诊断依据：\n患者年老，肝肾亏虚/);
    assert.match(firstNote, /\n\n现病史：\n患者10年前[^\n]*症状改善不明显\n\n病种：/, '现病史结尾接院内的「，今为求进一步诊治」');
    await page.locator('#writerTodo button').filter({has:page.locator('strong',{hasText:/^出院记录$/})}).click();
    let asked='';
    page.once('dialog', dialog => {asked=dialog.message();dialog.accept();});
    await page.locator('#writerCheckCopy').click();
    await writerStatus(page, /已复制整份出院记录/);
    assert.match(asked, /处默认选项/);
    const copied = await page.evaluate(()=>navigator.clipboard.readText());
    assert.match(copied, /^诊疗经过：\n入院后完善围手术期评估[\s\S]*行右全膝关节置换术/);
    assert.doesNotMatch(copied, /入院情况|入院诊断|出院诊断/, '院内自动带入的格子不复制');
    assert.doesNotMatch(copied, /【待填写/);
    await page.locator('#writerTodo button').filter({has:page.locator('strong',{hasText:/^首次病程记录$/})}).click();
    // 改侧别后文字跟着改，需要重新确认。
    await page.locator('#writerCase [name=side]').selectOption('左侧');
    assert.equal(await page.locator('#writerCase [name=diagnosis]').inputValue(), '左膝骨关节炎');
    const complaint = page.locator('.writer-field-card').filter({has:page.locator('.writer-slot-title',{hasText:/^主诉$/})});
    assert.match(await complaint.locator('.writer-pack-text').innerText(), /左膝关节疼痛/);
    assert.equal(await complaint.getAttribute('data-status'), 'pending');
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth), true, 'no horizontal scroll');
    assert.deepEqual(errors, []);
  } finally {await context.close();}
});

// 手机宽度下 html、body 是 overflow-x:clip（styles.css），超出屏幕的内容被直接切掉，scrollWidth 看不出来：
// 逐个找右缘超出屏幕、又不在自己的滚动容器里的元素。
function cutOffElements(page, root) {
  return page.evaluate(selector => {
    const inScroller = element => {
      for (let up = element.parentElement; up && up !== document.body; up = up.parentElement) if (getComputedStyle(up).overflowX !== 'visible') return true;
      return false;
    };
    return [...document.querySelectorAll(selector + ' *')].filter(element => {
      const box = element.getBoundingClientRect();
      return box.width > 0 && (box.right > innerWidth + 1 || box.left < -1) && !inScroller(element);
    }).slice(0, 5).map(element => element.tagName.toLowerCase() + (element.id ? '#' + element.id : '') + [...element.classList].map(name => '.' + name).join(''));
  }, root);
}

test('writer keeps every generated document inside a phone screen even when a choice option is long', async()=>{
  const {page, context, errors} = await writerPage(390, true, false);
  try {
    await page.locator('#writerPack').selectOption('pack-guke-tka');
    await page.locator('#writerCase [name=side]').selectOption('右侧');
    await page.locator('#writerApplyPack').click();
    await writerStatus(page, /已生成/);
    const items = page.locator('#writerTodo button.writer-todo-item');
    const count = await items.count();
    assert.ok(count >= 5);
    let longest = 0;
    for (const advanced of [false, true]) {
      if (advanced) await page.locator('#writerAdvanced').check();
      for (let index = 0; index < count; index++) {
        const title = await items.nth(index).locator('strong').innerText();
        await items.nth(index).click();
        assert.equal(await page.locator('#writerDocTitle').innerText(), title);
        longest = Math.max(longest, ...await page.locator('select.writer-chip option').evaluateAll(options => options.map(option => option.text.length)));
        assert.deepEqual(await cutOffElements(page, '#writerMain'), [], title + (advanced ? '（高级编辑）' : '') + '：没有内容超出屏幕被切掉');
      }
    }
    assert.ok(longest >= 25, '病种包里有比手机屏幕还宽的选项，这个检查才有意义');
    assert.deepEqual(errors, []);
  } finally {await context.close();}
});

test('orthopedic exam scenarios support finding-based search, source review and explicit results', async () => {
  for (const width of [390, 1280]) {
    const {page, context, errors} = await pageFor(width);
    try {
      await page.goto(base + '/tools');
      await page.locator('#openOrthoExam').click();
      const dialog = page.getByRole('dialog', {name: '骨科专科查体'});
      const search = dialog.getByLabel('搜索病种或查体项目');
      const preset = dialog.getByLabel('查体模板');
      const output = dialog.getByLabel('生成正文');
      await search.fill('thompson');
      assert.equal(await preset.locator('option[value="scenario-achilles"]').count(), 1);
      assert.equal(await preset.locator('option[value="scenario-postop-tka"]').count(), 0);
      await search.fill('ａｃｌ');
      await preset.selectOption('scenario-acl');
      await dialog.getByLabel('检查侧别').selectOption('both');
      await dialog.getByText('查体要点与来源').click();
      assert.match(await dialog.locator('details').filter({hasText: '查体要点与来源'}).innerText(), /Berg.*PDF/s);
      await dialog.getByText('逐项录入实际查体', {exact:true}).click();
      assert.equal(await output.inputValue(), '');
      const left = dialog.locator('fieldset[data-exam-side="left"]');
      const right = dialog.locator('fieldset[data-exam-side="right"]');
      await left.getByLabel('Lachman 试验', {exact:true}).selectOption('阳性');
      await left.getByLabel('Lachman 试验补充', {exact:true}).fill('终点感较软');
      await left.getByLabel('轴移试验', {exact:true}).selectOption('暂缓检查');
      await left.getByLabel('轴移试验补充', {exact:true}).fill('疼痛明显');
      const copy = dialog.getByRole('button', {name:'复制正文'});
      assert(await copy.isDisabled());
      await right.getByLabel('Lachman 试验', {exact:true}).selectOption('阴性');
      assert.equal(await output.inputValue(),
        '左侧膝关节查体：Lachman 试验：阳性，终点感较软；轴移试验：暂缓检查，疼痛明显。\n右侧膝关节查体：Lachman 试验：阴性。');
      await dialog.getByRole('button', {name:'查看生成正文'}).click();
      assert.equal(await output.evaluate(field => document.activeElement === field), true);
      assert.equal(await dialog.evaluate(el => el.scrollWidth <= el.clientWidth), true);
      assert.deepEqual(errors, []);
    } finally {
      await context.close();
    }
  }
});


test('orthopedic exam shows full editable tibial plateau text on selection and inserts only on request', async () => {
  for (const width of [390, 1280]) {
    const {page, context, errors} = await pageFor(width);
    try {
      await page.goto(base + '/tools');
      await page.locator('#openOrthoExam').click();
      const dialog = page.getByRole('dialog', {name:'骨科专科查体'});
      const search = dialog.getByLabel('搜索病种或查体项目');
      const picker = dialog.getByLabel('查体模板');
      const example = dialog.getByLabel('病种查体正文（范例）');
      const laterality = dialog.getByLabel('检查侧别');
      await search.fill('胫骨平台骨折');
      assert.equal(await picker.getByRole('option', {name:'胫骨平台骨折', exact:true}).count(), 1);
      await picker.selectOption('scenario-plateau-detail');
      assert(await example.isVisible());
      assert.match(await example.inputValue(), /^患侧.*骨筋膜室.*第一趾蹼.*胫后动脉/u);
      assert.equal(await dialog.getByLabel('生成正文', {exact:true}).isVisible(), false);
      await laterality.selectOption('right');
      const fullExample = await example.inputValue();
      assert.match(fullExample, /^右侧膝与小腿近端查体/u);
      assert.equal(await dialog.evaluate(el => el.scrollWidth <= el.clientWidth), true);
      await page.evaluate(() => Object.defineProperty(navigator, 'clipboard', {
        configurable:true, value:{writeText:async content => {window.__examExample=content;}}
      }));
      await dialog.getByRole('button', {name:'复制查体范例'}).click();
      assert.equal(await page.evaluate(() => window.__examExample), fullExample);

      await page.goto(base + '/note');
      await page.locator('#noteFrameSettings > summary').click();
      await page.locator('#noteFrameExtras input[value=specialExam]').check();
      await page.locator('#noteFrameBuild').click();
      await page.locator('#noteFrameDirectory .note-frame-row')
        .filter({has:page.getByRole('heading', {name:'专科检查', exact:true})})
        .locator('button[aria-expanded]').click();
      const chapter = page.locator('#noteFrameOutput');
      await chapter.fill('原有教学记录');
      await page.locator('#noteFrameOrthoExam').click();
      await picker.selectOption('scenario-plateau-detail');
      assert.equal(await chapter.inputValue(), '原有教学记录');
      const edited = '左侧膝周肿胀，胫骨近端局灶压痛。';
      await example.fill(edited);
      page.once('dialog', prompt => prompt.accept());
      await dialog.getByRole('button', {name:'填入专科检查'}).click();
      assert.equal(await chapter.inputValue(), edited);
      assert.equal(await page.locator('#noteFrameConfirmed').isChecked(), false);
      assert.deepEqual(errors, []);
    } finally {
      await context.close();
    }
  }
});

// 每个页面在手机和平板宽度下都不能左右滚动，也不能有内容超出屏幕被切掉。
// 页面清单取自 vercel.json 的路由，新增页面会自动纳入；另加几个由脚本渲染的子页面，等到对应内容出现再检查。
// 三种宽度各开一个浏览器上下文同时检查：时间几乎都花在等每页网络静下来（networkidle），
// 同时跑不改变检查内容，只是更快；CI 作业有时间上限（见 .github/workflows/security-smoke.yml）。
test('every page fits phone and tablet widths: no sideways scrolling and nothing cut off at the edges',async()=>{
  const pages=[...new Map(config.rewrites.filter(rule=>!/[:*]|.\/$/.test(rule.source)).map(rule=>[rule.destination,[rule.source]])).values()];
  pages.push(['/anatomy', '#parts button'], ['/404.html'],['/bl/guke','.ortho-disease-card'],['/bl/guke/TKA','#caseWorkspace .record-book-section'],
    ['/classification/guke/femoral-neck','#class-types'],['/pathway?p=tha','#dynamicPathway .pathway-title-card'],
    ['/ecg/atlas'],['/search?q=房颤','section[aria-labelledby="site-search-ecg"] .site-search-hit']);
  const results=await Promise.allSettled([360,390,768].map(async width=>{
    const {page,context,errors}=await pageFor(width,{isMobile:width<600,hasTouch:width<600});
    try{
      for(const [route,ready] of pages){
        await page.goto(base+route,{waitUntil:'networkidle'});
        if(ready)await page.locator(ready).first().waitFor({state:'visible'});
        const report=await page.evaluate(()=>{
          const width=document.documentElement.clientWidth, cut=[];
          for(const element of document.body.querySelectorAll('*')){
            const style=getComputedStyle(element);
            if(style.display==='none'||style.visibility==='hidden')continue;
            // 表格、标签行等自己能横向滚动的容器里的内容不算。
            let parent=element.parentElement;
            while(parent&&parent!==document.body&&!/auto|scroll|hidden|clip/.test(getComputedStyle(parent).overflowX))parent=parent.parentElement;
            if(parent&&parent!==document.body)continue;
            // 跨在屏幕左右边缘上的才算被切掉；整个藏在屏幕外的（如收起的抽屉）是有意为之。
            const box=element.getBoundingClientRect();
            if(box.width&&box.height&&((box.left<-1&&box.right>1)||(box.left<width-1&&box.right>width+1))){
              cut.push(element.tagName.toLowerCase()+(element.id?'#'+element.id:'')+(typeof element.className==='string'&&element.className.trim()?'.'+element.className.trim().split(/\s+/).join('.'):'')+' '+Math.round(box.left)+'~'+Math.round(box.right));
            }
          }
          return {width,scroll:document.documentElement.scrollWidth,cut:cut.slice(0,5)};
        });
        assert.ok(report.scroll<=report.width,`${route} 在 ${width}px 下可以左右滚动：内容宽 ${report.scroll}px，屏幕宽 ${report.width}px`);
        assert.deepEqual(report.cut,[],`${route} 在 ${width}px 下有内容超出屏幕`);
      }
      assert.deepEqual(errors,[]);
    }finally{await context.close();}
  }));
  // 三种宽度都跑完再报告，免得一种宽度失败时另外两种还在后台开着页面。
  const failed=results.find(result=>result.status==='rejected');
  if(failed)throw failed.reason;
});

test('学习 → 骨科解剖：独立加载、左右切换、目录与只读分型链接', async () => {
  for (const width of [390, 1366]) {
    const {page, context, errors} = await pageFor(width, {hasTouch: width === 390});
    try {
      const requests = [];
      page.on('request', r => requests.push(new URL(r.url()).pathname));
      for (const route of ['/', '/writer', '/study']) await page.goto(base + route);
      assert.ok(!requests.some(path => /anatomy|three|\.glb$/.test(path)));
      await page.locator('a[href="/anatomy"]').click();
      await page.locator('#parts button').first().waitFor();
      assert.equal(await page.locator('.site-nav [aria-current]').getAttribute('href'), '/study');
      assert.equal(await page.locator('#fma').textContent(), 'SPL98');
      await page.locator('[data-view="right"]').click();
      assert.equal(await page.locator('#fma').textContent(), 'FMA24486');
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      if (width === 390) {
        const stage = await page.locator('.ana-stage').boundingBox();
        const detail = await page.locator('.ana-detail').boundingBox();
        assert.ok(stage.y + stage.height <= detail.y);
      }
      assert.equal(await page.locator('#elements').textContent(), 'FMA24486.obj');
      await page.locator('#lite').click();
      await page.locator('[data-view="left"]').click();
      assert.equal(await page.locator('#representation').textContent(), 'BP8378');
      await page.fill('#filter', '右股骨');
      await page.locator('[data-id="FMA24474"]').click();
      assert.equal(await page.locator('#representation').textContent(), 'BP8920');
      await page.fill('#filter', 'TIBIA');
      await page.locator('[data-id="FMA24478"]').click();
      assert.equal(await page.locator('#representation').textContent(), 'BP9202');
      const before = await page.evaluate(() => JSON.stringify([localStorage, sessionStorage]));
      await page.locator('#atlasLink').click();
      await page.getByText(/Schatzker/).first().waitFor();
      assert.equal(page.url(), base + '/classification/guke/tibial-plateau');
      assert.equal(await page.evaluate(() => JSON.stringify([localStorage, sessionStorage])), before);
      assert.deepEqual(errors, []);
    } finally { await context.close(); }
  }
});

// Project the actual source patella's centre through the default orthographic
// camera. Choosing the femur first ensures the canvas pick changes selection.
test('骨科解剖：双侧髌骨源元素、画布点选、肌肉分层与可见性', async () => {
  const manifest = JSON.parse(fs.readFileSync(path.join(root, 'content/anatomy/manifest.json')));
  for (const width of [390, 1366]) {
    const {page, context, errors} = await pageFor(width, {hasTouch: width === 390, isMobile: width === 390});
    try {
      const models = [];
      page.on('request', r => { if (r.url().endsWith('.glb')) models.push(r.url()); });
      await page.goto(base + '/anatomy?quality=lite');
      const volume = page.locator('#volume');
      const ready = async () => {
        await volume.waitFor({state: 'visible'});
        await settle(page);
      };
      await ready();
      assert.equal(models.length, 1);
      assert.match(models[0], /right-bone/);
      for (const [view, femur, id, fj] of [['right','FMA24474','FMA24486','FJ3381'], ['left','FMA24475','FMA24487','FJ3275']]) {
        await page.locator('[data-view="' + view + '"]').click();
        await ready();
        const entry = manifest.parts.find(p => p.id === id);
        const [min, max] = entry.sources[0].bounds;
        const camera = manifest.models[view];
        const rect = await volume.boundingBox();
        const scale = Math.min(rect.width/camera.width, rect.height/camera.height);
        const position = {
          x: rect.width/2 + ((min[0]+max[0])/2000-camera.center[0])*scale,
          y: rect.height/2 - ((min[2]+max[2])/2000-camera.center[1])*scale
        };
        await page.locator('[data-id="' + femur + '"]').click();
        assert.equal(await page.locator('#fma').textContent(), femur);
        if (width === 390) await volume.tap({position});
        else await volume.click({position});
        assert.equal(await page.locator('#fma').textContent(), id);
        assert.equal(await page.locator('#elements').textContent(), fj);
        await page.locator('#muscle').click();
        await ready();
        assert.ok(models.some(url => url.includes(view + '-muscle')));
        await page.locator('#bone').click();
        await ready();
        assert.match(await page.locator('#detailType').textContent(), /肌肉/);
        await page.locator('#solo').click();
        assert.equal(await page.locator('#solo').getAttribute('aria-pressed'), 'true');
        await page.locator('#alpha').fill('45');
        assert.equal(await page.locator('#alphaValue').textContent(), '45%');
        await page.locator('#hidePart').click();
        assert.equal(await page.locator('#hidePart').textContent(), '显示');
        await page.locator('[data-id="' + femur + '"]').click();
        await ready();
        assert.equal(await page.locator('#bone').getAttribute('aria-pressed'), 'true');
        assert.equal(await page.locator('#fma').textContent(), femur);
        await page.locator('#restore').click();
        await ready();
        assert.equal(await page.locator('#alphaValue').textContent(), '100%');
      }
      await page.locator('[data-view="body"]').click();
      await ready();
      assert.match(models.at(-1), /body-bone/);
      const body = manifest.models.body;
      const rect = await volume.boundingBox();
      const scale = Math.min(rect.width/body.width, rect.height/body.height);
      const [min, max] = manifest.parts.find(p => p.id === 'FMA24486').sources[0].bounds;
      const position = {
        x: rect.width/2 + ((min[0]+max[0])/2000-body.center[0])*scale,
        y: rect.height/2 - ((min[2]+max[2])/2000-body.center[1])*scale
      };
      if (width === 390) await volume.tap({position});
      else await volume.click({position});
      assert.equal(await page.locator('#fma').textContent(), 'FMA24486');
      await page.locator('#focusKnee').click();
      await ready();
      assert.equal(await page.locator('[data-view="right"]').getAttribute('aria-pressed'), 'true');
      assert.deepEqual(errors, []);
    } finally { await context.close(); }
  }
});

test('骨科解剖：弱网、无 WebGL 及模型下载失败均保留真实投影和目录', async () => {
  for (const failure of ['offline-model', 'webgl', 'save-data']) {
    const {page, context, errors} = await pageFor(390);
    try {
      const glbs = [];
      page.on('request', r => { if (r.url().endsWith('.glb')) glbs.push(r.url()); });
      if (failure === 'offline-model') await page.route('**/*.glb', route => route.abort());
      if (failure === 'webgl') await page.addInitScript(() => { HTMLCanvasElement.prototype.getContext = () => null; });
      if (failure === 'save-data') await page.addInitScript(() => {
        Object.defineProperty(navigator, 'connection', {value: {saveData: true}});
      });
      await page.goto(base + '/anatomy/?structure=FMA24477');
      await page.waitForFunction(() => !document.querySelector('#projection').hidden && document.querySelector('#projection').naturalWidth > 0);
      assert.equal(glbs.length, failure === 'offline-model' ? 1 : 0);
      assert.equal(await page.locator('#fma').textContent(), 'FMA24477');
      await page.fill('#filter', 'patella');
      await page.locator('[data-id="FMA24487"]').click();
      assert.equal(await page.locator('#elements').textContent(), failure === 'save-data' ? 'FJ3275' : 'FMA24487.obj');
      assert.deepEqual(errors, []);
    } finally { await context.close(); }
  }
});

test('骨科解剖：3.0 按需加载，两层都开启时可以点选双侧髌骨，关节端和轻量版可切换', async () => {
  const data = JSON.parse(fs.readFileSync(path.join(root, 'content/anatomy/detail/manifest.json')));
  for (const width of [390, 1366]) {
    const {page, context, errors} = await pageFor(width, {hasTouch: width === 390, isMobile: width === 390});
    try {
      const requests = [];
      page.on('request', r => { if (r.url().includes('.glb')) requests.push(r.url()); });
      const canvas = page.locator('#volume');
      async function ready() {
        await canvas.waitFor({state: 'visible'});
        await settle(page);
      }
      await page.goto(base + '/anatomy?atlas=body');
      await ready();
      assert.equal(requests.length, 1);
      assert.match(requests[0], /detail-right-bone/);
      for (const side of ['right', 'left']) {
        await page.locator('[data-view="' + side + '"]').click();
        await ready();
        const part = key => data.parts.find(p => p.side === side && p.key === key);
        const patella = part('patella');
        const [lo, hi] = patella.bounds;
        const c = data.models[side], b = await canvas.boundingBox();
        const scale = Math.min(b.width/c.width, b.height/c.height);
        const position = {
          x: b.width/2 + ((lo[0]+hi[0])/2000-c.center[0])*scale,
          y: b.height/2 - ((lo[2]+hi[2])/2000-c.center[1])*scale
        };
        await page.locator('#muscle').click();
        await ready();
        assert.ok(requests.at(-1).includes('detail-' + side + '-muscle'));
        assert.ok(requests.at(-1).endsWith('.glb.gz'));
        await page.locator('[data-id="' + part('femur').id + '"]').click();
        if (width === 390) await canvas.tap({position});
        else await canvas.click({position});
        assert.equal(await page.locator('#fma').textContent(), patella.id);
        assert.equal(await page.locator('#elements').textContent(), patella.id + '.obj');
        assert.match(await page.locator('#dataset').getAttribute('href'), /20110915/);
        await page.locator('#lite').click();
        await ready();
        assert.equal(await page.locator('#fma').textContent(), patella.id);
        assert.equal(await page.locator('#elements').textContent(), side === 'right' ? 'FJ3381' : 'FJ3275');
        assert.equal(await page.locator('#muscle').getAttribute('aria-pressed'), 'true');
        assert.ok(requests.slice(-2).every(url => !url.includes('detail-') && url.includes(side)));
        await page.locator('#fine').click();
        await ready();
        for (const key of ['femur', 'tibia']) {
          await page.locator('[data-id="' + part(key).id + '"]').click();
          await page.locator('#articular').click();
          assert.equal(await page.locator('#solo').getAttribute('aria-pressed'), 'true');
          assert.match(await page.locator('#stageStatus').textContent(), /局部裁切/);
          await page.locator('#solo').click();
          assert.doesNotMatch(await page.locator('#stageStatus').textContent(), /局部裁切/);
        }
      }
      await page.locator('[data-view="body"]').click();
      await ready();
      assert.ok(await page.locator('#quality').isHidden());
      assert.match(await page.locator('#dataset').textContent(), /4\.0/);
      assert.match(requests.at(-1), /body-bone/);
      assert.deepEqual(errors, []);
    } finally { await context.close(); }
  }
});

test('骨科解剖：不支持解压时使用轻量版，精细肌肉下载失败保留同版二维和目录', async () => {
  for (const unsupported of [true, false]) {
    const {page, context, errors} = await pageFor(390);
    try {
      if (unsupported) await page.addInitScript(() => {
        Object.defineProperty(window, 'DecompressionStream', {value: undefined});
      });
      await page.route('**/*.glb.gz', route => route.abort());
      await page.goto(base + '/anatomy?structure=FMA38933');
      if (unsupported) {
        await page.locator('#volume').waitFor({state: 'visible'});
        assert.ok(await page.locator('#fine').isDisabled());
        assert.equal(await page.locator('#elements').textContent(), 'FJ1443M');
      } else {
        await page.locator('#projection').waitFor({state: 'visible'});
        assert.match(await page.locator('#projection').getAttribute('src'), /detail-left-poster/);
        assert.equal(await page.locator('#elements').textContent(), 'FMA38933.obj');
        await page.locator('#lite').click();
        await page.locator('#volume').waitFor({state: 'visible'});
        assert.equal(await page.locator('#elements').textContent(), 'FJ1443M');
      }
      assert.deepEqual(errors, []);
    } finally { await context.close(); }
  }
});

test('骨科解剖：标注可见性、筋膜独立来源、三层透视选骨与侧向骨面', async () => {
  for (const width of [390, 1366]) {
    const {page, context, errors} = await pageFor(width, {hasTouch: width === 390, isMobile: width === 390});
    try {
      const canvas = page.locator('#volume'), marker = page.locator('#marker');
      const requests = [];
      page.on('request', r => { if (r.url().includes('fascia-')) requests.push(r.url()); });
      const ready = async () => {
        await canvas.waitFor({state: 'visible'});
        await settle(page);
      };
      const toggle = async id => {
        await page.locator('#' + id).click();
        await ready();
      };
      const angle = async value => {
        await page.locator('#angle').selectOption(value);
        await ready();
      };
      await page.goto(base + '/anatomy?atlas=body');
      await ready();
      for (const [side, name, fma, fj, femur, patella] of [
        ['right', '右', 'FMA58776', 'FJ1423', 'FMA24474', 'FMA24486'],
        ['left', '左', 'FMA58777', 'FJ1423M', 'FMA24475', 'FMA24487']
      ]) {
        await page.locator('[data-view="' + side + '"]').click();
        await ready();
        await marker.waitFor({state: 'visible'});
        assert.equal(await marker.locator('text').textContent(), name + '髌骨');
        // A sliver of the patella is visible in the bone-only posterior view.
        // Verify complete occlusion with the posterior muscle layer enabled.
        await toggle('muscle');
        await angle('back');
        await page.waitForFunction(() => document.getElementById('labels').title.includes('被遮挡'));
        assert.ok(await marker.isHidden(), 'The patella must not be labelled through muscle');
        await angle('front');
        assert.ok(!requests.some(url => url.includes(side + '-fascia-')));
        await toggle('fascia');
        assert.match(requests.at(-1), new RegExp('detail-' + side + '-fascia-.*glb.gz$'));
        await angle('lateral');
        await marker.waitFor({state: 'visible'});
        assert.equal(await marker.locator('text').textContent(), name + '髂胫束');
        assert.equal(await page.locator('#elements').textContent(), fma + '.obj');
        await toggle('labels');
        assert.ok(await marker.isHidden());
        await angle('front');
        const box = await canvas.boundingBox();
        // The anterior thigh covers the femoral shaft. Test the very same
        // rendered pixel before and after switching to the bone-only ray.
        const position = {x: box.width / 2, y: box.height * .2};
        const pick = () => width === 390 ? canvas.tap({position}) : canvas.click({position});
        const green = async () => {
          const clip = {x: box.x + position.x - 3, y: box.y + position.y - 3, width: 6, height: 6};
          const png = await page.screenshot({clip});
          return page.evaluate(async encoded => {
            const bytes = Uint8Array.from(atob(encoded), c => c.charCodeAt(0));
            const img = await createImageBitmap(new Blob([bytes], {type: 'image/png'}));
            const ctx = document.createElement('canvas').getContext('2d');
            ctx.drawImage(img, 0, 0);
            const pixels = ctx.getImageData(0, 0, img.width, img.height).data;
            let sum = 0;
            for (let i = 1; i < pixels.length; i += 4) sum += pixels[i];
            return 4 * sum / pixels.length;
          }, png.toString('base64'));
        };
        const covered = await green();
        await pick();
        assert.match(await page.locator('#detailType').textContent(), /肌肉/);
        await toggle('pierce');
        assert.ok(await green() > covered + 25, 'The overlay must actually become translucent');
        // Entering this mode may already focus the femur. Start on a different
        // bone so that the next assertion requires an actual ray intersection.
        await page.locator('[data-id="' + patella + '"]').click();
        assert.equal(await page.locator('#fma').textContent(), patella);
        await pick();
        assert.equal(await page.locator('#fma').textContent(), femur);
        await angle('patella');
        assert.equal(await page.locator('#fma').textContent(), patella);
        assert.equal(await page.locator('#solo').getAttribute('aria-pressed'), 'true');
        assert.doesNotMatch(await page.locator('#stageStatus').textContent(), /局部裁切/);
        await angle('tibia');
        assert.match(await page.locator('#stageStatus').textContent(), /局部裁切/);
        await toggle('homeView');
        assert.equal(await page.locator('#solo').getAttribute('aria-pressed'), 'false');
        await page.locator('[data-id="' + fma + '"]').click();
        await toggle('lite');
        assert.equal(await page.locator('#elements').textContent(), fj);
        assert.ok(requests.at(-1).includes(side + '-fascia-') && !requests.at(-1).includes('detail-'));
        await toggle('restore');
        await toggle('fine');
        assert.equal(await page.locator('#fascia').getAttribute('aria-pressed'), 'false');
        assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      }
      assert.deepEqual(errors, []);
    } finally { await context.close(); }
  }
});

test('骨科解剖：学习入口打开整膝，按层剥离、同位切换源面、回到全身', async () => {
  for (const width of [390, 1366]) {
    const {page, context, errors} = await pageFor(width, {hasTouch: width === 390, isMobile: width === 390});
    try {
      await page.addInitScript(() => Object.defineProperty(navigator, 'connection', {value: undefined}));
      const requested = [];
      page.on('request', r => { if (r.url().includes('.glb')) requested.push(r.url()); });
      await page.goto(base + '/study');
      await page.locator('a[href="/anatomy"]').click();
      const canvas = page.locator('#volume');
      const ready = async () => {
        await canvas.waitFor({state: 'visible'});
        await settle(page);
      };
      const select = async name => {
        await page.selectOption('#preset', name);
        await ready();
      };
      await ready();
      assert.equal(requested.length, 10);
      const density = width >= 1000 ? 'native' : 'mobile';
      assert.equal(requested.filter(u => u.includes('anatomy-spl-' + density + '-')).length, 9);
      assert.equal(requested.filter(u => u.includes('anatomy-spl-teaching-')).length, 1);
      assert.equal(await page.locator('#parts [data-id^="SPL"]').count(), 48);
      assert.equal(await page.locator('#parts [data-id^="ED"]').count(), 42);
      assert.equal(await page.locator('#parts [data-id^="LM"]').count(), 33);
      assert.equal(await page.locator('#openFocus, #closeUp').count(), 0);
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      await page.locator('#parts [data-id="SPL95"]').click();
      const box = await canvas.boundingBox();
      // Real RAS patella centroid in the front projection, offset superiorly
      // to avoid the overlying patellar ligament.
      const scale = Math.min(box.width / .145, box.height / .1536);
      await page.mouse.click(box.x + box.width / 2 + .011 * scale, box.y + box.height / 2 - .029 * scale);
      assert.equal(await page.locator('#fma').textContent(), 'SPL98');
      await page.fill('#filter', 'ACL');
      await page.locator('[data-id="SPL31"]').click();
      await ready();
      assert.equal(await page.locator('#preset').inputValue(), 'front');
      assert.equal(await page.locator('#partName').textContent(), '前交叉韧带');
      assert.match(await page.locator('#elements').textContent(), /496.*537/);
      await page.locator('#hidePart').click();
      assert.equal(await page.locator('#hidePart').textContent(), '显示');
      await page.locator('#hidePart').click();
      await page.locator('#solo').click();
      assert.equal(await page.locator('#solo').getAttribute('aria-pressed'), 'true');
      await page.locator('#solo').click();
      await page.fill('#filter', '外侧半月板');
      await page.locator('[data-id="SPL81"]').click();
      await ready();
      assert.equal(await page.locator('#angle').inputValue(), 'top');
      await page.locator('#fine').click();
      await ready();
      assert.equal(await page.locator('#fma').textContent(), 'SPL81');
      assert.equal(await page.locator('#angle').inputValue(), 'top');
      assert.equal(requested.filter(u => u.includes('spl-native-')).length, width === 390 ? 4 : 9);
      await select('back');
      assert.equal(await page.locator('#fma').textContent(), 'SPL62');
      assert.equal(await page.locator('#vessel').getAttribute('aria-pressed'), 'true');
      await page.locator('#lite').click();
      await ready();
      await select('section');
      const cut = await canvas.boundingBox();
      await page.mouse.click(cut.x + cut.width/2, cut.y + cut.height/2 - .023 * scale);
      assert.equal(await page.locator('#fma').textContent(), 'SPL95');
      await page.locator('#slice').fill('23');
      await settle(page);
      assert.equal(await page.locator('#slice').inputValue(), '23');
      await page.locator('#restore').click();
      await ready();
      assert.equal(await page.locator('#slice').isVisible(), false);
      await page.locator('#ligament').click();
      await ready();
      assert.equal(await page.locator('#ligament').getAttribute('aria-pressed'), 'false');
      await page.locator('[data-view="body"]').click();
      await ready();
      assert.equal(await page.locator('#preset').isVisible(), false);
      assert.equal(await page.locator('#parts [data-id^="SPL"]').count(), 0);
      assert.deepEqual(errors, []);
    } finally { await context.close(); }
  }
});

test('骨科解剖：整膝原始面失败时保留轻量版，可重试或切换到独立骨肌场景', async () => {
  const {page, context, errors} = await pageFor(390);
  try {
    const match = '**/anatomy-spl-native-ligament-*.glb.gz';
    await page.route(match, r => r.abort());
    await page.goto(base + '/anatomy?structure=SPL32');
    await page.locator('#volume').waitFor();
    await page.locator('#fine').click();
    await page.locator('#modelInfo').filter({hasText: '加载失败'}).waitFor();
    await page.locator('#volume').waitFor();
    assert.equal(await page.locator('#fma').textContent(), 'SPL32');
    assert.equal(await page.locator('#lite').getAttribute('aria-pressed'), 'true');
    await page.unroute(match);
    await page.locator('#fine').click();
    await page.locator('#volume').waitFor();
    assert.equal(await page.locator('#fine').getAttribute('aria-pressed'), 'true');
    await page.locator('[data-view="left"]').click();
    await page.locator('#volume').waitFor();
    assert.equal(await page.locator('#fma').textContent(), 'FMA24487');
    assert.deepEqual(errors, []);
  } finally { await context.close(); }
});

test('骨科解剖：整膝省流、无 WebGL、无解压和请求失败时可查阅目录与来源', async () => {
  for (const failure of ['save', 'webgl', 'gzip', 'network']) {
    const {page, context, errors} = await pageFor(390);
    try {
      const models = [];
      page.on('request', r => { if (r.url().includes('.glb')) models.push(r.url()); });
      if (failure === 'network') await page.route('**/*.glb.gz', r => r.abort());
      await page.addInitScript(mode => {
        if (mode === 'save') Object.defineProperty(navigator, 'connection', {value: {saveData: true}});
        if (mode === 'webgl') HTMLCanvasElement.prototype.getContext = () => null;
        if (mode === 'gzip') window.DecompressionStream = undefined;
      }, failure);
      await page.goto(base + '/anatomy');
      await page.waitForFunction(() => !document.querySelector('#projection').hidden && document.querySelector('#projection').naturalWidth > 0);
      if (failure !== 'network') assert.equal(models.length, 0);
      await page.fill('#filter', 'PCL');
      await page.locator('[data-id="SPL32"]').click();
      assert.equal(await page.locator('#partName').textContent(), '后交叉韧带');
      assert.match(await page.locator('#dataset').textContent(), /SPL/);
      assert.deepEqual(errors, []);
    } finally { await context.close(); }
  }
});

test('骨科解剖：教学重建与原始分割互斥，表面标志和独立右膝均可追溯', async () => {
  const {page, context, errors} = await pageFor(390, {hasTouch: true, isMobile: true});
  try {
    const files = [];
    page.on('request', r => { if (r.url().includes('.glb')) files.push(r.url()); });
    await page.goto(base + '/anatomy?atlas=mri');
    const ready = () => page.locator('#volume').waitFor({state: 'visible'});
    await ready();
    assert.equal(await page.locator('#parts button').count(), 48);
    assert.ok(files.every(u => u.includes('anatomy-spl-mobile-')));
    await page.locator('[data-view="spl"]').click();
    await ready();
    await page.fill('#filter', '股四头肌腱');
    await page.locator('[data-id="EDQT"]').click();
    await ready();
    assert.match(await page.locator('#representation').textContent(), /教学重建.*非 MRI/);
    await page.fill('#filter', 'Gerdy');
    await page.locator('[data-id="LM48"]').click();
    await ready();
    assert.equal(await page.locator('#representation').textContent(), '胫骨');
    await page.locator('#marker').waitFor();
    await page.selectOption('#preset', 'deepMcl');
    await ready();
    assert.equal(await page.locator('#fma').textContent(), 'EDMD');
    await page.fill('#filter', '');
    assert.match(await page.locator('[data-id="SPL34"]').textContent(), /未显示/);
    await page.selectOption('#preset', 'section');
    await ready();
    assert.equal(await page.locator('#parts [data-id^="ED"]').count(), 0);
    assert.equal(files.filter(url => url.includes('teaching-')).length, 1);
    assert.equal(files.filter(url => url.includes('um-context')).length, 0);
    await page.locator('[data-view="context"]').click();
    await ready();
    assert.equal(await page.locator('#parts button').count(), 32);
    assert.equal(await page.locator('#parts [data-id^="UM"]').count(), 32);
    assert.equal(files.filter(url => url.includes('um-context')).length, 1);
    await page.locator('[data-id="UM16"]').click();
    await ready();
    assert.equal(await page.locator('#partName').textContent(), '股二头肌短头');
    assert.equal(files.filter(url => url.includes('um-leg')).length, 0);
    await page.locator('[data-view="leg"]').click();
    await ready();
    assert.equal(await page.locator('#parts [data-id^="UM"]').count(), 66);
    assert.equal(await page.locator('#parts button').count(), 260);
    assert.equal(await page.locator('[data-id="UM41"]').count(), 0);
    assert.equal(await page.locator('#parts [data-id^="PH"]').count(), 14);
    await page.selectOption('#limbPreset', 'bones');
    await ready();
    assert.equal(await page.locator('#angle').inputValue(), 'dorsal');
    assert.match(await page.locator('#representation').textContent(), /FMA43253/);
    await page.locator('#lite').click();
    await ready();
    assert.equal(await page.locator('#parts button').count(), 67);
    assert.equal(await page.locator('[data-id="UM41"]').count(), 1);
    assert.equal(await page.locator('#muscle').getAttribute('aria-pressed'), 'false');
    assert.equal(await page.locator('#angle').inputValue(), 'dorsal');
    assert.equal(await page.locator('#parts [data-id^="PH"]').count(), 0);
    await page.locator('#fine').click();
    await ready();
    for (const [preset, name] of [['flexors','趾长屈肌腱'],['plantarArteries','足底跖动脉与趾底总动脉'],
      ['plantarVeins','足底跖静脉'],['plantarNerves','趾底总神经'],['dorsal','足背动脉'],
      ['ankleLateral','距腓前韧带'],['ankleMedial','三角韧带 · 胫舟部'],['ankleFront','伸肌下支持带'],
      ['dorsalDeep','腓深神经足背内侧支'],['dorsalArteries','足背动脉'],
      ['dorsalNerves','腓深神经足背内侧支'],['tunnel','胫神经'],['veins','大隐静脉']]) {
      await page.selectOption('#limbPreset', preset);
      await ready();
      assert.equal(await page.locator('#partName').textContent(), name);
      assert.match(await page.locator('#representation').textContent(), /非分割/);
    }
    assert.ok(await page.locator('#sheath').isVisible());
    for (const [query, id, angle] of [['ATFL','LGATF','lateral'], ['胫骨前肌腱鞘','SHTA','front'], ['小趾趾背神经','NRX5','dorsal']]) {
      await page.fill('#filter', query);
      await page.locator('[data-id="'+id+'"]').click();
      await ready();
      assert.equal(await page.locator('#angle').inputValue(), angle);
      assert.equal(await page.locator('#fma').textContent(), id);
      assert.match(await page.locator('#representation').textContent(), /非分割/);
    }
    for (const [query, id, label] of [['甲周','NRD1','拇趾趾底固有神经'], ['小趾趾底静脉','VED5','第5趾趾底静脉'],
      ['第二趾趾底固有动脉','ARD2','第2趾趾底固有动脉'], ['Baxter','NRBX','跟下神经（小趾展肌支）']]) {
      await page.fill('#filter', query);
      await page.locator('[data-id="'+id+'"]').click();
      await ready();
      assert.equal(await page.locator('#partName').textContent(), label);
      assert.match(await page.locator('#representation').textContent(), /非分割/);
      assert.equal(await page.locator('#angle').inputValue(), 'plantar');
    }
    await page.fill('#filter', 'UM63');
    await page.locator('[data-id="UM63"]').click();
    assert.match(await page.locator('#representation').textContent(), /教学牵开/);
    await page.fill('#filter', 'plantar arch');
    await page.locator('[data-id="ARDA"]').click();
    assert.equal(await page.locator('#partName').textContent(), '足底深弓');
    await page.locator('#restore').click();
    await ready();
    assert.equal(await page.locator('[data-zone="whole"]').getAttribute('aria-pressed'), 'true');
    await page.selectOption('#angle', 'plantar');
    assert.equal(await page.locator('[data-zone="foot"]').getAttribute('aria-pressed'), 'true');
    await page.locator('[data-zone="whole"]').click();
    assert.equal(await page.locator('#angle').inputValue(), 'front');
    await page.locator('[data-zone="foot"]').click();
    await page.locator('#muscle').click();
    await ready();
    assert.equal(await page.locator('#muscle').getAttribute('aria-pressed'), 'false');
    await page.fill('#filter', '跟骨');
    await page.locator('[data-id="UM35"]').click();
    assert.equal(await page.locator('#partName').textContent(), '跟骨');
    assert.equal(await page.locator('#pierce').getAttribute('aria-pressed'), 'true');
    await page.fill('#filter', '臀小肌');
    await page.locator('[data-id="UM45"]').click();
    await page.locator('#marker').waitFor();
    assert.equal(await page.locator('#pierce').textContent(), '还原周围');
    await page.locator('#pierce').click();
    assert.equal(await page.locator('#pierce').textContent(), '透视选骨');
    await page.fill('#filter', 'achilles');
    await page.locator('[data-id="UM67"]').click();
    assert.equal(await page.locator('#partName').textContent(), '跟腱');
    assert.equal(await page.locator('#angle').inputValue(), 'back');
    assert.equal(await page.locator('[data-zone="calf"]').getAttribute('aria-pressed'), 'true');
    await page.locator('#solo').click();
    assert.equal(await page.locator('#solo').getAttribute('aria-pressed'), 'true');
    await page.locator('#restore').click();
    await ready();
    await page.locator('#dimension').click();
    await page.waitForFunction(() => !document.querySelector('#projection').hidden && document.querySelector('#projection').naturalWidth > 0);
    assert.match(await page.locator('#projection').getAttribute('src'), /projection-limb/);
    await page.locator('#dimension').click();
    await ready();
    assert.equal(files.filter(url => url.includes('um-context')).length, 1);
    assert.equal(files.filter(url => url.includes('um-leg')).length, 1);
    assert.equal(files.filter(url => url.includes('um-support')).length, 1);
    assert.equal(files.filter(url => url.includes('um-routes')).length, 1);
    await page.locator('[data-view="context"]').click();
    await ready();
    assert.equal(await page.locator('#parts button').count(), 32);
    await page.locator('#mri').click();
    await ready();
    assert.equal(await page.locator('#parts button').count(), 48);
    assert.deepEqual(errors, []);
  } finally { await context.close(); }
});

test('骨科解剖：点选描边独立于标注，皮肤可剥离且失败时不影响皮下模型', async () => {
  const {page, context, errors} = await pageFor(390, {isMobile:true, hasTouch:true});
  try {
    const files = [];
    page.on('request', r => { if (r.url().includes('um-skin-') && r.url().includes('.glb')) files.push(r.url()); });
    const volume = page.locator('#volume');
    const ready = async () => {
      await volume.waitFor({state:'visible'});
      await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    };
    const stroke = async () => {
      const png = await volume.screenshot();
      return page.evaluate(async encoded => {
        const bytes = Uint8Array.from(atob(encoded), c => c.charCodeAt(0));
        const image = await createImageBitmap(new Blob([bytes], {type:'image/png'}));
        const canvas = document.createElement('canvas');
        canvas.width = image.width;
        canvas.height = image.height;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(image, 0, 0);
        const pixels = ctx.getImageData(0, 0, image.width, image.height).data;
        let count = 0;
        for (let i = 0; i < pixels.length; i += 4) {
          if (pixels[i] < 95 && pixels[i+1] > 226 && pixels[i+2] > 212) count++;
        }
        return count;
      }, png.toString('base64'));
    };
    await page.goto(base+'/anatomy?atlas=leg');
    await ready();
    assert.equal(files.length, 0);
    const pattern = '**/anatomy-um-skin-*.glb.pack.gz';
    await page.route(pattern, r => r.abort());
    await page.selectOption('#limbPreset', 'skin');
    await ready();
    assert.match(await page.locator('#modelInfo').textContent(), /皮肤层加载失败/);
    assert.equal(await page.locator('#fine').getAttribute('aria-pressed'), 'true');
    await page.unroute(pattern);
    await page.click('#skin');
    await ready();
    await page.click('#labels');
    const before = await stroke();
    const rect = await volume.boundingBox();
    const tap = async () => {
      await volume.tap({position:{x:rect.width * .5, y:rect.height * .70}});
      await ready();
    };
    await tap();
    assert.equal(await page.locator('#fma').textContent(), 'SKCA');
    assert.ok(await page.locator('#marker').isHidden());
    assert.ok(await stroke() > before + 70, 'A real tap should outline the calf with text labels disabled');
    await page.click('#peel');
    assert.ok(await stroke() <= before + 5, 'Hidden skin must not leave a floating outline');
    await tap();
    assert.match(await page.locator('#fma').textContent(), /^UM/);
    await page.click('#peel');
    await tap();
    assert.equal(await page.locator('#fma').textContent(), 'SKCA');
    await page.click('#solo');
    assert.ok(await stroke() > before + 70);
    await page.click('#solo');
    await page.click('#skin');
    await ready();
    await page.click('#skin');
    await ready();
    assert.equal(files.length, 2, 'successful skin download is cached after retry');
    await page.click('#lite');
    await ready();
    assert.equal(await page.locator('#parts [data-id^="SK"]').count(), 0);
    assert.ok(await page.locator('#skin').isHidden());
    assert.deepEqual(errors, []);
  } finally { await context.close(); }
});

test('骨科解剖：足骨入口按需取包，右腿教学层失败可回原模型并重试', async () => {
  const {page, context, errors} = await pageFor(390, {isMobile:true, hasTouch:true});
  try {
    const files = [];
    page.on('request', r => { if (r.url().includes('.glb')) files.push(r.url()); });
    const ready = () => page.locator('#volume').waitFor({state:'visible'});
    await page.goto(base+'/anatomy?atlas=leg&layer=bones');
    await ready();
    assert.equal(await page.locator('#fma').textContent(), 'PH11');
    assert.equal(files.length, 3);
    assert.ok(files.every(url => !url.includes('um-routes')));
    const pattern = '**/anatomy-um-routes-*.glb.pack.gz';
    await page.route(pattern, route => route.abort());
    await page.selectOption('#limbPreset', 'plantar');
    await ready();
    assert.match(await page.locator('#modelInfo').textContent(), /恢复原模型/);
    assert.equal(await page.locator('#parts button').count(), 67);
    await page.unroute(pattern);
    await page.click('#fine');
    await ready();
    assert.equal(await page.locator('#parts button').count(), 260);
    await page.goto(base+'/anatomy?atlas=leg&structure=NRDD');
    await ready();
    assert.equal(await page.locator('#angle').inputValue(), 'dorsal');
    assert.equal(await page.locator('#partName').textContent(), '腓深神经足背内侧支');
    await page.locator('#marker').waitFor();
    assert.deepEqual(errors, []);
  } finally { await context.close(); }
});

test('骨科解剖：教学方位、关节间隙和血管变异仅在教学层显示，边缘包可独立降级', async () => {
  const {page, context, errors} = await pageFor(390, {hasTouch: true, isMobile: true});
  try {
    const match = '**/anatomy-spl-edges-mobile-*.bin.gz';
    await page.route(match, route => route.abort());
    const ready = () => page.locator('#volume').waitFor({state: 'visible'});
    await page.goto(base + '/anatomy?structure=GDJC');
    await ready();
    const guides = page.locator('#parts [data-id^="GD"]');
    assert.equal(await guides.count(), 15);
    assert.equal(await page.locator('#preset').inputValue(), 'cavity');
    assert.match(await page.locator('#modelInfo').textContent(), /仅示间隙.*边缘校正不可用/);
    await page.unroute(match);
    for (const [preset, id, type] of [['biceps','GDBS','方位区'], ['reflection','GDPF','薄层示意'],
      ['rim','GDAS','轮廓示意'], ['supply','GDAT','典型路径'], ['deepFlow','GDPR','变异路径']]) {
      await page.selectOption('#preset', preset);
      await ready();
      assert.equal(await page.locator('#fma').textContent(), id);
      assert.match(await page.locator('#modelInfo').textContent(), new RegExp(type + '.*非 MRI'));
      assert.doesNotMatch(await page.locator('#modelInfo').textContent(), /边缘校正不可用/);
    }
    await page.selectOption('#preset', 'section');
    await ready();
    assert.equal(await guides.count(), 0);
    await page.click('#mri');
    await ready();
    assert.equal(await page.locator('#parts button').count(), 48);
    assert.equal(await guides.count(), 0);
    assert.deepEqual(errors, []);
  } finally { await context.close(); }
});

test('骨科解剖：教学材质与图层纯色同位切换，展开和原分割维持独立', async () => {
  const {page, context, errors} = await pageFor(390, {hasTouch: true, isMobile: true});
  try {
    const files = [];
    page.on('request', r => { if (/\.glb|\.bin\.gz/.test(r.url())) files.push(r.url()); });
    await page.goto(base + '/study');
    await page.locator('a[href="/anatomy"]').click();
    const ready = () => page.locator('#volume').waitFor({state: 'visible'});
    await ready();
    const finish = page.locator('#finish');
    assert.match(await page.locator('#modelInfo').textContent(), /教学材质示意，非 MRI\/组织学测量/);
    const count = files.length;
    const swatch = () => page.locator('#tendon circle').getAttribute('fill');
    const blue = await swatch();
    assert.equal(await page.locator('[data-id="SPL35"] circle').getAttribute('fill'), blue);
    await page.selectOption('#angle', 'medial');
    await page.fill('#alpha', '60');
    await page.click('#expand');
    await page.locator('#theatre[open] #volume').waitFor();
    await finish.click();
    assert.notEqual(await swatch(), blue);
    assert.equal(await page.locator('#angle').inputValue(), 'medial');
    assert.equal(await page.locator('#alpha').inputValue(), '60');
    await page.keyboard.press('Escape');
    await page.locator('.ana-stage #volume').waitFor();
    await finish.click();
    assert.equal(await swatch(), blue);
    assert.equal(files.length, count);
    await page.selectOption('#preset', 'section');
    await ready();
    assert.ok(await finish.isHidden());
    await page.click('#mri');
    await ready();
    assert.ok(await finish.isHidden());
    await page.locator('[data-view="context"]').click();
    await ready();
    assert.ok(await finish.isVisible());
    assert.deepEqual(errors, []);
  } finally { await context.close(); }
});

test('骨科解剖：补建文件不可用只显示 MRI，恢复教学版后可重试', async () => {
  const {page, context, errors} = await pageFor(390);
  try {
    const match = '**/anatomy-spl-teaching-*.glb.gz';
    await page.route(match, route => route.abort());
    await page.goto(base + '/anatomy?structure=EDMR');
    await page.locator('#volume').waitFor();
    assert.equal(await page.locator('#parts button').count(), 48);
    assert.match(await page.locator('#modelInfo').textContent(), /补建加载失败/);
    await page.unroute(match);
    await page.locator('[data-view="spl"]').click();
    await page.locator('#volume').waitFor();
    assert.equal(await page.locator('#parts [data-id^="ED"]').count(), 42);
    assert.deepEqual(errors, []);
  } finally { await context.close(); }
});

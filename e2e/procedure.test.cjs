const assert = require('node:assert/strict');
const {test, before, after} = require('node:test');
const {startSite, stopSite, pageFor} = require('./site-fixture.cjs');
let base;
before(async () => { ({base} = await startSite()); });
after(stopSite);

test('学习 → 骨科解剖 → 全髋置换，触屏目录、字幕、暂停和拖动', async () => {
  const {page, context, errors} = await pageFor(390, {hasTouch: true, isMobile: true});
  try {
    const files = [];
    page.on('request', r => files.push(new URL(r.url()).pathname));
    page.on('console', message => {
      if (message.type() === 'error' && /Shader Error|VALIDATE_STATUS|GL_INVALID/.test(message.text())) errors.push(message.text());
    });
    await page.goto(base + '/study');
    await page.locator('a[href="/anatomy"]').tap();
    const link = page.locator('.ana-movie[href="/anatomy?procedure=tha"]');
    await link.waitFor();
    assert.ok(!files.some(f => /anatomy-(procedure|player|stage|instruments|studio|tissue|exposure)-/.test(f)));
    await link.tap();
    await page.waitForURL('**/anatomy?procedure=tha');
    await page.locator('#movieCanvas[data-frame]').waitFor({timeout: 60000});
    assert.equal(await page.locator('#movieStatus').textContent(), '');
    assert.equal(await page.locator('#endTime').textContent(), '01:32');
    assert.equal(await page.locator('#movieSteps button').count(), 24);
    assert.ok(await page.evaluate(() => document.querySelector('#procedure').scrollWidth <= innerWidth));
    await page.locator('#playMovie').tap();
    await page.waitForFunction(() => document.querySelector('#movieTime').valueAsNumber > .05);
    await page.locator('#playMovie').tap();
    assert.equal(await page.locator('#playMovie').getAttribute('aria-label'), '播放');
    for (const [second,title,label] of [
      ['22.2','显露切口','切口'],['26','脂肪与深筋膜','深筋膜'],
      ['27.35','脂肪与深筋膜','肌间隙'],['30.7','牵开与显露','内侧血管神经 · 投影'],
      ['33.2','切开关节囊','关节液'],['35.2','切开关节囊','股骨头'],
      ['24.45','显露切口','皮下脂肪']
    ]) {
      await page.locator('#movieTime').fill(second);
      assert.equal(await page.locator('#shotTitle').textContent(),title);
      assert.ok((await page.locator('#movieLabels text[visibility="visible"]').allTextContents()).includes(label));
    }
    await page.locator('#openShots').tap();
    await page.locator('#movieSteps button').nth(13).tap();
    assert.equal(await page.locator('#movieCanvas').getAttribute('data-frame'), '植入金属臼杯');
    await page.locator('#trialMovie').tap();
    assert.equal(await page.locator('#trialMovie').getAttribute('aria-pressed'),'true');
    await page.locator('#trialMovie').tap();
    await page.locator('#nextShot').tap();
    assert.equal(await page.locator('#caption').textContent(), '装入内衬，与人工股骨头配合活动');
    await page.locator('#prevShot').tap();
    assert.equal(await page.locator('#shotCount').textContent(), '14 / 24');
    const canvas = page.locator('#movieCanvas');
    const before = await canvas.boundingBox();
    await page.mouse.move(before.x+175,before.y+175);
    await page.mouse.down();
    await page.mouse.move(before.x+230,before.y+190,{steps:3});
    await page.mouse.up();
    await page.mouse.wheel(0,-120);
    assert.ok(await page.locator('#resetMovie').isEnabled());
    await page.locator('#nextShot').tap();
    assert.ok(await page.locator('#resetMovie').isEnabled());
    await page.locator('#resetMovie').tap();
    await page.locator('#resetMovie').waitFor({state:'hidden'});
    assert.deepEqual(await page.locator('#movieSpeed option').evaluateAll(rows => rows.map(el => +el.value)),[.5,1,1.5,2]);
    await page.locator('#movieSpeed').selectOption('2');
    await page.locator('#stepMovie').tap();
    await page.locator('#playMovie').tap();
    await page.waitForFunction(() => document.querySelector('#playMovie').getAttribute('aria-label')==='播放');
    assert.equal(await page.locator('#shotCount').textContent(),'15 / 24');
    await page.locator('#playMovie').tap();
    await page.waitForFunction(() => document.querySelector('#shotCount').textContent==='16 / 24');
    await page.locator('#movieTime').fill('92.75');
    assert.equal(await page.locator('#shotCount').textContent(), '24 / 24');
    assert.equal(await page.locator('#playMovie').getAttribute('aria-label'), '重播');
    await page.locator('#movieInfo').tap();
    assert.equal(await page.locator('#movieNotes[open] li').count(), 5);
    assert.deepEqual(errors, []);
  } finally { await context.close(); }
});

test('直接打开手术链接，WebGL 或骨肌模型不可用时仍可逐镜阅读，退出返回解剖页', async () => {
  for (const mode of ['webgl', 'source']) {
    const {page, context, errors} = await pageFor(1366);
    try {
      const files = [];
      page.on('request', r => files.push(new URL(r.url()).pathname));
      if (mode === 'source') await page.route('**/anatomy-um-context-*.glb.pack.gz', r => r.abort());
      else await page.addInitScript(() => { HTMLCanvasElement.prototype.getContext = () => null; });
      await page.goto(base + '/anatomy?procedure=tha');
      await page.locator('#movieCanvas[hidden]').waitFor({state: 'attached'});
      assert.match(await page.locator('#movieStatus').textContent(), /文字分镜/);
      await page.keyboard.press('ArrowRight');
      assert.equal(await page.locator('#shotCount').textContent(), '02 / 24');
      await page.locator('#movieSteps button').nth(4).click();
      assert.match(await page.locator('#movieStatus').textContent(), /股神经.*股动脉.*股静脉/);
      assert.ok(!files.some(f => f.includes('anatomy-spl-')));
      if (mode === 'webgl') assert.ok(!files.some(f => f.includes('.glb')));
      await page.locator('#exitMovie').click();
      await page.waitForURL(base + '/anatomy');
      assert.deepEqual(errors, []);
    } finally { await context.close(); }
  }
});

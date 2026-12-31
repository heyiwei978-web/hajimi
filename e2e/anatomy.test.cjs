const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {test, before, after} = require('node:test');
const {root, startSite, stopSite, pageFor, settle} = require('./site-fixture.cjs');
let base;
before(async () => { ({base} = await startSite()); });
after(stopSite);

async function switchAtlas(page, view) {
  await page.click('#viewPicker');
  await page.locator('#viewMenu [data-view="' + view + '"]').click();
  await page.locator('#viewMenu').waitFor({state:'hidden'});
}

test('图谱选择按部位分组，键盘和触屏可返回当前模型，图层按需展开', async () => {
  for (const width of [320, 390, 976, 1366]) {
    const touch = width < 500;
    const {page, context, errors} = await pageFor(width, {
      isMobile: touch, hasTouch: touch, viewport: {width, height: width === 320 ? 667 : 844}
    });
    try {
      await page.goto(base + '/anatomy?atlas=mri');
      await page.locator('#volume').waitFor();
      const trigger = page.getByRole('button', {name:'切换图谱，当前为左膝 MRI 原分割'});
      const menu = page.getByRole('dialog', {name:'切换图谱'});
      const layerPicker = page.locator('#layerPicker');
      assert.ok(await trigger.isVisible());
      assert.ok(await menu.isHidden());
      assert.equal(await page.locator('.ana-views button:visible').count(), 1);
      assert.ok(await page.locator('.ana-movie').isVisible());
      assert.ok(await page.locator('#layers').isHidden());
      assert.equal(await layerPicker.getAttribute('aria-expanded'), 'false');
      const part = await page.textContent('#partName');
      if (touch) await trigger.tap();
      else await trigger.press('Enter');
      await menu.waitFor();
      assert.deepEqual(await menu.locator('section h3').allTextContents(), ['全身', '下肢', '膝关节']);
      assert.equal(await menu.locator('[aria-pressed=true]').count(), 1);
      assert.ok(await menu.locator('#mri:focus').isVisible());
      assert.ok(await menu.evaluate(el => el.scrollWidth <= el.clientWidth));
      if (touch) await page.getByRole('button', {name:'关闭图谱选择'}).tap();
      else await page.keyboard.press('Escape');
      await menu.waitFor({state:'hidden'});
      assert.ok(await trigger.evaluate(el => document.activeElement === el));
      assert.equal(await page.textContent('#partName'), part);
      await layerPicker.click();
      assert.equal(await layerPicker.getAttribute('aria-expanded'), 'true');
      if (touch) {
        const bottom = await page.locator('.site-nav').evaluate(nav => nav.getBoundingClientRect().top);
        assert.ok(await page.locator('#layers').evaluate((el, limit) => el.getBoundingClientRect().bottom <= limit, bottom));
      }
      const layers = page.locator('#layers button:visible');
      const count = await layers.count();
      assert.ok(count > 3);
      assert.equal(await page.textContent('#layerCount'), count + '/' + count);
      await page.click('#ligament');
      await page.locator('#volume').waitFor();
      assert.equal(await page.textContent('#layerCount'), (count - 1) + '/' + count);
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      await layerPicker.click();
      assert.ok(await page.locator('#layers').isHidden());
      await switchAtlas(page, 'left');
      assert.equal(await page.textContent('#currentView'), '左膝骨肌');
      assert.ok(await layerPicker.isHidden());
      assert.ok(await page.locator('#muscle').isVisible());
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      assert.deepEqual(errors, []);
    } finally { await context.close(); }
  }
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
      await switchAtlas(page, 'right');
      assert.equal(await page.locator('#fma').textContent(), 'FMA24486');
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      if (width === 390) {
        const stage = await page.locator('.ana-stage').boundingBox();
        const detail = await page.locator('.ana-detail').boundingBox();
        assert.ok(stage.y + stage.height <= detail.y);
      }
      assert.equal(await page.locator('#elements').textContent(), 'FMA24486.obj');
      await page.locator('#lite').click();
      await switchAtlas(page, 'left');
      assert.equal(await page.locator('#representation').textContent(), 'BP8378');
      await page.fill('#filter', '右股骨');
      await page.locator('[data-id="FMA24474"]').click();
      assert.equal(await page.textContent('#currentView'), '右膝骨肌');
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
        await switchAtlas(page, view);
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
      await switchAtlas(page, 'body');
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
        await switchAtlas(page, side);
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
      await switchAtlas(page, 'body');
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
        await switchAtlas(page, side);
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
      await page.click('#layerPicker');
      await page.locator('#ligament').click();
      await ready();
      assert.equal(await page.locator('#ligament').getAttribute('aria-pressed'), 'false');
      await switchAtlas(page, 'body');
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
    await switchAtlas(page, 'left');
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
    await switchAtlas(page, 'spl');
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
    await switchAtlas(page, 'context');
    await ready();
    assert.equal(await page.locator('#parts button').count(), 32);
    assert.equal(await page.locator('#parts [data-id^="UM"]').count(), 32);
    assert.equal(files.filter(url => url.includes('um-context')).length, 1);
    await page.locator('[data-id="UM16"]').click();
    await ready();
    assert.equal(await page.locator('#partName').textContent(), '股二头肌短头');
    assert.equal(files.filter(url => url.includes('um-leg')).length, 0);
    await switchAtlas(page, 'leg');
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
    await page.click('#layerPicker');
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
    await switchAtlas(page, 'context');
    await ready();
    assert.equal(await page.locator('#parts button').count(), 32);
    await switchAtlas(page, 'mri');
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
    await page.click('#layerPicker');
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
    await switchAtlas(page, 'mri');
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
    await switchAtlas(page, 'mri');
    await ready();
    assert.ok(await finish.isHidden());
    await switchAtlas(page, 'context');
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
    await switchAtlas(page, 'spl');
    await page.locator('#volume').waitFor();
    assert.equal(await page.locator('#parts [data-id^="ED"]').count(), 42);
    assert.deepEqual(errors, []);
  } finally { await context.close(); }
});

test('左下肢镜像保留侧别、点选与源面，切换右侧不下载另一份模型', async () => {
  const {page, context, errors} = await pageFor(390, {hasTouch: true, isMobile: true});
  try {
    const downloads = [];
    page.on('request', r => { if (r.url().endsWith('.gz')) downloads.push(r.url()); });
    const ready = async () => {
      await page.locator('#volume').waitFor({state: 'visible'});
      await settle(page);
    };
    await page.goto(base + '/anatomy?atlas=leftleg&structure=L-ARFA');
    await ready();
    assert.equal(await page.textContent('#fma'), 'L-ARFA');
    assert.equal(await page.textContent('#partName'), '左股动脉');
    assert.match(await page.textContent('#scope'), /右下肢镜像/);
    const ids = await page.locator('#parts button').evaluateAll(rows => rows.map(b => b.dataset.id));
    assert.equal(new Set(ids).size, 260);
    assert.ok(ids.every(id => id.startsWith('L-')));
    await page.selectOption('#limbPreset', 'skin');
    await ready();
    await page.click('[data-id="L-SKTH"]');
    await page.click('#peel');
    await ready();
    assert.equal(await page.textContent('#fma'), 'L-SKTH');
    await page.selectOption('#limbPreset', 'whole');
    await ready();
    await page.selectOption('#angle', 'quarter');
    await page.click('#lite');
    await ready();
    assert.equal(await page.locator('#parts button').count(), 67);
    assert.equal(await page.locator('[data-id="L-UM1"]').count(), 1);
    await page.click('#fine');
    await ready();
    await switchAtlas(page, 'leg');
    await ready();
    assert.equal(await page.textContent('#fma'), 'UM17');
    assert.equal(await page.locator('[data-id="UM1"]').count(), 1);
    assert.equal(new Set(downloads).size, downloads.length);
    assert.deepEqual(errors, []);
  } finally { await context.close(); }
});

test('分区模型无网络时保留双语目录，不影响右腿教学或全身骨架', async () => {
  const {page, context, errors} = await pageFor(390, {hasTouch: true});
  try {
    const hashes = new Set();
    await page.route('**/api/anatomy-model?*', async route => {
      const target = new URL(route.request().url());
      assert.equal(target.origin,base);
      assert.match(target.search,/^\?sha=[0-9a-f]{64}$/);
      hashes.add(target.searchParams.get('sha'));
      await route.fulfill({status:404});
    });
    await page.goto(base + '/anatomy?atlas=leg');
    await page.locator('#parts button').first().waitFor();
    assert.equal(hashes.size,0);
    assert.ok(await page.locator('#contactBar').isHidden());
    assert.ok(await page.locator('#bodyBar').isHidden());
    const file = path.join(root,'content/anatomy/body/manifest.json');
    if (!fs.existsSync(file)) {
      await page.click('#viewPicker');
      assert.ok(await page.locator('#wholeAtlas').isHidden());
      return;
    }
    await switchAtlas(page, 'whole');
    await page.locator('#openBundle').waitFor({state:'visible'});
    await page.waitForFunction(() => document.querySelector('#modelInfo').textContent.includes('目录仍可'));
    assert.equal(await page.textContent('#currentView'), '全身分层');
    await page.click('#viewPicker');
    assert.ok(await page.locator('#wholeAtlas[aria-pressed=true]').isVisible());
    await page.keyboard.press('Escape');
    assert.ok(await page.locator('#viewMenu').isHidden());
    const model = JSON.parse(fs.readFileSync(file));
    assert.ok(hashes.size > 0 && hashes.size < model.models.length);
    assert.ok([...hashes].every(hash => model.models.some(p => p.region === 'pelvis' && p.sha256 === hash)));
    assert.equal(await page.textContent('#partName'),'右髋骨');
    if (fs.existsSync(path.join(root,'content/anatomy/body/search-guides.tsv'))) {
      const guide = page.locator('#parts .ana-guide');
      const existing = hashes.size;
      await page.fill('#filter','尾骨');
      assert.match(await guide.textContent(),/未收录独立尾骨/);
      assert.equal(await page.locator('#parts button').count(),4);
      await page.fill('#filter','左侧正中神经');
      assert.match(await guide.textContent(),/未收录正中神经/);
      assert.equal(await page.locator('#parts button, #parts a').count(),0);
      await page.fill('#filter','股动脉');
      assert.equal(await page.locator('#parts button').count(),2);
      assert.equal(await page.locator('#parts a').count(),2);
      await page.fill('#filter','左侧股神经');
      assert.equal(await page.locator('#parts a').count(),1);
      const target = await guide.locator('a').getAttribute('href');
      assert.equal(target,'/anatomy?atlas=leftleg&structure=L-NRFE');
      assert.equal(hashes.size,existing);
      const opened = context.waitForEvent('page');
      await guide.locator('a').click();
      const leg = await opened;
      await leg.locator('[data-id="L-NRFE"]').waitFor();
      assert.equal(await leg.textContent('#partName'),'左股神经');
      await leg.close();
      assert.equal(await page.inputValue('#filter'),'左侧股神经');
      await page.fill('#filter','肺叶');
      assert.equal(await page.locator('#parts button').count(),5);
      await page.fill('#filter','left lung lobes');
      assert.equal(await page.locator('#parts button').count(),2);
      await page.click('[data-id="BP3-FMA7370"]');
      assert.equal(await page.textContent('#partName'),'左肺上叶');
      assert.equal(await page.inputValue('#bodyRegion'),'lungs3');
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth),false);
    }
    await page.fill('#filter','FMA24498');
    await page.click('[data-id="FMA24498"]');
    assert.equal(await page.textContent('#partName'),'左跟骨');
    assert.equal(await page.textContent('#partEnglish'),'left calcaneus');
    assert.equal(await page.locator('#bodyRegion').inputValue(),'leftleg');
    if (model.parts.some(p => p.layer === 'organ')) {
      await page.selectOption('#bodyRegion','all');
      assert.equal(await page.getAttribute('#organ','aria-pressed'),'false');
      assert.equal(await page.locator('[data-id="FMA7148"] span').textContent(),'未显示');
      await page.selectOption('#bodyRegion','organs');
      assert.equal(await page.locator('#bodyDepth').inputValue(),'organ');
      assert.equal(await page.getAttribute('#organ','aria-pressed'),'true');
      await page.selectOption('#bodyRegion','heart');
      assert.equal(await page.locator('#parts button').count(),23);
      assert.match(await page.textContent('#scope'),/心腔/);
    }
    if (model.parts.some(p => p.id === 'FMA54159')) {
      await page.selectOption('#bodyRegion','orbit');
      const tag = id => page.locator('[data-id="' + id + '"] span').textContent();
      assert.equal(await tag('FMA54159'),'未显示');
      const button = await page.locator('[data-id="FMA54159"]').elementHandle();
      await page.click('[data-id="FMA54159"]');
      assert.ok(await button.evaluate(node => node.isConnected && node.getAttribute('aria-current') === 'true'));
      await button.dispose();
      assert.equal(await tag('FMA49048'),'未显示');
      assert.equal(await tag('FMA54159'),'已选');
      assert.match(await page.textContent('#scope'),/重合面/);
      await page.click('[data-id="FMA49048"]');
      assert.equal(await tag('FMA54159'),'未显示');
    }
    if (fs.existsSync(path.join(root,'content/anatomy/body/crossings.json'))) {
      await page.selectOption('#bodyRegion','contacts');
      await page.locator('#contactBar').waitFor({state:'visible'});
      const pair = await page.inputValue('#contactPair');
      assert.match(pair,/^FMA\d+~FMA\d+$/);
      assert.equal(await page.locator('#parts button').count(),2);
      assert.ok((await page.textContent('#contactText')).includes('三角面'));
      assert.equal(new URL(await page.getAttribute('#contactLink','href'),base).searchParams.get('contact'),pair);
      await page.click('#contactNext');
      assert.notEqual(await page.inputValue('#contactPair'),pair);
      await page.selectOption('#bodyRegion','pelvis');
      assert.ok(await page.locator('#contactBar').isHidden());
      assert.ok(await page.locator('#bodyDepth').isVisible());
    }
    await switchAtlas(page, 'body');
    await page.locator('#viewPicker[data-current="body"]').waitFor();
    assert.equal(await page.getAttribute('[data-view="body"]','aria-pressed'),'true');
    assert.deepEqual(errors,[]);
  } finally { await context.close(); }
});

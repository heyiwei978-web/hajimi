// Local timing against an immutable portable atlas. No cloud credentials,
// production endpoints or configuration needed. An isolated context per view.
import assert from 'node:assert/strict';
import {resolve} from 'node:path';
import {readFileSync} from 'node:fs';
import {once} from 'node:events';
import {chromium} from 'playwright';
import {reviewServer} from './atlas_review_server.mjs';

const folder = resolve(process.argv[2]);
const version = JSON.parse(readFileSync(resolve(folder,'review.json'),'utf8')).bundle;
const views = process.argv.slice(3);
if (!views.length) views.push('pelvis','lower','trunk','upper','head','organs:organ','all','face3','viscera3:organ','leg','leftleg');
const repeats = Number(process.env.ATLAS_RUNS || '3');
const widths = (process.env.ATLAS_WIDTHS || '1440,390').split(',').map(Number);
assert.ok(Number.isInteger(repeats) && repeats >= 1 && repeats <= 10);
assert.ok(widths.every(w => w === 1440 || w === 390));
assert.ok(views.every(id => /^[a-z0-9-]+(?::[a-z]+)?$/.test(id)));

function monitor() {
  performance.setResourceTimingBufferSize(1500);
  // Count frames with an actual WebGL clear on this canvas. Ignore duplicate
  // shadow, mask and outline passes within one animation frame.
  const original = WebGL2RenderingContext.prototype.clear;
  const frames = [], size = [];
  let tick = -1;
  function clock(t) { tick = t; requestAnimationFrame(clock); }
  requestAnimationFrame(clock);
  WebGL2RenderingContext.prototype.clear = function (...args) {
    if (this.canvas.id === 'volume' && tick !== frames.at(-1)) {
      frames.push(tick);
      size.push([this.canvas.width,this.canvas.height]);
    }
    return original.apply(this,args);
  };
  const raf = () => new Promise(done => requestAnimationFrame(done));
  window.atlasProbe = {frames,size,ready:0};
  const ready = async () => {
    const canvas = document.getElementById('volume');
    const tools = document.getElementById('partTools');
    if (!frames.length || !canvas?.clientWidth || !tools?.getClientRects().length) {
      requestAnimationFrame(ready);
      return;
    }
    await raf();
    await raf();
    window.atlasProbe.ready = Math.round(performance.now());
  };
  requestAnimationFrame(ready);
}

// Trigger the same state transitions twelve times. Include synchronous
// layout, not the following GPU frame, and watch for wholesale replacement.
async function directorySample() {
  const dir = document.getElementById('parts');
  const first = dir.querySelector('button'), selected = dir.querySelector('[aria-current=true]');
  const observer = new MutationObserver(() => {});
  observer.observe(dir,{childList:true});
  const durations = [], raf = () => new Promise(resolve => requestAnimationFrame(resolve));
  let changed = 0, height;
  for (let i=0;i<12;i++) {
    const start = performance.now();
    document.getElementById(i<6?'labels':'hidePart').click();
    height = dir.scrollHeight;
    durations.push(performance.now()-start);
    for (const record of observer.takeRecords()) changed += record.addedNodes.length + record.removedNodes.length;
    await raf();
    await raf();
  }
  observer.disconnect();
  durations.sort((a,b) => a-b);
  return {rows:dir.querySelectorAll('button').length,height,changed,
    sameSelection:selected===dir.querySelector('[aria-current=true]'),sameFirst:first===dir.querySelector('button'),
    medianMs:Math.round(50*(durations[5]+durations[6]))/100,worstMs:Math.round(100*durations.at(-1))/100};
}

async function measure(browser,origin,view,width,pass) {
  const [region,layers = 'combined'] = view.split(':');
  const original = ['leg','leftleg'].includes(region);
  const query = original ? 'atlas=' + region : 'atlas=whole&region=' + region + '&layers=' + layers;
  const viewport = {width,height:width === 1440 ? 960 : 844};
  const context = await browser.newContext({viewport,deviceScaleFactor:1});
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror',e => errors.push(e.message.slice(0,100)));
  page.on('request',req => {
    if (!req.url().startsWith(origin+'/') || req.method() !== 'GET') errors.push('Unexpected request');
  });
  page.on('response',r => { if (r.status() >= 400) errors.push(r.status()+' '+new URL(r.url()).pathname); });
  try {
    await page.addInitScript(monitor);
    await page.goto(origin+'/anatomy?'+query,{waitUntil:'domcontentloaded'});
    await page.waitForFunction(() => window.atlasProbe.ready > 0);
    const canvas = page.locator('#volume');
    if (!original) {
      assert.equal(await page.inputValue('#bodyRegion'),region);
      assert.equal(await page.inputValue('#bodyDepth'),layers);
    }
    await canvas.scrollIntoViewIfNeeded();
    const box = await canvas.boundingBox();
    const x = box.x + .5 * box.width, y = box.y + .47 * box.height;
    const amp = Math.min(138,box.width * .23);
    await page.mouse.move(x,y);
    await page.mouse.down();
    // Prime the interactive rendering mode, then drive the real pointer controls.
    await page.mouse.move(x+22,y,{steps:6});
    assert.equal(await page.inputValue('#angle'),'free');
    const offset = await page.evaluate(() => window.atlasProbe.frames.length);
    const start = performance.now();
    let events = 0;
    while (performance.now() - start < 2500) {
      const t = (performance.now() - start) * .004;
      await page.mouse.move(x+amp*Math.sin(t),y+amp*.15*Math.cos(t));
      events++;
    }
    const end = await page.evaluate(() => window.atlasProbe.frames.length);
    await page.mouse.up();
    const result = await page.evaluate(({offset,end,original}) => {
      const probe = window.atlasProbe;
      const gl = document.getElementById('volume').getContext('webgl2');
      const ext = gl.getExtension('WEBGL_debug_renderer_info');
      const gpu = ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER);
      const resources = performance.getEntriesByType('resource');
      const models = resources.filter(r => original ? /\.(?:glb|gz)(?:\?|$)/.test(r.name) : r.name.includes('/api/anatomy-model?'));
      const sum = rows => rows.reduce((total,r) => total + r.encodedBodySize,0);
      return {gpu,readyMs:probe.ready,objects:models.length,modelBytes:sum(models),
        totalBytes:sum(resources)+sum(performance.getEntriesByType('navigation')),
        text:document.getElementById('modelInfo').textContent.trim().slice(0,100),
        staticPixels:probe.size[0],movingPixels:probe.size[end-1],
        times:probe.frames.slice(offset,end)};
    },{offset,end,original});
    if (['all','upper'].includes(region)) result.directory = await page.evaluate(directorySample);
    const times = result.times;
    delete result.times;
    assert.deepEqual(errors,[]);
    assert.ok(times.length >= 3 && result.modelBytes > 0);
    const dt = times.slice(1).map((t,i) => t-times[i]).sort((a,b) => a-b);
    const tenth = n => Math.round(10*n)/10;
    const elapsed = times.at(-1)-times[0];
    assert.ok(elapsed >= 1850);
    return {version,chrome:browser.version(),pass,view,...viewport,...result,events,
      frames:times.length,elapsedMs:tenth(elapsed),fps:tenth(1000*dt.length/elapsed),
      p95FrameMs:tenth(dt[Math.ceil(.95*dt.length)-1])};
  } catch (error) {
    console.error('Failed view',view,width,pass,errors,await page.locator('#modelInfo').textContent({timeout:1000}).catch(()=>''));
    throw error;
  } finally {
    await context.close();
  }
}

const server = reviewServer(folder);
server.listen(0,'127.0.0.1');
await once(server,'listening');
let browser;
try {
  const origin = 'http://127.0.0.1:'+server.address().port;
  browser = await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_EXECUTABLE_PATH || undefined,
    args:['--enable-gpu',...(process.platform === 'win32' ? ['--use-angle=d3d11'] : [])]});
  for (let pass=1;pass<=repeats;pass++) {
    for (const width of widths) {
      for (const view of views) console.log(JSON.stringify(await measure(browser,origin,view,width,pass)));
    }
  }
} finally {
  await browser?.close();
  server.closeAllConnections();
  server.close();
}

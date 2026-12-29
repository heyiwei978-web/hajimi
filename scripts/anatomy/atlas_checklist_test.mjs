// Interactive checks for a locally built atlas review folder. No site credentials.
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {readFileSync} from 'node:fs';
import {join, resolve} from 'node:path';
import {chromium} from 'playwright';
import {reviewServer} from './atlas_review_server.mjs';

const folder = resolve(process.argv[2]);
const source = file => readFileSync(join(folder,'site','review-list.'+file));
const {rows,groups} = JSON.parse(source('json'));
const app = reviewServer(folder);
app.listen(0,'127.0.0.1');
await once(app,'listening');
const base = 'http://127.0.0.1:'+app.address().port;
let browser;

async function verify(width) {
  const touch = width < 600;
  const context = await browser.newContext({viewport:{width,height:touch?844:960},hasTouch:touch,deviceScaleFactor:1});
  const errors = [];
  context.on('page',p => p.on('pageerror',error => errors.push(error.message)));
  await context.route('**/*',route => {
    const req = route.request();
    if (req.method() === 'GET' && req.url().startsWith(base+'/')) return route.continue();
    errors.push('Unexpected request');
    return route.abort();
  });
  try {
    const page = await context.newPage();
    await page.goto(base+'/review-list.html');
    await page.locator('article').first().waitFor();
    await page.keyboard.press('Tab');
    assert.equal(await page.evaluate(() => document.activeElement.getAttribute('href')),'#main');
    await page.keyboard.press('Enter');
    assert.equal(await page.evaluate(() => document.activeElement.id),'main');
    assert.equal(await page.locator('#group option').count(),Object.keys(groups).length+1);
    const scanned = await page.evaluate(() => {
      const links = [];
      for (let i=0; i<1000; i++) {
        if (document.documentElement.scrollWidth > innerWidth) throw new Error('Page overflow');
        for (const article of document.querySelectorAll('article')) {
          if (article.scrollWidth > article.clientWidth+1) throw new Error('Row overflow');
          links.push(article.querySelector('a.action')?.getAttribute('href') || '');
          for (const a of article.querySelectorAll('a')) {
            if (!a.href.startsWith(location.origin+'/anatomy?') || a.target !== '_blank' || a.rel !== 'noopener') {
              throw new Error('Invalid destination');
            }
          }
        }
        if (document.getElementById('next').disabled) return links;
        document.getElementById('next').click();
      }
      throw new Error('Excessive page count');
    });
    assert.deepEqual(scanned,rows.map(row => row[8]));
    await page.click('#prev');
    await page.click('#reset');
    await page.locator('#quick button').first().click();
    assert.equal(await page.locator('article').count(),groups['既有位移超 10 mm']);
    const query = term => page.fill('#query',term);
    const group = name => page.selectOption('#group',name);
    async function open(id, index=0) {
      const link = page.locator('article').first().locator('a').nth(index);
      await link.evaluate(a => a.scrollIntoView({block:'center',behavior:'instant'}));
      const [tab] = await Promise.all([context.waitForEvent('page'),touch?link.tap():link.click()]);
      try {
        await tab.locator('#volume').waitFor({state:'visible'});
        await tab.locator('#partTools').waitFor({state:'visible'});
        const params = new URL(tab.url()).searchParams;
        if (id === 'exception' || id === 'crossing') {
          assert.equal(await tab.inputValue('#contactPair'),params.get('contact'));
          if (id === 'exception') {
            assert.equal(await tab.inputValue('#contactSite'),'3');
            assert.equal(await tab.locator('#contactDot').isVisible(),false);
          } else await tab.locator('#contactDot').waitFor({state:'visible'});
        } else {
          assert.equal(params.get('structure'),id);
          assert.equal(await tab.textContent('#fma'),id);
        }
      } finally { await tab.close(); }
    }
    await query('腓肠神经 NRSU');
    assert.equal(await page.locator('article').count(),1);
    await open('NRSU');
    await open('L-NRSU',1);
    await page.click('#reset');
    await group('退化面');
    await open('exception');
    await group('管道异类交会');
    await open('crossing');
    await group('名称与范围');
    await page.selectOption('#version','3.0 对照');
    await query('BP3-FMA12513');
    await open('BP3-FMA12513');
    await page.click('#reset');
    await page.selectOption('#area','上肢');
    await group('本轮路径变化');
    await query('FMA50859');
    await open('FMA50859');
    await query('NoSuchEntryXY');
    assert.equal(await page.locator('.empty').count(),1);
    await page.click('#reset');
    const [download] = await Promise.all([page.waitForEvent('download'),page.locator('a.export').click()]);
    assert.deepEqual(readFileSync(await download.path()),source('csv'));
    assert.deepEqual(errors,[]);
    console.log('Verified',width,'px,',scanned.length,'observations including model links, keyboard and CSV');
  } finally { await context.close(); }
}

try {
  browser = await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_EXECUTABLE_PATH});
  for (const width of [1440,390,320]) await verify(width);
} finally {
  await browser?.close();
  app.closeAllConnections();
  app.close();
}

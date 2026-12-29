const assert = require('node:assert/strict');
const {test,before,after} = require('node:test');
const {startSite,stopSite,pageFor} = require('./site-fixture.cjs');
const id = 'fx-femoral-neck-cannulated-screw';
const board = require('../content/anatomy/fractures/'+id+'.json');
let base;
before(async()=>{ ({base}=await startSite()); });
after(stopSite);

test('骨折目录按需加载，触摸倒拖保留植入状态与正侧位，同屏显示审核点',async()=>{
  const {page,context,errors} = await pageFor(390,{hasTouch:true,isMobile:true});
  try {
    const files=[];
    page.on('request',r=>files.push(new URL(r.url()).pathname));
    page.on('console',m=>{
      if (m.type()==='error' && /Shader Error|VALIDATE_STATUS|GL_INVALID/.test(m.text())) errors.push(m.text());
    });
    await page.goto(base+'/anatomy');
    await page.locator('.fx-library summary').tap();
    assert.ok(!files.some(f=>/fracture-stage-.*\.js|procedure-fx-/.test(f)));
    const link=page.locator('.fx-library a[href="/anatomy?procedure='+id+'"]');
    assert.ok(await link.isVisible());
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
    await link.tap();
    await page.locator('#movieCanvas[data-frame]').waitFor({timeout:60000});
    assert.equal(await page.locator('#movieSteps button').count(),board.shots.length);
    assert.equal(await page.locator('#movieStatus').textContent(),'');
    assert.ok(!files.some(f=>f.includes('procedure-tha-')));
    const track=page.locator('#movieTime');
    for (const [time,title] of [[63.6,'正位与侧位复核'],[10.5,'外侧小切口'],[63.6,'正位与侧位复核']]) {
      await track.fill(String(time));
      assert.equal(await page.locator('#movieCanvas').getAttribute('data-frame'),title);
      if (time>60) {
        assert.match(await page.locator('#movieTools').textContent(),/留置/);
        const text=await page.locator('#movieLabels').textContent();
        assert.match(text,/正位/);
        assert.match(text,/侧位/);
      }
    }
    await page.locator('#openShots').tap();
    await page.locator('#movieSteps button').last().tap();
    await page.locator('#movieInfo').tap();
    assert.equal(await page.locator('#movieNotes[open] #pendingList li').count(),board.pending.length);
    assert.match(await page.locator('#movieNotes').textContent(),/AO Surgery Reference/);
    assert.deepEqual(errors,[]);
  } finally { await context.close(); }
});

test('无 WebGL 时保留文字分镜、审核提示和键盘定位',async()=>{
  const {page,context,errors} = await pageFor(1366);
  try {
    await page.addInitScript(()=>{ HTMLCanvasElement.prototype.getContext=()=>null; });
    await page.goto(base+'/anatomy?procedure='+id);
    await page.locator('#movieCanvas[hidden]').waitFor({state:'attached'});
    assert.match(await page.locator('#movieStatus').textContent(),/文字分镜/);
    assert.match(await page.locator('#shotMode').textContent(),/待医学审核/);
    await page.keyboard.press('ArrowRight');
    assert.equal(await page.locator('#shotTitle').textContent(),board.shots[1].title);
    await page.locator('#exitMovie').click();
    await page.waitForURL(base+'/anatomy');
    assert.deepEqual(errors,[]);
  } finally { await context.close(); }
});

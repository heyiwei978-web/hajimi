// Run against a freshly built local review kit, with real Three.js/WebGL.
import {once} from 'node:events';
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import {reviewServer} from './atlas_review_server.mjs';

const folder = resolve(process.argv[2]);
const data = JSON.parse(readFileSync(resolve(folder,'site/inspection.json')));
const server = reviewServer(folder);
server.listen(0,'127.0.0.1');
await once(server,'listening');
const base = 'http://127.0.0.1:'+server.address().port;
let browser;
const errors = [];

// A loaded WebGL scene can still be edge-on or black. Inspect the actual
// framebuffer, excluding the SVG measurement layer and the neutral background.
async function neuralPixels(page) {
  const png=await page.locator('#model').screenshot({animations:'disabled'});
  return page.evaluate(async b64=>{
    const raw=Uint8Array.from(atob(b64),x=>x.charCodeAt(0));
    const frame=await createImageBitmap(new Blob([raw],{type:'image/png'}));
    const c=new OffscreenCanvas(frame.width,frame.height), ctx=c.getContext('2d');
    ctx.drawImage(frame,0,0);
    const rgb=ctx.getImageData(0,0,c.width,c.height).data;
    let count=0,l=c.width,t=c.height,r=-1,b=-1;
    for(let i=0;i<rgb.length;i+=4){
      if(rgb[i]-rgb[i+2]<38 || rgb[i+1]-rgb[i+2]<25 || rgb[i]<66) continue;
      const x=(i/4)%c.width,y=Math.floor(i/4/c.width);
      l=Math.min(l,x); r=Math.max(r,x); t=Math.min(t,y); b=Math.max(b,y); count++;
    }
    frame.close();
    return {count,w:c.width,h:c.height,l,t,r,b};
  },png.toString('base64'));
}

async function checkPieces(page,items,wait) {
  for (const part of items.objects) {
    await page.locator('#component').selectOption(part.id);
    const state=await wait(part.id,'piece');
    assert.equal(+state.bytes,items.gzipBytes);
    const {count,l,t,r,b,w,h}=await neuralPixels(page);
    assert.ok(count>30 && l>0 && t>0 && r<w-1 && b<h-1,'Invisible or clipped '+part.id);
    assert.equal(await page.locator('#ruler').getAttribute('visibility'),'visible',part.id);
  }
  console.log('Visible neural components',items.objects.length);
}

async function verify(width,height,mobile) {
  const context = await browser.newContext({viewport:{width,height},deviceScaleFactor:1,hasTouch:mobile,isMobile:mobile});
  try {
    const page = await context.newPage();
    const models = new Set();
    page.on('pageerror',err=>errors.push(err.message));
    page.on('console',msg=>{if (msg.type()==='error') errors.push(msg.text())});
    await context.route('**/*',route=>{
      const r = route.request();
      if (r.method() !== 'GET' || !r.url().startsWith(base+'/')) {
        errors.push('Unexpected request');
        return route.abort();
      }
      if (r.url().includes('/api/anatomy-model?') || r.url().endsWith('.glb.gz')) models.add(r.url());
      return route.continue();
    });
    const click = selector=>page.locator(selector).click({timeout:8000});
    const settle = ()=>page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
    const visible = async ()=>await page.locator('#measurement').getAttribute('visibility')==='visible';
    const scale = ()=>page.locator('#ruler').evaluate(n=>[n.getAttribute('visibility'),n.querySelector('path').getAttribute('d'),n.textContent]);
    const wait = async (name,mode)=>{
      await page.waitForFunction(([name,mode])=>{
        const d = document.querySelector('#stage').dataset;
        return d.state==='error' || (d.state==='ready' && d.item===name && d.mode===mode);
      },[name,mode],{timeout:40000});
      const state = await page.locator('#stage').evaluate(n=>({...n.dataset}));
      assert.equal(state.state,'ready',await page.locator('#busy').textContent());
      assert.ok(+state.shown>0);
      assert.equal(await page.locator('#parts button').count(),+state.shown);
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'page overflow');
      return state;
    };
    const open = async (name,mode)=>{
      await page.goto(base+'/inspection.html?item='+name+'&mode='+mode,{waitUntil:'domcontentloaded'});
      return wait(name,mode);
    };
    const switchTo = async (name,mode)=>{
      await click('[data-mode="'+mode+'"]');
      return wait(name,mode);
    };
    const select = async (name,mode)=>{
      await click('[data-case="'+name+'"]');
      return wait(name,mode);
    };
    const first = data.scenes[0];
    await open(first.id,'primary');
    await page.keyboard.press('Tab');
    assert.equal(await page.evaluate(()=>document.activeElement.getAttribute('href')),'#main');
    await page.keyboard.press('Enter');
    assert.equal(await page.evaluate(()=>document.activeElement.id),'main');
    assert.equal(models.size,first.parts.length);
    assert.ok([...models].every(url=>url.endsWith('.glb.gz')));
    await click('#about');
    assert.equal(await page.locator('dialog[open] a').count(),(data.neck?6:3)+(data.spine?2:0));
    await click('#close');
    const layers = page.locator('#layers button');
    const count = await layers.count();
    for (let i=0;i<count;i++) {
      await layers.nth(i).click();
      assert.equal(await layers.nth(i).getAttribute('aria-pressed'),'false');
      await layers.nth(i).click();
    }
    await click('#parts button:first-child');
    await click('#solo');
    assert.equal(await page.locator('#parts button:not(.off)').count(),1);
    await page.locator('#opacity').fill('53');
    assert.equal(await page.locator('#opacityLabel').innerText(),'53%');
    await click('#focus');
    await click('#hide');
    assert.equal(await page.locator('#parts button.off').count(),1);
    await click('#restore');
    await wait(first.id,'primary');
    assert.equal(await page.locator('#parts button.off').count(),0);
    await click('#plus'); await click('#minus'); await click('#fit');
    for (const dir of ['lateral','back','quarter','front']) {
      await click('[data-dir="'+dir+'"]');
      assert.equal(await page.locator('[data-dir="'+dir+'"]').getAttribute('aria-pressed'),'true');
    }
    if (mobile) await click('#directory');
    await click('[data-tab="find"]');
    const same = data.ref.models.find(p=>p.sameGeometry && p.memberFMA);
    await page.fill('#search',same.memberFMA);
    await select('part-'+same.id,'primary');
    const r = await page.locator('#model').boundingBox();
    await page.mouse.click(r.x+r.width/2,r.y+r.height/2);
    if (!await page.locator('#more').isVisible()) await click('#parts button:first-child');
    const note = await page.locator('#selectionText').innerText();
    for (const txt of [same.fma,same.memberFMA,same.sameGeometry.id,same.en]) assert.ok(note.includes(txt));
    if (mobile) {
      await click('#directory');
      await page.keyboard.press('Escape');
      assert.equal(await page.locator('#directory').getAttribute('aria-expanded'),'false');
    }
    const firstFix = data.variants[0].report.repairs[0];
    const name = 'fix-'+firstFix.a+'-'+firstFix.b;
    await open(name,'trial');
    assert.equal(await visible(),true);
    await click('#showMarks');
    assert.equal(await visible(),false);
    await click('#showMarks');
    assert.equal(await visible(),true);
    await click('#parts button:first-child');
    await click('#solo'); await settle();
    assert.equal(await visible(),false);
    await click('#solo'); await settle();
    assert.equal(await visible(),true);
    await click('#locate'); await settle();
    const before = await scale();
    assert.equal(before[0],'visible');
    await switchTo(name,'display');
    assert.deepEqual(await scale(),before);
    assert.equal(await page.locator('#pointTwo').getAttribute('visibility'),'hidden');
    await switchTo(name,'source');
    assert.equal(await visible(),false);
    assert.deepEqual(await scale(),before);
    await switchTo(name,'trial');
    assert.deepEqual(await scale(),before);
    assert.equal(await visible(),true);
    assert.equal(await page.locator('#parts .entry[aria-current]').count(),1);
    if (!mobile) {
      const seen = new Set();
      for (const {report} of data.variants) for (const p of report.repairs) {
        await select('fix-'+p.a+'-'+p.b,'trial');
        await click('#locate'); await settle();
        assert.equal(await visible(),true,'Missing mark for '+p.a+' '+p.b);
        seen.add(p.a);
        seen.add(p.b);
      }
      for (const {vessels} of data.variants) for (const p of vessels) {
        if (p.mode==='separated') continue;
        const id = 'vessel-'+p.a+'-'+p.b;
        await select(id,'trial');
        if (p.mode==='reduced') {
          await click('#locate'); await settle();
          assert.equal(await visible(),true);
          assert.equal(await page.locator('#markLabel text').textContent(),p.local.distance.toFixed(6)+' mm');
          await switchTo(id,'display'); await settle();
          assert.equal(await visible(),true);
          await switchTo(id,'trial');
        }
        if (!p.hits && (p.delta || p.mode==='protected')) {
          await click('#locate'); await settle();
          assert.equal(await visible(),true);
          for (const mode of ['display','trial']) {
            await switchTo(id,mode); await settle();
            const value = mode==='display' ? p.baseline : p.distance;
            assert.equal(await page.locator('#markLabel text').textContent(),value.toFixed(6)+' mm');
          }
        }
      }
      for (const {trial} of data.variants) for (const p of trial.models) {
        if (!seen.has(p.id)) await open('part-'+p.id,'trial');
      }
      await click('[data-tab="source"]');
      for (const s of data.scenes) {
        await select(s.id,'primary');
        if (s.other) await switchTo(s.id,'other');
      }
      const group = page.locator('#group');
      await group.selectOption('补充版间距');
      for (const e of data.ref.edges.filter(x=>!x.hits)) {
        const key = 'edge-'+e.a+'-'+e.b;
        await select(key,'primary');
        assert.equal(await visible(),true);
        const row = data.ref.network.neighbours.find(p=>p.a===e.a && p.b===e.b);
        if (row.shared.length) {
          await switchTo(key,'other');
          assert.equal(await page.locator('#nearMarks rect').count(),row.shared.length*2);
          const parts = await page.locator('#parts button').evaluateAll(nodes=>nodes.map(n=>n.dataset.id));
          assert.deepEqual(parts,[row.first,row.last,...row.shared.map(m=>m.node)]);
          assert.equal(await visible(),true);
          await switchTo(key,'primary');
          assert.equal(await page.locator('#nearMarks rect').count(),0);
        } else assert.equal(await page.locator('[data-mode="other"]').count(),0);
      }
      const intervals = data.ref.network.intervals;
      for (const collection of [false,true]) {
        const samples = intervals.filter(r=>r.collection===collection);
        if (!samples.length) continue;
        await group.selectOption(collection?'集合内分量':'单个源文件内分量');
        for (const e of (collection ? samples.slice(0,1) : samples)) {
          const key = 'inside-'+e.a+'-'+e.b;
          const detail = await select(key,'primary');
          assert.equal(detail.shown,'2');
          assert.equal(detail.packs,'1');
          assert.equal(await visible(),true);
          if (e.adjacent.length) {
            await switchTo(key,'other');
            assert.equal(await page.locator('#nearMarks rect').count(),e.adjacent.length);
            const parts = await page.locator('#parts button').evaluateAll(nodes=>nodes.map(n=>n.dataset.id));
            assert.deepEqual(parts,[e.a,e.b,...new Set(e.adjacent.map(t=>t.node))]);
          } else assert.equal(await page.locator('[data-mode="other"]').count(),0);
        }
      }
      await group.selectOption('单列孤片');
      for (const m of data.ref.models) for (const o of m.objects.filter(t=>t.isolated)) {
        const detail = await select('held-'+o.id,'primary');
        assert.equal(detail.shown,'1');
        const opposite = data.ref.network.sides.find(r=>r.node===o.id && r.projection==='opposite');
        if (opposite) {
          assert.match(await page.locator('#title').innerText(),/侧别冲突/);
          assert.ok((await page.locator('#why').innerText()).includes(m.zh));
          await open('part-'+m.id,'primary');
          assert.equal(await page.locator('[data-id="'+o.id+'"]').count(),0);
          await click('[data-tab="source"]');
          await group.selectOption('单列孤片');
        }
      }
      await group.selectOption('侧别待核');
      for (const m of data.ref.models.filter(o=>o.mode==='uncertain')) {
        await select('side-'+m.id,'primary');
      }
      const files = [...data.ref.models,...data.variants.flatMap(v=>v.trial.models)];
      assert.equal(files.filter(p=>models.has(base+'/inspection/'+p.asset)).length,files.length);
      await click('[data-tab="anchor"]');
      await group.selectOption('专项超过 2 mm');
      for (const {anchors} of data.variants) for (const entry of anchors.targets.filter(p=>p.distance>2)) {
        const changed = data.variants.some(v=>v.trial.models.some(p=>[entry.a,entry.b].includes(p.id)));
        await select('target-'+entry.a+'-'+entry.b,changed?'trial':'display');
        assert.equal(await visible(),true,'Missing anchor '+entry.a+' '+entry.b);
      }
      for (const {context:detail} of data.variants) {
        for (const e of detail.provenance.filter(p=>p.largestSource)) {
          const key = 'target-'+e.a+'-'+e.b;
          await select(key,'display');
          await switchTo(key,'source');
          assert.equal(await visible(),true);
          assert.match(await page.locator('#why').innerText(),/单张三角面/);
          await switchTo(key,'display');
        }
        for (const g of detail.comparisons) {
          await group.selectOption('专项超过 2 mm');
          await select('target-'+g.subject+'-'+g.bone,'display');
          await click('#compareHead');
          const key = 'heads-'+g.subject+'-'+g.bone;
          const d = await wait(key,'direct');
          assert.equal(d.shown,'3');
          await click('#locate'); await settle();
          for (const [i,k] of ['direct','heads','partner'].entries()) {
            if (i) await switchTo(key,k);
            assert.equal(await visible(),true);
            const distance = g.measures[i].distance;
            assert.equal(await page.locator('#measures dd').first().textContent(),distance.toFixed(distance<.01?6:3));
          }
        }
      }
      await click('[data-tab="cross"]');
      const openPair = data.variants[0].report.pairs.find(p=>p.hits);
      await wait('open-'+openPair.a+'-'+openPair.b,
        data.variants[0].trial.models.some(p=>[openPair.a,openPair.b].includes(p.id))?'trial':'display');
      await click('[data-tab="source"]');
      // Two requests from the same event must leave only the last scene active.
      const targets = [[data.scenes.at(-1),'primary']];
      if (data.spine) targets.push([data.spine.scenes.at(-1),'original']);
      for (const [last,mode] of targets) {
        await page.evaluate(key=>{
          const all=document.querySelectorAll('#list button');
          all[1].click();
          document.querySelector('#list [data-case="'+key+'"]').click();
        },last.id);
        await wait(last.id,mode);
        await settle();
        assert.equal(await page.locator('#title').textContent(),last.zh);
      }
    }
    const guide = data.variants.flatMap(v=>v.vessels).find(x=>x.mode==='protected');
    if (guide) {
      const id = 'vessel-'+guide.a+'-'+guide.b;
      await open(id,'trial');
      await click('#locate'); await settle();
      assert.equal(await visible(),true);
      assert.match(await page.locator('#why').innerText(),/保护原间距/);
      await switchTo(id,'source');
      assert.equal(await visible(),false);
      await switchTo(id,'display'); await settle();
      assert.equal(await visible(),true);
    }
    if (data.branches) {
      const {index,routes,holds,evidence,scenes}=data.branches;
      const stateOf = ()=>page.locator('#parts button').evaluateAll(ns=>ns.map(n=>n.dataset.id));
      const group = page.locator('#group');
      const component = page.locator('#component');
      const key = x=>'path-'+x.side+'-'+x.a+'-'+x.b;
      if (!mobile) {
        const nodes=new Set();
        await click('[data-tab="branch"]');
        for (const r of scenes) {
          await select(r.id,'branchSet');
          const shown=await stateOf();
          for (const id of shown) {
            assert.ok(!id.startsWith('HOLD-'));
            nodes.add(id);
          }
          for (const m of index.models) for (const o of m.objects) {
            const allowed=r.elements?.[m.id];
            const use=r.parts.includes(m.id) && !o.isolated &&
              (!allowed || allowed.includes(o.element)) &&
              (m.side!=='both' || r.side==='all' || r.side===o.side);
            assert.equal(shown.includes(o.id),use);
          }
        }
        for (const m of index.models) for (const o of m.objects) assert.notEqual(nodes.has(o.id),o.isolated);
        await group.selectOption('表面有间距');
        for (const r of routes.rows.filter(p=>p.status==='gap')) {
          await select(key(r),'branchSet');
          assert.equal(await visible(),true);
          if (r.common.length) {
            await switchTo(key(r),'other');
            assert.equal(await page.locator('#nearMarks rect').count(),2*r.common.length);
            await switchTo(key(r),'branchSet');
          }
        }
        await group.selectOption('补充后已分离');
        for (const x of evidence.pairs.filter(p=>p.fixed)) {
          const id='interface-'+x.a+'-'+x.b;
          await select(id,'branchAfter');
          await click('#locate'); await settle();
          const saved=await scale();
          assert.equal(await visible(),true);
          assert.equal(await page.locator('#pointTwo').getAttribute('visibility'),'inherit');
          await switchTo(id,'branchBefore');
          assert.deepEqual(await scale(),saved);
          assert.equal(await page.locator('#pointTwo').getAttribute('visibility'),'hidden');
        }
      }
      const absent=routes.rows.find(p=>p.status==='absent');
      if (absent) {
        await open(key(absent),'branchSet');
        assert.equal(await visible(),false);
        assert.equal(await page.locator('#locate').isVisible(),false);
        assert.equal(await page.locator('#measures dd').first().textContent(),'缺少对应段');
      }
      const partial=routes.rows.find(p=>p.status==='partial' && p.pieces.some(t=>!t.hits));
      const gap=partial.pieces.find(t=>!t.hits);
      await open(key(partial),'branchSet');
      const detail=key(partial)+'-'+gap.id;
      await component.selectOption(detail);
      await wait(detail,'branchSet');
      assert.equal(await visible(),true);
      assert.equal(await page.locator('#measures dd').first().textContent(),gap.distance.toFixed(gap.distance<.01?6:3));
      await component.selectOption(key(partial));
      await wait(key(partial),'branchSet');
      assert.equal(await page.locator('#measures dd').first().textContent(),'部分分量相交');
      const h=holds.results[0], tag='disputed-'+h.spec.element;
      await open(tag,'branchSet');
      assert.equal((await stateOf()).filter(id=>id.startsWith('HOLD-')).length,h.spec.counts);
      assert.equal(await visible(),false);
      await component.selectOption(tag+'-left-1');
      await wait(tag+'-left-1','branchSet');
      assert.deepEqual(await stateOf(),[h.samples[0].a,h.spec.leftControl]);
      await component.selectOption(tag+'-right-1');
      await wait(tag+'-right-1','branchSet');
      assert.deepEqual(await stateOf(),[h.samples[0].b,h.spec.rightControl]);
      assert.equal(await visible(),true);
      await click('#parts button:first-child');
      assert.ok((await page.locator('#selectionText').innerText()).includes(h.spec.otherElement));
    } else assert.equal(await page.locator('#branchTab').isVisible(),false);
    if (data.neck) {
      const neck = data.neck;
      const parts = ()=>page.locator('#parts button').evaluateAll(ns=>ns.map(n=>n.dataset.id));
      const first = neck.groups[0];
      const right = 'neck-'+first.subject+'-'+first.rows[0].b;
      await open(right,'principal');
      assert.equal(await visible(),true);
      assert.equal(await page.locator('#versions button').count(),4);
      const size = await scale();
      for (const mode of ['posterior','anterior','whole','principal']) {
        await switchTo(right,mode);
        assert.deepEqual(await scale(),size);
        assert.equal(await visible(),true);
        const shown=await parts();
        assert.equal(shown.length,mode==='whole'?10:2);
        assert.ok(shown.includes(first.subject));
      }
      await click('#locate');
      await switchTo(right,'posterior');
      assert.equal(await visible(),true);
      await click('#restore');
      await wait(right,'posterior');
      if (!mobile) {
        const component = page.locator('#component');
        for (const g of neck.groups) {
          await open('neck-'+g.subject,'principal');
          assert.ok((await parts()).every(k=>k.startsWith('BP3-')===(g.release==='3.0')));
          await open('neck-'+g.subject+'-'+g.rows[0].b,'principal');
          for (const row of g.rows) {
            const key = 'neck-'+g.subject+'-'+row.b;
            await component.selectOption(key);
            await wait(key,'principal');
            assert.deepEqual(await parts(),[row.a,row.b]);
            for (const mode of ['principal','anterior','posterior','whole']) {
              if (mode!=='principal') await switchTo(key,mode);
              const values = await page.locator('#measures dd').allTextContents();
              assert.equal(values.at(-1).replaceAll(',',''),String(row[mode].hits));
              assert.equal(await visible(),true);
            }
          }
        }
        for (const m of neck.models.filter(p=>!p.reuse)) {
          assert.ok(models.has(base+'/inspection/'+m.asset));
        }
        const item = neck.contacts.principal.pairs[0];
        const key = 'neck-pair-'+item.a+'-'+item.b;
        await open(key,'principal');
        await switchTo(key,'whole');
        assert.equal(await visible(),true);
        const fragment = neck.models.find(m=>m.id===first.subject).objects.at(-1);
        await open('neck-piece-'+fragment.id,'whole');
        assert.deepEqual(await parts(),[fragment.id]);
        assert.equal(await page.locator('#locate').isVisible(),false);
      }
    }
    if (data.shared) {
      for (const group of data.shared.groups) {
        const faces = group.pairs.filter(p=>p.faces);
        for (const row of mobile?faces.slice(0,1):group.pairs) {
          const id = 'shared-'+group.name+'-'+row.a+'-'+row.b;
          await open(id,group.name==='extended'?'branchSet':'primary');
          assert.equal(await page.locator('#locate').isVisible(),!!row.faces);
          if (row.faces) {
            const metrics = await page.locator('#measures dd').allTextContents();
            assert.equal(metrics[1].replaceAll(',',''),String(row.faces));
            await click('#locate'); await settle();
            assert.equal(await visible(),true);
          }
        }
      }
      const link = data.links.rows.find(r=>r.status==='reference' && r.held);
      await open('matched-'+link.element,'primary');
      const facts = await page.locator('#measures dd').allTextContents();
      assert.deepEqual(facts.slice(2,6),[link.older,link.fma,link.oldRep,link.rep]);
      assert.equal(await page.locator('#locate').isVisible(),false);
      const overlap = data.ref.edges.find(x=>[x.a,x.b].includes(link.id) && data.shared.groups[1].pairs.some(
        p=>p.faces && [x.a,x.b].includes(p.a) && [x.a,x.b].includes(p.b)));
      if (overlap) {
        await open('edge-'+overlap.a+'-'+overlap.b,'primary');
        assert.match(await page.locator('#why').innerText(),/重合三角面/);
      }
    }
    if (data.bones) {
      const {index,report} = data.bones;
      for (const m of index.variants.filter(v=>v.proof.component?.routeGuard)) {
        const {owner,side,distance} = m.proof.component.routeGuard;
        const key = 'branch-guard-'+m.sourceNode;
        const branch = data.branches.index.models.find(g=>g.id===owner);
        const row = data.branches.routes.rows.find(x=>x.side===side && [x.a,x.b].includes(m.id) && [x.a,x.b].includes(owner));
        const expected = branch.objects.filter(o=>!o.isolated && (branch.side!=='both'||o.side===side) &&
          (!row.elements?.[owner] || row.elements[owner].includes(o.element))).map(o=>o.id);
        await open(key,'boneBefore'); await click('#locate'); await settle();
        const sideLabel = side==='left'?'左侧':'右侧';
        assert.ok((await page.locator('#title').innerText()).startsWith(sideLabel));
        const prior = await scale();
        await switchTo(key,'boneAfter'); await settle();
        assert.deepEqual(await scale(),prior);
        assert.equal(await visible(),true);
        assert.deepEqual(await page.locator('#parts button').evaluateAll(list=>list.map(b=>b.dataset.id)),
          [m.sourceNode,...expected]);
        const numbers=await page.locator('#measures dd').allTextContents();
        assert.deepEqual(numbers.slice(0,2),[distance.toFixed(6),distance.toFixed(6)]);
        assert.equal(numbers[3],'0.000000');
        assert.ok((await page.locator('#why').innerText()).includes(m.sourceNode));
      }
      const adjust = report.results.filter(r=>r.fixed);
      const chosen = mobile ? [...new Set([...adjust.slice(-2),...adjust.filter(r=>r.supplemental).slice(0,1)])] : adjust;
      for (const r of chosen) {
        const key='bone-'+r.a+'-'+r.b;
        await open(key,'boneBefore');
        await click('#locate'); await settle();
        assert.equal(await visible(),true);
        const scaleBefore=await scale();
        const expanded=index.variants.find(v=>v.id===r.a);
        let keys;
        const listed=()=>page.locator('#parts button').evaluateAll(list=>list.map(b=>b.dataset.id));
        if (expanded.sourceNode) {
          keys=await listed();
          const member=data.branches.index.models.find(m=>m.id===r.a);
          const expected=member.objects.filter(o=>!o.isolated).map(o=>o.id);
          assert.deepEqual(keys,[...expected,r.b]);
          await click('#parts [data-id="'+expanded.sourceNode+'"]');
          assert.ok((await page.locator('#selectionText').innerText()).includes(expanded.sourceNode));
        }
        await switchTo(key,'boneAfter'); await settle();
        if (expanded.sourceNode) {
          assert.deepEqual(await listed(),keys);
          const selection=page.locator('#parts [aria-current=true]');
          assert.equal(await selection.getAttribute('data-id'),expanded.sourceNode);
          assert.ok((await selection.getAttribute('title')).includes('TRY-'+expanded.sourceNode));
          assert.ok((await page.locator('#selectionText').innerText()).includes('原分量 '+expanded.sourceNode));
          assert.ok((await page.locator('#why').innerText()).includes(expanded.sourceNode));
        }
        assert.deepEqual(await scale(),scaleBefore);
        assert.equal(await visible(),true);
        const values=await page.locator('#measures dd').allTextContents();
        assert.deepEqual(values.slice(0,4),[String(r.beforeHits),'0',r.distance.toFixed(6),r.step.toFixed(6)]);
        if (data.bones.profiles) {
          const saved=await scale();
          await click('#viewSlice');
          for (const mode of ['wide','detail','gap']) {
            await click('#sliceZoom button[data-zoom="'+mode+'"]');
            const stats=await page.locator('#slice').evaluate(d=>{
              const read=s=>[...d.querySelectorAll(s)];
              const charts=read('figure svg');
              return {
                labels:read('figcaption').map(t=>t.innerText),width:d.scrollWidth-d.clientWidth,
                marks:read('figure svg circle').length,
                transforms:charts.map(e=>e.querySelector('g').getAttribute('transform')),
                sizes:charts.map(e=>e.getBoundingClientRect().width)
              };
            });
            assert.deepEqual(stats.transforms[0],stats.transforms[1]);
            assert.ok(stats.transforms[0].startsWith('translate'));
            assert.ok(stats.sizes[0]>200 && Math.abs(stats.sizes[0]-stats.sizes[1])<1);
            assert.ok(stats.width<=1);
            assert.equal(stats.marks,mode==='gap'?2:0);
            assert.ok(stats.labels[1].includes(r.distance.toFixed(6)));
            assert.ok(stats.labels[0].includes(data.bones.profiles[r.a].overlapMm2.toFixed(6)));
          }
          if (mobile) await click('#closeSlice');
          else await page.keyboard.press('Escape');
          assert.equal(await page.locator('#slice').isVisible(),false);
          assert.deepEqual(await scale(),saved);
        }
        const item=index.variants.find(v=>v.id===r.a);
        assert.ok(models.has(base+'/inspection/'+item.asset));
      }
      if (!mobile) {
        for (const r of report.controls.filter(t=>t.mode==='protected')) {
          const key='guard-'+r.a+'-'+r.b;
          await open(key,'boneAfter');
          assert.match(await page.locator('#why').innerText(),/直线移动/);
          await switchTo(key,'boneBefore');
          assert.equal(await visible(),true);
        }
        const remaining=report.results.filter(r=>!r.fixed);
        for (const r of [remaining.find(x=>x.supplemental),remaining.find(x=>x.layer==='nerve'),
          remaining.find(x=>x.overlapMm3==null),remaining.find(x=>x.a===adjust[0].a)||remaining[0]]) {
          if (!r) continue;
          await open('bone-'+r.a+'-'+r.b,'boneBefore');
          assert.equal(await visible(),true);
          assert.equal(await page.locator('#viewSlice').isVisible(),false);
          if (r.overlapMm3==null) assert.match(await page.locator('#why').innerText(),/未通过实体检查/);
        }
      }
    }
    if (data.spine) {
      const {scenes,models:source,audit}=data.spine;
      const k=audit.rule.subject;
      const cauda=source.find(m=>m.id===k);
      const modes=['original','principal','cleaned','adjusted'];
      const key='part-'+k;
      await open(key,'original');
      for (const mode of modes) {
        const state=mode==='original'?await wait(key,mode):await switchTo(key,mode);
        const pack=mode==='adjusted'?audit.pack:cauda.views[mode];
        assert.equal(+state.bytes,pack.gzipBytes);
        assert.match(await page.locator('#measures').innerText(),/自交面片对/);
        assert.ok(models.has(base+'/inspection/'+pack.asset));
      }
      const small='fragments-'+k;
      const pieces=await open(small,'fragments');
      assert.equal(+pieces.bytes,cauda.views.fragments.gzipBytes);
      assert.match(await page.locator('#why').innerText(),/小片/);
      const other=await switchTo(small,'original');
      assert.equal(+other.bytes,cauda.views.original.gzipBytes);
      if (audit.pieces) {
        const {objects,sheets,asset,gzipBytes}=audit.pieces;
        const horizontal=objects.find(p=>p.bounds[0][1]===p.bounds[1][1] && p.selfIntersections);
        const sheet=objects.find(p=>sheets.includes(p.id));
        const component=page.locator('#component');
        assert.equal(await component.locator('option').count(),objects.length+1);
        assert.ok(!models.has(base+'/inspection/'+asset));
        for (const part of [horizontal,sheet,objects.at(-1)]) {
          await component.selectOption(part.id);
          const state=await wait(part.id,'piece');
          assert.equal(+state.packs,1);
          assert.equal(+state.bytes,gzipBytes);
          assert.equal(+state.shown,1);
          assert.ok(models.has(base+'/inspection/'+asset));
          assert.equal((await scale())[0],'visible');
          if (part===horizontal) {
            assert.equal(await page.locator('#superior').getAttribute('aria-pressed'),'true');
            assert.match((await scale())[2],/μm/);
          }
          if (part===sheet) assert.match(await page.locator('#why').innerText(),/首面法线/);
        }
        if (mobile) await checkPieces(page,audit.pieces,wait);
        await component.selectOption(small);
        await wait(small,'fragments');
        await click('#locate');
        await settle();
        assert.equal((await scale())[0],'visible');
      }
      for (const scene of scenes) {
        const v=await open(scene.id,'original');
        assert.equal(+v.packs,scene.parts.length);
        if (scene.parts.includes(k)) {
          await switchTo(scene.id,'adjusted');
          assert.match(await page.locator('#measures').innerText(),/最大位移/);
        } else {
          await switchTo(scene.id,'cleaned');
          assert.equal(await page.locator('[data-mode="adjusted"]').count(),0);
        }
        if (scene.id==='spine-lumbar') {
          const toggle=page.locator('#locate');
          assert.equal(await toggle.textContent(),'聚焦椎骨');
          const rect=await neuralPixels(page);
          assert.ok(rect.count>200 && rect.l>0 && rect.r<rect.w-1 && rect.t>0 && rect.b<rect.h-1);
          await click('#locate');
          assert.equal(await toggle.textContent(),'查看全段');
          await click('#fit');
          assert.equal(await toggle.textContent(),'聚焦椎骨');
          await settle();
          assert.deepEqual(await neuralPixels(page),rect);
        }
      }
      const measured=audit.comparisons.filter(p=>p.target || p.alternative ||
        p.measurements.adjusted.hits && source.find(m=>m.id===p.b)?.layer==='bone');
      assert.ok(measured.length>audit.rule.targets.length);
      for (const p of measured) {
        const where='spinal-'+p.a+'-'+p.b;
        await open(where,'cleaned');
        assert.ok(await visible());
        await click('#locate');
        await settle();
        const before=await scale();
        if (p.target) {
          await switchTo(where,'adjusted');
          await settle();
          assert.deepEqual(await scale(),before);
          assert.equal(await page.locator('#markLabel text').textContent(),p.measurements.adjusted.distance.toFixed(6)+' mm');
          if (data.spine.profiles) {
            const section=data.spine.profiles[p.b];
            await click('#viewSlice');
            assert.match(await page.locator('#sliceRelease').innerText(),/4\.3/);
            assert.match(await page.locator('#sliceLegend').innerText(),/神经/);
            const captions=await page.locator('#sliceCharts figcaption').allTextContents();
            assert.ok(captions[0].includes('修整后') && captions[0].includes(section.overlapMm2.toFixed(6)));
            assert.ok(captions[1].includes('避骨后') && captions[1].includes(p.measurements.adjusted.distance.toFixed(6)));
            for (const mode of ['wide','detail','gap']) {
              await click('#sliceZoom button[data-zoom="'+mode+'"]');
              const figures=await page.locator('#sliceCharts figure svg').evaluateAll(charts=>charts.map(c=>
                [c.getAttribute('viewBox'),c.querySelector('g').getAttribute('transform'),
                  c.querySelector('text').textContent,c.querySelector('g path:nth-child(2)').getAttribute('fill')]));
              assert.deepEqual(figures[0],figures[1]);
              assert.equal(figures[0][0],mode==='wide'?'0 -73 420 474':'0 0 420 274');
              assert.equal(figures[0][3],'#ffe04e');
              assert.equal(await page.locator('#sliceCharts circle').count(),mode==='gap'?2:0);
            }
            await click('#closeSlice');
            assert.deepEqual(await scale(),before);
          }
          await switchTo(where,'original');
          assert.equal(await page.locator('#viewSlice').isVisible(),false);
          assert.match(await page.locator('#measures').innerText(),/未计算/);
          await switchTo(where,'principal');
          assert.ok(await visible());
        }
        if (p.alternative) assert.match(await page.locator('#why').innerText(),/另一份骶骨/);
      }
      if (!mobile) {
        for (const m of source) {
          for (const v of Object.values(m.views)) assert.ok(models.has(base+'/inspection/'+v.asset),m.zh+v.view);
        }
        for (const p of audit.fixedContacts) {
          await open('spineExisting-'+p.a+'-'+p.b,'original');
          assert.equal(await visible(),true);
        }
      }
    }
    for (const v of data.variants.filter(t=>t.lines)) {
      const series = v.lines.rows;
      const rows = mobile ? series.filter((r,i)=>i===0 || r.trial.others.length>=3) : series;
      let tested=0;
      for (const r of rows) {
        const key='trace-'+r.a+'-'+r.b;
        for (const mode of ['trial','source','display']) {
          const m=r[mode==='source'?'raw':mode];
          const state=mode==='trial' ? (!tested || mobile ? await open(key,mode) : await select(key,mode)) :
            await switchTo(key,mode);
          await settle();
          assert.equal(+state.shown,2+m.others.length,key+' '+mode);
          assert.equal(await visible(),true,key+' markers '+mode);
          assert.equal(await page.locator('#traceList button').count(),m.others.length);
          assert.equal(await page.locator('#nearMarks rect').count(),m.others.flatMap(p=>p.cuts).length);
          assert.equal(await page.locator('#traceList .traceSpan').count(),m.others.flatMap(p=>p.intervals).length);
          const line=await page.locator('#measuringLine').evaluate(s=>{
            const [x,y,u,v]=['x1','y1','x2','y2'].map(k=>Number(s.getAttribute(k)));
            const w=s.ownerSVGElement.clientWidth, h=s.ownerSVGElement.clientHeight;
            return {span:Math.hypot(x-u,y-v),edge:Math.min(x,y,u,v,w-x,h-y,w-u,h-v)};
          });
          assert.ok(line.edge>13 && line.span>16,key+' '+mode+' '+JSON.stringify(line));
          tested++;
        }
      }
      const sample=rows.find(t=>t.display.others.length);
      if (sample) {
        const key='trace-'+sample.a+'-'+sample.b;
        await open(key,'display');
        await click('#traceList button:first-of-type');
        assert.equal(await page.locator('#traceList button[aria-pressed=true]').count(),1);
        await click('#locate'); await settle();
        assert.equal(await page.locator('#locate').innerText(),'定位测量处');
        await click('#locate'); await settle();
        assert.equal(await page.locator('#locate').innerText(),'查看全貌');
        await click('#traceLink'); await wait('target-'+sample.a+'-'+sample.b,'display');
        assert.equal(await page.locator('#traceList button').count(),0);
        await click('#traceLink'); await wait(key,'display');
      }
      console.log('Attachment measurements',v.target,tested);
    }
    console.log(width+'x'+height,models.size,'unique model URLs');
    assert.deepEqual(errors,[]);
  } finally {
    await context.close();
  }
}

try {
  browser = await chromium.launch({executablePath:process.env.CHROMIUM_EXECUTABLE_PATH || undefined,
    headless:true,args:['--enable-unsafe-swiftshader','--use-angle=swiftshader','--disable-background-networking']});
  await verify(1440,950,false);
  await verify(390,844,true);
} finally {
  await browser?.close();
  server.closeAllConnections();
  server.close();
}

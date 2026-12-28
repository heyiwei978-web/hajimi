'use strict';
// Only reads public same-origin resources. No login, cookies from a user profile or writes.
const {playwright,reader,sha,check}=require('./atlas.cjs');

async function main(){
  const [file,address,state,...extra]=process.argv.slice(2);
  check(file && address && ['pending','clear'].includes(state) && !extra.length,'用法 node verify-site.cjs proof.json https://站点/classification/guke/病种键 pending|clear');
  const {mode,slug,cards}=reader(file);
  check(mode==='teaching' && /^[a-z][a-z0-9-]*$/.test(slug),'拒绝演练包或无效病种键');
  check(Array.isArray(cards) && cards.length && new Set(cards.map(c=>c.id)).size===cards.length,'无效或重复图号');
  for(const c of cards)check(/^(?:0[1-9]|[1-9]\d{1,2})$/.test(c.id) && /^[a-f0-9]{64}$/.test(c.sha256),'无效图号或摘要');
  const url=new URL(address);
  check(url.protocol==='https:' && url.pathname==='/classification/guke/'+slug && !url.username && !url.password && !url.search && !url.hash,'仅接受不含参数和凭证的 HTTPS 分型页');
  const chrome=await playwright().launch({headless:true,executablePath:process.env.CHROMIUM_EXECUTABLE_PATH || undefined});
  try{
    for(const width of [390,1440]){
      const context=await chrome.newContext({viewport:{width,height:920},serviceWorkers:'block',acceptDownloads:false,reducedMotion:'reduce'});
      await context.route('**/*',route=>{
        const req=route.request(),u=new URL(req.url());
        if(req.method()!=='GET' || u.origin!==url.origin || /^\/(?:api|admin)(?:\/|$)/.test(u.pathname))return route.abort();
        return route.continue();
      });
      const page=await context.newPage(),errors=[],received=new Map();
      page.on('pageerror',e=>errors.push(e.message));
      page.on('response',r=>{if(r.request().resourceType()==='image')received.set(r.url(),r)});
      const start=width===390?cards[0]:cards.at(-1);
      const response=await page.goto(url.href+'#'+slug+'-'+start.id,{waitUntil:'domcontentloaded'});
      check(response?.ok() && new URL(page.url()).pathname===url.pathname,'分型页不可读或被重定向');
      const panel=page.locator('#'+slug+'-atlas'),select=panel.locator('select'),pic=panel.locator('img');
      await pic.waitFor({timeout:20000});
      check((await select.locator('option:checked').getAttribute('data-card'))===start.id,'首尾直达错误');
      const options=await select.locator('option').evaluateAll(items=>items.map(o=>o.dataset.card));
      check(new Set(options).size===options.length,'站点图号重复');
      for (const c of cards){
        check(options.includes(c.id),'缺少图 '+c.id);
        await select.selectOption({index:options.indexOf(c.id)});
        await pic.evaluate(el=>el.decode());
        const src=await pic.evaluate(el=>el.src);
        const img=received.get(src);
        check(img?.ok() && new URL(src).origin===url.origin && sha(await img.body())===c.sha256,'线上图片不匹配 '+c.id);
        check(await panel.locator('a').evaluate(a=>a.href)===src,'原图链接不一致 '+c.id);
        check((await pic.getAttribute('alt'))?.trim(),'缺少替代文本 '+c.id);
        check(new URL(page.url()).hash==='#'+slug+'-'+c.id,'图号链接不一致 '+c.id);
        const label=(await panel.innerText()).includes('待医学审核');
        check(label===(state==='pending'),'图外审核状态不符 '+c.id);
        check(await pic.evaluate(el=>el.naturalWidth>0 && el.clientWidth>0 && el.getBoundingClientRect().right<=innerWidth+1 && document.documentElement.scrollWidth<=innerWidth+1),'图卡横向溢出 '+c.id);
      }
      check(errors.length===0,'页面脚本出错');
      console.log('PUBLIC_READ_ONLY',width,cards.length,state);
      await context.close();
    }
  }finally{await chrome.close()}
}
main().catch(e=>{console.error(e.message);process.exitCode=1});

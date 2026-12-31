// Each browser suite gets its own origin and Playwright process. Both
// exercise exactly the same built files, rewrites, CSP and anonymous fixtures.
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const {chromium} = require('playwright');
const root = path.resolve(__dirname, '..');
let server, browser;

const config = JSON.parse(fs.readFileSync(path.join(root, 'vercel.json')));

async function serveSite(publicRoot) {
  const site = http.createServer((req, res) => {
    const pathname = new URL(req.url, 'http://localhost').pathname;
    const rewrite = config.rewrites.find(rule => rule.source.endsWith(':path*')
      ? pathname.startsWith(rule.source.slice(0, -':path*'.length)) : pathname === rule.source);
    const direct=pathname==='/'?'/index.html':/^\/anatomy\/?$/.test(pathname)?'/anatomy/index.html':pathname;
    // Match Vercel's filesystem precedence so the homepage cannot silently
    // fall back to the much heavier clinical entry point after deployment.
    const publicFile=/^\/(?:assets\/|anatomy\/)?[a-zA-Z0-9_-]+\.(?:html|js|css|json(?:\.gz)?|jpg|webp|bin\.gz|glb(?:\.pack\.gz|\.gz)?)$/;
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
async function startSite() {
  server = await serveSite(path.join(root,config.outputDirectory));
  browser = await chromium.launch({headless:true,
    ...(process.env.CHROMIUM_EXECUTABLE_PATH ? {executablePath:process.env.CHROMIUM_EXECUTABLE_PATH} : {}),
    args:['--no-sandbox']});
  return {base:siteOrigin(server), browser};
}

async function stopSite() {
  await browser?.close();
  if (server) await new Promise(resolve => server.close(resolve));
}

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

async function settle(page) {await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));}

module.exports = {root, config, serveSite, siteOrigin, startSite, stopSite, pageFor, settle};

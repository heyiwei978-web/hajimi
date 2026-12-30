// Portable local review of the anatomy page only. Node built-ins, no install.
import {execFile} from 'node:child_process';
import {createHash} from 'node:crypto';
import {copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync} from 'node:fs';
import {createServer} from 'node:http';
import {dirname, extname, join, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {gzipSync} from 'node:zlib';

const self = fileURLToPath(import.meta.url);
const here = dirname(self);
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const json = path => JSON.parse(readFileSync(path,'utf8'));
const pattern = /^\/(?:inspection\.(?:html|js|css|json)|inspection\/[a-f0-9]{64}\.glb\.gz|review-list\.(?:html|css|js|json|csv)|anatomy\/index\.html|(?:styles|theme|anatomy)\.css|(?:error-report|anatomy)\.js|assets\/anatomy-[a-zA-Z0-9_.-]+\.(?:js|json|webp|glb|gz))$/;
const types = {'.csv':'text/csv; charset=utf-8', '.html':'text/html; charset=utf-8', '.css':'text/css; charset=utf-8',
  '.js':'application/javascript; charset=utf-8', '.json':'application/json; charset=utf-8',
  '.webp':'image/webp', '.gz':'application/gzip', '.glb':'model/gltf-binary'};

function portable(output, target) {
  const root = resolve(here, '../..');
  if (target === root || target.startsWith(root + '/') || target.startsWith(root + '\\')) {
    throw new Error('Review copy must stay outside the site project');
  }
  const summary = json(join(output,'r2-inventory.json'));
  if (!/^atlas-[0-9a-f]{16}\.a3d$/.test(summary.bundle)) throw new Error('Unrecognised bundle');
  const bundle = readFileSync(join(output,summary.bundle));
  if (sha(bundle) !== summary.sha256) throw new Error('Bundle mismatch');
  const config = json(join(root,'vercel.json'));
  const headers = config.headers.find(r => r.source === '/(.*)').headers;
  const dist = join(root,'dist');
  const routes = ['/anatomy/index.html','/styles.css','/theme.css','/anatomy.css','/anatomy.js','/error-report.js',
    ...readdirSync(join(dist,'assets')).filter(file => file.startsWith('anatomy-')).map(file => '/assets/' + file)];
  const extras = new Map();
  const auditDir = join(root,'docs/anatomy-body');
  const csv = join(auditDir,'review-list.csv');
  const indexFile = join(auditDir,'review-list.json');
  if (existsSync(indexFile)) {
    const audit = json(indexFile);
    if (audit.index !== summary.index || !audit.rows?.length) throw new Error('Incompatible review list');
    for (const ext of ['html','css','js']) {
      extras.set('/review-list.'+ext,join(here,'atlas_checklist.'+(ext==='js'?'mjs':ext)));
    }
    extras.set('/review-list.json',indexFile);
    extras.set('/review-list.csv',csv);
    routes.push(...extras.keys());
  }
  const staticPath = route => extras.get(route) || join(dist,route.slice(1));
  const files = {};
  let index;
  for (const route of routes) {
    if (!pattern.test(route)) throw new Error('Unexpected static file');
    const raw = readFileSync(staticPath(route));
    files[route] = sha(raw);
    if (route.startsWith('/assets/anatomy-body-catalog-')) {
      const data = JSON.parse(raw);
      index = sha(JSON.stringify(data.packs.map(p => p.sha256)));
    }
  }
  if (!index || index !== summary.index) throw new Error('Build and review bundle have different catalogues');
  const contents = {bundle:summary.bundle, sha256:summary.sha256, index, headers, files,serverSha256:sha(readFileSync(self))};
  const dir = join(target,'review-' + sha(JSON.stringify(contents)).slice(0,12));
  mkdirSync(dir,{recursive:true});
  for (const route of routes) {
    const path = join(dir,'site',route.slice(1));
    mkdirSync(dirname(path), {recursive:true});
    if (!existsSync(path)) copyFileSync(staticPath(route),path);
    if (sha(readFileSync(path)) !== files[route]) throw new Error('Static file mismatch');
  }
  function put(name, bytes) {
    const dest = join(dir,name);
    if (!existsSync(dest)) writeFileSync(dest,bytes,{flag:'wx'});
    if (!readFileSync(dest).equals(Buffer.from(bytes))) throw new Error('Conflicting review file ' + name);
  }
  put(summary.bundle,bundle);
  put('review.mjs',readFileSync(self));
  put('review.json',JSON.stringify(contents,null,2)+'\n');
  put('打开全身图谱.cmd','@echo off\r\nsetlocal\r\ncd /d "%~dp0"\r\nnode.exe "%~dp0review.mjs" --open\r\nif errorlevel 1 pause\r\n');
  if (extras.size) put('打开医学复核清单.cmd','@echo off\r\nsetlocal\r\ncd /d "%~dp0"\r\nnode.exe "%~dp0review.mjs" --open --list\r\nif errorlevel 1 pause\r\n');
  put('使用说明.txt','\ufeff双击“打开全身图谱.cmd”。需要本机 Node.js 22 或更新版本和支持 WebGL 2 的浏览器。\r\n' +
    (extras.size ? '双击“打开医学复核清单.cmd”可按部位、分组筛查并打开相应结构。清单不会更改审核状态。\r\n' : '') +
    '若浏览器没有自动打开，可复制窗口中的地址。使用完按 Ctrl+C 或关闭窗口。\r\n' +
    '只提供解剖图谱、左腿镜像和原有演示。其他栏目不在本地包内。\r\n' +
    '顶部选择“全身分层”，在模型下方切换部位。点击结构可单显、调透明度、聚焦。展示面与源面可以切换。\r\n' +
    '在部位列表选择“交会复核”，选类型和结构对。用“互换”改变半透明项，或在局部和两项全貌之间切换。\r\n' +
    '开启标注可看白环。它是展示面局部一处三角面交会的屏幕投影，可能被前方组织遮挡，不代表深度。\r\n' +
    '查找“肺叶”等名称可切换到独立对照版。教学路径在新标签页打开，缺项提示不代表已收录。\r\n' +
    '按需加载本地文件。托管预览中点“本地包”可选取同目录 .a3d 文件，不上传文件。\r\n' +
    '仅供研究教学，待医学审核。不得用于诊疗、测量或手术规划。来源与许可见图谱页。\r\n');
  console.log(dir);
}

export function reviewServer(dir) {
  const cfg = json(join(dir,'review.json'));
  if (!/^atlas-[a-f0-9]{16}\.a3d$/.test(cfg.bundle)) throw new Error('Invalid bundle path');
  const data = readFileSync(join(dir,cfg.bundle));
  if (sha(data) !== cfg.sha256 || data.toString('ascii',0,4) !== 'ABA1') throw new Error('Invalid review bundle');
  let offset = 8 + data.readUInt32LE(4);
  const list = JSON.parse(data.toString('utf8',8,offset));
  if (cfg.index !== sha(JSON.stringify(list.map(([key]) => key)))) throw new Error('Unexpected bundle index');
  const files = new Map();
  for (const [id,size] of list) {
    if (!Number.isSafeInteger(size) || size <= 0 || size > 3800000) throw new Error('Bad size');
    const bytes = data.subarray(offset,offset+size);
    if (sha(bytes) !== id) throw new Error('Invalid model ' + id);
    files.set('/api/anatomy-model?sha=' + id,bytes);
    offset += size;
  }
  if (offset !== data.length) throw new Error('Unexpected trailing bytes');
  for (const [route,digest] of Object.entries(cfg.files)) {
    if (!pattern.test(route)) throw new Error('Bad local route');
    const bytes = readFileSync(join(dir,'site',route.slice(1)));
    if (sha(bytes) !== digest) throw new Error('Static file changed ' + route);
    files.set(route,bytes);
  }
  // HTTP compression applies to static text only. Never transform a model
  // response whose exact compressed bytes are checked in the browser.
  const gzip = new Map();
  for (const [key, bytes] of files) {
    if (bytes.length >= 1024 && ['.json','.html','.js','.css'].includes(extname(key))) {
      const smaller = gzipSync(bytes,{level:6});
      if (smaller.length < bytes.length) gzip.set(key,smaller);
    }
  }
  const server = createServer((req,res) => {
    const host = '127.0.0.1:' + server.address().port;
    const finish = (code, body = '') => {
      res.writeHead(code,{'Content-Type':'text/plain; charset=utf-8'});
      res.end(body);
    };
    if (req.headers.host !== host || req.headers['sec-fetch-site'] === 'cross-site') return finish(403);
    if (!['GET','HEAD'].includes(req.method)) return finish(405);
    const url = req.url.split('?')[0];
    const key = url === '/api/anatomy-model' ? req.url :
      ['/anatomy','/anatomy/'].includes(url) ? '/anatomy/index.html' : url;
    if (key === '/') {
      res.writeHead(302,{Location:'/anatomy?atlas=whole'});
      return res.end();
    }
    let body = files.get(key);
    if (!body) return finish(404,'本地预览只包含解剖图谱。请返回上一页。');
    for (const {key:name,value} of cfg.headers) res.setHeader(name,value);
    if (gzip.has(key)) {
      res.setHeader('Vary','Accept-Encoding');
      const allowed = (req.headers['accept-encoding'] || '').split(',').some(item => {
        const match = /^gzip(?:\s*;\s*q=(0(?:\.\d{1,3})?|1(?:\.0{1,3})?))?$/i.exec(item.trim());
        return match && (match[1] === undefined || Number(match[1]) > 0);
      });
      if (allowed) {
        body = gzip.get(key);
        res.setHeader('Content-Encoding','gzip');
      }
    }
    res.writeHead(200,{'Content-Type':types[extname(key)] || 'application/octet-stream',
      'Content-Length':body.length,'Cache-Control':'private, max-age=1800'});
    res.end(req.method === 'HEAD' ? undefined : body);
  });
  return server;
}

if (process.argv[1] && resolve(process.argv[1]) === self) {
  if (process.argv[2] === '--package') {
    portable(resolve(process.argv[3]),resolve(process.argv[4]));
  } else {
    const site = reviewServer(here);
    site.listen(0,'127.0.0.1',() => {
      const list = process.argv.includes('--list');
      const route = process.argv.includes('--inspect') ? '/inspection.html' :
        list ? '/review-list.html' : '/anatomy?atlas=whole';
      const url = 'http://127.0.0.1:' + site.address().port + route;
      console.log('全身分层图谱 · 本地审核 · Ctrl+C 结束\n' + url);
      if (process.platform === 'win32' && process.argv.includes('--open')) {
        execFile('powershell.exe',['-NoProfile','-NonInteractive','-Command',
          "Start-Process -FilePath '" + url + "'"],{windowsHide:true},error => {
          if (error) console.log('请手动打开上面的本机地址。');
        });
      }
    });
  }
}

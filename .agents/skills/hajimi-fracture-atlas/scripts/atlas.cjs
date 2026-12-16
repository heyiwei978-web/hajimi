'use strict';
// Node 22. Read local teaching material; never contact a service or approve a release.
const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { createRequire } = require('node:module');
const assert = require('node:assert/strict');
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const esc = v => String(v).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');
const css = fs.readFileSync(path.join(__dirname, '../assets/card.css'), 'utf8');
const lanes = new Map([['nonoperative','可考虑非手术治疗'],['evaluate','需评估手术'],['clarify','需进一步评估']]);
const kinds = new Map([['surgery','手术评估'],['conservative','非手术前提'],['classification','分级界值'],['planning','术式选择'],['measurement','测量说明']]);
const key = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/;
const reader = file => JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''));
const check = (ok, message) => { if (!ok) throw Error(message); };

function playwright() {
  const req = createRequire(path.resolve('package.json'));
  try { return req('playwright').chromium; }
  catch { throw Error('从安装了 playwright 的项目根目录运行。'); }
}
function fields(item, names, label) {
  for (const name of names.split(' ')) {
    const v = item[name];
    check(typeof v === 'string' && v.trim() && v === v.trim(), label+' 缺少字段或有首尾空格 '+name);
    check(!/待(?:医学)?审|已(?:通过)?(?:医学)?审|审核通过|file:\/\/|(?:^|[^a-z])[a-z]:[\\/]|\/Users\/|\/home\//i.test(v), label+' 有状态标记或本机路径 '+name);
  }
}
function artwork(folder, c) {
  check(!path.isAbsolute(c.art) && !c.art.includes('\\') && !c.art.split('/').includes('..'), c.id+' 母图路径须在清单目录内');
  const file = fs.realpathSync(path.resolve(folder,c.art));
  const rel = path.relative(fs.realpathSync(folder),file);
  check(!rel.startsWith('..') && !path.isAbsolute(rel), c.id+' 母图在清单目录外');
  const buf = fs.readFileSync(file);
  check(sha(buf) === c.artSha256, c.id+' 母图摘要不一致');
  let mime;
  if (buf.subarray(0,8).toString('hex') === '89504e470d0a1a0a') mime='png';
  if (buf.subarray(0,3).toString('hex') === 'ffd8ff') mime='jpeg';
  if (buf.toString('ascii',0,4)==='RIFF' && buf.toString('ascii',8,12)==='WEBP') mime='webp';
  check(mime, c.id+' 母图须为 PNG、JPEG 或 WebP');
  return 'data:image/'+mime+';base64,'+buf.toString('base64');
}
function load(file) {
  const data = reader(file), folder = path.dirname(path.resolve(file));
  fields(data,'slug title version credit mode','图集');
  check(key.test(data.slug) && ['demo','teaching'].includes(data.mode),'仅支持 demo 或 teaching 清单和英文短名');
  const demo = data.mode === 'demo';
  const sources = new Map(), ids = new Set(), keys = new Set(), seen = new Set();
  check(Array.isArray(data.sources) && data.sources.length && Array.isArray(data.cards) && data.cards.length,'缺少来源或图卡');
  for (const s of data.sources) {
    fields(s,'id status cite scope','证据');
    check(!sources.has(s.id) && /^[A-Za-z0-9_-]+$/.test(s.id),'重复或无效来源 '+s.id);
    check(s.status === (demo?'demo':'checked'),s.id+' 尚未完成来源核对或混入演练数据');
    check(Array.isArray(s.supports) && s.supports.length && s.supports.every(role=>role==='morphology'||kinds.has(role)),s.id+' 须标明该段证据能支持的具体用途');
    sources.set(s.id,s);
  }
  for (const c of data.cards) {
    fields(c,'id key title view group lane alt morphology indication note','卡片 '+(c.id || '?'));
    const id = c.id;
    check(/^(?:0[1-9]|[1-9]\d{1,2})$/.test(id) && !ids.has(id), '重复或非法图号 '+id);
    check(key.test(c.key) && !keys.has(c.key), id+' 重复或非法文件名');
    ids.add(id); keys.add(c.key);
    check(lanes.has(c.lane), id+' 未知分组');
    check(Array.isArray(c.refs) && c.refs.length && c.refs.every(r=>sources.has(r)), id+' 引用缺失或未知');
    const supports=role=>c.refs.some(r=>sources.get(r).supports.includes(role));
    check(supports('morphology'),id+' 缺少形态依据');
    if(c.lane==='evaluate')check(supports('surgery'),id+' 不能仅凭分级或其他非手术证据判断手术指征');
    if(c.lane==='nonoperative')check(supports('conservative'),id+' 缺少非手术前提的依据');
    check(Array.isArray(c.metrics),id+' 请显式提供 metrics 数组');
    check(!/(?:[<>≤≥]|超过|不足|大于|小于|等于|至少|达到|高于|低于|多于|少于|满)\s*\d|\d\s*(?:mm|cm|°|毫米|厘米|%|[^\s，。；]{0,4}(?:以上|以下|以内|以外))/i.test(c.indication.normalize('NFKC')),id+' 请将指征中的量值单列在 metrics，并注明用途');
    for(const m of c.metrics){
      fields(m,'role name op value unit context ref', id+' 量值');
      check(kinds.has(m.role) && c.refs.includes(m.ref),id+' 未知量值用途或未引用其出处');
      check(sources.get(m.ref).supports.includes(m.role),id+' 量值用途超出所引用证据的支持范围');
      check(['>','<','≥','≤','='].includes(m.op) && /^\d+(\.\d+)?$/.test(m.value),id+' 比较符或数值不规范');
    }
    if (demo) {
      check(!c.art && !c.artSha256,id+' 模拟模式仅允许占位区');
    } else {
      fields(c,'art artSha256 provenance',id);
      check(!/模拟数据|虚构资料|模拟标尺|排版演练/.test(JSON.stringify([data.credit,c,...c.refs.map(r=>sources.get(r))])),id+' 混入演练内容');
      check(!seen.has(c.artSha256), id+' 母图重复，请复核配对');
      seen.add(c.artSha256);
      artwork(folder,c);
    }
  }
  const fingerprint = sha(JSON.stringify([data,css,sha(fs.readFileSync(__filename))]));
  return { data, folder, sources, demo, fingerprint };
}
const filename = c => c.id+'-'+c.key+'.jpg';
function metric(m) {
  return '<p class="metric"><b>'+kinds.get(m.role)+'</b>'+esc(m.name)+' <strong>'+esc(m.op)+' '+esc(m.value)+' '+esc(m.unit)+'</strong>　'+esc(m.context)+' ['+esc(m.ref)+']</p>';
}
function markup(batch,c) {
  const {data,folder,demo,sources}=batch;
  const img = demo ? '<div class="placeholder">演练占位 · '+esc(c.id)+'<br>无医学图像</div>' :
    '<img alt="'+esc(c.alt)+'" src="'+artwork(folder,c)+'">';
  const metrics = role => c.metrics.filter(m=>role ? m.role==='surgery' : m.role!=='surgery').map(metric).join('');
  return '<!doctype html><html lang="zh-CN"><meta charset="utf-8"><style>'+css+'</style><main class="'+c.lane+'">'+
    (demo?'<div class="demo">虚构演练 · 禁止发布</div>':'')+
    '<header><h1>'+esc(data.title)+'</h1><b>'+esc(data.credit)+'　图 '+c.id+'</b></header>'+
    '<div class="intro">'+lanes.get(c.lane)+' · '+esc(c.group)+'</div>'+
    '<h2><span><span class="num">'+c.id+'</span>'+esc(c.title)+'</span><span class="view">'+esc(c.view)+'</span></h2>'+
    img+'<p class="form">'+esc(c.morphology)+'</p>'+
    '<div class="call"><b>手术指征</b>'+esc(c.indication)+metrics(true)+'</div>'+
    '<p>'+esc(c.note)+'</p>'+metrics(false)+
    '<div class="source">'+c.refs.map(k=>'['+esc(k)+'] '+esc(sources.get(k).cite)).join('<br>')+'</div>'+
    '<footer>教学示意，不能据图测量、诊断或决定手术。</footer></main></html>';
}
function indexPage(batch) {
  const groups = [...lanes].map(([code,label])=>{
    const cards=batch.data.cards.filter(c=>c.lane===code);
    if(!cards.length)return '';
    return '<h2>'+label+'</h2>'+cards.map(c=>'<article><h3>图 '+c.id+'　'+esc(c.title)+' · '+esc(c.view)+'</h3>'+
      '<a href="cards/'+filename(c)+'"><img loading="lazy" alt="'+esc(c.alt)+'" src="cards/'+filename(c)+'"></a>'+
      '<details><summary>展开文字与出处</summary><p>'+esc(c.morphology)+'</p><p>手术指征　'+esc(c.indication)+'</p>'+
      c.metrics.map(metric).join('')+'<p>'+esc(c.note)+'</p>'+
      c.refs.map(r=>'<p>['+esc(r)+'] '+esc(batch.sources.get(r).cite)+'</p>').join('')+'</details></article>').join('');
  });
  return '<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>'+esc(batch.data.title)+'</title>'+
    '<style>body{font:17px/1.55 sans-serif;margin:auto;padding:16px;max-width:740px;color:#142e3d;overflow-wrap:anywhere}h1{font-size:24px}h2{font-size:22px}strong{color:#952e13}img{display:block;width:100%;height:auto}article{margin-bottom:32px;border-top:1px solid #c5d6df}</style>'+
    '<h1>'+esc(batch.data.title)+'</h1><strong>'+(batch.demo?'虚构演练 · 禁止发布':'待医学审核')+'</strong>　'+esc(batch.data.version)+
    '<p>教学示意，点击查看原图。不能据图测量、诊断或决定手术。</p>'+groups.join('')+'</html>';
}
function jpegSize(buf) {
  check(buf.readUInt16BE(0)===0xffd8,'文件不是 JPEG');
  for(let pos=2;pos+9<=buf.length && buf[pos]===0xff;){
    const marker=buf[pos+1],length=buf.readUInt16BE(pos+2);
    if(length<2 || pos+2+length>buf.length || marker===0xda || marker===0xd9)break;
    if([0xc0,0xc1,0xc2].includes(marker) && length>=7)return [buf.readUInt16BE(pos+7),buf.readUInt16BE(pos+5)];
    pos+=2+length;
  }
  throw Error('无法核对 JPEG 尺寸');
}
function verify(batch,out) {
  const proof=reader(path.join(out,'proof.json'));
  const dir=path.join(out,'cards');
  const cards=batch.data.cards;
  check(proof.fingerprint===batch.fingerprint && proof.mode===batch.data.mode && proof.slug===batch.data.slug && proof.version===batch.data.version,'清单、版式或程序版本变化，请重新输出并核对');
  check(fs.readFileSync(path.join(out,'index.html'),'utf8')===indexPage(batch),'审核索引已变化');
  assert.deepEqual(fs.readdirSync(dir).sort(),cards.map(filename).sort());
  check(proof.cards.length===cards.length,'图数不一致');
  cards.forEach((c,i)=>{
    const record=proof.cards[i];
    const bytes=fs.readFileSync(path.join(dir,filename(c)));
    check(record.id===c.id && record.file===filename(c) && record.alt===c.alt && record.sha256===sha(bytes),c.id+' 文件或配对已变化');
    const [width,height]=jpegSize(bytes);
    check(width===1400 && width===record.width && height===record.height,c.id+' JPEG 尺寸不符');
  });
  return proof;
}
async function render(batch,out) {
  check(!fs.existsSync(out),'输出目录须为新路径，以保留前版');
  const chrome = await playwright().launch({headless:true,executablePath:process.env.CHROMIUM_EXECUTABLE_PATH || undefined});
  try {
    const page=await chrome.newPage({viewport:{width:700,height:1800},deviceScaleFactor:2,offline:true,acceptDownloads:false});
    await page.route('**/*',route=>route.abort());
    const dest=path.join(out,'cards');
    fs.mkdirSync(dest,{recursive:true});
    const records=[];
    for(const c of batch.data.cards) {
      await page.setContent(markup(batch,c));
      const info=await page.evaluate(async()=>{
        await document.fonts.ready;
        for (const img of document.images) await img.decode();
        const main=document.querySelector('main');
        return {width:main.offsetWidth,height:main.offsetHeight,original:document.images[0]?.naturalWidth,
          overflow:[...document.querySelectorAll('main,header,h2,article,div,p,footer')].some(n=>n.scrollWidth>n.clientWidth+1),
          mislabeled:main.innerText.includes('待医学审核')};
      });
      check(info.width===700 && info.height<8000 && !info.overflow && !info.mislabeled,c.id+' 排版异常');
      if(!batch.demo && info.original<1288)console.warn(c.id+' 母图宽度低于双倍显示宽度，需复核实际清晰度');
      const file=filename(c);
      const jpeg=await page.locator('main').screenshot({type:'jpeg',quality:96,animations:'disabled',path:path.join(dest,file)});
      const size=await page.evaluate(async src=>{const i=new Image();i.src=src;await i.decode();return [i.naturalWidth,i.naturalHeight]},'data:image/jpeg;base64,'+jpeg.toString('base64'));
      check(size[0]===1400 && Math.abs(size[1]-info.height*2)<=2,c.id+' 导出尺寸错误');
      records.push({id:c.id,file,alt:c.alt,sha256:sha(jpeg),width:size[0],height:size[1]});
    }
    check(new Set(records.map(r=>r.sha256)).size===records.length,'存在重复成品');
    const proof={mode:batch.data.mode,slug:batch.data.slug,version:batch.data.version,fingerprint:batch.fingerprint,cards:records};
    fs.writeFileSync(path.join(out,'index.html'),indexPage(batch));
    fs.writeFileSync(path.join(out,'proof.json'),JSON.stringify(proof,null,2)+'\n');
    verify(batch,out);
  } finally { await chrome.close(); }
}
async function main() {
  const [cmd,file,out,...others]=process.argv.slice(2);
  check(['check','render','verify'].includes(cmd) && file && !others.length && (cmd==='check'?!out:out),'用法 node atlas.cjs check 清单.json 或 render/verify 清单.json 输出目录');
  const batch=load(file);
  if(cmd==='render')await render(batch,out);
  if(cmd==='verify')verify(batch,out);
  console.log(batch.demo?'DEMO_ONLY':'TECHNICAL_CHECK_ONLY',cmd,batch.data.cards.length,batch.fingerprint);
}
if(require.main===module) main().catch(e=>{console.error(e.message);process.exitCode=1});
module.exports={playwright,reader,sha,check};

'use strict';

// Local UI recording only. The Playwright 1.65 page recorder uses the built-in
// recordVideo encoder, but can start AFTER model loading and stop at replay.
// This is separate from capture.cjs's non-recording FPS measurement.
const fs = require('node:fs');
const path = require('node:path');
const {parseArgs} = require('node:util');
const {spawnSync} = require('node:child_process');
const {createHash} = require('node:crypto');
const {strict:assert} = require('node:assert');
const home = path.resolve(__dirname,'../../..');
const root = home;
const options = Object.fromEntries(['id','out','dist','view','fps','chrome','ffmpeg','browsers']
  .map(key=>[key,{type:'string'}]));
const {values:a} = parseArgs({options:{...options,check:{type:'boolean'},help:{type:'boolean'},'webm-only':{type:'boolean'}}});
if (a.help) {
  console.log('node record.cjs --dist BUILT_DIR --out FRESH_DIR [--view desktop|mobile|both]');
  console.log('  [--id fx-femoral-neck-cannulated-screw] [--fps 30] [--chrome EXE] [--browsers PW_CACHE]');
  console.log('  [--ffmpeg FULL_EXE] [--webm-only] [--check]');
  console.log('--check verifies the build, local encoders and an in-memory VP9/H.264 round trip only.');
  process.exit(0);
}
const id = a.id ?? 'fx-femoral-neck-cannulated-screw';
const view = a.view ?? 'desktop';
const sizes = {desktop:{width:1366,height:884},mobile:{width:390,height:844}};
const fps = Number(a.fps ?? 30);
const dist = path.resolve(a.dist || path.join(root,'dist'));
const out = path.resolve(a.out || path.join(home,'evidence',id+'-video-'+new Date().toISOString().replace(/[:.]/g,'-')));
const chrome = a.chrome || process.env.CHROMIUM_EXECUTABLE_PATH || require('playwright').chromium.executablePath();
const full = a.ffmpeg || process.env.FFMPEG_PATH || '';
const cache = path.resolve(a.browsers || process.env.PLAYWRIGHT_BROWSERS_PATH || path.join(process.env.LOCALAPPDATA || '.','ms-playwright'));
// Set before loading the site's Playwright dependency. No package installation.
process.env.PLAYWRIGHT_BROWSERS_PATH = cache;
const pw = path.join(root,'node_modules/playwright');
const pwVersion = require(path.join(pw,'package.json')).version;
const rev = require(path.join(root,'node_modules/playwright-core/browsers.json')).browsers
  .find(entry=>entry.name==='ffmpeg').revision;
const bundled = path.join(cache,'ffmpeg-'+rev,'ffmpeg-win64.exe');
const digest = data=>createHash('sha256').update(data).digest('hex');
const write = (name,obj)=>fs.writeFileSync(path.join(out,name),JSON.stringify(obj,null,2)+'\n',{flag:'wx'});
const round = n=>Math.round(n*1000)/1000;

function exec(exe,args,input) {
  const p=spawnSync(exe,['-hide_banner','-nostdin',...args],{
    windowsHide:true,input,timeout:240000,maxBuffer:16*1024*1024
  });
  if (p.error) throw p.error;
  if (p.status!==0) throw Error(path.basename(exe)+' exit '+p.status+' '+p.stderr.toString().slice(-1200));
  return p;
}

function storyboard() {
  const html=fs.readFileSync(path.join(dist,'anatomy/index.html'),'utf8');
  const data=JSON.parse(html.match(/<template id="anatomyData">([\s\S]+?)<\/template>/)?.[1]||'{}');
  const url=data.procedures?.[id]?.url;
  assert(/^\/assets\/[\w-]+\.json$/.test(url),'No local storyboard for '+id+' under '+dist);
  const bytes=fs.readFileSync(path.join(dist,url.slice(1)));
  const {title,shots}=JSON.parse(bytes);
  assert(shots?.length && shots.every(s=>s.seconds>0 && Number.isFinite(s.seconds)),'Invalid board');
  return {title,url,sha256:digest(bytes),shots:shots.length,duration:round(shots.reduce((t,s)=>t+s.seconds,0))};
}

function mp4(source,dest) {
  const stream=Buffer.isBuffer(source);
  return exec(full,['-v','error','-xerror','-n','-i',stream?'pipe:0':source,
    '-map','0:v:0','-an','-sn','-dn','-map_metadata','-1','-map_chapters','-1',
    '-c:v','libx264','-threads','4','-preset','veryfast','-crf','17','-pix_fmt','yuv420p',
    '-movflags',stream?'+frag_keyframe+empty_moov':'+faststart','-f','mp4',dest||'pipe:1'],
    stream?source:undefined).stdout;
}

// Decode the entire finished file, including its last frame. Avoid ffprobe as
// only the full local FFmpeg distribution is needed for both formats.
function inspect(source,size,codec,rate) {
  const stream=Buffer.isBuffer(source);
  const result=exec(full,['-xerror','-nostats','-progress','pipe:1','-i',stream?'pipe:0':source,
    '-map','0:v:0','-an','-f','null','-'],stream?source:undefined);
  const header=result.stderr.toString().split('Stream mapping:')[0];
  const info=header.split(/\r?\n/).filter(s=>s.includes('Video:'));
  assert.equal(info.length,1,'Expected one video stream');
  assert(!header.includes('Audio:'),'Audio stream present');
  assert(info[0].includes('Video: '+codec),'Unexpected codec '+info[0]);
  assert(info[0].includes(size.width+'x'+size.height),'Unexpected resolution '+info[0]);
  const encodedFps=Number(info[0].match(/([\d.]+) fps\b/)?.[1]);
  assert(Math.abs(encodedFps-rate)<.1,'Unexpected frame rate '+info[0]);
  const counters=Object.fromEntries(result.stdout.toString().trim().split(/\r?\n/).map(line=>line.split('=')));
  const frames=Number(counters.frame),seconds=round(Number(counters.out_time_us)/1e6);
  assert(counters.progress==='end' && frames>0 && seconds>0,'Missing decoded video frames');
  const bytes=stream?source:fs.readFileSync(source);
  return {file:stream?'memory':path.basename(source),codec,audio:false,...size,fps:encodedFps,
    frames,seconds,bytes:bytes.length,sha256:digest(bytes)};
}

function preflight() {
  assert(/^[a-z][a-z0-9-]*$/.test(id),'Invalid procedure ID');
  assert(['desktop','mobile','both'].includes(view),'Invalid --view');
  assert(Number.isInteger(fps) && fps>=10 && fps<=60,'--fps must be an integer from 10 to 60');
  assert(fs.existsSync(chrome),'Missing local Chrome, use --chrome');
  assert(fs.existsSync(bundled),'Missing Playwright video encoder, use --browsers');
  const board=storyboard();
  assert(exec(bundled,['-encoders']).stdout.toString().includes('libvpx-vp9'),'Missing Playwright VP9 encoder');
  assert(fs.existsSync(full),'Provide a local full FFmpeg with --ffmpeg for media verification');
  const version=exec(full,['-version']).stdout.toString().split(/\r?\n/)[0];
  if (!a['webm-only']) assert(exec(full,['-encoders']).stdout.toString().includes('libx264 '),'Missing x264 encoder');
  const info={id,view,fps,board,playwright:pwVersion,videoEncoder:'ffmpeg-'+rev,ffmpeg:version};
  if (a.check) {
    const size={width:320,height:180};
    const sample=exec(full,['-v','error','-f','lavfi','-i','testsrc2=size=320x180:rate='+fps,
      '-frames:v','12','-c:v','libvpx-vp9','-deadline','realtime','-cpu-used','8','-an','-f','webm','pipe:1']).stdout;
    const webm=inspect(sample,size,'vp9',fps);
    assert.equal(webm.frames,12);
    info.selfTest={webm};
    if (!a['webm-only']) {
      info.selfTest.mp4=inspect(mp4(sample),size,'h264',fps);
      assert.equal(info.selfTest.mp4.frames,12);
    }
  }
  return info;
}

// Browser-only functions. No clock overrides, CSS changes, interaction
// decorations, scrubbing, input simulation or screenshot capture during play.
function state() {
  const el=id=>document.getElementById(id);
  const c=el('movieCanvas'), gl=c.getContext('webgl2'), panel=el('procedure');
  const ext=gl?.getExtension('WEBGL_debug_renderer_info');
  return {title:el('movieTitle').textContent,frame:c.dataset.frame,status:el('movieStatus').textContent,
    visible:!!c.getClientRects().length && !c.hidden && !document.hidden && panel.open,
    gpu:gl?.getParameter(ext?ext.UNMASKED_RENDERER_WEBGL:gl.RENDERER),lost:gl?.isContextLost()??true,
    shots:el('movieSteps').querySelectorAll('button').length,speed:+el('movieSpeed').value,
    step:el('stepMovie').getAttribute('aria-pressed')==='true',time:+el('movieTime').value,max:+el('movieTime').max,
    label:el('playMovie').getAttribute('aria-label'),viewport:[innerWidth,innerHeight],
    overflow:Math.max(0,document.documentElement.scrollWidth-innerWidth,panel.scrollWidth-panel.clientWidth)};
}

function run(duration) {
  const el=id=>document.getElementById(id);
  const play=el('playMovie'),c=el('movieCanvas'),track=el('movieTime');
  return new Promise(resolve=>{
    const marks=[],start=performance.now();
    let frames=0,previous=0,maxGapMs=0;
    const elapsed=()=>Math.round((performance.now()-start)*1000)/1000;
    function finish(reason) {
      clearTimeout(timer);
      observer.disconnect();
      document.removeEventListener('visibilitychange',visibility);
      resolve({reason,elapsedMs:elapsed(),time:+track.value,marks,frames,maxGapMs:Math.round(maxGapMs*1000)/1000});
    }
    const visibility=()=>{if(document.hidden) finish('hidden');};
    document.addEventListener('visibilitychange',visibility);
    const observer=new MutationObserver(records=>{
      if (records.some(r=>r.attributeName==='data-frame')) {
        const ms=elapsed(),n=parseInt(el('shotCount').textContent,10);
        if (marks.at(-1)?.shot!==n) marks.push({shot:n,time:+track.value,ms,title:el('shotTitle').textContent});
        frames++;
        maxGapMs=Math.max(maxGapMs,ms-previous);
        previous=ms;
      }
      if (c.hidden || el('movieStatus').textContent) return finish('fallback');
      if (+el('movieSpeed').value!==1) return finish('speed changed');
      const label=play.getAttribute('aria-label');
      if (label==='重播') finish('ended');
      else if (label!=='暂停') finish('interrupted');
    });
    observer.observe(c,{attributes:true,attributeFilter:['data-frame','hidden']});
    observer.observe(play,{attributes:true,attributeFilter:['aria-label']});
    const timer=setTimeout(()=>finish('timeout'),(duration+30)*1000);
    play.click();
  });
}

async function record(browser,base,name,board,settle) {
  const size=sizes[name],mobile=name==='mobile';
  const file=path.join(out,name+'.webm');
  const report={view:name,...size,errors:[],warnings:[],media:[]};
  const fail=message=>report.errors.push(String(message).slice(0,650));
  const ctx=await browser.newContext({viewport:size,deviceScaleFactor:1,isMobile:mobile,hasTouch:mobile,
    locale:'zh-CN',reducedMotion:'no-preference',serviceWorkers:'block',acceptDownloads:false});
  let page,active=false;
  try {
    await ctx.route('**/*',r=>{
      const url=new URL(r.request().url());
      if (url.origin!==base) {fail('Blocked external request');return r.abort();}
      if (url.pathname==='/api/session') return r.fulfill({json:{authenticated:false,user:null}});
      if (url.pathname==='/api/content') return r.fulfill({json:{version:1,revision:'fixture-v1',templateOverrides:{},cases:[]}});
      return r.continue();
    });
    await ctx.routeWebSocket('**/*',ws=>ws.close());
    page=await ctx.newPage();
    page.on('pageerror',e=>fail('Page: '+e.message));
    page.on('crash',()=>fail('Browser crash'));
    page.on('console',m=>{if (m.type()==='error') fail('Console: '+m.text());});
    page.on('response',r=>{if (r.status()>=400) fail('HTTP '+r.status()+' '+new URL(r.url()).pathname);});
    page.on('requestfailed',r=>fail('Request: '+r.failure()?.errorText));
    await page.goto(base+'/anatomy?procedure='+id,{waitUntil:'domcontentloaded',timeout:45000});
    await page.waitForFunction(()=>{
      const c=document.getElementById('movieCanvas');
      return c?.hidden || c?.dataset.frame && !document.getElementById('playMovie').disabled;
    },null,{timeout:60000});
    await page.evaluate(()=>document.fonts.ready.then(()=>true));
    await settle(page);
    await page.waitForTimeout(700);
    report.initial=await page.evaluate(state);
    const ok=s=>s.visible && !s.lost && s.frame && !s.status && s.speed===1 && !s.step && s.overflow<=1 &&
      s.shots===board.shots && s.title===board.title && Math.abs(s.max-board.duration)<.011 &&
      s.viewport[0]===size.width && s.viewport[1]===size.height;
    assert(ok(report.initial) && report.initial.time===0 && report.initial.label==='播放','Initial player state invalid');
    console.log('Recording',name,board.duration+'s',report.initial.gpu);
    await page.screencast.start({path:file,size,fps});
    active=true;
    await page.waitForTimeout(350);
    const playback=report.playback=await page.evaluate(run,board.duration);
    await settle(page);
    await page.waitForTimeout(200);
    report.final=await page.evaluate(state);
    await page.screencast.stop();
    active=false;
    if (!ok(report.final) || report.final.label!=='重播' || playback.reason!=='ended' ||
        Math.abs(playback.time-board.duration)>.011 || Math.abs(playback.elapsedMs/1000-board.duration)>1 ||
        playback.marks.length!==board.shots || !playback.marks.every((m,i)=>m.shot===i+1)) fail('Incomplete playback');
    if (playback.maxGapMs>800) report.warnings.push('Render interval over 800 ms under recording load');
  } catch(e) {
    fail(e.message);
  } finally {
    if (active) await page.screencast.stop().catch(e=>fail(e.message));
    await ctx.close().catch(e=>fail(e.message));
  }
  try {
    const raw=inspect(file,size,'vp9',fps);
    report.media.push(raw);
    // Playwright can hold the final image for about a second while flushing.
    if (raw.seconds<board.duration-.07 || raw.seconds>board.duration+4 ||
        Math.abs(raw.frames/fps-raw.seconds)>.15) fail('Video duration or frame count inconsistent with 1x playback');
    if (!a['webm-only'] && !report.errors.length) {
      const copy=path.join(out,name+'.mp4');
      mp4(file,copy);
      const encoded=inspect(copy,size,'h264',fps);
      report.media.push(encoded);
      if (Math.abs(encoded.seconds-raw.seconds)>.07 || Math.abs(encoded.frames-raw.frames)>1) fail('MP4 duration changed');
    }
  } catch(e) {fail(e.message);}
  report.ok=!report.errors.length;
  write(name+'.json',report);
  console.log(name,report.ok?'OK':'ERROR',report.media.map(m=>m.file+' '+m.seconds+'s'),report.errors);
  return report;
}

async function main() {
  const info=preflight();
  if (a.check) {console.log(JSON.stringify(info,null,2));return;}
  assert(!fs.existsSync(out) || !fs.readdirSync(out).length,'Use a fresh output directory');
  const {serveSite,siteOrigin,settle}=require(path.join(root,'e2e/site-fixture.cjs'));
  const {chromium}=require(pw);
  fs.mkdirSync(out,{recursive:true});
  const site=await serveSite(dist);
  const launch=['--enable-gpu','--use-angle=d3d11','--mute-audio','--disable-background-networking',
    '--disable-component-update','--disable-sync','--no-first-run','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1'].filter(flag=>process.platform==='win32' || !flag.includes('d3d11'));
  const summary={...info,start:new Date().toISOString(),views:[],launch,ok:false,method:
    'Playwright page.screencast (recordVideo encoder), isolated local UI only. Stable time zero, 1x until replay, silent. VP9 source plus optional H.264 copy, both fully decoded. Recorder FPS is not stage FPS. Touch viewport is simulated.'};
  let browser;
  try {
    browser=await chromium.launch({headless:true,executablePath:chrome,args:launch});
    summary.chrome=browser.version();
    for (const name of view==='both'?['desktop','mobile']:[view]) {
      const {ok,media,errors,warnings,playback}=await record(browser,siteOrigin(site),name,info.board,settle);
      summary.views.push({view:name,ok,media,errors,warnings,shots:playback?.marks.length,elapsedMs:playback?.elapsedMs});
    }
    summary.ok=summary.views.every(v=>v.ok);
    if (!summary.ok) process.exitCode=1;
  } finally {
    await browser?.close().catch(()=>{});
    site.closeAllConnections();
    await new Promise(resolve=>site.close(resolve));
    summary.end=new Date().toISOString();
    write('summary.json',summary);
    console.log(path.join(out,'summary.json'));
  }
}
main().catch(e=>{console.error(e.message);process.exitCode=1;});

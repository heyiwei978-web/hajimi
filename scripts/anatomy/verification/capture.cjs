'use strict';

// Run against built files with the site's own local static fixture and CSP.
// All timings, poses and labels come from the live player. No animation clock
// overrides, browser recording or screenshots are active during the FPS pass.
const fs = require('node:fs');
const path = require('node:path');
const {parseArgs} = require('node:util');
const {createHash} = require('node:crypto');
const home = path.resolve(__dirname,'../../..');
const library = home;
const options = Object.fromEntries(['id','out','dist','mode','view','shot','at','fractions','chrome','quality']
  .map(key => [key, {type:'string'}]));
const {values:args} = parseArgs({options:{...options, help:{type:'boolean'}, stage:{type:'boolean'}}});
if (args.help) {
  console.log('node capture.cjs --id tha --out DIR [--dist BUILT_DIR] [--view both|desktop|mobile]');
  console.log('  [--mode all|fps|shots] [--shot 7,8] [--at 22.21,35.2] [--fractions 0.25,0.5,0.75]');
  console.log('  [--stage] [--quality 94] [--chrome PATH]   --shot/--at imply --mode shots.');
  console.log('Use a fresh output directory for each run. All paths resolve from the shell working directory.');
  process.exit(0);
}
const {serveSite, siteOrigin, settle} = require(path.join(library, 'e2e/site-fixture.cjs'));
const {chromium} = require(path.join(library, 'node_modules/playwright'));
const id = args.id || 'tha';
const dist = path.resolve(args.dist || path.join(library, 'dist'));
const mode = args.mode || (args.shot || args.at || args.fractions ? 'shots' : 'all');
const view = args.view || 'both';
const quality = Number(args.quality || 94);
const chrome = args.chrome || process.env.CHROMIUM_EXECUTABLE_PATH || require('playwright').chromium.executablePath();
const out = path.resolve(args.out || path.join(home,'evidence',id+'-'+new Date().toISOString().replace(/[:.]/g,'-')));
const devices = {
  desktop:{width:1366,height:884,target:60},
  mobile:{width:390,height:844,target:30}
};
const round = n => Math.round(n*1000)/1000;
const pad = n => String(n).padStart(2,'0');
const save = (file,data) => fs.writeFileSync(path.join(out,file),JSON.stringify(data,null,2)+'\n',{flag:'wx'});
const numbers = (s,valid) => {
  if (!s) return [];
  const items = s.split(',').map(v=>v.trim() ? Number(v) : NaN);
  if (!items.every(v=>Number.isFinite(v) && valid(v))) throw Error('Invalid list: '+s);
  return [...new Set(items)];
};
const shots = numbers(args.shot,n=>Number.isInteger(n) && n>0);
const at = numbers(args.at,n=>n>=0);
const fractions = numbers(args.fractions,n=>n>=0 && n<=1);

function validate() {
  if (!/^[a-z][a-z0-9-]*$/.test(id)) throw Error('Invalid procedure id');
  if (!['all','fps','shots'].includes(mode) || !['desktop','mobile','both'].includes(view)) throw Error('Invalid mode or view');
  if (shots.length && at.length) throw Error('--shot and --at are separate filters');
  if (!Number.isInteger(quality) || quality<1 || quality>100) throw Error('Invalid JPEG quality');
  if (!fs.existsSync(path.join(dist,'anatomy/index.html'))) throw Error('Missing built anatomy/index.html under '+dist);
  if (!fs.existsSync(chrome)) throw Error('Missing Chrome executable, provide --chrome PATH');
  if (fs.existsSync(out) && fs.readdirSync(out).length) throw Error('Use a new or empty output directory: '+out);
  fs.mkdirSync(out,{recursive:true});
}

function plan(board) {
  let duration = 0;
  const timeline = board.shots.map((s,i)=>{
    const start = duration;
    if (!(s.seconds>0) || !Number.isFinite(s.seconds)) throw Error('Invalid duration for shot '+(i+1));
    duration += s.seconds;
    return {number:i+1,start:round(start),end:round(duration),seconds:s.seconds,title:s.title};
  });
  duration = round(duration);
  if (shots.some(n=>n>timeline.length) || at.some(n=>n>duration)) throw Error('Requested shot or time is outside this storyboard');
  const frames = [];
  function enqueue(sec,why) {
    const time = Math.round(100*sec)/100;
    if (frames.some(f=>f.time===time)) return;
    const row = timeline.findLast(s=>s.start<=time+.00001);
    frames.push({shot:row.number,time,why});
  }
  if (at.length) at.forEach(t=>enqueue(t,'at'));
  else for (const row of timeline) {
    if (shots.length && !shots.includes(row.number)) continue;
    const s = board.shots[row.number-1];
    const q = (f,name)=>enqueue(Math.min(row.end-.01,row.start+row.seconds*f),name);
    if (fractions.length) {
      fractions.forEach(f=>q(f,'p'+Math.round(f*1000)));
      continue;
    }
    for (const [f,reason] of s.inspections || []) {
      if (!(f>0 && f<1) || !/^[a-z-]+$/.test(reason)) throw Error('Invalid inspection marker');
      q(f,reason);
    }
    const text = [s.title,s.action,s.chapter,s.phase,s.kind,s.step,s.second?.title].join(' ');
    const cut = s.window || s.exposure!==undefined || /切开|切口|显露|分层|筋膜|分离肌|皮缘|牵开|incision|exposure|fascia|skin|approach|retract|closure/i.test(text);
    const active = /复位|牵引|对位|加压|置入|打入|植入|进钉|钻|测深|导针|克氏针|螺钉|锁定|拧|钢板|钢丝|固定针|连接杆|夹持|reduce|reduction|fixation|insert|implant|screw|drill|wire|plate|lock|nail|traction/i.test(text);
    if (cut) {
      const parts = s.second?.at>0 && s.second.at<s.seconds ? [0,s.second.at,s.seconds] : [0,s.seconds];
      for (let j=1;j<parts.length;j++) {
        const begin = row.start+parts[j-1], length = parts[j]-parts[j-1];
        const mark = parts.length===2 ? '' : j===1 ? 'a-' : 'b-';
        for (const [fraction,tag] of [[.035,'before'],[.5,'mid'],[.965,'after']]) {
          enqueue(begin+length*fraction,mark+tag);
        }
      }
    } else {
      q(.68,'key');
      if (active || id.startsWith('fx-')) q(.5,'mid');
      if (s.overview) {
        q(.045,'overview');
        q(.325,'trace');
        q(.90,'displacement');
      }
      if (s.stage==='final') q(.998,'final');
    }
    if (id==='tha') {
      const reference = {7:[20.98,22.21,24.36,24.54,25.22,26.09,26.29,27.37],8:[27.89,29.48,31.17],9:[31.69,33.12,35.28]};
      for (const t of reference[row.number] || []) if (t>=row.start && t<row.end) enqueue(t,'v3');
    }
  }
  return {duration,timeline,frames:frames.sort((a,b)=>a.time-b.time)};
}

// Count the post-render data-frame writes used by anatomy-stage. Collapse
// multiple writes in the same task (in particular final pause + redraw).
// The control's hundredth-second rounding only affects timeline bucketing.
function realTime(duration) {
  const get = id => document.getElementById(id);
  const canvas = get('movieCanvas'), time = get('movieTime'), play = get('playMovie');
  const speed = get('movieSpeed'), step = get('stepMovie');
  if (+speed.value!==1 || step.getAttribute('aria-pressed')==='true' || time.valueAsNumber!==0 || document.hidden) {
    throw Error('Expected visible player paused at 0 in continuous 1x mode');
  }
  return new Promise(resolve=>{
    const frames=[], visibility=[], changes=[];
    let writes=0, lastShot, timer;
    const start=performance.now();
    const now=()=>Math.round((performance.now()-start)*1000)/1000;
    const visible=()=>visibility.push({ms:now(),state:document.visibilityState});
    visible();
    document.addEventListener('visibilitychange',visible);
    function finish(reason) {
      observer.disconnect();
      clearTimeout(timer);
      document.removeEventListener('visibilitychange',visible);
      resolve({reason,elapsedMs:now(),frames,writes,visibility,changes,controlEnd:time.valueAsNumber,
        controlState:play.getAttribute('aria-label'),status:get('movieStatus').textContent,hidden:canvas.hidden});
    }
    const observer = new MutationObserver(records=>{
      const updates=records.filter(r=>r.target===canvas && r.attributeName==='data-frame').length;
      if (updates) {
        const ms=now(), shot=parseInt(get('shotCount').textContent,10);
        writes+=updates;
        frames.push([ms,time.valueAsNumber,shot,document.hidden?0:1,canvas.width,canvas.height]);
        if (lastShot!==shot) {
          changes.push({shot,ms,time:time.valueAsNumber,title:get('shotTitle').textContent});
          lastShot=shot;
        }
      }
      if (canvas.hidden) return finish('fallback');
      const label=play.getAttribute('aria-label');
      if (label==='重播') return finish('ended');
      if (label==='播放') return finish('interrupted');
    });
    observer.observe(canvas,{attributes:true,attributeFilter:['hidden','data-frame']});
    observer.observe(play,{attributes:true,attributeFilter:['aria-label']});
    timer=setTimeout(()=>finish('timeout'),Math.max(30000, (duration+45)*1000));
    play.click();
  });
}

function summarise(run,sequence,target) {
  const {frames,...summary}=run;
  const bucket=(rows,seconds)=>{
    const intervals=rows.slice(1).map((r,i)=>round(r[0]-rows[i][0]));
    return {frames:rows.length,seconds:round(seconds),fps:seconds ? round(rows.length/seconds) : null,
      maxGapMs:intervals.length ? Math.max(...intervals) : null};
  };
  const intervals=frames.map((r,i)=>({ms:round(r[0]-(frames[i-1]?.[0]||0)),endTime:r[1],shot:r[2]}));
  const sorted=intervals.map(g=>g.ms).sort((a,b)=>a-b);
  const fps = frames.length>1 ? round((frames.length-1)*1000/(frames.at(-1)[0]-frames[0][0])) : null;
  return {...summary,frameCount:frames.length,fps,target,metTarget:fps!=null && fps>=target,
    effectiveFps:round(frames.length*1000/run.elapsedMs),firstFrameMs:frames[0]?.[0]??null,
    maxGapMs:sorted.at(-1)??null,p95GapMs:sorted[Math.ceil(sorted.length*.95)-1]??null,
    gapsOver800ms:intervals.filter(g=>g.ms>800),hiddenFrames:frames.filter(r=>!r[3]).length,
    byShot:sequence.timeline.map(s=>({...s,...bucket(frames.filter(r=>r[2]===s.number),s.seconds)})),
    bySecond:Array.from({length:Math.ceil(run.elapsedMs/1000)},(_,i)=>({
      wallSecond:i,...bucket(frames.filter(r=>r[0]>=i*1000 && r[0]<(i+1)*1000),Math.min(1,run.elapsedMs/1000-i))
    }))};
}

function inspect() {
  const byId=id=>document.getElementById(id);
  const canvas=byId('movieCanvas'), panel=byId('procedure');
  const gl=canvas?.getContext('webgl2');
  const ext=gl?.getExtension('WEBGL_debug_renderer_info');
  return {
    visibility:document.visibilityState,visible:!!canvas?.getClientRects().length && !canvas.hidden && panel.open,
    gpu:gl?.getParameter(ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER) || null,
    glLost:gl?.isContextLost()??true, dimensions:[canvas?.clientWidth,canvas?.clientHeight,canvas?.width,canvas?.height],
    viewport:[innerWidth,innerHeight],dpr:devicePixelRatio,
    overflowPx:Math.max(0,document.documentElement.scrollWidth-innerWidth,panel.scrollWidth-panel.clientWidth),
    title:byId('movieTitle').textContent,shots:byId('movieSteps').querySelectorAll('button').length,
    max:+byId('movieTime').max,control:byId('playMovie').getAttribute('aria-label'),
    status:byId('movieStatus').textContent,frame:canvas?.dataset.frame || null
  };
}

function seekAndProbe(t) {
  const get=id=>document.getElementById(id);
  const track=get('movieTime'), canvas=get('movieCanvas');
  track.value=String(t);
  track.dispatchEvent(new Event('input',{bubbles:true}));
  // Sample in this same task before the default WebGL buffer is discarded.
  const probe=document.createElement('canvas');
  probe.width=96;
  probe.height=64;
  const ctx=probe.getContext('2d',{willReadFrequently:true});
  let probeError=null,opaque=0,contrast=0;
  try {
    ctx.drawImage(canvas,0,0,probe.width,probe.height);
    const pixels=ctx.getImageData(0,0,probe.width,probe.height).data;
    let lo=255,hi=0;
    for (let i=0;i<pixels.length;i+=4) if (pixels[i+3]>5) {
      const luma=(pixels[i]+pixels[i+1]*2+pixels[i+2])/4;
      opaque++;
      lo=Math.min(lo,luma);
      hi=Math.max(hi,luma);
    }
    contrast=Math.max(0,hi-lo);
  } catch (e) { probeError=e.message; }
  const panel=get('procedure');
  return {
    time:track.valueAsNumber,shot:parseInt(get('shotCount').textContent,10),
    title:get('shotTitle').textContent,frame:canvas.dataset.frame,caption:get('caption').textContent,
    tools:get('movieTools').textContent,note:get('shotMode').textContent,
    labels:[...get('movieLabels').querySelectorAll('text')].filter(el=>el.getAttribute('visibility')!=='hidden').map(el=>el.textContent),
    hidden:canvas.hidden || document.hidden,status:get('movieStatus').textContent,
    overflowPx:Math.max(0,document.documentElement.scrollWidth-innerWidth,panel.scrollWidth-panel.clientWidth),
    opaqueSamples:opaque,luminanceSpan:contrast,probeError
  };
}

async function resources(page) {
  const entries=await page.evaluate(()=>['navigation','resource'].flatMap(type=>performance.getEntriesByType(type)).map(r=>{
    const u=new URL(r.name);
    return {file:(u.origin===location.origin?'':u.origin)+u.pathname,type:r.initiatorType,
      reportedTransfer:r.transferSize,encoded:r.encodedBodySize,decoded:r.decodedBodySize,
      durationMs:Math.round(r.duration*100)/100};
  }));
  const sum=(items,key)=>items.reduce((total,r)=>total+(r[key]||0),0);
  const models=entries.filter(r=>/\.(?:glb(?:\.pack)?(?:\.gz)?|bin\.gz)$/.test(r.file));
  return {requests:entries.length,transferBytes:sum(entries,'reportedTransfer'),encodedBytes:sum(entries,'encoded'),
    modelCount:models.length,modelEncodedBytes:sum(models,'encoded'),zeroTransferCount:entries.filter(r=>!r.reportedTransfer).length,entries};
}

async function capture(browser,base,name) {
  const {width,height,target}=devices[name];
  const context=await browser.newContext({viewport:{width,height},deviceScaleFactor:1,
    isMobile:name==='mobile',hasTouch:name==='mobile',locale:'zh-CN',reducedMotion:'no-preference'});
  const page=await context.newPage();
  const report={view:name,width,height,errors:[],warnings:[],screenshots:[]};
  const fail=message=>report.errors.push(String(message).slice(0,800));
  const clean=url=>new URL(url).pathname;
  page.on('pageerror',e=>fail('pageerror '+e.message));
  page.on('console',m=>{
    if (m.type()==='error') fail('console '+m.text());
    if (m.type()==='warning' && report.warnings.length<30) report.warnings.push(m.text().slice(0,300));
  });
  page.on('requestfailed',r=>fail('request '+clean(r.url())+' '+r.failure()?.errorText));
  page.on('response',r=>{if (r.status()>=400) fail('HTTP '+r.status()+' '+clean(r.url()));});
  page.on('crash',()=>fail('Page crashed'));
  await context.route('**/api/session',r=>r.fulfill({json:{authenticated:false,user:null}}));
  await context.route('**/api/content',r=>r.fulfill({json:{version:1,revision:'fixture-v1',templateOverrides:{},cases:[]}}));
  const folder=path.join(out,name);
  fs.mkdirSync(folder,{recursive:true});
  try {
    await page.goto(base+'/anatomy?procedure='+id,{waitUntil:'domcontentloaded',timeout:45000});
    const url=await page.evaluate(key=>JSON.parse(document.getElementById('anatomyData').content.textContent).procedures[key]?.url,id);
    if (!url || new URL(url,base).origin!==base) throw Error('No locally built storyboard for '+id);
    const file=path.resolve(dist,'.'+new URL(url,base).pathname);
    if (!file.startsWith(dist+path.sep)) throw Error('Unexpected board path');
    const bytes=fs.readFileSync(file);
    const board=JSON.parse(bytes);
    const seq=plan(board);
    report.board={title:board.title,shots:seq.timeline.length,duration:seq.duration,url,
      bytes:bytes.length,sha256:createHash('sha256').update(bytes).digest('hex')};
    await page.waitForFunction(()=>{
      const c=document.getElementById('movieCanvas');
      return c?.dataset.frame || c?.hidden || /失败|不可用|错误/.test(document.getElementById('movieStatus')?.textContent);
    },null,{timeout:60000});
    await settle(page);
    report.initial=await page.evaluate(inspect);
    const state=report.initial;
    if (!state.visible || state.glLost || !state.frame || state.status) throw Error('WebGL stage unavailable: '+JSON.stringify(state));
    if (state.overflowPx>1 || state.shots!==seq.timeline.length || Math.abs(state.max-seq.duration)>.005) fail('Unexpected initial layout, duration or shot count');
    if (mode!=='shots') {
      console.log(name,'playing',seq.duration+'s',state.gpu);
      const run=await page.evaluate(realTime,seq.duration);
      report.playback=summarise(run,seq,target);
      save(name+'-frames.json',{columns:['ms','storySec','shot','visible','pixelWidth','pixelHeight'],frames:run.frames});
      const perf=report.playback;
      if (perf.reason!=='ended' || perf.hidden || perf.status || perf.hiddenFrames ||
          perf.visibility.some(v=>v.state!=='visible') || Math.abs(perf.controlEnd-seq.duration)>.011 ||
          perf.byShot.some(row=>!row.frames)) fail('Incomplete, hidden or fallback playback');
      if (!perf.metTarget) report.warnings.push('Measured update rate below target '+target);
      if (perf.gapsOver800ms.length) report.warnings.push('Intervals above 800 ms: '+perf.gapsOver800ms.length);
      console.log(name,'fps',perf.fps,'frames',perf.frameCount,'max gap ms',perf.maxGapMs,'result',perf.reason);
      save(name+'-fps.json',perf);
    }
    if (mode!=='fps') {
      console.log(name,'capturing',seq.frames.length,'JPEGs');
      for (const point of seq.frames) {
        const data=await page.evaluate(seekAndProbe,point.time);
        await settle(page);
        const basename=pad(point.shot)+'-'+point.time.toFixed(2).padStart(6,'0')+'-'+point.why+'.jpg';
        const options={type:'jpeg',quality,path:path.join(folder,basename),scale:'css'};
        if (args.stage) await page.locator('#movieStage').screenshot(options);
        else await page.screenshot(options);
        report.screenshots.push({...data,file:name+'/'+basename,expectedShot:point.shot,why:point.why});
        if (data.hidden || data.status || !data.frame || data.shot!==point.shot || Math.abs(data.time-point.time)>.011 ||
            data.overflowPx>1 || (!data.probeError && data.opaqueSamples===0)) fail('Check rendered keyframe '+basename);
        if (data.probeError || data.luminanceSpan<3) report.warnings.push('Inspect low-contrast or unreadable probe '+basename);
      }
    }
    report.final=await page.evaluate(inspect);
    if (!report.final.visible || report.final.glLost || report.final.status || report.final.overflowPx>1) fail('Unexpected final stage state');
  } catch(e) {
    fail(e.stack || e.message);
    await page.screenshot({type:'jpeg',quality,path:path.join(folder,'error.jpg'),timeout:5000}).catch(()=>{});
  } finally {
    report.resources=await resources(page).catch(()=>null);
    await context.close().catch(e=>fail(e.message));
  }
  report.ok=report.errors.length===0;
  save(name+'.json',report);
  console.log(name,report.ok?'OK':'ERROR',report.screenshots.length,'screenshots',report.errors.slice(0,3));
  return report;
}

async function main() {
  validate();
  const site=await serveSite(dist);
  const launch=['--enable-gpu','--use-angle=d3d11'].filter(flag=>process.platform==='win32' || !flag.includes('d3d11'));
  const report={id,mode,startedAt:new Date().toISOString(),launch,views:[],method:
    'Visible 1x playback. FPS = (post-render data-frame batches - 1) over first-to-last interval, not physical display FPS. Effective FPS includes startup. Per-shot bins use storyboard seconds. Per-second bins use wall time. Device scale factor 1, touch viewport is simulated. Resource Timing transfer includes response overhead. Zero may indicate cache or missing timing permission. Screenshots run separately.'};
  let browser;
  try {
    browser=await chromium.launch({headless:true,executablePath:chrome,args:launch});
    report.chrome=browser.version();
    for (const name of (view==='both'?['desktop','mobile']:[view])) {
      const record=await capture(browser,siteOrigin(site),name);
      const {view:device,ok,initial,board,playback,resources,errors,warnings,screenshots}=record;
      report.views.push({view:device,ok,board,gpu:initial?.gpu,overflowPx:initial?.overflowPx,
        screenshots:screenshots.length,fps:playback?.fps,effectiveFps:playback?.effectiveFps,frames:playback?.frameCount,
        maxGapMs:playback?.maxGapMs,over800ms:playback?.gapsOver800ms.length,metTarget:playback?.metTarget,
        modelBytes:resources?.modelEncodedBytes,transferBytes:resources?.transferBytes,errors,warnings});
    }
    report.ok=report.views.every(r=>r.ok);
    if (!report.ok) process.exitCode=1;
  } finally {
    report.endedAt=new Date().toISOString();
    await browser?.close().catch(()=>{});
    site.closeAllConnections();
    await new Promise(resolve=>site.close(resolve));
    save('summary.json',report);
    console.log(path.join(out,'summary.json'));
  }
}
main().catch(e=>{ console.error(e); process.exitCode=1; });

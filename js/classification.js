(()=>{
'use strict';
// 逐型详情和治疗资料按页面需要再加载（2026-11-20，优化方案 P1-3）：
// 科室页不需要；骨科目录页的卡片计数和搜索要用全部详情；单病种页只要所在部位的详情和治疗资料。
// 带内容摘要的网址写在 classification.html 的 <meta name="hajimi-lazy-script">，构建时与页面其他引用一起更新。
const DETAIL_FILES={
 'classification-detail-v2-upper.js':['proximal-humerus','distal-humerus','clavicle','distal-radius','scaphoid'],
 'classification-detail-v2-lower.js':['femoral-neck','intertrochanteric','distal-femur','tibial-plateau','tibial-shaft','pilon','patella'],
 'classification-detail-v2-pelvis-foot.js':['ankle','calcaneus','talus','pelvic-ring','acetabulum']
};
const TREATMENT_FILE='classification-treatment.js';
// 本脚本以 async 加载：一下载完就按地址开始下载需要的资料（不需要等目录资料和页面解析），
// 与 classification-data.js 并行；渲染仍等到 DOMContentLoaded（defer 的目录资料此时已执行）和资料都就绪。
const parts=location.pathname.replace(/\/+$/,'').split('/').filter(Boolean);
const department=parts[1],slug=parts[2];
const lazyUrls=Object.fromEntries([...document.querySelectorAll('meta[name="hajimi-lazy-script"]')].map(meta=>{const url=meta.getAttribute('content')||'';return [url.split('?')[0].slice(1),url];}));
const detailFile=id=>Object.keys(DETAIL_FILES).find(file=>DETAIL_FILES[file].includes(id));
const isAtlas=department==='guke'&&(slug==='upper-limb'||slug==='lower-limb');
const isDossier=department==='guke'&&!!detailFile(slug);
const needed=isAtlas?['classification-lower-atlas.js']:department!=='guke'?[]:!slug?Object.keys(DETAIL_FILES):isDossier?[detailFile(slug),TREATMENT_FILE,'classification-lower-atlas.js']:[];
const figureIndex=isDossier&&document.querySelector('meta[name="subtypes-'+slug+'"]')?.content;
async function readAtlasIndex(url){
 const response=await fetch(url,{credentials:'same-origin',mode:'same-origin',redirect:'error'});
 if(response.status!==200)throw new Error('Catalog unavailable');
 if(!url.endsWith('.json.gz'))return response.json();
 let bytes=new Uint8Array(await response.arrayBuffer());
 // A server may already have decoded the response via Content-Encoding.
 if(bytes[0]===31&&bytes[1]===139){
  const length=new DataView(bytes.buffer).getUint32(bytes.length-4,true);
  if(!length||length>2_000_000)throw new Error('Invalid catalog size');
  if(typeof DecompressionStream==='function'){
   const stream=new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
   bytes=new Uint8Array(await new Response(stream).arrayBuffer());
  }else{
   const path=document.querySelector('meta[name="atlas-inflate"]')?.content;
   if(!/^\/assets\/atlas-inflate-[a-f0-9]{12}\.js$/.test(path))throw new Error('Missing local decoder');
   const {gunzipSync}=await import(path);
   bytes=gunzipSync(bytes,{out:new Uint8Array(length)});
  }
  if(bytes.length!==length)throw new Error('Truncated catalog');
 }
 if(!bytes.length||bytes.length>2_000_000)throw new Error('Invalid catalog size');
 const hash=new Uint8Array(await crypto.subtle.digest('SHA-256',bytes));
 const key=Array.from(hash.subarray(0,6),b=>b.toString(16).padStart(2,'0')).join('');
 if(!url.endsWith('-'+key+'.json.gz'))throw new Error('Catalog digest mismatch');
 return JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));
}
const figuresReady=figureIndex?readAtlasIndex(figureIndex).catch(()=>null):null;
// 按顺序执行（async=false）；加载失败时照常显示已有内容，与原先 defer 脚本失败时的表现一致。
const loadScript=file=>new Promise(resolve=>{const script=document.createElement('script');script.src=lazyUrls[file]||'/'+file;script.async=false;script.onload=script.onerror=()=>resolve();document.head.appendChild(script);});
const loads=needed.map(loadScript);
// 不能只看 readyState：解析结束后、defer 脚本执行前它已是 interactive。目录资料已在就直接开始；
// 否则等 DOMContentLoaded（defer 脚本之后才触发），若它已错过则等 load；资料加载失败时 load 之后照常显示错误提示。
const domReady=new Promise(resolve=>{
 if(window.HAJIMI_CLASSIFICATION_DATA||document.readyState==='complete'){resolve();return;}
 document.addEventListener('DOMContentLoaded',resolve,{once:true});window.addEventListener('load',resolve,{once:true});
});
Promise.all([figuresReady,domReady,...loads]).then(([illustrations])=>main(illustrations));
function main(illustrations){
const data=window.HAJIMI_CLASSIFICATION_DATA;
const app=document.getElementById('classificationApp');
if(!data||!Array.isArray(data.entries)||!app){if(app)app.textContent='分型资料暂时无法加载。';return;}
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const areas=[...new Set(data.entries.map(x=>x.area))];
let extended={},treatments={};
const normalize=s=>String(s??'').normalize('NFKC').toLowerCase().replace(/\s+/g,'');
const groupSize=d=>extended[d.id]?.types?.length||d.types.length;
const disease=data.entries.find(x=>x.id===slug);
const crumbs=document.getElementById('classBreadcrumb');
const count=document.getElementById('classDiseaseCount');if(count)count.textContent=String(data.entries.length);
const link=(url,label)=>'<a target="_blank" rel="noopener noreferrer" href="'+esc(url)+'">'+esc(label)+' <span aria-hidden="true">↗</span></a>';
const root='<a href="/">首页</a><span>›</span><a href="/classification">疾病分型</a>';
function setCrumbs(extra){crumbs.innerHTML=root+extra;}
function departments(){
 setCrumbs('');
 app.innerHTML='<section class="class-section-head"><span>01 / DEPARTMENTS</span><h2>按科室浏览</h2><p>不同科室分别维护自己的疾病分型与治疗证据。骨科资料已经开始整理，其他科室保留独立位置。</p></section>'+
 '<div class="class-dept-grid">'+data.departments.map((d,i)=>d.ready?
 '<a class="class-dept-card is-ready" href="/classification/'+esc(d.id)+'"><span class="class-dept-index">0'+(i+1)+' · '+esc(d.id.toUpperCase())+'</span><div class="class-dept-symbol">'+esc(d.name.slice(0,1))+'</div><h3>'+esc(d.name)+'</h3><p>'+esc(d.description)+'</p><div class="class-dept-foot"><strong>'+data.entries.length+' 个首批病种</strong><span>进入科室 →</span></div></a>':
 '<article class="class-dept-card is-pending"><span class="class-dept-index">0'+(i+1)+' · '+esc(d.id.toUpperCase())+'</span><div class="class-dept-symbol">'+esc(d.name.slice(0,1))+'</div><h3>'+esc(d.name)+'</h3><p>'+esc(d.description)+'</p><div class="class-dept-foot"><span>独立分区 · 待建设</span></div></article>').join('')+'</div>'+
 '<div class="class-next"><strong>栏目结构</strong><span>疾病分型 → 选择科室 → 选择疾病 → 分型、影像来源、治疗判断与证据</span><a href="/classification/guke">进入骨科 →</a></div>';
}
function groupNav(){
 return '<nav class="class-side" aria-label="骨科疾病目录"><div class="class-side-head"><small>ORTHOPAEDICS / 17 DOSSIERS</small><strong>骨科分型目录</strong></div><a class="class-all-link" href="/classification/guke">← 全部骨科疾病</a>'+
 areas.map(a=>'<section><h3>'+esc(a)+'</h3>'+data.entries.filter(d=>d.area===a).map(d=>'<a class="'+(slug===d.id?'selected':'')+'" href="/classification/guke/'+esc(d.id)+'" '+(slug===d.id?'aria-current="page"':'')+'>'+esc(d.name)+'</a>').join('')+'</section>').join('')+'</nav>';
}
const atlasItems={'pelvic-ring':103,acetabulum:105,'femoral-neck':108,intertrochanteric:109,'distal-femur':112,patella:113,'tibial-plateau':115,'tibial-shaft':117,pilon:119,ankle:120,talus:125,calcaneus:132};
const upperItems={'proximal-humerus':63,'distal-humerus':59,clavicle:64,'distal-radius':45,scaphoid:33};
function linkAtlas(item,upper=false){
 const link=document.createElement('a');
 link.className=upper?'upper-entry':'lower-entry';
 link.href='/classification/guke/'+(upper?'upper':'lower')+'-limb'+(item?'?item='+item:'');
 link.textContent=item?'本病种教学图卡与分型对照 →':(upper?'上肢':'下肢')+'骨折图谱 · 分型、手术指征与新旧编码对照 →';
 const anchor=app.querySelector(item?'.class-detail-links':'.class-dept-title');
 if(anchor)anchor.after(link);
}
function cards(){
 setCrumbs('<span>›</span><span>骨科</span>');
 app.innerHTML='<div class="class-dept-title"><div><span>ORTHOPAEDICS</span><h2>骨科 · 分型与手术指征</h2><p>按解剖部位排列的17个首批骨折分型档案。已收录真实术前影像文献入口，未完成的亚型继续保留核实标记。</p></div><a href="/classification">切换科室 ↑</a></div>'+
 '<div class="class-layout">'+groupNav()+'<section class="class-main"><label class="class-search-label" for="diseaseFilter">搜索骨科疾病或分型</label><input id="diseaseFilter" class="class-filter" type="search" placeholder="例如：股骨颈 / Schatzker / AO/OTA / Pilon" autocomplete="off">'+
 '<div id="diseaseList">'+areas.map(a=>'<section class="class-area"><div class="class-area-heading"><h3>'+esc(a)+'</h3><span>'+data.entries.filter(d=>d.area===a).length+' 个病种</span></div><div class="class-disease-grid">'+data.entries.filter(d=>d.area===a).map(d=>'<a class="class-disease-card" href="/classification/guke/'+esc(d.id)+'"><small>'+esc(d.system)+'</small><h4>'+esc(d.name)+' <span>↗</span></h4><p>'+groupSize(d)+' 条分型／亚型 · '+d.figures.length+' 组文献图源</p><b>查看分型及指征 →</b></a>').join('')+'</div></section>').join('')+'</div><p id="filterEmpty" hidden>未找到匹配病种，请更换关键词。</p></section></div>';
 linkAtlas();
 linkAtlas(undefined,true);
 const field=document.getElementById('diseaseFilter');const sections=[...document.querySelectorAll('.class-area')];
 const searchIndex=data.entries.map(d=>normalize([d.name,d.system,d.area,...(extended[d.id]?.types||[]).flat()].join(' ')));
 const cardIndex=new Map([...document.querySelectorAll('.class-disease-card')].map(el=>[el,data.entries.findIndex(d=>el.getAttribute('href')==='/classification/guke/'+d.id)]));
 const run=()=>{let shown=0;const q=normalize(field.value.trim());for(const section of sections){let n=0;for(const el of section.querySelectorAll('.class-disease-card')){const visible=!q||searchIndex[cardIndex.get(el)].includes(q);el.hidden=!visible;n+=Number(visible);}section.hidden=n===0;shown+=n;}document.getElementById('filterEmpty').hidden=shown>0;};
 field.addEventListener('input',run);
 const q=new URLSearchParams(location.search).get('q');if(q){field.value=q;run();}
}
function mountPatellaAtlas(){
 const template=document.getElementById('patellaAtlas');
 if(!template)return;
 const fragment=template.content.cloneNode(true);
 const panel=fragment.querySelector('details');
 const picker=panel.querySelector('select');
 const [previous,next]=panel.querySelectorAll('button');
 const view=panel.querySelector('a');
 const picture=new Image(1400,2610);
 picture.decoding='async';
 const error=panel.querySelector('[role="status"]');
 const options=Array.from(picker.options);
 function show(index,updateUrl){
  const option=options[index];
  if(!option)return;
  picker.selectedIndex=index;
  previous.disabled=index===0;
  next.disabled=index===options.length-1;
  if(updateUrl)history.replaceState(history.state,'','#patella-'+option.dataset.card);
  if(picture.getAttribute('src')===option.dataset.src)return;
  error.hidden=true;
  picture.alt=option.parentElement.label+'，图 '+option.textContent+'，骨折形态与手术指征';
  view.href=option.dataset.src;
  picture.src=option.dataset.src;
  if(!picture.parentNode)view.append(picture);
 }
 picture.addEventListener('error',()=>{error.hidden=false;});
 picker.addEventListener('change',()=>show(picker.selectedIndex,true));
 previous.addEventListener('click',()=>show(picker.selectedIndex-1,true));
 next.addEventListener('click',()=>show(picker.selectedIndex+1,true));
 panel.addEventListener('toggle',()=>{
  if(panel.open)show(picker.selectedIndex,false);
 });
 function followCardLink(){
  const index=options.findIndex(o=>location.hash==='#patella-'+o.dataset.card);
  if(index<0&&location.hash!=='#patella-atlas')return;
  panel.open=true;
  show(index<0?0:index,false);
  panel.scrollIntoView({block:'start'});
 }
 app.querySelector('.class-detail-intro').after(fragment);
 window.addEventListener('hashchange',followCardLink);
 followCardLink();
}
function details(d){
 setCrumbs('<span>›</span><a href="/classification/guke">骨科</a><span>›</span><span>'+esc(d.name)+'</span>');
 const x=extended[d.id],tx=treatments[d.id];
 document.title=d.name+'分型与治疗要点｜哈基米工作站';
 const treatmentFor=code=>{
  const t=tx?.types?.[code];
  if(!t)return '<div class="class-treatment-missing">本型治疗要点尚待整理，请结合本病种总述与原始资料判断。</div>';
  return '<div class="class-type-treatment">'+[['保守条件与处理',t.conservative],['手术判断',t.operative],['可选方案',t.plan]].map(([title,body])=>'<div class="class-type-part"><strong>'+esc(title)+'</strong><p>'+esc(body)+'</p></div>').join('')+'<a class="class-type-citation" href="#class-treatment-sources">查看治疗资料与适用范围 ↓</a></div>';
 };
 const rows=x?.types?.length ? x.types.map((t,i)=>'<article id="type-'+(i+1)+'" class="class-type class-type-detailed" tabindex="-1"><div class="class-type-head"><span class="class-type-no">'+String(i+1).padStart(2,'0')+'</span><h4>'+esc(t[0])+'</h4><a class="class-type-permalink" href="#type-'+(i+1)+'" aria-label="定位到'+esc(t[0])+'">#</a></div><div class="class-type-part"><strong>定义：骨折线与形态</strong><p>'+esc(t[1])+'</p></div><div class="class-type-part"><strong>与相邻分型的关键区别</strong><p>'+esc(t[2])+'</p></div><div class="class-type-part"><strong>影像识别与检查要点</strong><p>'+esc(t[3])+'</p></div>'+treatmentFor(t[0])+'</article>').join('')
 : d.types.map((t,i)=>'<article class="class-type"><span class="class-type-no">'+String(i+1).padStart(2,'0')+'</span><h4>'+esc(t.code)+'</h4><p>'+esc(t.feature)+'</p></article>').join('');
 const clinicalGuide=x?'<div class="class-clinical-guide"><span>采用的分型标准</span><p>'+esc(x.standard)+'</p><span>逐片判读顺序</span><p>'+esc(x.guide)+'</p></div>':'';
 const distinctions=x?.compare?.length?'<div class="class-differentials"><h4>相邻分型快速鉴别</h4><ol>'+x.compare.map(c=>'<li>'+esc(c)+'</li>').join('')+'</ol></div>':'';
 const morphologySources=x?.sources?.length?'<div class="class-classification-refs"><h4>分型标准与影像判读原始资料</h4>'+x.sources.map(src=>'<div>'+link(src[1],src[0])+'</div>').join('')+'</div>':'';
 const typeNavigation=x?.types?.length?'<nav class="class-type-navigation" aria-label="本病种分型定位"><strong>快速定位分型</strong><div>'+x.types.map((t,i)=>'<a href="#type-'+(i+1)+'">'+esc(t[0])+'</a>').join('')+'</div></nav>':'';
 const comparison=x?.types?.length?'<details class="class-comparison"><summary>打开分型对照表（'+x.types.length+' 条）</summary><div class="class-table-scroll" role="region" aria-label="分型对照表，可横向滚动" tabindex="0"><table><caption>'+esc(d.name)+'：形态与区别对照</caption><thead><tr><th scope="col">分型</th><th scope="col">定义与形态</th><th scope="col">区别</th></tr></thead><tbody>'+x.types.map((t,i)=>'<tr><th scope="row"><a href="#type-'+(i+1)+'">'+esc(t[0])+'</a></th><td>'+esc(t[1])+'</td><td>'+esc(t[2])+'</td></tr>').join('')+'</tbody></table></div></details>':'';
 const treatmentSources=tx?'<div id="class-treatment-sources" class="class-treatment-sources"><h4>逐型治疗资料与适用范围</h4><p><strong>资料层级：</strong>逐型内容为结合分型形态、指南与AO技术参考的临床整理；共享治疗原则并不表示每个亚型均有独立指南推荐。具体术式属于可选方案。</p><p><strong>适用范围：</strong>'+esc(tx.scope)+'</p><p><strong>随访与康复：</strong>'+esc(tx.followUp)+'</p><div>'+tx.sources.map(src=>'<p>'+link(src[1],src[0])+'</p>').join('')+'</div><small>本次资料核查：'+esc(tx.updated)+' · 完整影像图示与部分官方细码继续待补充</small></div>':'';

 const figures=d.figures.map((f,i)=>'<article class="class-figure"><div class="class-figure-icon" aria-hidden="true">DR<span>→</span></div><div><span class="class-figure-meta">外部医学文献图源 '+String(i+1).padStart(2,'0')+'</span><h4>'+esc(f.fig)+'</h4><p>'+esc(f.match)+'</p><p class="class-figure-status">'+esc(f.status)+'</p>'+link(f.url,'打开原始文献与Figure')+'</div></article>').join('');
 const refs=Array.isArray(d.evidence)&&d.evidence.length?d.evidence.map((e,i)=>'<article class="class-evidence"><span class="class-ev-num">依据 '+String(i+1).padStart(2,'0')+'</span><h4>'+esc(e.name)+'</h4><p>'+esc(e.claim)+'</p><div class="class-evidence-scope"><b>适用与限制：</b>'+esc(e.scope)+'</div><span class="class-evidence-grade">'+esc(e.level)+'</span><div>'+link(e.url,'查阅原始指南／综述')+'</div></article>').join(''):'<div class="class-pending"><strong>逐条指南依据尚待审核</strong><p>现有内容为文献图源整理与临床决策要点，不把分型综述误当成正式手术指征指南。本病种尚未核准逐亚型的推荐级别与强制阈值。</p></div>';
 const recordLink=document.documentElement?.hasAttribute('data-record-templates-paused')?'':'<a href="/bl/guke/'+encodeURIComponent(d.name)+'">查找对应病历模板 →</a>';
 app.innerHTML='<div class="class-dept-title"><div><span>ORTHOPAEDICS / '+esc(d.area)+'</span><h2>'+esc(d.name)+'</h2><p>'+esc(d.system)+' · 逐型定义、影像与治疗要点</p></div><a href="/classification/guke">返回骨科列表 ↑</a></div>'+
 '<div class="class-layout">'+groupNav()+'<article class="class-main class-detail"><section class="class-detail-intro"><span class="class-dossier-kicker">DISEASE CLASSIFICATION</span><h3>'+esc(d.name)+'</h3><p>现有主要分型：'+esc(d.system)+'</p><div class="class-detail-links"><a href="#class-types">分型特点</a><a href="#class-images">真实影像来源</a><a href="#class-indications">治疗与手术指征</a><a href="#class-sources">证据依据</a></div></section>'+
 '<section id="class-types" class="class-content-section"><div class="class-section-label">01 / CLASSIFICATION</div><h3>详细分型与相邻类型的鉴别</h3><p class="class-section-sub">每型依次列出定义、影像识别、区别及治疗考虑。AO/OTA相关条目注明2018版本；部分亚型按组汇总，完整细码和逐型图示仍待补充。</p>'+clinicalGuide+typeNavigation+comparison+'<div class="class-type-grid '+(x?'class-type-grid-detailed':'')+'">'+rows+'</div>'+distinctions+morphologySources+'</section>'+
 '<section id="class-images" class="class-content-section"><div class="class-section-label">02 / SOURCE RADIOGRAPHS</div><h3>真实术前影像资料</h3><p class="class-section-sub">适合影像检查：'+esc(d.imaging)+'。下列均为原文链接；本页不擅自转载患者影像。打开原图时须注意图注中哪些是术前DR、哪些是CT或术后片。</p><div class="class-figure-list">'+figures+'</div></section>'+
 '<section id="class-indications" class="class-content-section"><div class="class-section-label">03 / TREATMENT DECISIONS</div><h3>保守治疗与手术指征</h3><div class="class-decision"><span>本病种总体判断（逐型要点见各分型卡片）</span><p>'+esc(d.decision)+'</p></div><p class="class-asterisk">分型标签只是治疗决策的一部分。必须结合影像的实际移位/稳定性、患者年龄、合并伤、软组织条件、功能需要和麻醉风险。</p>'+treatmentSources+'</section>'+
 '<section id="class-sources" class="class-content-section"><div class="class-section-label">04 / EVIDENCE</div><h3>手术指征对应依据</h3>'+refs+'</section>'+
 '<div class="class-more">'+recordLink+'<a href="/classification/guke">骨科所有病种 →</a></div></article></div>';
 if(d.id==='patella')mountPatellaAtlas();
 if(atlasItems[d.id])linkAtlas(atlasItems[d.id]);
 if(upperItems[d.id])linkAtlas(upperItems[d.id],true);
 if(illustrations&&window.mountSubtypeFigures){
  window.mountSubtypeFigures(app,illustrations,d.name);
 }else if(isDossier){
  const note=document.createElement('p');
  note.className='class-section-sub';
  note.textContent='配图暂时无法加载，可继续阅读分型，或从页首进入图谱。';
  app.querySelector('.class-type-grid').before(note);
 }
 const jump=hash=>{
  if(!/^#type-\d+$/.test(hash))return;
  const target=document.getElementById(hash.slice(1));
  if(target){target.focus({preventScroll:true});target.scrollIntoView({block:'start'});}
 };
 app.addEventListener('click',event=>{const a=event.target.closest('a[href^="#type-"]');if(a)jump(a.getAttribute('href'));});
 window.addEventListener('hashchange',()=>jump(location.hash));
 if(location.hash)requestAnimationFrame(()=>jump(location.hash));
}
function render(){
 extended=window.HAJIMI_CLASSIFICATION_DETAILS||{};
 treatments=window.HAJIMI_CLASSIFICATION_TREATMENTS||{};
if(isAtlas){
 const upper=slug==='upper-limb';
 setCrumbs('<span>›</span><a href="/classification/guke">骨科</a><span>›</span><span>'+(upper?'上肢':'下肢')+'骨折图谱</span>');
 if(window.mountLimbAtlas)window.mountLimbAtlas(app,upper?'upper':'lower',readAtlasIndex);
 else app.textContent='图谱脚本暂未加载，请刷新重试。';
}
else if(!department)departments();
else if(department==='guke'){if(!slug)cards();else if(disease)details(disease);else{setCrumbs('<span>›</span><a href="/classification/guke">骨科</a>');app.innerHTML='<section class="class-error"><h2>未找到对应的疾病分型</h2><p>请回到骨科目录选择现有病种。</p><a href="/classification/guke">返回骨科</a></section>';}}
else{const dept=data.departments.find(x=>x.id===department);setCrumbs('<span>›</span><span>'+esc(dept?.name||'其他科室')+'</span>');app.innerHTML='<section class="class-error"><h2>'+esc(dept?.name||'该科室')+'分型资料待建设</h2><p>科室分区已预留，当前暂无经过整理和审核的资料，不显示骨科内容。</p><a href="/classification">返回科室目录 →</a></section>';}
}
render();
}
})();

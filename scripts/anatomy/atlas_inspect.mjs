// Local-only evidence browser, using the original anatomy renderer and its palette.
const $ = id => document.getElementById(id);
const el = (tag, text, css) => {
  const node = document.createElement(tag);
  if (text != null) node.textContent = text;
  if (css) node.className = css;
  return node;
};
const press = (b, yes) => b.setAttribute('aria-pressed', String(yes));
const btn = (name, callback, css) => {
  const b = el('button',name,css);
  b.onclick = callback;
  return b;
};
const fmt = n => n.toLocaleString('zh-CN');
const mm = n => n === 0 ? '0' : n < .01 ? n.toFixed(6) : n.toFixed(3);
const weight = n => n < 1048576 ? Math.ceil(n / 1024) + ' KiB' : (n / 1048576).toFixed(2) + ' MiB';
const version = key => key.startsWith('BP43-') ? '4.3' : key.startsWith('BP3-') ? '3.0' : '4.0';
const code = id => id.replace(/^TRY-/,'');
const colors = {bone:0xeed9b9, muscle:0xb85140, tendon:0x9ab8d4, fascia:0x7ca8d6, membrane:0xcb908b,
  vein:0x3367d6, vessel:0xeb343f, nerve:0xffe04e, ligament:0x9882bc, cartilage:0x83d1e3, skin:0x71b8b2,
  dental:0xf5e6ce, soft:0xc48677, organ:0xbb6962};
const tissue = {bone:'骨骼', muscle:'肌肉', vessel:'动脉', vein:'静脉', nerve:'神经', tendon:'肌腱',
  fascia:'筋膜', membrane:'膜', ligament:'韧带', cartilage:'软骨', skin:'体表', dental:'牙', soft:'软组织', organ:'脏器'};
const modes = {display:'既有展示', source:'原始面', trial:'本轮候选', primary:'补充分段', other:'对照分段'};
const cases = new Map(), entries = [], groups = new Map(), byId = new Map(), refParts = new Map();
const base = new Map(), variants = new Map(), refPacks = new Map();
const type = p => p.vein ? 'vein' : p.layer;
const color = (_, id) => byId.get(id)?.color || colors[type(byId.get(id))] || 0x91a5a6;
function swatch(hex) {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns,'svg');
  svg.setAttribute('class','dot');
  svg.setAttribute('viewBox','0 0 12 12');
  svg.setAttribute('aria-hidden','true');
  const circle = document.createElementNS(ns,'circle');
  for (const [k,v] of Object.entries({cx:6,cy:6,r:5.2,fill:'#'+hex.toString(16).padStart(6,'0'),stroke:'#20382e2e'})) circle.setAttribute(k,v);
  svg.append(circle);
  return svg;
}

let viewer, tab, active, choice, view, context, pending, ids = [], selected, solo = false, oriented;
let hidden = new Set(), opacity = new Map(), results = [], points, localized = null, ready = false;
let listButtons = new Map(), ticket = 0;
const isSmall = () => matchMedia('(max-width:980px)').matches;
const info = k => refParts.get(k) || byId.get(k);
const zh = k => info(k).zh;
async function get(url) {
  const r = await fetch(url);
  if (!r.ok) throw Error('目录读取失败');
  return r.json();
}
async function verified(url, sha, length, signal) {
  const response = await fetch(url,{signal});
  if (!response.ok) throw Error('模型文件不可用');
  const buffer = await response.arrayBuffer();
  const sum = new Uint8Array(await crypto.subtle.digest('SHA-256',buffer));
  const value = Array.from(sum, b => b.toString(16).padStart(2,'0')).join('');
  if (value !== sha || buffer.byteLength !== length) throw Error('模型摘要或长度不符');
  signal.throwIfAborted();
  return buffer;
}
function asset(meta, parts, layer, original = false) {
  const sha = original ? meta.sha256 : meta.gzipSha256, bytes = original ? meta.bytes : meta.gzipBytes;
  const url = original ? '/api/anatomy-model?sha=' + sha : '/inspection/' + meta.asset;
  return {parts, layer, url, bytes, glbBytes:meta.glbBytes, packed:original && meta.packed,
    locality:original && meta.locality, read:signal => verified(url,sha,bytes,signal)};
}
function indexPacks(data, catalog) {
  for (const part of catalog.parts) byId.set(part.id,part);
  for (const pack of catalog.packs) {
    const ref = asset(pack,pack.parts,pack.layer,true);
    for (const id of pack.parts) {
      for (const kind of pack.version === 'shared' ? ['source','display'] : [pack.version]) base.set(kind + id,ref);
    }
  }
  for (const variant of data.variants) for (const m of variant.trial.models) {
    variants.set(m.id,asset(m,[m.node],m.layer));
    byId.set(m.node,{...byId.get(m.id), id:m.node, change:m});
  }
  const conflicts = new Map(data.ref.network.sides.filter(r=>r.projection==='opposite').map(p=>[p.node,p]));
  for (const m of data.ref.models) {
    const layer = ['artery','vein'].includes(m.layer) ? 'vessel' : m.layer;
    const pack = asset(m,m.objects.map(o => o.id),layer);
    refParts.set(m.id,m);
    for (const [i,o] of m.objects.entries()) {
      refPacks.set(o.id,pack);
      const conflict = conflicts.get(o.id);
      byId.set(o.id,{...o, ref:m, conflict, layer, vein:m.layer === 'vein', en:m.en,
        zh:conflict ? '侧别冲突 · '+o.id.replace('BP43-','') : m.zh + (m.objects.length > 1 ? ' · ' + (o.isolated ? '孤片 ' : '分量 ') + (i+1) : ''),
        bounds:o.bounds.map(v => v.map(x => x/1000))});
    }
  }
}

function add(tab,group,key,title,summary,parts,more = {}) {
  if (cases.has(key) || !parts.length || parts.some(k => !info(k) || version(k) !== version(parts[0]))) {
    throw Error('分组版本不符 ' + key);
  }
  const terms = parts.flatMap(k => {const p = info(k);return [k,p.zh,p.en,p.fma,p.memberFMA,p.representation,p.aliases,p.rep,p.sameGeometry?.id,p.sameGeometry?.en,...(p.elements || [])]});
  const row = {tab, group, key, title, summary, parts, release:version(parts[0]), ...more};
  row.terms = [title,summary,...terms].join(' ').toLowerCase();
  cases.set(key,row);
  entries.push(row);
  if (!groups.has(tab)) groups.set(tab,new Set());
  groups.get(tab).add(group);
}
function pair(tab,group,prefix,x,kind,summary,more = {}) {
  add(tab,group,prefix + '-' + x.a + '-' + x.b,zh(x.a) + ' · ' + zh(x.b),summary,[x.a,x.b],
    {kind, record:x, note:x.note || x.label, ...more});
}
function indexCases(data,catalog) {
  for (const r of data.scenes) add('source','区域图谱',r.id,r.zh,
    r.region + ' · ' + r.parts.length + ' 个源段' + (r.other ? ' · 可对照' : ''),r.parts,{...r,kind:'region'});
  for (const x of data.ref.edges) {
    const context = data.ref.network.neighbours.find(t=>t.a===x.a && t.b===x.b);
    const shared = context?.shared || [];
    const other = shared.length ? [context.first,context.last,...shared.map(v=>v.node)] : null;
    pair('source',x.hits ? '补充版表面交会' : '补充版间距','edge',x,'gap',
      x.group + ' · ' + (x.hits ? fmt(x.hits)+' 对三角面' : mm(x.distance)+' mm')+(other?' · 可看邻段':''),
      {context,other});
  }
  for (const x of data.ref.network.intervals) {
    const group = x.collection ? '集合内分量' : '单个源文件内分量';
    const nodes = [...new Set(x.adjacent.map(h=>h.node))];
    const other = nodes.length ? [x.a,x.b,...nodes] : null;
    const order = k => k.split('-').at(-1);
    const title = zh(x.parent)+' · 分量 '+ order(x.a) +' 与 '+order(x.b);
    const summary = x.hits ? fmt(x.hits)+' 对相交面' : mm(x.distance)+' mm';
    pair('source',group,'inside',x,'interval',summary + (other?' · 可看邻段':''),{title,other});
  }
  for (const {target,report,anchors,context:detail,vessels} of data.variants) {
    for (const x of report.repairs) pair('repair','已分离的结构对','fix',x,'fix',
      target+' · '+x.category+' · '+fmt(x.baseline)+' → 0 对三角面');
    const vesselGroup = {reduced:'局部分离 · 其余仍相交',contact:'血管原接触',protected:'血管间距保护',near:'血管其他近邻'};
    for (const x of vessels) if (x.mode !== 'separated') {
      const values = x.mode==='contact' || x.mode==='reduced' ? fmt(x.beforeHits)+' → '+fmt(x.hits)+' 对三角面' :
        x.baseline.toFixed(6)+' → '+x.distance.toFixed(6)+' mm';
      const display = x.mode==='reduced' ? {...x,points:x.local.points,distance:x.local.distance} : x;
      pair('repair',vesselGroup[x.mode],'vessel',display,'vessel',vesselGroup[x.mode]+' · '+values);
    }
    for (const x of anchors.routes || []) pair('source',x.hits ? '4.0 主干交会' : '4.0 主干间距','route',x,'gap',
      '4.0 · ' + (x.hits ? fmt(x.hits)+' 对三角面' : mm(x.distance)+' mm'));
    for (const x of anchors.tendons || []) pair('anchor',x.type,'tendon',x,'tendon',x.type+' · '+x.label);
    for (const x of anchors.nearby) pair('anchor',x.distance < x.baseline-.0001 ? '近接距离缩小' : '专项外近接待核','near',x,'near',
      target+' · '+mm(x.baseline)+' → '+mm(x.distance)+' mm');
    for (const g of detail.comparisons) {
      const [direct,heads,partner] = g.measures;
      add('anchor','同侧两头对照','heads-'+g.subject+'-'+g.bone,g.group,
        zh(direct.a)+' · '+mm(direct.distance)+' mm',[g.subject,g.companion,g.bone],
        {kind:'heads',record:direct,heads,partner,note:g.note,url:g.url});
    }
    for (const x of anchors.targets) {
      const matches = t=>t.a===x.a && t.b===x.b;
      const origin = detail.provenance.find(matches);
      const small = detail.islands.rows.find(matches);
      const c = detail.comparisons.find(t=>t.subject===x.a && t.bone===x.b);
      const suffix = origin?.largestSource ? ' · 原点位于孤片' : c ? ' · 可对照另一头' : '';
      pair('anchor',x.distance > 2 ? '专项超过 2 mm' : '专项 2 mm 内','target',x,'target',
        target+' · '+mm(x.distance)+' mm · '+x.label+suffix,{origin,small,comparison:c});
    }
    for (const x of report.pairs) if (x.hits) pair('cross',target+' · '+x.category,'open',x,'cross',
      target+' · '+x.category+' · '+fmt(x.hits)+' 对三角面');
  }
  for (const x of data.ref.network.pairs) {
    const label = '4.3 '+(x.cohort === 'primary' ? '参考' : '对照')+' · '+x.category;
    pair('cross',label,'network-'+x.cohort,x,'cross',label+' · '+fmt(x.hits)+' 对三角面');
  }
  for (const m of data.ref.models) {
    for (const o of m.objects.filter(o=>o.isolated)) {
      const conflict = info(o.id).conflict;
      const note = conflict ?
        '来源标为“'+m.zh+'”，该分量完全在对侧，未计入任一侧的组合或路径。'+
        '\n坐标 x 范围 '+conflict.minX+' 至 '+conflict.maxX+' mm。'+
        conflict.sameFile.map(t=>'\n距同文件的'+zh(t.b)+' '+mm(t.distance)+' mm。').join('')+
        conflict.otherFiles.map(t=>'\n与'+zh(t.b)+'有 '+fmt(t.hits)+' 对相交面，不能据此归属。').join('') :
        '单独显示的来源孤片，不计入主分量的邻近测量。';
      add('source','单列孤片','held-'+o.id,zh(o.id),o.id+' · '+fmt(o.faces)+' 面',[o.id],{kind:'piece',note});
    }
    if (m.mode === 'uncertain') add('source','侧别待核','side-'+m.id,m.zh,m.element+' · '+m.fma,[m.id],
      {kind:'piece',note:'名称未标明侧别，未放入任何一侧的路径。'});
  }
  for (const p of [...catalog.parts,...data.ref.models]) {
    const tag = version(p.id);
    add('find',tag+' · '+(tissue[p.vein ? 'vein' : p.layer] || (p.layer === 'artery' ? '动脉' : p.layer)),
      'part-'+p.id,p.zh,tag+' · '+p.id+' · '+p.en,[p.id],{kind:'single',note:p.note || p.reviewNote});
  }
}

function changeTab(target, group) {
  tab = target;
  for (const b of $('tabs').children) press(b,b.dataset.tab === tab);
  const list = [...groups.get(tab)];
  const opts = list.map(key=>new Option(key+'  ·  '+entries.filter(e=>e.tab===tab && e.group===key).length,key));
  $('group').replaceChildren(new Option('全部分组',''),...opts);
  $('group').value = group ?? (tab === 'source' ? '区域图谱' : '');
  $('search').value = '';
  filter();
}

function filter() {
  const query = $('search').value.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const group = $('group').value;
  results = entries.filter(r => r.tab===tab && (!group || group===r.group) && query.every(q=>r.terms.includes(q)));
  $('count').textContent = fmt(results.length)+' 项';
  $('list').replaceChildren();
  listButtons = new Map();
  for (const r of results) {
    const b = btn(null,()=>{openRail(false); choose(r)},'item');
    b.append(el('strong',r.title),el('small',r.summary));
    b.dataset.case = r.key;
    listButtons.set(r.key,b);
    $('list').append(b);
  }
  if (!results.length) {
    $('list').append(el('p','本组没有匹配项。可切换分组或到“结构”查找。','empty'));
    if (query.length) $('list').append(btn('在全部结构中查找',()=>{
      changeTab('find'); $('search').value = query.join(' '); filter();
    }));
  }
  $('list').scrollTop = 0;
  syncList(false);
}
function syncList(reveal = true) {
  const position = results.indexOf(active);
  for (const node of $('list').querySelectorAll('[aria-current]')) node.removeAttribute('aria-current');
  if (position >= 0) {
    const b = listButtons.get(active.key);
    b.setAttribute('aria-current','true');
    if (reveal) b.scrollIntoView({block:'nearest'});
  }
  $('counter').textContent = (position >= 0 ? position + 1 : '–')+' / '+fmt(results.length);
  $('prev').disabled = position <= 0;
  $('next').disabled = position >= results.length-1;
}
function step(delta) {
  const r = results[results.indexOf(active)+delta];
  if (r) choose(r);
}
function openRail(open) {
  $('rail').classList.toggle('open',open);
  $('veil').hidden = !open;
  for (const region of document.querySelectorAll('header,.workspace,#detail,.skip-link')) region.inert = open;
  $('directory').setAttribute('aria-expanded',String(open));
  if (open) {
    $('group').focus({preventScroll:true});
    syncList();
  }
}
function renderIds(parts, mode) {
  return parts.flatMap(k => refParts.has(k) ?
    refParts.get(k).objects.filter(o=>!o.isolated).map(o=>o.id) :
    mode==='trial' && variants.has(k) ? ['TRY-'+k] : [k]);
}
function frame(nodes) {
  const bounds = nodes.flatMap(k=>byId.get(k).bounds);
  const lo = [0,1,2].map(i=>Math.min(...bounds.map(x=>x[i])));
  const hi = [0,1,2].map(i=>Math.max(...bounds.map(x=>x[i])));
  const [x,y,z] = lo.map((n,i)=>hi[i]-n);
  return {center:lo.map((n,i)=>(n+hi[i])/2),width:Math.max(.003,Math.hypot(x,z)*1.08),height:Math.max(.003,y*1.08)};
}
function assetFor(id) {
  if (id.startsWith('TRY-')) return variants.get(code(id));
  if (refPacks.has(id)) return refPacks.get(id);
  return base.get((choice==='source'?'source':'display')+id);
}
function measurement(r) {
  if (r.kind==='heads' && choice!=='direct') return r[choice];
  if (choice==='source' && r.origin) return r.origin.raw;
  return r.record;
}
function getModes(r) {
  if (r.kind==='heads') return ['direct','heads','partner'];
  if (r.release==='4.3') return r.other ? ['primary','other'] : ['primary'];
  return r.parts.some(k=>variants.has(k)) ? ['source','display','trial'] : ['source','display'];
}
function switchVersion(mode) {
  if (choice !== mode) choose(active,mode,true);
}
function fault(err) {
  console.error(err);
  $('busy').textContent = '未能加载这组模型。请确认复核包完整、浏览器已启用 WebGL 2，然后重试。\n'+err.message;
  $('busy').classList.add('fault');
  $('busy').hidden = false;
  $('stage').dataset.state = 'error';
}
async function choose(r, mode, keep = false) {
  if (!r) return;
  const pass = ++ticket;
  const refocus = keep && localized && r.kind==='heads';
  pending?.abort();
  pending = new AbortController();
  const signal = pending.signal;
  const kinds = getModes(r);
  active = r;
  choice = kinds.includes(mode) ? mode : kinds.includes('trial') ? 'trial' : kinds.includes('display') ? 'display' : kinds[0];
  const parts = choice === 'other' ? r.other : r.parts;
  ids = renderIds(parts,choice);
  if (!keep) {
    hidden.clear(); opacity.clear(); selected = undefined; solo = false; localized = null;
    context = frame(renderIds([...r.parts,...(r.other || [])],'display'));
    for (const k of [...r.parts,...(r.other || [])]) {
      for (const id of renderIds([k],'display')) {
        if (byId.get(id).layer === 'bone' && r.kind==='region') opacity.set(id,r.bone ?? 34);
      }
    }
    if (isSmall()) window.scrollTo(0,0);
  } else if (selected && !ids.map(code).includes(selected)) {
    selected = undefined;
    solo = false;
  }
  ready = false;
  $('busy').classList.remove('fault');
  $('busy').textContent = '正在校验模型…';
  $('busy').hidden = false;
  $('stage').dataset.state = 'loading';
  $('title').textContent = r.title;
  $('release').textContent = 'BodyParts3D '+r.release+'  /  '+(r.release==='4.3'?'独立参考':r.release==='4.0'?'主版':'独立对照');
  $('versions').replaceChildren();
  if (kinds.length > 1) for (const k of kinds) {
    const label = r.kind==='heads' ? ({direct:zh(r.record.a).slice(-2)+'到骨',heads:'两头之间',partner:zh(r.partner.a).slice(-2)+'到骨'})[k] :
      r.other && r.kind==='interval' ? k==='other' ? '加入邻段' : '源文件分量' :
      r.context && r.other ? k==='other' ? '加入邻段' : '两端源段' : modes[k];
    const b = btn(label,()=>switchVersion(k)); b.dataset.mode=k;
    press(b,k===choice); $('versions').append(b);
  }
  if (keep && r.other && !ids.some(id=>!hidden.has(code(id)))) hidden.clear();
  $('model').setAttribute('aria-label',r.title+'，可旋转、缩放、点选');
  syncList();
  describe();
  try {
    const packs = [...new Set(ids.map(assetFor))];
    if (!packs.length || packs.includes(undefined)) throw Error('缺少模型索引');
    const set = {regional:true, ...context, packs, ids:new Set(ids)};
    if (localized) Object.assign(set,{width:localized.width,height:localized.height});
    const layers = [...new Set(ids.map(k=>byId.get(k).layer))];
    const start = performance.now();
    await viewer.show(set,layers,signal,false,false);
    if (pass !== ticket) return;
    view = set;
    ready = true;
    if (!keep) orient(r.orientation || 'front');
    if (refocus) locate();
    refresh();
    const bytes = packs.reduce((n,p)=>n+p.bytes,0);
    $('stamp').textContent = packs.length+' 包 · '+weight(bytes);
    const url = new URL(location.href);
    url.searchParams.set('item',r.key);
    url.searchParams.set('mode',choice);
    history.replaceState(null,'',url);
    requestAnimationFrame(()=>requestAnimationFrame(()=>{
      if (ticket!==pass) return;
      $('busy').hidden = true;
      Object.assign($('stage').dataset,{state:'ready',item:r.key,mode:choice,shown:String(ids.length),
        packs:String(packs.length),bytes:String(bytes),ms:String(Math.round(performance.now()-start))});
    }));
  } catch (e) {
    if (!signal.aborted) fault(e);
  }
}

function orient(direction) {
  if (!ready) return;
  localized = null;
  Object.assign(view,context);
  oriented = direction;
  const isRight = ids.some(id => byId.get(id).side==='right' || zh(id).startsWith('右'));
  viewer.orient(direction,isRight?'right':'left',undefined,context);
  for (const b of $('directions').children) press(b, b.dataset.dir===direction);
}
function locate() {
  if (!ready || !points?.length) return;
  const x = measurement(active);
  // Frame both measured locations once. A version swap must not change
  // the view, even if the previous measurement was a single intersection.
  const pair = active.origin ?
    [...active.origin.raw.points,...active.record.points,...(active.record.beforePoints || [])] :
    [...x.points,...(x.beforePoints || (x.beforePoint ? [x.beforePoint] : []))];
  const center = [0,1,2].map(i=>pair.reduce((n,p)=>n+p[i],0)/(1000*pair.length));
  const radius = Math.max(...pair.map(p=>Math.hypot(...p.map((mm,i)=>mm/1000-center[i]))));
  const minimum = active.kind==='heads' ? (choice==='heads' ? .135 : .078) : .018;
  const size = Math.min(Math.max(minimum,radius*3.25),Math.max(context.width,context.height));
  localized = {center,width:size,height:size};
  Object.assign(view,{width:size,height:size});
  viewer.orient('free',undefined,undefined,localized);
  $('showMarks').checked = true;
}
function describe() {
  const r = active, x = measurement(r);
  $('units').textContent = r.kind==='region' || !x ? '' : '单位 mm';
  $('measures').replaceChildren();
  const fact = (label,value)=>{
    const box = el('div'); box.append(el('dt',label),el('dd',value)); $('measures').append(box);
  };
  let note = r.note || '';
  points = x?.points;
  if (r.kind==='region') {
    const pieces = (choice==='other'?r.other:r.parts);
    fact('来源文件',pieces.length);fact('可见分量',ids.length);
  } else if (r.kind==='fix') {
    fact('既有相交面片对',fmt(x.baseline));fact('候选相交面片对',fmt(x.hits));
    fact('候选面间距',mm(x.distance));
    const move = byId.get('TRY-'+x.subject)?.change?.routeShiftMm;
    if (move) fact('最大位移',mm(move));
    else if (x.overlapMm3) fact('原重叠 mm³',mm(x.overlapMm3[0]));
    note = (x.distance<.01 ? '两面仍极近。' : '')+'仅在导出坐标下分离，不能据此确认临床间隙。';
    if (x.method === 'Refined') {
      const m = byId.get('TRY-'+x.subject).change;
      note += '\n'+zh(x.subject)+'局部细分增加 '+fmt(m.insertedVertices)+' 个顶点，原顶点移动 '+fmt(m.movedOriginalVertices)+' 个。相邻接触按原三角面复核。';
    }
    if (x.method === 'ComponentCut') note += '部分远处参考距离变大，原最近点位于被修正的肋骨内部。';
    if (choice==='display') points=[x.beforePoint];
  } else if (r.kind==='vessel') {
    if (x.mode==='reduced') {
      fact('整组相交面片对',fmt(x.beforeHits)+' → '+fmt(x.hits));
      fact('重叠区域数',x.overlapComponents.join(' → '));
      fact('重叠体积 mm³',x.overlapMm3.map(n=>n.toFixed(3)).join(' → '));
      fact('局部间距 mm',x.local.distance.toFixed(6));
      note = '标记仅指处理窗口内的接触或最近点。其他区域仍有相交，不能据此认定全段分离。';
    } else if (x.mode==='contact') {
      fact('既有相交面片对',fmt(x.beforeHits)); fact('候选相交面片对',fmt(x.hits));
      note = '两版接触对应同一批原三角面，接触顶点已复核。标记为各版本的交会样点。';
      if (x.hits!==x.beforeHits) note += '\n局部细分改变了三角面数量。';
    } else {
      fact('既有间距',x.baseline.toFixed(6)); fact('候选间距',x.distance.toFixed(6));
      fact('原测点 A 距新面',mm(x.oldSitesMm[0])); fact('原测点 B 距新面',mm(x.oldSitesMm[1]));
      note = 'A、B 按标题顺序。按原测点分别量到对应新表面，最近点可随调整改变。';
      if (x.mode==='protected') note += '\n保护原间距。两段仍有间隔，不能据此确认连通。';
      if (x.enclosure==='unverified') note += '\n邻近网格有限制，包含关系未核定。';
    }
    if (choice==='display') points=x.beforePoints;
  } else if (r.kind==='heads') {
    fact('当前距离',mm(x.distance));
    if (choice==='direct') fact('另一头到骨',mm(r.partner.distance));
    else fact('原超限项',mm(r.record.distance));
    note = zh(x.a)+' 到 '+zh(x.b)+'。\n'+note+'\n三次测量均取整面最短距离，落点可以不同，不能把距离相加或当作共腱证据。';
  } else if (r.kind==='target' || r.kind==='near') {
    if (r.kind==='target') note='参考组织为'+tissue[type(info(r.record.b))]+'。'+note;
    if (r.origin) fact('原始面',mm(r.origin.raw.distance));
    fact('既有展示面',mm(r.record.baseline));fact('候选面',mm(r.record.distance));
    if (choice==='display' && x.beforePoints) points=x.beforePoints;
    note += '。整面最近距离不能确定逐束起止点。';
    if (r.record.obstacle) note += '原最近点位于'+zh(r.record.obstacle)+'内，纠正穿插后距离增大。';
    if (r.origin?.largestSource) {
      fact('原主分量',mm(r.origin.largestSource.distance));
      note += '\n原始最近点在单张三角面上。另测原始两侧面积最大的分量，距离见“原主分量”。';
    }
    if (r.origin) {
      const matches = choice==='source' ? r.origin.rawSupport :
        choice==='trial' || !getModes(r).includes('trial') ? r.origin.trialSupport : null;
      if (matches) note += '\n测量点所在分量的面数按标题顺序为 '+matches.map(g=>g.map(t=>fmt(t.faces)).join('、')).join(' / ')+'。';
    }
    if (r.small?.filtered && r.small.distance!==r.small.filtered.distance) {
      fact('排除小片试算',mm(r.small.filtered.distance));
      note += '\n仅在计算中排除不超过 32 面的小片，图中仍保留完整模型。';
    }
    if (r.small?.status==='noLargePart') note += '\n一侧只有小分量，无法排除小片再测。';
  } else if (r.kind==='tendon') {
    fact('取样面间距',mm(x.distance)); fact('交叉面片对',fmt(x.hits));
    note = x.type+' · '+x.label+'。未核定肌腱附着点。';
    if (x.otherFaces?.length) note += '已排除独立孤片。';
  } else if (x) {
    fact('表面距离',x.distance==null ? '—' : mm(x.distance));fact('相交面片对',fmt(x.hits));
    if (r.kind==='cross' && choice==='display' && getModes(r).includes('trial')) {
      points = null;
      note += '。当前为既有展示，以上测量和标记对应本轮候选。';
    }
    if (r.kind==='interval') {
      if (x.collection) {
        note += ' 编号只在当前文件内有效。';
      } else {
        note += '\n同类结构的表面交会不能证明路径连续。';
        if (r.other) {
          if (choice==='other') note += '\n方框标出交会样点。';
          for (const end of [x.a,x.b]) {
            const names = x.adjacent.filter(t=>t.endpoint===end).map(t=>zh(t.node));
            note += '\n分量 '+end.split('-').at(-1)+' · '+(names.join('、') || '未见同类交会');
          }
        }
      }
    }
    if (r.context) {
      const c = r.context;
      if (c.shared.length) {
        if (choice==='other') {
          note += '\n虚线标原间距。以下两数是各交会样点（方块）到对应测量点（圆点）的三维距离，按标题先后排列。';
          for (const t of c.shared) {
            const offsets = t.contacts.map((p,i)=>Math.hypot(...p.point.map((n,j)=>n-points[i][j])));
            note += '\n'+zh(t.node)+'  '+offsets.map(mm).join(' / ')+' mm';
          }
          note += '\n同一分量可在远处与两端相交。';
        } else note += '\n可查看同时与两端相交的同类分量，共 '+c.shared.length+' 个。';
      } else if (c.candidates.length) {
        note += '\n相邻文件的两个接触分属不同分量，已排除。';
      } else note += '\n未找到同时接触两个测量分量的同类邻段。';
    }
    if (r.kind==='gap') note += ' 表面交会不证明路径连续。';
  } else {
    const p = info(r.parts[0]);
    fact('可见分量',ids.length);fact('组织',tissue[type(byId.get(ids[0]))] || '结构');
    note ||= p.reviewNote || '按来源展示，命名、形态及邻近关系仍需医学审核。';
  }
  if (choice==='source' && x && !r.origin) {
    points = null;
    note += ' 当前显示原始面，测量标记仅用于对应展示版本。';
  }
  $('why').textContent = note.replaceAll('。。','。');
  const url = r.url || r.record?.url;
  $('reference').hidden = !url?.startsWith('https://');
  if (!$('reference').hidden) $('reference').href=url;
  $('compareHead').hidden = !r.comparison;
  $('compareHead').onclick = () => {
    if (!r.comparison) return;
    changeTab('anchor','同侧两头对照');
    choose(cases.get('heads-'+r.comparison.subject+'-'+r.comparison.bone));
  };
  $('locate').hidden = $('markSwitch').hidden = !points?.length;
  $('measurement').setAttribute('visibility','hidden');
}

function actual() {
  return selected && ids.find(k=>code(k)===selected);
}
function visible(id) {
  return !hidden.has(code(id)) && (!solo || code(id)===selected);
}
function pick(id) {
  if (!ready) return;
  selected = id && ids.includes(id) ? code(id) : undefined;
  if (selected) hidden.delete(selected);
  else solo = false;
  refresh();
}
function strength(id) {
  const row = measurement(active);
  const secondary = active.kind==='heads' && ![row.a,row.b].includes(code(id));
  return opacity.get(code(id)) ?? (secondary ? 24 : 100);
}
function paint() {
  if (!ready) return;
  viewer.style({selected:actual(), hidden:new Set(ids.filter(k=>hidden.has(code(k)))),
    solo:solo && !!selected, opacity:new Map(ids.map(k=>[k,strength(k)])),
    pierce:false,reveal:false,labels:false,highlight:actual() || null,atlas:true});
}
function refresh() {
  if (!ready) return;
  const types = new Set(ids.map(k=>type(byId.get(k))));
  $('layers').replaceChildren();
  for (const tag of types) {
    const subset = ids.filter(id=>type(byId.get(id))===tag);
    const show = subset.some(visible);
    const switchLayer = btn(null,()=>{
      solo = false;
      for (const id of subset) {
        if (show) hidden.add(code(id));
        else hidden.delete(code(id));
      }
      if (hidden.has(selected)) selected = undefined;
      refresh();
    });
    switchLayer.dataset.layer = tag;
    switchLayer.append(swatch(color(tag,subset[0])),el('span',tissue[tag] || tag));
    press(switchLayer,show);
    $('layers').append(switchLayer);
  }
  const origin = $('parts').scrollTop;
  $('parts').replaceChildren();
  for (const id of ids) {
    const p = byId.get(id);
    const b = btn(null,()=>pick(id),'entry' + (visible(id)?'':' off'));
    b.append(swatch(color(p.layer,id)),el('span',p.zh));
    b.dataset.id = code(id);
    b.title = p.en + ' · ' + id;
    if (selected === code(id)) b.setAttribute('aria-current','true');
    $('parts').append(b);
  }
  $('parts').scrollTop = origin;
  const row = $('parts').querySelector('[aria-current]');
  if (row) {
    const list = $('parts').getBoundingClientRect(), rect = row.getBoundingClientRect();
    if (rect.top < list.top || rect.bottom > list.bottom) $('parts').scrollTop += rect.top-list.top-4;
  }
  $('objectCount').textContent = ids.filter(visible).length+' / '+ids.length+' 可见';
  $('clear').hidden = $('more').hidden = !selected;
  if (selected) {
    const node = byId.get(actual());
    const m = node.ref;
    const lines = [node.en];
    if (m) {
      lines.push(m.element+' · '+m.rep+' · '+m.fma+(m.objects.length>1 ? '\n'+node.id : ''));
      if (m.memberFMA) lines.push('单段 is_a  '+m.memberFMA);
      if (m.sameGeometry) lines.push('4.0 同形  '+m.sameGeometry.id+' · '+m.sameGeometry.zh);
      if (m.note && active.kind!=='single') lines.push(m.note);
      if (node.isolated) lines.push('来源孤片，未计入主体。');
    } else {
      lines.push(node.id + (node.elements?.length ? ' · '+node.elements.join(' / ') : ''));
      if (node.held) lines.push('原版单列待核结构，未纳入默认组合。');
      if (node.change?.routeShiftMm) lines.push('本轮局部位移不超过 '+node.change.routeShiftMm+' mm');
    }
    $('selectionTitle').textContent = node.zh;
    $('selectionText').textContent = lines.join('\n');
    press($('solo'),solo);
    $('solo').textContent = solo ? '退出单看' : '单看';
    $('opacity').value = strength(selected);
    $('opacityLabel').value = $('opacity').value+'%';
  } else {
    $('selectionTitle').textContent = '点选查看结构';
    $('selectionText').textContent = '点选模型或下方条目，查看原始名称和结构编号。';
  }
  paint();
}

const position = (g,x,y)=>g.setAttribute('transform','translate('+x+' '+y+')');
let lastProject;
function overlay(project) {
  lastProject = project;
  const w = $('model').clientWidth, h = $('model').clientHeight;
  const mark = $('measurement'), ruler = $('ruler');
  mark.setAttribute('visibility','hidden');
  ruler.setAttribute('visibility','hidden');
  if (!ready || !project || w<120 || h<120) return;
  const toScreen = pt => {
    const p = project(pt);
    if (p) return [w*p[0],h*p[1]];
  };
  // Orthographic projection. The norm of the horizontal row of its linear
  // part gives pixels per mm at every depth, regardless of the camera orbit.
  const anchor = localized?.center || view.center;
  const px = toScreen(anchor);
  if (px) {
    const inc = [0,1,2].map(i=>toScreen(anchor.map((n,j)=>n+(j === i ? .0001 : 0))));
    if (inc.every(Boolean)) {
      const ratio = 10*Math.hypot(...inc.map(b=>b[0]-px[0]));
      const unit = [.01,.02,.05,.1,.2,.5,1,2,5,10,20,50,100,200,500,1000].filter(x=>x*ratio<Math.min(94,w/4-12)).at(-1);
      if (unit && unit*ratio>18) {
        ruler.querySelector('path').setAttribute('d','M0 -4v8M0 0h'+(unit*ratio)+'m0 -4v8');
        ruler.querySelector('text').textContent = unit+' mm';
        position(ruler,15,h-16);
        ruler.setAttribute('visibility','visible');
      }
    }
  }
  if (!points?.length || !$('showMarks').checked || solo || ids.some(k=>!visible(k))) return;
  const screen = points.map(p=>toScreen(p.map(x=>x/1000)));
  if (screen.some(p=>!p)) return;
  const dots = $('nearMarks'), protectedMarks = [...screen];
  dots.replaceChildren();
  if (choice==='other' && (active.context || active.kind==='interval')) {
    const markers = active.context ? active.context.shared.flatMap(m=>m.contacts) : active.record.adjacent;
    for (const e of markers) {
      const p = toScreen(e.point.map(x=>x/1000));
      if (!p) continue;
      const box = document.createElementNS('http://www.w3.org/2000/svg','rect');
      const close = screen.some(q=>Math.hypot(p[0]-q[0],p[1]-q[1]) < 15);
      const d = close ? 11 : 5;
      if (close) box.setAttribute('class','outline');
      for (const [k,v] of Object.entries({x:p[0]-d,y:p[1]-d,width:2*d,height:2*d,rx:1.5})) box.setAttribute(k,v);
      protectedMarks.push(p);
      dots.append(box);
    }
  }
  const [a,b] = screen;
  position($('pointOne'),...a);
  for (const id of ['measuringLine','pointTwo']) $(id).setAttribute('visibility',b?'inherit':'hidden');
  let label = '表面交会点';
  if (b) {
    position($('pointTwo'),...b);
    const line = $('measuringLine');
    for (const [k,v] of Object.entries({x1:a[0],y1:a[1],x2:b[0],y2:b[1]})) line.setAttribute(k,v);
    const r = measurement(active);
    const distance = choice==='display' && r.beforePoints ? r.baseline : r.distance;
    label = (active.kind==='vessel' ? distance.toFixed(6) : mm(distance))+' mm';
  }
  const x = b ? (a[0]+b[0])/2 : a[0], y = b ? (a[1]+b[1])/2 : a[1];
  const tag = $('markLabel');
  tag.querySelector('text').textContent = label;
  const top = b ? Math.min(a[1],b[1]) : y, bottom = b ? Math.max(a[1],b[1]) : y;
  const candidates = [[x-57,top-43],[x-57,bottom+16],[x+24,y-13],[x-138,y-13],
    [x-57,y-45],[x-57,y+16],[7,60],[7,h-77]];
  const safe = ([left,t]) => left>=5 && left+119<=w && t>52 && t+77<h &&
    (left+114<w-60 || t+26<h/2-65 || t>h/2+65) &&
    protectedMarks.every(([u,v])=>u<left-13 || u>left+127 || v<t-13 || v>t+39);
  position(tag,...(candidates.find(safe) || [7,56]));
  mark.setAttribute('visibility','visible');
}

function about(data) {
  const info = $('scope');
  const heading = x=>info.append(el('h3',x));
  const paragraph = x=>info.append(el('p',x));
  function link(name,href) {
    if (!href?.startsWith('https://')) return;
    const a = el('a',name+' ↗');
    a.href = href; a.target = '_blank'; a.rel = 'noreferrer noopener';
    info.append(a);
  }
  paragraph('仅用于核对教学模型。全部记录待医学审核，不得用于诊疗、临床测量或手术规划。');
  heading('怎样读数');
  paragraph('“穿模”列出候选中分开的结构对。“交叉”保留仍有三角面相交的结构对，包括可能的正常接触。两者都不代表医学审核结论。');
  paragraph('单个圆点标出一个相交位置。双点和虚线表示两个实测面点，数值为三维直线距离。标记会透过表面显示。标尺仅表示平行于屏幕的投影尺度。');
  paragraph('“附着”中的整面最近点、端部取样、肌腱所在层和真正的肌腱起止点需要分别审核。“分段”不以连线填补来源空缺。');
  heading('4.0 主版与 3.0 独立对照');
  const t = data.variants[0].trial;
  paragraph(t.credit);
  paragraph('原始面、既有展示面和本轮候选使用相同的结构索引。候选包含局部展示面裁切、恢复和小范围位移。未将两个版本拼接。');
  link('CC BY 4.0',t.license);
  heading('4.3 独立参考');
  const ref = data.ref;
  paragraph(ref.credit);
  paragraph('按来源转换坐标与单位，重建索引并剔除重复顶点形成的退化三角形，拆分连通分量。参考版及其衍生模型遵循相同许可。对照分段和侧别存疑的结构单独列出。');
  link('CC BY-SA 2.1 JP',ref.licenseUrl);
  link('本轮参考来源',ref.source+'/tree/'+ref.commit);
}
function bind() {
  for (const b of $('tabs').children) b.onclick = ()=>{
    changeTab(b.dataset.tab);
    if (!isSmall() && !results.includes(active)) choose(results[0]);
  };
  $('search').oninput = filter;
  $('search').onkeydown = e=>{
    if (e.key==='Enter' && results.length) { openRail(false); choose(results[0]); }
  };
  $('group').onchange = filter;
  $('prev').onclick = ()=>{openRail(false);step(-1)};
  $('next').onclick = ()=>{openRail(false);step(1)};
  $('veil').onclick = $('closeRail').onclick = ()=>{openRail(false); $('directory').focus()};
  $('directory').onclick = ()=>openRail(true);
  $('close').onclick = ()=>$('info').close();
  $('about').onclick = ()=>$('info').showModal();
  for (const b of $('directions').children) b.onclick = ()=>orient(b.dataset.dir);
  $('fit').onclick = ()=>orient(oriented || 'free');
  $('plus').onclick = ()=>ready && viewer.zoom(1.25);
  $('minus').onclick = ()=>ready && viewer.zoom(.8);
  $('locate').onclick = locate;
  $('showMarks').onchange = ()=>overlay(lastProject);
  $('restore').onclick = ()=>choose(active,choice);
  $('clear').onclick = ()=>pick();
  $('solo').onclick = ()=>{if (ready && selected) {solo=!solo;refresh()}};
  $('hide').onclick = ()=>{if (ready && selected) {hidden.add(selected);pick()}};
  $('focus').onclick = ()=>{if (ready && selected) {viewer.fit(actual())}};
  $('opacity').oninput = ()=>{
    if (!ready || !selected) return;
    opacity.set(selected,Number($('opacity').value));
    $('opacityLabel').value = $('opacity').value+'%';
    paint();
  };
  addEventListener('resize',()=>{if (!isSmall() && !$('veil').hidden) openRail(false)});
  addEventListener('keydown',e=>{
    if ($('info').open || e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey) return;
    if (e.key==='Escape' && !$('veil').hidden) { openRail(false); $('directory').focus(); return; }
    if (e.target.matches('input,select,button,a')) return;
    if (e.key==='Escape') pick();
    if (e.key==='ArrowRight') step(1);
    if (e.key==='ArrowLeft') step(-1);
  });
}
async function boot() {
  const data = await get('/inspection.json');
  const [catalog,{makeViewer}] = await Promise.all([get(data.catalog),import(data.viewer)]);
  indexPacks(data,catalog);
  indexCases(data,catalog);
  about(data);
  const onRotate = ()=>{
    oriented = undefined;
    for (const b of $('directions').children) press(b,false);
  };
  viewer = makeViewer($('model'),pick,()=>fault(Error('三维绘图上下文已丢失，请刷新页面。')),()=>{},onRotate,color,byId,overlay);
  bind();
  const params = new URLSearchParams(location.search);
  const r = cases.get(params.get('item')) || entries[0];
  changeTab(r.tab,r.tab==='source' || r.tab==='cross' ? r.group : '');
  await choose(r,params.get('mode'));
}
boot().catch(fault);

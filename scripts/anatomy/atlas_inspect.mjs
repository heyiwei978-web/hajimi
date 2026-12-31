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
const modes = {boneBefore:'避骨前', boneAfter:'避骨后', branchBefore:'补充前', branchAfter:'补充后', display:'既有展示', source:'原始面', trial:'本轮候选', primary:'补充分段', other:'对照分段'};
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
let listButtons = new Map(), ticket = 0, fullExtent, regionalExtent;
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
  if (data.branches) indexBranchPacks(data.branches);
  if (data.spine) indexSpinePacks(data.spine);
  if (data.neck) indexNeckPacks(data.neck);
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
  const terms = parts.flatMap(k => {const p = info(k);return [k,p.zh,p.en,p.fma,p.memberFMA,p.branch?.id,p.element,p.representation,p.aliases,p.rep,p.sameGeometry?.id,p.sameGeometry?.en,...(p.elements || [])]});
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
const branchVariants = new Map();
const branchStatus = {absent:'缺少对应段',gap:'表面有间距',partial:'部分分量相交',contact:'各分量均相交'};
const sideName = {left:'左侧',right:'右侧',all:'全组'};
const branchPick = (id,row) => {
  const m = refParts.get(id);
  if (!m) return [id];
  const allowed = row.elements?.[id];
  return m.objects.filter(o=>!o.isolated && (row.side==='all' || m.side!=='both' || o.side===row.side) &&
    (!allowed || allowed.includes(o.element))).map(o=>o.id);
};
const branchSingle = (owner,node) => refPacks.has(node) ? node : owner;
const routeKey = x => 'path-'+x.side+'-'+x.a+'-'+x.b;
function indexBranchPacks({index,holds}) {
  for (const m of index.variants) {
    branchVariants.set(m.id,asset(m,[m.node],m.layer));
    byId.set(m.node,{...byId.get(m.id),id:m.node,change:m,branchCut:true});
  }
  for (const m of [...index.models,...holds.results.map(h=>h.model)]) {
    const pack = asset(m,m.objects.map(o=>o.id),m.layer);
    refParts.set(m.id,m);
    for (const [i,o] of m.objects.entries()) {
      refPacks.set(o.id,pack);
      const label = m.held ? o.element+' · 隔离分量 '+(i+1) :
        m.zh+(m.objects.length>1?' · '+(o.isolated?'孤片 ':'分量 ')+(i+1):'');
      byId.set(o.id,{...o,branch:m,layer:m.layer,vein:m.vein,en:m.en,zh:label,
        bounds:o.bounds.map(v=>v.map(n=>n/1000))});
    }
  }
}

function indexBranchCases({index,evidence,routes,holds,scenes}) {
  const branch = {branch:true,choices:['branchSet']};
  for (const s of scenes) {
    const nodes = s.parts.flatMap(k=>branchPick(k,s));
    const n = s.parts.filter(k=>refParts.has(k)).length;
    add('branch','分支区域',s.id,s.zh,s.parts.length+' 个分组 · '+n+' 组补充血管',nodes,
      {...branch,kind:'branchRegion',orientation:s.orientation,bone:26,scene:s,note:s.note});
  }
  for (const x of routes.rows) {
    const ends = [x.a,x.b].map(k=>branchPick(k,x));
    const pieces = ends.flat(), label = branchStatus[x.status];
    const title = zh(x.a)+' · '+zh(x.b);
    const summary = sideName[x.side]+' · '+x.group+' · '+
      (x.status==='gap'?mm(x.distance)+' mm':label)+(x.common.length?' · 有邻段':'');
    const shared = x.common.map(p=>({node:branchSingle(p.id,p.component),component:p.component,
      contacts:[{point:p.withA.points[0]},{point:p.withB.points[0]}]}));
    const other = shared.length ? [...new Set([...pieces,...shared.map(p=>p.node)])] : null;
    const key = routeKey(x);
    const base = {...branch,url:routes.sources[x.source],note:x.note,route:x};
    const options = [[key,'整组 · '+label]];
    add('branch',label,key,title,summary,pieces,{...base,kind:'branchRoute',record:x,context:shared.length?{shared}:null,
      choices:other?['branchSet','other']:branch.choices,other,options});
    for (const p of x.pieces) {
      const id = key+'-'+p.id, first = p.owner==='a';
      const k = first?x.a:x.b, own = branchSingle(k,p.id);
      const group = first?[own,...ends[1]]:[...ends[0],own];
      const detail = p.hits ? fmt(p.hits)+' 对相交面' : mm(p.distance)+' mm';
      options.push([id,p.owner.toUpperCase()+' · '+p.id+' · '+detail]);
      add('branch','逐分量测量',id,title,sideName[x.side]+' · '+p.id+' · '+detail,group,
        {...base,kind:'branchPiece',record:p,options,whole:own===k && x.counts[first?0:1]>1});
    }
  }
  for (const x of evidence.pairs) {
    if (!x.baseline) continue;
    const label = {same:'同类管道',mixed:'动静脉',muscle:'肌肉',bone:'骨骼',skin:'体表',
      organ:'脏器',cartilage:'软骨',ligament:'韧带',fascia:'筋膜'}[x.kind];
    const group = x.fixed?'补充后已分离':label+' · 仍相交';
    const choices = branchVariants.has(x.b)?['branchAfter','branchBefore']:branch.choices;
    const s = x.fixed ? '已分离 · '+x.distance.toFixed(6)+' mm' : '仍相交';
    pair('branch',group,'interface',{...x,beforePoints:x.originalPoints},'branchPair',
      fmt(x.baseline)+' → '+fmt(x.hits)+' 对面 · '+s,{branch:true,choices});
  }
  for (const r of holds.results) {
    const s = r.spec;
    const peers = branchPick(s.other,{side:'right',elements:{[s.other]:[s.otherElement]}});
    const guides = [s.leftControl,s.rightControl];
    const key='disputed-'+s.element, options=[[key,'两侧原坐标 · 全部对照分量']];
    add('branch','侧别冲突',key,s.zh,'仅供比较 · 未补接',[r.model.id,...peers,...guides],
      {...branch,kind:'branchHeld',held:r,options,guides,note:s.note});
    for (const [i,t] of r.samples.entries()) for (const [j,part] of ['left','right'].entries()) {
      const id=key+'-'+part+'-'+(i+1), node=j?t.b:t.a;
      const title=(j?s.otherElement:s.element)+' · '+sideName[part]+'坐标 · '+(i+1);
      options.push([id,title+' · '+t[part].hits+' 对面']);
      add('branch','冲突源逐段对照',id,title,zh(guides[j])+' · '+t[part].hits+' 对面',[node,guides[j]],
        {...branch,kind:'heldPiece',record:t[part],sample:t,options,guides,note:s.note});
    }
  }
  for (const m of index.models) {
    for (const o of m.objects.filter(o=>o.isolated)) add('branch','血管孤片','island-'+o.id,zh(o.id),
      o.id+' · '+o.faces+' 面',[o.id],{...branch,kind:'piece',note:'来源孤片。未计入分支区域、相交或间距测量。'});
    add('find','4.0 补充 · '+tissue[type(m)],'part-'+m.id,m.zh,'4.0 补充 · '+m.id+' · '+m.en,[m.id],
      {...branch,kind:'single',note:'按原始来源分组，已单列小片。分量编号仅在当前来源模型内有效。'});
  }
}

const neckPieces = new Map();
const neckViews = {principal:'主片',anterior:'前段',posterior:'后段',whole:'含小片'};
function indexNeckPacks(data) {
  for (const m of data.models.filter(m=>!m.reuse)) {
    const pack = asset(m,m.objects.map(o=>o.id),m.layer);
    neckPieces.set(m.id,m.objects.map(o=>o.id));
    for (const [i,o] of m.objects.entries()) {
      refPacks.set(o.id,pack);
      byId.set(o.id,{...o,neck:m,layer:m.layer,en:m.en,element:m.element,
        zh:m.zh+(i ? ' · 小片 '+(i+1) : '')});
    }
  }
}
function indexNeckCases({groups,models,links,contacts}) {
  const limited = '原名未注明中间腱所属肌。表面相交和间距无法确认归属或起止点。';
  for (const g of groups) {
    const side = sideName[g.side], tag = g.release+' · '+side;
    const basic = g.neighbors.slice(0,g.release==='3.0'?4:3);
    const center = basic.at(-1);
    const label = '中间腱 · '+tag;
    add('anchor','中间腱 · 区域','neck-'+g.subject,side+'中间腱与邻近结构',tag+' · '+(basic.length+1)+' 个结构',
      [g.subject,...basic],{kind:'neckRegion',orientation:'lateral',note:limited,choices:['principal'],guides:[center],study:g,url:links[0]});
    for (const x of g.rows) {
      const name = 'neck-'+x.a+'-'+x.b;
      const options = g.rows.map(p=>['neck-'+p.a+'-'+p.b,zh(p.b)]);
      const rec = x.principal;
      const summary = tag+' · '+(rec.hits ? '相交 '+fmt(rec.hits)+' 对面' : mm(rec.distance)+' mm');
      add('anchor',label,name,side+'中间腱 · '+zh(x.b),summary,[x.a,x.b],
        {kind:'neckWindow',orientation:'lateral',record:x,study:g,note:limited,options,choices:Object.keys(neckViews),
          url:zh(x.b).includes('肩胛舌骨肌') ? links[2] : links[0]});
    }
    for (const x of g.comparisons) {
      pair('anchor','中间腱 · 邻域对照','neck-neighbor',x,'neckNeighbor',tag+' · '+mm(x.distance)+' mm',
        {note:'邻域几何参照，不能确认具体附着位置。',choices:['principal'],url:links[1]});
    }
  }
  const full = new Map(contacts.whole.pairs.map(p=>[p.a+'-'+p.b,p]));
  for (const x of contacts.principal.pairs) {
    pair('cross','3.0 颈部对照 · '+x.category,'neck-pair',x,'neckPair','原面复核 · '+fmt(x.hits)+' 对三角面',
      {note:'独立颈部原面与同版既有展示的交叉，未做分离。',choices:['principal','whole'],
        all:full.get(x.a+'-'+x.b)});
  }
  for (const m of models.filter(p=>!p.reuse)) {
    add('find','3.0 · 颈部对照','part-'+m.id,m.zh,'3.0 · '+m.id+' · '+m.en,[m.id],
      {kind:'neckPart',choices:m.objects.length>1?['principal','whole']:['principal'],
        note:'独立 3.0 颈部对照，源分量均保留。'});
    for (const o of m.objects.filter(p=>p.isolated)) {
      add('anchor','中间腱 · 单列小片','neck-piece-'+o.id,zh(o.id),o.id+' · '+o.faces+' 面',
        [o.id],{kind:'piece',choices:['whole'],note:'按来源保留的小片，未计入主片测量。'});
    }
  }
}

function indexShared(data) {
  for (const g of data.shared.groups) {
    const branch = g.name==='extended';
    for (const x of g.pairs) {
      const title = x.faces ? '同坐标核查 · 重合面' : '同坐标核查 · 仅顶点';
      const summary = (branch?'4.0 含补充':'4.3 '+(g.name==='primary'?'参考':'对照'))+
        ' · '+fmt(x.vertices)+' 点 · '+fmt(x.faces)+' 面';
      pair('cross',title,'shared-'+g.name,{...x,points:x.faces?[x.point]:undefined},'shared',summary,
        {branch,choices:branch?['branchSet']:['primary']});
      for (const key of [x.a+'/'+x.b,x.b+'/'+x.a]) sharedPositions.set(key,x);
    }
  }
  for (const x of data.links.rows.filter(r=>r.status==='reference')) {
    const group = '下肢来源 · '+(x.conceptChanged?'编号有变化':'编号一致');
    const note = x.olderName+'（4.0）\n'+x.en+'（4.3）\n同源号网格合并同坐标后，各顶点和有向三角面一致。'+
      (x.held?'4.0 该元素仍隔离。':'')+'仅显示 4.3 可见分量。不得据几何一致转移名称或侧别。';
    add('source',group,'matched-'+x.element,x.zh,x.element+' · '+x.older+' → '+x.fma,[x.id],
      {kind:'matched',link:x,note});
  }
}
const sharedPositions = new Map();

const bonePacks = new Map();
function indexBoneCases({index,report,profiles},routes) {
  const moved = new Map(index.variants.map(m=>[m.id,m]));
  for (const m of index.variants) {
    const node=m.sourceNode || m.id;
    bonePacks.set(node,asset(m,[m.node],m.layer));
    byId.set(m.node,{...byId.get(node),id:m.node,change:m});
  }
  const compare = ['boneBefore','boneAfter'];
  for (const x of [...report.results].sort((a,b)=>Number(b.fixed)-Number(a.fixed) ||
      Number(b.closed.every(Boolean))-Number(a.closed.every(Boolean)) || b.maxDepth-a.maxDepth || b.hits-a.hits)) {
    const detail=moved.get(x.a), target=x.fixed ? detail : null;
    const label = x.fixed ? '避骨对照 · 已分离' : x.overlapMm3==null ? '骨面交会 · 仅表面' :
      x.supplemental ? '骨面交会 · 补充血管' : x.layer==='nerve' ? '骨面交会 · 神经' : '骨面交会 · 血管';
    const title = x.fixed ? '交叉 '+fmt(x.beforeHits)+' → 0 · '+mm(x.distance)+' mm' :
      fmt(x.hits)+' 对三角面 · '+(x.inside?'最深样点 '+mm(x.maxDepth)+' mm':'未见骨内顶点');
    pair(x.fixed?'repair':'cross',label,'bone',{...x,baseline:0},'bone',title,
      {branch:true,choices:detail?compare:['boneBefore'],target,note:target?.rule.note,url:target?.rule.url,
        sections:report.sections[x.a],profile:target && profiles?.[x.a]});
  }
  for (const m of index.variants) {
    const proof = m.proof.component?.routeGuard;
    if (!proof) continue;
    const {owner,side,distance,points,priorPoints} = proof;
    const key = 'branch-guard-'+m.sourceNode;
    const row = routes?.rows.find(r=>r.side===side && [r.a,r.b].includes(m.id) && [r.a,r.b].includes(owner));
    const ref = row?.pieces.find(p=>p.id===m.sourceNode);
    if (!ref || ref.distance!==distance || ref.hits!==0) throw Error('分量参照与原测距不符');
    const members = branchPick(owner,row);
    const summary = sideName[side]+' · '+distance.toFixed(6)+' mm · 最近点复测';
    const region = [m.id,owner].map(id=>zh(id).replace(/^(双侧|左侧|右侧)/,'')).join(' · ');
    add('repair','避骨对照 · 分支间距',key,sideName[side]+' · '+region,summary,[m.sourceNode,...members],
      {branch:true,kind:'branchGuard',choices:compare,url:routes.sources[row.source],
        record:{distance,points,priorPoints,member:m.sourceNode,n:members.length,side}});
  }
  for (const x of report.controls) {
    if (x.mode==='separated' || x.layer==='bone' && x.mode==='contact') continue;
    const label = x.mode==='protected' ? '避骨对照 · 参照动脉' :
      x.mode==='contact' ? '避骨对照 · 保留的交会' : '避骨对照 · 其他近邻';
    pair('repair',label,'guard',x,'guard',x.hits?fmt(x.hits)+' 对三角面 · 交会保留':
      x.baseline.toFixed(6)+' → '+x.distance.toFixed(6)+' mm',
      {branch:true,choices:compare,guide:x.mode==='protected' ? moved.get(x.a).proof.guide : undefined});
  }
}

const spinePacks=new Map();
const spinalNames={original:'原始面',principal:'源主片',cleaned:'修整后',adjusted:'避骨后',fragments:'仅小片'};
function indexSpinePacks(spine) {
  const {audit}=spine;
  const fragments=audit.pieces;
  const display=asset(fragments,fragments.objects.map(p=>p.id),fragments.layer);
  const owner=spine.models.find(m=>m.id===fragments.id);
  for (const piece of fragments.objects) {
    byId.set(piece.id,{...piece,zh:owner.zh+' · 小分量 '+piece.component,en:owner.en,layer:owner.layer,
      fragment:true,element:owner.element,fma:owner.fma,rep:owner.rep,bounds:piece.bounds.map(v=>v.map(x=>x/1000))});
    refPacks.set(piece.id,display);
  }
  for (const item of spine.models) {
    const views={...item.views};
    if (item.id===audit.rule.subject) views.adjusted=audit.pack;
    const packs={};
    for (const [mode,m] of Object.entries(views)) packs[mode]=asset(m,[m.node],m.layer);
    spinePacks.set(item.id,packs);
    byId.set(item.id,{...item,bounds:views.original.bounds,spinal:views});
  }
}
function spineMode(surfaces,mode) {
  if (surfaces[mode]) return mode;
  if (mode==='adjusted' && surfaces.cleaned) return 'cleaned';
  return 'original';
}
function indexFragmentCases(item,spine) {
  const {audit}=spine;
  const group='脊柱 · 马尾小分量';
  const ordered=[...audit.pieces.objects].sort((a,b)=>b.selfIntersections-a.selfIntersections ||
    b.areaMm2-a.areaMm2 || a.component-b.component);
  const key='fragments-'+item.id;
  const common='保留原坐标，按源文件分量编号查看。小片未加入主片修整或避骨，不能据此命名神经根。';
  const options=[[key,'全部小片 · '+ordered.length+' 个'],...ordered.map(p=>
    [p.id,'分量 '+p.component+' · '+p.faces+' 面'+(p.selfIntersections?' · 自交 '+p.selfIntersections+' 对':'')])];
  const largest=ordered.reduce((a,b)=>a.areaMm2>b.areaMm2?a:b);
  add('source',group,key,item.zh+' · 原小分量',
    fmt(item.fragments.components)+' 个分量 · '+fmt(item.fragments.faces)+' 面',[item.id],
    {kind:'spinePart',choices:['fragments','original','principal'],audit,options,orientation:'lateral',
      fragmentOverview:true,focus:[largest.id],note:'可在最大片和全组间切换，也可从列表逐片查看。'+common,
      url:spine.sources.cauda});
  for (const p of ordered) {
    const title=item.zh+' · 小分量 '+p.component;
    const summary=p.faces+' 面 · '+(p.selfIntersections?'自交 '+p.selfIntersections+' 对':'未见自交');
    add('source',group,p.id,title,summary,[p.id],{kind:'spineFragment',options,fragment:p,
      choices:['piece'],orientation:p.bounds[0][1]===p.bounds[1][1]?'top':'quarter',note:common,url:spine.sources.cauda});
  }
}
function indexSpineCases(spine) {
  const {audit,models,sources}=spine, subject=audit.rule.subject;
  const choices=parts=>['original','principal','cleaned','adjusted'].filter(k=>parts.some(id=>spinePacks.get(id)?.[k]));
  const link=ids=>ids.includes(subject)?sources.cauda:sources.spinal;
  for (const scene of spine.scenes) {
    const {id,zh:title,parts}=scene;
    const focus=parts.filter(k=>info(k).layer==='bone');
    add('source','区域图谱',id,title,'脊柱 · '+parts.length+' 个来源 · 同视角切换',parts,
      {...scene,kind:'spineRegion',choices:choices(parts),focus,url:link(parts),audit});
  }
  for (const p of audit.comparisons) {
    const {a,b,target,measurements:q}=p;
    const ids=[a,b], key='spinal-'+a+'-'+b;
    const close=Math.min(...Object.values(q).map(v=>v.distance))<=2;
    const label=target?'脊柱 · 腰椎避骨':p.alternative?'脊柱 · 另片骶骨':
      q.original.hits?'脊柱 · 原有交会':close?'脊柱 · 邻近参照':'脊柱 · 其他测距';
    const summary=target?fmt(q.cleaned.hits)+' 对面 → '+mm(q.adjusted.distance)+' mm':
      q.original.hits?fmt(q.original.hits)+' 对面 · '+(p.alternative?'单独对照':'保留交会'):
      mm(q.original.distance)+' → '+mm(q.adjusted.distance)+' mm';
    const frameOther=info(b).layer==='bone' && !p.alternative && (target || close);
    add(target?'repair':q.original.hits?'cross':'source',label,key,zh(a)+' · '+zh(b),summary,ids,
      {kind:'spinePair',record:p,choices:choices(ids),audit,orientation:'lateral',bone:27,
        profile:target && spine.profiles?.[b],focus:frameOther?[b]:ids,url:link(ids),sites:Object.values(q).flatMap(v=>v.points)});
  }
  for (const p of audit.fixedContacts) {
    pair('cross','脊柱 · 既有血管与新增骨面','spineExisting',p,'cross',fmt(p.hits)+' 对相交面',
      {choices:['original'],orientation:'lateral',note:'同版源面，未作路径调整。'});
  }
  for (const m of models) {
    const choicesForItem=choices([m.id]);
    add('find','4.3 · 脊柱','part-'+m.id,m.zh,m.element+' · '+m.en,[m.id],
      {kind:'spinePart',choices:choicesForItem,audit,note:m.note,url:link([m.id])});
    if (m.views.fragments) indexFragmentCases(m,spine);
  }
}

function indexCases(data,catalog) {
  for (const r of data.scenes) add('source','区域图谱',r.id,r.zh,
    r.region + ' · ' + r.parts.length + ' 个源段' + (r.other ? ' · 可对照' : ''),r.parts,{...r,kind:'region'});
  if (data.branches) {
    $('branchTab').hidden = false;
    indexBranchCases(data.branches);
  }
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
  for (const {target,report,anchors,context:detail,vessels,lines} of data.variants) {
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
      const line=lines?.rows.find(matches);
      const traceKey=line ? 'trace-'+x.a+'-'+x.b : null;
      pair('anchor',x.distance > 2 ? '专项超过 2 mm' : '专项 2 mm 内','target',x,'target',
        target+' · '+mm(x.distance)+' mm · '+x.label+suffix,{origin,small,comparison:c,traceKey});
      if (line) {
        const states=[line.raw,line.display,line.trial];
        const guides=[...new Set(states.flatMap(t=>t.others.map(o=>o.id)))];
        // Use the less foreshortened axis in the worst of all three states.
        const depth=i=>Math.max(...states.map(m=>Math.abs(m.points[1][i]-m.points[0][i])/m.distance));
        const orientation=depth(0)<depth(2) ? 'lateral' : 'front';
        const count=line.trial.others.filter(o=>o.cuts.length).length;
        add('anchor','测线与邻近组织',traceKey,zh(x.a)+' · '+zh(x.b),
          target+' · '+mm(line.trial.distance)+' mm · 候选横交 '+count+' 个结构',
          [x.a,x.b,...guides],{kind:'trace',orientation,choices:['source','display','trial'],record:x,line,origin,
            guides,sites:states.flatMap(t=>t.points),traceKey:'target-'+x.a+'-'+x.b});
      }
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
  if (data.spine) indexSpineCases(data.spine);
  if (data.neck) indexNeckCases(data.neck);
  if (data.shared) indexShared(data);
  if (data.bones) indexBoneCases(data.bones,data.branches?.routes);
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
  $('group').value = group ?? (tab === 'source' ? '区域图谱' : tab==='branch' ? '分支区域' : '');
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
  if (mode==='whole') return parts.flatMap(k=>neckPieces.get(k)||[k]);
  const useTrial = mode==='trial' || active.branch && mode!=='display';
  return parts.flatMap(k => refParts.has(k) ?
    refParts.get(k).objects.filter(o=>!o.isolated).map(o=>
      mode==='boneAfter' && bonePacks.has(o.id) ? 'TRY-'+o.id : o.id) :
    (useTrial && variants.has(k) || ['branchAfter','boneBefore','boneAfter'].includes(mode) && branchVariants.has(k)
      || mode==='boneAfter' && bonePacks.has(k)) ? ['TRY-'+k] : [k]);
}
function frame(nodes) {
  // Include every comparison surface so a mode change keeps the same camera.
  const bounds = nodes.flatMap(k=>{
    const part=byId.get(k);
    return part.spinal ? Object.values(part.spinal).flatMap(v=>v.bounds) : part.bounds;
  });
  const lo = [0,1,2].map(i=>Math.min(...bounds.map(x=>x[i])));
  const hi = [0,1,2].map(i=>Math.max(...bounds.map(x=>x[i])));
  const [x,y,z] = lo.map((n,i)=>hi[i]-n);
  if (nodes.length===1 && byId.get(nodes[0]).fragment) {
    const span=Math.max(.000008,Math.hypot(x,y,z)*1.31);
    return {center:lo.map((n,i)=>(n+hi[i])/2),width:span,height:span};
  }
  return {center:lo.map((n,i)=>(n+hi[i])/2),width:Math.max(.003,Math.hypot(x,z)*1.08),height:Math.max(.003,y*1.08)};
}
function assetFor(id) {
  const spine=spinePacks.get(id);
  if (spine) return spine[spineMode(spine,choice)];
  if (id.startsWith('TRY-')) return variants.get(code(id)) || branchVariants.get(code(id)) || bonePacks.get(code(id));
  if (refPacks.has(id)) return refPacks.get(id);
  return base.get((choice==='source'?'source':'display')+id);
}
function measurement(r) {
  if (r.line) return {...r.line[choice==='source'?'raw':choice],a:r.record.a,b:r.record.b};
  if (r.kind==='spinePair') return {...r.record.measurements[choice],a:r.record.a,b:r.record.b};
  if (r.kind==='neckWindow') return r.record[choice];
  if (r.kind==='neckPair' && choice==='whole') return r.all;
  if (r.kind==='heads' && choice!=='direct') return r[choice];
  if (choice==='source' && r.origin) return r.origin.raw;
  return r.record;
}
function getModes(r) {
  if (r.choices) return r.choices;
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
  const refocus = keep && localized && ['heads','neckWindow','neckPair'].includes(r.kind);
  pending?.abort();
  pending = new AbortController();
  const signal = pending.signal;
  const kinds = getModes(r);
  active = r;
  choice = kinds.includes(mode) ? mode : kinds.includes('trial') ? 'trial' : kinds.includes('display') ? 'display' : kinds[0];
  const parts = r.line ? [r.record.a,r.record.b,...measurement(r).others.map(o=>o.id)] :
    choice === 'other' ? r.other : r.parts;
  ids = renderIds(parts,choice);
  if (!keep) {
    hidden.clear(); opacity.clear(); selected = undefined; solo = false; localized = null;
    fullExtent=frame(renderIds([...r.parts,...(r.other || [])],'display'));
    regionalExtent=r.focus ? frame(renderIds(r.focus,'display')) : fullExtent;
    // A full cord can dwarf a single vertebra. Start with the local area in
    // that case, but retain a full view for the lumbar and column scenes.
    const wide=r.kind==='spineRegion' && fullExtent.height<=1.5*regionalExtent.height
      && fullExtent.width<=1.5*regionalExtent.width;
    context=wide?fullExtent:regionalExtent;
    if (r.kind==='neckWindow') context.width *= isSmall() ? 1.22 : 1.07;
    for (const k of [...r.parts,...(r.other || [])]) {
      for (const id of renderIds([k],'display')) {
        if (byId.get(id).layer === 'bone' && ['region','branchRegion','neckRegion','spineRegion','spinePair','bone','guard'].includes(r.kind)) opacity.set(id,r.bone ?? 34);
        if (r.guides?.includes(id)) opacity.set(id,31);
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
  $('release').textContent = 'BodyParts3D '+r.release+'  /  '+(r.branch?'补充复核':r.release==='4.3'?'独立参考':r.release==='4.0'?'主版':'独立对照');
  $('superior').hidden = !r.kind.startsWith('spine');
  $('versions').replaceChildren();
  if (kinds.length > 1) for (const k of kinds) {
    const label = r.kind.startsWith('spine') ? spinalNames[k] : r.kind.startsWith('neck') ? neckViews[k] : r.kind==='heads' ? ({direct:zh(r.record.a).slice(-2)+'到骨',heads:'两头之间',partner:zh(r.partner.a).slice(-2)+'到骨'})[k] :
      r.other && r.kind==='interval' ? k==='other' ? '加入邻段' : '源文件分量' :
      r.context && r.other ? k==='other' ? '加入邻段' : '两端源段' : modes[k];
    const b = btn(label,()=>switchVersion(k)); b.dataset.mode=k;
    press(b,k===choice); $('versions').append(b);
  }
  if (keep && (r.line || r.other || r.kind.startsWith('neck')) && !ids.some(id=>!hidden.has(code(id)))) hidden.clear();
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
    if (refocus || (!keep && r.line)) locate();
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
  updateLocator();
  let box=context;
  if (active.kind.startsWith('spine') && ['top','free'].includes(direction)) {
    const side=direction==='free'?Math.hypot(context.width,context.height):context.width;
    box={...context,width:side,height:side};
  }
  Object.assign(view,box);
  oriented = direction;
  const isRight = ids.some(id => byId.get(id).side==='right' || zh(id).startsWith('右'));
  viewer.orient(direction,isRight?'right':'left',undefined,box);
  for (const b of $('directions').children) press(b, b.dataset.dir===direction);
}
function updateLocator() {
  const group=active.kind==='spineRegion', fragments=active.fragmentOverview;
  const all=context===fullExtent;
  $('locate').hidden = !group && !fragments && !points?.length;
  $('locate').textContent = fragments ? all?'聚焦最大片':'查看全部小片' :
    group ? all?'聚焦椎骨':'查看全段' : active.line && localized ? '查看全貌' : '定位测量处';
}
function fitAll() {
  if (!ready) return;
  context=fullExtent;
  orient(oriented || 'free');
}
function locate() {
  if (!ready) return;
  if (active.line && localized) {
    fitAll();
    return;
  }
  if (active.fragmentOverview || active.kind==='spineRegion') {
    context=context===fullExtent ? regionalExtent : fullExtent;
    orient(oriented || 'free');
    return;
  }
  if (!points?.length) return;
  const x = measurement(active);
  // Frame both measured locations once. A version swap must not change
  // the view, even if the previous measurement was a single intersection.
  const pair = active.sites || (active.origin ?
    [...active.origin.raw.points,...active.record.points,...(active.record.beforePoints || [])] :
    [...x.points,...(x.beforePoints || (x.beforePoint ? [x.beforePoint] : []))]);
  const center = [0,1,2].map(i=>pair.reduce((n,p)=>n+p[i],0)/(1000*pair.length));
  const radius = Math.max(...pair.map(p=>Math.hypot(...p.map((mm,i)=>mm/1000-center[i]))));
  const minimum = active.line ? .009 : active.kind==='heads' ? (choice==='heads' ? .135 : .078) : .018;
  const size = Math.min(Math.max(minimum,radius*3.25),Math.max(context.width,context.height));
  localized = {center,width:size,height:size};
  Object.assign(view,{width:size,height:size});
  viewer.orient('free',undefined,undefined,localized);
  $('showMarks').checked = true;
  updateLocator();
}
function drawLineEntries(r,x) {
  const list=$('traceList');
  list.replaceChildren();
  list.hidden=!r.line || !x.others.length;
  if (list.hidden) return;
  list.append(el('p','从'+zh(x.a)+'量起，单位 mm。选中一行可在模型上查看对应结构。','muted'));
  const ns='http://www.w3.org/2000/svg';
  const meters=x.others.slice().sort((a,b)=>(a.intervals[0]?.[0]??a.cuts[0]??0)-(b.intervals[0]?.[0]??b.cuts[0]??0));
  for (const item of meters) {
    const button=btn(null,()=>{
      const id=ids.find(k=>code(k)===item.id);
      if (!id || !ready) return;
      solo=false;
      pick(selected===item.id ? undefined : id);
    },'traceEntry');
    button.dataset.structure=item.id;
    button.append(el('strong',zh(item.id)));
    const bar=document.createElementNS(ns,'svg');
    bar.setAttribute('aria-hidden','true');
    bar.setAttribute('viewBox','0 0 260 14');
    bar.setAttribute('preserveAspectRatio','none');
    const pos=t=>2+256*t/x.distance;
    const rect=(a,b,y,h,style)=>{
      const mark=document.createElementNS(ns,'rect');
      for (const [k,v] of Object.entries({x:a,y,width:Math.max(.7,b-a),height:h,rx:1,class:style})) mark.setAttribute(k,v);
      bar.append(mark);
    };
    rect(2,258,4,6,'traceBase');
    for (const [a,b] of item.intervals) rect(pos(a),pos(b),3,8,'traceSpan');
    for (const t of item.cuts) rect(pos(t)-1.1,pos(t)+1.1,0,14,'traceTick');
    button.append(bar);
    const detail=item.intervals.map(([a,b])=>mm(a)+'–'+mm(b)).join('、');
    const cuts=item.cuts.map(n=>mm(n)).join('、');
    if (detail) button.append(el('span','内部区间 '+detail));
    if (cuts) button.append(el('span','横交 '+cuts));
    if (!item.solid) button.append(el('span','仅查表面，内部区间未确认'));
    if (item.coplanarCandidates) button.append(el('span','有共面候选，需另核'));
    list.append(button);
  }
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
  const detail = $('component');
  detail.hidden = !r.options || r.options.length<2;
  if (!detail.hidden) {
    detail.replaceChildren(...r.options.map(([value,label])=>new Option(label,value)));
    detail.value = r.key;
  }
  drawLineEntries(r,x);
  if (r.kind==='trace') {
    fact('OBJ 源面',r.line.obj.distance.toFixed(6));
    fact('当前测线',x.distance.toFixed(6));
    fact('横交结构',x.others.filter(o=>o.cuts.length).length);
    fact('穿过闭合体',x.others.filter(o=>o.intervals.length).length);
    note = x.others.length ? '浅色显示邻近组织。紫框标交点，靠近测线端点时用空心框。下方绿条标出闭合体内的区间。' :
      '当前版本未检出与其他结构的横交或明确的闭合体内区间。';
    note += '\n只检查同版已收录结构，皮肤除外。最短测线不能用于推断肌腱或补画路径。';
  } else if (r.kind==='spineFragment') {
    const p=r.fragment;
    fact('原分量',p.component); fact('三角面',fmt(p.faces));
    fact('自交面片对',fmt(p.selfIntersections)); fact('几何闭合体',p.closed?'是':'否');
    fact('表面积 mm²',p.areaMm2.toFixed(9)); fact('最远样点 mm',p.maximum.toFixed(6));
    if (p.faces===2 && p.vertices===3) note+=' 此片是两张朝向相反的重合面。两面共用首面法线着色，不代表组织厚度或解剖朝向。';
    if (p.bounds[0][1]===p.bounds[1][1]) note+=' 此分量所有顶点同高。正面或侧面只能看到边缘，建议俯视。';
    note+=' 最远样点指小片顶点、面中心及边中点到修整主片的最大取样距离。';
  } else if (r.kind==='spinePair') {
    const {measurements:q,target,alternative}=r.record;
    fact('相交面片对',fmt(x.hits)); fact('最小间距 mm',x.distance.toFixed(6));
    fact('交集 mm³',x.overlapMm3==null?'未计算':x.overlapMm3.toFixed(6));
    fact('顶点取样最深 mm',x.maxDepthMm==null?'未计算':x.maxDepthMm.toFixed(6));
    if (target) {
      fact('修整后交集 mm³',q.cleaned.overlapMm3.toFixed(6));
      fact('避骨后间距 mm',q.adjusted.distance.toFixed(6));
      note='避骨只平移马尾主片的局部截面，未指定神经根走行。';
    } else if (alternative) {
      note='另一份骶骨单独对照，未用于替换原片。两份骶骨均与马尾有大范围交集。';
    } else if (q.adjusted.hits) {
      note=info(r.record.b).layer==='bone'?'仍有骨面交会，未调整该处。':'保留原有交会，不能据此推定神经连续或结构归属。';
    } else {
      note='最近点按当前表面重测。';
      if (q.original.distance!==q.principal.distance) note+='原全部与主片的点位差异来自小分量。';
      if (q.adjusted.distance!==q.cleaned.distance) note+='调整前后相距 '+mm(q.cleaned.distance)+' 和 '+mm(q.adjusted.distance)+' mm。';
    }
    if (x.overlapMm3==null) note+=' 原表面存在自交，未计算实体交集。';
  } else if (r.kind==='spineRegion' || r.kind==='spinePart') {
    const {rule,proof}=r.audit;
    const t=info(r.kind==='spinePart'?r.parts[0]:r.parts.includes(rule.subject)?rule.subject:
      r.parts.find(k=>info(k).repair));
    const mode=spineMode(t.spinal,choice);
    const state=mode==='adjusted'?proof.geometry:mode==='fragments'?t.fragments:t.repair?t.geometry[mode]:t.geometry;
    fact(t.zh+' · 面数',fmt(state.faces)); fact('自交面片对',fmt(state.selfIntersections));
    fact('连通分量',fmt(state.components)); fact('表面闭合体',state.closed?'是':'否');
    if (mode==='adjusted') {
      fact('最大位移 mm',proof.exportedMaximumMm.toFixed(6));fact('实际复测截面',fmt(proof.sections));
      note+=' 只平移马尾主片，骶骨交集未变。';
    } else if (mode==='cleaned') {
      note+=' 仅修整主片自交。双向取样偏差最大 '+mm(Math.max(t.geometry.forward.maximum,t.geometry.reverse.maximum))+' mm。';
    } else if (state.selfIntersections) note+=' 原表面自交，不作实体体积判断。';
    if (r.kind==='spineRegion') note+=' 数值仅对应'+t.zh+'。';
  } else if (r.kind==='bone') {
    const details = r.target;
    fact('原相交面片对',fmt(x.beforeHits)); fact('现相交面片对',fmt(x.hits));
    if (details) {
      if (choice==='boneBefore') points=x.beforePoints;
      fact('候选间距 mm',x.distance.toFixed(6));
      fact('最大移动 mm',x.step.toFixed(6));
      fact('原交集 mm³',x.overlapMm3.toFixed(6));
      fact('现交集 mm³','0');
      const volume = details.proof.component || details.proof;
      fact(details.sourceNode?'单片体积比':'体积比',(volume.volumeRatio*100).toFixed(4)+'%');
      if (details.sourceNode) {
        const node=byId.get(details.sourceNode), n=node.branch.objects.filter(o=>!o.isolated).length;
        note += '\n本次只替换 '+details.sourceNode+'。'+(n>1?'其余 '+(n-1)+' 个可见分量未动。':'');
      }
      fact('移动顶点',fmt(details.movedVertices));
      const ratios = Object.values(r.sections);
      const low = Math.min(...ratios.map(t=>t.minimum.ratio));
      const n=ratios.reduce((sum,t)=>sum+t.count,0);
      fact('映射轮廓数',fmt(n)); fact('最低面积比',(low*100).toFixed(2)+'%');
      note += '\n原测点是表面交会样点，新测点是最近点。轮廓取自整体和局部两个主轴方向，面积比不代表管腔通畅。';
    } else {
      fact('疑在骨内顶点',fmt(x.inside)); fact('最深样点 mm',x.inside?mm(x.maxDepth):'—');
      fact('共用交会顶点',fmt(x.blocked)); fact('交集 mm³',x.overlapMm3==null?'未计':x.overlapMm3.toFixed(6));
      note = x.overlapMm3==null ? '源面未通过实体检查，仅记录交会和绕数筛查。' :
        '深度为骨内顶点样本至骨面的距离。即使没有骨内顶点，仍可能有三角面穿过骨面。';
      note += '\n需结合骨孔、分支和来源分量核查。未将相交认定为正常或直接移开。';
      if (r.choices.length>1) note += '\n该血管在另一处作了避骨调整，此处交会保留。';
    }
  } else if (r.kind==='branchGuard') {
    if (choice==='boneBefore') points=x.priorPoints;
    fact('原间距 mm',x.distance.toFixed(6)); fact('现间距 mm',x.distance.toFixed(6));
    const travel = x.points.map((p,i)=>Math.hypot(...p.map((v,j)=>v-x.priorPoints[i][j])));
    fact('A 最近点变化 mm',travel[0].toFixed(6)); fact('B 最近点变化 mm',travel[1].toFixed(6));
    note = 'A 为 '+x.member+'，B 为'+sideName[x.side]+'参照组的 '+x.n+' 个分量。'+
      '比较两次最近点的位置，不能推断血管走行或实际缺段长度。';
  } else if (r.kind==='guard') {
    if (choice==='boneBefore') points=x.beforePoints;
    if (x.hits) {
      fact('原相交面片对',fmt(x.beforeHits)); fact('现相交面片对',fmt(x.hits));
      if (x.overlapMm3) {
        fact('原交集 mm³',x.overlapMm3[0].toFixed(6));
        fact('现交集 mm³',x.overlapMm3[1].toFixed(6));
      }
      note = '原交会顶点固定。双向核对三角面编号，交会位置保留。'+
        (x.overlapMm3?'':'未核算相交体积。');
    } else {
      fact('原间距 mm',x.baseline.toFixed(6)); fact('现间距 mm',x.distance.toFixed(6));
      fact('原 A 点距新面',x.oldSitesMm[0].toFixed(6)); fact('原 B 点距新面',x.oldSitesMm[1].toFixed(6));
      note = 'A、B 按标题顺序。两端表面最近点可随网格移动，原测点另外核对。';
      if (r.guide) {
        const guide = r.guide;
        fact('动脉分量',guide.parts.length);
        fact('移动全程下限',Math.min(...guide.parts.map(p=>p.lowerBound)).toFixed(6));
        note += '\n参照动脉各分量分别闭合，组内有 '+fmt(guide.sourceIntersections)+
          ' 对三角面相交。逐分量取原间距减去静脉最大移动量，作为直线移动中的间距下限。';
      }
    }
  } else if (r.kind==='shared') {
    $('units').textContent = '精确坐标';
    fact('相同顶点',fmt(x.vertices)); fact('重合面',fmt(x.faces));
    if (x.faces) {
      fact('同向面',fmt(x.same)); fact('反向面',fmt(x.opposite));
      if (x.ambiguous) fact('面向混合',fmt(x.ambiguous));
      fact('同面面积 mm²',x.areaMm2.toFixed(6));
      points = [x.point];
      note = '标记为最大重合三角面的中心。相同顶点只计一次，同一三角面不因顶点排列或反向重复计数。';
    } else note = '存在完全相同的顶点坐标。未找到重合的非退化三角面。';
    note += '\n比较同版本可见模型的存储坐标。共点、共面均不能证明路径连续。';
  } else if (r.kind==='matched') {
    const m = r.link;
    fact('来源号',m.element); fact('源文件面数',fmt(m.sourceTriangles));
    fact('4.0 概念号',m.older); fact('4.3 概念号',m.fma);
    fact('4.0 表示号',m.oldRep); fact('4.3 表示号',m.rep);
  } else if (r.kind==='neckRegion') {
    fact('中间腱主片',fmt(r.study.principalFaces)+' 面');
    fact('中间腱全体',fmt(r.study.totalFaces)+' 面');
    note += '\n从附着目录选择同侧对照，可分别定位主片、前段、后段和全体的实测点。';
  } else if (r.kind==='neckWindow') {
    const g = r.study, key = choice==='whole'?'totalFaces':'principalFaces';
    fact('测量范围',neckViews[choice]);
    fact('腱面片数',fmt(g.windowFaces[choice] || g[key]));
    fact('表面间隔',mm(x.distance)); fact('相交面片对',fmt(x.hits));
    note += '\n前、后段按主片三角面中心的前后轴跨度各取 20%。保留整片作背景，标记对应所选范围。';
    if (g.release==='4.0') note += '\n4.0 展示面含 1 个孤立三角面。分区时只测中间腱主片，邻居始终取全体。';
    else if (r.record.principal.hits!==r.record.whole.hits) {
      note += '\n计入双方小片后额外检出 '+fmt(r.record.whole.hits-r.record.principal.hits)+' 对相交面。';
    }
  } else if (r.kind==='neckNeighbor' || r.kind==='neckPair') {
    fact('表面间隔',mm(x.distance)); fact('相交面片对',fmt(x.hits));
    note += r.release==='4.0' ? '\n使用既有 4.0 展示面。' :
      choice==='whole' ? '\n计入独立对照中的小片。' : '\n独立对照只测主片，复用的旧模型保持原展示面。';
  } else if (r.kind==='branchRegion') {
    fact('来源结构',r.scene.parts.length);
    fact('可见对象',ids.length);
    note += '\n仅显示已收录的源段，未补画缺段。';
  } else if (r.kind==='branchRoute') {
    fact('表面关系',branchStatus[x.status]);
    fact('分量数 A / B',x.counts.join(' / '));
    if (x.status==='absent') {
      points = null;
      $('units').textContent='';
      note += '\n只显示有来源的一端。未计算跨侧或缺失段距离。';
    } else {
      fact('整组最小间距',mm(x.distance)); fact('相交面片对',fmt(x.hits));
      const apart = x.pieces.filter(o=>!o.hits).length;
      note += '\n各分量分别测到另一整组，有 '+apart+' 条测量未见相交。表面相交不能确认管腔相通。';
      if (x.common.length && choice==='other') {
        note += '\n方框为同一邻段与两端的交会样点。数字按 A、B 顺序列出样点距最近点的直线距离。';
        for (const t of r.context.shared) {
          const d = t.contacts.map((p,i)=>Math.hypot(...p.point.map((v,j)=>v-points[i][j])));
          note += '\n'+zh(t.node)+' · '+t.component+' · '+d.map(mm).join(' / ')+' mm';
        }
      } else if (x.common.length) note += '\n另有 '+x.common.length+' 个同类分量同时接触两端，可切换查看。';
      else if (x.status==='gap') note += '\n未见同一侧别范围内的单个同类分量同时接触两端。';
    }
  } else if (r.kind==='branchPiece') {
    fact('到对组最小间距',mm(x.distance));fact('相交面片对',fmt(x.hits));
    fact('分量面数',fmt(x.faces)); fact('所属端',x.owner.toUpperCase());
    note = x.id+' 与另一整组实测。A、B 按标题排列。'+
      (r.whole?'原版分包按整组显示，标记仅对应所选分量。':'')+'\n'+note;
  } else if (r.kind==='branchPair') {
    fact('补充前相交面片对',fmt(x.baseline));fact('补充后相交面片对',fmt(x.hits));
    if (x.fixed) {
      const s=byId.get('TRY-'+x.b).change.sections[x.a];
      const minimum=Math.min(s.longest.minimum.fraction,s.longitudinal.minimum.fraction);
      fact('分离后间距',x.distance.toFixed(6));
      fact('最低截面积比例',(100*minimum).toFixed(2)+'%');
      note += '。截面积比例只适用于该局部窗口的两方向采样。';
    } else if (x.changes?.overlapMm3) {
      const v=x.changes.overlapMm3;
      fact('原重叠 mm³',v[0].toFixed(4));fact('现重叠 mm³',v[1].toFixed(4));
      note += '。网格重新分面会改变相交面数。';
    }
    if (choice==='branchBefore') points=x.originalPoints;
    note += '\n血管为同版补充原面。'+(r.choices.length>1?'前后切换只改变补充复核用的肌肉表面。':'');
  } else if (r.kind==='branchHeld' || r.kind==='heldPiece') {
    const s = r.held?.total || r.sample;
    fact('反射测距样本数',fmt(s.counts[0]+s.counts[1]));
    fact('第 95 百分位',s.p95Mm.toFixed(6));
    fact('最大样本偏差',s.largestMm.toFixed(6));
    if (x) fact('同侧相交面片对',fmt(x.hits));
    note += '\n右侧对照为 FJ2192，按高度配对。圆点表示同侧股深静脉的表面交会，仅在逐段页标出。';
    $('units').textContent='单位 mm';
  } else if (r.kind==='region') {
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
  const common = x && sharedPositions.get(x.a+'/'+x.b);
  if (common && ['gap','cross','branchPair'].includes(r.kind) && choice!=='source' &&
      !(choice==='display' && getModes(r).includes('trial'))) {
    note += '\n同一版可见源面有 '+fmt(common.vertices)+' 个同坐标顶点和 '+fmt(common.faces)+' 个重合三角面。可在“交叉”下查看同坐标核查。';
  }
  if (choice==='source' && x && !r.origin) {
    points = null;
    note += ' 当前显示原始面，测量标记仅用于对应展示版本。';
  }
  $('why').textContent = note.replaceAll('。。','。');
  const url = r.url || r.record?.url;
  $('reference').hidden = !url?.startsWith('https://');
  if (!$('reference').hidden) $('reference').href=url;
  $('viewSlice').hidden = !r.profile || r.kind==='spinePair' && !['cleaned','adjusted'].includes(choice);
  $('viewSlice').onclick = ()=>{if (r.profile) openSlice(r)};
  $('traceLink').hidden=!r.traceKey;
  $('traceLink').textContent=r.line ? '返回两端对照' : '查看测线与邻近组织';
  $('traceLink').onclick=()=>{
    if (!r.traceKey) return;
    const item=cases.get(r.traceKey);
    changeTab('anchor',item.group);
    choose(item,choice);
  };
  $('compareHead').hidden = !r.comparison;
  $('compareHead').onclick = () => {
    if (!r.comparison) return;
    changeTab('anchor','同侧两头对照');
    choose(cases.get('heads-'+r.comparison.subject+'-'+r.comparison.bone));
  };
  $('markSwitch').hidden = !points?.length;
  updateLocator();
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
  for (const b of $('traceList').querySelectorAll('button')) press(b,selected===b.dataset.structure);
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
    if (node.fragment) {
      lines.push(node.element+' · '+node.rep+' · '+node.fma,'原分量 '+node.component+' · '+node.faces+' 面，单列待审核。');
    } else if (node.spinal) {
      const mode=spineMode(node.spinal,choice);
      lines.push(node.element+' · '+node.rep+' · '+node.fma,spinalNames[mode]+' · '+fmt(node.spinal[mode].faces)+' 面');
      if (node.note && active.kind!=='spinePart') lines.push(node.note);
    } else if (node.neck) {
      lines.push(node.id+' · '+fmt(node.faces)+' 面',node.isolated?'来源小片，单列待审核。':'独立 3.0 颈部对照主片。');
      if (!node.closed || node.selfPairs) lines.push('源面'+(node.closed?'闭合':'未闭合')+'，自交 '+node.selfPairs+' 对面。');
    } else if (node.branch) {
      const p=node.branch;
      lines.push(p.id+' · '+p.representation+' · '+node.element);
      lines.push(node.id+' · '+fmt(node.faces)+' 面');
      if (node.change) lines.push('原分量 '+node.change.sourceNode+'，最大位移 '+node.change.routeShiftMm+' mm。');
      if (p.held) lines.push('原概念 '+p.concept+'，仅作侧别复核，仍处于隔离。');
      if (node.isolated) lines.push('独立小片，未计入分组。');
    } else if (m) {
      lines.push(m.element+' · '+m.rep+' · '+m.fma+(m.objects.length>1 ? '\n'+node.id : ''));
      if (m.memberFMA) lines.push('单段 is_a  '+m.memberFMA);
      if (m.sameGeometry) lines.push('4.0 同形  '+m.sameGeometry.id+' · '+m.sameGeometry.zh);
      if (m.note && active.kind!=='single') lines.push(m.note);
      if (node.isolated) lines.push('来源孤片，未计入主体。');
    } else {
      lines.push(node.id + (node.elements?.length ? ' · '+node.elements.join(' / ') : ''));
      if (node.held) lines.push('该分组另有隔离部分，当前只显示已纳入的源段。');
      if (node.branchCut) lines.push('分支复核专用的肌肉候选。');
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
    // Keep all reference projections on-screen even at microscopic scales.
    const step=Math.min(.0001,view.width/1000);
    const inc = [0,1,2].map(i=>toScreen(anchor.map((n,j)=>n+(j === i ? step : 0))));
    if (inc.every(Boolean)) {
      const ratio = .001/step*Math.hypot(...inc.map(b=>b[0]-px[0]));
      const unit = [.00001,.00002,.00005,.0001,.0002,.0005,.001,.002,.005,.01,.02,.05,.1,.2,.5,1,2,5,10,20,50,100,200,500,1000].filter(x=>x*ratio<Math.min(94,w/4-12)).at(-1);
      if (unit && unit*ratio>18) {
        ruler.querySelector('path').setAttribute('d','M0 -4v8M0 0h'+(unit*ratio).toFixed(6)+'m0 -4v8');
        ruler.querySelector('text').textContent = unit<.01 ? Number((unit*1000).toFixed(3))+' μm' : unit+' mm';
        position(ruler,15,h-16);
        ruler.setAttribute('visibility','visible');
      }
    }
  }
  if (!points?.length || !$('showMarks').checked || solo || (active.line?ids.slice(0,2):ids).some(k=>!visible(k))) return;
  const screen = points.map(p=>toScreen(p.map(x=>x/1000)));
  if (screen.some(p=>!p)) return;
  const dots = $('nearMarks'), protectedMarks = [...screen];
  dots.replaceChildren();
  if (active.line) {
    const row=measurement(active);
    for (const item of row.others) {
      const id=ids.find(k=>code(k)===item.id);
      if (!id || !visible(id) || (selected && active.guides.includes(selected) && item.id!==selected)) continue;
      for (const t of item.cuts) {
        const pos=toScreen(points[0].map((v,i)=>(v+(points[1][i]-v)*t/row.distance)/1000));
        if (!pos) continue;
        const box=document.createElementNS('http://www.w3.org/2000/svg','rect');
        const near=screen.some(p=>Math.hypot(p[0]-pos[0],p[1]-pos[1])<14);
        const radius=near?11:4;
        if (near) box.setAttribute('class','outline');
        for (const [k,v] of Object.entries({x:pos[0]-radius,y:pos[1]-radius,width:radius*2,height:radius*2,rx:1})) box.setAttribute(k,v);
        protectedMarks.push(pos);
        dots.append(box);
      }
    }
  }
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
  let label = active.kind==='shared'?'重合面中心':'表面交会点';
  if (b) {
    position($('pointTwo'),...b);
    const line = $('measuringLine');
    for (const [k,v] of Object.entries({x1:a[0],y1:a[1],x2:b[0],y2:b[1]})) line.setAttribute(k,v);
    const r = measurement(active);
    const distance = choice==='display' && r.beforePoints ? r.baseline : r.distance;
    label = (['vessel','branchPair','bone','guard','spinePair'].includes(active.kind) ? distance.toFixed(6) : mm(distance))+' mm';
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
  if (data.neck) {
    heading('中间腱与颈部对照');
    paragraph('3.0 原表面另取 20 个结构，独立复用 3 个既有骨面。4.0 仅右侧有同名对象。将前后区取样与整面距离分开记录，不能指认特定腱束。');
    paragraph(data.neck.credit);
    data.neck.links.forEach((url,i)=>link(['二腹肌解剖','二腹肌变异','肩胛舌骨肌变异'][i],url));
  }
  if (data.branches) {
    heading('4.0 分支复核');
    paragraph(data.branches.index.credit);
    paragraph('“分支”按部位列出补充模型。选择分组可查间距、逐段测量及补充后的相交情况。缺段和侧别冲突独立记录。“补充前”和“补充后”固定血管位置，只切换肌肉候选。');
  }
  heading('4.3 独立参考');
  const ref = data.ref;
  paragraph(ref.credit);
  paragraph('按来源转换坐标与单位，重建索引并剔除重复顶点形成的退化三角形，拆分连通分量。参考版及其衍生模型遵循相同许可。对照分段和侧别存疑的结构单独列出。');
  link('CC BY-SA 2.1 JP',ref.licenseUrl);
  link('本轮参考来源',ref.source+'/tree/'+ref.commit);
  if (data.spine) {
    heading('独立脊柱对照');
    paragraph('原始面含全部源片。源主片、修整后和避骨后只比较主片。马尾小分量可按原编号逐片放大。腰椎对照按整圈截面平移，未增补神经根。两种骶骨只作单独复核。');
    link('脊髓解剖',data.spine.sources.spinal);
    link('马尾解剖',data.spine.sources.cauda);
  }
}
function slicePlot(data, mode, before, fill, edge, neural) {
  const {paths,gap,overlapMm2}=data;
  const [width,unit] = {wide:[data.span,2],detail:[2,.5],gap:[8*gap,gap<.015 ? .02 : .025]}[mode];
  const scale=420/width, left=210-gap*scale/2, right=210+gap*scale/2;
  const samples=before ? '窗内交叠 '+overlapMm2.toFixed(6)+' mm²' : '最近间距 '+gap.toFixed(6)+' mm';
  const caption=el('figcaption');
  const state=neural ? (before?'修整后':'避骨后') : (before?'调整前':'调整后');
  caption.append(el('b',state),el('span',samples));
  const box=el('figure');
  const make=(parent,tag,values,txt)=>{
    const node=document.createElementNS('http://www.w3.org/2000/svg',tag);
    for (const [k,v] of Object.entries(values)) node.setAttribute(k,v);
    if (txt) node.textContent=txt;
    parent.append(node);
    return node;
  };
  box.append(caption);
  // The full window is square. Keep the ruler outside the anatomical region
  // in wide mode so the original clipped area is fully visible.
  const wide=mode==='wide';
  const svg=make(box,'svg',{viewBox:wide?'0 -73 420 474':'0 0 420 274',role:'img','aria-label':caption.textContent});
  const grid=[];
  for (let i=0;i<420;i+=35) grid.push('M'+i+(wide?' -73V347':' 0V274'));
  for (let i=wide?-73:32;i<(wide?347:274);i+=35) grid.push('M0 '+i+'H420');
  make(svg,'path',{d:grid.join(''),stroke:'#dfe8e6','stroke-width':.75});
  const g=make(svg,'g',{transform:'translate(210 137) scale('+scale+' '+(-scale)+')'});
  function draw(key,fill,stroke) {
    const d=paths[key].map(row=>'M'+row.map(([x,y])=>x+' '+y).join('L')+'Z').join('');
    make(g,'path',{d,fill,stroke,'stroke-width':1.05,'vector-effect':'non-scaling-stroke','fill-rule':'evenodd'});
  }
  draw('bone','#eed9b9','#977551');
  draw(before?'before':'after',fill,edge);
  if (before) draw('overlap','#492852','#401d4b');
  const close=mode==='gap';
  if (!close || before) {
    const d=close ? 'M201 137H219M210 128V146' : 'M195 137H205M215 137H225M210 122V132M210 142V152';
    for (const [stroke,size] of [['#ffffff',3.5],['#153533',1.2]]) make(svg,'path',{d,stroke,'stroke-width':size});
  } else {
    make(svg,'line',{x1:left,x2:right,y1:137,y2:137,stroke:'#143638','stroke-width':2,'stroke-dasharray':'4 3'});
    for (const cx of [left,right]) make(svg,'circle',{cx,cy:137,r:4.3,fill:'#123f3b',stroke:'#fff','stroke-width':1.8});
  }
  const end=23+scale*unit, dy=wide?134:0;
  make(svg,'rect',{x:11,y:217+dy,rx:6,width:Math.max(100,end),height:46,fill:'#fff','fill-opacity':.95});
  make(svg,'text',{x:23,y:236+dy,fill:'#123f3b','font-size':14,'font-weight':600},unit+' mm');
  make(svg,'path',{d:'M23 '+(244+dy)+'v8m0 -4H'+end+'m0 -4v8',stroke:'#123f3b','stroke-width':1.8});
  return box;
}

function openSlice(r) {
  const k=r.record.a, layer=type(info(k)), neural=layer==='nerve';
  const fill='#'+colors[layer].toString(16).padStart(6,'0');
  const edge=neural?'#80600f':layer==='vein'?'#193e92':'#99343c';
  $('sliceRelease').textContent='同位切面 · '+r.release+' · 待医学审核';
  $('sliceNote').textContent=(neural?'比较修整后的马尾主片和避骨面，未计入原小分量。':'比较血管避骨前后表面。')+
    '同一切面通过调整后的两个最近点，朝向原重叠区。交叠面积始终按 12 × 12 mm 窗口计算。两图标尺同步，未作解剖判断。';
  $('sliceTitle').textContent=zh(k)+' · '+zh(r.record.b);
  const label=(hex,word)=>{
    const row=el('span');
    row.append(swatch(hex),el('span',word));
    return row;
  };
  $('sliceLegend').replaceChildren(label(colors[layer],tissue[layer]),
    label(colors.bone,'骨骼'),label(0x492852,'原交叠区'));
  function zoom(mode) {
    for (const b of $('sliceZoom').children) press(b,b.dataset.zoom===mode);
    $('sliceCharts').replaceChildren(...[true,false].map(old=>
      slicePlot(r.profile,mode,old,fill,edge,neural)));
  }
  for (const b of $('sliceZoom').children) b.onclick=()=>zoom(b.dataset.zoom);
  zoom('detail');
  $('slice').showModal();
  $('slice').scrollTop=0;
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
  $('component').onchange = ()=>{
    const r=cases.get($('component').value);
    if (r.group!==active.group) changeTab(r.tab,r.group);
    choose(r);
  };
  $('prev').onclick = ()=>{openRail(false);step(-1)};
  $('next').onclick = ()=>{openRail(false);step(1)};
  $('veil').onclick = $('closeRail').onclick = ()=>{openRail(false); $('directory').focus()};
  $('directory').onclick = ()=>openRail(true);
  $('closeSlice').onclick = ()=>$('slice').close();
  $('close').onclick = ()=>$('info').close();
  $('about').onclick = ()=>$('info').showModal();
  for (const b of $('directions').children) b.onclick = ()=>orient(b.dataset.dir);
  $('fit').onclick = fitAll;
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
    if ($('info').open || $('slice').open || e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey) return;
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
  changeTab(r.tab,r.line || ['source','cross','branch'].includes(r.tab) ? r.group : '');
  await choose(r,params.get('mode'));
}
boot().catch(fault);

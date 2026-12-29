// Separate BP3D release views. No UM, SPL or surgical transforms enter either view.
const $ = id => document.getElementById(id);
const params = new URLSearchParams(globalThis.location?.search);
const neckRoot = new Set(['FMA7486','FMA13322','FMA13323','FMA7987','FMA7857','FMA8012','FMA7882']);
const presets = [
  ['pelvis', '骨盆', p => p.region === 'pelvis'],
  ['floor', '盆底与骨盆', p => p.region === 'pelvis' || p.stage === 'pelvic'],
  ['hips', '双髋', p => p.stage === 'pelvic' || p.stage === 'lower' && (p.region === 'pelvis' || p.joint === 'hip' || p.layer === 'vessel' && p.bounds[1][1] > .7)],
  ['lower', '骨盆与双腿', p => p.stage === 'lower' || p.stage === 'pelvic'],
  ['leftleg', '左下肢', p => p.stage === 'lower' && p.side !== 'right'],
  ['rightleg', '右下肢', p => p.stage === 'lower' && p.side !== 'left'],
  ['trunk', '躯干与脊柱', p => p.stage === 'trunk' || p.region === 'pelvis'],
  ['spine', '脊柱', p => p.region === 'spine' || p.id === 'FMA16202'],
  ['thorax', '胸廓与肩带', p => ['thorax','shoulder','spine'].includes(p.region)],
  ['upper', '肩带与双臂', p => p.stage === 'upper' || p.region === 'shoulder'],
  ['leftarm', '左上肢', p => (p.stage === 'upper' || p.region === 'shoulder') && p.side === 'left'],
  ['rightarm', '右上肢', p => (p.stage === 'upper' || p.region === 'shoulder') && p.side === 'right'],
  ['hands', '双手与成组血管', p => p.region === 'hand'],
  ['lefthand', '左手', p => p.region === 'hand' && p.side === 'left'],
  ['righthand', '右手', p => p.region === 'hand' && p.side === 'right'],
  ['head', '头颈', p => p.stage === 'head' || p.stage === 'neuro' || p.joint === 'cervical' || neckRoot.has(p.id)],
  ['skull', '颅骨与恒牙', p => p.region === 'skull'],
  ['orbit', '眼眶与神经', p => ['orbit','ocular'].includes(p.region)],
  ['brain', '脑与脑室', p => p.stage === 'neuro' && p.layer === 'organ'],
  ['cortex', '大脑表面', p => p.region === 'cortex'],
  ['core', '大脑深部与间脑', p => p.region === 'core'],
  ['brainstem', '脑干与小脑', p => p.region === 'brainstem'],
  ['ventricles', '脑室系统', p => p.region === 'ventricles'],
  ['neck', '颈部与咽喉', p => ['neck','throat'].includes(p.region) || p.joint === 'cervical' || neckRoot.has(p.id)],
  ['cranial', '头颈血管与神经', p => p.stage === 'head' && ['nerve','vessel'].includes(p.layer)],
  ['organs', '胸腹内脏', p => p.stage === 'organs' && p.layer === 'organ' || p.region === 'thorax' && p.layer === 'bone'],
  ['heart', '心脏', p => p.region === 'heart'],
  ['valves', '心瓣膜', p => p.region === 'heart' && p.joint === 'valve'],
  ['airway', '气管与支气管树', p => p.region === 'airway'],
  ['liver', '肝与胆囊', p => p.region === 'liver'],
  ['gut', '消化道与胰脾', p => p.region === 'gut'],
  ['renal', '泌尿系统与肾上腺', p => p.region === 'renal'],
  ['surface', '体表与骨架', p => ['skin','bone','dental'].includes(p.layer)],
  ['all', '全身组合', () => true]
];
const companionPresets = [
  ['face3','面肌与咀嚼肌',['skull3','face3','jaw3']],
  ['jaw3','咀嚼肌与颅骨',['skull3','jaw3']],
  ['wall3','腹壁、腰肌与膈',['wall3','pelvis3','spine3','thorax3']],
  ['dorsal3','背部肌群',['dorsal3','pelvis3','spine3','thorax3','shoulder3','humerus3']],
  ['trunk3','胸腹与背部',['wall3','dorsal3','chest3','pelvis3','spine3','thorax3','shoulder3','humerus3']],
  ['lungs3','肺叶与气道',['lungs3']],
  ['viscera3','胸腹脏器',['lungs3','viscera3']],
  ['chest3','胸廓与肺叶',['lungs3','thorax3','spine3','chest3','shoulder3','humerus3']]
];
const tissue = {
  combined: p => !['skin','organ'].includes(p.layer),
  bone: p => p.layer === 'bone' || p.layer === 'dental',
  superficial: p => p.depth === 'superficial' || p.layer === 'bone',
  deep: p => p.depth === 'deep' || p.layer === 'bone',
  routes: p => ['vessel','nerve','bone'].includes(p.layer),
  organ: p => p.layer === 'organ'
};
const matches = {
  bone: p => p.layer === 'bone' || p.layer === 'dental',
  superficial: p => p.depth === 'superficial',
  deep: p => p.depth === 'deep',
  routes: p => ['vessel','nerve'].includes(p.layer),
  organ: p => p.layer === 'organ'
};
const stageName = {lower: '骨盆与下肢', pelvic: '盆底', trunk: '躯干', upper: '上肢', head: '头颈', organs: '内脏', neuro: '颅脑与眼部', surface: '体表', comparison: '3.0 对照'};
const nav = {spl: '', leg: '?atlas=leg', leftleg: '?atlas=leftleg', context: '?atlas=long',
  body: '?atlas=skeleton', right: '?structure=FMA24486', left: '?structure=FMA24487'};
const metric = bytes => (bytes / 1e6).toFixed(2) + ' MB';
const hex = bytes => [...new Uint8Array(bytes)].map(n => n.toString(16).padStart(2, '0')).join('');

export async function openBundle(file, packs) {
  const prefix = new DataView(await file.slice(0, 8).arrayBuffer());
  const n = prefix.getUint32(4, true);
  if (prefix.getUint32(0) !== 0x41424131 || !n || n > 500000) throw new Error('Header');
  const entries = JSON.parse(await file.slice(8, 8+n).text());
  if (!Array.isArray(entries) || entries.length !== packs.length) throw new Error('Count');
  const expected = new Map(packs.map(p => [p.sha256, p.bytes]));
  let offset = 8+n;
  const blobs = new Map();
  for (const [hash, bytes] of entries) {
    if (expected.get(hash) !== bytes || !expected.has(hash) || blobs.has(hash)) throw new Error('Pack');
    blobs.set(hash, file.slice(offset, offset+bytes));
    offset += bytes;
  }
  if (offset !== file.size) throw new Error('Size');
  return blobs;
}

export async function checkedBytes(pack, signal, bundle) {
  const blob = bundle?.get(pack.sha256);
  const data = blob ? await blob.arrayBuffer() : await fetch(pack.url, {
    signal, credentials: 'omit', redirect: 'error', referrerPolicy: 'no-referrer'
  }).then(response => {
    if (!response.ok || Number(response.headers.get('content-length')) > pack.bytes) throw new Error('Asset unavailable');
    return response.arrayBuffer();
  });
  signal.throwIfAborted();
  if (data.byteLength !== pack.bytes || hex(await crypto.subtle.digest('SHA-256', data)) !== pack.sha256) {
    throw new Error('Unverified bytes');
  }
  return data;
}

function frame(list) {
  const box = [0,1,2].map(i => [Math.min(...list.map(p => p.bounds[0][i])), Math.max(...list.map(p => p.bounds[1][i]))]);
  const center = box.map(([a,b]) => (a+b)/2);
  const [width, height, depth] = box.map(([a,b]) => b-a);
  return {center, width: Math.hypot(width, depth) * 1.08, height: height * 1.11};
}

// Limit the initial camera to the adjacent ends. This is only a framing
// heuristic and never enters any mesh, measurement or motion transform.
function groupFrame(group,byId) {
  const joint = group.id.split('-')[0];
  const slice = (id,lower,fraction) => {
    const [lo,hi] = byId.get(id).bounds.map(v => v.slice());
    const span = hi[1] - lo[1];
    if (lower) hi[1] = lo[1] + span*fraction;
    else lo[1] = hi[1] - span*fraction;
    return {bounds:[lo,hi]};
  };
  const proximal = group.proximal.map(k => slice(k,true,
    joint === 'hip' || joint === 'shoulder' ? 1 : .32));
  const distal = group.distal.map(k => slice(k,false,joint === 'wrist' ? 1 : .35));
  const context = group.context.map(k => slice(k,true,joint === 'wrist' ? .32 : 1));
  return frame([...proximal,...distal,...context]);
}

function marker(id, name, u, v) {
  const mark = $('marker');
  mark.hidden = true;
  if (!id || u === undefined) return;
  const w = $('volume').clientWidth, h = $('volume').clientHeight;
  const x = u*w, y = v*h, width = Math.min(w-24, name.length*13 + 20);
  const right = x < w * .48, left = right ? w-width-12 : 12;
  const end = right ? left : left+width;
  const cy = Math.max(75, Math.min(h-75, y + (y < h/2 ? -46 : 46)));
  mark.querySelector('circle').setAttribute('cx', x);
  mark.querySelector('circle').setAttribute('cy', y);
  mark.querySelector('polyline').setAttribute('points', [x,y,(x+end)/2,cy,end,cy].join(' '));
  mark.querySelector('g').setAttribute('transform', 'translate(' + left + ',' + (cy-14) + ')');
  mark.querySelector('rect').setAttribute('width', width);
  mark.querySelector('text').textContent = name;
  mark.hidden = false;
}

function swatch(color) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg','svg');
  svg.setAttribute('aria-hidden','true');
  svg.setAttribute('width',12);
  svg.setAttribute('height',12);
  const dot = document.createElementNS(svg.namespaceURI, 'circle');
  dot.setAttribute('cx',6);
  dot.setAttribute('cy',6);
  dot.setAttribute('r',5);
  dot.setAttribute('fill','#' + color.toString(16).padStart(6,'0'));
  svg.append(dot);
  return svg;
}

const normalized = value => value.normalize('NFKC').trim().toLowerCase().replace(/\s+/g,' ');

export function studyLookup({guides = [],legs = []} = {}) {
  const notes = new Map(), names = new Map(), codes = new Map(), cautions = new Map();
  for (const [terms,note,ids,leg] of guides) {
    for (const term of terms) notes.set(normalized(term), {note,ids,leg});
    if (leg) cautions.set(leg,note);
  }
  for (const [id,zh,en] of legs) {
    codes.set(id,{zh,en});
    for (const name of [zh,en]) names.set(normalized(name),id);
  }
  return entered => {
    const query = normalized(entered);
    const prefix = query.match(/^(左侧?|右侧?|left |right )/);
    const key = prefix ? query.slice(prefix[0].length).trim() : query;
    const info = notes.get(key);
    const code = key.toUpperCase();
    let side = prefix ? (/^左|^left/.test(prefix[0]) ? 'left' : 'right') : '';
    let leg = info?.leg || names.get(key);
    if (!prefix && codes.has(code.replace(/^L-/,''))) {
      side = code.startsWith('L-') ? 'left' : 'right';
      leg = code.replace(/^L-/,'');
    }
    const links = [];
    if (leg && codes.has(leg)) {
      const {zh} = codes.get(leg);
      if (side !== 'left') links.push(['右腿教学 · ' + zh, 'leg', leg]);
      if (side !== 'right') links.push(['左腿镜像 · ' + zh, 'leftleg', 'L-' + leg]);
    }
    return {side,note:info?.note || cautions.get(leg) || '',ids:info?.ids || [],links};
  };
}

function renderGuide(frag, note, links) {
  const box = document.createElement('div');
  box.className = 'ana-guide';
  box.setAttribute('role','status');
  if (note) box.append(note);
  if (links.length) {
    const desc = document.createElement('p');
    desc.textContent = '以下为独立教学示意，在新标签页打开。';
    box.append(desc);
    for (const [title,atlas,structure] of links) {
      const link = document.createElement('a');
      link.href = '/anatomy?' + new URLSearchParams({atlas,structure});
      link.target = '_blank';
      link.rel = 'noopener';
      link.textContent = title;
      box.append(link);
    }
  }
  const status = document.createElement('small');
  status.textContent = '待医学审核';
  box.append(status);
  frag.append(box);
}

export async function start(config, viewer, layerNames, palette, atlasPalette) {
  for (const button of document.querySelectorAll('[data-view]')) {
    button.setAttribute('aria-pressed','false');
    button.onclick = () => location.assign('/anatomy' + nav[button.dataset.view]);
  }
  $('mri').onclick = () => location.assign('/anatomy?atlas=mri');
  $('wholeAtlas').setAttribute('aria-pressed','true');
  const response = await fetch(config.url);
  if (!response.ok) throw new Error('No catalogue');
  const {parts, packs, joints = [], alternatives = [], lookup} = await response.json();
  const studyTip = studyLookup(lookup);
  const byId = new Map(parts.map(p => [p.id, p]));
  // Long forearm muscles and vessels reach the hand. Include their original
  // surfaces with a small wrist margin and frame the hand, not the full arm.
  const wristLimit = Math.max(...parts.filter(p => p.region === 'hand' && p.layer === 'bone')
    .map(p => p.bounds[1][1])) + .02;
  const peer = p => p.stage === 'comparison';
  const main = parts.filter(p => !peer(p));
  const regions = presets.filter(([id,,test]) => {
    if (['trunk','spine','thorax','upper','leftarm','rightarm','head','neck','organs','surface'].includes(id)) {
      const stage = ({spine:'trunk', thorax:'trunk', leftarm:'upper', rightarm:'upper', neck:'head'})[id] || id;
      if (!main.some(p => p.stage === stage)) return false;
    }
    return main.some(test);
  }).map(([id,name,include]) => {
    const test = p => !peer(p) && include(p);
    if (!['lefthand','righthand','hands'].includes(id)) return [id,name,test];
    return [id,name,p => test(p) || (!peer(p) && p.region === 'arm' && p.bounds[0][1] <= wristLimit &&
      (id === 'hands' || p.side + 'hand' === id))];
  });
  const grouping = new Map();
  for (const group of joints) {
    const members = new Set([...group.proximal,...group.distal,...group.context]);
    regions.push([group.id,group.zh + ' · 骨组',p => members.has(p.id)]);
    grouping.set(group.id, group);
  }
  for (const [id,name,keys] of companionPresets) {
    const include = p => peer(p) && keys.includes(p.region);
    if (parts.some(include)) regions.push([id,'3.0 · ' + name,include]);
  }
  const initial = byId.get(params.get('structure'));
  const area = $('bodyRegion'), depth = $('bodyDepth');
  const events = $('stageStatus'), info = $('modelInfo'), canvas = $('volume');
  const panel = canvas.closest('.ana-screen'), stage = panel.parentElement;
  const filter = $('filter'), orient = $('angle'), dialog = $('theatre');
  const labels = {...layerNames, cartilage:'软骨与椎间盘', dental:'恒牙', soft:'局部软组织', organ:'内脏', tendon:'肌腱', membrane:'膜', fascia:'筋膜'};
  const state = {atlas:true, solo:false, opacity:new Map(), hidden:new Set(), labels:true, highlight:null,
    selected:null, reveal:false, pierce:false, teaching:false};
  const color = (layer, id) => {
    const p = byId.get(id);
    if (layer === 'skin') return p?.color || 0x71b8b2;
    if (layer === 'dental') return p?.color || 0xf5e6ce;
    if (layer === 'soft') return p?.color || 0xc48677;
    if (layer === 'organ') return p?.color || 0xbb6962;
    return (state.atlas ? atlasPalette : palette)[p?.vein ? 'vein' : layer] ?? 0xadc7c6;
  };
  let mode = params.get('source') === 'bp' ? 'source' : 'display';
  let scene, controller, local, box, regional = [], active = [], layers = new Set();
  let running = false, visible = false, depthLimit, requestedAngle = 'front';
  let canFetch = config.ready || ['127.0.0.1','localhost','[::1]'].includes(location.hostname);
  // Some source tendons and their muscles share almost the same surface.
  // Preserve explicit hides when comparing either structure in the directory.
  let suppressed = new Set();
  function resolveSurfaces() {
    suppressed = new Set();
    for (const pair of alternatives) {
      if (pair.every(k => active.includes(byId.get(k)) && !state.hidden.has(k))) {
        suppressed.add(state.selected === pair[1] ? pair[0] : pair[1]);
      }
    }
  }
  const style = () => scene.style(suppressed.size ?
    {...state, hidden:new Set([...state.hidden,...suppressed])} : state);
  let activeParts = new Set();
  const show = p => activeParts.has(p) && !state.hidden.has(p.id) && !suppressed.has(p.id) &&
    (!state.solo || state.selected === p.id);
  const pressed = (id, value) => $(id).setAttribute('aria-pressed', String(value));
  const areaName = () => area.selectedOptions[0].textContent;
  const comparison = () => regional[0]?.stage === 'comparison';
  const release = () => comparison() ? 'BP3D 3.0' : 'BP3D 4.0';
  for (const [id,name] of regions) area.add(new Option(name,id));
  for (const asset of packs) {
    asset.url = '/api/anatomy-model?sha=' + asset.sha256;
    asset.read = signal => checkedBytes(asset, signal, local);
  }
  $('anatomyMain').setAttribute('data-regional','');
  $('bodyBar').hidden = info.hidden = $('limits').hidden = false;
  $('quality').setAttribute('aria-label','肌肉与局部静脉展示面和源面对照');
  $('fine').textContent = '展示面';
  $('lite').textContent = '源面';
  $('filter').placeholder = '全身搜索 · 中文、英文或 ID';
  // Match exact regional opacities even for thin translucent surfaces.
  $('alpha').step = '1';
  $('footAngles').hidden = $('surfaces').hidden = true;
  $('sides').label = '侧面';
  orient.querySelector('[value="lateral"]').textContent = '右侧观';
  orient.querySelector('[value="medial"]').textContent = '左侧观';
  for (const angle of ['quarter','top','bottom']) {
    orient.querySelector('[value="' + angle + '"]').hidden = false;
  }
  orient.querySelector('[value="top"]').textContent = '上方观';
  orient.querySelector('[value="bottom"]').textContent = '下方观';
  $('finishNote').textContent = '教学材质 · 肌肉纹理按形状主轴示意 · 待医学审核';
  $('orientation').textContent = '分区图谱';
  $('membrane').textContent = '膜';
  $('cartilage').textContent = '软骨';
  $('focusKnee').textContent = '聚焦所选结构';
  $('textOnly').querySelector('div').hidden = true;
  for (const layer of ['dental','soft']) {
    if (!parts.some(p => p.layer === layer)) continue;
    const button = document.createElement('button');
    button.id = layer;
    button.textContent = labels[layer];
    button.hidden = true;
    $('layers').append(button);
  }
  const buttons = [...$('layers').querySelectorAll('button')];
  const search = new Map(parts.map(p => [p.id, [p.zh,p.en,p.id,p.representation,p.aliases,peer(p) ? '3.0 对照' : '4.0',...(p.otherRepresentations || []),...p.elements].join(' ').toLowerCase()]));
  for (const g of joints) {
    for (const k of [...g.proximal,...g.distal,...g.context]) {
      search.set(k, search.get(k) + ' ' + g.zh + ' ' + g.id);
    }
  }

  // A change in visibility or selection need not replace the whole directory.
  // Keeping the original button also preserves keyboard focus and scroll.
  let directory;
  function updateRows(rows) {
    for (const row of rows) {
      const {p,button,tag,inside} = row;
      const current = state.selected === p.id;
      if (current !== row.current) {
        row.current = current;
        button.setAttribute('aria-current',String(current));
      }
      const note = !inside ? '转到' : !show(p) ? '未显示' : current ? '已选' : '';
      if (note !== row.note) {
        row.note = note;
        tag.textContent = note;
      }
    }
  }

  function list() {
    const query = normalized(filter.value);
    if (directory && directory.query === query && directory.regional === regional && directory.atlas === state.atlas) {
      updateRows(directory.rows);
      return;
    }
    const rows = [], members = new Set(regional);
    const {note,links,ids,side} = studyTip(query);
    const recommended = ids.map(id => byId.get(id)).filter(p => p && (!side || p.side === side));
    const matches = query ? parts.filter(p => !recommended.includes(p) && search.get(p.id).includes(query)) : regional;
    const all = $('parts'), scroll = all.scrollTop, frag = document.createDocumentFragment();
    $('count').textContent = (query ? '全身 · ' : '') + (matches.length + recommended.length) + ' 项' +
      (links.length ? ' · 教学 ' + links.length : '');
    if (note || links.length) renderGuide(frag,note,links);
    const groups = Object.entries(labels).map(([layer,label]) => [label,matches.filter(p => p.layer === layer)]);
    if (recommended.length) groups.unshift([peer(recommended[0]) ? '3.0 对照' : '4.0 主版',recommended]);
    for (const [label,group] of groups) {
      if (!group.length) continue;
      const heading = document.createElement('h3');
      heading.textContent = label + ' · ' + group.length;
      frag.append(heading);
      for (const p of group) {
        const button = document.createElement('button');
        button.dataset.id = p.id;
        const name = document.createElement('small'), tag = document.createElement('span');
        name.lang = 'en';
        name.textContent = (peer(p) ? '3.0 · ' : '') + p.en;
        rows.push({p,button,tag,inside:members.has(p)});
        button.append(swatch(color(p.layer,p.id)),p.zh,name,tag);
        frag.append(button);
      }
    }
    if (!matches.length && !recommended.length && !note && !links.length) {
      const note = document.createElement('p');
      note.textContent = '未收录匹配项。可试用英文原名或 FMA 编号。';
      frag.append(note);
    }
    updateRows(rows);
    directory = {query,regional,atlas:state.atlas,rows};
    all.replaceChildren(frag);
    all.scrollTop = scroll;
  }

  function detail() {
    const p = byId.get(state.selected);
    $('partName').textContent = $('textName').textContent = p.zh;
    $('partEnglish').textContent = $('textEnglish').textContent = p.en;
    $('detailType').textContent = stageName[p.stage] + ' / ' + (p.stage === 'neuro' && p.layer === 'organ' ? '脑与脑室' : labels[p.layer]) +
      (p.depth === 'deep' ? ' · 深组' : p.depth === 'superficial' ? ' · 浅组' : '') +
      (show(p) ? '' : ' · 未显示');
    $('fma').textContent = p.id;
    $('representation').textContent = [p.representation,...(p.otherRepresentations || [])].join(' / ');
    $('elements').textContent = p.elements.join(' · ');
    const notes = p.reviewNote ? [p.reviewNote] : [];
    if (contact) notes.push('仅显示两项，点「互换」可切换半透明的一侧。交会位置与性质待医学审核。');
    if (p.layer === 'skin') notes.push('整体体表示意，半透明显示。没有分区切割，不代表与各深层结构精确贴合。');
    if (p.stage === 'neuro' && p.layer === 'organ') {
      if (area.value === 'core') notes.push('本视图默认将两侧大脑白质设为半透明，可逐项调节。');
      notes.push('按来源显示脑组织和腔隙，交会与边界待核。');
      if (p.region === 'ventricles') notes.push('腔隙及相关结构按原分割显示，不能判断脑脊液通行。');
    }
    const pair = alternatives.find(ids => ids.includes(p.id));
    if (pair) notes.push('与' + byId.get(pair.find(k => k !== p.id)).zh + '有重合面，点选目录可分别查看。');
    if (grouping.has(area.value)) notes.push('骨组含邻近参照骨，未设置运动轴。可缩小查看整块骨。');
    if (p.held) notes.push('重复、位置异常或待核实的源片段已隔离。');
    if (p.otherRepresentations?.length) notes.push('索引与源文件的 BP 编号不同，二者均列出。');
    if (p.region === 'heart') notes.push('左右按心腔或源瓣名区分。心腔显示为空间铸型，重合处可用单显或单独隐藏。');
    if (p.region === 'airway') notes.push('仅示气道，未含肺实质。部分支气管源名未标侧，侧别按源坐标待核。');
    if (p.region === 'liver') notes.push('源肝分块存在重合与编号疑点，请勿据此判断肝段。');
    if (p.region === 'gut') notes.push('胃肠道有缺段，肠管仅按源标记合组。');
    if (p.region === 'renal') notes.push('源分辨率有限，管腔衔接和末端未经确认。');
    if (p.stage === 'head' && p.layer === 'vessel') notes.push('颈部血管有缺段，迷走神经未收录。');
    if (p.layer === 'dental') notes.push('按来源保留 28 颗恒牙，未收录第三磨牙。');
    if (p.region === 'lungs3') notes.push('肺叶、气管与支气管按 3.0 版独立展示，未证实支气管各段的连通性。');
    if (p.region === 'hand' && p.side === 'both') notes.push('双侧血管共用一个源编号，合并显示。');
    if (p.stage === 'upper' && p.layer === 'bone') notes.push('臂丛主要分支未收录，手部肌腱不作独立止点标注。');
    if (p.region === 'floor') notes.push('源库缺独立尾骨。腱弓与周围结构的交会及肌肉附着待核。');
    if (p.region === 'pelvis' && p.aliases) notes.push('髂骨、坐骨、耻骨与髋臼位于同一髋骨网格，不能单独剥离。');
    if (p.layer === 'muscle') {
      if (p.region === 'arm' && ['lefthand','righthand','hands'].includes(area.value)) {
        notes.push('前臂延伸到腕手的结构保留全长，缩小可查看近端。');
      }
      if (mode === 'display') {
        notes.push(peer(p) ? '可选「基准面」对照修整前的网页网格。' : '展示面尝试修整肌肉交界，可选「源面」对照。');
        if (p.volumeRatio != null && p.volumeRatio < .9) notes.push('网格体积估计约保留 ' + (100*p.volumeRatio).toFixed(1) + '%。');
        if (p.shapeFlags?.length) notes.push(p.shapeFlags.join('、') + '。');
      }
      notes.push('深浅分组与沿形状主轴生成的纹理仅供观察。');
    } else if (['vessel','nerve'].includes(p.layer)) {
      if (p.routeShiftMm && mode === 'display') {
        notes.push('静脉展示面局部让位，最大位移约 ' + p.routeShiftMm.toFixed(2) + ' mm，可切换源面。交会和连续性待复核。');
      } else notes.push(peer(p) ? '按基准面显示，边界待复核。' : '按源面显示，交会、分支及连续性待复核。');
      const nearby = p.course?.[mode];
      if (nearby) {
        const [bones,muscles] = nearby;
        const names = ids => ids.slice(0,3).map(id => byId.get(id).zh).join('、') +
          (ids.length > 3 ? '等 ' + ids.length + ' 项' : '');
        if (bones.length) notes.push('与骨面相交（' + names(bones) + '），请核对分支与骨孔。');
        if (muscles.length) notes.push('与肌肉表面相交（' + names(muscles) + '），请核对入肌或穿插。');
      }
    }
    notes.push(peer(p) ? 'BodyParts3D 3.0 · 与 4.0 分开显示。部分网页基准面已简化，位置和形态待医学审核。' :
      'BodyParts3D 4.0 · 独立坐标，不与左右腿教学模型叠加。');
    $('scope').textContent = notes.join('');
    $('hidePart').textContent = show(p) ? '隐藏' : '显示';
    $('solo').textContent = state.solo ? '退出单显' : '单独显示';
    pressed('solo',state.solo);
    $('alpha').value = state.opacity.get(p.id) ?? 100;
    $('alphaValue').textContent = $('alpha').value + '%';
  }

  function draw() {
    resolveSurfaces();
    const enabled = visible && !running;
    $('orientation').hidden = $('textOnly').hidden = visible;
    $('partTools').hidden = $('focusKnee').hidden = !enabled;
    $('focusKnee').disabled = !show(byId.get(state.selected));
    for (const key of ['angle','labels','finish','expand']) $(key).hidden = !enabled;
    panel.querySelector('.ana-camera').hidden = !enabled;
    $('finish').textContent = state.atlas ? '纯色' : '材质';
    $('lite').textContent = comparison() ? '基准面' : '源面';
    $('expandedSource').textContent = areaName() + ' · ' + release() + ' · ' +
      (mode === 'source' ? $('lite').textContent : '展示面');
    pressed('labels',state.labels);
    pressed('fine',mode === 'display');
    pressed('lite',mode === 'source');
    $('quality').hidden = !regional.some(p => p.layer === 'muscle' || p.routeShiftMm);
    for (const button of buttons) {
      button.hidden = !regional.some(p => p.layer === button.id);
      pressed(button.id,layers.has(button.id));
      button.disabled = layers.size === 1 && layers.has(button.id);
    }
    $('peel').hidden = !enabled || !layers.has('skin');
    $('pierce').hidden = !enabled || !layers.has('bone') || layers.size === 1 || state.solo;
    pressed('pierce', state.pierce);
    $('marker').hidden = true;
    $('contactDot').hidden = true;
    list();
    detail();
    if (enabled) style();
  }

  function resetAngle(angle) {
    requestedAngle = angle;
    orient.value = angle;
    if (visible) scene.orient(angle,'right',null,box);
  }

  function adjustSelection() {
    if (!active.some(p => p.id === state.selected)) {
      const first = ({head:'FMA52734',skull:'FMA52734',neck:'FMA13408',orbit:'FMA50875',
        surface:'FMA7163',brain:'FMA67944',core:'FMA86464',cortex:'FMA72661',brainstem:'FMA67943',
        ventricles:'FMA78454',organs:'FMA13884',heart:'FMA13884',airway:'FMA7394',renal:'FMA7204',gut:'FMA7148',
        face3:'BP3-FMA46841',jaw3:'BP3-FMA49001',wall3:'BP3-FMA13377',dorsal3:'BP3-FMA13358',
        trunk3:'BP3-FMA13377',lungs3:'BP3-FMA7333',viscera3:'BP3-FMA7197',
        chest3:'BP3-FMA7486',cranial:'FMA3941',trunk:'FMA7486',thorax:'FMA7486',upper:'FMA23130'})[area.value] || 'FMA16586';
      state.selected = (active.find(p => p.id === first) || active[0]).id;
      state.highlight = null;
      state.solo = false;
    }
  }

  async function load(reset = false) {
    controller?.abort();
    controller = new AbortController();
    const {signal} = controller;
    active = regional.filter(p => layers.has(p.layer) && (!depthLimit || p.layer !== 'muscle' || p.depth === depthLimit));
    if (!active.length) {
      depthLimit = null;
      active = regional.filter(p => layers.has(p.layer));
    }
    activeParts = new Set(active);
    adjustSelection();
    const ids = new Set(active.map(p => p.id));
    const required = packs.filter(pack => (pack.version === 'shared' || pack.version === mode) &&
      pack.parts.some(id => ids.has(id)));
    const size = metric(required.reduce((sum, p) => sum + p.bytes, 0));
    info.textContent = areaName() + ' · ' + active.length + ' 项 · ' + size + ' · ' +
      (local ? '本地分包 · ' : '') + release() + ' · 待医学审核';
    running = true;
    if (reset) visible = false;
    canvas.hidden = !visible;
    events.textContent = '载入分包…';
    draw();
    if (!local && !canFetch) {
      events.textContent = '';
      info.textContent = '云端分包尚未核验。可用「本地包」选择配套 .a3d 文件，仅读取本机内容。';
      $('nextPart').parentElement.hidden = false;
      $('previousPart').textContent = '打开本地包';
      $('nextPart').textContent = '尝试云端';
      running = false;
      return;
    }
    $('nextPart').parentElement.hidden = true;
    try {
      if (!scene) {
        const {makeViewer} = await import(viewer);
        signal.throwIfAborted();
        scene = makeViewer(canvas,id => {
          if (!running && id) choose(byId.get(id),false);
        }, () => {
          controller?.abort();
          visible = running = false;
          canvas.hidden = true;
          events.textContent = '三维环境已中断，请刷新。';
          draw();
        }, (id,u,v) => marker(state.labels && id, byId.get(id)?.zh, u,v),
        () => { orient.value = requestedAngle = 'free'; }, color, byId, projectSample);
      }
      if (reset || !box) {
        const group = grouping.get(area.value);
        const focus = area.value === 'hips' ? 'pelvis' :
          ['lefthand','righthand','hands'].includes(area.value) ? 'hand' : null;
        box = contact ? siteFrame() : group ? groupFrame(group,byId) : frame(focus ? regional.filter(p => p.region === focus) : regional);
      }
      const model = {...box, fine:true, regional:true, packs:required, ids};
      await scene.show(model,[...layers],signal,false,false);
      signal.throwIfAborted();
      visible = true;
      running = canvas.hidden = false;
      events.textContent = '';
      if (reset) resetAngle(requestedAngle === 'free' ? 'front' : requestedAngle);
      draw();
    } catch (error) {
      if (signal.aborted) return;
      controller.abort();
      canvas.hidden = true;
      running = visible = false;
      events.textContent = '';
      const problem = local ? '本地分包校验或三维载入失败' : '分包或三维环境不可用';
      info.textContent = problem + '。目录仍可查阅，可重新选择 .a3d 文件或重试。';
      $('nextPart').parentElement.hidden = false;
      $('previousPart').textContent = '打开本地包';
      $('nextPart').textContent = '重试';
      draw();
    }
  }

  function setDepth(name) {
    if (!Object.hasOwn(tissue,name) || !regional.some(tissue[name]) ||
        (matches[name] && !regional.some(matches[name]))) name = 'combined';
    if (!regional.some(tissue[name])) name = 'organ';
    depth.value = name;
    layers = new Set(regional.filter(tissue[name]).map(p => p.layer));
    depthLimit = ['superficial','deep'].includes(name) ? name : null;
    state.hidden.clear();
    state.opacity.clear();
    for (const p of regional) if (p.alpha) state.opacity.set(p.id,p.alpha);
    if (area.value === 'core') {
      for (const id of ['FMA260791','FMA260794']) state.opacity.set(id,16);
    }
    if (area.value === 'floor' && name !== 'bone') {
      for (const p of regional) if (p.layer === 'bone') state.opacity.set(p.id,24);
    }
    if (name === 'routes') {
      for (const p of regional) if (p.layer === 'bone') state.opacity.set(p.id,20);
    }
    state.solo = state.reveal = state.pierce = false;
    state.highlight = null;
  }

  let contact, contactVersion = 0, contactList, primary = 0;
  const contactGroup = $('contactGroup'), contactPair = $('contactPair'), contactSite = $('contactSite');
  const contactBar = $('contactBar'), contactError = $('contactError');
  const keyFor = row => row[0] + '~' + row[1];
  const caption = row => byId.get(row[0]).zh + ' × ' + byId.get(row[1]).zh;

  // A projection of a tested triangle intersection can lie behind
  // a nearer surface. Keep the visible-surface name label separate.
  function projectSample(project) {
    const dot = $('contactDot');
    const site = contact?.[5][Number(contactSite.value)-1];
    const visiblePair = site?.length === 10 && !running && visible && state.labels &&
      mode === 'display' && regional.every(p => show(p) && state.opacity.get(p.id) !== 0);
    const point = visiblePair && project(site.slice(7).map(i => i/1000000));
    dot.hidden = !point;
    if (point) {
      dot.style.left = (100*point[0]) + '%';
      dot.style.top = (100*point[1]) + '%';
    }
  }

  function siteFrame() {
    const site = contact?.[5][Number(contactSite.value)-1];
    return site ? crossingFrame(site) : frame(regional);
  }

  function annotateContact() {
    if (!contact) return;
    const [a,b,,before,after,sites] = contact;
    const number = Number(contactSite.value);
    const where = number ? '局部 ' + number + ' 含 ' + sites[number-1][0] + ' 对。' : '';
    $('contactText').textContent = caption(contact) + ' · ' + (comparison() ? '基准面 ' : '源面 ') +
      before + '、展示面 ' + after + ' 对三角面交会。' + where +
      (sites[number-1]?.length === 8 ? '本组仅有退化面记录，未证实交点。' :
        mode === 'display' && sites[number-1]?.length === 10 ?
          '白环标一处交会投影，可能被遮挡。随标注开关。' : '按展示面取景，非穿入深度。');
    const link = new URLSearchParams({atlas:'whole',contact:a+'~'+b,patch:String(number)});
    if (mode === 'source') link.set('source','bp');
    $('contactLink').href = '/anatomy?' + link;
  }

  function closeContacts() {
    contactVersion++;
    contact = null;
    contactBar.hidden = contactError.hidden = contactGroup.hidden = true;
    depth.hidden = false;
  }

  function emphasize(which) {
    primary = which;
    const front = regional[primary], other = regional[1-primary];
    state.selected = state.highlight = front.id;
    state.opacity.set(front.id,100);
    state.opacity.set(other.id,other.layer === 'skin' ? 35 : 45);
    state.solo = state.pierce = state.reveal = false;
    state.hidden.clear();
  }

  function setContact(row,patch=1) {
    contact = row;
    area.value = 'contacts';
    contactBar.hidden = contactGroup.hidden = false;
    contactError.hidden = depth.hidden = true;
    regional = row.slice(0,2).map(k => byId.get(k));
    setDepth('combined');
    layers = new Set(regional.map(p => p.layer));
    depthLimit = null;
    depth.value = 'custom';
    emphasize(row[2] === 7 ? 1 : 0);
    filter.value = '';
    $('parts').scrollTop = 0;
    contactPair.value = keyFor(row);
    contactSite.replaceChildren(new Option('两项全貌','0'),...row[5].map(([count],i) =>
      new Option('局部 ' + (i+1) + '/' + row[5].length + ' · ' + count + ' 对三角面',String(i+1))));
    contactSite.value = Number.isInteger(patch) && patch >= 0 && patch <= row[5].length ? String(patch) : '1';
    annotateContact();
    requestedAngle = 'quarter';
    return load(true);
  }

  function listContacts(key,patch) {
    const rows = contactList.get(contactGroup.value);
    contactPair.replaceChildren(...rows.map((r,i) => new Option((i+1) + '/' + rows.length + ' ' + caption(r),keyFor(r))));
    const row = (key && rows.find(r => keyFor(r) === key)) || rows[0];
    $('contactPrev').disabled = $('contactNext').disabled = rows.length < 2;
    return setContact(row,patch);
  }

  async function openContacts(key,patch) {
    const version = ++contactVersion;
    contactError.hidden = true;
    if (!contactList) {
      try {
        const response = await fetch(config.crossings,{credentials:'omit',redirect:'error'});
        if (!response.ok) throw new Error('No crossing catalogue');
        const data = await response.json();
        if (version !== contactVersion) return;
        const groups = new Map();
        for (const row of data.pairs) {
          const group = crossingGroup(row,byId);
          if (!groups.has(group)) groups.set(group,[]);
          groups.get(group).push(row);
        }
        if (!groups.size) throw new Error('No crossing cases');
        contactGroup.replaceChildren(...[...groups].map(([name]) =>
          new Option(name,name)));
        contactList = groups;
      } catch {
        if (version !== contactVersion) return;
      }
    }
    const entry = key && contactList && [...contactList].find(([,rows]) => rows.some(r => keyFor(r) === key));
    if (!contactList || (key && !entry)) {
      configure(regions[0][0]);
      contactError.textContent = contactList ? '本版未列出这对交会，已返回骨盆。' : '交会索引读取失败，已返回骨盆。可重新选择交会复核。';
      contactError.hidden = false;
      return load(true);
    }
    if (entry) contactGroup.value = entry[0];
    return listContacts(key,patch);
  }

  if (config.crossings) {
    area.add(new Option('交会复核','contacts'),1);
    $('contactSwap').onclick = () => {
      const missing = regional.some(p => !active.includes(p));
      layers = new Set(regional.map(p => p.layer));
      emphasize(1-primary);
      if (missing || running) return load();
      draw();
    };
    contactGroup.onchange = () => listContacts();
    contactPair.onchange = () => setContact(contactList.get(contactGroup.value)[contactPair.selectedIndex]);
    contactSite.onchange = () => {
      box = siteFrame();
      annotateContact();
      if (visible && !running) resetAngle('quarter');
    };
    for (const [id,step] of [['contactPrev',-1],['contactNext',1]]) $(id).onclick = () => {
      const rows = contactList.get(contactGroup.value);
      setContact(rows[(contactPair.selectedIndex + rows.length + step) % rows.length]);
    };
  }

  function configure(region, name, part) {
    closeContacts();
    const entry = regions.find(([id]) => id === region) || regions[0];
    area.value = entry[0];
    regional = parts.filter(entry[2]);
    if (regional.some(p => peer(p) !== comparison())) throw new Error('Mixed releases');
    for (const option of depth.options) {
      const test = matches[option.value];
      option.hidden = test ? !regional.some(test) : option.value === 'combined' && !regional.some(tissue.combined);
    }
    const organLabel = regional.some(p => p.stage === 'neuro') ?
      (regional.some(p => p.stage === 'organs') ? '内脏与脑' : '脑与脑室') : '内脏';
    labels.organ = organLabel;
    $('organ').textContent = organLabel;
    depth.querySelector('[value="organ"]').textContent = organLabel;
    $('cartilage').textContent = regional.some(p => p.layer === 'cartilage' && ['spine','spine3'].includes(p.region)) ? '软骨与椎间盘' : '软骨';
    depth.querySelector('[value="bone"]').textContent = regional.some(p => p.layer === 'dental') ? '骨与恒牙' : '骨性结构';
    setDepth(name || (area.value === 'organs' ? 'organ' : grouping.has(area.value) ? 'bone' : 'combined'));
    if (area.value === 'surface' && (!name || name === 'combined')) {
      layers.add('skin');
      depth.value = 'custom';
    }
    state.selected = part?.id || null;
    if (part) {
      if (!layers.has(part.layer) || (part.depth && depthLimit && part.depth !== depthLimit)) {
        depthLimit = null;
        depth.value = 'custom';
      }
      layers.add(part.layer);
      state.highlight = part.id;
      state.reveal = part.layer !== 'skin';
    }
    $('parts').scrollTop = 0;
  }

  function where(p) {
    if (peer(p)) return ({skull3:'face3',face3:'face3',jaw3:'jaw3',wall3:'wall3',
      lungs3:'lungs3',viscera3:'viscera3',dorsal3:'dorsal3'})[p.region] || 'trunk3';
    if (p.layer === 'skin') return 'surface';
    if (p.layer === 'organ') return p.region;
    if (p.region === 'hand') return p.side === 'both' ? 'hands' : p.side + 'hand';
    if (p.stage === 'upper' && ['left','right'].includes(p.side)) return p.side + 'arm';
    if (p.region === 'orbit' || p.region === 'ocular') return 'orbit';
    if (p.region === 'skull') return 'skull';
    if (p.region === 'pelvis' || p.region === 'floor') return p.region;
    if (p.region === 'leg') return p.side + 'leg';
    return p.stage;
  }

  async function choose(p, fromList) {
    if (!p) return;
    const change = !regional.includes(p);
    const wasSolo = state.solo;
    if (change) configure(where(p), null, p);
    if (!layers.has(p.layer) || (depthLimit && p.layer === 'muscle' && p.depth !== depthLimit)) {
      layers.add(p.layer);
      depthLimit = null;
      depth.value = 'custom';
    }
    state.hidden.delete(p.id);
    state.selected = state.highlight = p.id;
    state.solo = state.pierce = false;
    state.reveal = !contact && fromList && p.layer !== 'skin' && layers.size > 1;
    if (running || change || !active.includes(p)) await load(change);
    else {
      if (wasSolo) resetAngle(requestedAngle);
      draw();
    }
    if (fromList && matchMedia('(max-width:999px)').matches) $('anatomyMain').scrollIntoView();
    if (!fromList && !filter.value) {
      const row = $('parts').querySelector('[aria-current=true]');
      if (row) $('parts').scrollTop = row.offsetTop - row.parentElement.offsetTop - 60;
    }
  }

  function selectRegion() {
    filter.value = '';
    if (area.value === 'contacts') {
      if (contact) return setContact(contact,Number(contactSite.value));
      return openContacts();
    }
    configure(area.value);
    requestedAngle = area.value === 'dorsal3' ? 'back' : 'front';
    load(true);
  }
  area.onchange = selectRegion;
  depth.onchange = () => {
    setDepth(depth.value);
    load(true);
  };
  $('filter').oninput = () => { $('parts').scrollTop = 0; list(); };
  $('parts').onclick = event => {
    const id = event.target.closest('button')?.dataset.id;
    if (id) choose(byId.get(id),true);
  };
  $('lookup').onclick = () => { filter.focus(); filter.select(); };
  $('restore').onclick = selectRegion;
  $('homeView').onclick = () => {
    state.solo = state.reveal = state.pierce = false;
    resetAngle('front');
    draw();
  };
  $('focusKnee').onclick = () => { if (visible) scene.fit(state.selected); };
  $('larger').onclick = () => scene.zoom(1.25);
  $('smaller').onclick = () => scene.zoom(.8);
  orient.onchange = () => resetAngle(orient.value);
  $('labels').onclick = () => { state.labels = !state.labels; draw(); };
  $('finish').onclick = () => { state.atlas = !state.atlas; draw(); };
  $('expand').onclick = () => {
    if (dialog.open) return dialog.close();
    dialog.prepend(panel);
    $('expand').textContent = '收起';
    dialog.showModal();
    $('expand').focus({preventScroll:true});
  };
  dialog.onclose = () => {
    stage.prepend(panel);
    $('expand').textContent = '展开';
    $('expand').focus({preventScroll:true});
  };
  $('pierce').onclick = () => {
    state.pierce = !state.pierce;
    state.reveal = false;
    draw();
  };
  $('peel').onclick = () => $('skin').click();
  $('alpha').oninput = () => {
    state.opacity.set(state.selected,Number($('alpha').value));
    $('alphaValue').textContent = $('alpha').value + '%';
    style();
  };
  $('hidePart').onclick = () => {
    state.reveal = state.solo = false;
    if (state.hidden.has(state.selected)) state.hidden.delete(state.selected);
    else state.hidden.add(state.selected);
    draw();
  };
  $('solo').onclick = () => {
    state.hidden.delete(state.selected);
    state.reveal = state.pierce = false;
    state.solo = !state.solo;
    draw();
    if (state.solo) scene.fit(state.selected);
    else resetAngle(requestedAngle);
  };
  for (const btn of buttons) btn.onclick = () => {
    if (layers.has(btn.id)) {
      if (layers.size === 1) return;
      layers.delete(btn.id);
    } else layers.add(btn.id);
    depth.value = 'custom';
    state.reveal = state.solo = state.pierce = false;
    load();
  };
  for (const [id, variant] of [['fine','display'],['lite','source']]) $(id).onclick = () => {
    if (variant === mode) return;
    mode = variant;
    annotateContact();
    load();
  };
  $('openBundle').onclick = $('previousPart').onclick = () => $('bodyBundle').click();
  $('nextPart').onclick = () => { canFetch = true; load(true); };
  $('bodyBundle').onchange = async event => {
    const file = event.target.files[0];
    if (!file) return;
    event.target.value = '';
    try {
      local = await openBundle(file, packs);
      await load(true);
    } catch {
      info.textContent = '文件不匹配。请使用与本版目录配套的 .a3d 文件。此前的选择已保留。';
    }
  };
  if (config.crossings && params.has('contact')) {
    return openContacts(params.get('contact'),params.has('patch') ? Number(params.get('patch')) : 1);
  }
  const requested = params.get('region');
  const id = initial && !regions.find(([id,,test]) => id === requested && test(initial)) ? where(initial) : requested;
  configure(id,params.get('layers'),initial);
  const angle = params.get('angle') || (area.value === 'dorsal3' ? 'back' : 'front');
  if (['front','back','lateral','medial','quarter','top','bottom'].includes(angle)) requestedAngle = angle;
  await load(true);
}

// Bounds are tenths of a millimeter in the unmodified source coordinate frame.
// They frame nearby geometry. No inferred entry point or vessel centerline.
export function crossingFrame(site) {
  const span = [1,2,3].map(i => (site[i+3]-site[i])/10000);
  const center = [1,2,3].map(i => (site[i+3]+site[i])/20000);
  const diameter = Math.max(.024,Math.hypot(...span)*1.65);
  return {center,width:diameter,height:diameter};
}

export function crossingGroup(row,byId) {
  const [a,b,kind] = row;
  const x = byId.get(a), y = byId.get(b);
  if (!x || !y || (x.stage === 'comparison') !== (y.stage === 'comparison')) throw new Error('Wrong comparison');
  const label = ['肌肉与肌肉','肌肉与骨','肌肉与管道','管道之间','管道与骨','体表交会','盆底补充','器官与腔隙'];
  if (kind === 3) {
    if (x.layer === 'nerve' || y.layer === 'nerve') label[3] = x.layer === y.layer ? '神经之间' : '神经与血管';
    else label[3] = Boolean(x.vein) === Boolean(y.vein) ? (x.vein ? '静脉之间' : '动脉之间') : '动脉与静脉';
  }
  return (x.stage === 'comparison' ? '3.0 ' : '4.0 ') + label[kind];
}

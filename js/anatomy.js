(() => {
  'use strict';
  const $ = id => document.getElementById(id);
  const {parts, models, detailed, viewer, specimen, context, leg, plates, player, procedures, regional} = JSON.parse($('anatomyData').content.textContent);
  const params = new URLSearchParams(location.search);
  const procedure = params.get('procedure');
  if (Object.hasOwn(procedures, procedure)) {
    $('procedure').showModal();
    import(player).then(module => module.start(procedures[procedure].url, leg)).catch(() => {
      $('movieStatus').textContent = '演示加载失败，请刷新重试或返回解剖图谱。';
    });
    return;
  }
  const originalLeg = {...leg, support: null, routes: null, skin: null};
  const byId = new Map(parts.map(p => [p.id, p]));
  const views = {leg: '右下肢', leftleg: '左下肢镜像', context: '右膝长段', spl: '左膝', body: '全身骨架', right: '右膝', left: '左膝'};
  const layers = {bone: '骨骼', cartilage: '关节软骨', meniscus: '半月板', ligament: '韧带', pad: '脂肪体',
    tendon: '肌腱与髂胫束', retinaculum: '支持带', sheath: '腱鞘', muscle: '肌肉', membrane: '纤维膜', synovium: '滑膜',
    bursa: '滑囊与隐窝', vessel: '血管', nerve: '神经', skin: '皮肤', fascia: '筋膜', landmark: '表面标志'};
  const palette = {bone: 0xf4e3c4, muscle: 0xb64438, fascia: 0x7ca8d6, tendon: 0x7fa6cd,
    cartilage: 0x62d6cc, meniscus: 0x157a79, ligament: 0x9981d5, pad: 0xe59821,
    skin: 0xd59b78, vessel: 0xeb343f, vein: 0x3367d6, nerve: 0xffe04e, retinaculum: 0x71a982, sheath: 0x2cc7d3,
    membrane: 0xcb908b, synovium: 0xd76091, bursa: 0x42afd7, landmark: 0xf67229};
  const kinds = {region: '方位区', lamina: '薄层示意', boundary: '轮廓示意', course: '典型路径', variant: '变异路径'};
  const guides = parts.filter(p => p.guideType);
  const guideColors = {GDPF: 0xff8067, GDRF: 0x9fcff7, GDBL: 0xffa758, GDBS: 0xffcd87, GDOF: 0xf1b16f, GDJC: 0xffb35d,
    GDAS: 0xffb35d, GDPT: 0xfc7d6d, GDAT: 0xfc7d6d, GDFA: 0xfc7d6d, GDAR: 0xfc7d6d,
    GDDG: 0xfc7d6d, GDPN: 0xfc7d6d, GDPR: 0xffa339, GDCF: 0xffa339};
  const atlasPalette = {...palette, bone: 0xeed9b9, muscle: 0xb85140, tendon: 0x9ab8d4,
    cartilage: 0x83d1e3, ligament: 0x9882bc, retinaculum: 0x74a491, pad: 0xe5a33b};
  const picker = $('viewPicker'), menu = $('viewMenu'), layerPicker = $('layerPicker');
  const regionalView = regional && params.get('atlas') === 'whole';
  const viewRoutes = {spl: '', mri: '?atlas=mri', leg: '?atlas=leg', leftleg: '?atlas=leftleg', context: '?atlas=long',
    body: '?atlas=skeleton', right: '?structure=FMA24486', left: '?structure=FMA24487', whole: '?atlas=whole'};
  $('wholeAtlas').hidden = !regional;
  function markView(view) {
    if (picker.dataset.current === view) return;
    picker.dataset.current = view;
    for (const button of menu.querySelectorAll('[data-view]')) {
      const selected = button.dataset.view === view;
      button.setAttribute('aria-pressed', String(selected));
      if (selected) {
        $('currentView').textContent = button.textContent;
        picker.setAttribute('aria-label', '切换图谱，当前为' + button.textContent);
      }
    }
    layerPicker.setAttribute('aria-expanded', 'false');
  }
  picker.onclick = () => {
    menu.showModal();
    menu.querySelector('[aria-pressed="true"]').focus();
  };
  menu.onclick = event => {
    const button = event.target.closest('button');
    if (!button && event.target !== menu) return;
    menu.close();
    const view = button?.dataset.view;
    if (!view || view === picker.dataset.current) return;
    if (regionalView || view === 'whole') location.assign('/anatomy' + viewRoutes[view]);
    else switchView(view);
  };
  function syncLayers(selected) {
    const buttons = $('layers').querySelectorAll('button:not([hidden])');
    const count = [...buttons].filter(button => selected.has(button.id)).length;
    layerPicker.hidden = buttons.length <= 3;
    $('layerCount').textContent = count + '/' + buttons.length;
    layerPicker.setAttribute('aria-label', '图层，已选 ' + count + ' 层，共 ' + buttons.length + ' 层');
    $('layers').hidden = !layerPicker.hidden && layerPicker.getAttribute('aria-expanded') !== 'true';
  }
  layerPicker.onclick = () => {
    const panel = $('layers');
    const opening = panel.hidden;
    layerPicker.setAttribute('aria-expanded', String(opening));
    panel.hidden = !opening;
    const target = opening ? panel : document.querySelector('.ana-stage');
    target.scrollIntoView({block:'nearest'});
  };
  if (regionalView) {
    markView('whole');
    $('quality').hidden = true;
    import(regional.module).then(module => module.start(regional, viewer, layers, palette, atlasPalette, syncLayers)).catch(() => {
      $('stageStatus').textContent = '分区目录加载失败，请刷新重试。';
    });
    return;
  }
  let colors = palette;
  const colorFor = (layer, id) => guideColors[id] || colors[byId.get(id)?.vein || ['SPL72', 'SPL77', 'SPL78'].includes(id) ? 'vein'
    : ['SPL35', 'UM13'].includes(id) ? 'tendon' : layer];
  const groups = Object.keys(layers).filter(id => id !== 'landmark');
  const allLayers = [...new Set(parts.filter(p => p.spl && !p.teaching).map(p => p.layer))];
  const surfacesCount = parts.filter(p => p.teaching && !p.parent && !p.guideType).length;
  function swatch(layer, id) {
    const node = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    node.setAttribute('aria-hidden', 'true');
    node.setAttribute('width', '12');
    node.setAttribute('height', '12');
    const dot = document.createElementNS(node.namespaceURI, 'circle');
    dot.setAttribute('cx', 6);
    dot.setAttribute('cy', 6);
    dot.setAttribute('r', 5);
    dot.dataset.tissue = layer;
    if (id) dot.dataset.swatchId = id;
    tint(dot);
    node.append(dot);
    return node;
  }
  function tint(dot) {
    const {tissue, swatchId: id} = dot.dataset;
    dot.setAttribute('fill', '#' + colorFor(tissue, id).toString(16).padStart(6, '0'));
  }
  for (const layer of groups) $(layer).prepend(swatch(layer));
  $('vessel').prepend(swatch('vein'));
  $('ligament').append(swatch('tendon', 'SPL35'));

  // Each study view peels structures in place, retaining the source pose.
  const joint = ['bone', 'cartilage', 'meniscus', 'ligament'];
  const presets = {
    whole: ['front', allLayers, [], 'SPL98'],
    front: ['front', joint, [98, 86, 35], 'SPL31'],
    plateau: ['top', joint, [95, 98, 83, 86, 35], 'SPL82'],
    condyle: ['bottom', ['bone', 'cartilage'], [96, 97, 98, 84, 85, 86], 'SPL83'],
    back: ['back', ['bone', 'vessel', 'nerve'], [], 'SPL62'],
    medial: ['medial', [...joint, 'tendon'], [], 'SPL34'],
    lateral: ['lateral', [...joint, 'tendon'], [], 'SPL33'],
    section: ['lateral', allLayers, [], 'SPL9'],
    skeleton: ['front', ['bone'], [], 'SPL98'],
    extensor: ['front', ['bone', 'muscle', 'tendon', 'ligament'], [], 'EDQT'],
    recess: ['front', ['bone', 'bursa', 'muscle', 'pad'], [98], 'EDSP'],
    capsule: ['back', [...joint, 'membrane'], [], 'EDCA'],
    synovial: ['front', [...joint, 'synovium'], [98, 86, 35], 'EDSY'],
    plicae: ['front', [...joint, 'synovium', 'pad'], [98, 86, 35], 'EDIF'],
    posterior: ['back', [...joint, 'tendon', 'muscle', 'membrane'], [], 'EDOP'],
    cross: ['back', joint, [], 'EDWR'],
    bursae: ['front', ['bone', 'ligament', 'bursa', 'tendon'], [], 'EDPP'],
    deepBursa: ['front', ['bone', 'bursa'], [98], 'EDDI'],
    postBursa: ['back', ['bone', 'bursa'], [], 'EDGM'],
    medBursa: ['medial', ['bone', 'bursa'], [], 'EDAN'],
    latBursa: ['lateral', ['bone', 'bursa'], [], 'EDIB'],
    arteries: ['back', ['bone', 'vessel'], [], 'EDIA'],
    collateral: ['medial', joint, [34], 'EDMC'],
    deepMcl: ['medial', joint, [34], 'EDMD'],
    saphenous: ['medial', ['bone', 'vessel', 'nerve', 'tendon'], [], 'EDSN'],
    biceps: ['lateral', ['bone', 'muscle', 'tendon'], [], 'GDBS'],
    fibres: ['medial', ['bone', 'meniscus', 'ligament'], [], 'GDOF'],
    lamina: ['front', ['bone', 'ligament', 'tendon', 'muscle'], [], 'GDRF'],
    reflection: ['top', ['bone', 'ligament', 'meniscus', 'synovium'], [], 'GDPF'],
    rim: ['top', ['bone', 'cartilage', 'synovium'], [], 'GDAS'],
    cavity: ['lateral', ['bone', 'cartilage', 'meniscus', 'synovium'], [], 'GDJC'],
    proximal: ['medial', ['bone', 'vessel'], [], 'GDDG'],
    network: ['front', ['bone', 'vessel'], [], 'GDPN'],
    supply: ['oblique', ['bone', 'vessel'], [], 'GDAT'],
    deepFlow: ['oblique', ['bone', 'muscle', 'vessel'], [], 'GDPR'],
    landmark: ['front', ['bone'], [], 'SPL98']
  };
  // Explicit dissection windows. A subsequent layer toggle reveals the full layer.
  const windows = {
    biceps: '95 96 97 15 42 GDBL GDBS',
    fibres: '95 96 97 82 34 GDOF',
    lamina: '95 96 97 98 12 13 35 EDQT GDRF',
    reflection: '96 97 31 32 81 82 GDPF',
    rim: '96 97 84 85 GDAS',
    cavity: '95 96 97 98 83 84 85 86 81 GDJC',
    proximal: '95 96 97 98 EDDG EDDS GDDG',
    network: '95 96 97 98 GDPN GDAR EDIA EDIL EDDG',
    supply: '95 96 97 71 73 74 75 EDIA EDIL GDAT GDPT GDFA',
    deepFlow: '95 96 97 71 22 GDAT GDPT GDPR GDCF',
    posterior: '95 96 97 98 83 84 85 86 81 82 31 32 33 34 41 42 44 47 48 22 EDSM EDOP EDAR EDFH EDIM EDPL',
    extensor: '95 96 97 98 12 13 35 43 33 34 EDQT EDVI EDAG EDIT',
    recess: '95 96 97 EDSP EDAG EDSF EDVI',
    bursae: '95 96 97 98 35 33 34 EDQT EDPP EDIP EDIB EDAN',
    deepBursa: '95 96 97 EDSP EDDI EDAN EDIB',
    postBursa: '95 96 97 EDGM EDGL EDSB EDBB EDPR',
    medBursa: '95 96 97 EDAN EDSB EDGM',
    latBursa: '95 96 97 EDIB EDFB EDBB EDPR EDGL',
    arteries: '95 96 97 71 73 74 75 EDIA EDIL',
    plicae: '96 97 31 32 81 82 EDIF EDAM EDAL',
    cross: '95 96 97 83 84 85 81 82 31 32 33 34 EDWR',
    capsule: '95 96 97 98 83 84 85 86 81 82 31 32 35 EDCA EDIM',
    plateau: '96 97 84 85 81 82 31 32 EDTR',
    collateral: '95 96 97 83 84 85 81 82 EDMC EDPO',
    deepMcl: '95 96 97 83 84 85 81 82 EDMD EDPO',
    saphenous: '95 96 97 98 41 47 48 77 EDSN EDIN EDDG EDDS'
  };
  const notes = {
    bone: '前面辨认髌骨。腓骨位于胫骨外侧，内外侧按标本自身区分。',
    cartilage: '股骨、胫骨内外侧及髌骨软骨独立分割。切换到下面观可查看股骨关节面。',
    meniscus: '从上面观察两侧半月板与胫骨平台的关系。腓骨一侧是外侧。',
    ligament: '前面观可剥离髌骨和髌韧带。切换到上面观，辨认两条交叉韧带与半月板的位置。',
    tendon: '侧面观可对照肌腱与侧副韧带。髂胫束的扫描标签仅覆盖上段。教学版另示至胫骨的路径。',
    pad: '髌下脂肪体位于髌韧带深面。可隐藏髌韧带观察。',
    muscle: '仅显示扫描范围内的肌肉段。肌腹和独立肌腱分层显示，断面不代表起止点。',
    vessel: '后面观可辨认腘血管与胫神经。红色示动脉，蓝色示静脉，血管小分支并未全部分割。',
    nerve: '后面观辨认腘窝的胫神经与偏外侧的腓总神经。黄色示神经，末梢分支待补。'
  };
  const canvas = $('volume'), poster = $('projection'), filter = $('filter');
  const plate = $('plate');
  for (const row of plates) plate.add(new Option('图 ' + row.n + ' · ' + row.view, row.n));
  const camera = document.querySelector('.ana-camera');
  const state = {atlas: true, labels: true, hidden: new Set(), opacity: new Map(), layers: new Set()};
  let scene, request, mode, available = true;
  const slow = navigator.connection?.saveData || /2g/.test(navigator.connection?.effectiveType);
  let flat = slow;
  const supportsDetail = typeof DecompressionStream === 'function';
  let fine = supportsDetail && !slow && params.get('quality') !== 'lite';
  const specimenView = () => state.view === 'spl';
  let native = supportsDetail && !slow && params.get('quality') !== 'lite' &&
    (params.get('quality') === 'native' || (innerWidth >= 1000 && navigator.connection?.effectiveType !== '3g'));
  let teaching = params.get('atlas') !== 'mri';
  const augmented = () => specimenView() && teaching && state.slice == null;
  const effectiveId = p => p.parent || p.id;
  const mirroredLeg = {...leg, mirrored: true};
  const mirroredSource = {...originalLeg, mirrored: true};
  const mirror = () => state.view === 'leftleg';
  const legView = () => state.view === 'leg' || mirror();
  const displayId = p => mirror() && p.context ? 'L-' + p.id : p.id;
  const displayName = p => mirror() && p.context ? '左' + p.zh.replace('（右侧）', '') : p.zh;
  const sourceName = p => mirror() && p.context ? '源名 · ' + p.en : p.en;
  let original = params.get('source') === 'um';
  const teachingLeg = () => legView() && !original;
  const retracted = p => teachingLeg() && leg.retracted.includes(p.id);
  const limbSources = {envelope:'体表教学重建', component:'原网格拆分', template:'异源模板配准', tendon:'肌腱教学重建', course:'典型走行示意',
    ligament:'韧带教学重建', retinaculum:'支持带教学重建', sheath:'腱鞘开窗示意', bursa:'滑囊位置示意'};
  const limbDetail = p => p.layer === 'skin'
    ? '用右腿教学模型的组织外形估算，非实测皮肤或厚度。分区只用于剥离。点「剥开」露出皮下结构，点「覆回」恢复。也可把本区不透明度调至 30% 或更低，直接点选深层。'
    : p.limb === 'template'
    ? '另一主体的 BodyParts3D 右足模板，按跖骨位置缩放和转向。关节间隙仅供教学。'
    : p.limb === 'component' ? '从 UM41 合并标签按连通性拆出，沿用原坐标。'
      : p.note + ' 教学重建，非原始分割。位置、粗细和走行待医学审核。';
  const focusLeg = (p, covered = state.layers.has('skin')) => p?.layer !== 'skin' && (deepLeg.has(p?.id) || Boolean(p?.limb) || covered);
  const longView = () => legView() || state.view === 'context';
  // Orthographic windows in the original UM (L, S, -P) frame in metres.
  // Moving between them keeps a single limb and the visible layers.
  const legFrames = {
    hip: {center: [-.022, .069, -.027], width: .29, height: .28},
    thigh: {center: [-.032, -.107, -.021], width: .29, height: .50},
    knee: {center: context.center, width: .22, height: context.height},
    calf: {center: [-.056, -.52, -.048], width: .24, height: .485},
    ankle: {center: [-.060, -.719, -.047], width: .155, height: .152, ankle: true},
    foot: {center: [-.06, -.782, -.016], width: .27, height: .266, foot: true}
  };
  // These labels are buried or visible only through narrow gaps in a full
  // limb. Directory selection fades the surroundings until the user restores
  // them. This never changes the user's hidden structures or opacity values.
  const deepLeg = new Set(['UM5','UM6','UM7','UM8','UM9','UM10','UM18','UM21','UM28',
    'UM42','UM45','UM49','UM50','UM51','UM52','UM53','UM54','UM56','UM58','UM59','UM60','UM61','UM66']);
  const footAngle = angle => angle === 'dorsal' || angle === 'plantar';
  function locatePart(p) {
    if (p.limb) return [p.zone, p.angle];
    const n = Number(p.id.slice(2));
    if (n === 67) return ['calf', 'back'];
    if (n === 39) return ['foot', 'front'];
    if (n === 44) return ['hip', 'lateral'];
    if (n === 11 || n === 12) return ['knee', n === 11 ? 'lateral' : 'medial'];
    if ((n >= 34 && n <= 41) || n >= 62) return ['foot', [35,37,40,62,64].includes(n) ? 'lateral' : 'medial'];
    if (n === 33 || (n >= 42 && n <= 55)) return ['hip', [43,44,45,49,50,52,53,54].includes(n) ? 'back' : 'front'];
    if (n >= 4 && n <= 14) return ['knee', n === 10 ? 'back' : 'front'];
    if (n === 2 || n === 3 || (n >= 26 && n <= 32) || n >= 58) return ['calf', [26,27,28,29,58,60,61].includes(n) ? 'back' : 'front'];
    return ['thigh', [15,16,24,25].includes(n) ? 'back' : 'front'];
  }
  const contextLayers = [...new Set(parts.filter(p => p.context && !p.limb).map(p => p.layer))];
  const legLayers = [...contextLayers, 'retinaculum', 'sheath', 'bursa', 'vessel', 'nerve'];
  const withSkin = [...legLayers, 'skin'];
  function setAnkleOpacity() {
    for (const p of parts) {
      if (p.limb === 'bursa') state.opacity.set(p.id, 78);
      if (p.limb === 'sheath') state.opacity.set(p.id, 53);
      if (p.limb === 'retinaculum') state.opacity.set(p.id, 65);
    }
  }
  const detailedView = () => fine && !longView() && !specimenView() && state.view !== 'body';
  const currentModel = () => mirror() ? (original ? mirroredSource : mirroredLeg) : legView() ? (original ? originalLeg : leg) : longView() ? context : specimenView() ? specimen[native ? 'native' : 'mobile']
    : (detailedView() ? detailed : models)[state.view];
  const knee = p => p.region === '膝关节';
  function inLimb(p) {
    if (!legView()) return !p.legOnly && longView();
    return original ? !p.limb : p.id !== 'UM41';
  }
  const inView = p => p.context ? inLimb(p) : p.spl ? specimenView() && (!p.teaching || augmented()) : state.view === 'body' ? p.layer === 'bone' : knee(p) && p.side === state.view;
  const viewOf = p => p.context ? (legView() ? state.view : p.legOnly ? 'leg' : 'context') : p.spl ? 'spl' : knee(p) ? p.side : 'body';
  const visible = p => p.parent ? state.selected === p.id : state.layers.has(p.layer) && !state.hidden.has(p.id) && (!state.solo || state.selected === p.id);

  const angles = [...$('angle').options].map(option => [option, option.textContent]);
  const surfaces = {tibia: '俯视胫骨平台', femur: '仰视股骨远端', patella: '观察髌骨后面'};
  function orient(direction = 'front') {
    state.angle = direction;
    scene.orient(direction, longView() ? 'right' : state.view, state.extension, legView() ? legFrames[state.zone] : null);
  }
  function freeView() {
    state.angle = $('angle').value = 'free';
  }
  function anchor(id, u, v) {
    const mark = $('marker');
    mark.hidden = true;
    $('labels').title = state.labels ? '隐藏结构标注' : '显示结构标注';
    if (mode !== '3d' || !state.labels || id !== state.selected) return;
    if (u === undefined) {
      $('labels').title = '选中结构被遮挡或可见面积太小，请尝试旋转或放大';
      return;
    }
    const w = canvas.clientWidth, h = canvas.clientHeight;
    const x = u * w, y = v * h;
    const name = displayName(byId.get(id));
    const width = name.length * 13 + 20;
    const right = legView() || x < w * .42;
    const start = right ? w - width - 12 : 12;
    const end = right ? start : start + width;
    const bottom = h - (right ? ($('peel').hidden ? 164 : 205) : 85);
    const cy = Math.min(bottom, Math.max(78, y + (y < h / 2 ? -42 : 42)));
    const dot = mark.querySelector('circle');
    dot.setAttribute('cx', x);
    dot.setAttribute('cy', y);
    mark.querySelector('polyline').setAttribute('points', [x, y, (x + end) / 2, cy, end, cy].join(' '));
    mark.querySelector('g').setAttribute('transform', 'translate(' + start + ',' + (cy - 14) + ')');
    mark.querySelector('rect').setAttribute('width', width);
    mark.querySelector('text').textContent = name;
    mark.hidden = false;
  }
  let lastListed;
  function directory() {
    const query = filter.value.trim().toLowerCase();
    const row = plates.find(entry => entry.n === Number(plate.value));
    const reference = $('plateNote');
    reference.hidden = !row;
    if (row) {
      const missing = [...Object.keys(row.extra), ...Object.keys(row.missing)];
      reference.textContent = '纸书 ' + row.page + ' 页 · PDF ' + row.pdf + ' 页。' + row.note +
        (missing.length ? '左膝未独立显示' + missing.join('、') + '。' : '') +
        (row.outside.length ? '髋与大腿等超界部位另列。' : '');
    }
    const matches = row ? row.ids.map(id => byId.get(id)) : parts.filter(p => query
      ? (!legView() || inView(p)) && [displayName(p), displayId(p), p.zh, p.en, p.id, p.fma, p.limb && p.zh.replace(/\d/g, n => '零一二三四五'[n] || n),
        p.limb && p.zh.replace('拇', '𧿹'), (p.digit || p.dorsalDigit) && p.note, p.target && p.note, (p.digit || p.dorsalDigit) === 5 && '小趾' + p.zh.slice(3), p.teaching && p.note, p.representation, p.aliases, p.spl && '左' + p.zh, p.context && !mirror() && '右' + p.zh, p.id === 'UM33' && '髋骨 骨盆 pelvis',
        p.id === 'UM41' && '前足 跖骨 趾骨', p.id === 'UM67' && '跟骨腱 calcaneal tendon'].some(value => value && value.toLowerCase().includes(query))
      : inView(p));
    const scroll = $('parts').scrollTop;
    $('parts').replaceChildren();
    $('count').textContent = (query ? (legView() ? views[state.view] + ' · ' : '全部区域 · ') : '') + matches.length + ' 项';
    for (const [layer, label] of Object.entries(layers)) {
      const entries = matches.filter(p => p.layer === layer);
      if (!entries.length) continue;
      const title = document.createElement('h3');
      title.textContent = label;
      $('parts').append(title);
      for (const p of entries) {
        const button = document.createElement('button');
        const name = document.createElement('small');
        const tag = document.createElement('span');
        name.textContent = (p.limb ? limbSources[p.limb] + ' · ' : retracted(p) ? '教学牵开 · ' : p.context && query ? (mirror() ? '镜像 / ' : '马大 · 右下肢 / ') : p.guideType ? kinds[p.guideType] + ' · ' : p.parent ? '定位 · ' : p.teaching ? '补建 · ' : p.spl && query ? 'MRI · 左膝 / ' : '') + sourceName(p);
        button.dataset.id = displayId(p);
        button.setAttribute('aria-current', String(p.id === state.selected));
        if (mode === '3d' && inView(p) && !visible(p)) tag.textContent = '未显示';
        else if (p.id === state.selected) tag.textContent = '已选';
        button.append(swatch(p.layer, p.id), displayName(p), name, tag);
        $('parts').append(button);
      }
    }
    if (!matches.length) $('parts').textContent = '未收录该结构，试试“髌骨”或“tibia”。';
    const list = $('parts');
    list.scrollTop = query ? 0 : scroll;
    // Follow a new pick inside the list without moving the canvas or
    // stealing focus from the user's controls.
    if (state.highlight === state.selected && lastListed !== state.selected) {
      const row = list.querySelector('[aria-current=true]')?.getBoundingClientRect();
      const box = list.getBoundingClientRect();
      if (row && (row.top < box.top || row.bottom > box.bottom)) {
        list.scrollTop += row.top - box.top - (box.height - row.height) / 2;
      }
    }
    lastListed = state.selected;
  }

  function render() {
    const p = byId.get(state.selected);
    const body = state.view === 'body';
    const active = mode === '3d';
    const spl = specimenView();
    const long = longView();
    screen.toggleAttribute('data-leg', legView());
    $('legRegions').hidden = !legView() || !active;
    for (const button of zones) button.setAttribute('aria-pressed', String(button.dataset.zone === (state.zone === 'ankle' ? 'foot' : state.zone)));
    $('sides').label = legView() ? views[state.view] : '膝周';
    $('legRegions').setAttribute('aria-label', (mirror() ? '左下肢镜像' : '右下肢') + '定位');
    $('limbPreset').setAttribute('aria-label', (mirror() ? '左下肢镜像' : '右下肢') + '图谱分层');
    $('angle').querySelector('[value="quarter"]').hidden = !legView();
    poster.toggleAttribute('data-mirror', mirror());
    const high = legView() ? teachingLeg() : spl ? native : detailedView();
    $('limbPreset').hidden = !teachingLeg() || !active;
    $('limbPreset').value = state.limbPreset || 'whole';
    const isTeaching = augmented();
    const hasFinish = active && (isTeaching || long);
    $('finishNote').hidden = !hasFinish;
    $('finishNote').textContent = state.atlas ? '教学材质示意，非 MRI/组织学测量' : '图层纯色 · 材质示意已关闭';
    colors = hasFinish && state.atlas ? atlasPalette : palette;
    $('layers').querySelectorAll('circle').forEach(tint);
    $('finish').hidden = !hasFinish;
    $('finish').textContent = state.atlas ? '纯色' : '材质';
    $('finish').title = state.atlas ? '切换图层纯色' : '显示图谱材质';
    $('expand').hidden = !active || !dialog.showModal;
    if (mode === 'flat' && dialog.open) dialog.close();
    const target = effectiveId(p);
    const landmark = p.parent ? p : null;
    markView(spl && !teaching ? 'mri' : state.view);
    for (const option of $('preset').querySelectorAll('[data-teaching]')) option.hidden = !teaching;
    $('limits').hidden = !spl;
    plate.hidden = !isTeaching;
    if (!isTeaching) plate.value = '';
    $('sliceControl').hidden = !active || state.slice == null;
    $('modelInfo').hidden = !spl && !long;
    if (legView()) $('modelInfo').textContent = state.failedSkin ? '皮肤层加载失败，已恢复皮下结构。可再点「皮肤」重试。'
      : state.layers.has('skin') && teachingLeg()
        ? (active ? '体表教学重建 · 点选皮肤可分区剥开' : '皮肤仅在三维中显示 · 教学重建')
      : state.failedLimb
      ? '教学层未能载入，已恢复原模型。点「图谱」重试。'
      : teachingLeg() ? '右下肢 · 含异源趾骨及教学重建' + (active ? ' · 表面贴合示意' : '') : '右下肢 · UM 原模型 67 项';
    else if (long) $('modelInfo').textContent = '马来亚大学 · 独立右下肢 · 向外缩放可看长段，未与左膝配准';
    if (mirror()) $('modelInfo').textContent = '左腿 · 右侧镜像教学示意 · ' +
      $('modelInfo').textContent.replace('右下肢 · ', '').replace('UM 原模型', '源面镜像').replace('原模型', '源面镜像');
    if (spl) {
      const extra = isTeaching && parts.some(p => p.teaching && state.layers.has(p.layer));
      const lod = native ? specimen.native : specimen.mobile;
      const size = [...state.layers].reduce((sum, layer) => sum + (lod[layer]?.bytes || 0),
        (extra ? lod.teaching.bytes : 0) + (isTeaching && !state.rawFallback ? lod.edges.bytes : 0));
      $('modelInfo').textContent = state.noSection ? '切面加载失败，已恢复整膝。' : state.slice != null ? '矢状面 · 同标本分割标签 · 拖动滑块改变切面' : ((state.noTeaching ? '补建加载失败，已恢复原分割。' : '') + (state.downgraded ? '高密度加载失败，已回到轻量版。' : '')) +
        (isTeaching ? '左膝 · 48 项分割 + ' + surfacesCount + ' 项补建 + ' + guides.length + ' 项示意' : '左膝 · 48 项 MRI 原分割') +
        (mode === 'flat' ? ' · 静态正面示意' : ' · ' + (native ? (isTeaching ? '原密度 ' : '原始面 ') : '轻量 ') + (size / 1e6).toFixed(1) + ' MB');
    }
    const illustrated = isTeaching && guides.some(visible);
    if (illustrated && active) {
      const type = p.guideType ? kinds[p.guideType] : '教学示意';
      $('modelInfo').textContent = type + ' · 非 MRI 分割 · ' + (state.extension
        ? '超出骨端的路径仅示走行' : state.preset === 'network' ? '髌周弧段不代表实测吻合'
          : state.preset === 'cavity' ? '仅示间隙，不表示腔体厚度' : '位置和范围非实测');
    }
    if (state.rawFallback && isTeaching && active) $('modelInfo').textContent += ' · 边缘校正不可用';
    if (hasFinish && !state.failedLimb) $('modelInfo').textContent += ' · ' +
      (legView() ? (state.atlas ? '材质示意' : '纯色') : $('finishNote').textContent);
    $('expandedSource').textContent = mirror() ? '左腿 · 右侧镜像教学示意' : legView() ? (original ? '右腿 · UM 原模型' : '右腿 · 含异源趾骨和教学重建') : long ? '独立右膝长段' : isTeaching ? '左膝 · 含教学重建与示意' : spl ? '左膝 · MRI 原分割' : views[state.view];
    $('preset').hidden = !spl;
    $('preset').value = state.preset;
    $('preset').disabled = !active;
    $('fine').textContent = legView() ? '图谱' : spl ? (isTeaching ? '原密度' : '原始面') : '精细 3.0';
    $('lite').textContent = mirror() ? '源面镜像' : legView() ? '原模型' : spl ? '轻量' : '轻量 4.0';
    for (const direction of ['top', 'bottom', 'oblique']) {
      $('angle').querySelector('[value="' + direction + '"]').hidden = !spl;
    }
    $('quality').hidden = body || state.view === 'context';
    $('quality').setAttribute('aria-label', mirror() ? '左腿教学镜像与源面镜像对照' : legView() ? '右腿图谱与原模型对照' : '膝部网格密度');
    $('orientation').hidden = active;
    $('marker').hidden = true;
    $('angle').hidden = $('labels').hidden = !active;
    $('sides').disabled = $('sides').hidden = body;
    $('footAngles').hidden = $('footAngles').disabled = !legView();
    $('surfaces').disabled = $('surfaces').hidden = body || spl || long;
    for (const [option, name] of angles) option.textContent = (body ? '全身' : views[state.view]) + ' · ' + name;
    $('angle').value = state.angle;
    $('labels').setAttribute('aria-pressed', String(state.labels));
    $('pierce').textContent = state.reveal ? '还原周围' : '透视选骨';
    $('pierce').hidden = !active || state.solo || (!state.reveal && (!state.layers.has('bone') || state.layers.size < 2));
    $('pierce').setAttribute('aria-pressed', String(state.pierce));
    $('fine').disabled = (!supportsDetail && !legView()) || (spl && mode === 'flat');
    $('fine').setAttribute('aria-pressed', String(high));
    $('lite').setAttribute('aria-pressed', String(!high));
    for (const layer of groups) {
      $(layer).hidden = long ? !(teachingLeg() ? withSkin : contextLayers).includes(layer) : spl ? layer === 'skin' || layer === 'sheath' || layer === 'fascia' || (!isTeaching && !allLayers.includes(layer)) : !['bone', 'muscle', 'fascia'].includes(layer);
      $(layer).setAttribute('aria-pressed', String(active && state.layers.has(layer)));
      $(layer).disabled = !active || body;
    }
    syncLayers(state.layers);
    const textOnly = mode === 'flat' && poster.hidden;
    $('textOnly').hidden = !textOnly;
    $('textName').textContent = displayName(p);
    $('textEnglish').textContent = sourceName(p);
    $('orientation').textContent = views[state.view] + (active ? ' · 3D' : mode === 'loading' ? '' : textOnly ? ' · 目录' : ' · 二维正面');
    $('detailType').textContent = (mirror() ? '左下肢 · 右侧镜像' : p.limb ? '右足与下肢 · ' + limbSources[p.limb] : legView() ? '右下肢 · 马来亚大学' : long ? '独立右膝 · 马来亚大学' : p.guideType ? kinds[p.guideType] + ' · 左膝' : p.parent ? '骨面定位 · 左膝' : p.teaching ? '教学补建 · 左膝' : spl ? 'MRI · 左膝' : knee(p) ? '膝周' : p.region) + ' / ' + layers[p.layer] + (active && !visible(p) ? ' · 未显示' : '');
    $('partName').textContent = displayName(p);
    $('partEnglish').textContent = sourceName(p);
    $('fma').textContent = displayId(p);
    $('modelField').textContent = high ? '源数据' : '模型编号';
    $('representation').textContent = high ? '3.0 · 95% 减面' : p.representation;
    $('sourceField').textContent = high ? '源文件' : '源元素';
    $('elements').textContent = high ? p.id + '.obj' : p.elements;
    $('dataset').textContent = high ? 'BodyParts3D 3.0 ↗' : 'BodyParts3D 4.0 ↗';
    $('dataset').href = high ? 'https://dbarchive.biosciencedbc.jp/data/bodyparts3d/20110915/README_e.html'
      : 'https://dbarchive.biosciencedbc.jp/en/bodyparts3d/download.html';
    if (p.layer === 'skin') {
      $('modelField').textContent = '建模依据';
      $('representation').textContent = '右腿体表估算 · 非分割';
      $('sourceField').textContent = '覆盖范围';
      $('elements').textContent = '大腿上段至趾端';
      $('dataset').textContent = '皮肤建模记录 ↗';
      $('dataset').href = $('skinManifest').href;
    } else if (p.limb) {
      $('modelField').textContent = '建模依据';
      $('representation').textContent = p.fma ? 'BP3D · ' + p.fma : p.limb === 'component' ? 'UM41' : '教学建模 · 非分割';
      $('sourceField').textContent = p.references && p.vein ? '相邻结构参照' : '奈特图谱';
      $('elements').textContent = '图 ' + p.plates.join('、');
      $('dataset').textContent = p.fma ? 'BodyParts3D 3.0 ↗' : p.references ? '补充文献 ↗' : '建模记录 ↗';
      $('dataset').href = p.fma ? 'https://dbarchive.biosciencedbc.jp/data/bodyparts3d/20110915/README_e.html' : p.references?.[0] || $('limbManifest').href;
    } else if (long) {
      $('modelField').textContent = '源数据';
      $('representation').textContent = retracted(p) ? 'UM · 教学牵开' : 'UM · 2026';
      $('sourceField').textContent = '当前网格';
      $('elements').textContent = p.triangles.toLocaleString('zh-CN') + ' 面';
      $('dataset').textContent = 'Universiti Malaya ↗';
      $('dataset').href = 'https://doi.org/10.22452/RD/5T6TZ7';
    } else if (p.teaching) {
      $('modelField').textContent = p.parent ? '定位表面' : '生成方式';
      $('representation').textContent = p.parent ? byId.get(p.parent).zh
        : p.guideType ? kinds[p.guideType] + '（非 MRI 分割）' : '解剖教学重建（非 MRI 分割）';
      $('sourceField').textContent = '奈特图谱';
      $('elements').textContent = '图 ' + p.plate + ' · 第 ' + (p.plate + 41) + ' 页';
      $('dataset').textContent = p.parent ? 'SPL 表面定位 ↗' : '解剖依据 ↗';
      $('dataset').href = p.ref || 'https://www.openanatomy.org/atlas-pages/atlas-spl-knee.html';
    } else if (spl) {
      $('modelField').textContent = isTeaching ? '校正前网格' : '当前网格';
      $('representation').textContent = (native ? p.triangles : p.mobileTriangles).toLocaleString('zh-CN') + ' 面';
      $('sourceField').textContent = '奈特图谱';
      $('elements').textContent = p.plate ? '图 ' + p.plate + ' · 第 ' + (p.plate + 41) + ' 页' : '对应图版待核';
      $('dataset').textContent = 'SPL Knee Atlas ↗';
      $('dataset').href = 'https://www.openanatomy.org/atlas-pages/atlas-spl-knee.html';
    }
    $('articular').hidden = spl || body || !surfaces[p.key] || state.solo;
    $('articular').textContent = surfaces[p.key] || '';
    $('partTools').hidden = !active;
    $('hidePart').hidden = $('solo').hidden = Boolean(landmark);
    $('limits').textContent = isTeaching
      ? (illustrated ? '示意图层仅供定位。珊瑚红为常见血管路径，橙色为变异路径或部位标识。骨端是扫描边界。' : '补建和示意图层均非 MRI 分割。上下缘是扫描边界。教学版整理接缝和局部毛边，原分割保留原始轮廓。')
      : '仅展示 MRI 标签。支持带、股四头肌腱和滑囊等可在左膝教学版对照。';
    const peeled = state.layers.has('skin') && parts.some(item => item.layer === 'skin' && state.hidden.has(item.id));
    const open = p.layer === 'skin' && visible(p);
    $('peel').hidden = !active || !teachingLeg() || state.solo || (!peeled && !open);
    $('peel').textContent = open ? '剥开' : '覆回';
    $('peel').title = open ? '剥开' + displayName(p) : '覆回已剥开的皮肤';
    $('hidePart').textContent = visible(p) ? '隐藏' : '显示';
    $('solo').textContent = state.solo ? '退出单显' : '单独显示';
    $('solo').setAttribute('aria-pressed', String(state.solo));
    $('alpha').disabled = !visible(p);
    $('alpha').value = state.opacity.get(target) ?? 100;
    $('alphaValue').value = $('alpha').value + '%';
    $('focusKnee').hidden = !body || !knee(p);
    if (knee(p)) $('focusKnee').textContent = '进入' + views[p.side] + '详情 →';
    $('atlasLink').hidden = p.key !== 'tibia';
    $('scope').textContent = p.limb ? limbDetail(p) : retracted(p)
      ? p.id === 'UM64'
        ? '图 516–518 可核对趾短伸肌、伸肌腱和跗外侧动脉。教学版局部牵开肌腹以显示深浅关系，切换「原模型」可看源表面。'
        : '为显示足底各层关系，图谱中局部牵开了这块肌肉。形状变化是教学示意，未经实测。图 520–523 可核对位置，切换「原模型」可看源表面。'
      : teachingLeg()
      ? '主体来自马来亚大学右下肢。趾骨和籽骨采用另一人体模板配准，踝足韧带、支持带、滑囊、腱鞘、肌腱与血管神经作教学示意。足背与足底共牵开五块肌肉。切换「原模型」可核对原始范围。'
      : legView() ? '同一右下肢的 67 个标签。前足骨群、膝半月板各为合并标签。部分趾骨、肌腱以及血管神经未收录。分割边界不代表解剖止点。'
      : long ? '来自另一名成人的右下肢，展示肌腹、股四头肌腱和骨干的连续范围。半月板为合并标签。未导入其他场景的补建结构。'
      : p.parent ? p.note + ' 仅标示参考区域，无独立分割边界。'
      : p.teaching ? p.note : p.id === 'SPL35' ? '髌韧带亦称髌腱，连接髌骨和胫骨粗隆，采用肌腱色。' : spl ? notes[p.layer] : body ? '全身仅供骨性定位。可选左右膝查看局部，其他区域精细结构待补。'
      : '骨肌模型独立展示。交叉韧带、半月板等见左膝 MRI，两套数据不叠加。';
    if (mirror()) {
      $('scope').textContent = '由右下肢镜像生成，非独立左侧采集，不能比较左右差异。' +
        $('scope').textContent.replaceAll('「原模型」', '「源面镜像」');
    }
    directory();
    if (active) {
      scene.style({...state, selected: target, teaching: isTeaching, landmark});
      const zoom = matchMedia('(pointer: coarse)').matches ? '双指缩放' : '滚轮缩放';
      $('stageStatus').textContent = scene.isSurface() ? '局部裁切' : state.pierce ? '仅选骨骼'
        : $('pierce').hidden ? '拖动旋转\n' + zoom : '';
    }
  }

  function fallback(reason) {
    request?.abort();
    mode = 'flat';
    canvas.hidden = camera.hidden = true;
    $('dimension').hidden = !available || ((specimenView() || longView()) && !supportsDetail);
    $('dimension').textContent = '加载三维';
    $('stageStatus').textContent = reason;
    poster.hidden = false;
    poster.alt = specimenView() ? (augmented() ? '教学补建与扫描结构' : 'MRI 分割结构') + '正面静态图' : views[state.view] + '骨骼正面投影，静态图';
    if (longView()) poster.alt = mirror() ? '左下肢镜像教学静态正面图' : legView() ? '右下肢髋至足静态正面图' : '独立右膝长段静态正面图';
    poster.src = (teachingLeg() ? leg.illustration : augmented() ? currentModel().illustration : currentModel().poster)?.url || currentModel().poster?.url || '';
    render();
  }
  poster.onerror = () => {
    if (mode !== 'flat') return;
    poster.hidden = true;
    $('stageStatus').textContent = '图片不可用，请用结构目录查阅。';
    render();
  };
  function lost() {
    available = false;
    fallback('三维上下文丢失，请刷新重试。');
  }

  function canRender() {
    try {
      return viewer && canvas.getContext('webgl2', {alpha: true, antialias: true});
    } catch {
      return false;
    }
  }

  function failed(reason, reset, optional) {
    if (optional && teachingLeg() && !state.failedLimb) {
      original = true;
      return changeView(state.view, null, true);
    }
    if (state.slice != null) {
      state.slice = null;
      state.preset = 'custom';
      state.noSection = true;
      return load(reset);
    }
    if (specimenView() && native) {
      native = false;
      state.downgraded = true;
      return load(reset);
    }
    if (augmented()) {
      teaching = false;
      state.noTeaching = true;
      const p = byId.get(state.selected);
      return applyPreset(p.teaching ? 'whole' : studyView(p), p.teaching ? null : p);
    }
    fallback(reason);
  }
  async function load(reset = false) {
    request?.abort();
    const model = currentModel();
    if (reset) state.angle = reset === true ? 'front' : reset;
    if ((specimenView() || longView()) && !supportsDetail) return fallback('浏览器不支持解压，可切换至左右膝骨肌轻量版。');
    if (flat || !available) return fallback('静态解剖图 · 可用目录查阅结构');
    if (!scene && !canRender()) {
      available = false;
      return fallback('不支持 WebGL 2，已切换到二维解剖图。');
    }
    const controller = request = new AbortController();
    const timer = setTimeout(() => {
      if (controller === request) failed('加载超时，可用目录或重试三维。', reset);
    }, specimenView() && native ? 30000 : 12000);
    try {
      mode = 'loading';
      canvas.hidden = camera.hidden = poster.hidden = true;
      $('dimension').hidden = false;
      $('dimension').textContent = '切换二维';
      $('stageStatus').textContent = specimenView() && native ? (augmented() ? '正在加载原密度教学版…' : '正在加载原始面…') : '正在加载' + views[state.view] + '…';
      render();
      if (!scene) {
        const {makeViewer} = await import(viewer);
        if (controller.signal.aborted) return;
        scene = makeViewer(canvas, id => {
          if (!state.solo) choose(id);
          else {
            state.highlight = state.selected;
            render();
          }
        }, lost, anchor, freeView, colorFor, byId);
      }
      state.rawFallback = await scene.show(model, [...state.layers], controller.signal, state.slice != null, augmented());
      if (controller.signal.aborted) return;
      canvas.hidden = camera.hidden = false;
      mode = '3d';
      if (reset) orient(state.angle);
      else scene.resize();
      render();
    } catch (error) {
      if (controller.signal.aborted) return;
      if (error.optionalSkin && teachingLeg()) {
        state.layers.delete('skin');
        state.failedSkin = true;
        state.limbPreset = 'custom';
        state.reveal = state.solo = false;
        if (!state.layers.size) state.layers = new Set(legLayers);
        if (byId.get(state.selected).layer === 'skin') {
          const next = parts.find(p => inView(p) && state.layers.has(p.layer) && !state.hidden.has(p.id));
          if (!next) return changeView(state.view);
          state.selected = next.id;
        }
        return load(reset);
      }
      failed('三维加载失败，可用目录或重试三维。', reset, error.optionalLimb);
    } finally {
      clearTimeout(timer);
    }
  }

  function applyPreset(name, part) {
    const [direction, enabled, removed, selected] = presets[name];
    state.reveal = false;
    state.slice = name === 'section' ? 51 : null;
    $('slice').value = '51';
    state.noSection = false;
    state.preset = name;
    state.pierce = state.solo = false;
    state.highlight = part?.id;
    state.selected = part?.id || selected;
    state.layers = new Set(enabled);
    if (name === 'whole' && teaching) state.layers.add('retinaculum');
    state.hidden = new Set(removed.map(n => 'SPL' + n));
    state.opacity.clear();
    state.extension = ['supply', 'deepFlow', 'proximal'].includes(name) ? name : null;
    if (teaching) {
      for (const [key, value] of Object.entries({EDMR: 49, EDLR: 49, EDCA: 45, EDSY: 56,
        EDOP: 81, EDAR: 84, EDFH: 83, GDPF: 100, GDRF: 88})) state.opacity.set(key, value);
      for (const item of parts) if (item.layer === 'bursa') state.opacity.set(item.id, 61);
      for (const item of guides) state.hidden.add(item.id);
      if (name === 'cavity') {
        for (const id of [95, 96, 97, 98, 83, 84, 85, 86, 81]) state.opacity.set('SPL' + id, id >= 95 ? 17 : 29);
      }
      if (name === 'reflection') {
        state.opacity.set('SPL96', 34);
        for (const id of ['SPL31', 'SPL32']) state.opacity.set(id, 24);
      }
      if (name === 'deepFlow') {
        // The posterior recurrent example passes deep to popliteus.
        // Keep the bony context transparent and out of the picking ray.
        for (const id of ['SPL96', 'SPL97', 'SPL22']) state.opacity.set(id, 23);
        state.opacity.set('SPL71', 33);
      }
      if (name === 'biceps') state.opacity.set('SPL42', 42);
      if (name === 'lamina') state.opacity.set('EDQT', 48);
    }
    if (part?.parent) {
      state.layers = new Set([byId.get(part.parent).layer]);
      state.hidden = new Set(parts.filter(p => p.spl && p.id !== part.parent).map(p => p.id));
      return load(part.view);
    }
    if (teaching && windows[name]) {
      const show = windows[name].split(' ').map(k => /^\d+$/.test(k) ? 'SPL' + k : k);
      state.hidden = new Set(parts.filter(p => p.spl && !show.includes(p.id)).map(p => p.id));
    }
    if (!['collateral', 'deepMcl'].includes(name)) {
      for (const key of ['EDMC', 'EDMD', 'EDPO']) state.hidden.add(key);
    }
    if (name === 'front') {
      for (const key of ['EDOP', 'EDAR', 'EDFH']) state.hidden.add(key);
    }
    if (part) {
      if (['EDVI','EDAG'].includes(part.id)) {
        for (const id of ['EDQT', 'EDSF', 'EDSP']) state.hidden.add(id);
        if (part.id === 'EDAG') state.hidden.add('EDVI');
      }
      if (part.id === 'EDIM') state.hidden.add('SPL22');
      state.hidden.delete(part.id);
      state.layers.add(part.layer);
    }
    if (part?.spl && !part.teaching && name === 'whole') {
      // The catalog keeps the entire joint in frame. Peel only obstructing
      // layers and orient from the nearest named anatomical side.
      const base = byId.get(part.id);
      state.layers = new Set(['bone', base.layer]);
      const same = p => p.layer === base.layer && p.id !== base.id;
      for (const item of parts) if (item.spl && item.layer !== 'bone' && same(item)) state.hidden.add(item.id);
      const back = ['SPL15','SPL16','SPL17','SPL20','SPL21','SPL22','SPL23','SPL44','SPL46','SPL86'];
      const medial = ['SPL13','SPL18','SPL19','SPL41','SPL47','SPL48'];
      const lateral = ['SPL12','SPL26','SPL42','SPL43','SPL97'];
      if (base.id === 'SPL86') state.hidden.add('SPL95');
      state.preset = 'custom';
      return load(back.includes(part.id) ? 'back' : medial.includes(part.id) ? 'medial'
        : lateral.includes(part.id) ? 'lateral' : 'front');
    }
    if (name === 'posterior') state.hidden.add('EDCA');
    if (name === 'cross') {
      state.opacity.set('SPL95', 25);
      state.opacity.set('SPL83', 20);
    }
    if (name === 'recess') {
      state.opacity.set('EDSF', 45);
      state.opacity.set('EDVI', 40);
    }
    if (name === 'back' && part && part.layer !== 'bone') {
      for (const other of parts) {
        if (other.spl && other.id !== part.id && ['vessel', 'nerve'].includes(other.layer)) state.hidden.add(other.id);
      }
      if (part.id === 'SPL75') state.opacity.set('SPL95', 18);
    }
    if (name === 'front') {
      state.opacity.set('SPL95', 22);
      state.opacity.set('SPL83', 20);
    }
    load(direction);
  }
  $('slice').oninput = () => {
    state.slice = Number($('slice').value);
    scene.style(state);
  };
  $('preset').onchange = () => applyPreset($('preset').value);
  let openingLayer = ['leg', 'leftleg'].includes(params.get('atlas')) ? params.get('layer') : null;
  function changeView(view, part, failedLimb = false, pose = null) {
    if (part?.limb) original = false;
    if (part?.id === 'UM41') original = true;
    state.failedSkin = false;
    state.highlight = part?.id;
    state.failedLimb = failedLimb;
    state.limbPreset = part ? 'custom' : 'whole';
    state.view = view;
    state.zone = 'whole';
    state.reveal = legView() && focusLeg(part, false);
    state.extension = null;
    state.slice = null;
    state.angle = 'front';
    state.pierce = false;
    const p = part || (longView() && byId.get(legView() ? 'UM17' : 'UM14')) || parts.find(item => inView(item) && item.key === 'patella');
    state.selected = p.id;
    state.solo = false;
    state.opacity.clear();
    state.hidden.clear();
    state.downgraded = false;
    state.noTeaching = false;
    state.layers = new Set(['bone', p.layer]);
    filter.value = '';
    plate.value = '';
    $('parts').scrollTop = 0;
    if (longView()) {
      state.preset = 'custom';
      state.layers = new Set(teachingLeg() ? (p.layer === 'skin' ? withSkin : legLayers) : contextLayers);
      if (teachingLeg()) setAnkleOpacity();
      const layer = openingLayer;
      openingLayer = null;
      if (!part && teachingLeg() && Object.hasOwn(studies, layer)) return showStudy(layer);
      if (legView() && (pose?.bones || (original && !part && layer === 'bones'))) {
        state.zone = pose?.zone || 'foot';
        state.layers = new Set(['bone']);
        state.limbPreset = state.zone === 'foot' ? 'bones' : 'custom';
        state.selected = original ? 'UM41' : 'PH11';
        return load(pose?.angle || 'dorsal');
      }
      if (legView() && pose) {
        state.zone = pose.zone;
        return load(pose.angle);
      }
      if (legView() && part) {
        [state.zone, state.angle] = locatePart(part);
        state.pierce = part.layer === 'bone';
        return load(state.angle);
      }
      if (part && ['UM15', 'UM16'].includes(part.id)) {
        state.hidden = new Set(parts.filter(item => item.context && item.layer === 'muscle' && !['UM15', 'UM16'].includes(item.id)).map(item => item.id));
        return load('back');
      }
      return load(true);
    }
    if (specimenView()) return applyPreset(part ? studyView(part) : 'whole', part);
    load(true);
  }
  // Reading views change camera, opacity and layer visibility in place.
  // The underlying limb and its registration never move independently.
  const studies = {
    skin: ['whole', 'front', 'SKTH', withSkin],
    superficial: ['whole', 'medial', 'VEGS', ['bone', 'skin', 'vessel', 'nerve']],
    bones: ['foot', 'dorsal', 'PH11', ['bone']],
    ankleLateral: ['ankle', 'lateral', 'LGATF', ['bone','ligament']],
    ankleMedial: ['ankle', 'medial', 'LGTTN', ['bone','ligament']],
    syndesmosis: ['ankle', 'back', 'LGPIT', ['bone','ligament']],
    ankleRoutes: ['ankle', 'front', 'ARMA', ['bone','vessel','nerve','tendon']],
    ankleBursae: ['ankle', 'lateral', 'BUCR', ['bone','tendon','bursa']],
    calcaneocuboid: ['foot', 'plantar', 'LGPL', ['bone','tendon','ligament']],
    ankleFront: ['ankle', 'front', 'RTEI', ['bone','muscle','retinaculum','sheath','tendon']],
    fibular: ['ankle', 'lateral', 'TNPB', ['bone','muscle','ligament','retinaculum','sheath','tendon']],
    tunnel: ['ankle', 'medial', 'NRTI', ['bone','muscle','tendon','retinaculum','sheath','vessel','nerve']],
    midfoot: ['foot', 'dorsal', 'LGTM', ['bone','ligament']],
    extensors: ['foot', 'dorsal', 'TNEH', ['bone','muscle','tendon']],
    dorsalSuperficial: ['foot', 'dorsal', 'NRDC', ['bone','vessel','nerve']],
    dorsalDeep: ['foot', 'dorsal', 'NRDD', ['bone','vessel','nerve','muscle','tendon']],
    dorsal: ['foot', 'dorsal', 'ARDP', ['bone','vessel','nerve']],
    dorsalArteries: ['foot', 'dorsal', 'ARDP', ['bone','vessel']],
    dorsalVeins: ['foot', 'dorsal', 'VEDA', ['bone','vessel']],
    dorsalNerves: ['foot', 'dorsal', 'NRDD', ['bone','nerve']],
    flexors: ['foot', 'plantar', 'TNFD', ['bone','muscle','tendon']],
    hamstrings: ['knee', 'back', 'TNBF', ['bone','muscle','tendon','ligament']],
    arteries: ['whole', 'front', 'ARFA', ['bone','vessel']],
    veins: ['whole', 'front', 'VEGS', ['bone','vessel']],
    nerves: ['whole', 'back', 'NRSC', ['bone','nerve']],
    plantar: ['foot', 'plantar', 'ARLP', ['bone','vessel','nerve']],
    plantarArteries: ['foot', 'plantar', 'ARPM', ['bone','vessel']],
    plantarVeins: ['foot', 'plantar', 'VEPM', ['bone','vessel']],
    plantarNerves: ['foot', 'plantar', 'NRPD', ['bone','nerve']]
  };
  // Keep the opposite surface out of each dissection, especially when
  // studying the digital branches against translucent phalanges.
  const studyParts = {
    superficial: 'SKTH SKKN SKCA SKFT VEGS VESS VEDA VEDG VELM VEMM NRSN NRSF NRSU NRDC NRDL NRLD NRMC NRLA',
    ankleLateral: 'LGATF LGCF LGPTF LGAIT LGPIT LGIO LGTR LGTCL LGTCI',
    ankleMedial: 'LGTTN LGTTC LGTTA LGTTP LGTCM LGTCP LGSP LGTN',
    syndesmosis: 'LGPIT LGIO LGTR LGAIT LGPTF LGTCP LGTTP LGCF',
    ankleRoutes: 'ARAT ARDP ARFP ARFI ARMA ARMT ARLT ARLC ARPT ARMC VEDP VETA VESS VEGS NRTI NRDF NRSF NRSU NRSN NRMC NRLA NRLD NRDL NRDD NRDC NRCW TNTA TNEH TNED',
    ankleBursae: 'UM67 BUML BUMM BUCS BUCR',
    calcaneocuboid: 'TNPL LGPS LGPL LGSP',
    ankleFront: 'UM30 UM32 UM59 RTES RTEI TNTA TNEH TNFT TNED SHTA SHEH SHED',
    fibular: 'UM31 TNPL TNPB RTFS RTFI SHPC SHPL SHPB LGCF',
    tunnel: 'UM58 UM60 UM61 RTFL SHTP SHFD SHFH TNTP TNTC TNFD TNFH ARPT ARMP ARLP ARMC VETP VEMP VELP NRTI NRMP NRLP NRMC',
    midfoot: 'LGTN LGBN LGBC LGCC LGVN LGCN LGIC LGCU LGTM LGMM',
    extensors: 'UM30 UM32 UM59 UM64 TNTA TNFT TNEH TNED TNEB TNHB',
    dorsalSuperficial: 'NRSF NRDC NRCW NRSU NRLD NRSN NRX1 NRX2 NRX3 NRX4 NRX5 VEDA VEMM VELM VEDG VEGS VESS VEX1 VEX2 VEX3 VEX4 VEX5 NRDF NRDD',
    dorsalDeep: 'UM64 TNEB TNHB TNEH TNED ARAT ARDP ARLT ARMT ARAC ARDM ARDB NRDF NRDL NRMB NRDD NRX1 NRX2',
    dorsalArteries: 'ARAT ARFI ARFP ARMT ARMA ARDP ARAC ARLT ARDM ARDB ARPC ARPD ARX1 ARX2 ARX3 ARX4 ARX5',
    dorsalVeins: 'VETA VEDP VEDA VEMM VELM VEDG VEGS VESS VEX1 VEX2 VEX3 VEX4 VEX5',
    dorsalNerves: 'NRDF NRDL NRMB NRDD NRSF NRDC NRCW NRSU NRLD NRSN NRX1 NRX2 NRX3 NRX4 NRX5',
    flexors: 'UM58 UM60 UM61 UM62 UM63 UM65 UM66 TNTP TNPL TNHF TNFH TNFD TNFB TNAH TNAM',
    plantarArteries: 'ARPT ARFI ARMC ARLC ARMP ARLP ARDA ARPM ARDB ARD1 ARD2 ARD3 ARD4 ARD5',
    plantarVeins: 'VETP VEMP VELP VEPD VEPM VED1 VED2 VED3 VED4 VED5',
    plantarNerves: 'NRTI NRSU NRMC NRLA NRMP NRLP NRLB NRPD NRAH NRFB NRBX NRQP NRD1 NRD2 NRD3 NRD4 NRD5'
  };
  studyParts.dorsal = [studyParts.dorsalArteries, studyParts.dorsalVeins, studyParts.dorsalNerves].join(' ');
  // Only the artery dissection crosses the sole. Fade the parent
  // vessels behind the perforators and nail-fold branches.
  const plantarSupply = 'ARPT ARMP ARLP ARDA ARPM ARD1 ARD2 ARD3 ARD4 ARD5'.split(' ');
  studyParts.dorsalArteries += ' ARPN ' + plantarSupply.join(' ');
  studyParts.plantar = [studyParts.plantarArteries, studyParts.plantarVeins, studyParts.plantarNerves].join(' ');
  $('limbPreset').onchange = () => showStudy($('limbPreset').value);
  function showStudy(name) {
    if (!teachingLeg()) return;
    if (name === 'whole') return changeView(state.view);
    const [zone, angle, selected, enabled] = studies[name];
    state.failedSkin = false;
    state.highlight = null;
    state.limbPreset = name;
    state.zone = zone;
    state.selected = selected;
    state.layers = new Set(enabled);
    state.reveal = state.solo = state.pierce = false;
    state.hidden.clear();
    state.opacity.clear();
    filter.value = '';
    setAnkleOpacity();
    const include = studyParts[name]?.split(' ');
    for (const p of parts.filter(inView)) {
      if (include && enabled.includes(p.layer) && p.layer !== 'bone' && !include.includes(p.id)) state.hidden.add(p.id);
      if (p.layer === 'vessel' && ((name === 'arteries' && p.vein) || (name === 'veins' && !p.vein))) state.hidden.add(p.id);
      if (name === 'skin') continue;
      if (name === 'superficial' && p.layer === 'skin') state.opacity.set(p.id, 20);
      if (p.layer === 'bone' && name !== 'bones') {
        const routes = enabled.includes('vessel') || enabled.includes('nerve');
        state.opacity.set(p.id, routes ? (zone === 'foot' ? 48 : 25) : 88);
      }
      if (name === 'dorsalArteries' && plantarSupply.includes(p.id)) state.opacity.set(p.id, 32);
      if (name === 'ankleRoutes' && p.layer === 'tendon') state.opacity.set(p.id, 24);
      if (name === 'ankleBursae' && p.id === 'UM67') state.opacity.set(p.id, 51);
      if (name === 'dorsalDeep' && ['muscle','tendon'].includes(p.layer)) state.opacity.set(p.id, p.id === 'UM64' ? 44 : 30);
      if (name === 'ankleMedial' && ['LGTTN','LGTTC'].includes(p.id)) state.opacity.set(p.id, 69);
      if (name === 'tunnel' && p.layer === 'muscle') state.opacity.set(p.id, 56);
      if (name === 'flexors' && ['UM63','UM65','UM62','UM66'].includes(p.id)) state.opacity.set(p.id, 14);
      if (name === 'hamstrings' && ['UM26','UM27'].includes(p.id)) state.opacity.set(p.id, 15);
    }
    return load(angle);
  }
  function studyView(part) {
    if (part.teaching) return part.parent ? 'landmark' : part.view;
    if (part.layer === 'meniscus' || ['SPL84', 'SPL85'].includes(part.id)) return 'plateau';
    if (['SPL31', 'SPL32'].includes(part.id)) return 'front';
    if (part.id === 'SPL83') return 'condyle';
    if (part.id === 'SPL34') return 'medial';
    if (part.id === 'SPL33') return 'lateral';
    if (['vessel', 'nerve'].includes(part.layer)) return 'back';
    return 'whole';
  }
  function choose(id, fromList = false) {
    const p = byId.get(id);
    if (!p) return;
    state.highlight = id;
    if (p.layer === 'skin') state.failedSkin = false;
    if (p.teaching && (!augmented() || fromList || p.parent || (p.guideType && !visible(p)))) {
      teaching = true;
      if (!specimenView()) return changeView('spl', p);
      return applyPreset(studyView(p), p);
    }
    if (fromList && !legView() && p.context && ['UM15', 'UM16'].includes(p.id)) return changeView('context', p);
    if (!inView(p)) return changeView(viewOf(p), p);
    if (p.id === 'SPL34' && augmented() && (!state.hidden.has('EDMD') || !state.hidden.has('EDMC'))) {
      return applyPreset('medial', p);
    }
    if (p.spl && state.preset === 'landmark') return applyPreset(studyView(p), p);
    // Open the same unobstructed study view for a directory row and a
    // filtered result. A raw catalogue click can select a buried ligament.
    if (p.spl && fromList) return applyPreset(studyView(p), p);
    if (!visible(p)) state.preset = 'custom';
    if (state.solo && mode === '3d') orient();
    if (p.layer !== 'bone') state.pierce = false;
    if (fromList && !legView() && !p.spl && state.view !== 'body') {
      state.pierce = p.layer === 'bone' && (state.layers.size > 1 || !state.layers.has('bone'));
      state.reveal = p.layer !== 'bone' && (state.layers.size > 1 || !state.layers.has(p.layer));
    } else if (!legView()) state.reveal = false;
    if (legView() && fromList) {
      state.reveal = focusLeg(p);
      state.limbPreset = 'custom';
      state.opacity.delete(p.id);
    }
    if (legView() && fromList && mode !== 'flat') {
      [state.zone, state.angle] = locatePart(p);
      state.pierce = p.layer === 'bone' && (state.layers.size > 1 || !state.layers.has('bone'));
      if (mode === '3d') orient(state.angle);
      else return changeView(state.view, p);
    }
    state.selected = p.id;
    state.solo = false;
    state.hidden.delete(p.id);
    if (!state.layers.has(p.layer)) {
      state.layers.add(p.layer);
      if (mode !== 'flat') return load();
    }
    render();
  }
  function switchView(view) {
    if (view === 'mri') {
      teaching = false;
      return changeView('spl');
    }
    if (view === 'spl') teaching = true;
    const current = byId.get(state.selected);
    if (current.context || view === 'leg' || view === 'leftleg' || view === 'context' || current.spl || view === 'spl') return changeView(view);
    const pair = view === 'body'
      ? current.layer === 'bone' ? current : parts.find(p => p.key === 'patella' && p.side === current.side)
      : parts.find(p => !p.spl && p.key === current.key && p.side === view && knee(p));
    changeView(view, pair);
  }
  for (const id of ['fine', 'lite']) $(id).onclick = () => {
    if (legView()) {
      if (original === (id === 'lite')) return;
      original = id === 'lite';
      const bones = state.layers.size === 1 && state.layers.has('bone');
      return changeView(state.view, null, false, {zone: state.zone, angle: state.angle, bones});
    }
    if (specimenView()) {
      if (native === (id === 'fine')) return;
      native = id === 'fine';
      state.downgraded = false;
      return load();
    }
    if (fine === (id === 'fine')) return;
    fine = id === 'fine';
    const reset = state.solo;
    state.solo = false;
    load(reset);
  };
  async function inspect(p) {
    if (!state.layers.has('bone')) {
      state.layers.add('bone');
      await load();
      if (mode !== '3d' || !inView(p)) return;
    }
    state.pierce = false;
    state.selected = state.highlight = p.id;
    state.hidden.delete(p.id);
    state.solo = true;
    state.angle = p.key;
    if (p.key === 'patella') {
      scene.orient('back');
      scene.fit(p.id);
    } else scene.surface(p.id, p.key === 'tibia');
    render();
  }
  $('articular').onclick = () => {
    inspect(byId.get(state.selected));
    if (matchMedia('(max-width:999px)').matches) $('anatomyMain').scrollIntoView();
  };
  $('focusKnee').onclick = () => {
    const p = byId.get(state.selected);
    changeView(p.side, p);
  };
  $('restore').onclick = () => {
    state.labels = true;
    changeView(state.view);
  };
  $('dimension').onclick = () => {
    flat = mode !== 'flat';
    state.reveal = false;
    state.solo = false;
    load(true);
  };
  function changeAngle(direction) {
    if (surfaces[direction]) return inspect(parts.find(p => inView(p) && p.key === direction));
    state.solo = false;
    orient(direction);
    render();
  }
  const zones = $('legRegions').querySelectorAll('[data-zone]');
  for (const button of zones) button.onclick = () => {
    state.reveal = false;
    state.zone = button.dataset.zone;
    if (state.limbPreset !== 'whole') state.limbPreset = 'custom';
    changeAngle(state.zone !== 'foot' && footAngle(state.angle) ? 'front' : state.angle);
  };
  $('angle').onchange = event => {
    if (legView() && footAngle(event.target.value)) {
      if (state.zone !== 'foot') state.reveal = false;
      state.zone = 'foot';
    }
    changeAngle(event.target.value);
  };
  $('homeView').onclick = () => changeAngle('front');
  const dialog = $('theatre');
  const screen = canvas.closest('.ana-screen');
  const stage = screen.parentElement;
  $('expand').onclick = () => {
    if (dialog.open) return dialog.close();
    dialog.prepend(screen);
    $('expand').textContent = '收起';
    dialog.showModal();
    $('expand').focus({preventScroll: true});
  };
  dialog.onclose = () => {
    stage.prepend(screen);
    $('expand').textContent = '展开';
    $('expand').focus({preventScroll: true});
  };
  $('finish').onclick = () => {
    state.atlas = !state.atlas;
    render();
  };
  $('labels').onclick = () => {
    state.labels = !state.labels;
    render();
  };
  $('pierce').onclick = () => {
    if (state.reveal) {
      state.reveal = state.pierce = false;
      return render();
    }
    state.pierce = !state.pierce;
    if (state.pierce && (byId.get(state.selected).layer !== 'bone' || state.hidden.has(state.selected))) {
      const bones = parts.filter(p => inView(p) && p.layer === 'bone');
      const next = bones.find(visible) || bones[0];
      state.hidden.delete(next.id);
      state.selected = next.id;
    }
    render();
  };
  $('larger').onclick = () => scene.zoom(1.25);
  $('smaller').onclick = () => scene.zoom(.8);
  for (const layer of groups) $(layer).onclick = () => {
    state.reveal = false;
    state.limbPreset = 'custom';
    if (state.solo) orient();
    state.solo = false;
    state.preset = 'custom';
    state.pierce = false;
    if (state.layers.has(layer)) {
      state.layers.delete(layer);
      if (!state.layers.size) state.layers.add(layer === 'bone' ? 'muscle' : 'bone');
    } else {
      state.layers.add(layer);
      for (const p of parts) if (p.layer === layer && !p.guideType && !['EDMC', 'EDMD', 'EDPO'].includes(p.id)) state.hidden.delete(p.id);
      if (layer === 'ligament') for (const id of ['EDMC', 'EDMD', 'EDPO']) state.hidden.add(id);
      if (layer === 'skin') {
        state.failedSkin = false;
        state.selected = ({knee: 'SKKN', calf: 'SKCA', ankle: 'SKFT', foot: 'SKFT'})[state.zone] || 'SKTH';
        for (const p of parts) if (p.layer === 'skin') state.opacity.delete(p.id);
      }
      if (layer === 'fascia') state.selected = parts.find(p => inView(p) && p.layer === layer).id;
    }
    if (!state.layers.has(byId.get(state.selected).layer)) {
      state.selected = parts.find(p => inView(p) && state.layers.has(p.layer)).id;
    }
    state.hidden.delete(state.selected);
    load();
  };
  $('peel').onclick = () => {
    const p = byId.get(state.selected);
    if (p.layer === 'skin' && visible(p)) return $('hidePart').click();
    for (const item of parts) if (item.layer === 'skin') state.hidden.delete(item.id);
    state.reveal = state.pierce = false;
    render();
  };
  $('hidePart').onclick = () => {
    const p = byId.get(state.selected);
    if (!visible(p)) return choose(p.id);
    if (state.solo) orient();
    state.solo = false;
    state.reveal = false;
    state.hidden.add(p.id);
    state.limbPreset = 'custom';
    state.preset = 'custom';
    render();
  };
  $('solo').onclick = () => {
    const p = byId.get(state.selected);
    state.hidden.delete(p.id);
    state.pierce = false;
    state.reveal = false;
    state.highlight = state.selected;
    state.solo = !state.solo;
    if (state.solo) {
      if (state.slice != null) {
        state.slice = null;
        state.preset = 'custom';
      }
      scene.fit(p.id);
    }
    else orient();
    render();
  };
  $('alpha').oninput = () => {
    state.opacity.set(effectiveId(byId.get(state.selected)), Number($('alpha').value));
    $('alphaValue').value = $('alpha').value + '%';
    const p = byId.get(state.selected);
    scene.style({...state, selected: effectiveId(p), landmark: p.parent ? p : null, teaching: augmented()});
  };
  function step(amount) {
    const entries = parts.filter(inView);
    const index = entries.findIndex(p => p.id === state.selected);
    choose(entries[(index + amount + entries.length) % entries.length].id, true);
  }
  $('previousPart').onclick = () => step(-1);
  $('nextPart').onclick = () => step(1);
  $('lookup').onclick = () => {
    filter.focus({preventScroll: true});
    filter.scrollIntoView({block: 'center'});
  };
  filter.oninput = () => {
    plate.value = '';
    directory();
  };
  plate.onchange = () => {
    filter.value = '';
    $('parts').scrollTop = 0;
    directory();
  };
  $('parts').onclick = event => {
    const button = event.target.closest('button');
    if (!button) return;
    choose(mirror() ? button.dataset.id.replace(/^L-/, '') : button.dataset.id, true);
    if (matchMedia('(max-width:999px)').matches) {
      $('anatomyMain').scrollIntoView();
    } else {
      $('parts').querySelector('[aria-current=true]')?.focus({preventScroll: true});
    }
  };
  const requested = params.get('structure') || '';
  const leftId = requested.startsWith('L-') && byId.get(requested.slice(2))?.context;
  const initial = byId.get(leftId ? requested.slice(2) : requested);
  if (initial?.teaching) teaching = true;
  const limb = leftId || params.get('atlas') === 'leftleg' ? 'leftleg' : params.get('atlas') === 'leg' ? 'leg' : null;
  changeView(limb && (!initial || initial.context) ? limb : initial ? viewOf(initial) : params.get('atlas') === 'skeleton' ? 'body' : params.get('atlas') === 'long' ? 'context' : params.get('quality') === 'lite' || params.get('atlas') === 'body' ? 'right' : 'spl', initial);
})();

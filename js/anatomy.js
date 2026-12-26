(() => {
  'use strict';
  const $ = id => document.getElementById(id);
  const {parts, models, detailed, viewer, specimen} = JSON.parse($('anatomyData').content.textContent);
  const byId = new Map(parts.map(p => [p.id, p]));
  const views = {spl: '左膝', body: '全身骨架', right: '右膝', left: '左膝'};
  const layers = {bone: '骨骼', cartilage: '关节软骨', meniscus: '半月板', ligament: '韧带', pad: '脂肪体',
    tendon: '肌腱与髂胫束', muscle: '肌肉', vessel: '血管', nerve: '神经', fascia: '筋膜'};
  const allLayers = Object.keys(layers).filter(id => id !== 'fascia');
  // Presets peel layers or hide named structures. No transforms, joint
  // articulation, synthetic attachments or geometry from the other atlas.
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
    skeleton: ['front', ['bone'], [], 'SPL98']
  };
  const notes = {
    bone: '前面辨认髌骨。腓骨位于胫骨外侧，内外侧按标本自身区分。',
    cartilage: '股骨、胫骨内外侧及髌骨软骨独立分割。切换到下面观可查看股骨关节面。',
    meniscus: '从上面观察两侧半月板与胫骨平台的关系。腓骨一侧是外侧。',
    ligament: '前面观可剥离髌骨和髌韧带。切换到上面观，辨认两条交叉韧带与半月板的位置。',
    tendon: '侧面观可对照肌腱与侧副韧带。髂胫束仅含源分割上段，不代表完整附着范围。',
    pad: '髌下脂肪体位于髌韧带深面。可隐藏髌韧带观察。',
    muscle: '仅显示扫描范围内的肌肉段。肌腹和独立肌腱分层显示，断面不代表起止点。',
    vessel: '后面观可辨认腘血管与胫神经。红色示动脉，蓝色示静脉，血管小分支并未全部分割。',
    nerve: '后面观辨认腘窝的胫神经与偏外侧的腓总神经。黄色示神经，末梢分支待补。'
  };
  const canvas = $('volume'), poster = $('projection'), filter = $('filter');
  const camera = document.querySelector('.ana-camera');
  const tabs = document.querySelectorAll('[data-view]');
  const state = {labels: true, hidden: new Set(), opacity: new Map(), layers: new Set()};
  let scene, request, mode, available = true;
  const slow = navigator.connection?.saveData || /2g/.test(navigator.connection?.effectiveType);
  let flat = slow;
  const params = new URLSearchParams(location.search);
  const supportsDetail = typeof DecompressionStream === 'function';
  let fine = supportsDetail && !slow && params.get('quality') !== 'lite';
  const specimenView = () => state.view === 'spl';
  let native = false;
  const detailedView = () => fine && !specimenView() && state.view !== 'body';
  const currentModel = () => specimenView() ? specimen[native ? 'native' : 'mobile']
    : (detailedView() ? detailed : models)[state.view];
  const knee = p => p.region === '膝关节';
  const inView = p => p.spl ? specimenView() : state.view === 'body' ? p.layer === 'bone' : knee(p) && p.side === state.view;
  const viewOf = p => p.spl ? 'spl' : knee(p) ? p.side : 'body';
  const visible = p => state.layers.has(p.layer) && !state.hidden.has(p.id) && (!state.solo || state.selected === p.id);

  const angles = [...$('angle').options].map(option => [option, option.textContent]);
  const surfaces = {tibia: '俯视胫骨平台', femur: '仰视股骨远端', patella: '观察髌骨后面'};
  function orient(direction = 'front') {
    state.angle = direction;
    scene.orient(direction, state.view);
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
    const name = byId.get(id).zh;
    const width = name.length * 13 + 20;
    const right = x < w * .42;
    const start = right ? w - width - 12 : 12;
    const end = right ? start : start + width;
    const bottom = h - (right ? 164 : 85);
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
  function directory() {
    const query = filter.value.trim().toLowerCase();
    const matches = parts.filter(p => query
      ? [p.zh, p.en, p.id, p.representation, p.aliases, p.spl && '左' + p.zh].some(value => value && value.toLowerCase().includes(query))
      : inView(p));
    const scroll = $('parts').scrollTop;
    $('parts').replaceChildren();
    $('count').textContent = (query ? '全部区域 · ' : '') + matches.length + ' 项';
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
        name.textContent = (p.spl && query ? 'MRI · 左膝 / ' : '') + p.en;
        button.dataset.id = p.id;
        button.setAttribute('aria-current', String(p.id === state.selected));
        if (mode === '3d' && inView(p) && !visible(p)) tag.textContent = '未显示';
        else if (p.id === state.selected) tag.textContent = '已选';
        button.append(p.zh, name, tag);
        $('parts').append(button);
      }
    }
    if (!matches.length) $('parts').textContent = '未收录该结构，试试“髌骨”或“tibia”。';
    $('parts').scrollTop = query ? 0 : scroll;
  }

  function render() {
    const p = byId.get(state.selected);
    const body = state.view === 'body';
    const active = mode === '3d';
    const spl = specimenView();
    const high = spl ? native : detailedView();
    $('limits').hidden = !spl;
    $('sliceControl').hidden = !active || state.slice == null;
    $('modelInfo').hidden = !spl;
    if (spl) {
      const size = [...state.layers].reduce((sum, layer) => sum + specimen.native[layer].bytes, 0);
      $('modelInfo').textContent = state.noSection ? '切面加载失败，已恢复整膝。' : state.slice != null ? '矢状面 · 同标本分割标签 · 拖动滑块改变切面' : (state.downgraded ? '原始面加载失败，已回到轻量版。' : '') +
        '同一左膝 · 48 项 · 研究教学专用 · 原始面 ' + (size / 1e6).toFixed(1) + ' MB';
    }
    $('preset').hidden = !spl;
    $('preset').value = state.preset;
    $('preset').disabled = !active;
    $('fine').textContent = spl ? '原始面' : '精细 3.0';
    $('lite').textContent = spl ? '轻量' : '轻量 4.0';
    for (const direction of ['top', 'bottom']) {
      $('angle').querySelector('[value="' + direction + '"]').hidden = !spl;
    }
    $('quality').hidden = body;
    $('orientation').hidden = active;
    $('marker').hidden = true;
    $('angle').hidden = $('labels').hidden = !active;
    $('sides').disabled = $('sides').hidden = body;
    $('surfaces').disabled = $('surfaces').hidden = body || spl;
    for (const [option, name] of angles) option.textContent = (body ? '全身' : views[state.view]) + ' · ' + name;
    $('angle').value = state.angle;
    $('labels').setAttribute('aria-pressed', String(state.labels));
    $('pierce').hidden = !active || state.solo || !state.layers.has('bone') || state.layers.size < 2;
    $('pierce').setAttribute('aria-pressed', String(state.pierce));
    $('fine').disabled = !supportsDetail || (spl && mode === 'flat');
    $('fine').setAttribute('aria-pressed', String(high));
    $('lite').setAttribute('aria-pressed', String(!high));
    for (const tab of tabs) tab.setAttribute('aria-pressed', String(state.view === tab.dataset.view));
    for (const layer of Object.keys(layers)) {
      $(layer).hidden = spl ? layer === 'fascia' : !['bone', 'muscle', 'fascia'].includes(layer);
      $(layer).setAttribute('aria-pressed', String(active ? state.layers.has(layer) : layer === 'bone'));
      $(layer).disabled = !active || body;
    }
    const textOnly = mode === 'flat' && poster.hidden;
    $('textOnly').hidden = !textOnly;
    $('textName').textContent = p.zh;
    $('textEnglish').textContent = p.en;
    $('orientation').textContent = views[state.view] + (active ? ' · 3D' : mode === 'loading' ? '' : textOnly ? ' · 目录' : ' · 二维正面');
    $('detailType').textContent = (spl ? 'MRI · 左膝' : knee(p) ? '膝周' : p.region) + ' / ' + layers[p.layer] + (active && !visible(p) ? ' · 未显示' : '');
    $('partName').textContent = p.zh;
    $('partEnglish').textContent = p.en;
    $('fma').textContent = p.id;
    $('modelField').textContent = high ? '源数据' : '模型编号';
    $('representation').textContent = high ? '3.0 · 95% 减面' : p.representation;
    $('sourceField').textContent = high ? '源文件' : '源元素';
    $('elements').textContent = high ? p.id + '.obj' : p.elements;
    $('dataset').textContent = high ? 'BodyParts3D 3.0 ↗' : 'BodyParts3D 4.0 ↗';
    $('dataset').href = high ? 'https://dbarchive.biosciencedbc.jp/data/bodyparts3d/20110915/README_e.html'
      : 'https://dbarchive.biosciencedbc.jp/en/bodyparts3d/download.html';
    if (spl) {
      $('modelField').textContent = '当前网格';
      $('representation').textContent = (native ? p.triangles : p.mobileTriangles).toLocaleString('zh-CN') + ' 面';
      $('sourceField').textContent = '奈特图谱';
      $('elements').textContent = p.plate ? '图 ' + p.plate + ' · 第 ' + (p.plate + 41) + ' 页' : '对应图版待核';
      $('dataset').textContent = 'SPL Knee Atlas ↗';
      $('dataset').href = 'https://www.openanatomy.org/atlas-pages/atlas-spl-knee.html';
    }
    $('articular').hidden = spl || body || !surfaces[p.key] || state.solo;
    $('articular').textContent = surfaces[p.key] || '';
    $('partTools').hidden = !active;
    $('hidePart').textContent = visible(p) ? '隐藏' : '显示';
    $('solo').textContent = state.solo ? '退出单显' : '单独显示';
    $('solo').setAttribute('aria-pressed', String(state.solo));
    $('alpha').disabled = !visible(p);
    $('alpha').value = state.opacity.get(p.id) ?? 100;
    $('alphaValue').value = $('alpha').value + '%';
    $('focusKnee').hidden = !body || !knee(p);
    if (knee(p)) $('focusKnee').textContent = '进入' + views[p.side] + '详情 →';
    $('atlasLink').hidden = p.key !== 'tibia';
    $('scope').textContent = spl ? notes[p.layer] : body ? '全身仅供骨性定位。可选左右膝查看局部，其他区域精细结构待补。'
      : '骨肌模型独立展示。交叉韧带、半月板等见左膝 MRI，两套数据不叠加。';
    directory();
    if (active) {
      scene.style(state);
      const zoom = matchMedia('(pointer: coarse)').matches ? '双指缩放' : '滚轮缩放';
      $('stageStatus').textContent = scene.isSurface() ? '局部裁切' : state.pierce ? '仅选骨骼'
        : $('pierce').hidden ? '拖动旋转\n' + zoom : '';
    }
  }

  function fallback(reason) {
    request?.abort();
    mode = 'flat';
    canvas.hidden = camera.hidden = true;
    $('dimension').hidden = !available || (specimenView() && !supportsDetail);
    $('dimension').textContent = '加载三维';
    $('stageStatus').textContent = reason;
    poster.hidden = false;
    poster.alt = views[state.view] + '骨骼正面投影，静态图';
    poster.src = currentModel().poster.url;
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

  function failed(reason, reset) {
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
    fallback(reason);
  }
  async function load(reset = false) {
    request?.abort();
    const model = currentModel();
    if (reset) state.angle = reset === true ? 'front' : reset;
    if (specimenView() && !supportsDetail) return fallback('浏览器不支持解压，可切换至左右膝骨肌轻量版。');
    if (flat || !available) return fallback('静态骨骼图 · 可用目录查阅结构');
    if (!scene && !canRender()) {
      available = false;
      return fallback('不支持 WebGL 2，已切换到二维骨骼图。');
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
      $('stageStatus').textContent = specimenView() && native ? '正在加载原始面…' : '正在加载' + views[state.view] + '…';
      render();
      if (!scene) {
        const {makeViewer} = await import(viewer);
        if (controller.signal.aborted) return;
        scene = makeViewer(canvas, id => {
          if (!state.solo) choose(id);
        }, lost, anchor, freeView);
      }
      await scene.show(model, [...state.layers], controller.signal, state.slice != null);
      if (controller.signal.aborted) return;
      canvas.hidden = camera.hidden = false;
      mode = '3d';
      if (reset) orient(state.angle);
      else scene.resize();
      render();
    } catch {
      if (!controller.signal.aborted) failed('三维加载失败，可用目录或重试三维。', reset);
    } finally {
      clearTimeout(timer);
    }
  }

  function applyPreset(name, part) {
    const [direction, enabled, removed, selected] = presets[name];
    state.slice = name === 'section' ? 51 : null;
    $('slice').value = '51';
    state.noSection = false;
    state.preset = name;
    state.pierce = state.solo = false;
    state.selected = part?.id || selected;
    state.layers = new Set(enabled);
    state.hidden = new Set(removed.map(n => 'SPL' + n));
    state.opacity.clear();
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
  function changeView(view, part) {
    state.view = view;
    state.slice = null;
    state.angle = 'front';
    state.pierce = false;
    const p = part || parts.find(item => inView(item) && item.key === 'patella');
    state.selected = p.id;
    state.solo = false;
    state.opacity.clear();
    state.hidden.clear();
    state.downgraded = false;
    state.layers = new Set(['bone', p.layer]);
    filter.value = '';
    $('parts').scrollTop = 0;
    if (specimenView()) return applyPreset(part ? studyView(part) : 'whole', part);
    native = false;
    load(true);
  }
  function studyView(part) {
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
    if (!inView(p)) return changeView(viewOf(p), p);
    if (p.spl && fromList && filter.value && studyView(p) !== 'whole') return applyPreset(studyView(p), p);
    if (!visible(p)) state.preset = 'custom';
    if (state.solo && mode === '3d') orient();
    if (p.layer !== 'bone') state.pierce = false;
    state.selected = p.id;
    state.solo = false;
    state.hidden.delete(p.id);
    if (!state.layers.has(p.layer)) {
      state.layers.add(p.layer);
      if (mode !== 'flat') return load();
    }
    render();
  }
  for (const tab of tabs) tab.onclick = () => {
    const view = tab.dataset.view;
    const current = byId.get(state.selected);
    if (current.spl || view === 'spl') return changeView(view);
    const pair = view === 'body'
      ? current.layer === 'bone' ? current : parts.find(p => p.key === 'patella' && p.side === current.side)
      : parts.find(p => !p.spl && p.key === current.key && p.side === view && knee(p));
    changeView(view, pair);
  };
  for (const id of ['fine', 'lite']) $(id).onclick = () => {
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
    state.selected = p.id;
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
    state.solo = false;
    load(true);
  };
  function changeAngle(direction) {
    if (surfaces[direction]) return inspect(parts.find(p => inView(p) && p.key === direction));
    state.solo = false;
    orient(direction);
    render();
  }
  $('angle').onchange = event => changeAngle(event.target.value);
  $('homeView').onclick = () => changeAngle('front');
  $('labels').onclick = () => {
    state.labels = !state.labels;
    render();
  };
  $('pierce').onclick = () => {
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
  for (const layer of Object.keys(layers)) $(layer).onclick = () => {
    if (state.solo) orient();
    state.solo = false;
    state.preset = 'custom';
    state.pierce = false;
    if (state.layers.has(layer)) {
      state.layers.delete(layer);
      if (!state.layers.size) state.layers.add(layer === 'bone' ? 'muscle' : 'bone');
    } else {
      state.layers.add(layer);
      if (layer === 'fascia') state.selected = parts.find(p => inView(p) && p.layer === layer).id;
    }
    if (!state.layers.has(byId.get(state.selected).layer)) {
      state.selected = parts.find(p => inView(p) && state.layers.has(p.layer)).id;
    }
    state.hidden.delete(state.selected);
    load();
  };
  $('hidePart').onclick = () => {
    const p = byId.get(state.selected);
    if (!visible(p)) return choose(p.id);
    if (state.solo) orient();
    state.solo = false;
    state.hidden.add(p.id);
    state.preset = 'custom';
    render();
  };
  $('solo').onclick = () => {
    const p = byId.get(state.selected);
    state.hidden.delete(p.id);
    state.pierce = false;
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
    state.opacity.set(state.selected, Number($('alpha').value));
    $('alphaValue').value = $('alpha').value + '%';
    scene.style(state);
  };
  function step(amount) {
    const entries = parts.filter(inView);
    const index = entries.findIndex(p => p.id === state.selected);
    choose(entries[(index + amount + entries.length) % entries.length].id);
  }
  $('previousPart').onclick = () => step(-1);
  $('nextPart').onclick = () => step(1);
  $('lookup').onclick = () => {
    filter.focus({preventScroll: true});
    filter.scrollIntoView({block: 'center'});
  };
  filter.oninput = directory;
  $('parts').onclick = event => {
    const button = event.target.closest('button');
    if (!button) return;
    choose(button.dataset.id, true);
    if (matchMedia('(max-width:999px)').matches) {
      $('anatomyMain').scrollIntoView();
    } else {
      $('parts').querySelector('[aria-current=true]')?.focus({preventScroll: true});
    }
  };
  const initial = byId.get(new URLSearchParams(location.search).get('structure'));
  changeView(initial ? viewOf(initial) : params.get('quality') === 'lite' || params.get('atlas') === 'body' ? 'right' : 'spl', initial);
})();

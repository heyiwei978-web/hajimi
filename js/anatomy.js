(() => {
  'use strict';
  const $ = id => document.getElementById(id);
  const {parts, models, detailed, viewer} = JSON.parse($('anatomyData').content.textContent);
  const byId = new Map(parts.map(p => [p.id, p]));
  const views = {body: '全身骨架', right: '右膝', left: '左膝'};
  const layers = {bone: '骨骼', muscle: '肌肉'};
  const canvas = $('volume'), poster = $('projection'), filter = $('filter');
  const camera = document.querySelector('.ana-camera');
  const tabs = document.querySelectorAll('[data-view]');
  const state = {hidden: new Set(), opacity: new Map(), layers: new Set()};
  let scene, request, mode, available = true;
  const slow = navigator.connection?.saveData || /2g/.test(navigator.connection?.effectiveType);
  let flat = slow;
  const params = new URLSearchParams(location.search);
  const supportsDetail = typeof DecompressionStream === 'function';
  let fine = supportsDetail && !slow && params.get('quality') !== 'lite';
  const detailedView = () => fine && state.view !== 'body';
  const currentModel = () => (detailedView() ? detailed : models)[state.view];
  const knee = p => p.region === '膝关节';
  const inView = p => state.view === 'body' ? p.layer === 'bone' : knee(p) && p.side === state.view;
  const visible = p => state.layers.has(p.layer) && !state.hidden.has(p.id) && (!state.solo || state.selected === p.id);

  function directory() {
    const query = filter.value.trim().toLowerCase();
    const matches = parts.filter(p => query
      ? [p.zh, p.en, p.id, p.representation].some(value => value.toLowerCase().includes(query))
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
        name.textContent = p.en;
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
    const high = detailedView();
    $('quality').hidden = body;
    $('fine').disabled = !supportsDetail;
    $('fine').setAttribute('aria-pressed', String(high));
    $('lite').setAttribute('aria-pressed', String(!high));
    for (const tab of tabs) tab.setAttribute('aria-pressed', String(state.view === tab.dataset.view));
    for (const layer of Object.keys(layers)) {
      $(layer).setAttribute('aria-pressed', String(active ? state.layers.has(layer) : layer === 'bone'));
      $(layer).disabled = !active || body;
    }
    const textOnly = mode === 'flat' && poster.hidden;
    $('textOnly').hidden = !textOnly;
    $('textName').textContent = p.zh;
    $('textEnglish').textContent = p.en;
    $('orientation').textContent = views[state.view] + (active ? ' · 3D' : mode === 'loading' ? '' : textOnly ? ' · 目录' : ' · 二维正面');
    $('detailType').textContent = p.region + ' / ' + layers[p.layer] + (active && !visible(p) ? ' · 未显示' : '');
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
    $('articular').hidden = body || !['femur', 'tibia'].includes(p.key) || state.solo;
    $('articular').textContent = p.key === 'tibia' ? '俯视胫骨平台' : '仰视股骨远端';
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
    $('scope').textContent = body ? '全身仅供骨性定位。可选左右膝查看局部，其他区域精细结构待补。'
      : '仅展示所列骨骼与部分肌肉。前后交叉韧带、半月板等结构待补。左右按模型自身区分。';
    directory();
    if (active) {
      scene.style(state);
      const zoom = matchMedia('(pointer: coarse)').matches ? '双指缩放' : '滚轮缩放';
      $('stageStatus').textContent = scene.isSurface() ? '局部裁切\n拖动旋转\n' + zoom
        : '拖动旋转\n' + zoom + '\n点击选取';
    }
  }

  function fallback(reason) {
    request?.abort();
    mode = 'flat';
    canvas.hidden = camera.hidden = true;
    $('dimension').hidden = !available;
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

  async function load(reset = false) {
    request?.abort();
    const model = currentModel();
    if (flat || !available) return fallback('静态骨骼图 · 可用目录查阅结构');
    if (!scene && !canRender()) {
      available = false;
      return fallback('不支持 WebGL 2，已切换到二维骨骼图。');
    }
    const controller = request = new AbortController();
    const timer = setTimeout(() => {
      if (controller === request) fallback('加载超时，可用目录或重试三维。');
    }, 12000);
    try {
      mode = 'loading';
      canvas.hidden = camera.hidden = poster.hidden = true;
      $('dimension').hidden = false;
      $('dimension').textContent = '切换二维';
      $('stageStatus').textContent = '正在加载' + views[state.view] + '…';
      render();
      if (!scene) {
        const {makeViewer} = await import(viewer);
        if (controller.signal.aborted) return;
        scene = makeViewer(canvas, choose, lost);
      }
      await scene.show(model, [...state.layers], controller.signal);
      if (controller.signal.aborted) return;
      canvas.hidden = camera.hidden = false;
      mode = '3d';
      if (reset) scene.orient();
      else scene.resize();
      render();
    } catch {
      if (!controller.signal.aborted) fallback('三维加载失败，可用目录或重试三维。');
    } finally {
      clearTimeout(timer);
    }
  }

  function changeView(view, part) {
    state.view = view;
    const p = part || parts.find(item => inView(item) && item.key === 'patella');
    state.selected = p.id;
    state.solo = false;
    state.opacity.clear();
    state.hidden.clear();
    state.layers = new Set(['bone', p.layer]);
    filter.value = '';
    $('parts').scrollTop = 0;
    load(true);
  }
  function choose(id) {
    const p = byId.get(id);
    if (!p) return;
    if (!inView(p)) return changeView(knee(p) ? p.side : 'body', p);
    if (state.solo && mode === '3d') scene.orient();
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
    const pair = view === 'body'
      ? current.layer === 'bone' ? current : parts.find(p => p.key === 'patella' && p.side === current.side)
      : parts.find(p => p.key === current.key && p.side === view && knee(p));
    changeView(view, pair);
  };
  for (const id of ['fine', 'lite']) $(id).onclick = () => {
    if (fine === (id === 'fine')) return;
    fine = id === 'fine';
    const reset = state.solo;
    state.solo = false;
    load(reset);
  };
  $('articular').onclick = () => {
    const p = byId.get(state.selected);
    state.hidden.delete(p.id);
    state.solo = true;
    scene.surface(p.id, p.key === 'tibia');
    render();
    if (matchMedia('(max-width:999px)').matches) $('anatomyMain').scrollIntoView();
  };
  $('focusKnee').onclick = () => {
    const p = byId.get(state.selected);
    changeView(p.side, p);
  };
  $('restore').onclick = () => changeView(state.view);
  $('dimension').onclick = () => {
    flat = mode !== 'flat';
    state.solo = false;
    load(true);
  };
  for (const id of ['front', 'back']) $(id).onclick = () => {
    scene.orient(id === 'back');
    render();
  };
  $('larger').onclick = () => scene.zoom(1.25);
  $('smaller').onclick = () => scene.zoom(.8);
  for (const layer of Object.keys(layers)) $(layer).onclick = () => {
    if (state.solo) scene.orient();
    state.solo = false;
    if (state.layers.has(layer)) {
      state.layers.delete(layer);
      if (!state.layers.size) state.layers.add(layer === 'bone' ? 'muscle' : 'bone');
    } else state.layers.add(layer);
    if (!state.layers.has(byId.get(state.selected).layer)) {
      state.selected = parts.find(p => inView(p) && state.layers.has(p.layer)).id;
    }
    state.hidden.delete(state.selected);
    load();
  };
  $('hidePart').onclick = () => {
    const p = byId.get(state.selected);
    if (!visible(p)) return choose(p.id);
    if (state.solo) scene.orient();
    state.solo = false;
    state.hidden.add(p.id);
    render();
  };
  $('solo').onclick = () => {
    const p = byId.get(state.selected);
    state.hidden.delete(p.id);
    state.solo = !state.solo;
    if (state.solo) scene.fit(p.id);
    else scene.orient();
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
    choose(button.dataset.id);
    if (matchMedia('(max-width:999px)').matches) {
      $('anatomyMain').scrollIntoView();
    } else {
      $('parts').querySelector('[aria-current=true]')?.focus({preventScroll: true});
    }
  };
  const initial = byId.get(new URLSearchParams(location.search).get('structure'));
  changeView(initial ? (knee(initial) ? initial.side : 'body') : 'right', initial);
})();

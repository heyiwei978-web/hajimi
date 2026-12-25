(() => {
  'use strict';
  const $ = id => document.getElementById(id);
  const {parts, models, detailed, viewer} = JSON.parse($('anatomyData').content.textContent);
  const byId = new Map(parts.map(p => [p.id, p]));
  const views = {body: '全身骨架', right: '右膝', left: '左膝'};
  const layers = {bone: '骨骼', muscle: '肌肉', fascia: '筋膜'};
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
  const detailedView = () => fine && state.view !== 'body';
  const currentModel = () => (detailedView() ? detailed : models)[state.view];
  const knee = p => p.region === '膝关节';
  const inView = p => state.view === 'body' ? p.layer === 'bone' : knee(p) && p.side === state.view;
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
    $('openFocus').hidden = !active || !high || !visible(p) || typeof dialog.showModal !== 'function';
    $('orientation').hidden = active;
    $('marker').hidden = true;
    $('angle').hidden = $('labels').hidden = !active;
    $('sides').disabled = $('sides').hidden = body;
    $('surfaces').disabled = $('surfaces').hidden = body;
    for (const [option, name] of angles) option.textContent = (body ? '全身' : views[state.view]) + ' · ' + name;
    $('angle').value = state.angle;
    $('labels').setAttribute('aria-pressed', String(state.labels));
    $('pierce').hidden = !active || state.solo || !state.layers.has('bone') || state.layers.size < 2;
    $('pierce').setAttribute('aria-pressed', String(state.pierce));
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
    $('detailType').textContent = (knee(p) ? '膝周' : p.region) + ' / ' + layers[p.layer] + (active && !visible(p) ? ' · 未显示' : '');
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
    $('articular').hidden = body || !surfaces[p.key] || state.solo;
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
    $('scope').textContent = body ? '全身仅供骨性定位。可选左右膝查看局部，其他区域精细结构待补。'
      : '膝周仅含所列骨骼、肌肉与髂胫束。前后交叉韧带、半月板等结构待补。左右按模型自身区分。';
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
    if (dialog.open) dialog.close();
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
    if (reset) state.angle = 'front';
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
        scene = makeViewer(canvas, id => {
          if (!state.solo) choose(id);
        }, lost, anchor, freeView);
      }
      await scene.show(model, [...state.layers], controller.signal);
      if (controller.signal.aborted) return;
      canvas.hidden = camera.hidden = false;
      mode = '3d';
      if (reset) orient();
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
    state.angle = 'front';
    state.pierce = false;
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
    render();
  };
  $('solo').onclick = () => {
    const p = byId.get(state.selected);
    state.hidden.delete(p.id);
    state.pierce = false;
    state.solo = !state.solo;
    if (state.solo) scene.fit(p.id);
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
    choose(button.dataset.id);
    if (matchMedia('(max-width:999px)').matches) {
      $('anatomyMain').scrollIntoView();
    } else {
      $('parts').querySelector('[aria-current=true]')?.focus({preventScroll: true});
    }
  };
  const dialog = $('closeUp');
  let focusIndex, focus;
  function focusStatus(source, message) {
    const {part, entry} = focus;
    const bone = part.layer === 'bone';
    $('focusSource').setAttribute('aria-pressed', String(source));
    $('focusStandard').setAttribute('aria-pressed', String(!source));
    const older = bone && source;
    const note = bone ? (older ? '2009 归档 · 独立单骨' : '精细 3.0 · 单骨') : '3.0 · 膝周局部裁切';
    const numbers = entry && (source ? entry.triangles : entry.baselineTriangles);
    const suffix = numbers ? ' · ' + numbers.toLocaleString('zh-CN') + (bone ? ' 面（整骨）' : ' 面') : '';
    $('focusStatus').textContent = message || note + suffix;
    $('focusNote').textContent = bone
      ? '两版独立居中，密度不代表医学准确度。' + (part.key === 'patella' ? '整骨显示。' : '仅显示关节端。') +
        (older && part.key === 'femur' ? '含内壳，外表面 ' + entry.outerTriangles.toLocaleString('zh-CN') + ' 面。' : '')
      : '同一 3.0 模型，比较膝周原面和简化面。裁切边缘不代表结构起止点。';
    $('focusTerms').hidden = !focusIndex;
    if (focusIndex) {
      const terms = older ? focusIndex.bone : focusIndex.soft;
      $('focusCredit').textContent = terms.credit + ' · ' + (source ? entry.file : part.id + '.obj') +
        ' · 坐标转换、合并重合顶点、压缩' + (!source && !bone ? '、简化' : '');
      $('focusConditions').textContent = older
        ? 'Standard License · ' + terms.license + '\nAdditional License\n' + terms.additional.join('\n') : '';
      $('focusLicense').href = terms.terms;
    }
  }
  async function requestSurface() {
    const here = focus;
    here.controller?.abort();
    const controller = here.controller = new AbortController();
    const {signal} = controller;
    const timeout = setTimeout(() => controller.abort(), 12000);
    $('focusSource').disabled = true;
    focusStatus(false, '正在加载单个结构，当前网格可旋转…');
    try {
      if (!focusIndex) {
        const response = await fetch($('focusManifest').href, {signal});
        if (!response.ok) throw new Error('Missing close-up index');
        const data = await response.json();
        signal.throwIfAborted();
        focusIndex = data;
      }
      const {part} = here;
      const entry = focusIndex.parts[part.id];
      if (entry.id !== part.id || entry.side !== part.side || entry.layer !== part.layer ||
          entry.source !== (part.layer === 'bone' ? '20090209' : '20110915') ||
          !entry.url.startsWith('/assets/anatomy-focus-' + part.id + '-')) throw new Error('Invalid close-up');
      here.entry = entry;
      await here.view.replace(entry, signal);
      signal.throwIfAborted();
      focusStatus(true);
    } catch {
      if (focus === here && here.controller === controller) {
        here.view.standard();
        focusStatus(false, '特写加载失败，已保留当前网格。点右侧选项重试。');
      }
    } finally {
      clearTimeout(timeout);
      if (focus === here && here.controller === controller) $('focusSource').disabled = false;
    }
  }
  $('openFocus').onclick = () => {
    if (focus || !detailedView() || mode !== '3d') return;
    const part = byId.get(state.selected);
    $('focusName').textContent = part.zh + ' · 特写';
    $('focusStandard').textContent = part.layer === 'bone' ? '精细 3.0' : '简化面';
    $('focusSource').textContent = part.layer === 'bone' ? '2009 骨面' : '原始面';
    $('focusTerms').open = false;
    dialog.showModal();
    focus = {part, view: scene.closeUp(part, $('focusSlot')), label: canvas.getAttribute('aria-label')};
    canvas.setAttribute('aria-label', part.zh + '独立特写，可拖动旋转和缩放。');
    requestSurface();
  };
  $('focusStandard').onclick = () => {
    const current = focus.controller;
    focus.controller = null;
    current?.abort();
    $('focusSource').disabled = false;
    focus.view.standard();
    focusStatus(false);
  };
  $('focusSource').onclick = () => {
    if ($('focusSource').getAttribute('aria-pressed') !== 'true') requestSurface();
  };
  $('focusReset').onclick = () => focus.view.reset();
  $('focusIn').onclick = () => scene.zoom(1.25);
  $('focusOut').onclick = () => scene.zoom(.8);
  $('leaveFocus').onclick = () => dialog.close();
  dialog.onclose = () => {
    if (!focus) return;
    focus.controller?.abort();
    focus.view.close();
    canvas.setAttribute('aria-label', focus.label);
    focus = null;
    render();
  };
  const initial = byId.get(new URLSearchParams(location.search).get('structure'));
  changeView(initial ? (knee(initial) ? initial.side : 'body') : 'right', initial);
})();

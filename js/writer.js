/* 病历书写台（/writer）页面：病例主体＋可加减的文书与段落（改版 M1）。
   病例内容只在本页内存中；localStorage 只保存院内栏名、顺序、附加栏、复制格式，以及医生点「保存」存下的「我的默认」
   （按病种包记改过的选项和自己写的栏，空里按本例填写的内容不记）。
   不把栏目内容写进报错信息或控制台（见 docs/record-writer-plan-20261206.md）。 */
(() => {
  'use strict';
  const Core = globalThis.HajimiWriterCore;
  const Modules = globalThis.HajimiWriterModules;
  const Packs = globalThis.HajimiWriterPacks;
  const Labs = globalThis.HajimiWriterLabs;
  const UI_KEY = 'hajimi-writer-ui-v1';
  // v2：栏目按院内真实空白文书重排（2026-12-14），模拟版时期存的栏名、顺序不再适用。
  const LAYOUT_KEY = 'hajimi-writer-layout-v2';
  const FORMAT_KEY = 'hajimi-writer-format-v1';
  const MINE_KEY = 'hajimi-writer-mine-v1';
  const TEXT_KEY = 'hajimi-writer-mine-text-v1';
  const $ = id => document.getElementById(id);
  const STATUS_TEXT = {missing: '待补', pending: '待核对', checked: '已核对', na: '不适用', ref: '院内引用 · 可不填'};

  let state = newCase();
  let layout = loadLayout();
  let format = loadFormat();
  let mine = loadMine();
  let texts = loadTexts();
  let current = 'first';
  let inputSeq = 0;

  function newCase() {
    const fresh = Core.createCase();
    Core.defaultLoadout(fresh);
    return fresh;
  }
  function loadLayout() {
    try {
      return Core.normalizeLayout(JSON.parse(localStorage.getItem(LAYOUT_KEY) || 'null'));
    } catch {
      return Core.normalizeLayout(null);
    }
  }
  function saveLayout() {
    try {
      localStorage.setItem(LAYOUT_KEY, JSON.stringify(layout));
    } catch {
      notify('浏览器不允许保存栏目设置，本次调整仅在本页有效。');
    }
  }

  // 复制格式：只存几个格式开关，不含病例内容。
  function loadFormat() {
    try { return Core.normalizeFormat(JSON.parse(localStorage.getItem(FORMAT_KEY) || 'null')); } catch { return Core.normalizeFormat(null); }
  }
  const FORMAT_SAMPLE = [
    {label: '主诉', input: 'single', text: '虚构示例：膝痛5年'},
    {label: '诊疗计划', input: 'multi', text: '1. 完善术前检查。\n2. 计划手术治疗'}
  ];
  function renderFormat() {
    const form = $('writerFormat');
    for (const [key, value] of Object.entries(format)) form.elements[key].value = String(value);
    // 预览只用虚构示例，按当前格式拼出。
    const doc = {slots: {}};
    const fields = FORMAT_SAMPLE.map((item, index) => {
      doc.slots['s' + index] = {segments: [{text: item.text}]};
      return {id: 's' + index, label: item.label, input: item.input};
    });
    const parts = fields.map(field => {
      const body = Core.slotText(doc, field, format);
      const inline = field.input === 'single' || format.merge || !format.labelBreak;
      return format.labels ? field.label + '：' + (inline ? body : '\n' + body) : body;
    });
    $('writerFormatPreview').textContent = parts.join(format.gap === 'blank' ? '\n\n' : '\n');
  }
  function onFormatChange() {
    const form = $('writerFormat');
    const read = name => form.elements[name].value;
    format = Core.normalizeFormat({labels: read('labels') === 'true', labelBreak: read('labelBreak') === 'true', gap: read('gap'), numbering: read('numbering'), merge: read('merge') === 'true'});
    try {
      localStorage.setItem(FORMAT_KEY, JSON.stringify(format));
      notify('已保存复制格式，之后复制本栏和整份都按这个格式。');
    } catch {
      notify('浏览器不允许保存复制格式，本次调整仅在本页有效。');
    }
    renderFormat();
  }

  // 我的默认：选项 {病种包 id: {选项键: 选项文字}}，自己写的栏 {病种包 id: {文书.栏: 模板}}；读取时只保留字符串，防止异常数据。
  function loadMine() {
    try {
      const raw = JSON.parse(localStorage.getItem(MINE_KEY) || 'null');
      const out = {};
      if (raw && typeof raw === 'object') {
        for (const [id, map] of Object.entries(raw)) {
          if (!Packs?.byId(id) || !map || typeof map !== 'object') continue;
          // 主诉、现病史、专科情况已从入院记录移到首次病程记录，文字不变，选项位置照旧（2026-12-14）。
          const clean = Object.fromEntries(Object.entries(map).filter(([key, value]) => typeof value === 'string' && key.length <= 80 && value.length <= 300).slice(0, 500)
            .map(([key, value]) => [key.replace(/^admission\.(complaint|hpi|specialty)\./, 'first.$1.'), value]));
          if (Object.keys(clean).length) out[id] = clean;
        }
      }
      return out;
    } catch {
      return {};
    }
  }
  function loadTexts() {
    try {
      const raw = JSON.parse(localStorage.getItem(TEXT_KEY) || 'null');
      const out = {};
      if (raw && typeof raw === 'object') {
        for (const [id, map] of Object.entries(raw)) {
          if (!Packs?.byId(id) || !map || typeof map !== 'object') continue;
          const clean = Object.fromEntries(Object.entries(map).filter(([key, value]) => typeof value === 'string' && value.length <= 8000
            && (Packs.OWN_KEY.test(key) || /^case\.(diagnosis|treatment|second)(@双)?$/.test(key))).slice(0, 300));
          if (Object.keys(clean).length) out[id] = clean;
        }
      }
      return out;
    } catch {
      return {};
    }
  }
  function saveMine() {
    try {
      localStorage.setItem(MINE_KEY, JSON.stringify(mine));
      localStorage.setItem(TEXT_KEY, JSON.stringify(texts));
      return true;
    } catch {
      notify('浏览器不允许保存，「我的默认」仅在本页有效。');
      return false;
    }
  }
  const mineCount = id => Object.keys(mine[id] || {}).length + Object.keys(texts[id] || {}).length;
  function renderMine() {
    const id = $('writerPack').value;
    const count = mineCount(id);
    $('writerMineNote').textContent = id && count ? '这个病种包已存「我的默认」' + count + ' 处，生成时自动套用（仍标黄，请核对）。' : '';
    $('writerMineClear').disabled = !count;
    $('writerMineSave').disabled = !state.pack;
    for (const node of document.querySelectorAll('[data-mine]')) node.hidden = !state.pack;
  }
  // 本病种包的我的默认，保存时就地修改，保存后去掉空的部分。
  function ownOf(id) {
    return {choices: mine[id] || (mine[id] = {}), texts: texts[id] || (texts[id] = {})};
  }
  function storeOwn(id) {
    if (!Object.keys(mine[id] || {}).length) delete mine[id];
    if (!Object.keys(texts[id] || {}).length) delete texts[id];
    const done = saveMine();
    renderMine();
    return done;
  }
  const SIDE_NOTE = side => side === '双侧' ? '（双侧病例单独保存，左右侧病例仍用原来的）' : '';
  // 保存一栏：仍按病种包原文的只记选项，自己写的记整栏；以后选这个病种包生成时套用。
  function saveField(doc, field) {
    const pack = state.pack && Packs.byId(state.pack.id);
    if (!pack) return;
    const result = Packs.saveSlot(state, doc, field.id, ownOf(pack.id));
    if (!storeOwn(pack.id)) return;
    if (result.kind === 'text') notify('已保存「' + field.label + '」：以后选「' + pack.title + '」生成时，这一栏直接用你写的' + SIDE_NOTE(state.facts.side) + '。');
    else if (result.kind === 'choices' && result.count) notify('已保存「' + field.label + '」改过的 ' + result.count + ' 处选项，以后选「' + pack.title + '」生成时套用。');
    else notify('「' + field.label + '」和病种包原文一样，以后生成时用病种包原文。');
  }
  const CASE_LABEL = {diagnosis: '主要诊断', treatment: '术式', second: '第二次手术术式'};
  function saveCaseFact(name) {
    const pack = state.pack && Packs.byId(state.pack.id);
    if (!pack) return;
    const result = Packs.saveCase(state, name, ownOf(pack.id));
    if (!storeOwn(pack.id)) return;
    notify(result.kind === 'text' ? '已保存' + CASE_LABEL[name] + '：以后选「' + pack.title + '」生成时用你写的' + SIDE_NOTE(state.facts.side) + '。'
      : CASE_LABEL[name] + '和病种包原文一样，以后生成时用病种包原文。');
  }
  function saveMyDefaults() {
    if (!state.pack) { notify('请先按病种包生成整套，再保存为我的默认。'); return; }
    const pack = Packs.byId(state.pack.id);
    const own = ownOf(pack.id);
    const text = Packs.saveAll(state, own);
    const choices = Object.keys(own.choices).length;
    if (!storeOwn(pack.id)) return;
    $('writerPack').value = pack.id;
    showRelated();
    notify(text || choices ? '已保存「' + pack.title + '」的我的默认：自己写的 ' + text + ' 栏、改过的选项 ' + choices + ' 处。空里按本例填写的不保存。'
      : '本例和病种包原文一样，「' + pack.title + '」不保存我的默认。');
  }
  function clearMyDefaults() {
    const pack = Packs.byId($('writerPack').value);
    if (!pack || !mineCount(pack.id)) return;
    if (!confirm('清除「' + pack.title + '」的我的默认？以后生成时改回病种包原文和默认选项。')) return;
    delete mine[pack.id];
    delete texts[pack.id];
    saveMine();
    renderMine();
    notify('已清除「' + pack.title + '」的我的默认。');
  }

  // 只保存界面偏好（是否高级编辑），不含病例内容。
  function loadUi() {
    try { return JSON.parse(localStorage.getItem(UI_KEY) || 'null')?.advanced === true; } catch { return false; }
  }
  function applyAdvanced(on) {
    document.body.classList.toggle('writer-simple', !on);
    $('writerAdvanced').checked = on;
  }
  function el(tag, props = {}, ...children) {
    const node = document.createElement(tag);
    for (const [key, value] of Object.entries(props)) {
      if (value === undefined || value === null || value === false) continue;
      if (key === 'className') node.className = value;
      else if (key === 'text') node.textContent = value;
      else if (key === 'value') node.value = value;
      else if (key.startsWith('on')) node.addEventListener(key.slice(2), value);
      else if (key in node && typeof value !== 'string') node[key] = value;
      else node.setAttribute(key, value === true ? '' : value);
    }
    for (const child of children.flat()) if (child !== null && child !== undefined && child !== false) node.append(child);
    return node;
  }
  let notifyTimer = 0;
  function notify(message) {
    const status = $('writerStatus');
    status.textContent = '';
    clearTimeout(notifyTimer);
    requestAnimationFrame(() => { status.textContent = message; });
    notifyTimer = setTimeout(() => { status.textContent = ''; }, 8000);
  }
  const small = (text, onclick, extra = {}) => el('button', {type: 'button', className: 'writer-small writer-ghost', text, onclick, ...extra});

  const docOf = key => state.docs[key];
  const typeOf = key => docOf(key).type;
  const fieldsOf = key => Core.layoutFields(layout, typeOf(key));
  function titleOf(key) {
    const doc = docOf(key);
    if (doc.type !== 'daily') return Core.docDef(doc.type).title + (doc.stage === 2 ? '（第二次手术）' : '');
    if (doc.postDay) return (doc.stage === 2 ? '第二次手术后第 ' : '术后第 ') + doc.postDay + ' 天病程';
    const plain = Core.dailyKeys(state).filter(item => !docOf(item).postDay);
    return '日常病程 ' + (plain.indexOf(key) + 1);
  }
  const docSegments = doc => Object.values(doc.slots).flatMap(slot => slot.segments);
  const segments = () => Object.values(state.docs).flatMap(docSegments);
  const caseHasContent = () => Object.entries(state.facts).some(([key, value]) => value.trim() && key !== 'treatmentKind')
    || Object.values(state.docs).some(Core.hasContent);
  // 有改动但还没复制过（单栏或整份）的内容，离开页面前提醒。
  const uncopied = list => list.some(segment => segment.text.trim() && segment.copied !== segment.text);

  async function copyText(text) {
    try {
      if (!navigator.clipboard?.writeText) throw new Error('clipboard unavailable');
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      $('writerManual').hidden = false;
      const area = $('writerManualText');
      area.value = text;
      area.focus();
      area.select();
      return false;
    }
  }

  /* ---------- 病例主体 ---------- */
  function applyTreatment() {
    const surgery = Core.isSurgery(state);
    for (const node of document.querySelectorAll('[data-surgery]')) node.hidden = !surgery;
    // 第二次手术的术式、时间和术后病程按钮：装了第二次手术文书才显示。
    const second = surgery && Core.hasSecondSurgery(state);
    for (const node of document.querySelectorAll('[data-second]')) node.hidden = !second;
    const list = Core.docList(state);
    if (!list.includes(current)) current = list[0] || '';
  }
  function fillCaseForm() {
    const form = $('writerCase');
    for (const [key, value] of Object.entries(state.facts)) if (form.elements[key]) form.elements[key].value = value;
    applyTreatment();
  }
  function onCaseInput(event) {
    const target = event.target;
    if (!target.name || !(target.name in state.facts)) return;
    if (state.facts[target.name] === target.value) return;
    state.facts[target.name] = target.value;
    if (target.name === 'treatmentKind') {
      // 改为手术时补上缺少的手术文书；改为非手术时收起手术文书，草稿保留。
      if (Core.isSurgery(state)) for (const def of Core.DOCS) if (def.surgery) Core.addDoc(state, def.type);
      applyTreatment();
      renderAll();
      return;
    }
    if (['side', 'diagnosis', 'treatmentName', 'secondTreatmentName'].includes(target.name)) {
      // 病种包段落里的侧别、诊断和术式随主体更新；仍是病种包生成的主要诊断和术式也随侧别更新。
      if (Packs) {
        Packs.refresh(state);
        const form = $('writerCase');
        for (const name of ['diagnosis', 'treatmentName', 'secondTreatmentName']) if (form.elements[name] !== target) form.elements[name].value = state.facts[name];
        renderDoc();
      } else refreshStatuses();
    }
    renderTodo();
  }
  function clearCase() {
    if (caseHasContent() && !confirm('清空本例的主体信息和全部草稿？清空后无法恢复。')) return;
    state = newCase();
    current = 'first';
    $('writerManual').hidden = true;
    if (Labs) clearLabs();
    fillCaseForm();
    renderAll();
    renderMine();
    notify('已清空本例。');
  }

  /* ---------- 文书清单 ---------- */
  function renderTodo() {
    const items = Core.docList(state).map(key => {
      const doc = docOf(key);
      const progress = Core.progress(state, doc, fieldsOf(key));
      const copied = Core.hasContent(doc) && !uncopied(docSegments(doc));
      return el('li', {},
        el('button', {type: 'button', className: 'writer-todo-item', 'aria-current': key === current ? 'true' : null,
          onclick: () => select(key)},
        el('strong', {text: titleOf(key)}),
        el('span', {className: 'writer-progress', text: ['已核对 ' + progress.done + '/' + progress.total, copied ? '已复制' : '', doc.done ? '已在医院系统完成' : '']
          .filter(Boolean).join(' · ')})));
    });
    $('writerTodo').replaceChildren(...items);
    const hidden = Core.hiddenDocs(state);
    $('writerHidden').hidden = !hidden.length;
    $('writerHidden').textContent = hidden.length ? '已收起 ' + hidden.length + ' 份手术文书，诊疗方式改回手术后恢复，草稿仍在。' : '';
    $('writerAddDocType').replaceChildren(...Core.addableTypes(state).map(type => el('option', {value: type,
      text: type === 'daily' ? '日常病程（再加一份）' : Core.docDef(type).title})));
  }
  function select(key) {
    current = key;
    $('writerManual').hidden = true;
    renderTodo();
    renderDoc();
    $('writerDocTitle').focus();
  }
  function addDocument() {
    const type = $('writerAddDocType').value;
    if (!type) return;
    const key = Core.addDoc(state, type);
    const used = Packs && state.pack ? Packs.fillDaily(state, key, texts[state.pack.id]) : 0;
    select(key);
    notify('已添加' + titleOf(key) + (used ? '，已套用我的默认。' : '。'));
  }
  function removeDocument() {
    if (!current) return;
    const title = titleOf(current);
    const message = Core.hasContent(docOf(current)) ? '移除「' + title + '」及其草稿？移除后无法恢复。' : '移除「' + title + '」？之后可以再添加。';
    if (!confirm(message)) return;
    Core.removeDoc(state, current);
    current = Core.docList(state)[0] || '';
    applyTreatment();
    renderAll();
    notify('已移除' + title + '。');
  }

  /* ---------- 当前文书 ---------- */
  function renderDoc() {
    $('writerDoc').hidden = !current;
    if (!current) return;
    const doc = docOf(current);
    const def = Core.docDef(doc.type);
    $('writerDocTitle').textContent = titleOf(current);
    $('writerDone').checked = doc.done;
    // 院内带入或在院内直接填写的格子，按院内顺序列出。
    const outside = def.fields.filter(field => !Core.copyable(field));
    $('writerLockedCount').textContent = String(outside.length);
    $('writerLocked').replaceChildren(...outside.map(field => el('li', {text: field.name + (field.input === 'select' ? '（院内选择或填写）' : '')})));
    $('writerFields').replaceChildren(...fieldsOf(current).map(field => slotCard(doc, field)));
    renderLabTargets();
    renderLayout();
  }

  // 一个槽：栏名、汇总状态、其中的各段落，以及加段落、不适用、带入、复制。
  function slotCard(doc, field) {
    const badge = el('span', {className: 'writer-badge'});
    const list = el('div', {className: 'writer-segments'});
    const naButton = small('不适用', () => {
      Core.setNotApplicable(doc, field, Core.fieldStatus(state, doc, field) !== 'na');
      update();
      renderTodo();
    }, {className: 'writer-small writer-ghost writer-advanced-only'});
    const card = el('section', {className: 'writer-field-card', 'aria-label': field.label},
      el('div', {className: 'writer-field-top'},
        el('h3', {className: 'writer-slot-title', text: field.label}),
        field.side ? el('span', {className: 'writer-kind', text: '侧别相关'}) : null,
        field.custom ? el('span', {className: 'writer-kind', text: '附加栏'}) : null,
        badge),
      list,
      el('div', {className: 'writer-field-actions'},
        small('＋段落', () => {
          Core.addSegment(state, doc, field.id);
          drawSegments(true);
        }, {'aria-label': field.label + ' 加一段', className: 'writer-small writer-ghost writer-advanced-only'}),
        moduleButton(doc, field, () => drawSegments()),
        field.required ? null : naButton,
        field.source ? small('带入主要诊断', () => {
          if (Core.fillFromCase(state, doc, field)) {
            drawSegments();
            notify('已带入，核对后再标为已核对。');
          } else notify('病例主体还没有填写主要诊断。');
        }) : null,
        state.pack ? small('保存', () => saveField(doc, field), {'aria-label': '把' + field.label + '保存为我的默认'}) : null,
        small('复制本栏', async () => {
          const text = Core.slotText(doc, field, format);
          if (!text) { notify(field.label + '为空，没有可复制的内容。'); return; }
          if (/【待填写/.test(text)) { notify(field.label + '还有【待填写】没补完。'); return; }
          const done = await copyText(text);
          for (const segment of Core.slot(doc, field.id).segments) segment.copied = segment.text;
          renderTodo();
          notify(done ? '已复制「' + field.label + '」。' : '请手动复制「' + field.label + '」。');
        })));
    function update() {
      const status = Core.fieldStatus(state, doc, field);
      card.dataset.status = status;
      badge.textContent = STATUS_TEXT[status];
      naButton.textContent = status === 'na' ? '取消不适用' : '不适用';
      naButton.disabled = !['missing', 'na', 'ref'].includes(status);
      for (const row of list.children) row.refresh?.();
    }
    function drawSegments(focusLast = false) {
      const slot = Core.slot(doc, field.id);
      if (!slot.segments.length) Core.addSegment(state, doc, field.id);
      const many = slot.segments.length > 1;
      list.replaceChildren(...slot.segments.map((segment, index) => segmentRow(doc, field, segment, index, many, {update, drawSegments})));
      update();
      renderTodo();
      if (focusLast) list.lastElementChild?.querySelector('.writer-input')?.focus();
    }
    card.refresh = update;
    drawSegments();
    return card;
  }
  function segmentRow(doc, field, segment, index, many, slotView) {
    const id = 'writerInput' + (++inputSeq);
    const count = Core.slot(doc, field.id).segments.length;
    const label = many ? field.label + ' 第 ' + (index + 1) + ' 段' : field.label;
    const input = segment.parts ? packEditor(doc, field, segment, label, slotView)
      : field.input === 'single'
        ? el('input', {id, className: 'writer-input', autocomplete: 'off', value: segment.text, 'aria-label': label})
        : el('textarea', {id, className: 'writer-input', rows: field.rows || (field.kind === 'ref' ? 2 : 4), value: segment.text, 'aria-label': label});
    if (field.hint && index === 0 && !segment.parts) input.placeholder = field.hint;
    const checkButton = el('button', {type: 'button', className: 'writer-small writer-advanced-only'});
    const module = segment.module !== 'free' ? Modules?.byId(segment.module) : null;
    const moduleNote = el('span', {className: 'writer-module-note'});
    const row = el('div', {className: 'writer-segment'},
      module ? el('div', {className: 'writer-module-tag'},
        el('span', {className: 'writer-kind', text: '配件 · ' + module.title}),
        moduleNote,
        small('改参数', () => openModule(doc, field, module, segment, slotView.drawSegments), {'aria-label': '修改' + module.title + '的参数'})) : null,
      input,
      el('div', {className: 'writer-segment-actions'},
        checkButton,
        many ? small('上移', () => { Core.moveSegment(doc, field.id, segment.id, -1); slotView.drawSegments(); }, {disabled: index === 0, 'aria-label': '上移' + label, className: 'writer-small writer-ghost writer-advanced-only'}) : null,
        many ? small('下移', () => { Core.moveSegment(doc, field.id, segment.id, 1); slotView.drawSegments(); }, {disabled: index === count - 1, 'aria-label': '下移' + label, className: 'writer-small writer-ghost writer-advanced-only'}) : null,
        segment.parts ? small('改成自由编辑', () => {
          Packs.detach(segment);
          slotView.drawSegments();
        }, {'aria-label': label + ' 改成自由编辑'}) : null,
        many ? small('移除', () => {
          if (segment.text.trim() && !confirm('移除这一段？')) return;
          Core.removeSegment(doc, field.id, segment.id);
          slotView.drawSegments();
        }, {'aria-label': '移除' + label, className: 'writer-small writer-ghost writer-advanced-only'}) : null));
    function refresh() {
      const status = Core.segmentStatus(state, field, segment);
      if (module) {
        const notes = [];
        if (segment.text !== segment.generated) notes.push('已手改');
        if (module.side && segment.params.sides?.join() !== Modules.sidesOf(state).join()) notes.push('侧别与主体不一致，请改参数');
        if (Modules.hasPlaceholder(segment.text)) notes.push('有【待填写】未补');
        moduleNote.textContent = notes.join(' · ');
      }
      row.dataset.status = status;
      const action = status === 'checked' ? '取消核对' : '标为已核对';
      checkButton.textContent = action;
      checkButton.setAttribute('aria-label', action + ' ' + label);
      checkButton.setAttribute('aria-pressed', String(status === 'checked'));
      checkButton.disabled = status === 'missing';
    }
    row.refresh = refresh;
    if (!segment.parts) input.addEventListener('input', () => {
      Core.setSegmentText(doc, field.id, segment.id, input.value);
      slotView.update();
      renderTodo();
    });
    checkButton.addEventListener('click', () => {
      Core.setSegmentChecked(state, doc, field, segment.id, Core.segmentStatus(state, field, segment) !== 'checked');
      slotView.update();
      renderTodo();
    });
    return row;
  }
  /* ---------- 病种包 ---------- */
  // 病种包段落：文字中嵌着可点选的选项（默认值标黄）和必须填写的空。
  function packEditor(doc, field, segment, label, slotView) {
    const box = el('div', {className: 'writer-pack-text', role: 'group', 'aria-label': label});
    box.packSegment = segment;
    segment.parts.forEach((part, index) => {
      if (part.t === 'text') box.append(part.v);
      else if (part.t === 'builtin') box.append(el('span', {className: 'writer-pack-builtin', text: Packs.render([part], state.facts)}));
      else if (part.t === 'choice') {
        const select = el('select', {className: 'writer-chip' + (part.touched ? '' : ' is-default'), 'aria-label': label + ' 选项 ' + (index + 1)},
          ...part.options.map(option => el('option', {value: option, text: option || '（不写）'})));
        select.value = part.value;
        if (part.name) select.dataset.choice = part.name;
        select.addEventListener('change', () => {
          const changed = Packs.setPart(state, segment, index, select.value);
          select.classList.remove('is-default');
          // 有名称的选项已同步到其他栏：就地更新本份文书里显示的同名选项。
          if (changed.length > 1) syncChoices(changed, part.name, select);
          slotView.update();
          renderTodo();
        });
        box.append(select);
      } else {
        const blank = el('input', {className: 'writer-blank', value: part.value, placeholder: part.label, autocomplete: 'off',
          size: Math.max(4, part.label.length + 1), 'aria-label': label + ' ' + part.label});
        blank.dataset.blank = part.label;
        blank.addEventListener('input', () => {
          const changed = Packs.setPart(state, segment, index, blank.value);
          // 同名的空已同步到其他栏：就地更新本份文书里显示的其他空，不重绘，避免打断输入。
          if (changed.length > 1) syncBlanks(changed, part.label, blank);
          slotView.update();
          renderTodo();
        });
        box.append(blank);
      }
    });
    return box;
  }
  function syncBlanks(changed, label, source) {
    for (const box of $('writerFields').querySelectorAll('.writer-pack-text')) {
      if (!changed.includes(box.packSegment)) continue;
      for (const input of box.querySelectorAll('.writer-blank')) if (input !== source && input.dataset.blank === label) input.value = source.value;
    }
    refreshStatuses();
  }
  function syncChoices(changed, name, source) {
    for (const box of $('writerFields').querySelectorAll('.writer-pack-text')) {
      if (!changed.includes(box.packSegment)) continue;
      for (const select of box.querySelectorAll('.writer-chip')) {
        if (select === source || select.dataset.choice !== name || ![...select.options].some(option => option.value === source.value)) continue;
        select.value = source.value;
        select.classList.remove('is-default');
      }
    }
    refreshStatuses();
  }
  function fillPacks() {
    if (!Packs) { $('writerPack').closest('.writer-pack-pick').hidden = true; return; }
    // 基础病种包在前，关联（伴并发症等）的病种包紧跟在它的基础包下面。
    const packs = Packs.all().filter(pack => pack.ready);
    const ordered = [];
    for (const pack of packs.filter(item => !item.extends)) ordered.push(pack, ...packs.filter(item => item.extends === pack.id));
    ordered.push(...packs.filter(item => item.extends && !ordered.includes(item)));
    $('writerPack').replaceChildren(el('option', {value: '', text: packs.length ? '选择病种包' : '暂无可用病种包'}),
      ...ordered.map(pack => el('option', {value: pack.id, text: (pack.extends ? '　↳ ' : '') + pack.title})));
    showRelated();
  }
  function showRelated() {
    const box = $('writerPackRelated');
    const related = Packs.relatedOf(Packs.byId($('writerPack').value));
    renderMine();
    box.hidden = !related.length;
    box.replaceChildren(...(related.length ? [el('span', {text: '关联病种包：'}), ...related.map(pack => small(pack.title, () => {
      $('writerPack').value = pack.id;
      showRelated();
    }))] : []));
  }
  function applyPack() {
    const pack = Packs?.byId($('writerPack').value);
    if (!pack) { notify('请先选择病种包。'); return; }
    if (Packs.usesSide(pack) && !['左侧', '右侧', '双侧'].includes(state.facts.side)) { notify('这个病种包分左右，请先选适用侧别。'); return; }
    const result = Packs.apply(state, pack, texts[pack.id]);
    const used = result.mine + Packs.applyMyChoices(state, mine[pack.id]);
    fillCaseForm();
    const list = Core.docList(state);
    current = list.includes(current) ? current : list[0] || '';
    renderAll();
    renderMine();
    notify('已生成：填入 ' + result.filled + ' 栏' + (result.skipped ? '，已有内容的 ' + result.skipped + ' 栏保留不动' : '')
      + (used ? '，套用我的默认 ' + used + ' 处' : '') + '。黄色是默认选项，按本例改不同之处。');
  }

  /* ---------- 检验结果整理（原文只在本页内存中处理） ---------- */
  function renderLabTargets() {
    if (!Labs || !current) return;
    const target = $('writerLabTarget');
    const previous = target.value;
    const fields = fieldsOf(current).filter(field => field.input !== 'single');
    target.replaceChildren(...fields.map(field => el('option', {value: field.id, text: field.label})));
    const keep = fields.find(field => field.id === previous) || fields.find(field => field.id === 'aux') || fields[0];
    if (keep) target.value = keep.id;
    $('writerLabInsert').disabled = !fields.length;
  }
  function labResult() {
    const parsed = Labs.parse($('writerLabInput').value);
    return {parsed, out: Labs.sentence(parsed.items, $('writerLabMode').value)};
  }
  function renderLabs() {
    if (!Labs) return;
    const {parsed, out} = labResult();
    $('writerLabOutput').textContent = out.text;
    const notes = [];
    if ($('writerLabInput').value.trim()) {
      notes.push('识别 ' + parsed.items.length + ' 项');
      if (parsed.unknown.length) notes.push('未识别 ' + parsed.unknown.length + ' 行（表头、定性结果等），请对照原文');
    }
    if (out.note && parsed.items.length) notes.push(out.note);
    $('writerLabNote').textContent = notes.join('；');
  }
  function insertLabs() {
    const {out} = labResult();
    if (!out.text) { notify('还没有可追加的检验结果，先粘贴化验单原文。'); return; }
    const field = fieldsOf(current).find(item => item.id === $('writerLabTarget').value);
    if (!field) { notify('本份文书没有可追加的栏。'); return; }
    Core.addSegment(state, docOf(current), field.id, {text: out.text});
    $('writerLabInput').value = '';
    renderLabs();
    renderDoc();
    renderTodo();
    notify('已追加到「' + field.label + '」。病种包里原有的检验句请按本例删改，再核对。');
  }
  async function copyLabs() {
    const {out} = labResult();
    if (!out.text) { notify('还没有可复制的检验结果，先粘贴化验单原文。'); return; }
    notify(await copyText(out.text) ? '已复制整理好的检验结果。' : '请手动复制检验结果。');
  }
  function clearLabs() {
    $('writerLabInput').value = '';
    renderLabs();
  }

  /* ---------- 配件 ---------- */
  // 槽位旁的「＋配件」：列出能装进这个槽的配件，不兼容的灰显并写明原因。
  function moduleButton(doc, field, redraw) {
    if (!Modules) return null;
    const options = Modules.forSlot(state, doc.type, field.id);
    if (!options.length) return null;
    return small('＋配件', () => pickModule(doc, field, redraw), {'aria-label': field.label + ' 装配件', className: 'writer-small writer-ghost writer-advanced-only'});
  }
  function dialogShell(title) {
    const dialog = el('dialog', {className: 'writer-dialog', 'aria-label': title});
    const close = small('关闭', () => dialog.close());
    dialog.append(el('header', {className: 'writer-dialog-head'}, el('h2', {text: title}), close));
    dialog.addEventListener('close', () => dialog.remove(), {once: true});
    document.body.append(dialog);
    return dialog;
  }
  function pickModule(doc, field, redraw) {
    const dialog = dialogShell(field.label + ' · 配件');
    const groups = new Map();
    for (const option of Modules.forSlot(state, doc.type, field.id)) {
      const name = Modules.CATEGORIES[option.module.category];
      if (!groups.has(name)) groups.set(name, []);
      groups.get(name).push(option);
    }
    for (const [name, options] of groups) {
      dialog.append(el('h3', {className: 'writer-dialog-group', text: name}),
        el('ul', {className: 'writer-module-list'}, ...options.map(option => el('li', {},
          el('button', {type: 'button', className: 'writer-module-pick', disabled: !option.usable, onclick: () => {
            dialog.close();
            openModule(doc, field, option.module, null, redraw);
          }}, el('strong', {text: option.module.title}), option.reason ? el('span', {text: option.reason}) : null)))));
    }
    dialog.showModal();
  }
  // 配件参数表：分侧配件按主体侧别分别填写；下方即时显示生成的文字。
  function openModule(doc, field, module, segment, redraw) {
    const sides = module.side ? Modules.sidesOf(state) : [];
    if (module.side && !sides.length) { notify('请先在病例主体里填写左侧、右侧或双侧。'); return; }
    const saved = segment?.params?.values || {};
    const dialog = dialogShell(module.title);
    const form = el('form', {className: 'writer-module-form', novalidate: true});
    const controls = [];
    const groups = module.side ? sides.map(side => ({side, title: {left: '左侧', right: '右侧'}[side], values: saved[side] || {}})) : [{side: '', title: '', values: saved}];
    for (const group of groups) {
      const box = group.title ? el('fieldset', {className: 'writer-module-side'}, el('legend', {text: group.title})) : el('div');
      for (const param of module.params) box.append(paramControl(param, group, controls));
      form.append(box);
    }
    const preview = el('textarea', {className: 'writer-input', rows: 4, readOnly: true, 'aria-label': '生成的文字'});
    const hint = el('p', {className: 'writer-tip', role: 'status'});
    const insert = el('button', {type: 'button', className: 'writer-button', text: segment ? '更新这段' : '装上'});
    function collect() {
      const values = module.side ? Object.fromEntries(sides.map(side => [side, {}])) : {};
      for (const control of controls) {
        const target = module.side ? values[control.side] : values;
        if (control.type === 'multi') {
          target[control.id] = target[control.id] || [];
          if (control.node.checked) target[control.id].push(control.node.value);
        } else target[control.id] = control.node.value;
      }
      return values;
    }
    function update() {
      const values = collect();
      const text = Modules.render(module, values, sides, state.facts);
      preview.value = text;
      const empty = module.side ? sides.filter(side => !Modules.render(module, values, [side], state.facts)) : [];
      insert.disabled = !text || empty.length > 0;
      hint.textContent = !text ? '至少填写一项。' : empty.length ? '双侧须左右分别填写。' : Modules.hasPlaceholder(text) ? '有【待填写】项，装上后补完才能核对和复制。' : '';
    }
    form.addEventListener('input', update);
    form.addEventListener('change', update);
    form.addEventListener('submit', event => event.preventDefault());
    insert.addEventListener('click', () => {
      const values = collect();
      const text = Modules.render(module, values, sides, state.facts);
      if (segment) {
        if (segment.text !== segment.generated && !confirm('这段文字已手改，按新参数重新生成会覆盖手改内容。继续？')) return;
        Core.setSegmentText(doc, field.id, segment.id, text);
        Object.assign(segment, {params: {values, sides}, generated: text, checkedSig: ''});
      } else {
        const slot = Core.slot(doc, field.id);
        if (slot.segments.length === 1 && slot.segments[0].module === 'free' && !slot.segments[0].text.trim()) slot.segments = [];
        Core.addSegment(state, doc, field.id, {module: module.id, params: {values, sides}, text, sideDependent: Boolean(module.side)});
      }
      dialog.close();
      redraw();
      notify((segment ? '已更新' : '已装上') + '「' + module.title + '」，核对后再标为已核对。');
    });
    dialog.append(form, el('label', {className: 'writer-field'}, '生成的文字', preview), hint,
      el('div', {className: 'writer-doc-actions'}, insert));
    update();
    dialog.showModal();
    form.querySelector('input,select')?.focus();
  }
  function paramControl(param, group, controls) {
    const prefix = group.title ? group.title + ' ' : '';
    const value = group.values[param.id];
    if (param.type === 'multi') {
      const box = el('fieldset', {className: 'writer-module-multi'}, el('legend', {text: param.label}));
      for (const choice of param.choices) {
        const node = el('input', {type: 'checkbox', value: choice, checked: Array.isArray(value) && value.includes(choice)});
        controls.push({id: param.id, side: group.side, type: 'multi', node});
        box.append(el('label', {className: 'writer-check'}, node, choice));
      }
      return box;
    }
    const node = param.type === 'choice'
      ? el('select', {}, el('option', {value: '', text: '未记录'}), ...param.choices.map(choice => el('option', {value: choice, text: choice})))
      : el('input', {autocomplete: 'off', inputMode: param.type === 'number' ? 'decimal' : null, maxLength: 200});
    node.value = value || '';
    node.setAttribute('aria-label', prefix + param.label);
    controls.push({id: param.id, side: group.side, type: param.type, node});
    return el('label', {className: 'writer-field'}, param.label + (param.unit ? '（' + param.unit + '）' : ''), node);
  }

  function refreshStatuses() {
    for (const card of $('writerFields').children) card.refresh?.();
  }
  async function copyDocument(checkFirst) {
    if (!current) return;
    const doc = docOf(current);
    const fields = fieldsOf(current);
    if (checkFirst) {
      const defaults = Packs ? Packs.docUntouched(doc) : 0;
      if (defaults && !confirm('本份还有 ' + defaults + ' 处默认选项（黄色）没有改动，确认都符合本例？')) return;
      const missing = Core.checkAll(state, doc, fields);
      refreshStatuses();
      renderTodo();
      if (missing.length) {
        notify('还有待补的栏：' + missing.map(item => item.label).join('、') + '。可选栏留空时请标为不适用。');
        return;
      }
    }
    const result = Core.documentText(state, doc, fields, format);
    if (result.blocked.length) {
      notify('还有未核对的栏：' + result.blocked.map(item => item.label + '（' + STATUS_TEXT[item.status] + '）').join('、') + '。');
      return;
    }
    if (!result.text) { notify('这份文书还没有可复制的内容。'); return; }
    const done = await copyText(result.text);
    for (const segment of docSegments(doc)) if (segment.text.trim()) segment.copied = segment.text;
    renderTodo();
    notify(done ? '已复制整份' + titleOf(current) + '。粘贴到医院系统后请再核对一遍。' : '请手动复制整份' + titleOf(current) + '。');
  }

  /* ---------- 栏目设置（院内栏名、顺序、附加栏） ---------- */
  function renderLayout() {
    const type = typeOf(current);
    const fields = Core.layoutFields(layout, type);
    $('writerLayoutList').replaceChildren(...fields.map((field, index) => {
      const nameInput = el('input', {className: 'writer-input', value: field.label, maxLength: 40, 'aria-label': field.name + ' 的院内栏名'});
      nameInput.addEventListener('change', () => {
        const name = nameInput.value.trim();
        const own = layout[type];
        if (field.custom) {
          const extra = own.extras.find(item => item.id === field.id);
          if (name) extra.name = name;
        } else if (!name || name === Core.docDef(type).fields.find(item => item.id === field.id).name) delete own.names[field.id];
        else own.names[field.id] = name;
        commitLayout('已修改栏名，该栏需要重新核对。');
      });
      return el('li', {className: 'writer-layout-row'},
        nameInput,
        small('上移', () => move(type, index, -1), {disabled: index === 0, 'aria-label': '上移 ' + field.label}),
        small('下移', () => move(type, index, 1), {disabled: index === fields.length - 1, 'aria-label': '下移 ' + field.label}),
        field.custom ? small('删除', () => removeExtra(type, field), {'aria-label': '删除附加栏 ' + field.label}) : null);
    }));
  }
  function commitLayout(message) {
    layout = Core.normalizeLayout(layout);
    saveLayout();
    renderDoc();
    renderTodo();
    if (message) notify(message);
  }
  function move(type, index, step) {
    const order = layout[type].order;
    const visible = Core.layoutFields(layout, type).map(field => field.id);
    const a = order.indexOf(visible[index]);
    const b = order.indexOf(visible[index + step]);
    [order[a], order[b]] = [order[b], order[a]];
    commitLayout('已调整顺序，核对状态保留。');
  }
  // 同类文书里还有内容的附加栏，删除前确认，不静默丢弃。
  const extraInUse = (type, id) => Object.values(state.docs).some(doc => doc.type === type && doc.slots[id]?.segments.some(segment => segment.text.trim()));
  function removeExtra(type, field) {
    if (extraInUse(type, field.id) && !confirm('「' + field.label + '」里还有本例内容，删除这个附加栏会一并移除这些内容。继续？')) return;
    layout[type].extras = layout[type].extras.filter(item => item.id !== field.id);
    for (const doc of Object.values(state.docs)) if (doc.type === type) delete doc.slots[field.id];
    commitLayout('已删除附加栏。');
  }
  function addExtra() {
    const type = typeOf(current);
    const name = $('writerExtraName').value.trim();
    if (!name) { notify('请先填写附加栏名。'); return; }
    if (layout[type].extras.length >= 20) { notify('每类文书最多 20 个附加栏。'); return; }
    const id = 'x' + Date.now().toString(36).slice(-8) + Math.random().toString(36).slice(2, 4);
    layout[type].extras.push({id, name, single: $('writerExtraSingle').checked});
    $('writerExtraName').value = '';
    $('writerExtraSingle').checked = false;
    commitLayout('已添加附加栏「' + name + '」。');
  }
  function resetLayout() {
    const type = typeOf(current);
    if (layout[type].extras.some(item => extraInUse(type, item.id))
      && !confirm('附加栏里还有本例内容，恢复默认会一并移除这些内容。继续？')) return;
    if (!confirm('把「' + Core.docDef(type).title + '」恢复为默认栏名和顺序？')) return;
    for (const doc of Object.values(state.docs)) if (doc.type === type) for (const item of layout[type].extras) delete doc.slots[item.id];
    layout[type] = {order: [], names: {}, extras: []};
    commitLayout('已恢复默认栏目。');
  }

  function renderAll() {
    renderTodo();
    renderDoc();
  }

  function bind() {
    $('writerCase').addEventListener('input', onCaseInput);
    $('writerCase').addEventListener('change', onCaseInput);
    $('writerCase').addEventListener('submit', event => event.preventDefault());
    $('writerClear').addEventListener('click', clearCase);
    $('writerApplyPack').addEventListener('click', applyPack);
    $('writerPack').addEventListener('change', showRelated);
    $('writerMineSave').addEventListener('click', saveMyDefaults);
    for (const node of document.querySelectorAll('[data-mine]')) node.addEventListener('click', () => saveCaseFact(node.dataset.mine));
    $('writerMineClear').addEventListener('click', clearMyDefaults);
    $('writerAdvanced').addEventListener('change', event => {
      applyAdvanced(event.target.checked);
      try { localStorage.setItem(UI_KEY, JSON.stringify({advanced: event.target.checked})); } catch { /* 浏览器不允许保存时只在本页有效 */ }
    });
    $('writerAddDoc').addEventListener('click', addDocument);
    $('writerAddPostop').addEventListener('click', () => {
      const added = Core.addPostopDays(state);
      if (!added.length) { notify('术后第 1–3 天病程已经在清单里。'); return; }
      select(added[0]);
      notify('已添加 ' + added.length + ' 份术后病程。');
    });
    $('writerAddSecond').addEventListener('click', () => {
      const missing = Core.SECOND.filter(type => !state.docs[type + '2']).length;
      const keys = Core.addSecondSurgery(state);
      applyTreatment();
      select(keys.find(key => !Core.hasContent(docOf(key))) || keys[0]);
      notify(missing ? '已添加第二次手术的' + missing + '份文书，请在病例主体补填第二次手术的术式。' : '第二次手术的术前讨论、术前小结、手术记录和术后首次病程已经在清单里。');
    });
    $('writerAddSecondPostop').addEventListener('click', () => {
      const added = Core.addPostopDays(state, 2);
      if (!added.length) { notify('第二次手术后第 1–3 天病程已经在清单里。'); return; }
      select(added[0]);
      notify('已添加 ' + added.length + ' 份第二次手术后病程。');
    });
    $('writerRemoveDoc').addEventListener('click', removeDocument);
    $('writerDone').addEventListener('change', event => {
      docOf(current).done = event.target.checked;
      renderTodo();
    });
    $('writerCheckCopy').addEventListener('click', () => copyDocument(true));
    $('writerCopyDoc').addEventListener('click', () => copyDocument(false));
    $('writerExtraAdd').addEventListener('click', addExtra);
    if (Labs) {
      $('writerLabInput').addEventListener('input', renderLabs);
      $('writerLabMode').addEventListener('change', renderLabs);
      $('writerLabInsert').addEventListener('click', insertLabs);
      $('writerLabCopy').addEventListener('click', copyLabs);
      $('writerLabClear').addEventListener('click', clearLabs);
    } else $('writerLabs').hidden = true;
    $('writerFormat').addEventListener('change', onFormatChange);
    $('writerFormat').addEventListener('submit', event => event.preventDefault());
    $('writerLayoutReset').addEventListener('click', resetLayout);
    $('writerManualClose').addEventListener('click', () => { $('writerManual').hidden = true; });
    window.addEventListener('beforeunload', event => {
      if (!uncopied(segments())) return;
      event.preventDefault();
      event.returnValue = '';
    });
  }

  // 未登录时不显示书写台；本地静态预览没有接口时照常显示。
  function checkSession() {
    fetch('/api/session', {credentials: 'same-origin', cache: 'no-store'})
      .then(response => response.ok ? response.json() : null)
      .then(session => {
        if (session && session.authenticated === false) {
          $('writerApp').hidden = true;
          $('writerLogin').hidden = false;
        }
      })
      .catch(() => {});
  }

  bind();
  applyAdvanced(loadUi());
  fillPacks();
  fillCaseForm();
  renderFormat();
  renderAll();
  checkSession();
})();

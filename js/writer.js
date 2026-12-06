/* 病历书写台（/writer）页面。病例内容只在本页内存中；
   localStorage 只保存院内栏名、顺序和附加栏（不含病例内容）。
   不把栏目内容写进报错信息或控制台（见 docs/record-writer-plan-20261206.md）。 */
(() => {
  'use strict';
  const Core = globalThis.HajimiWriterCore;
  const LAYOUT_KEY = 'hajimi-writer-layout-v1';
  const $ = id => document.getElementById(id);
  const STATUS_TEXT = {missing: '待补', pending: '待核对', checked: '已核对', na: '不适用', ref: '院内引用 · 可不填'};
  const LEVEL_TEXT = {overdue: '已超时', soon: '即将到时', ok: '', done: '已完成', awaiting: '', none: ''};

  let state = Core.createCase();
  let layout = loadLayout();
  let current = 'admission';
  let fieldSeq = 0;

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
      return true;
    } catch {
      notify('浏览器不允许保存栏目设置，本次调整仅在本页有效。');
      return false;
    }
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

  const docState = key => state.docs[key] || (Core.docDef(key) && !Core.docDef(key).repeat ? Core.ensureDoc(state, key) : null);
  const typeOf = key => (state.docs[key] || {type: key}).type;
  const fieldsOf = key => Core.layoutFields(layout, typeOf(key));
  function titleOf(key) {
    const doc = state.docs[key];
    if (doc?.type !== 'daily') return Core.docDef(key).title;
    if (doc.postDay) return '术后第 ' + doc.postDay + ' 天病程';
    const plain = Core.dailyKeys(state).filter(item => !state.docs[item].postDay);
    return '日常病程 ' + (plain.indexOf(key) + 1);
  }
  const hasText = doc => Object.values(doc.entries).some(item => item.text.trim());
  const caseHasContent = () => Object.values(state.facts).some(value => typeof value === 'string' && value.trim() && !['surgery', 'stable'].includes(value))
    || Object.values(state.docs).some(hasText);
  // 有改动但还没复制过（单栏或整份）的内容，离开页面前提醒。
  const uncopied = () => Object.values(state.docs).some(doc => Object.values(doc.entries).some(item => item.text.trim() && item.copied !== item.text));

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

  /* ---------- 本例 ---------- */
  function applyScenario() {
    const surgery = state.facts.scenario === 'surgery';
    for (const node of document.querySelectorAll('[data-surgery]')) node.hidden = !surgery;
    if (!Core.docList(state).includes(current)) current = 'admission';
  }
  function fillCaseForm() {
    const form = $('writerCase');
    for (const [key, value] of Object.entries(state.facts)) if (form.elements[key]) form.elements[key].value = value;
    applyScenario();
  }
  function onCaseInput(event) {
    const target = event.target;
    if (!target.name || !(target.name in state.facts)) return;
    state.facts[target.name] = target.value;
    if (target.name === 'scenario') {
      applyScenario();
      renderDoc();
    } else if (['side', 'diagnosis'].includes(target.name)) {
      refreshStatuses();
    } else {
      renderDeadline();
    }
    renderTodo();
  }
  function clearCase() {
    if (caseHasContent() && !confirm('清空本例的全部信息和草稿？清空后无法恢复。')) return;
    state = Core.createCase();
    current = 'admission';
    $('writerManual').hidden = true;
    fillCaseForm();
    renderAll();
    notify('已清空本例。');
  }

  /* ---------- 待写清单 ---------- */
  function renderTodo() {
    const now = Date.now();
    const items = Core.docList(state).map(key => {
      const doc = docState(key);
      const fields = fieldsOf(key);
      const progress = Core.progress(state, doc, fields);
      const due = Core.deadline(state, key, now);
      const copied = hasText(doc) && !uncopiedIn(doc);
      return el('li', {},
        el('button', {type: 'button', className: 'writer-todo-item', 'aria-current': key === current ? 'true' : null,
          onclick: () => select(key)},
        el('strong', {text: titleOf(key)}),
        el('span', {className: 'writer-progress', text: '已核对 ' + progress.done + '/' + progress.total + (copied ? ' · 已复制' : '')}),
        el('span', {className: 'writer-due writer-due-' + due.level, text: [LEVEL_TEXT[due.level], due.label].filter(Boolean).join(' · ')})));
    });
    $('writerTodo').replaceChildren(...items);
    const next = Core.nextDaily(state, now);
    $('writerNextDaily').textContent = '下一份日常病程：' + [LEVEL_TEXT[next.level], next.label].filter(Boolean).join(' · ');
    $('writerNextDaily').className = 'writer-next writer-due-' + next.level;
  }
  const uncopiedIn = doc => Object.values(doc.entries).some(item => item.text.trim() && item.copied !== item.text);
  function select(key) {
    current = key;
    $('writerManual').hidden = true;
    renderTodo();
    renderDoc();
    $('writerDocTitle').focus();
  }

  /* ---------- 当前文书 ---------- */
  function renderDeadline() {
    const due = Core.deadline(state, current, Date.now());
    const node = $('writerDeadline');
    node.textContent = [LEVEL_TEXT[due.level], due.label].filter(Boolean).join(' · ');
    node.className = 'writer-deadline writer-due-' + due.level;
  }
  function renderDoc() {
    const doc = docState(current);
    const def = Core.docDef(doc.type);
    $('writerDocTitle').textContent = titleOf(current);
    renderDeadline();
    $('writerDone').checked = doc.done;
    const daily = doc.type === 'daily';
    $('writerRecordAtField').hidden = !daily;
    $('writerRecordAt').value = daily ? doc.recordAt : '';
    $('writerRemoveDaily').hidden = !daily;
    const locked = def.fields.filter(field => field.kind === 'lock');
    const selects = def.fields.filter(field => field.input === 'select');
    $('writerLockedCount').textContent = String(locked.length + selects.length);
    $('writerLocked').replaceChildren(
      ...locked.map(field => el('li', {text: field.name})),
      ...selects.map(field => el('li', {text: field.name + '（院内下拉选择）'})));
    $('writerFields').replaceChildren(...fieldsOf(current).map(field => fieldCard(doc, field)));
    renderLayout();
  }
  function fieldCard(doc, field) {
    const id = 'writerInput' + (++fieldSeq);
    const item = doc.entries[field.id] || {text: ''};
    const input = field.input === 'single'
      ? el('input', {id, className: 'writer-input', autocomplete: 'off', value: item.text})
      : el('textarea', {id, className: 'writer-input', rows: field.kind === 'ref' ? 2 : 4, value: item.text});
    if (field.hint) input.placeholder = field.hint;
    const badge = el('span', {className: 'writer-badge'});
    const checkButton = el('button', {type: 'button', className: 'writer-small'});
    const naButton = el('button', {type: 'button', className: 'writer-small writer-ghost'});
    const card = el('div', {className: 'writer-field-card'},
      el('div', {className: 'writer-field-top'},
        el('label', {for: id, text: field.label}),
        field.side ? el('span', {className: 'writer-kind', text: '侧别相关'}) : null,
        field.custom ? el('span', {className: 'writer-kind', text: '附加栏'}) : null,
        badge),
      input,
      el('div', {className: 'writer-field-actions'},
        checkButton,
        field.required ? null : naButton,
        field.source ? el('button', {type: 'button', className: 'writer-small writer-ghost', text: '带入入院初步诊断', onclick: () => {
          if (Core.fillFromCase(state, doc, field)) {
            input.value = doc.entries[field.id].text;
            update();
            notify('已带入，核对后再标为已核对。');
          } else notify('本例还没有填写入院初步诊断。');
        }}) : null,
        el('button', {type: 'button', className: 'writer-small writer-ghost', text: '复制本栏', onclick: async () => {
          const text = (doc.entries[field.id]?.text || '').trim();
          if (!text) { notify(field.label + '为空，没有可复制的内容。'); return; }
          const done = await copyText(Core.fieldText(field, doc.entries[field.id].text));
          doc.entries[field.id].copied = doc.entries[field.id].text;
          renderTodo();
          notify(done ? '已复制「' + field.label + '」。' : '请手动复制「' + field.label + '」。');
        }})));
    function update() {
      const status = Core.fieldStatus(state, doc, field);
      card.dataset.status = status;
      badge.textContent = STATUS_TEXT[status];
      checkButton.textContent = status === 'checked' ? '取消核对' : '标为已核对';
      checkButton.setAttribute('aria-pressed', String(status === 'checked'));
      checkButton.disabled = !['pending', 'checked'].includes(status);
      naButton.textContent = status === 'na' ? '取消不适用' : '不适用';
      naButton.disabled = !['missing', 'na', 'ref'].includes(status);
    }
    card.refresh = update;
    input.addEventListener('input', () => {
      Core.setText(doc, field.id, input.value);
      update();
      renderTodo();
    });
    checkButton.addEventListener('click', () => {
      Core.setChecked(state, doc, field, Core.fieldStatus(state, doc, field) !== 'checked');
      update();
      renderTodo();
    });
    naButton.addEventListener('click', () => {
      Core.setNotApplicable(doc, field, Core.fieldStatus(state, doc, field) !== 'na');
      update();
      renderTodo();
    });
    update();
    return card;
  }
  function refreshStatuses() {
    for (const card of $('writerFields').children) card.refresh?.();
  }
  async function copyDocument(checkFirst) {
    const doc = docState(current);
    const fields = fieldsOf(current);
    if (checkFirst) {
      const missing = Core.checkAll(state, doc, fields);
      refreshStatuses();
      if (missing.length) {
        notify('还有待补的栏：' + missing.map(item => item.label).join('、') + '。可选栏留空时请标为不适用。');
        renderTodo();
        return;
      }
    }
    const result = Core.documentText(state, doc, fields);
    if (result.blocked.length) {
      notify('还有未核对的栏：' + result.blocked.map(item => item.label + '（' + STATUS_TEXT[item.status] + '）').join('、') + '。');
      return;
    }
    if (!result.text) { notify('这份文书还没有可复制的内容。'); return; }
    const done = await copyText(result.text);
    for (const item of Object.values(doc.entries)) if (item.text.trim()) item.copied = item.text;
    renderTodo();
    notify(done ? '已复制整份' + titleOf(current) + '。粘贴到医院系统后请再核对一遍。' : '请手动复制整份' + titleOf(current) + '。');
  }

  /* ---------- 栏目设置 ---------- */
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
        el('button', {type: 'button', className: 'writer-small writer-ghost', text: '上移', disabled: index === 0, 'aria-label': '上移 ' + field.label,
          onclick: () => move(type, index, -1)}),
        el('button', {type: 'button', className: 'writer-small writer-ghost', text: '下移', disabled: index === fields.length - 1, 'aria-label': '下移 ' + field.label,
          onclick: () => move(type, index, 1)}),
        field.custom ? el('button', {type: 'button', className: 'writer-small writer-ghost', text: '删除', 'aria-label': '删除附加栏 ' + field.label,
          onclick: () => removeExtra(type, field)}) : null);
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
  const extraInUse = (type, id) => Object.values(state.docs).some(doc => doc.type === type && doc.entries[id]?.text.trim());
  function removeExtra(type, field) {
    if (extraInUse(type, field.id) && !confirm('「' + field.label + '」里还有本例内容，删除这个附加栏会一并移除这些内容。继续？')) return;
    layout[type].extras = layout[type].extras.filter(item => item.id !== field.id);
    for (const doc of Object.values(state.docs)) if (doc.type === type) delete doc.entries[field.id];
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
    for (const doc of Object.values(state.docs)) if (doc.type === type) for (const item of layout[type].extras) delete doc.entries[item.id];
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
    $('writerAddDaily').addEventListener('click', () => {
      const key = Core.addDaily(state);
      select(key);
      notify('已新增一份日常病程，请填写本份记录时间。');
    });
    $('writerAddPostop').addEventListener('click', () => {
      const result = Core.addPostopDays(state);
      if (!result.added.length) { notify('术后第 1–3 天病程已经在清单里。'); return; }
      select(result.added[0]);
      notify('已添加 ' + result.added.length + ' 份术后病程。' + (result.needsTime ? '补填手术结束时间后显示截止时间。' : ''));
    });
    $('writerRemoveDaily').addEventListener('click', () => {
      const doc = state.docs[current];
      if (hasText(doc) && !confirm('删除「' + titleOf(current) + '」及其草稿？')) return;
      Core.removeDaily(state, current);
      current = 'admission';
      renderAll();
      notify('已删除这份病程。');
    });
    $('writerRecordAt').addEventListener('change', event => {
      state.docs[current].recordAt = event.target.value;
      renderDeadline();
      renderTodo();
    });
    $('writerDone').addEventListener('change', event => {
      docState(current).done = event.target.checked;
      renderDeadline();
      renderTodo();
    });
    $('writerCheckCopy').addEventListener('click', () => copyDocument(true));
    $('writerCopyDoc').addEventListener('click', () => copyDocument(false));
    $('writerExtraAdd').addEventListener('click', addExtra);
    $('writerLayoutReset').addEventListener('click', resetLayout);
    $('writerManualClose').addEventListener('click', () => { $('writerManual').hidden = true; });
    window.addEventListener('beforeunload', event => {
      if (!uncopied()) return;
      event.preventDefault();
      event.returnValue = '';
    });
    // 截止时间按分钟刷新。
    setInterval(() => { renderTodo(); renderDeadline(); }, 60000);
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
  fillCaseForm();
  renderAll();
  checkSession();
})();

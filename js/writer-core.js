/* 病历书写台（/writer）的栏目结构、核对状态、时限与复制规则。
   只定义空白文书结构和计算规则，不含病例正文；页面与单元测试共用。
   栏目来自 docs/record-writer-hospital-blank-20261206.md（模拟院内空白文书）。 */
globalThis.HajimiWriterCore = (() => {
  'use strict';
  const HOUR = 3600000;
  const DAY = 24 * HOUR;
  const BEIJING = 8 * HOUR;

  // kind：lock 院内系统带入（不填写、不复制）；ref 院内可引用（可选手写）；write 医生书写。
  // input：multi 多行；single 单行（复制时换行改为「；」）；select 院内下拉，书写台只提示。
  // side：与侧别相关，修改侧别后回到待核对。source：可从本例入院初步诊断带入。
  const f = (id, name, kind, extra = {}) => Object.freeze({id, name, kind, input: 'multi', required: kind === 'write', ...extra});
  const lockIdentity = f('identity', '患者信息、记录时间', 'lock');
  const lockSign = f('signature', '医师电子签名', 'lock');
  const DOCS = Object.freeze([
    {type: 'admission', title: '入院记录', fields: [
      f('identity', '姓名、性别、年龄、科别、床号、住院号', 'lock'),
      f('admitTime', '入院时间', 'lock'),
      f('recordTime', '记录时间', 'lock'),
      f('informant', '病史陈述者、可靠程度', 'write', {input: 'select'}),
      f('complaint', '主诉', 'write', {input: 'single', hint: '主要症状或体征及持续时间'}),
      f('hpi', '现病史', 'write', {hint: '起病情况、主要症状演变、诊治经过、一般情况'}),
      f('past', '既往史', 'write', {hint: '既往疾病、手术外伤、输血、过敏'}),
      f('personal', '个人史', 'write'),
      f('marital', '婚育史、月经史', 'write'),
      f('family', '家族史', 'write'),
      f('vitals', '体格检查 · 生命体征', 'ref', {hint: '院内引用护理入院评估'}),
      f('exam', '体格检查 · 系统查体', 'write'),
      f('specialty', '专科情况', 'write', {side: true}),
      f('aux', '辅助检查', 'ref', {required: false, hint: '院外或入院前结果可手写'}),
      f('diagnosis', '初步诊断', 'ref', {source: 'diagnosis'}),
      lockSign
    ]},
    {type: 'first', title: '首次病程记录', fields: [
      lockIdentity,
      f('features', '病例特点', 'write'),
      f('basis', '拟诊讨论（诊断依据）', 'write'),
      f('differential', '鉴别诊断', 'write'),
      f('diagnosis', '初步诊断', 'ref', {source: 'diagnosis'}),
      f('plan', '诊疗计划', 'write'),
      lockSign
    ]},
    {type: 'attending', title: '主治医师首次查房记录', fields: [
      lockIdentity,
      f('doctor', '查房医师（姓名、职称）', 'write', {input: 'select'}),
      f('condition', '病情及补充病史、体征', 'write'),
      f('opinion', '诊断意见及依据', 'write'),
      f('plan', '诊疗意见', 'write'),
      f('signature', '上级医师审签', 'lock')
    ]},
    {type: 'preop', title: '术前小结', surgery: true, fields: [
      lockIdentity,
      f('summary', '简要病情', 'write'),
      f('preDiagnosis', '术前诊断', 'ref', {source: 'diagnosis'}),
      f('indication', '手术指征', 'write'),
      f('operation', '拟施手术名称、部位', 'ref', {side: true}),
      f('anesthesia', '拟施麻醉方式', 'ref', {input: 'single'}),
      f('date', '拟手术日期', 'ref', {input: 'single'}),
      f('prep', '术前准备与注意事项', 'write'),
      lockSign
    ]},
    {type: 'operation', title: '手术记录', surgery: true, fields: [
      f('identity', '患者信息', 'lock'),
      f('times', '手术开始、结束时间', 'ref', {input: 'single'}),
      f('preDiagnosis', '术前诊断', 'ref', {source: 'diagnosis'}),
      f('intraDiagnosis', '术中诊断', 'write', {input: 'single', hint: '按术中实际所见，不从术前诊断带入'}),
      f('name', '手术名称', 'ref', {side: true}),
      f('team', '术者、助手', 'ref', {input: 'single'}),
      f('anesthesia', '麻醉方式、麻醉医师', 'ref', {input: 'single'}),
      f('process', '手术经过、术中所见及处理', 'write', {side: true}),
      f('blood', '出血量、输血、引流', 'write', {input: 'single'}),
      f('specimen', '标本及送检', 'write', {input: 'single', required: false}),
      f('signature', '术者签名', 'lock')
    ]},
    {type: 'postop', title: '术后首次病程记录', surgery: true, fields: [
      lockIdentity,
      f('brief', '手术简要情况', 'write', {side: true, hint: '手术时间、麻醉、术式、术中诊断'}),
      f('management', '术后处理措施', 'write'),
      f('watch', '术后应特别注意观察的事项', 'write'),
      lockSign
    ]},
    {type: 'daily', title: '日常病程记录', repeat: true, fields: [
      f('identity', '患者信息', 'lock'),
      f('recordTime', '记录时间', 'lock'),
      f('recordType', '记录类型', 'write', {input: 'select'}),
      f('change', '病情变化与主诉', 'write'),
      f('exam', '查体及检查所见', 'write'),
      f('assessment', '分析与评估', 'write'),
      f('plan', '处理及计划', 'write'),
      lockSign
    ]},
    {type: 'discharge', title: '出院记录', fields: [
      f('identity', '患者信息、入院与出院时间、住院天数', 'lock'),
      f('admission', '入院情况', 'write'),
      f('admitDiagnosis', '入院诊断', 'ref', {source: 'diagnosis'}),
      f('course', '诊疗经过', 'write'),
      f('status', '出院情况', 'write'),
      f('dischargeDiagnosis', '出院诊断', 'ref', {hint: '按出院时实际诊断，不从入院诊断带入'}),
      f('orders', '出院医嘱', 'write', {hint: '注意事项、复诊、康复；带药按院内医嘱'}),
      lockSign
    ]}
  ].map(doc => Object.freeze({...doc, fields: Object.freeze(doc.fields)})));

  const docDef = type => DOCS.find(doc => doc.type === type);
  const copyable = field => field.kind !== 'lock' && field.input !== 'select';

  // 院内栏名、顺序与附加栏。只保存结构，不含任何病例内容。
  function normalizeLayout(raw) {
    const out = {};
    for (const doc of DOCS) {
      const own = raw && typeof raw === 'object' && raw[doc.type] && typeof raw[doc.type] === 'object' ? raw[doc.type] : {};
      const extras = Array.isArray(own.extras) ? own.extras
        .filter(item => item && /^x[0-9a-z]{1,12}$/.test(item.id) && typeof item.name === 'string' && item.name.trim())
        .slice(0, 20).map(item => ({id: item.id, name: item.name.trim().slice(0, 40), single: item.single === true})) : [];
      const ids = [...doc.fields.filter(copyable).map(field => field.id), ...extras.map(item => item.id)];
      const order = Array.isArray(own.order) ? own.order.filter((id, index, list) => ids.includes(id) && list.indexOf(id) === index) : [];
      for (const id of ids) if (!order.includes(id)) order.push(id);
      const names = {};
      if (own.names && typeof own.names === 'object') {
        for (const id of ids) {
          const name = typeof own.names[id] === 'string' ? own.names[id].trim().slice(0, 40) : '';
          if (name) names[id] = name;
        }
      }
      out[doc.type] = {order, names, extras};
    }
    return out;
  }

  // 按院内顺序列出可填写的栏目（含附加栏），每项带当前栏名。
  function layoutFields(layout, type) {
    const doc = docDef(type);
    const own = layout[type];
    const byId = new Map(doc.fields.filter(copyable).map(field => [field.id, field]));
    for (const extra of own.extras) byId.set(extra.id, f(extra.id, extra.name, 'write', {input: extra.single ? 'single' : 'multi', required: false, custom: true}));
    return own.order.filter(id => byId.has(id)).map(id => {
      const field = byId.get(id);
      return {...field, label: own.names[id] || field.name};
    });
  }

  // 北京时间：datetime-local 字符串按 UTC+8 解释，不受设备时区影响。
  function parseTime(value) {
    const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(String(value || ''));
    if (!match) return null;
    const [, y, mo, d, h, mi] = match.map(Number);
    const ms = Date.UTC(y, mo - 1, d, h, mi) - BEIJING;
    const check = new Date(ms + BEIJING);
    return check.getUTCMonth() === mo - 1 && check.getUTCDate() === d ? ms : null;
  }
  function formatTime(ms) {
    const t = new Date(ms + BEIJING);
    const pad = n => String(n).padStart(2, '0');
    return (t.getUTCMonth() + 1) + '月' + t.getUTCDate() + '日 ' + pad(t.getUTCHours()) + ':' + pad(t.getUTCMinutes());
  }
  const endOfDay = ms => Math.floor((ms + BEIJING) / DAY) * DAY - BEIJING + DAY - 60000;

  function createCase() {
    return {
      facts: {label: '', scenario: 'surgery', side: '', severity: 'stable', diagnosis: '', admitAt: '', plannedAt: '', surgeryStartAt: '', surgeryEndAt: '', dischargeAt: ''},
      docs: {},
      values: [],
      valueSeq: 0,
      seq: 0
    };
  }
  function blankDoc(type, extra = {}) {
    return {type, entries: {}, done: false, copiedSig: '', ...extra};
  }
  function ensureDoc(state, key) {
    if (!state.docs[key]) {
      if (!docDef(key) || docDef(key).repeat) throw new Error('未知文书');
      state.docs[key] = blankDoc(key);
    }
    return state.docs[key];
  }
  function addDaily(state, options = {}) {
    state.seq += 1;
    const key = 'daily-' + state.seq;
    state.docs[key] = blankDoc('daily', {postDay: options.postDay || 0, recordAt: options.recordAt || ''});
    return key;
  }
  // 术后第 1–3 天病程（负责人 12-06 确认连续 3 天），已存在的天数不重复添加。
  function addPostopDays(state) {
    const end = parseTime(state.facts.surgeryEndAt);
    const added = [];
    for (let day = 1; day <= 3; day += 1) {
      if (Object.values(state.docs).some(doc => doc.type === 'daily' && doc.postDay === day)) continue;
      added.push(addDaily(state, {postDay: day}));
    }
    return {added, needsTime: end === null};
  }
  function removeDaily(state, key) {
    if (state.docs[key]?.type === 'daily') delete state.docs[key];
  }
  function dailyKeys(state) {
    return Object.keys(state.docs).filter(key => state.docs[key].type === 'daily')
      .sort((a, b) => (state.docs[a].postDay || 99) - (state.docs[b].postDay || 99) || Number(a.slice(6)) - Number(b.slice(6)));
  }
  // 当前场景下的待写清单；非手术场景收起手术文书，但保留其草稿。
  function docList(state) {
    const surgery = state.facts.scenario === 'surgery';
    const list = [];
    for (const doc of DOCS) {
      if (doc.surgery && !surgery) continue;
      if (doc.repeat) list.push(...dailyKeys(state).filter(key => surgery || !state.docs[key].postDay));
      else list.push(doc.type);
    }
    return list;
  }

  function entry(doc, id) {
    if (!doc.entries[id]) doc.entries[id] = {text: '', checkedSig: '', na: false, refs: {}};
    if (!doc.entries[id].refs) doc.entries[id].refs = {};
    return doc.entries[id];
  }
  // 本例数值的内容快照；数值改动或删除后，引用它的栏回到待核对（阶段二）。
  function valueSnapshot(state, id) {
    const record = (state.values || []).find(item => item.id === id);
    return record ? JSON.stringify([record.item, record.value, record.unit, record.at, record.source, record.flag, record.period]) : 'deleted';
  }
  function refsKey(state, item) {
    return Object.keys(item?.refs || {}).sort().map(id => id + '=' + valueSnapshot(state, id)).join('|');
  }
  // 核对签名：正文、栏名、影响该栏的共享信息以及引用的数值。任一变化，已核对的栏回到待核对。
  function signature(state, field, text, item) {
    return JSON.stringify([field.label, text, field.side ? state.facts.side : '', field.source ? state.facts.diagnosis : '', refsKey(state, item)]);
  }
  // 插入数值：记下引用的数值及其当时的内容，供之后判断是否已修改。
  function addRefs(state, doc, id, ids) {
    const item = entry(doc, id);
    for (const ref of ids) item.refs[ref] = valueSnapshot(state, ref);
  }
  function staleRefs(state, doc, id) {
    const refs = doc.entries[id]?.refs || {};
    return Object.keys(refs).filter(ref => refs[ref] !== valueSnapshot(state, ref));
  }
  function fieldStatus(state, doc, field) {
    const item = doc.entries[field.id] || {text: '', checkedSig: '', na: false};
    const text = item.text.trim();
    if (!text) {
      if (item.na) return 'na';
      if (field.kind === 'ref') return 'ref';
      return 'missing';
    }
    return item.checkedSig && item.checkedSig === signature(state, field, item.text, item) ? 'checked' : 'pending';
  }
  function setText(doc, id, text) {
    const item = entry(doc, id);
    item.text = String(text);
    if (item.text.trim()) item.na = false;
    else item.refs = {};
  }
  function setChecked(state, doc, field, checked) {
    const item = entry(doc, field.id);
    if (!checked) {
      item.checkedSig = '';
      return;
    }
    if (!item.text.trim()) return;
    // 重新核对即确认已按当前数值修改：以当前数值为准，不再提示「已修改」。
    for (const ref of Object.keys(item.refs)) {
      if (valueSnapshot(state, ref) === 'deleted') delete item.refs[ref];
      else item.refs[ref] = valueSnapshot(state, ref);
    }
    item.checkedSig = signature(state, field, item.text, item);
  }
  function setNotApplicable(doc, field, na) {
    if (field.required && na) return false;
    const item = entry(doc, field.id);
    if (na && item.text.trim()) return false;
    item.na = Boolean(na);
    return true;
  }
  function fillFromCase(state, doc, field) {
    if (field.source !== 'diagnosis' || !state.facts.diagnosis.trim()) return false;
    setText(doc, field.id, state.facts.diagnosis.trim());
    entry(doc, field.id).checkedSig = '';
    return true;
  }

  function progress(state, doc, fields) {
    const counted = fields.filter(field => fieldStatus(state, doc, field) !== 'ref' || doc.entries[field.id]?.text.trim());
    const settled = counted.filter(field => ['checked', 'na'].includes(fieldStatus(state, doc, field)));
    return {done: settled.length, total: counted.length};
  }

  const clean = text => String(text).replace(/[ \t]+$/gm, '').replace(/^\s*\n|\n\s*$/g, '');
  function fieldText(field, text) {
    const body = clean(text);
    return field.input === 'single' ? body.trim().replace(/\s*\n+\s*/g, '；') : body;
  }
  // 整份复制：全部可复制栏须已核对、标为不适用，或为留空的院内引用栏。
  function documentText(state, doc, fields) {
    const blocked = [];
    const parts = [];
    for (const field of fields) {
      const status = fieldStatus(state, doc, field);
      if (status === 'na' || status === 'ref') continue;
      if (status !== 'checked') {
        blocked.push({id: field.id, label: field.label, status});
        continue;
      }
      const body = fieldText(field, doc.entries[field.id].text);
      parts.push(field.label + '：' + (field.input === 'single' ? body : '\n' + body));
    }
    return {blocked, text: blocked.length ? '' : parts.join('\n\n')};
  }
  // 一次核对并复制：先确认没有待补栏，再把已填写的栏全部标为已核对。
  function checkAll(state, doc, fields) {
    const missing = fields.filter(field => fieldStatus(state, doc, field) === 'missing').map(field => ({id: field.id, label: field.label, status: 'missing'}));
    if (missing.length) return missing;
    for (const field of fields) if (fieldStatus(state, doc, field) === 'pending') setChecked(state, doc, field, true);
    return [];
  }

  // 时限（《病历书写基本规范》，术后连续病程按负责人确认的 3 天）。
  const RULES = Object.freeze({
    admission: {base: 'admitAt', hours: 24, rule: '入院后 24 小时内', need: '入院时间'},
    first: {base: 'admitAt', hours: 8, rule: '入院后 8 小时内', need: '入院时间'},
    attending: {base: 'admitAt', hours: 48, rule: '入院后 48 小时内', need: '入院时间'},
    preop: {base: 'surgeryStartAt', fallback: 'plannedAt', hours: 0, rule: '手术前完成', need: '手术开始或拟手术时间'},
    operation: {base: 'surgeryEndAt', hours: 24, rule: '术后 24 小时内', need: '手术结束时间'},
    postop: {base: 'surgeryEndAt', hours: 0, rule: '术后即时完成', need: '手术结束时间'},
    discharge: {base: 'dischargeAt', hours: 24, rule: '出院后 24 小时内', need: '出院时间'}
  });
  const INTERVAL = Object.freeze({critical: 1, serious: 2, stable: 3});
  const SEVERITY = Object.freeze({critical: '病危', serious: '病重', stable: '病情稳定'});
  function level(due, now, done) {
    if (done) return 'done';
    if (now > due) return 'overdue';
    return due - now <= 2 * HOUR ? 'soon' : 'ok';
  }
  function deadline(state, key, now) {
    const doc = state.docs[key] || blankDoc(key);
    const type = doc.type;
    if (type === 'daily') {
      if (doc.postDay) {
        const end = parseTime(state.facts.surgeryEndAt);
        if (end === null) return {level: 'awaiting', label: '待补手术结束时间'};
        const due = endOfDay(end + doc.postDay * DAY);
        return {level: level(due, now, doc.done), due, label: '术后第 ' + doc.postDay + ' 天内（' + formatTime(due) + ' 前）'};
      }
      return {level: doc.done ? 'done' : 'none', label: doc.recordAt ? '记录于 ' + formatTime(parseTime(doc.recordAt)) : '待补记录时间'};
    }
    const rule = RULES[type];
    const base = parseTime(state.facts[rule.base]) ?? (rule.fallback ? parseTime(state.facts[rule.fallback]) : null);
    if (base === null) return {level: doc.done ? 'done' : 'awaiting', label: '待补' + rule.need};
    const due = base + rule.hours * HOUR;
    return {level: level(due, now, doc.done), due, label: rule.rule + '（' + formatTime(due) + (rule.hours ? ' 前）' : '）')};
  }
  // 下一份日常病程：自最近一份已记录时间的日常病程（没有则自入院）起按病情等级计算。
  function nextDaily(state, now) {
    const times = dailyKeys(state).map(key => parseTime(state.docs[key].recordAt)).filter(ms => ms !== null);
    const start = times.length ? Math.max(...times) : parseTime(state.facts.admitAt);
    if (start === null) return {level: 'awaiting', label: '待补入院时间'};
    const days = INTERVAL[state.facts.severity] || 3;
    const due = start + days * DAY;
    const discharge = parseTime(state.facts.dischargeAt);
    if (discharge !== null && discharge <= due) return {level: 'none', label: '出院前不再需要'};
    return {level: level(due, now, false), due, label: SEVERITY[state.facts.severity] + '至少每 ' + days + ' 天 1 次（' + formatTime(due) + ' 前）'};
  }

  return Object.freeze({
    DOCS, docDef, copyable, normalizeLayout, layoutFields, parseTime, formatTime,
    createCase, ensureDoc, addDaily, addPostopDays, removeDaily, dailyKeys, docList,
    fieldStatus, setText, setChecked, setNotApplicable, fillFromCase, progress,
    fieldText, documentText, checkAll, deadline, nextDaily, SEVERITY,
    addRefs, staleRefs, endOfDay, DAY, HOUR
  });
})();

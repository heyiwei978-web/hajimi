/* 病历书写台（/writer）的栏目结构、核对状态、时限与复制规则。
   只定义空白文书结构和计算规则，不含病例正文；页面与单元测试共用。
   栏目来自 docs/record-writer-hospital-blank-20261206.md（模拟院内空白文书），
   负责人此后的调整见 docs/record-writer-fields-20261213.md。 */
globalThis.HajimiWriterCore = (() => {
  'use strict';
  const HOUR = 3600000;
  const DAY = 24 * HOUR;
  const BEIJING = 8 * HOUR;

  // kind：lock 院内系统带入（不填写、不复制）；ref 院内可引用（可选手写）；write 医生书写。
  // input：multi 多行；single 单行（复制时换行改为「；」）；select 院内下拉，书写台只提示。
  // side：与侧别相关，修改侧别后回到待核对。source：可从本例入院初步诊断带入。
  // rows：手写时输入框的默认行数（一栏写整份记录的用 8 行）。
  // packOmit：与主诊断无关、病种包也不写的栏；按病种包生成的病例里留空时不显示（见 shownFields）。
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
      f('past', '既往史', 'write', {hint: '既往疾病、手术外伤、输血、过敏', packOmit: true}),
      f('personal', '个人史', 'write', {packOmit: true}),
      f('marital', '婚育史、月经史', 'write', {packOmit: true}),
      f('family', '家族史', 'write', {packOmit: true}),
      f('vitals', '体格检查 · 生命体征', 'ref', {hint: '院内引用护理入院评估', packOmit: true}),
      f('exam', '体格检查 · 系统查体', 'write', {packOmit: true}),
      f('specialty', '专科情况', 'write', {side: true}),
      // 化验单列「实验室检查」，影像、心电图等仍写辅助检查（负责人 2026-12-13）。
      f('labs', '实验室检查', 'ref', {required: false, hint: '院外或入院前结果可手写'}),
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
      // 查房记录在院内是一个框（负责人 2026-12-13）。
      f('record', '查房记录', 'write', {rows: 8, hint: '病情及补充病史、体征；诊断意见及依据；诊疗意见'}),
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
      // 每次病程（含上级医师查房、术后第 N 天）在院内是一个框（负责人 2026-12-13）。
      f('record', '病程记录', 'write', {rows: 8, hint: '病情变化与主诉；查体及检查所见；分析与评估；处理及计划'}),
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
      const defaults = doc.fields.filter(copyable).map(field => field.id);
      const ids = [...defaults, ...extras.map(item => item.id)];
      const order = Array.isArray(own.order) ? own.order.filter((id, index, list) => ids.includes(id) && list.indexOf(id) === index) : [];
      // 已存顺序里没有的栏（如后来新增的栏）跟在默认顺序中前一栏的后面，而不是排到最后；附加栏仍排在最后。
      defaults.forEach((id, index) => {
        if (order.includes(id)) return;
        const previous = defaults.slice(0, index).reverse().find(item => order.includes(item));
        order.splice(previous === undefined ? order.length : order.indexOf(previous) + 1, 0, id);
      });
      for (const item of extras) if (!order.includes(item.id)) order.push(item.id);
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

  // 主体：主要诊断＋诊疗方式（手术 / 非手术），以及侧别、病情等级和关键时间。
  function createCase() {
    return {
      facts: {label: '', diagnosis: '', treatmentKind: 'surgery', treatmentName: '', side: '', severity: 'stable',
        admitAt: '', plannedAt: '', surgeryStartAt: '', surgeryEndAt: '', dischargeAt: '',
        secondTreatmentName: '', secondPlannedAt: '', secondStartAt: '', secondEndAt: ''},
      docs: {},
      values: [],
      valueSeq: 0,
      seq: 0,
      segSeq: 0
    };
  }
  const isSurgery = state => state.facts.treatmentKind === 'surgery';
  // 文书本身也是配件：按诊疗方式给出默认配装，之后可加可减。
  function defaultLoadout(state) {
    for (const doc of DOCS) if (!doc.repeat && (!doc.surgery || isSurgery(state))) addDoc(state, doc.type);
  }
  function blankDoc(type, extra = {}) {
    return {type, slots: {}, done: false, ...extra};
  }
  // 同一次住院的第二次手术（如分期手术）：再装一套术前小结、手术记录、术后首程，键为类型后加 2，
  // 类型不变，栏目和院内栏名与第一次手术共用；术后第 N 天病程记为第二次手术后。
  const SECOND = Object.freeze(['preop', 'operation', 'postop']);
  const secondKey = type => type + '2';
  const stageOf = doc => doc?.stage === 2 ? 2 : 1;
  // 加一份文书。非重复文书已存在时返回原有的；日常病程每次新增一份。options.stage 为 2 时加第二次手术的文书。
  function addDoc(state, type, options = {}) {
    const def = docDef(type);
    if (!def) throw new Error('未知文书');
    const second = options.stage === 2;
    if (second && !SECOND.includes(type) && !(def.repeat && options.postDay)) throw new Error('第二次手术只有术前小结、手术记录、术后首程和术后病程');
    if (!def.repeat) {
      const key = second ? secondKey(type) : type;
      if (!state.docs[key]) state.docs[key] = blankDoc(type, second ? {stage: 2} : {});
      return key;
    }
    state.seq += 1;
    const key = 'daily-' + state.seq;
    state.docs[key] = blankDoc('daily', {postDay: options.postDay || 0, recordAt: options.recordAt || '', ...(second ? {stage: 2} : {})});
    return key;
  }
  function addSecondSurgery(state) {
    return SECOND.map(type => addDoc(state, type, {stage: 2}));
  }
  const hasSecondSurgery = state => Object.values(state.docs).some(doc => doc.stage === 2);
  function removeDoc(state, key) {
    delete state.docs[key];
  }
  const compatible = (state, key) => !docOf(state, key).surgery || isSurgery(state)
    || (state.docs[key]?.type === 'daily' && !state.docs[key].postDay);
  function docOf(state, key) {
    const doc = state.docs[key];
    if (doc?.type === 'daily') return doc.postDay ? {surgery: true} : {};
    return docDef(doc?.type || key) || {};
  }
  // 术后第 1–3 天病程（负责人 12-06 确认连续 3 天），已存在的天数不重复添加；stage 为 2 时是第二次手术后的。
  function addPostopDays(state, stage = 1) {
    const added = [];
    for (let day = 1; day <= 3; day += 1) {
      if (Object.values(state.docs).some(doc => doc.type === 'daily' && doc.postDay === day && stageOf(doc) === stage)) continue;
      added.push(addDoc(state, 'daily', {postDay: day, stage}));
    }
    return {added, needsTime: parseTime(state.facts[stage === 2 ? 'secondEndAt' : 'surgeryEndAt']) === null};
  }
  function dailyKeys(state) {
    return Object.keys(state.docs).filter(key => state.docs[key].type === 'daily')
      .sort((a, b) => (state.docs[a].postDay || 99) - (state.docs[b].postDay || 99) || Number(a.slice(6)) - Number(b.slice(6)));
  }
  // 文书顺序按 DOCS；第二次手术的术前小结、手术记录、术后首程及其术后病程排在出院记录之前。
  function presentKeys(state) {
    const daily = dailyKeys(state);
    const list = [];
    for (const doc of DOCS) {
      if (doc.type === 'discharge') list.push(...SECOND.map(secondKey).filter(key => state.docs[key]), ...daily.filter(key => state.docs[key].stage === 2));
      if (doc.repeat) list.push(...daily.filter(key => state.docs[key].stage !== 2));
      else if (state.docs[doc.type]) list.push(doc.type);
    }
    return list;
  }
  // 当前装着且与主体兼容的文书；不兼容的（非手术主体上的手术文书）收起但保留草稿。
  const docList = state => presentKeys(state).filter(key => compatible(state, key));
  const hiddenDocs = state => presentKeys(state).filter(key => !compatible(state, key));
  const addableTypes = state => DOCS.filter(doc => (doc.repeat || !state.docs[doc.type]) && (!doc.surgery || isSurgery(state))).map(doc => doc.type);

  /* ---- 槽位与段落：每个栏目是一个槽，槽里可以装多段配件；阶段 M1 只有自由段落。 ---- */
  function slot(doc, id) {
    if (!doc.slots[id]) doc.slots[id] = {segments: [], na: false};
    return doc.slots[id];
  }
  function addSegment(state, doc, slotId, fields = {}) {
    state.segSeq += 1;
    const segment = {id: 's' + state.segSeq, module: fields.module || 'free', text: String(fields.text || ''), checkedSig: ''};
    // 配件生成的段落记下参数和生成时的文字，用来判断是否已手改、重新生成。
    if (segment.module !== 'free') Object.assign(segment, {params: fields.params || {}, generated: segment.text, sideDependent: Boolean(fields.sideDependent)});
    // 病种包段落按片段（文字、选项、空）生成，文字随片段和主体信息更新。
    if (fields.parts) segment.parts = fields.parts;
    const target = slot(doc, slotId);
    target.segments.push(segment);
    if (segment.text.trim()) target.na = false;
    return segment;
  }
  function firstSegment(state, doc, slotId) {
    return slot(doc, slotId).segments[0] || addSegment(state, doc, slotId);
  }
  function removeSegment(doc, slotId, segmentId) {
    const target = slot(doc, slotId);
    target.segments = target.segments.filter(segment => segment.id !== segmentId);
  }
  function moveSegment(doc, slotId, segmentId, step) {
    const list = slot(doc, slotId).segments;
    const index = list.findIndex(segment => segment.id === segmentId);
    const next = index + step;
    if (index < 0 || next < 0 || next >= list.length) return false;
    [list[index], list[next]] = [list[next], list[index]];
    return true;
  }
  const segmentOf = (doc, slotId, segmentId) => slot(doc, slotId).segments.find(segment => segment.id === segmentId);
  function setSegmentText(doc, slotId, segmentId, text) {
    const segment = segmentOf(doc, slotId, segmentId);
    if (!segment) return;
    segment.text = String(text);
    if (segment.text.trim()) slot(doc, slotId).na = false;
    else delete segment.refs;
  }
  // 本例数值的内容快照；数值改动或删除后，引用它的段落回到待核对（阶段二）。
  function valueSnapshot(state, id) {
    const record = (state.values || []).find(item => item.id === id);
    return record ? JSON.stringify([record.item, record.value, record.unit, record.at, record.source, record.flag, record.period]) : 'deleted';
  }
  const refsKey = (state, segment) => Object.keys(segment?.refs || {}).sort().map(id => id + '=' + valueSnapshot(state, id)).join('|');
  // 插入数值：在段落上记下引用的数值及其当时的内容，供之后判断是否已修改。
  function addRefs(state, doc, slotId, segmentId, ids) {
    const segment = segmentOf(doc, slotId, segmentId);
    if (!segment) return;
    segment.refs = segment.refs || {};
    for (const ref of ids) segment.refs[ref] = valueSnapshot(state, ref);
  }
  function staleRefs(state, doc, slotId, segmentId) {
    const refs = segmentOf(doc, slotId, segmentId)?.refs || {};
    return Object.keys(refs).filter(ref => refs[ref] !== valueSnapshot(state, ref));
  }
  // 核对签名：段落正文、栏名、影响该栏的主体信息以及段落引用的数值。任一变化，已核对的段落回到待核对。
  function signature(state, field, text, segment) {
    return JSON.stringify([field.label, text, field.side || segment?.sideDependent ? state.facts.side : '', field.source ? state.facts.diagnosis : '',
      refsKey(state, segment)]);
  }
  // 段落里还有【待填写…】占位时视为待补，不能核对和复制。
  const PLACEHOLDER = /【待填写[^】]*】/;
  function segmentStatus(state, field, segment) {
    if (!segment.text.trim() || PLACEHOLDER.test(segment.text)) return 'missing';
    return segment.checkedSig && segment.checkedSig === signature(state, field, segment.text, segment) ? 'checked' : 'pending';
  }
  function setSegmentChecked(state, doc, field, segmentId, checked) {
    const segment = segmentOf(doc, field.id, segmentId);
    if (!segment) return;
    const confirm = checked && segment.text.trim() && !PLACEHOLDER.test(segment.text);
    // 重新核对即确认已按当前数值修改：以当前数值为准，不再提示「已修改」。
    if (confirm) {
      for (const ref of Object.keys(segment.refs || {})) {
        const now = valueSnapshot(state, ref);
        if (now === 'deleted') delete segment.refs[ref];
        else segment.refs[ref] = now;
      }
    }
    segment.checkedSig = confirm ? signature(state, field, segment.text, segment) : '';
  }
  const filledSegments = (doc, id) => (doc.slots[id]?.segments || []).filter(segment => segment.text.trim());
  // 槽的状态由其中有内容的段落汇总：全部已核对才算已核对。
  function fieldStatus(state, doc, field) {
    const target = doc.slots[field.id];
    const filled = filledSegments(doc, field.id);
    if (!filled.length) {
      if (target?.na) return 'na';
      return field.kind === 'ref' ? 'ref' : 'missing';
    }
    const statuses = filled.map(segment => segmentStatus(state, field, segment));
    if (statuses.includes('missing')) return 'missing';
    return statuses.every(status => status === 'checked') ? 'checked' : 'pending';
  }
  function setChecked(state, doc, field, checked) {
    for (const segment of filledSegments(doc, field.id)) setSegmentChecked(state, doc, field, segment.id, checked);
  }
  function setNotApplicable(doc, field, na) {
    if (field.required && na) return false;
    if (na && filledSegments(doc, field.id).length) return false;
    slot(doc, field.id).na = Boolean(na);
    return true;
  }
  // 带入主要诊断：填进第一段空白段落，没有空白段落时另起一段；带入后仍需核对。
  function fillFromCase(state, doc, field) {
    if (field.source !== 'diagnosis' || !state.facts.diagnosis.trim()) return null;
    const empty = slot(doc, field.id).segments.find(segment => !segment.text.trim());
    const segment = empty || addSegment(state, doc, field.id);
    setSegmentText(doc, field.id, segment.id, state.facts.diagnosis.trim());
    segment.checkedSig = '';
    return segment;
  }
  const hasContent = doc => Object.values(doc.slots).some(target => target.segments.some(segment => segment.text.trim()));

  // 病种包只为写得快，只写与主诊断有关的内容（负责人 2026-12-12）：按病种包生成的病例里，
  // packOmit 的栏留空时不显示，也不计入进度和整份复制；已经写了内容的照常显示，免得看不见、复制时漏掉。
  function shownFields(state, doc, fields) {
    if (!state.pack) return fields;
    return fields.filter(field => !field.packOmit || filledSegments(doc, field.id).length);
  }

  function progress(state, doc, fields) {
    const counted = fields.filter(field => fieldStatus(state, doc, field) !== 'ref');
    const settled = counted.filter(field => ['checked', 'na'].includes(fieldStatus(state, doc, field)));
    return {done: settled.length, total: counted.length};
  }

  const clean = text => String(text).replace(/[ \t]+$/gm, '').replace(/^\s*\n|\n\s*$/g, '');
  function fieldText(field, text) {
    const body = clean(text);
    return field.input === 'single' ? body.trim().replace(/\s*\n+\s*/g, '；') : body;
  }
  // 复制格式（对齐医院输入框）：默认与原输出逐字一致。
  const FORMAT_DEFAULT = Object.freeze({labels: true, labelBreak: true, gap: 'blank', numbering: 'keep', merge: false});
  const FORMAT_CHOICES = {labels: [true, false], labelBreak: [true, false], gap: ['blank', 'line'], numbering: ['keep', 'dun', 'paren'], merge: [false, true]};
  function normalizeFormat(raw) {
    const out = {...FORMAT_DEFAULT};
    if (raw && typeof raw === 'object') for (const [key, allowed] of Object.entries(FORMAT_CHOICES)) if (allowed.includes(raw[key])) out[key] = raw[key];
    return out;
  }
  // 行首序号「1. 」改成「1、」或「（1）」；栏内多行合并为一段时，句末已有标点的直接相接，否则用「；」连接。
  function formatBody(field, body, format) {
    const fmt = normalizeFormat(format);
    let text = body;
    if (fmt.numbering !== 'keep') text = text.replace(/^(\d{1,2})\.(?!\d)\s*/gm, (match, n) => fmt.numbering === 'dun' ? n + '、' : '（' + n + '）');
    if (fmt.merge && field.input !== 'single') {
      text = text.split(/\n+/).map(line => line.trim()).filter(Boolean)
        .reduce((joined, line) => joined ? joined + (/[。；！？：]$/.test(joined) ? '' : '；') + line : line, '');
    }
    return text;
  }
  // 一个槽对应医院一个输入框：槽内各段按顺序拼成一段。
  const slotText = (doc, field, format) => formatBody(field, fieldText(field, filledSegments(doc, field.id).map(segment => clean(segment.text)).join('\n')), format);
  // 整份复制：全部可复制栏须已核对、标为不适用，或为留空的院内引用栏。
  // 只有一栏的文书（查房记录、病程记录）对应院内一个框，复制时不带栏名。
  function documentText(state, doc, fields, format) {
    const fmt = normalizeFormat(format);
    const labels = fmt.labels && fields.length > 1;
    const blocked = [];
    const parts = [];
    for (const field of fields) {
      const status = fieldStatus(state, doc, field);
      if (status === 'na' || status === 'ref') continue;
      if (status !== 'checked') {
        blocked.push({id: field.id, label: field.label, status});
        continue;
      }
      const body = slotText(doc, field, fmt);
      const inline = field.input === 'single' || fmt.merge || !fmt.labelBreak;
      parts.push(labels ? field.label + '：' + (inline ? body : '\n' + body) : body);
    }
    return {blocked, text: blocked.length ? '' : parts.join(fmt.gap === 'blank' ? '\n\n' : '\n')};
  }
  // 一次核对并复制：先确认没有待补栏，再把已填写的段落全部标为已核对。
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
  const SECOND_FACT = Object.freeze({plannedAt: 'secondPlannedAt', surgeryStartAt: 'secondStartAt', surgeryEndAt: 'secondEndAt'});
  function deadline(state, key, now) {
    const secondType = SECOND.find(type => secondKey(type) === key);
    const doc = state.docs[key] || (secondType ? blankDoc(secondType, {stage: 2}) : blankDoc(key));
    const type = doc.type;
    const second = doc.stage === 2;
    const fact = name => state.facts[second && SECOND_FACT[name] ? SECOND_FACT[name] : name];
    const prefix = second ? '第二次' : '';
    if (type === 'daily') {
      if (doc.postDay) {
        const end = parseTime(fact('surgeryEndAt'));
        if (end === null) return {level: 'awaiting', label: '待补' + prefix + '手术结束时间'};
        const due = endOfDay(end + doc.postDay * DAY);
        return {level: level(due, now, doc.done), due, label: (second ? '第二次手术后第 ' : '术后第 ') + doc.postDay + ' 天内（' + formatTime(due) + ' 前）'};
      }
      return {level: doc.done ? 'done' : 'none', label: doc.recordAt ? '记录于 ' + formatTime(parseTime(doc.recordAt)) : '待补记录时间'};
    }
    const rule = RULES[type];
    const base = parseTime(fact(rule.base)) ?? (rule.fallback ? parseTime(fact(rule.fallback)) : null);
    if (base === null) return {level: doc.done ? 'done' : 'awaiting', label: '待补' + prefix + rule.need};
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
    createCase, isSurgery, defaultLoadout, addDoc, removeDoc, addPostopDays, dailyKeys, docList, hiddenDocs, addableTypes,
    SECOND, addSecondSurgery, hasSecondSurgery,
    slot, addSegment, firstSegment, removeSegment, moveSegment, setSegmentText, segmentStatus, setSegmentChecked,
    fieldStatus, setChecked, setNotApplicable, fillFromCase, hasContent, shownFields, progress,
    fieldText, slotText, documentText, FORMAT_DEFAULT, normalizeFormat, checkAll, deadline, nextDaily, SEVERITY,
    SECOND_FACT, addRefs, staleRefs, endOfDay, DAY, HOUR
  });
})();

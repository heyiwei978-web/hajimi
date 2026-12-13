import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import '../js/writer-core.js';

// 病历书写台原型（docs/record-writer-plan-20261206.md 阶段一）。全部使用虚构输入。
const Core = globalThis.HajimiWriterCore;
const read = file => fs.readFileSync(new URL('../' + file, import.meta.url), 'utf8');
const layout = () => Core.normalizeLayout(null);
const fieldsOf = (lay, type) => Core.layoutFields(lay, type);
const byId = (fields, id) => fields.find(field => field.id === id);
const at = value => Core.parseTime(value);

function filled(type) {
  const state = Core.createCase();
  const lay = layout();
  const doc = state.docs[Core.addDoc(state, type)];
  const fields = fieldsOf(lay, type);
  return {state, lay, doc, fields};
}
// 写入某栏第一段（没有时新建）。
const put = (state, doc, id, text) => Core.setSegmentText(doc, id, Core.firstSegment(state, doc, id).id, text);
const textOf = (doc, id) => doc.slots[id].segments.map(segment => segment.text);

test('八类文书与模拟院内空白文书的栏目分类一致', () => {
  assert.deepEqual(Core.DOCS.map(doc => doc.title),
    ['入院记录', '首次病程记录', '主治医师首次查房记录', '术前小结', '手术记录', '术后首次病程记录', '日常病程记录', '出院记录']);
  // docs/record-writer-hospital-blank-20261206.md「汇总」：锁定 / 引用 / 书写 / 需核对并复制的必填栏；
  // 此后的调整见 docs/record-writer-fields-20261213.md（入院记录多了引用栏「实验室检查」；
  // 主治医师首次查房记录、日常病程记录各合成一个书写框）。
  const summary = {admission: [4, 4, 9, 8], first: [2, 1, 4, 4], attending: [2, 0, 2, 1], preop: [2, 4, 3, 3],
    operation: [2, 5, 4, 3], postop: [2, 0, 3, 3], daily: [3, 0, 2, 1], discharge: [2, 2, 4, 4]};
  for (const doc of Core.DOCS) {
    const count = kind => doc.fields.filter(field => field.kind === kind).length;
    const core = doc.fields.filter(field => field.kind === 'write' && field.required && field.input !== 'select').length;
    assert.deepEqual([count('lock'), count('ref'), count('write'), core], summary[doc.type], doc.title);
  }
  assert.deepEqual(Core.DOCS.filter(doc => doc.surgery).map(doc => doc.type), ['preop', 'operation', 'postop']);
  // 锁定栏和院内下拉栏不出现在可填写、可复制的栏目里。
  for (const doc of Core.DOCS) {
    const ids = fieldsOf(layout(), doc.type).map(field => field.id);
    assert.ok(doc.fields.filter(field => field.kind === 'lock' || field.input === 'select').every(field => !ids.includes(field.id)), doc.title);
  }
});

test('入院记录：实验室检查单列在辅助检查前，和辅助检查一样是院内引用的可选栏', () => {
  const ids = fieldsOf(layout(), 'admission').map(field => field.id);
  assert.equal(ids.indexOf('labs') + 1, ids.indexOf('aux'));
  const labs = byId(Core.docDef('admission').fields, 'labs');
  assert.equal(labs.name, '实验室检查');
  assert.equal(labs.kind, 'ref');
  assert.equal(labs.required, false);
  assert.equal(labs.packOmit, undefined, '病种包病例也显示');
});

test('不从前一份诊断自动带入的栏没有带入来源', () => {
  const op = Core.docDef('operation').fields;
  assert.equal(byId(op, 'intraDiagnosis').source, undefined);
  assert.equal(byId(Core.docDef('discharge').fields, 'dischargeDiagnosis').source, undefined);
  assert.equal(byId(Core.docDef('discharge').fields, 'admitDiagnosis').source, 'diagnosis');
});

test('栏目状态：待补、待核对、已核对、不适用、院内引用', () => {
  const {state, doc, fields} = filled('admission');
  const complaint = byId(fields, 'complaint');
  const aux = byId(fields, 'aux');
  const vitals = byId(fields, 'vitals');
  assert.equal(Core.fieldStatus(state, doc, complaint), 'missing');
  assert.equal(Core.fieldStatus(state, doc, vitals), 'ref');
  put(state, doc, 'complaint', '虚构主诉甲');
  assert.equal(Core.fieldStatus(state, doc, complaint), 'pending');
  Core.setChecked(state, doc, complaint, true);
  assert.equal(Core.fieldStatus(state, doc, complaint), 'checked');
  put(state, doc, 'complaint', '虚构主诉乙');
  assert.equal(Core.fieldStatus(state, doc, complaint), 'pending', '改正文后回到待核对');
  put(state, doc, 'complaint', '虚构主诉甲');
  assert.equal(Core.fieldStatus(state, doc, complaint), 'checked', '改回原文恢复核对');
  // 必填栏不能标为不适用；有内容的栏也不能。
  assert.equal(Core.setNotApplicable(doc, complaint, true), false);
  assert.equal(Core.setNotApplicable(doc, aux, true), true);
  assert.equal(Core.fieldStatus(state, doc, aux), 'na');
  put(state, doc, 'aux', '虚构结果');
  assert.equal(Core.fieldStatus(state, doc, aux), 'pending', '填写后自动取消不适用');
  assert.equal(Core.setNotApplicable(doc, aux, true), false);
  // 空白栏不能标为已核对。
  Core.setChecked(state, doc, byId(fields, 'hpi'), true);
  assert.equal(Core.fieldStatus(state, doc, byId(fields, 'hpi')), 'missing');
});

test('修改侧别或入院诊断后，只有受影响的栏回到待核对', () => {
  const {state, doc, fields} = filled('admission');
  state.facts.side = '左侧';
  state.facts.diagnosis = '虚构诊断';
  for (const id of ['specialty', 'hpi', 'diagnosis']) {
    put(state, doc, id, '虚构内容' + id);
    Core.setChecked(state, doc, byId(fields, id), true);
  }
  state.facts.side = '右侧';
  assert.equal(Core.fieldStatus(state, doc, byId(fields, 'specialty')), 'pending');
  assert.equal(Core.fieldStatus(state, doc, byId(fields, 'hpi')), 'checked');
  assert.equal(Core.fieldStatus(state, doc, byId(fields, 'diagnosis')), 'checked');
  state.facts.diagnosis = '另一虚构诊断';
  assert.equal(Core.fieldStatus(state, doc, byId(fields, 'diagnosis')), 'pending');
  assert.equal(Core.fieldStatus(state, doc, byId(fields, 'hpi')), 'checked');
});

test('带入入院初步诊断后仍需核对', () => {
  const {state, doc, fields} = filled('first');
  const field = byId(fields, 'diagnosis');
  assert.equal(Core.fillFromCase(state, doc, field), null, '没有诊断时不带入');
  state.facts.diagnosis = '  虚构诊断  ';
  assert.ok(Core.fillFromCase(state, doc, field));
  assert.deepEqual(textOf(doc, 'diagnosis'), ['虚构诊断']);
  put(state, doc, 'diagnosis', '虚构诊断（已改）');
  Core.fillFromCase(state, doc, field);
  assert.deepEqual(textOf(doc, 'diagnosis'), ['虚构诊断（已改）', '虚构诊断'], '已有内容时另起一段，不覆盖');
  assert.equal(Core.fieldStatus(state, doc, field), 'pending');
  assert.equal(Core.fillFromCase(state, doc, byId(fields, 'plan')), null, '没有来源的栏不带入');
});

test('院内栏名、顺序和附加栏：改名重开核对，调顺序保留核对', () => {
  const state = Core.createCase();
  const doc = state.docs[Core.addDoc(state, 'first')];
  let lay = layout();
  put(state, doc, 'plan', '虚构计划');
  put(state, doc, 'features', '虚构特点');
  for (const field of fieldsOf(lay, 'first')) Core.setChecked(state, doc, field, true);
  lay.first.order.reverse();
  lay = Core.normalizeLayout(lay);
  assert.equal(fieldsOf(lay, 'first')[0].id, 'plan');
  assert.equal(Core.fieldStatus(state, doc, byId(fieldsOf(lay, 'first'), 'plan')), 'checked');
  lay.first.names.plan = '诊疗计划（院内）';
  lay = Core.normalizeLayout(lay);
  assert.equal(byId(fieldsOf(lay, 'first'), 'plan').label, '诊疗计划（院内）');
  assert.equal(Core.fieldStatus(state, doc, byId(fieldsOf(lay, 'first'), 'plan')), 'pending');
  assert.equal(Core.fieldStatus(state, doc, byId(fieldsOf(lay, 'first'), 'features')), 'checked');
  lay.first.extras.push({id: 'xabc', name: '  附加栏甲 ', single: true});
  lay = Core.normalizeLayout(lay);
  const extra = byId(fieldsOf(lay, 'first'), 'xabc');
  assert.equal(extra.label, '附加栏甲');
  assert.equal(extra.input, 'single');
  assert.equal(extra.required, false);
  assert.equal(fieldsOf(lay, 'first').at(-1).id, 'xabc');
});

test('已存的栏目顺序里没有的新栏跟在默认顺序的前一栏后面，附加栏仍排在最后', () => {
  // 模拟新增「实验室检查」之前存下的院内顺序：调过顺序、改过栏名、加过附加栏。
  const before = ['hpi', 'complaint', 'past', 'personal', 'marital', 'family', 'vitals', 'exam', 'specialty', 'aux', 'diagnosis', 'xold'];
  const saved = {admission: {order: before, names: {aux: '辅助检查（院内）'}, extras: [{id: 'xold', name: '附加栏甲'}]}};
  const lay = Core.normalizeLayout(saved);
  const order = lay.admission.order;
  assert.deepEqual(order.slice(0, 2), ['hpi', 'complaint'], '保留已存的顺序');
  assert.equal(order[order.indexOf('aux') - 1], 'labs', '新栏排在辅助检查前面');
  assert.equal(order.at(-1), 'xold', '附加栏仍在最后');
  assert.equal(byId(fieldsOf(lay, 'admission'), 'aux').label, '辅助检查（院内）');
  assert.deepEqual(order, Core.normalizeLayout(lay).admission.order, '再次读取顺序不变');
});

test('栏目设置只接受结构字段，丢弃异常值', () => {
  const lay = Core.normalizeLayout({first: {order: ['plan', 'plan', 'nope', 'identity'], names: {plan: 5, features: ' 甲 ', bogus: '乙'},
    extras: [{id: 'bad id', name: 'x'}, {id: 'xok', name: '  '}, {id: 'xgood', name: '丙', text: '不应保存的内容'}]}, unknown: {}});
  assert.equal(lay.first.order[0], 'plan');
  assert.equal(lay.first.order.includes('identity'), false);
  assert.equal(new Set(lay.first.order).size, lay.first.order.length);
  assert.deepEqual(lay.first.names, {features: '甲'});
  assert.deepEqual(lay.first.extras, [{id: 'xgood', name: '丙', single: false}]);
  assert.equal('unknown' in lay, false);
  assert.deepEqual(Object.keys(Core.normalizeLayout('{bad')), Core.DOCS.map(doc => doc.type));
});

test('整份复制：须全部核对，省略不适用和留空的院内引用栏', () => {
  const {state, doc, fields} = filled('operation');
  for (const id of ['intraDiagnosis', 'process', 'blood']) put(state, doc, id, id === 'blood' ? '虚构一\n虚构二' : '虚构' + id);
  put(state, doc, 'name', '虚构手术名称');
  let result = Core.documentText(state, doc, fields);
  assert.equal(result.text, '');
  assert.deepEqual(result.blocked.map(item => item.id), ['intraDiagnosis', 'name', 'process', 'blood', 'specimen']);
  assert.deepEqual(Core.checkAll(state, doc, fields).map(item => item.id), ['specimen'], '可选空白栏须标为不适用');
  Core.setNotApplicable(doc, byId(fields, 'specimen'), true);
  assert.deepEqual(Core.checkAll(state, doc, fields), []);
  result = Core.documentText(state, doc, fields);
  assert.deepEqual(result.blocked, []);
  assert.equal(result.text, '术中诊断：虚构intraDiagnosis\n\n手术名称：\n虚构手术名称\n\n手术经过、术中所见及处理：\n虚构process\n\n出血量、输血、引流：虚构一；虚构二');
  assert.equal(Core.fieldText(byId(fields, 'blood'), '  甲 \n\n 乙  '), '甲；乙');
  assert.equal(Core.fieldText(byId(fields, 'process'), '\n甲  \n乙\n'), '甲\n乙');
});

test('主治医师首次查房记录、日常病程记录各是一个书写框：整份复制不带栏名，各段逐行拼接、文字不变', () => {
  for (const type of ['attending', 'daily']) {
    const {state, lay, doc, fields} = filled(type);
    assert.deepEqual(fields.map(field => field.id), ['record'], type);
    put(state, doc, 'record', '虚构病情。');
    Core.addSegment(state, doc, 'record', {text: '虚构意见。\n虚构计划。'});
    Core.setChecked(state, doc, fields[0], true);
    assert.equal(Core.documentText(state, doc, fields).text, '虚构病情。\n虚构意见。\n虚构计划。', type);
    assert.equal(Core.documentText(state, doc, fields, {labelBreak: false, gap: 'line'}).text, '虚构病情。\n虚构意见。\n虚构计划。', type);
    // 院内加了附加栏就不止一个框，照常带栏名。
    lay[type].extras.push({id: 'xnote', name: '附加栏甲', single: true});
    const more = fieldsOf(Core.normalizeLayout(lay), type);
    Core.setNotApplicable(doc, byId(more, 'xnote'), true);
    assert.equal(Core.documentText(state, doc, more).text, byId(more, 'record').label + '：\n虚构病情。\n虚构意见。\n虚构计划。', type);
  }
});

test('文书可加可减：按诊疗方式默认配装，非手术收起手术文书但保留草稿', () => {
  const state = Core.createCase();
  Core.defaultLoadout(state);
  assert.deepEqual(Core.docList(state), ['admission', 'first', 'attending', 'preop', 'operation', 'postop', 'discharge']);
  put(state, state.docs.operation, 'process', '虚构经过');
  Core.addPostopDays(state);
  const plain = Core.addDoc(state, 'daily');
  assert.deepEqual(Core.docList(state), ['admission', 'first', 'attending', 'preop', 'operation', 'postop', 'daily-1', 'daily-2', 'daily-3', plain, 'discharge']);
  state.facts.treatmentKind = 'medical';
  assert.deepEqual(Core.docList(state), ['admission', 'first', 'attending', plain, 'discharge']);
  assert.deepEqual(Core.hiddenDocs(state), ['preop', 'operation', 'postop', 'daily-1', 'daily-2', 'daily-3']);
  assert.deepEqual(Core.addableTypes(state), ['daily'], '非手术主体不能加手术文书');
  state.facts.treatmentKind = 'surgery';
  assert.deepEqual(textOf(state.docs.operation, 'process'), ['虚构经过']);
  assert.equal(Core.addPostopDays(state).added.length, 0, '不重复添加术后病程');
  Core.removeDoc(state, 'daily-2');
  assert.equal(Core.addPostopDays(state).added.length, 1);
  Core.removeDoc(state, 'attending');
  assert.deepEqual(Core.addableTypes(state), ['attending', 'daily']);
  assert.equal(Core.addDoc(state, 'attending'), 'attending');
  assert.equal(Core.addDoc(state, 'attending'), 'attending', '非重复文书只装一份');
  assert.throws(() => Core.addDoc(state, 'unknown'));
  // 非手术主体也能直接建默认配装。
  const medical = Core.createCase();
  medical.facts.treatmentKind = 'medical';
  Core.defaultLoadout(medical);
  assert.deepEqual(Core.docList(medical), ['admission', 'first', 'attending', 'discharge']);
});

test('一个槽可以装多段：逐段核对，整栏汇总，按顺序拼成一个输入框的内容', () => {
  const {state, doc, fields} = filled('first');
  const plan = byId(fields, 'plan');
  const a = Core.addSegment(state, doc, 'plan', {text: '虚构计划甲'});
  const b = Core.addSegment(state, doc, 'plan', {text: '虚构计划乙'});
  Core.addSegment(state, doc, 'plan');
  assert.equal(Core.fieldStatus(state, doc, plan), 'pending');
  Core.setSegmentChecked(state, doc, plan, a.id, true);
  assert.equal(Core.segmentStatus(state, plan, a), 'checked');
  assert.equal(Core.fieldStatus(state, doc, plan), 'pending', '还有一段未核对');
  Core.setSegmentChecked(state, doc, plan, b.id, true);
  assert.equal(Core.fieldStatus(state, doc, plan), 'checked', '空白段落不影响汇总');
  assert.equal(Core.slotText(doc, plan), '虚构计划甲\n虚构计划乙');
  assert.equal(Core.moveSegment(doc, 'plan', b.id, -1), true);
  assert.equal(Core.moveSegment(doc, 'plan', b.id, -1), false);
  assert.equal(Core.slotText(doc, plan), '虚构计划乙\n虚构计划甲');
  assert.equal(Core.fieldStatus(state, doc, plan), 'checked', '调整段落顺序保留核对');
  Core.setSegmentText(doc, 'plan', a.id, '虚构计划甲（改）');
  assert.equal(Core.fieldStatus(state, doc, plan), 'pending');
  Core.removeSegment(doc, 'plan', a.id);
  assert.equal(Core.fieldStatus(state, doc, plan), 'checked');
  // 单行栏的多段用「；」相连。
  const complaint = Core.layoutFields(layout(), 'admission').find(field => field.id === 'complaint');
  const admission = state.docs[Core.addDoc(state, 'admission')];
  Core.addSegment(state, admission, 'complaint', {text: '虚构一'});
  Core.addSegment(state, admission, 'complaint', {text: '虚构二\n'});
  assert.equal(Core.slotText(admission, complaint), '虚构一；虚构二');
});

test('北京时间解析与显示不受设备时区影响', () => {
  assert.equal(at('2026-12-06T08:30'), Date.UTC(2026, 11, 6, 0, 30));
  assert.equal(at('2026-02-30T08:30'), null);
  assert.equal(at('2026-12-06 08:30'), null);
  assert.equal(at(''), null);
  assert.equal(Core.formatTime(Date.UTC(2026, 11, 5, 16, 5)), '12月6日 00:05');
});

test('时限：入院、首程、主治查房、术前、手术、术后首程、出院', () => {
  const state = Core.createCase();
  const now = at('2026-12-06T09:00');
  assert.deepEqual(Core.deadline(state, 'admission', now), {level: 'awaiting', label: '待补入院时间'});
  state.facts.admitAt = '2026-12-06T08:00';
  assert.equal(Core.deadline(state, 'first', now).due, at('2026-12-06T16:00'));
  assert.equal(Core.deadline(state, 'admission', now).due, at('2026-12-07T08:00'));
  assert.equal(Core.deadline(state, 'attending', now).due, at('2026-12-08T08:00'));
  assert.equal(Core.deadline(state, 'first', at('2026-12-06T14:30')).level, 'soon');
  assert.equal(Core.deadline(state, 'first', at('2026-12-06T16:01')).level, 'overdue');
  state.docs[Core.addDoc(state, 'first')].done = true;
  assert.equal(Core.deadline(state, 'first', at('2026-12-06T16:01')).level, 'done');
  assert.match(Core.deadline(state, 'preop', now).label, /拟手术时间/);
  state.facts.plannedAt = '2026-12-07T09:00';
  assert.equal(Core.deadline(state, 'preop', now).due, at('2026-12-07T09:00'));
  state.facts.surgeryEndAt = '2026-12-07T23:30';
  assert.equal(Core.deadline(state, 'operation', now).due, at('2026-12-08T23:30'));
  assert.equal(Core.deadline(state, 'postop', now).due, at('2026-12-07T23:30'));
  assert.match(Core.deadline(state, 'postop', now).label, /即时/);
  state.facts.dischargeAt = '2026-12-15T10:00';
  assert.equal(Core.deadline(state, 'discharge', now).due, at('2026-12-16T10:00'));
});

test('术后连续 3 天病程按日历日截止，跨午夜结束的手术按结束当天计算', () => {
  const state = Core.createCase();
  const {added, needsTime} = Core.addPostopDays(state);
  assert.equal(added.length, 3);
  assert.equal(needsTime, true);
  assert.deepEqual(Core.deadline(state, added[0], 0), {level: 'awaiting', label: '待补手术结束时间'});
  state.facts.surgeryEndAt = '2026-12-07T00:20';
  assert.deepEqual(added.map(key => state.docs[key].postDay), [1, 2, 3]);
  assert.deepEqual(added.map(key => Core.deadline(state, key, 0).due), [at('2026-12-08T23:59'), at('2026-12-09T23:59'), at('2026-12-10T23:59')]);
  assert.match(Core.deadline(state, added[2], 0).label, /术后第 3 天内/);
});

test('同一次住院第二次手术：另装术前小结、手术记录、术后首程和术后病程，排在出院记录前，时限按第二次手术时间', () => {
  const state = Core.createCase();
  Core.defaultLoadout(state);
  const first = Core.addPostopDays(state).added;
  assert.equal(Core.hasSecondSurgery(state), false);
  assert.deepEqual(Core.addSecondSurgery(state), ['preop2', 'operation2', 'postop2']);
  assert.deepEqual(Core.addSecondSurgery(state), ['preop2', 'operation2', 'postop2'], '不重复添加');
  assert.equal(Core.hasSecondSurgery(state), true);
  assert.deepEqual(Core.SECOND.map(type => [state.docs[type + '2'].type, state.docs[type + '2'].stage]), [['preop', 2], ['operation', 2], ['postop', 2]],
    '类型不变，栏目与第一次手术共用');
  const {added, needsTime} = Core.addPostopDays(state, 2);
  assert.equal(added.length, 3);
  assert.equal(needsTime, true);
  assert.deepEqual(added.map(key => [state.docs[key].postDay, state.docs[key].stage]), [[1, 2], [2, 2], [3, 2]]);
  assert.equal(Core.addPostopDays(state, 2).added.length, 0, '不重复添加第二次手术后病程');
  assert.equal(Core.addPostopDays(state).added.length, 0, '第一次手术后病程按自己的天数判断');
  assert.deepEqual(Core.docList(state), ['admission', 'first', 'attending', 'preop', 'operation', 'postop', ...first, 'preop2', 'operation2', 'postop2', ...added, 'discharge']);
  assert.throws(() => Core.addDoc(state, 'admission', {stage: 2}), /第二次手术只有/);
  assert.throws(() => Core.addDoc(state, 'daily', {stage: 2}), /第二次手术只有/, '第二次手术后病程须写术后第几天');

  const now = at('2026-12-10T09:00');
  assert.deepEqual(Core.deadline(state, 'preop2', now), {level: 'awaiting', label: '待补第二次手术开始或拟手术时间'});
  assert.deepEqual(Core.deadline(state, 'operation2', now), {level: 'awaiting', label: '待补第二次手术结束时间'});
  assert.deepEqual(Core.deadline(Core.createCase(), 'postop2', now), {level: 'awaiting', label: '待补第二次手术结束时间'}, '未装的文书也按第二次手术提示');
  assert.deepEqual(Core.deadline(state, added[0], now), {level: 'awaiting', label: '待补第二次手术结束时间'});
  Object.assign(state.facts, {surgeryStartAt: '2026-12-07T09:10', surgeryEndAt: '2026-12-07T10:30', secondPlannedAt: '2026-12-17T09:00'});
  assert.equal(Core.deadline(state, 'preop', now).due, at('2026-12-07T09:10'));
  assert.equal(Core.deadline(state, 'preop2', now).due, at('2026-12-17T09:00'));
  Object.assign(state.facts, {secondStartAt: '2026-12-17T09:30', secondEndAt: '2026-12-17T12:00'});
  assert.equal(Core.deadline(state, 'preop2', now).due, at('2026-12-17T09:30'));
  assert.equal(Core.deadline(state, 'operation2', now).due, at('2026-12-18T12:00'));
  assert.equal(Core.deadline(state, 'postop2', now).due, at('2026-12-17T12:00'));
  assert.equal(Core.deadline(state, 'operation', now).due, at('2026-12-08T10:30'), '第一次手术的时限不变');
  assert.deepEqual(first.map(key => Core.deadline(state, key, now).due), [at('2026-12-08T23:59'), at('2026-12-09T23:59'), at('2026-12-10T23:59')]);
  assert.deepEqual(added.map(key => Core.deadline(state, key, now).due), [at('2026-12-18T23:59'), at('2026-12-19T23:59'), at('2026-12-20T23:59')]);
  assert.match(Core.deadline(state, added[0], now).label, /^第二次手术后第 1 天内/);

  // 非手术主体收起两次手术的文书；去掉第二次手术的全部文书后不再算有第二次手术。
  state.facts.treatmentKind = 'medical';
  assert.deepEqual(Core.docList(state), ['admission', 'first', 'attending', 'discharge']);
  assert.deepEqual(Core.hiddenDocs(state), ['preop', 'operation', 'postop', ...first, 'preop2', 'operation2', 'postop2', ...added]);
  state.facts.treatmentKind = 'surgery';
  for (const key of ['preop2', 'operation2', 'postop2', ...added]) Core.removeDoc(state, key);
  assert.equal(Core.hasSecondSurgery(state), false);
});

test('下一份日常病程按病情等级计算，出院前不再提示', () => {
  const state = Core.createCase();
  assert.equal(Core.nextDaily(state, 0).level, 'awaiting');
  state.facts.admitAt = '2026-12-06T08:00';
  assert.equal(Core.nextDaily(state, 0).due, at('2026-12-09T08:00'));
  state.facts.severity = 'serious';
  assert.equal(Core.nextDaily(state, 0).due, at('2026-12-08T08:00'));
  state.facts.severity = 'critical';
  const key = Core.addDoc(state, 'daily', {recordAt: '2026-12-07T10:00'});
  Core.addDoc(state, 'daily', {recordAt: ''});
  assert.equal(Core.nextDaily(state, 0).due, at('2026-12-08T10:00'));
  assert.match(Core.nextDaily(state, 0).label, /病危至少每 1 天 1 次/);
  assert.match(Core.deadline(state, key, 0).label, /记录于 12月7日 10:00/);
  state.facts.dischargeAt = '2026-12-08T09:00';
  assert.equal(Core.nextDaily(state, 0).label, '出院前不再需要');
});

test('进度只统计需要处理的栏', () => {
  const {state, doc, fields} = filled('first');
  assert.deepEqual(Core.progress(state, doc, fields), {done: 0, total: 4}, '留空的院内引用栏不计入');
  put(state, doc, 'diagnosis', '虚构诊断');
  put(state, doc, 'plan', '虚构计划');
  Core.setChecked(state, doc, byId(fields, 'plan'), true);
  assert.deepEqual(Core.progress(state, doc, fields), {done: 1, total: 5});
});

test('按病种包生成的病例：与主诊断无关的五栏和生命体征栏留空时不显示、不计入进度，写了内容的照常显示', () => {
  const {state, lay, doc, fields} = filled('admission');
  const ids = list => list.map(field => field.id);
  assert.deepEqual(ids(Core.shownFields(state, doc, fields)), ids(fields), '不用病种包时全部显示');
  assert.deepEqual(Core.progress(state, doc, fields), {done: 0, total: 8});
  state.pack = {id: 'pack-guke-fictional'};
  const shown = Core.shownFields(state, doc, fields);
  // 生命体征院内引用护理入院评估，病种包不写，也不显示（负责人 2026-12-13）。
  assert.deepEqual(ids(fields).filter(id => !ids(shown).includes(id)), ['past', 'personal', 'marital', 'family', 'vitals', 'exam']);
  assert.deepEqual(Core.progress(state, doc, shown), {done: 0, total: 3}, '只剩主诉、现病史、专科情况要处理');
  put(state, doc, 'past', '虚构既往史');
  assert.ok(ids(Core.shownFields(state, doc, fields)).includes('past'), '已经写了内容的栏照常显示，复制时不漏');
  const daily = state.docs[Core.addDoc(state, 'daily')];
  const dailyFields = fieldsOf(lay, 'daily');
  assert.deepEqual(ids(Core.shownFields(state, daily, dailyFields)), ids(dailyFields), '日常病程的查体不受影响');
});

test('页面只在内存中保存病例，持久化仅限栏目设置、复制格式、界面偏好和我的默认选项', () => {
  const page = read('js/writer.js');
  assert.doesNotMatch(page, /sessionStorage/);
  assert.deepEqual([...page.matchAll(/localStorage\.(\w+)\(([^,)]+)/g)].map(match => match[1] + ' ' + match[2]),
    ['getItem LAYOUT_KEY', 'setItem LAYOUT_KEY', 'getItem FORMAT_KEY', 'setItem FORMAT_KEY', 'getItem MINE_KEY', 'setItem MINE_KEY', 'getItem UI_KEY', 'setItem UI_KEY']);
  // 复制格式只存经 normalizeFormat 过滤的几个开关。
  assert.match(page, /localStorage\.setItem\(FORMAT_KEY, JSON\.stringify\(format\)\)/);
  assert.match(page, /format = Core\.normalizeFormat\(\{labels:/);
  // 我的默认只存病种包选项文字：唯一来源是 Packs.myChoices，读取时只保留字符串。
  assert.match(page, /localStorage\.setItem\(MINE_KEY, JSON\.stringify\(mine\)\)/);
  assert.deepEqual([...page.matchAll(/mine\[[^\]]+\] = ([^;]+);/g)].map(match => match[1]), ['choices']);
  assert.match(page, /const choices = Packs\.myChoices\(state\);/);
  assert.match(page, /localStorage\.setItem\(UI_KEY, JSON\.stringify\(\{advanced: event\.target\.checked\}\)\)/, '界面偏好只存是否高级编辑');
  assert.match(page, /localStorage\.setItem\(LAYOUT_KEY, JSON\.stringify\(layout\)\)/);
  assert.deepEqual([...page.matchAll(/fetch\('([^']+)'/g)].map(match => match[1]), ['/api/session']);
  assert.doesNotMatch(page, /console\./);
  assert.doesNotMatch(page, /new Error\([^)]*(text|value|label)/);
  const html = read('writer.html');
  assert.doesNotMatch(html, /name="(name|patientName|mrn|hospitalNumber)"/, '不设姓名、住院号输入框');
});

test('首页和临床工作台都有病历书写台入口', () => {
  assert.match(read('workstation-sections.html'), /<a class="ws-button ws-button-primary" href="\/writer">病历书写台<\/a>/);
  assert.match(read('workstation-sections.html'), /<a class="ws-row" href="\/writer"><span><strong>病历书写台<\/strong>/);
  assert.match(read('index.html'), /<a class="ws-button ws-button-primary" href="\/writer">[\s\S]*?病历书写台<\/a>/);
});

test('复制格式：默认与原输出一致；可去栏名、紧接栏名、只换行、改序号、合并为一段', () => {
  const state = Core.createCase();
  const doc = {type: 'first', slots: {
    a: {segments: [{id: 'a1', text: '虚构甲', checkedSig: ''}]},
    b: {segments: [{id: 'b1', text: '1. 虚构计划。\n2. 虚构计划1.5天', checkedSig: ''}]}
  }};
  const fields = [{id: 'a', label: '栏甲', input: 'single'}, {id: 'b', label: '栏乙', input: 'multi'}];
  const plain = Core.normalizeFormat(null);
  assert.deepEqual(plain, Core.FORMAT_DEFAULT);
  assert.deepEqual(Core.normalizeFormat({labels: 'yes', gap: 'x', numbering: 'dun', evil: 1}), {...Core.FORMAT_DEFAULT, numbering: 'dun'}, '只接受白名单取值');
  assert.equal(Core.slotText(doc, fields[1]), '1. 虚构计划。\n2. 虚构计划1.5天', '不给格式时逐字不变');
  assert.equal(Core.slotText(doc, fields[1], {numbering: 'dun'}), '1、虚构计划。\n2、虚构计划1.5天');
  assert.equal(Core.slotText(doc, fields[1], {numbering: 'paren'}), '（1）虚构计划。\n（2）虚构计划1.5天', '小数不当序号');
  assert.equal(Core.slotText(doc, fields[1], {merge: true}), '1. 虚构计划。2. 虚构计划1.5天', '句末有标点直接相接');
  const multi = {slots: {c: {segments: [{text: '虚构一\n虚构二'}]}}};
  assert.equal(Core.slotText(multi, {id: 'c', input: 'multi'}, {merge: true}), '虚构一；虚构二');
  for (const field of fields) Core.setChecked(state, doc, field, true);
  const text = format => Core.documentText(state, doc, fields, format).text;
  assert.equal(text(), '栏甲：虚构甲\n\n栏乙：\n1. 虚构计划。\n2. 虚构计划1.5天');
  assert.equal(text({labels: false, gap: 'line'}), '虚构甲\n1. 虚构计划。\n2. 虚构计划1.5天');
  assert.equal(text({labelBreak: false}), '栏甲：虚构甲\n\n栏乙：1. 虚构计划。\n2. 虚构计划1.5天');
});

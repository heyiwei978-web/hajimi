import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import '../js/writer-core.js';
import '../js/writer-values.js';

// 病历书写台阶段二 2-1：数值归属与插入文字（docs/record-writer-phase2-plan-20261206.md 第四节）。全部为虚构数值。
const Core = globalThis.HajimiWriterCore;
const Values = globalThis.HajimiWriterValues;
const labsSource = fs.readFileSync(new URL('../js/labs-data.js', import.meta.url), 'utf8');
const sandbox = {};
new Function('window', labsSource)(sandbox);
const items = Values.catalog(sandbox.HAJIMI_LABS);
const at = Core.parseTime;
const ids = list => list.map(record => record.item + '@' + record.at.slice(5).replace('T', ' '));

function surgeryCase() {
  const state = Core.createCase();
  Object.assign(state.facts, {admitAt: '2026-12-06T08:00', plannedAt: '2026-12-08T09:00', surgeryStartAt: '2026-12-08T09:30',
    surgeryEndAt: '2026-12-08T23:30', dischargeAt: '2026-12-14T10:00'});
  return state;
}
const add = (state, item, time, extra = {}) => Values.createValue(state, {item, value: '1', unit: extra.unit ?? 'g/L', at: time,
  itemId: extra.itemId || '', source: extra.source, flag: extra.flag, period: extra.period});

test('项目字典：内置体征与出入量，检验只取名称与单位，不带参考范围', () => {
  assert.deepEqual(Values.VITALS.map(item => item.name), ['体温', '脉搏', '呼吸', '血压', '血氧饱和度', '疼痛评分']);
  const labs = items.filter(item => item.kind === 'lab');
  assert.equal(labs.length, 52);
  assert.equal(new Set(items.map(item => item.id)).size, items.length);
  for (const item of items) assert.deepEqual(Object.keys(item).filter(key => /range|critical|high|low|points/.test(key)), [], item.name);
  assert.ok(labs.some(item => item.name === '血红蛋白' && item.unit === 'g/L'));
});

test('数值校验与单位提示不做换算', () => {
  const hgb = items.find(item => item.name === '血红蛋白');
  const inr = items.find(item => /国际标准化比值/.test(item.name));
  assert.deepEqual(Values.problems({item: '', value: '', unit: ''}), ['项目', '数值', '单位']);
  assert.deepEqual(Values.problems({item: inr.name, itemId: inr.id, value: '1.1', unit: ''}, items), []);
  assert.deepEqual(Values.problems({item: '甲', value: '1', unit: 'g/L', at: '2026-13-01T00:00'}), ['测量时刻格式']);
  assert.deepEqual(Values.problems({item: '甲', value: '1', unit: 'g/L', at: ''}), [], '测量时刻可以待补');
  assert.equal(Values.unitDiffers({itemId: hgb.id, unit: 'g/L'}, items), false);
  assert.equal(Values.unitDiffers({itemId: hgb.id, unit: 'g/dL'}, items), true);
  assert.equal(Values.unitDiffers({itemId: '', unit: '任意'}, items), false, '自定义项目不提示');
});

test('入院记录：生命体征取 24 小时内每项最早一次；实验室检查含院外结果、止于手术开始；出入量列在辅助检查', () => {
  const state = surgeryCase();
  const t1 = add(state, '体温', '2026-12-06T08:10', {itemId: 'vital:temp', unit: '℃'});
  add(state, '体温', '2026-12-06T14:00', {itemId: 'vital:temp', unit: '℃'});
  add(state, '体温', '2026-12-07T08:01', {itemId: 'vital:temp', unit: '℃'});
  add(state, '体温', '2026-12-06T07:59', {itemId: 'vital:temp', unit: '℃'});
  const outside = add(state, '血红蛋白', '2026-12-01T10:00', {source: 'outside'});
  const hb = add(state, '血红蛋白', '2026-12-06T09:00');
  add(state, '血红蛋白', '2026-12-07T08:01');
  const vitals = Values.candidates(state, 'admission', 'vitals', items);
  assert.deepEqual(vitals.inside, [t1]);
  assert.equal(vitals.others.length, 6);
  assert.deepEqual(Values.candidates(state, 'admission', 'labs', items).inside, [outside, hb], '体征不进入实验室检查');
  const drain = add(state, '引流量', '2026-12-06T10:00', {itemId: 'output:drain', unit: 'mL', period: '过去 24 小时'});
  assert.deepEqual(Values.candidates(state, 'admission', 'aux', items).inside, [drain], '检验不进入辅助检查，出入量照旧列在辅助检查');
  assert.deepEqual(Values.candidates(state, 'admission', 'labs', items).inside, [outside, hb], '出入量不进入实验室检查');
  // 手术开始早于入院后 24 小时，则实验室检查止于手术开始前。
  state.facts.surgeryStartAt = '2026-12-06T12:00';
  add(state, '钾', '2026-12-06T11:59', {unit: 'mmol/L'});
  add(state, '钾', '2026-12-06T12:00', {unit: 'mmol/L'});
  assert.deepEqual(ids(Values.candidates(state, 'admission', 'labs', items).inside), ['血红蛋白@12-01 10:00', '血红蛋白@12-06 09:00', '钾@12-06 11:59']);
});

test('首次病程 8 小时、主治查房 48 小时，均取最近一次且不越过手术开始', () => {
  const state = surgeryCase();
  add(state, '钾', '2026-12-06T09:00');
  add(state, '钾', '2026-12-06T16:00');
  add(state, '钾', '2026-12-06T16:01');
  add(state, '钾', '2026-12-08T08:00');
  add(state, '钠', '2026-12-05T08:00', {source: 'outside'});
  assert.deepEqual(ids(Values.candidates(state, 'first', 'features', items).inside), ['钠@12-05 08:00', '钾@12-06 16:00']);
  assert.deepEqual(ids(Values.candidates(state, 'attending', 'record', items).inside), ['钾@12-08 08:00'], '主治查房不列院外结果');
  state.facts.surgeryStartAt = '2026-12-07T10:00';
  assert.deepEqual(ids(Values.candidates(state, 'attending', 'record', items).inside), ['钾@12-06 16:01']);
});

test('术前小结以实际手术开始划界，未填时按拟手术时间并说明', () => {
  const state = surgeryCase();
  add(state, '血红蛋白', '2026-12-08T09:29');
  add(state, '血红蛋白', '2026-12-08T09:30');
  let result = Values.candidates(state, 'preop', 'summary', items);
  assert.deepEqual(ids(result.inside), ['血红蛋白@12-08 09:29']);
  assert.doesNotMatch(result.slot.label, /拟手术/);
  state.facts.surgeryStartAt = '';
  result = Values.candidates(state, 'preop', 'summary', items);
  assert.deepEqual(ids(result.inside), []);
  assert.match(result.slot.label, /按拟手术时间划分/);
  state.facts.plannedAt = '';
  assert.deepEqual(Values.candidates(state, 'preop', 'summary', items).slot, {awaiting: '手术开始或拟手术时间'});
  assert.equal(Core.deadline(state, 'preop', 0).label, '待补手术开始或拟手术时间');
  state.facts.surgeryStartAt = '2026-12-08T10:00';
  assert.equal(Core.deadline(state, 'preop', 0).due, at('2026-12-08T10:00'), '术前小结截止于实际手术开始');
});

test('术后首程与术后第 1–3 天：按日历日截止，23:59 与次日 00:00 分属两天', () => {
  const state = surgeryCase();
  const [d1, d2, d3] = Core.addPostopDays(state).added;
  add(state, '血红蛋白', '2026-12-08T23:29');
  add(state, '血红蛋白', '2026-12-08T23:30');
  add(state, '血红蛋白', '2026-12-08T23:59');
  add(state, '血红蛋白', '2026-12-09T00:00');
  add(state, '血红蛋白', '2026-12-09T23:59');
  add(state, '血红蛋白', '2026-12-10T00:00');
  add(state, '血红蛋白', '2026-12-11T12:00');
  add(state, '血红蛋白', '2026-12-12T00:00');
  assert.deepEqual(ids(Values.candidates(state, 'postop', 'management', items).inside), ['血红蛋白@12-08 23:30', '血红蛋白@12-08 23:59']);
  assert.deepEqual(ids(Values.candidates(state, d1, 'record', items).inside), ['血红蛋白@12-09 00:00', '血红蛋白@12-09 23:59']);
  assert.deepEqual(ids(Values.candidates(state, d2, 'record', items).inside), ['血红蛋白@12-10 00:00']);
  assert.deepEqual(ids(Values.candidates(state, d3, 'record', items).inside), ['血红蛋白@12-11 12:00']);
  state.facts.surgeryEndAt = '';
  assert.deepEqual(Values.candidates(state, d1, 'record', items).slot, {awaiting: '手术结束时间'});
});

test('日常病程取记录时间当日且不晚于记录时间；出院取前 24 小时每项最近一次', () => {
  const state = surgeryCase();
  const plain = Core.addDoc(state, 'daily');
  assert.deepEqual(Values.candidates(state, plain, 'record', items).slot, {awaiting: '本份记录时间'});
  state.docs[plain].recordAt = '2026-12-12T09:00';
  add(state, '钾', '2026-12-11T23:59');
  add(state, '钾', '2026-12-12T00:00');
  add(state, '钾', '2026-12-12T09:01');
  assert.deepEqual(ids(Values.candidates(state, plain, 'record', items).inside), ['钾@12-12 00:00']);
  add(state, '钠', '2026-12-13T09:59');
  add(state, '钠', '2026-12-13T10:00');
  add(state, '钠', '2026-12-14T10:00');
  add(state, '钠', '2026-12-14T10:01');
  assert.deepEqual(ids(Values.candidates(state, 'discharge', 'status', items).inside), ['钠@12-14 10:00']);
});

test('只有规划中的栏目可插入数值，没有测量时刻的数值不参与', () => {
  const state = surgeryCase();
  add(state, '钾', '');
  const result = Values.candidates(state, 'admission', 'aux', items);
  assert.equal(result.untimed, 1);
  assert.deepEqual(result.inside, []);
  assert.equal(Values.candidates(state, 'operation', 'process', items), null, '手术记录不插入数值');
  assert.equal(Values.candidates(state, 'discharge', 'course', items), null, '诊疗经过不插入数值');
  assert.equal(Values.candidates(state, 'admission', 'hpi', items), null);
  // 非手术住院没有术前术后分界。
  state.facts.treatmentKind = 'medical';
  add(state, '钾', '2026-12-06T20:00');
  assert.deepEqual(ids(Values.candidates(state, 'attending', 'record', items).inside), ['钾@12-06 20:00']);
});

test('插入文字逐行带日期时刻，照抄化验单标记，注明院外与统计时段', () => {
  const state = surgeryCase();
  const records = [
    Values.createValue(state, {item: '体温', value: '37.6', unit: '℃', at: '2026-12-07T08:00'}),
    Values.createValue(state, {item: '血红蛋白', value: '98', unit: 'g/L', at: '2026-12-07T06:00', flag: '↓'}),
    Values.createValue(state, {item: '白细胞计数', value: '11.2', unit: '×10⁹/L', at: '2026-12-07T06:00', flag: '↑'}),
    Values.createValue(state, {item: '引流量', value: '120', unit: 'mL', at: '2026-12-07T08:00', period: '过去 24 小时'}),
    Values.createValue(state, {item: '肌酐', value: '70', unit: 'μmol/L', at: '2026-12-01T10:00', source: 'outside', flag: '异常'})
  ];
  assert.equal(Values.insertText(records), [
    '院外 12月1日 10:00 肌酐 70 μmol/L',
    '12月7日 06:00 血红蛋白 98 g/L（化验单标↓），白细胞计数 11.2 ×10⁹/L（化验单标↑）',
    '12月7日 08:00 体温 37.6 ℃，引流量 120 mL（过去 24 小时）'
  ].join('\n'));
});

test('引用的数值被修改或删除后，该栏回到待核对；重新核对后不再提示', () => {
  const state = surgeryCase();
  const doc = state.docs[Core.addDoc(state, 'admission')];
  const field = Core.layoutFields(Core.normalizeLayout(null), 'admission').find(item => item.id === 'aux');
  const a = add(state, '血红蛋白', '2026-12-06T09:00');
  const b = add(state, '钾', '2026-12-06T09:00', {unit: 'mmol/L'});
  const segment = Core.addSegment(state, doc, 'aux', {text: Values.insertText([a, b])});
  Core.addRefs(state, doc, 'aux', segment.id, [a.id, b.id]);
  Core.setChecked(state, doc, field, true);
  assert.equal(Core.fieldStatus(state, doc, field), 'checked');
  add(state, '钠', '2026-12-06T09:00');
  assert.equal(Core.fieldStatus(state, doc, field), 'checked', '新增其他数值不影响');
  Values.updateValue(state, a.id, {value: '97'});
  assert.equal(Core.fieldStatus(state, doc, field), 'pending');
  assert.deepEqual(Core.staleRefs(state, doc, 'aux', segment.id), [a.id]);
  Values.removeValue(state, b.id);
  assert.deepEqual(Core.staleRefs(state, doc, 'aux', segment.id), [a.id, b.id]);
  Core.setChecked(state, doc, field, true);
  assert.equal(Core.fieldStatus(state, doc, field), 'checked');
  assert.deepEqual(Core.staleRefs(state, doc, 'aux', segment.id), []);
  Values.updateValue(state, a.id, {flag: '↑'});
  assert.equal(Core.fieldStatus(state, doc, field), 'pending');
  Core.setSegmentText(doc, 'aux', segment.id, '');
  assert.deepEqual(Core.staleRefs(state, doc, 'aux', segment.id), [], '清空正文同时清除引用');
});

test('第二次手术的术前小结、术后首程和术后病程按第二次手术的时间取值', () => {
  const state = surgeryCase();
  Object.assign(state.facts, {secondPlannedAt: '2026-12-11T09:00', secondStartAt: '2026-12-11T09:30', secondEndAt: '2026-12-11T11:00'});
  const [preop2, , postop2] = Core.addSecondSurgery(state);
  const [day1] = Core.addPostopDays(state, 2).added;
  add(state, '血红蛋白', '2026-12-08T09:29');
  add(state, '血红蛋白', '2026-12-10T08:00');
  add(state, '血红蛋白', '2026-12-11T09:29');
  add(state, '血红蛋白', '2026-12-11T11:00');
  add(state, '血红蛋白', '2026-12-12T07:00');
  const preop = Values.candidates(state, preop2, 'summary', items);
  assert.deepEqual(ids(preop.inside), ['血红蛋白@12-11 09:29']);
  assert.equal(preop.slot.label, '入院后至第二次手术开始前，每项最近一次');
  assert.deepEqual(ids(Values.candidates(state, postop2, 'management', items).inside), ['血红蛋白@12-11 11:00']);
  assert.deepEqual(ids(Values.candidates(state, day1, 'record', items).inside), ['血红蛋白@12-12 07:00']);
  assert.deepEqual(ids(Values.candidates(state, 'preop', 'summary', items).inside), ['血红蛋白@12-08 09:29'], '第一次手术的文书不变');
  state.facts.secondEndAt = '';
  assert.deepEqual(Values.candidates(state, postop2, 'management', items).slot, {awaiting: '第二次手术结束时间'});
});

test('时间轴按日分组并标出入院、术前、手术当日、术后第 N 天和出院', () => {
  const state = surgeryCase();
  add(state, '钾', '2026-12-06T09:00');
  add(state, '钾', '2026-12-07T09:00');
  add(state, '钾', '2026-12-08T22:00');
  add(state, '钾', '2026-12-10T07:00');
  add(state, '钾', '2026-12-14T07:00');
  add(state, '钾', '');
  const {days, untimed} = Values.timeline(state);
  assert.deepEqual(days.map(day => day.day + ' ' + day.tags.join('/')), [
    '12月6日 入院当日/术前', '12月7日 术前', '12月8日 手术当日', '12月10日 术后第 2 天', '12月14日 术后第 6 天/出院当日']);
  assert.equal(untimed.length, 1);
});

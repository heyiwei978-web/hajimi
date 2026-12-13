import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

// 书写台配件库（改版 M2，docs/writer-module-authoring.md）。全部使用虚构输入。
const logged = [];
const original = console.error;
console.error = (...args) => logged.push(args);
await import('../js/writer-core.js');
await import('../js/writer-modules.js');
const pageModules = fs.readdirSync(new URL('../js/', import.meta.url)).filter(file => /^writer-modules-.+\.js$/.test(file)).sort();
for (const file of pageModules) await import('../js/' + file);
console.error = original;
const Core = globalThis.HajimiWriterCore;
const Modules = globalThis.HajimiWriterModules;

function caseWith(facts = {}) {
  const state = Core.createCase();
  Object.assign(state.facts, facts);
  Core.defaultLoadout(state);
  return state;
}
const sample = (extra = {}) => ({id: 'sample-module', title: '示例', category: 'exam', slots: [{doc: 'admission', slot: 'specialty'}],
  params: [{id: 'a', label: '甲', type: 'text'}, {id: 'b', label: '乙', type: 'choice', choices: ['一', '二']},
    {id: 'c', label: '丙', type: 'multi', choices: ['x', 'y']}, {id: 'n', label: '丁', type: 'number', unit: '°'}],
  output: {lines: ['甲：{a}', '乙{b}，丙{c}', '丁{n}'], joiner: '，', end: '。'}, ready: false, ...extra});

test('每个配件文件都登记成功，格式无误', () => {
  assert.ok(pageModules.includes('writer-modules-ortho.js'));
  assert.deepEqual(logged, [], '配件格式有误时会写入 console.error');
  const all = Modules.all();
  assert.equal(new Set(all.map(module => module.id)).size, all.length);
  for (const module of all) assert.deepEqual(Modules.problems(module), [], module.id);
  // 页面加载了全部配件文件。
  const html = fs.readFileSync(new URL('../writer.html', import.meta.url), 'utf8');
  for (const file of ['writer-modules.js', ...pageModules]) assert.match(html, new RegExp('src="/' + file.replace('.', '\\.') + '\\?'), file);
});

test('骨科查体配件：七个配件均已可用，新补五个部位已经负责人医学审核', () => {
  const exams = Modules.all().filter(module => module.id.startsWith('ortho-exam-'));
  assert.ok(exams.every(module => module.ready));
  const added = exams.filter(module => /#182/.test(module.source.author));
  assert.deepEqual(added.map(module => module.title), ['肩关节查体', '肘关节查体', '腕关节与手查体', '髋关节查体', '踝关节与足查体']);
  for (const module of exams) {
    assert.equal(module.side, true);
    assert.deepEqual(module.slots.map(slot => slot.doc + '.' + slot.slot), ['admission.specialty', 'postop.watch', 'daily.record', 'discharge.status']);
    // 只有项目与可选值，没有任何参数默认值。
    assert.ok(module.params.every(param => !('default' in param) && !('value' in param)), module.id);
  }
  for (const module of added) {
    assert.ok(module.params.some(param => param.id.startsWith('rom') && param.type === 'number' && param.unit === '°'), module.id);
    const tests = module.params.filter(param => param.id.startsWith('test'));
    assert.ok(tests.length > 0, module.id);
    for (const param of tests) assert.deepEqual(param.choices, ['阳性', '阴性'], param.id);
    assert.match(module.source.review, /负责人 2026-12-06 医学审核通过/, module.id);
    assert.equal(Modules.render(module, {left: {}}, ['left']), '', module.id);
  }
  const knee = Modules.byId('ortho-exam-knee');
  assert.deepEqual(knee.params.filter(param => /^(rom|test)/.test(param.id)).map(param => param.label),
    ['屈曲活动度', '伸直活动度', 'Lachman 试验', '前抽屉试验', '后抽屉试验', 'McMurray 试验']);
});

test('新增查体配件只输出已选侧别的实测项目，不自动填充未查试验', () => {
  const ankle = Modules.byId('ortho-exam-ankle-foot');
  const values = {left: {romDF: 0, testThompson: '阴性'}, right: {romPF: 25}};
  assert.equal(Modules.render(ankle, values, ['left', 'right']),
    '左踝部及足：踝背伸0°，Thompson 小腿挤压试验阴性。\n右踝部及足：踝跖屈25°。');
  const state = caseWith({side: '左侧'});
  const options = Modules.forSlot(state, 'admission', 'specialty');
  const reviewed = options.filter(option => /医学审核通过/.test(option.module.source?.review || ''));
  assert.equal(reviewed.length, 5);
  for (const {module, reason} of reviewed) assert.equal(reason, '', module.id);
});

test('格式校验能指出常见错误', () => {
  assert.deepEqual(Modules.problems(sample()), []);
  const bad = Modules.problems(sample({id: 'Bad Id', category: 'x', treatment: 'y', slots: [{doc: 'admission', slot: 'identity'}, {doc: 'nope', slot: 'a'}],
    params: [{id: 'a', label: '', type: 'date'}, {id: 'a', label: '重', type: 'choice'}], output: {lines: ['{zz}']}, side: true, ready: true}));
  for (const pattern of [/id 只能/, /category/, /treatment/, /admission\.identity/, /nope\.a/, /缺少 label/, /type 只能/, /参数 id 重复/, /缺少 choices/,
    /\{zz\}/, /prefix 须包含 \{side\}/, /source\.author/, /source\.review/]) {
    assert.ok(bad.some(message => pattern.test(message)), String(pattern));
  }
  assert.ok(Modules.problems(sample({treatment: 'medical', slots: [{doc: 'operation', slot: 'process'}]})).some(message => /非手术配件/.test(message)));
  assert.deepEqual(Modules.register([sample({id: 'sample-dup'}), sample({id: 'sample-dup'})]), ['sample-dup：id 重复']);
});

test('生成文字：全空的行省略，部分填写的位置变成【待填写】，数字带单位', () => {
  const module = sample();
  assert.equal(Modules.render(module, {}), '');
  assert.equal(Modules.render(module, {a: ' 虚构 ', c: ['x', 'y'], n: '90'}), '甲：虚构，乙【待填写：乙】，丙x、y，丁90°。');
  assert.equal(Modules.render(module, {b: '一'}), '乙一，丙【待填写：丙】。');
  assert.equal(Modules.hasPlaceholder('乙【待填写：乙】'), true);
  assert.equal(Modules.hasPlaceholder('乙一'), false);
  const plan = sample({output: {numbered: true, lines: ['按{treatment}准备', '诊断：{diagnosis}', '固定句子']}});
  assert.equal(Modules.render(plan, {}, [], {diagnosis: '虚构诊断', treatmentName: ''}), '1. 按【待填写：术式】准备\n2. 诊断：虚构诊断\n3. 固定句子');
});

test('分侧配件按主体侧别生成，双侧左右各一段', () => {
  const knee = Modules.byId('ortho-exam-knee');
  const values = {left: {inspection: ['肿胀'], romFlex: '90', testLachman: '阴性', pulse: '可触及'}, right: {tenderness: '虚构部位'}};
  assert.equal(Modules.render(knee, values, ['left']), '左膝关节：视诊：肿胀，屈曲90°，Lachman 试验阴性，远端动脉搏动可触及。');
  assert.equal(Modules.render(knee, values, ['left', 'right']).split('\n')[1], '右膝关节：压痛：虚构部位。');
  const state = caseWith();
  assert.deepEqual(Modules.sidesOf(state), []);
  state.facts.side = '双侧';
  assert.deepEqual(Modules.sidesOf(state), ['left', 'right']);
  state.facts.side = '不适用';
  assert.deepEqual(Modules.sidesOf(state), []);
});

test('槽位旁只列出能装的配件，并说明不能装的原因', () => {
  const state = caseWith({side: '左侧'});
  const options = Modules.forSlot(state, 'admission', 'specialty');
  const reason = id => options.find(option => option.module.id === id)?.reason;
  assert.equal(reason('ortho-exam-knee'), '');
  assert.equal(reason('ortho-exam-shoulder'), '');
  Modules.register([sample({id: 'sample-draft'})]);
  assert.equal(Modules.forSlot(state, 'admission', 'specialty').find(option => option.module.id === 'sample-draft').reason, '内容待补，暂不可用');
  assert.equal(Modules.forSlot(state, 'admission', 'hpi').length, 0);
  state.facts.side = '';
  assert.equal(Modules.forSlot(state, 'admission', 'specialty').find(option => option.module.id === 'ortho-exam-knee').reason, '请先在病例主体里填写左侧、右侧或双侧');
  Modules.register([sample({id: 'sample-surgery', treatment: 'surgery', ready: true, source: {author: '测试', review: '测试'}})]);
  state.facts.treatmentKind = 'medical';
  assert.equal(Modules.forSlot(state, 'admission', 'specialty').find(option => option.module.id === 'sample-surgery').reason, '只适用于手术主体');
});

test('配件段落：有【待填写】时不能核对；分侧配件随主体侧别重开核对', () => {
  const state = caseWith({side: '左侧'});
  const doc = state.docs.admission;
  const field = Core.layoutFields(Core.normalizeLayout(null), 'admission').find(item => item.id === 'exam');
  const knee = Modules.byId('ortho-exam-knee');
  const text = Modules.render(knee, {left: {inspection: ['肿胀'], romFlex: '90'}}, ['left']);
  const segment = Core.addSegment(state, doc, 'exam', {module: knee.id, params: {}, text: text + '【待填写：肌力】', sideDependent: true});
  assert.equal(segment.generated, segment.text);
  assert.equal(Core.segmentStatus(state, field, segment), 'missing');
  Core.setSegmentChecked(state, doc, field, segment.id, true);
  assert.equal(Core.fieldStatus(state, doc, field), 'missing', '占位未补，整栏仍为待补');
  Core.setSegmentText(doc, 'exam', segment.id, text);
  Core.setSegmentChecked(state, doc, field, segment.id, true);
  assert.equal(Core.fieldStatus(state, doc, field), 'checked');
  state.facts.side = '右侧';
  assert.equal(Core.fieldStatus(state, doc, field), 'pending', '系统查体栏本身不分侧，但分侧配件段落要重新核对');
  assert.deepEqual(Core.checkAll(state, doc, [field]), []);
  Core.addSegment(state, doc, 'exam', {text: '另一段【待填写：部位】'});
  assert.deepEqual(Core.checkAll(state, doc, [field]).map(item => item.id), ['exam']);
});

test('诊疗计划两套固定模板：关节置换与创伤，只用于手术主体，须按本例补完【待填写】', () => {
  const plans = Modules.all().filter(module => module.category === 'plan');
  assert.deepEqual(plans.map(module => module.title), ['诊疗计划 · 关节置换', '诊疗计划 · 创伤']);
  for (const module of plans) {
    assert.equal(module.treatment, 'surgery');
    assert.deepEqual(module.slots.map(slot => slot.doc + '.' + slot.slot), ['first.plan', 'attending.record']);
    const text = Modules.render(module, {}, [], {treatmentName: '虚构术式'});
    assert.match(text, /^1\. /);
    assert.match(text, /拟.*行虚构术式/);
    assert.equal(Modules.hasPlaceholder(text), true, '须按本例补完');
    assert.doesNotMatch(text, /\d+\s*(mg|g|ml|mL|IU|U|次\/日)/, '不写剂量示例');
    assert.match(Modules.render(module, {}, [], {}), /【待填写：术式】/);
  }
  const medical = caseWith({treatmentKind: 'medical'});
  assert.ok(Modules.forSlot(medical, 'first', 'plan').filter(option => option.module.category === 'plan').every(option => option.reason === '只适用于手术主体'));
});

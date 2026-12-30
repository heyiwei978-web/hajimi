import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

// 病历书写台病种包（docs/writer-pack-authoring.md）。全部使用虚构内容。
const logged = [];
const original = console.error;
console.error = (...args) => logged.push(args);
await import('../js/writer-core.js');
await import('../js/writer-packs.js');
const packFiles = fs.readdirSync(new URL('../js/', import.meta.url)).filter(file => /^writer-packs-.+\.js$/.test(file)).sort();
for (const file of packFiles) await import('../js/' + file);
console.error = original;
const Core = globalThis.HajimiWriterCore;
const Packs = globalThis.HajimiWriterPacks;

const fixture = (extra = {}) => ({
  id: 'pack-fixture', title: '虚构病种 · 虚构术式', diagnosis: '{side}虚构病', treatment: {kind: 'surgery', name: '{side}虚构术'},
  docs: {
    first: {specialty: '{side}侧{{轻度|中度|重度}}肿胀，压痛{{阳性|阴性}}，活动度{{?活动度}}。', diagnosis: '{diagnosis}'},
    attending: {record: '1. 拟行{treatment}。\n2. {{|术前宣教。}}'},
    'postday-1': {record: '术后第1天：切口{{干燥|渗液}}。'},
    'postday-3': {record: '术后第3天：{{?当日情况}}。'}
  },
  ready: true, source: {author: '测试', review: '测试'}, ...extra
});
function freshCase(side = '右侧') {
  const state = Core.createCase();
  Core.defaultLoadout(state);
  state.facts.side = side;
  return state;
}
const segmentOf = (state, key, slot) => state.docs[key].slots[slot].segments[0];

test('每个病种包文件都登记成功，页面加载了它们', () => {
  assert.deepEqual(logged, [], '病种包格式有误时会写入 console.error');
  for (const pack of Packs.all()) assert.deepEqual(Packs.problems(pack), [], pack.id);
  const html = fs.readFileSync(new URL('../writer.html', import.meta.url), 'utf8');
  for (const file of ['writer-packs.js', ...packFiles]) assert.match(html, new RegExp('src="/' + file.replace('.', '\\.') + '\\?'), file);
});

test('关联包的文字替换共用 HajimiWriterPacks.variant / replaceText，病种包文件不各自复制', () => {
  for (const file of packFiles) {
    const source = fs.readFileSync(new URL('../js/' + file, import.meta.url), 'utf8');
    assert.doesNotMatch(source, /\.split\(from\)\.join\(to\)/, file + ' 里有自己的文字替换函数，请改用 HajimiWriterPacks.variant / replaceText');
  }
  const docs = {admission: {specialty: '甲乙丙', history: '丁'}, first: {plan: '甲'}};
  const missed = [];
  assert.deepEqual(Packs.variant(docs, [['*', '', '甲', '戊'], ['admission', 'history', '无此文', '己']], missed),
    {admission: {specialty: '戊乙丙'}, first: {plan: '戊'}}, '只返回改动过的栏');
  assert.equal(docs.admission.specialty, '甲乙丙', '基础包文书不被改动');
  assert.deepEqual(missed, ['admission.history：无此文'], '没有命中的替换记入清单');
  const typo = [];
  assert.deepEqual(Packs.variant(docs, [['admision', 'specialty', '甲', '戊']], typo), {});
  assert.deepEqual(typo, ['admision.specialty：甲'], '文书名写错时记入清单，不中断载入');
  const out = {preop2: {...docs.admission}};
  assert.equal(Packs.replaceText(out, [['preop2', 'history', '丁', '庚']], missed), out);
  assert.equal(out.preop2.history, '庚');
});

test('模板拆成文字、选项、空和主体信息', () => {
  assert.deepEqual(Packs.parse('甲{{一|二}}乙{{?数值}}{side}丙'), [
    {t: 'text', v: '甲'}, {t: 'choice', options: ['一', '二'], value: '一', touched: false}, {t: 'text', v: '乙'},
    {t: 'blank', label: '数值', value: ''}, {t: 'builtin', name: 'side'}, {t: 'text', v: '丙'}]);
  const parts = Packs.parse('{side}膝{{轻度|中度}}肿胀，ROM {{?活动度}}，{{|另有说明}}');
  assert.equal(Packs.render(parts, {side: '左侧'}), '左膝轻度肿胀，ROM 【待填写：活动度】，');
  assert.equal(Packs.render(parts, {side: ''}), '【待填写：侧别】膝轻度肿胀，ROM 【待填写：活动度】，');
  assert.equal(Packs.untouched(parts), 2);
});

test('格式校验能指出常见错误', () => {
  assert.deepEqual(Packs.problems(fixture()), []);
  const bad = Packs.problems(fixture({id: 'tka', title: '', diagnosis: '', treatment: {kind: 'x'}, ready: true, source: {},
    docs: {nope: {a: 'x'}, admission: {hpi: 'x'}, first: {identity: 'x', hpi: '', specialty: '{{未闭合', basis: '{foo}'}, preop: {summary: 'x'},
      'postday-0': {record: 'x'}}}));
  for (const pattern of [/须以 pack- 开头/, /缺少 title/, /缺少 diagnosis/, /treatment\.kind/, /文书 nope/, /文书 admission 不存在/, /first\.identity/,
    /first\.hpi 内容为空/, /preop\.summary 不是可填写的栏目/, /未配对/, /只能引用/, /postday-0/, /source\.author/, /source\.review/]) {
    assert.ok(bad.some(message => pattern.test(message)), String(pattern));
  }
  const medical = Packs.problems(fixture({treatment: {kind: 'medical'}, docs: {operation: {process: 'x'}, 'postday-1': {record: 'x'}}}));
  assert.ok(medical.some(message => /手术文书 operation/.test(message)));
  assert.ok(medical.some(message => /非手术病种包不能写 postday-1/.test(message)));
  assert.deepEqual(Packs.register([fixture({id: 'pack-dup'}), fixture({id: 'pack-dup'})]), ['pack-dup：id 重复']);
});

test('一键生成整套：设定主体，装上术后病程，只填空白栏', () => {
  Packs.register([fixture()]);
  const state = freshCase();
  state.docs.attending.slots.record = {segments: [], na: false};
  Core.addSegment(state, state.docs.attending, 'record', {text: '已手写的计划'});
  const result = Packs.apply(state, Packs.byId('pack-fixture'));
  assert.deepEqual(result, {filled: 4, skipped: 1, mine: 0});
  assert.equal(state.facts.diagnosis, '右虚构病');
  assert.equal(state.facts.treatmentName, '右虚构术');
  assert.equal(state.facts.treatmentKind, 'surgery');
  assert.deepEqual(state.docs.attending.slots.record.segments.map(segment => segment.text), ['已手写的计划'], '已有内容的栏不覆盖');
  assert.equal(segmentOf(state, 'first', 'specialty').text, '右侧轻度肿胀，压痛阳性，活动度【待填写：活动度】。');
  assert.equal(segmentOf(state, 'first', 'diagnosis').text, '右虚构病');
  const post = Core.dailyKeys(state).map(key => state.docs[key].postDay);
  assert.deepEqual(post, [1, 3]);
  // 再生成一次不重复装术后病程，也不覆盖。
  assert.deepEqual(Packs.apply(state, Packs.byId('pack-fixture')), {filled: 0, skipped: 5, mine: 0});
  assert.deepEqual(Core.dailyKeys(state).map(key => state.docs[key].postDay), [1, 3]);
});

test('改选项和填空：文字随之更新，点过的选项不再算默认；【待填写】未补不能核对', () => {
  const state = freshCase();
  Packs.apply(state, Packs.byId('pack-fixture'));
  const doc = state.docs.first;
  const field = Core.layoutFields(Core.normalizeLayout(null), 'first').find(item => item.id === 'specialty');
  const segment = segmentOf(state, 'first', 'specialty');
  assert.equal(Packs.docUntouched(doc), 2);
  assert.equal(Core.fieldStatus(state, doc, field), 'missing');
  Packs.setPart(state, segment, 2, '中度');
  Packs.setPart(state, segment, 2, '不存在的选项');
  assert.equal(Packs.docUntouched(doc), 1);
  Packs.setPart(state, segment, segment.parts.findIndex(part => part.t === 'blank'), '0°～100°');
  assert.equal(segment.text, '右侧中度肿胀，压痛阳性，活动度0°～100°。');
  assert.equal(Core.fieldStatus(state, doc, field), 'pending');
  assert.deepEqual(Core.checkAll(state, doc, [field]), []);
  assert.equal(Core.fieldStatus(state, doc, field), 'checked');
  // 侧别改了，文字跟着改，需要重新确认；主要诊断仍是病种包生成的，也一起改。
  state.facts.side = '左侧';
  Packs.refresh(state);
  assert.equal(segment.text, '左侧中度肿胀，压痛阳性，活动度0°～100°。');
  assert.equal(state.facts.diagnosis, '左虚构病');
  assert.equal(segmentOf(state, 'first', 'diagnosis').text, '左虚构病');
  assert.equal(Core.fieldStatus(state, doc, field), 'pending');
  // 手动改过的主要诊断不再随侧别自动改。
  state.facts.diagnosis = '手改诊断';
  state.facts.side = '右侧';
  Packs.refresh(state);
  assert.equal(state.facts.diagnosis, '手改诊断');
  assert.equal(segmentOf(state, 'first', 'diagnosis').text, '手改诊断');
  // 改成自由编辑后不再按片段生成。
  Packs.detach(segment);
  Core.setSegmentText(doc, 'specialty', segment.id, '自由文字');
  Packs.refresh(state);
  assert.equal(segment.text, '自由文字');
  assert.equal(Packs.docUntouched(doc), 0);
});

test('选项可以为空，表示不写', () => {
  const state = freshCase();
  Packs.apply(state, Packs.byId('pack-fixture'));
  Core.slot(state.docs.first, 'plan').segments = [];
  const parts = Packs.parse('1. 拟行{treatment}。{{|另加宣教。}}');
  Core.addSegment(state, state.docs.first, 'plan', {module: 'pack:test', parts, text: Packs.render(parts, state.facts)});
  const segment = state.docs.first.slots.plan.segments[0];
  assert.equal(segment.text, '1. 拟行右虚构术。');
  Packs.setPart(state, segment, 3, '另加宣教。');
  assert.equal(segment.text, '1. 拟行右虚构术。另加宣教。');
  assert.equal(Packs.usesSide(Packs.byId('pack-fixture')), true);
});

test('同名的空填一次同步到入院至出院的各份文书，术后各天分开；书写台不填时间，病种包不能引用日期', () => {
  assert.deepEqual(Object.keys(Packs.BUILTIN), ['side', 'otherSide', 'diagnosis', 'treatment', 'secondTreatment']);
  assert.match(Packs.problems(fixture({docs: {first: {hpi: '拟于{plannedDate}手术。'}}})).join(), /只能引用/);
  Packs.register([fixture({id: 'pack-shared', docs: {
    first: {hpi: '病程{{?病程}}，拟行{treatment}。'},
    preop: {indication: '病程{{?病程}}。'},
    postop: {surgery: '{side}侧手术顺利，{otherSide}侧无异常。'},
    'postday-1': {record: '引流{{?引流情况}}。'},
    'postday-2': {record: '引流{{?引流情况}}。'},
    discharge: {course: '行{treatment}，病程{{?病程}}。'}
  }})]);
  const state = freshCase();
  Packs.apply(state, Packs.byId('pack-shared'));
  assert.equal(segmentOf(state, 'first', 'hpi').text, '病程【待填写：病程】，拟行右虚构术。');
  assert.equal(segmentOf(state, 'postop', 'surgery').text, '右侧手术顺利，左侧无异常。');
  const hpi = segmentOf(state, 'first', 'hpi');
  const changed = Packs.setPart(state, hpi, hpi.parts.findIndex(part => part.t === 'blank'), '虚构病程');
  assert.equal(changed.length, 3);
  assert.equal(segmentOf(state, 'preop', 'indication').text, '病程虚构病程。');
  state.facts.side = '双侧';
  Packs.refresh(state);
  assert.equal(segmentOf(state, 'postop', 'surgery').text, '双侧手术顺利，【待填写：对侧】侧无异常。', '双侧病例没有对侧');
  assert.equal(segmentOf(state, 'discharge', 'course').text, '行双虚构术，病程虚构病程。');
  const [day1, day2] = Core.dailyKeys(state);
  const drain = segmentOf(state, day1, 'record');
  assert.equal(Packs.setPart(state, drain, 1, '虚构引流').length, 1, '术后各天的空不同步');
  assert.equal(segmentOf(state, day2, 'record').text, '引流【待填写：引流情况】。');
  // 之后再加的文书沿用已填的值。
  Core.removeDoc(state, 'preop');
  Packs.apply(state, Packs.byId('pack-shared'));
  assert.equal(segmentOf(state, 'preop', 'indication').text, '病程虚构病程。');
});

test('关联病种包：伴并发症的病种包按栏覆盖基础包，两者独立生成，并互相列为关联', () => {
  Packs.register([fixture({id: 'pack-rel-base', title: '虚构骨折', diagnosis: '{side}虚构骨折', docs: {
    first: {specialty: '{side}侧肿胀，足背伸{{正常|受限}}。', hpi: '基础现病史。', plan: '基础计划。'}
  }})]);
  assert.deepEqual(Packs.register([{id: 'pack-rel-variant', extends: 'pack-rel-base', title: '虚构骨折伴神经损伤', diagnosis: '{side}虚构骨折伴神经损伤',
    docs: {first: {specialty: '{side}侧肿胀，足背伸{{无力|不能}}。', hpi: null}, discharge: {orders: '神经随访。'}},
    ready: true, source: {author: '测试', review: '测试'}}]), []);
  const variant = Packs.byId('pack-rel-variant');
  assert.equal(variant.treatment.kind, 'surgery', '未写的字段沿用基础包');
  assert.deepEqual(Object.keys(variant.docs), ['first', 'discharge']);
  assert.equal(variant.docs.first.hpi, undefined, '写 null 表示去掉基础包的这一栏');
  assert.equal(variant.docs.first.plan, '基础计划。');
  assert.deepEqual(Packs.relatedOf(variant).map(pack => pack.id), ['pack-rel-base']);
  assert.deepEqual(Packs.relatedOf(Packs.byId('pack-rel-base')).map(pack => pack.id), ['pack-rel-variant']);
  const state = freshCase();
  Packs.apply(state, variant);
  assert.equal(state.facts.diagnosis, '右虚构骨折伴神经损伤');
  assert.equal(segmentOf(state, 'first', 'specialty').text, '右侧肿胀，足背伸无力。');
  assert.ok(Packs.register([{id: 'pack-rel-orphan', extends: 'pack-nope', title: 'x', docs: {}}]).some(message => message.includes('基础病种包 pack-nope 不存在')));
});

test('有名称的选项在各份文书里同步，术后各天和无名称的选项不同步', () => {
  Packs.register([fixture({id: 'pack-named', docs: {
    first: {hpi: '病程{{#病程:5年|3年}}，{{阴性|阳性}}。', specialty: '麻醉{{#麻醉:腰麻|全麻}}。'},
    preop: {indication: '病程{{#病程:5年|3年}}，{{阴性|阳性}}。'},
    operation: {anesthesia: '{{#麻醉:腰麻|全麻}}'},
    'postday-1': {record: '病程{{#病程:5年|3年}}。'}
  }})]);
  const state = freshCase();
  Packs.apply(state, Packs.byId('pack-named'));
  const hpi = segmentOf(state, 'first', 'hpi');
  assert.deepEqual(hpi.parts[1], {t: 'choice', options: ['5年', '3年'], value: '5年', touched: false, name: '病程'});
  const changed = Packs.setPart(state, hpi, 1, '3年');
  assert.equal(changed.length, 2);
  const indication = segmentOf(state, 'preop', 'indication');
  assert.equal(indication.text, '病程3年，阴性。');
  assert.equal(indication.parts[1].touched, true, '同步过来的选项也算已看过');
  Packs.setPart(state, hpi, 3, '阳性');
  assert.equal(indication.text, '病程3年，阴性。', '无名称的选项不同步');
  assert.equal(segmentOf(state, Core.dailyKeys(state)[0], 'record').text, '病程5年。', '术后各天不同步');
  Packs.setPart(state, segmentOf(state, 'operation', 'anesthesia'), 0, '全麻');
  assert.equal(segmentOf(state, 'first', 'specialty').text, '麻醉全麻。');
  // 之后再加的文书沿用已选的值。
  Core.removeDoc(state, 'preop');
  Packs.apply(state, Packs.byId('pack-named'));
  assert.equal(segmentOf(state, 'preop', 'indication').text, '病程3年，阴性。');
  assert.equal(Packs.problems(fixture({id: 'pack-named-bad', docs: {first: {hpi: '{{#:甲|乙}}'}}})).length, 0, '空名称按普通选项处理');
});

test('第二次手术：病种包写 preop2、operation2、postop2、postday2-N，生成时另装这些文书并设定第二次手术术式', () => {
  const pack = fixture({id: 'pack-second', treatment: {kind: 'surgery', name: '{side}虚构一期术', second: '{side}虚构二期术'}, docs: {
    operation: {anesthesia: '{{#一期麻醉:腰麻|全麻}}', process: '行{treatment}。'},
    'postday-1': {record: '一期术后第1天：切口{{干燥|渗液}}。'},
    preop2: {indication: '{{?二期手术时机}}'},
    operation2: {anesthesia: '{{#二期麻醉:腰麻|全麻}}', process: '行{secondTreatment}。'},
    postop2: {surgery: '{side}侧行{secondTreatment}。'},
    'postday2-1': {record: '二期术后第1天：切口{{干燥|渗液}}。'}
  }});
  assert.deepEqual(Packs.problems(pack), []);
  Packs.register([pack]);
  const state = freshCase('左侧');
  assert.deepEqual(Packs.apply(state, Packs.byId('pack-second')), {filled: 8, skipped: 0, mine: 0});
  assert.equal(state.facts.treatmentName, '左虚构一期术');
  assert.equal(state.facts.secondTreatmentName, '左虚构二期术');
  const [day1, day21] = Core.dailyKeys(state);
  assert.deepEqual([state.docs[day1].stage, state.docs[day21].stage], [undefined, 2]);
  assert.deepEqual(Core.docList(state), ['first', 'attending', 'discussion', 'preop', 'operation', 'postop', day1, 'preop2', 'operation2', 'postop2', day21, 'discharge']);
  assert.equal(segmentOf(state, 'preop2', 'indication').text, '【待填写：二期手术时机】');
  assert.equal(segmentOf(state, 'operation2', 'process').text, '行左虚构二期术。');
  assert.equal(segmentOf(state, 'postop2', 'surgery').text, '左侧行左虚构二期术。');
  // 侧别改了，病种包生成的第二次手术术式跟着变；手改过的不再覆盖。
  state.facts.side = '右侧';
  Packs.refresh(state);
  assert.equal(state.facts.secondTreatmentName, '右虚构二期术');
  assert.equal(segmentOf(state, 'operation2', 'process').text, '行右虚构二期术。');
  state.facts.secondTreatmentName = '虚构手改术式';
  state.facts.side = '左侧';
  Packs.refresh(state);
  assert.equal(state.facts.secondTreatmentName, '虚构手改术式');
  assert.equal(segmentOf(state, 'operation2', 'process').text, '行虚构手改术式。');
  // 两次手术用不同名称的选项各自选择；两次术后的同一天病程分开。
  assert.equal(Packs.setPart(state, segmentOf(state, 'operation2', 'anesthesia'), 0, '全麻').length, 1);
  assert.equal(segmentOf(state, 'operation', 'anesthesia').text, '腰麻');
  Packs.setPart(state, segmentOf(state, day21, 'record'), 1, '渗液');
  assert.equal(segmentOf(state, day1, 'record').text, '一期术后第1天：切口干燥。');
  assert.deepEqual(Packs.apply(state, Packs.byId('pack-second')), {filled: 0, skipped: 8, mine: 0}, '再生成不重复装第二次手术的文书');
  assert.equal(Core.dailyKeys(state).length, 2);

  const lacking = Packs.problems(fixture({id: 'pack-second-lacking', docs: {operation2: {process: '虚构'}}}));
  assert.ok(lacking.some(message => /须写 treatment\.second/.test(message)));
  const unused = Packs.problems(fixture({id: 'pack-second-unused', treatment: {kind: 'surgery', name: '虚构术', second: '虚构二期术'}}));
  assert.ok(unused.some(message => /treatment\.second 只用于/.test(message)));
  const medical = Packs.problems(fixture({id: 'pack-second-medical', treatment: {kind: 'medical', second: '虚构二期术'},
    docs: {operation2: {process: '虚构'}, 'postday2-1': {record: '虚构'}, discharge2: {course: '虚构'}, 'postday2-0': {record: '虚构'}}}));
  for (const pattern of [/手术文书 operation2/, /不能写 postday2-1/, /文书 discharge2 不存在/, /文书 postday2-0 不存在/]) {
    assert.ok(medical.some(message => pattern.test(message)), String(pattern));
  }
});

const indicationInputs = {
  'pack-guke-tibial-plateau': {preop: '本例平台移位或不稳依据'},
  'pack-guke-tibial-plateau-peroneal': {preop: '本例平台移位或不稳依据'},
  'pack-guke-fnf-tha': {preop: '本例股骨颈移位及置换方式依据'},
  'pack-guke-fnf-hemi': {preop: '本例股骨颈移位及置换方式依据'},
  'pack-guke-patella': {preop: '本例髌骨影像或伸膝功能依据'},
  'pack-guke-pilon': {preop: '本例Pilon关节面移位依据'},
  'pack-guke-pilon-staged': {preop: '本例一期不稳及软组织所见', preop2: '本例二期Pilon影像依据'}
};

test('关节置换与创伤病种包：除侧别及明确列出的本例字段外全部预设，不含病人身份信息', () => {
  const ids = ['pack-guke-tka', 'pack-guke-tha-onfh', 'pack-guke-tha-oa', 'pack-guke-tibial-plateau', 'pack-guke-tibial-plateau-peroneal', 'pack-guke-fnf-tha', 'pack-guke-fnf-hemi', 'pack-guke-intertrochanteric', 'pack-guke-tibial-spiral', 'pack-guke-tibial-spiral-pm', 'pack-guke-distal-radius', 'pack-guke-proximal-humerus', 'pack-guke-terrible-triad', 'pack-guke-patella', 'pack-guke-calcaneus', 'pack-guke-distal-radius-cts', 'pack-guke-proximal-humerus-axillary', 'pack-guke-calcaneus-lumbar', 'pack-guke-terrible-triad-orif', 'pack-guke-ac-joint', 'pack-guke-scapula', 'pack-guke-clavicle', 'pack-guke-shoulder-instability', 'pack-guke-humeral-shaft', 'pack-guke-distal-humerus', 'pack-guke-olecranon', 'pack-guke-radial-head', 'pack-guke-forearm-shaft', 'pack-guke-scaphoid', 'pack-guke-metacarpal', 'pack-guke-cervical', 'pack-guke-pelvic-ring', 'pack-guke-acetabulum', 'pack-guke-hip-dislocation', 'pack-guke-subtrochanteric', 'pack-guke-atypical-femur', 'pack-guke-femoral-shaft', 'pack-guke-distal-femur', 'pack-guke-periprosthetic-femur', 'pack-guke-quadriceps-tendon', 'pack-guke-knee-dislocation', 'pack-guke-pilon', 'pack-guke-ankle', 'pack-guke-talus', 'pack-guke-lisfranc',
    'pack-guke-humeral-shaft-radial', 'pack-guke-distal-humerus-ulnar', 'pack-guke-olecranon-plate', 'pack-guke-radial-head-arthroplasty', 'pack-guke-forearm-shaft-open', 'pack-guke-scaphoid-proximal', 'pack-guke-metacarpal-neck', 'pack-guke-clavicle-distal', 'pack-guke-ac-joint-button', 'pack-guke-scapula-floating', 'pack-guke-shoulder-latarjet',
    'pack-guke-cervical-traction', 'pack-guke-pelvic-ring-apc3', 'pack-guke-acetabulum-sciatic', 'pack-guke-hip-dislocation-pipkin', 'pack-guke-atypical-femur-incomplete', 'pack-guke-femoral-shaft-neck', 'pack-guke-distal-femur-hoffa', 'pack-guke-periprosthetic-knee', 'pack-guke-patellar-tendon', 'pack-guke-knee-dislocation-peroneal', 'pack-guke-pilon-staged', 'pack-guke-ankle-syndesmosis', 'pack-guke-talus-hawkins3', 'pack-guke-lisfranc-fusion'];
  for (const id of ids) {
    const pack = Packs.byId(id);
    assert.ok(pack?.ready, id);
    assert.equal(pack.treatment.kind, 'surgery');
    const texts = [pack.diagnosis, pack.treatment.name, pack.treatment.second || '', ...Object.values(pack.docs).flatMap(Object.values)];
    for (const text of texts) {
      // 明确列出的医学依据由医生按本例填写，不增加其他必填字段。
      for (const [, label] of text.matchAll(/\{\{\?([^}]*)\}\}/g)) assert.ok(/^(二期)?(手术起止时间|术中诊断)$/.test(label) || Object.values(indicationInputs[id] || {}).includes(label), id + ' 非预期必填：' + label);
      assert.doesNotMatch(text, /某某|床号|住院号|20\d\d-|\d+月\d+日/, id + '：' + text.slice(0, 30));
    }
    // 分期手术的病种包另有第二次手术的术前讨论、术前小结、手术记录、术后首程和术后第 1–3 天病程。
    const second = pack.treatment.second ? ['discussion2', 'preop2', 'operation2', 'postop2', 'postday2-1', 'postday2-2', 'postday2-3'] : [];
    assert.deepEqual(Object.keys(pack.docs), ['first', 'attending', 'discussion', 'preop', 'operation', 'postop', 'postday-1', 'postday-2', 'postday-3', 'discharge', ...second], id);
    assert.equal(pack.docs.operation.intraDiagnosis, '{{?术中诊断}}', '术中诊断不预填，按本例填写');
    if (pack.docs.operation2) assert.equal(pack.docs.operation2.intraDiagnosis, '{{?二期术中诊断}}', '第二次手术的术中诊断分开填');
    assert.equal(pack.docs.discussion.name, '{treatment}', '术前讨论的手术名称随术式');
    const state = freshCase('左侧');
    Packs.apply(state, pack);
    const all = Object.values(state.docs).flatMap(doc => Object.values(doc.slots).flatMap(slot => slot.segments.map(segment => segment.text)));
    assert.ok(all.length >= 29, id + ' 生成整套：首程、查房、术前讨论、术前小结、手术记录、术后首程、术后 3 天、出院');
    // 整套仅包含明确列出的本例必填项。
    const blanks = new Set(all.flatMap(text => [...text.matchAll(/【待填写：([^】]*)】/g)].map(match => match[1])));
    assert.deepEqual([...blanks].sort(), ['手术起止时间', '术中诊断', ...(second.length ? ['二期手术起止时间', '二期术中诊断'] : []), ...Object.values(indicationInputs[id] || {})].sort(), id + ' 待填写');
  }
  assert.deepEqual(Packs.relatedOf(Packs.byId('pack-guke-tha-onfh')).map(pack => pack.id), ['pack-guke-tha-oa']);
  const state = freshCase('右侧');
  Packs.apply(state, Packs.byId('pack-guke-tha-oa'));
  assert.equal(state.facts.diagnosis, '右髋关节骨关节炎');
  assert.equal(state.facts.treatmentName, '右全髋关节置换术');
  assert.match(segmentOf(state, 'first', 'aux').text, /Kellgren-Lawrence/);
  assert.match(segmentOf(state, 'operation', 'process').text, /后外侧入路/);
  const tka = freshCase('右侧');
  Packs.apply(tka, Packs.byId('pack-guke-tka'));
  assert.match(segmentOf(tka, 'first', 'specialty').text, /^右膝轻度内翻畸形/);
  // 有名称的选项（病程、麻醉方式、假体类型等）在各份文书里一致。
  const hpi = segmentOf(tka, 'first', 'hpi');
  Packs.setPart(tka, hpi, hpi.parts.findIndex(part => part.name === '病程'), '10年');
  assert.match(segmentOf(tka, 'first', 'complaint').text, /活动受限10年/);
  assert.equal(segmentOf(tka, 'discussion', 'name').text, '右全膝关节置换术');
});

test('胫骨平台骨折基础包与伴腓总神经损伤关联包：各自独立、互相关联，神经相关内容只在关联包里', () => {
  const base = Packs.byId('pack-guke-tibial-plateau');
  const nerve = Packs.byId('pack-guke-tibial-plateau-peroneal');
  assert.equal(nerve.extends, base.id);
  assert.deepEqual(Packs.relatedOf(base).map(pack => pack.id), [nerve.id]);
  assert.deepEqual(Packs.relatedOf(nerve).map(pack => pack.id), [base.id]);
  const a = freshCase('左侧');
  Packs.apply(a, base);
  const b = freshCase('左侧');
  Packs.apply(b, nerve);
  assert.equal(a.facts.diagnosis, '左胫骨平台骨折');
  assert.equal(b.facts.diagnosis, '左胫骨平台骨折伴左腓总神经损伤');
  assert.equal(a.facts.treatmentName, b.facts.treatmentName);
  const text = (state, key, slot) => segmentOf(state, key, slot).text;
  assert.match(text(a, 'first', 'specialty'), /踝及足趾背伸、跖屈有力/);
  assert.match(text(b, 'first', 'specialty'), /踝背伸肌力0级[\s\S]*足下垂/);
  assert.doesNotMatch(Object.values(a.docs).flatMap(doc => Object.values(doc.slots).flatMap(slot => slot.segments.map(segment => segment.text))).join(''), /踝足矫形器|显露腓总神经|伴.腓总神经损伤|足下垂/, '基础包不含神经损伤的诊疗内容');
  assert.match(text(b, 'discharge', 'orders'), /踝足矫形器[\s\S]*肌电图/);
  assert.match(text(b, 'operation', 'process'), /显露腓总神经/);
  assert.match(text(a, 'operation', 'process'), /注意保护腓总神经/);
  assert.match(text(a, 'first', 'aux'), /Schatzker Ⅱ型/);
  // 骨筋膜室综合征的观察写进术后各天。
  for (const key of Core.dailyKeys(a)) assert.match(text(a, key, 'record'), /骨筋膜室|小腿软/);
});

test('病种包生成的文字没有「术术后」等重复字', () => {
  for (const pack of Packs.all().filter(item => /^pack-guke-/.test(item.id))) {
    const state = freshCase('右侧');
    Packs.apply(state, pack);
    const all = Object.values(state.docs).flatMap(doc => Object.values(doc.slots).flatMap(slot => slot.segments.map(segment => segment.text))).join('\n');
    assert.doesNotMatch(all, /术术|平台平台|[，。；、：][，。；、：]|（）/, pack.id);
  }
});

test('股骨颈骨折全髋与人工股骨头置换、粗隆间骨折、胫腓骨螺旋形骨折伴后踝骨折：各自独立，差异内容只在对应病种包里', () => {
  const textOf = state => Object.values(state.docs).flatMap(doc => Object.values(doc.slots).flatMap(slot => slot.segments.map(segment => segment.text))).join('\n');
  const make = (id, side = '左侧') => { const state = freshCase(side); Packs.apply(state, Packs.byId(id)); return state; };
  const tha = make('pack-guke-fnf-tha');
  const hemi = make('pack-guke-fnf-hemi');
  assert.equal(Packs.byId('pack-guke-fnf-hemi').extends, 'pack-guke-fnf-tha');
  assert.deepEqual(Packs.relatedOf(Packs.byId('pack-guke-fnf-tha')).map(pack => pack.id), ['pack-guke-fnf-hemi']);
  assert.equal(tha.facts.diagnosis, '左股骨颈骨折');
  assert.equal(hemi.facts.diagnosis, '左股骨颈骨折');
  assert.equal(tha.facts.treatmentName, '左全髋关节置换术');
  assert.equal(hemi.facts.treatmentName, '左人工股骨头置换术');
  assert.match(textOf(tha), /髋臼杯/);
  assert.doesNotMatch(textOf(hemi), /髋臼杯|磨锉/, '半髋不处理髋臼');
  assert.match(textOf(hemi), /双极人工股骨头/);
  for (const state of [tha, hemi]) {
    assert.match(textOf(state), /抗骨质疏松/);
    assert.doesNotMatch(textOf(state), /骨水泥/, '默认生物型股骨柄，全文不出现骨水泥');
  }
  for (const state of [tha, hemi]) assert.match(segmentOf(state, 'operation', 'process').text, /压配植入生物型股骨柄/, '股骨柄默认生物型');
  const it = make('pack-guke-intertrochanteric', '右侧');
  assert.equal(it.facts.diagnosis, '右股骨粗隆间骨折');
  assert.match(textOf(it), /31A2型[\s\S]*尖顶距/);
  const tib = make('pack-guke-tibial-spiral');
  const pm = make('pack-guke-tibial-spiral-pm');
  assert.deepEqual(Packs.relatedOf(Packs.byId('pack-guke-tibial-spiral-pm')).map(pack => pack.id), ['pack-guke-tibial-spiral']);
  assert.equal(pm.facts.diagnosis, '左胫腓骨骨折（胫骨下段螺旋形骨折、腓骨上段骨折）伴左后踝骨折');
  assert.equal(tib.facts.treatmentName, pm.facts.treatmentName);
  assert.match(segmentOf(tib, 'first', 'aux').text, /后踝及内外踝未见骨折/);
  assert.doesNotMatch(textOf(tib), /拉力螺钉|后踝骨折内固定/, '基础包不含后踝固定');
  assert.match(segmentOf(pm, 'operation', 'process').text, /^[\s\S]*先处理后踝骨折[\s\S]*插入胫骨髓内钉/);
  for (const state of [tib, pm]) {
    assert.match(textOf(state), /下胫腓联合/);
    for (const key of Core.dailyKeys(state)) assert.match(segmentOf(state, key, 'record').text, /骨筋膜室|小腿软/);
  }
});

test('病种包不写不确定的内容：没有「必要时」「如有」「待…排除」「视情况」等，含所有可选项', () => {
  const vague = /必要时|如有|如出现|若有|视情况|酌情|可考虑|待[^填]|进一步(排除|评估|检查)|暂不|按评估|争取|尽快|尽早|左右(?!侧)|\d～\d+(周|个月)|复评调整|需关注|需继续观察|需动态观察|拟于|及时(就诊|复诊)|按需/;
  for (const pack of Packs.all().filter(item => /^pack-guke-/.test(item.id))) {
    for (const [key, slots] of Object.entries(pack.docs)) {
      for (const [slot, text] of Object.entries(slots)) {
        const hit = String(text).match(vague);
        assert.equal(hit, null, pack.id + ' ' + key + '.' + slot + ' 含不确定写法「' + (hit && hit[0]) + '」');
      }
    }
  }
});

test('病种包只写与主诊断有关的内容：主诉是嵌在院内引号里的一句，不写合并症选项，饮食写普通饮食', () => {
  // 负责人 2026-12-12：病种包为加快书写，不做完整病历。既往高血压、糖尿病、冠心病等合并症选项，
  // 以及随之而来的糖尿病饮食、低盐低脂饮食、内科（心内科）评估、空腹血糖略高都不写；与主诊断直接相关的既往史照写。
  const sideline = /既往体健|高血压|糖尿病|冠心病|低盐低脂|心内科|内科评估|空腹血糖/;
  for (const pack of Packs.all().filter(item => /^pack-guke-/.test(item.id))) {
    for (const [key, slots] of Object.entries(pack.docs)) {
      for (const [slot, text] of Object.entries(slots)) {
        const hit = String(text).match(sideline);
        assert.equal(hit, null, pack.id + ' ' + key + '.' + slot + ' 含与主诊断无关的「' + (hit && hit[0]) + '」');
      }
    }
    const state = freshCase('右侧');
    Packs.apply(state, pack);
    // 院内写成「以“{主诉}”为主诉」：一句话，不换行，不带引号和句末标点。
    assert.match(segmentOf(state, 'first', 'complaint').text, /^[^\n“”"。；]+$/, pack.id + ' 主诉');
  }
  // 非典型股骨骨折与长期抗骨质疏松药物有关，骨质疏松症用药史照写，不再给合并症选项。
  for (const id of ['pack-guke-atypical-femur', 'pack-guke-atypical-femur-incomplete']) {
    assert.match(Packs.byId(id).docs.first.basis, /骨质疏松症长期应用双膦酸盐类药物/, id);
  }
});

test('桡骨远端、肱骨近端、肘关节恐怖三联征、髌骨、跟骨骨折病种包：只选侧别即生成整套，关键步骤齐全', () => {
  const textOf = state => Object.values(state.docs).flatMap(doc => Object.values(doc.slots).flatMap(slot => slot.segments.map(segment => segment.text))).join('\n');
  const make = id => { const state = freshCase('右侧'); Packs.apply(state, Packs.byId(id)); return state; };
  const cases = {
    'pack-guke-distal-radius': ['右桡骨远端骨折', /桡侧腕屈肌[\s\S]*掌侧锁定钢板[\s\S]*下尺桡关节/],
    'pack-guke-proximal-humerus': ['右肱骨近端骨折', /三角肌胸大肌入路[\s\S]*内侧距螺钉[\s\S]*缝线孔/],
    'pack-guke-terrible-triad': ['右肘关节恐怖三联征', /桡骨头假体[\s\S]*冠突[\s\S]*外侧副韧带复合体/],
    'pack-guke-patella': ['右髌骨骨折', /“8”字[\s\S]*屈膝至90°[\s\S]*支持带/],
    'pack-guke-calcaneus': ['右跟骨骨折', /跗骨窦[\s\S]*腓肠神经[\s\S]*Böhler角/]
  };
  for (const [id, [diagnosis, steps]] of Object.entries(cases)) {
    const state = make(id);
    assert.equal(state.facts.diagnosis, diagnosis, id);
    assert.match(segmentOf(state, 'operation', 'process').text, steps, id);
    assert.match(textOf(state), /手术时机|入院后第\d天/, id);
  }
  assert.match(textOf(make('pack-guke-calcaneus')), /胸腰椎[\s\S]*未见骨折/, '跟骨骨折排查腰椎');
});

test('按《洛克伍德成人骨折》各章补齐的病种包：只选侧别即生成整套，诊断与关键步骤齐全', () => {
  const make = id => { const state = freshCase('右侧'); Packs.apply(state, Packs.byId(id)); return state; };
  const cases = {
    'pack-guke-ac-joint': ['右肩锁关节脱位', /锁骨上神经[\s\S]*锁骨钩钢板[\s\S]*肩峰下间隙/],
    'pack-guke-scapula': ['右肩胛骨骨折', /冈下肌与小圆肌间隙[\s\S]*肩胛上神经[\s\S]*Schanz钉/],
    'pack-guke-clavicle': ['右锁骨骨折', /锁骨上神经[\s\S]*拉力螺钉[\s\S]*锁骨上方解剖锁定钢板/],
    'pack-guke-shoulder-instability': ['右肩关节复发性前脱位', /盂唇韧带复合体[\s\S]*锚钉/],
    'pack-guke-humeral-shaft': ['右肱骨干骨折', /劈开肱肌[\s\S]*桡神经[\s\S]*锁定加压钢板/],
    'pack-guke-distal-humerus': ['右肱骨远端骨折', /尺神经[\s\S]*“V”形截骨[\s\S]*尺神经前置/],
    'pack-guke-olecranon': ['右尺骨鹰嘴骨折', /尺神经[\s\S]*克氏针[\s\S]*“8”字/],
    'pack-guke-radial-head': ['右桡骨头骨折', /Kocher[\s\S]*外侧尺骨副韧带[\s\S]*无头加压螺钉/],
    'pack-guke-forearm-shaft': ['右尺桡骨干双骨折', /尺骨[\s\S]*Henry入路[\s\S]*桡骨弓/],
    'pack-guke-scaphoid': ['右腕舟骨骨折', /桡侧腕屈肌腱[\s\S]*驼背畸形[\s\S]*空心加压螺钉/],
    'pack-guke-metacarpal': ['右掌骨骨折', /腱固定试验[\s\S]*拉力螺钉[\s\S]*微型锁定钢板/],
    'pack-guke-cervical': ['C5/6双侧小关节脱位伴不完全性颈髓损伤（ASIA C级）', /运动诱发电位[\s\S]*切除C5\/6椎间盘[\s\S]*撑开[\s\S]*融合器[\s\S]*钢板/],
    'pack-guke-pelvic-ring': ['骨盆环损伤（耻骨联合分离，Young-Burgess APC-Ⅱ型）', /Pfannenstiel[\s\S]*膀胱[\s\S]*重建钢板/],
    'pack-guke-acetabulum': ['右髋臼后壁骨折伴髋关节后脱位', /Kocher-Langenbeck[\s\S]*坐骨神经[\s\S]*旋股内侧动脉[\s\S]*重建钢板/],
    'pack-guke-hip-dislocation': ['右髋关节后脱位', /股骨颈无骨折[\s\S]*Allis[\s\S]*同心圆复位/],
    'pack-guke-subtrochanteric': ['右股骨转子下骨折', /复位钳[\s\S]*颈干角[\s\S]*髓内钉/],
    'pack-guke-atypical-femur': ['右股骨非典型骨折', /外侧皮质[\s\S]*扩髓[\s\S]*长钉/],
    'pack-guke-femoral-shaft': ['右股骨干骨折', /梨状窝[\s\S]*扩髓[\s\S]*股骨颈/],
    'pack-guke-distal-femur': ['右股骨远端骨折', /外侧髌旁[\s\S]*关节面[\s\S]*锁定钢板/],
    'pack-guke-periprosthetic-femur': ['右全髋关节置换术后假体周围股骨骨折（Vancouver B1型）', /股骨柄[\s\S]*无松动[\s\S]*钢缆[\s\S]*锁定钢板/],
    'pack-guke-quadriceps-tendon': ['右股四头肌腱断裂', /Krackow[\s\S]*骨道[\s\S]*屈膝/],
    'pack-guke-knee-dislocation': ['右膝关节多发韧带损伤（膝关节脱位，Schenck KD-ⅢL型）', /后交叉韧带[\s\S]*前交叉韧带[\s\S]*腓总神经[\s\S]*后外侧/],
    'pack-guke-pilon': ['右胫骨Pilon骨折伴腓骨骨折', /腓骨后缘[\s\S]*腓肠神经[\s\S]*前内侧切口[\s\S]*距骨穹窿[\s\S]*植入[\s\S]*胫骨远端内侧锁定钢板/],
    'pack-guke-ankle': ['右三踝骨折', /俯卧位[\s\S]*腓肠神经[\s\S]*后踝[\s\S]*抗滑[\s\S]*仰卧位[\s\S]*空心拉力螺钉[\s\S]*外旋应力试验/],
    'pack-guke-talus': ['右距骨颈骨折（Hawkins Ⅱ型）', /前内侧切口[\s\S]*三角韧带深层[\s\S]*前外侧切口[\s\S]*Canale位[\s\S]*微型锁定钢板[\s\S]*全螺纹/],
    'pack-guke-lisfranc': ['右跖跗关节骨折脱位（Lisfranc损伤，Myerson B2型）', /足背动脉及腓深神经[\s\S]*Lisfranc螺钉[\s\S]*桥接钢板[\s\S]*克氏针[\s\S]*应力试验/]
  };
  for (const [id, [diagnosis, steps]] of Object.entries(cases)) {
    const pack = Packs.byId(id);
    assert.ok(pack?.ready, id);
    assert.equal(pack.extends, undefined, id + ' 是基础包');
    assert.equal(Packs.usesSide(pack), id !== 'pack-guke-cervical', id + ' 只有颈椎包不分左右');
    const state = make(id);
    assert.equal(state.facts.diagnosis, diagnosis, id);
    assert.match(segmentOf(state, 'operation', 'process').text, steps, id);
  }
});

test('第三组关联包：继承基础包，只在关联包里出现并发症或术式差异', () => {
  const textOf = state => Object.values(state.docs).flatMap(doc => Object.values(doc.slots).flatMap(slot => slot.segments.map(segment => segment.text))).join('\n');
  const make = id => { const state = freshCase('左侧'); Packs.apply(state, Packs.byId(id)); return state; };
  const pairs = [
    ['pack-guke-distal-radius', 'pack-guke-distal-radius-cts', /腕横韧带/, '左桡骨远端骨折伴左急性腕管综合征'],
    ['pack-guke-proximal-humerus', 'pack-guke-proximal-humerus-axillary', /三角肌未触及收缩/, '左肱骨近端骨折伴左腋神经损伤'],
    ['pack-guke-calcaneus', 'pack-guke-calcaneus-lumbar', /胸腰骶支具/, '左跟骨骨折伴L1椎体压缩骨折'],
    ['pack-guke-terrible-triad', 'pack-guke-terrible-triad-orif', /无头加压螺钉/, '左肘关节恐怖三联征']
  ];
  for (const [baseId, id, marker, diagnosis] of pairs) {
    assert.equal(Packs.byId(id).extends, baseId);
    assert.deepEqual(Packs.relatedOf(Packs.byId(id)).map(pack => pack.id), [baseId]);
    const base = make(baseId);
    const pack = make(id);
    assert.equal(pack.facts.diagnosis, diagnosis);
    assert.match(textOf(pack), marker, id);
    assert.doesNotMatch(textOf(base), marker, baseId);
  }
  assert.match(segmentOf(make('pack-guke-distal-radius-cts'), 'first', 'plan').text, /入院当天急诊/);
  assert.doesNotMatch(textOf(make('pack-guke-terrible-triad-orif')), /假体|Mason Ⅲ/);
});

test('按《洛克伍德成人骨折》补齐的关联包：继承基础包、互相列为关联，并发症或术式差异只在关联包里', () => {
  const textOf = state => Object.values(state.docs).flatMap(doc => Object.values(doc.slots).flatMap(slot => slot.segments.map(segment => segment.text))).join('\n');
  const make = id => { const state = freshCase('左侧'); Packs.apply(state, Packs.byId(id)); return state; };
  const pairs = [
    ['pack-guke-humeral-shaft', 'pack-guke-humeral-shaft-radial', /垂腕/, '左肱骨干骨折伴左桡神经损伤'],
    ['pack-guke-distal-humerus', 'pack-guke-distal-humerus-ulnar', /夹纸试验阳性/, '左肱骨远端骨折伴左尺神经损伤'],
    ['pack-guke-olecranon', 'pack-guke-olecranon-plate', /Mayo ⅡB/, '左尺骨鹰嘴粉碎性骨折'],
    ['pack-guke-radial-head', 'pack-guke-radial-head-arthroplasty', /桡骨头假体/, '左桡骨头粉碎性骨折'],
    ['pack-guke-forearm-shaft', 'pack-guke-forearm-shaft-open', /Gustilo/, '左尺桡骨干开放性双骨折（Gustilo Ⅱ型）'],
    ['pack-guke-scaphoid', 'pack-guke-scaphoid-proximal', /Lister结节/, '左腕舟骨近极骨折'],
    ['pack-guke-metacarpal', 'pack-guke-metacarpal-neck', /髓内克氏针/, '左第五掌骨颈骨折'],
    ['pack-guke-clavicle', 'pack-guke-clavicle-distal', /Neer/, '左锁骨远端骨折（Neer Ⅱ型）'],
    ['pack-guke-ac-joint', 'pack-guke-ac-joint-button', /带袢钢板/, '左肩锁关节脱位'],
    ['pack-guke-scapula', 'pack-guke-scapula-floating', /锁骨上方解剖锁定钢板/, '左肩胛颈骨折伴左锁骨骨折（漂浮肩）'],
    ['pack-guke-shoulder-instability', 'pack-guke-shoulder-latarjet', /喙突骨块/, '左肩关节复发性前脱位伴关节盂骨缺损'],
    ['pack-guke-cervical', 'pack-guke-cervical-traction', /颅骨牵引弓/, 'C5/6双侧小关节脱位伴不完全性颈髓损伤（ASIA C级）'],
    ['pack-guke-pelvic-ring', 'pack-guke-pelvic-ring-apc3', /骶髂螺钉/, '骨盆环损伤（耻骨联合分离伴左侧骶髂关节脱位，Young-Burgess APC-Ⅲ型）'],
    ['pack-guke-acetabulum', 'pack-guke-acetabulum-sciatic', /踝足支具/, '左髋臼后壁骨折伴髋关节后脱位及左坐骨神经损伤'],
    ['pack-guke-hip-dislocation', 'pack-guke-hip-dislocation-pipkin', /Pipkin Ⅰ型/, '左髋关节后脱位伴股骨头骨折（Pipkin Ⅰ型）'],
    ['pack-guke-atypical-femur', 'pack-guke-atypical-femur-incomplete', /预防性髓内钉/, '左股骨不完全性非典型骨折'],
    ['pack-guke-femoral-shaft', 'pack-guke-femoral-shaft-neck', /空心螺钉/, '左股骨干骨折合并同侧股骨颈骨折'],
    ['pack-guke-distal-femur', 'pack-guke-distal-femur-hoffa', /无头加压螺钉/, '左股骨远端骨折伴外髁冠状面（Hoffa）骨折'],
    ['pack-guke-periprosthetic-femur', 'pack-guke-periprosthetic-knee', /全膝关节置换/, '左全膝关节置换术后股骨远端假体周围骨折'],
    ['pack-guke-quadriceps-tendon', 'pack-guke-patellar-tendon', /环扎减张/, '左髌腱断裂'],
    ['pack-guke-knee-dislocation', 'pack-guke-knee-dislocation-peroneal', /肌电图/, '左膝关节多发韧带损伤（膝关节脱位，Schenck KD-ⅢL型）伴左腓总神经损伤'],
    ['pack-guke-pilon', 'pack-guke-pilon-staged', /外固定架/, '左胫骨Pilon骨折伴腓骨骨折'],
    ['pack-guke-ankle', 'pack-guke-ankle-syndesmosis', /三层皮质/, '左三踝骨折伴下胫腓联合损伤'],
    ['pack-guke-talus', 'pack-guke-talus-hawkins3', /内踝截骨/, '左距骨颈骨折伴距骨体脱位（Hawkins Ⅲ型）'],
    ['pack-guke-lisfranc', 'pack-guke-lisfranc-fusion', /融合/, '左跖跗关节脱位（单纯韧带型Lisfranc损伤，Myerson B2型）']
  ];
  for (const [baseId, id, marker, diagnosis] of pairs) {
    assert.equal(Packs.byId(id).extends, baseId);
    assert.deepEqual(Packs.relatedOf(Packs.byId(id)).map(pack => pack.id), [baseId]);
    assert.deepEqual(Packs.relatedOf(Packs.byId(baseId)).map(pack => pack.id), [id]);
    const base = make(baseId);
    const pack = make(id);
    assert.equal(pack.facts.diagnosis, diagnosis);
    assert.match(textOf(pack), marker, id);
    assert.doesNotMatch(textOf(base), marker, baseId);
  }
  // 基础包特有的所见不残留在关联包里。
  assert.doesNotMatch(textOf(make('pack-guke-patellar-tendon')), /髌骨位置偏低|Insall-Salvati指数0\.7/);
  assert.doesNotMatch(textOf(make('pack-guke-knee-dislocation-peroneal')), /足背伸、拇趾背伸有力/);
  assert.doesNotMatch(textOf(make('pack-guke-pilon-staged')), /跟骨骨牵引|跟骨牵引/);
  assert.doesNotMatch(textOf(make('pack-guke-ankle-syndesmosis')), /未置下胫腓螺钉/);
  assert.doesNotMatch(textOf(make('pack-guke-talus-hawkins3')), /Hawkins Ⅱ型|距下关节半脱位|斯氏针/);
  assert.doesNotMatch(textOf(make('pack-guke-lisfranc-fusion')), /fleck征|桥接钢板/);
  assert.match(segmentOf(make('pack-guke-lisfranc-fusion'), 'discharge', 'orders').text, /内固定无需常规取出/);
  // 负责人 2026-12-10：距骨 Hawkins Ⅲ型不做急诊手术，急诊闭合复位后与基础包一样消肿、皮肤出现皱褶后择期手术，仍做内踝截骨。
  const talus = make('pack-guke-talus-hawkins3');
  assert.doesNotMatch(textOf(talus), /急诊手术|急诊行|入院当日/);
  assert.match(segmentOf(talus, 'first', 'plan').text, /距骨体已复位至踝穴.*皮肤出现皱褶后行/);
  assert.match(segmentOf(talus, 'operation', 'process').text, /截骨块连同三角韧带向远端翻开/);
  // 负责人 2026-12-10：下胫腓联合用螺钉固定三层皮质，术后12周取出，取钉后完全负重。
  const ankle = make('pack-guke-ankle-syndesmosis');
  assert.doesNotMatch(textOf(ankle), /袢钢板|无需常规取出/);
  assert.match(segmentOf(ankle, 'operation', 'process').text, /腓骨两层皮质及胫骨外侧皮质.*固定三层皮质，不加压/);
  assert.match(segmentOf(ankle, 'discharge', 'orders').text, /取出下胫腓螺钉后完全负重[\s\S]*术后12周返院取出下胫腓螺钉/);
  // 负责人 2026-12-10：Pilon 分期写两份手术记录，一期跨踝关节外固定架固定，二期拆除外固定架、切开复位内固定，同一次住院。
  const pilon = make('pack-guke-pilon-staged');
  assert.equal(pilon.facts.treatmentName, '左胫骨Pilon骨折闭合复位跨踝关节外固定架固定术');
  assert.equal(pilon.facts.secondTreatmentName, '左跨踝关节外固定架拆除、胫骨Pilon骨折及腓骨骨折切开复位内固定术');
  const days = stage => Core.dailyKeys(pilon).filter(key => (pilon.docs[key].stage === 2 ? 2 : 1) === stage);
  assert.deepEqual(Core.docList(pilon), ['first', 'attending', 'discussion', 'preop', 'operation', 'postop', ...days(1),
    'discussion2', 'preop2', 'operation2', 'postop2', ...days(2), 'discharge']);
  assert.equal(segmentOf(pilon, 'discussion2', 'name').text, pilon.facts.secondTreatmentName);
  assert.deepEqual([days(1).length, days(2).length], [3, 3]);
  const exfix = segmentOf(pilon, 'operation', 'process').text;
  assert.match(exfix, /螺纹半针2枚[\s\S]*跟骨结节[\s\S]*由内向外置入5\.0mm贯穿针1枚[\s\S]*距骨位于胫骨下方/);
  assert.doesNotMatch(exfix, /锁定钢板|拉力螺钉|切开关节囊/);
  assert.match(segmentOf(pilon, 'operation2', 'process').text, /外固定架及针道一并消毒铺巾[\s\S]*胫骨远端内侧锁定钢板[\s\S]*拆除外固定架/);
  assert.equal(segmentOf(pilon, 'operation2', 'name').text, pilon.facts.secondTreatmentName);
  assert.equal(segmentOf(pilon, 'preop2', 'preDiagnosis').text, '左胫骨Pilon骨折伴腓骨骨折（跨踝关节外固定架固定术后）');
  assert.doesNotMatch(segmentOf(pilon, days(1)[2], 'record').text, /出院/, '一期术后第3天不出院');
  assert.match(segmentOf(pilon, 'discharge', 'course').text, /入院次日[\s\S]*外固定架固定术[\s\S]*入院后第12天[\s\S]*切开复位内固定术/);
  // 两次手术的麻醉方式各自选择。
  Packs.setPart(pilon, segmentOf(pilon, 'operation', 'anesthesia'), 0, '全身麻醉');
  assert.equal(segmentOf(pilon, 'preop', 'anesthesia').text, '全身麻醉');
  assert.equal(segmentOf(pilon, 'operation2', 'anesthesia').text, '腰硬联合麻醉');
});

test('神经损伤病种包统一写营养神经治疗：入院诊疗计划、术后处理、出院经过和出院医嘱', () => {
  const ids = ['pack-guke-tibial-plateau-peroneal', 'pack-guke-humeral-shaft-radial', 'pack-guke-distal-humerus-ulnar',
    'pack-guke-acetabulum-sciatic', 'pack-guke-knee-dislocation-peroneal'];
  for (const id of ids) {
    const state = freshCase('左侧');
    Packs.apply(state, Packs.byId(id));
    for (const [doc, slot] of [['first', 'plan'], ['postop', 'care'], ['discharge', 'course'], ['discharge', 'orders']]) {
      assert.match(segmentOf(state, doc, slot).text, /营养神经治疗/, id + ' ' + doc + '.' + slot);
    }
  }
});

test('院内格子写全：生成后仅术中诊断与指定手术指征依据需要实填', () => {
  // 负责人 2026-12-14：打开院内病历逐格粘贴，首次病程记录的中医各格、术前讨论意见、术前小结的手术禁忌都由病种包写好。
  const layout = Core.normalizeLayout(null);
  for (const pack of Packs.all().filter(item => /^pack-guke-/.test(item.id))) {
    const state = freshCase('左侧');
    Packs.apply(state, pack);
    for (const key of ['first', 'discussion', 'preop', 'operation', 'discharge', ...(pack.docs.preop2 ? ['discussion2', 'preop2'] : [])]) {
      const missing = Core.checkAll(state, state.docs[key], Core.layoutFields(layout, state.docs[key].type)).map(item => item.label);
      // 手术记录的术中诊断按术中实际所见填写，不预填，与术后首次病程记录同一个空（docs/writer-pack-authoring.md）。
      assert.deepEqual(missing.filter(label => label !== '术中诊断'), indicationInputs[pack.id]?.[key] ? ['手术指征'] : [], pack.id + ' ' + key);
    }
  }
});

test('首批指征：逐栏复制先补本例依据；结构化填写不被保存到下一例，两期依据不串用', () => {
  const fields = Core.layoutFields(Core.normalizeLayout(null), 'preop').filter(field => field.id === 'indication');
  for (const [id, stages] of Object.entries(indicationInputs)) {
    const state = freshCase('右侧');
    const pack = Packs.byId(id);
    Packs.apply(state, pack);
    const own = {choices: {}, texts: {}};
    for (const [key, label] of Object.entries(stages)) {
      const doc = state.docs[key];
      const segment = segmentOf(state, key, 'indication');
      const blank = segment.parts.findIndex(part => part.t === 'blank' && part.label === label);
      assert.ok(blank >= 0, id + ' ' + key);
      assert.equal(Core.documentText(state, doc, fields, {}).text, '');
      const phantom = key === 'preop2' ? '测试：二期复查影像所见' : '测试：本例初始评估所见';
      Packs.setPart(state, segment, blank, phantom);
      assert.deepEqual(Core.checkAll(state, doc, fields), []);
      assert.ok(Core.documentText(state, doc, fields, {}).text.includes(phantom));
      Packs.saveSlot(state, doc, 'indication', own);
      if (key === 'preop' && stages.preop2) {
        assert.match(segmentOf(state, 'preop2', 'indication').text, /【待填写：本例二期Pilon影像依据】/);
        assert.doesNotMatch(segmentOf(state, 'preop2', 'indication').text, /初始评估/);
        assert.match(segment.text, /一期跨踝关节外固定/);
      }
      if (key === 'preop2') assert.match(segment.text, /拆除外固定架|外固定架拆除/);
    }
    const next = freshCase('左侧');
    Packs.apply(next, pack, own.texts);
    for (const [key, label] of Object.entries(stages)) {
      const text = segmentOf(next, key, 'indication').text;
      assert.ok(text.includes(label));
      assert.doesNotMatch(text, /测试：/);
    }
  }
});

test('嵌在院内固定文字里的格子接得上：现病史结尾、诊疗计划序号、手术禁忌与注意事项', () => {
  const Common = globalThis.HajimiWriterPackCommon;
  const sets = Object.values(Common.tcm);
  for (const pack of Packs.all().filter(item => /^pack-guke-/.test(item.id))) {
    const {first, preop, discussion} = pack.docs;
    // 院内其后接「，今为求进一步诊治，以…收入我科。发病以来，神志清晰……」。
    assert.doesNotMatch(first.hpi, /收入院|转入我院|入院。|伤后神志|发病以来|[。；，]$/, pack.id + ' 现病史结尾：' + first.hpi.slice(-30));
    // 中医各格用共用内容，同一类病种写法一致。
    const set = sets.find(item => item.basis === first.tcmBasis);
    assert.ok(set, pack.id + ' 中医诊断依据取自共用内容');
    assert.equal(first.tcmDiagnosis, set.diagnosis, pack.id);
    assert.equal(first.tcmDifferential, set.differential, pack.id);
    const lines = first.plan.split('\n');
    lines.forEach((line, index) => assert.ok(line.startsWith((index + 1) + '. '), pack.id + ' 诊疗计划第 ' + (index + 1) + ' 条序号：' + line.slice(0, 20)));
    assert.equal(lines.at(-1).replace(/^\d+\. /, ''), set.plan, pack.id + ' 诊疗计划最后一条是中医治疗措施');
    for (const [key, doc] of [['preop', preop], ['preop2', pack.docs.preop2]]) {
      if (!doc) continue;
      assert.match(doc.contraindication, /，无手术禁忌。$/, pack.id + ' ' + key + ' 手术禁忌');
      assert.doesNotMatch(doc.contraindication, /已完成|沟通/, pack.id + ' ' + key + ' 准备与沟通写在注意事项');
      assert.doesNotMatch(doc.prep, /注意事项：/, pack.id + ' ' + key + ' 栏名已是注意事项');
    }
    // 基础包的讨论意见取自共用内容；关联包可按术式改个别字（如肩关节 Latarjet 术后用吊带）。
    if (pack.extends) assert.match(discussion.opinion, /^住院医师汇报病史：[\s\S]*\n讨论意见：[\s\S]*\n主持人总结：/, pack.id);
    else assert.ok(Object.values(Common.opinion).includes(discussion.opinion), pack.id + ' 讨论意见取自共用内容');
  }
  // 讨论意见后院内接「患者诊断明确……根据讨论意见拟实施{手术名称}」，讨论意见不再重复这句结论。
  for (const opinion of Object.values(Common.opinion)) assert.doesNotMatch(opinion, /诊断明确|无明显手术禁忌/);
  const html = fs.readFileSync(new URL('../writer.html', import.meta.url), 'utf8');
  assert.ok(html.indexOf('/writer-packs-common.js') < html.indexOf('/writer-packs-guke-'), '共用内容在病种包之前加载');
});

test('辅助检查在院内是一个格子：化验在前，影像居中，心电图在最后，连成一段', () => {
  // 负责人 2026-12-14：首次病程记录只有一个辅助检查格子；入院检验和心电图仍用同名选项。
  for (const pack of Packs.all().filter(item => /^pack-guke-/.test(item.id))) {
    const {aux} = pack.docs.first;
    assert.match(aux, /^\{\{#入院检验:/, pack.id + ' 辅助检查先写入院检验');
    assert.match(aux, /心电图示[^。]*。$/, pack.id + ' 心电图写在辅助检查最后');
    assert.doesNotMatch(aux, /\n/, pack.id + ' 辅助检查连成一段');
  }
  for (const [id, name, value] of [['pack-guke-patella', '入院检验', '血常规示白细胞轻度升高'], ['pack-guke-cervical', '心电图', '窦性心动过缓'],
    ['pack-guke-femoral-shaft', '心电图', '窦性心动过速']]) {
    const state = freshCase('右侧');
    Packs.apply(state, Packs.byId(id));
    const segment = segmentOf(state, 'first', 'aux');
    const index = segment.parts.findIndex(part => part.t === 'choice' && part.name === name);
    assert.ok(index >= 0, id + ' ' + name);
    Packs.setPart(state, segment, index, segment.parts[index].options.find(option => option.startsWith(value)));
    assert.match(segment.text, new RegExp(value), id);
  }
});

test('同一数值在多份文书里用同名选项，改一处全部跟着变', () => {
  const cases = [
    ['pack-guke-fnf-tha', '髋臼软骨', '轻度退变', [['first', 'aux'], ['attending', 'record']]],
    ['pack-guke-intertrochanteric', '尖顶距', '18mm', [['operation', 'process'], ['postop', 'surgery']]]
  ];
  for (const [id, name, value, places] of cases) {
    const state = freshCase('左侧');
    Packs.apply(state, Packs.byId(id));
    const [doc, slot] = places[0];
    const segment = segmentOf(state, doc, slot);
    const index = segment.parts.findIndex(part => part.t === 'choice' && part.name === name);
    assert.ok(index >= 0, id + ' ' + name);
    Packs.setPart(state, segment, index, value);
    for (const [otherDoc, otherSlot] of places) assert.match(segmentOf(state, otherDoc, otherSlot).text, new RegExp(value), id + ' ' + otherDoc + '.' + otherSlot);
  }
});

test('粗隆间骨折术后负重统一为按耐受负重', () => {
  const state = freshCase('左侧');
  Packs.apply(state, Packs.byId('pack-guke-intertrochanteric'));
  const all = Object.values(state.docs).flatMap(doc => Object.values(doc.slots).flatMap(slot => slot.segments.map(segment => segment.text))).join('\n');
  assert.doesNotMatch(all, /部分负重/);
  assert.match(all, /按耐受负重/);
});

test('我的默认：只记改过的选项（不记空里填的内容），下次生成时套用到未点过的选项', () => {
  const first = freshCase('左侧');
  Packs.apply(first, Packs.byId('pack-guke-intertrochanteric'));
  const op = segmentOf(first, 'operation', 'process');
  const nail = op.parts.findIndex(part => part.t === 'choice' && part.name === '内固定');
  Packs.setPart(first, op, nail, 'Gamma3髓内钉');
  const unnamed = op.parts.findIndex(part => part.t === 'choice' && !part.name && part.options.includes('2枚'));
  Packs.setPart(first, op, unnamed, '2枚');
  const own = {choices: {}, texts: {}};
  assert.equal(Packs.saveAll(first, own), 0, '只改选项时不另存整栏文字');
  assert.deepEqual(own.texts, {});
  const saved = own.choices;
  assert.equal(saved['#内固定'], 'Gamma3髓内钉');
  assert.equal(saved['operation.process.' + unnamed], '2枚');
  for (const value of Object.values(saved)) assert.equal(typeof value, 'string');
  assert.ok(Object.keys(saved).every(key => !/blank/.test(key)));

  const next = freshCase('右侧');
  Packs.apply(next, Packs.byId('pack-guke-intertrochanteric'));
  assert.equal(Packs.applyMyChoices(next, {...saved, '#不存在': 'x', '#麻醉方式': '不在选项里'}), 2);
  assert.match(segmentOf(next, 'operation', 'process').text, /Gamma3髓内钉[\s\S]*远端锁定螺钉2枚/);
  assert.match(segmentOf(next, 'postop', 'surgery').text, /Gamma3髓内钉/, '同名选项在其他文书也套用');
  const chosen = segmentOf(next, 'operation', 'process').parts[nail];
  assert.equal(chosen.touched, false, '套用后仍标为默认，提醒核对');
  assert.equal(Packs.applyMyChoices(next, saved), 0, '已套用过的不重复计数');
  assert.equal(Packs.applyMyChoices(freshCase('左侧'), saved), 0, '没有生成病种包时不套用');
});

test('我的默认：第一次和第二次手术同一位置的选项分开记，互不套用', () => {
  const pack = fixture({id: 'pack-mine-second', treatment: {kind: 'surgery', name: '{side}虚构一期术', second: '{side}虚构二期术'}, docs: {
    operation: {process: '行{treatment}，切口{{一期缝合|延期缝合}}。'},
    'postday-1': {record: '术后第1天：{{体温正常|低热}}。'},
    operation2: {process: '行{secondTreatment}，切口{{一期缝合|延期缝合}}。'},
    'postday2-1': {record: '术后第1天：{{体温正常|低热}}。'}
  }});
  assert.deepEqual(Packs.problems(pack), []);
  Packs.register([pack]);
  const first = freshCase('左侧');
  Packs.apply(first, Packs.byId('pack-mine-second'));
  const op2 = segmentOf(first, 'operation2', 'process');
  const closure = op2.parts.findIndex(part => part.t === 'choice');
  Packs.setPart(first, op2, closure, '延期缝合');
  const [day1] = Core.dailyKeys(first);
  assert.equal(first.docs[day1].stage, undefined);
  const record = segmentOf(first, day1, 'record');
  const fever = record.parts.findIndex(part => part.t === 'choice');
  Packs.setPart(first, record, fever, '低热');
  const own = {choices: {}, texts: {}};
  Packs.saveAll(first, own);
  const saved = own.choices;
  assert.deepEqual(saved, {['operation2.process.' + closure]: '延期缝合', ['postday-1.record.' + fever]: '低热'});

  const next = freshCase('右侧');
  Packs.apply(next, Packs.byId('pack-mine-second'));
  assert.equal(Packs.applyMyChoices(next, saved), 2);
  const [next1, next21] = Core.dailyKeys(next);
  assert.deepEqual([next.docs[next1].stage, next.docs[next21].stage], [undefined, 2]);
  assert.match(segmentOf(next, 'operation2', 'process').text, /切口延期缝合/);
  assert.match(segmentOf(next, 'operation', 'process').text, /切口一期缝合/, '第二次手术的选项不套用到第一次');
  assert.match(segmentOf(next, next1, 'record').text, /低热/);
  assert.match(segmentOf(next, next21, 'record').text, /体温正常/, '第一次手术后的选项不套用到第二次');
  assert.equal(Packs.applyMyChoices(next, {['operation.process.' + closure]: '延期缝合'}), 1, '第一次手术的键不变，已存的我的默认照常套用');
});

test('我的默认里自己写的栏：病种包原文与模板互转不走样', () => {
  for (const pack of Packs.all()) {
    for (const template of [pack.diagnosis, pack.treatment.name || '', pack.treatment.second || '', ...Object.values(pack.docs).flatMap(Object.values)]) {
      assert.equal(Packs.partsTemplate(Packs.parse(template)), template, pack.id + '：' + template.slice(0, 30));
    }
  }
  const parts = Packs.parse('{side}侧{{#程度:轻度|中度}}肿胀，{{|伴渗液}}，活动度{{?活动度}}。');
  Packs.setPart(freshCase(), {parts}, parts.findIndex(part => part.name === '程度'), '中度');
  assert.equal(Packs.partsTemplate(parts), '{side}侧{{#程度:中度|轻度}}肿胀，{{|伴渗液}}，活动度{{?活动度}}。', '当前选项成为默认，空仍是空');
});

test('我的默认里自己写的栏：侧别转成 {side}、另一侧转成 {otherSide}，不表示侧别的左右和【待填写】照原样', () => {
  assert.equal(Packs.toTemplate('左膝疼痛，右膝无异常，左右对称。', '左侧'), '{side}膝疼痛，{otherSide}膝无异常，左右对称。');
  assert.equal(Packs.toTemplate('右肘疼痛。心电图示完全性右束支传导阻滞，电轴左偏；予左氧氟沙星；核左移。', '右侧'),
    '{side}肘疼痛。心电图示完全性右束支传导阻滞，电轴左偏；予左氧氟沙星；核左移。');
  assert.equal(Packs.toTemplate('双膝疼痛，左膝为重。', '双侧'), '双膝疼痛，左膝为重。', '双侧不转换（单独保存）');
  assert.equal(Packs.toTemplate('病程【待填写：病程】，{x}', '左侧'), '病程{{?病程}}，｛x｝', '【待填写】恢复为空，花括号不当成模板');
  assert.equal(Packs.toTemplate('左膝疼痛。', '不适用'), '左膝疼痛。');
});

test('我的默认里自己写的栏：逐栏保存，下次生成时代替病种包原文，左右侧通用、双侧单独保存', () => {
  Packs.register([fixture({id: 'pack-own', docs: {
    first: {complaint: '{side}膝疼痛{{3年|5年}}', hpi: '患者{side}膝疼痛。', specialty: '{side}膝{{轻度|中度}}肿胀。', diagnosis: '{diagnosis}'},
    'postday-1': {record: '术后第1天。'}
  }})]);
  const pack = Packs.byId('pack-own');
  const own = {choices: {}, texts: {}};
  const first = freshCase('左侧');
  Packs.apply(first, pack);
  // 只改选项的栏只记选项；没改的栏不存。
  const complaint = segmentOf(first, 'first', 'complaint');
  Packs.setPart(first, complaint, 2, '5年');
  assert.deepEqual(Packs.saveSlot(first, first.docs.first, 'complaint', own), {kind: 'choices', count: 1});
  assert.deepEqual(own, {choices: {'first.complaint.2': '5年'}, texts: {}});
  assert.deepEqual(Packs.saveSlot(first, first.docs.first, 'specialty', own), {kind: 'choices', count: 0});
  // 改成自由编辑后自己写的：记整栏，侧别转成 {side}。
  const hpi = segmentOf(first, 'first', 'hpi');
  Packs.detach(hpi);
  Core.setSegmentText(first.docs.first, 'hpi', hpi.id, '患者左膝疼痛加重，右膝无不适。');
  assert.deepEqual(Packs.saveSlot(first, first.docs.first, 'hpi', own), {kind: 'text', count: 1});
  assert.equal(own.texts['first.hpi'], '患者{side}膝疼痛加重，{otherSide}膝无不适。');
  // 病种包里没有的栏也能存；手动添加的日常病程存一份，之后每加一份都填上。
  Core.setSegmentText(first.docs.operation, 'intraDiagnosis', Core.firstSegment(first, first.docs.operation, 'intraDiagnosis').id, '左膝骨关节炎');
  assert.equal(Packs.saveSlot(first, first.docs.operation, 'intraDiagnosis', own).kind, 'text');
  const daily = Core.addDoc(first, 'daily');
  Core.setSegmentText(first.docs[daily], 'record', Core.firstSegment(first, first.docs[daily], 'record').id, '今日查房，左膝切口干燥。');
  assert.equal(Packs.saveSlot(first, first.docs[daily], 'record', own).kind, 'text');
  assert.equal(own.texts['daily.record'], '今日查房，{side}膝切口干燥。');

  // 右侧病例：自己写的栏代替原文并换成右侧，改过的选项照常套用，其余用病种包原文。
  const next = freshCase('右侧');
  const result = Packs.apply(next, pack, own.texts);
  assert.equal(result.mine, 2);
  assert.equal(Packs.applyMyChoices(next, own.choices), 1);
  assert.equal(segmentOf(next, 'first', 'hpi').text, '患者右膝疼痛加重，左膝无不适。');
  assert.equal(segmentOf(next, 'first', 'hpi').own, true);
  assert.equal(segmentOf(next, 'first', 'complaint').text, '右膝疼痛5年');
  assert.equal(segmentOf(next, 'first', 'specialty').text, '右膝轻度肿胀。');
  assert.equal(segmentOf(next, 'operation', 'intraDiagnosis').text, '右膝骨关节炎');
  const added = Core.addDoc(next, 'daily');
  assert.equal(Packs.fillDaily(next, added, own.texts), 1);
  assert.equal(segmentOf(next, added, 'record').text, '今日查房，右膝切口干燥。');
  assert.equal(Packs.fillDaily(next, added, own.texts), 0, '已有内容不覆盖');
  next.facts.side = '左侧';
  Packs.refresh(next);
  assert.equal(segmentOf(next, 'first', 'hpi').text, '患者左膝疼痛加重，右膝无不适。', '改侧别后跟着换');
  // 再次保存来自自己写的栏：仍记整栏；改回与病种包原文一样时清除。
  assert.equal(Packs.saveSlot(next, next.docs.first, 'hpi', own).kind, 'text');
  assert.equal(own.texts['first.hpi'], '患者{side}膝疼痛加重，{otherSide}膝无不适。');
  const back = segmentOf(next, 'first', 'hpi');
  Packs.detach(back);
  Core.setSegmentText(next.docs.first, 'hpi', back.id, '患者左膝疼痛。');
  assert.deepEqual(Packs.saveSlot(next, next.docs.first, 'hpi', own), {kind: 'pack', count: 0});
  assert.equal('first.hpi' in own.texts, false);
  // 已有内容的栏生成时不动。
  const kept = freshCase('左侧');
  Core.setSegmentText(kept.docs.operation, 'intraDiagnosis', Core.firstSegment(kept, kept.docs.operation, 'intraDiagnosis').id, '虚构术中诊断');
  assert.equal(Packs.apply(kept, pack, own.texts).mine, 0);
  assert.equal(segmentOf(kept, 'operation', 'intraDiagnosis').text, '虚构术中诊断');

  // 双侧病例另存一份，只用于双侧；双侧没有单独保存时用左右侧那份。
  const both = freshCase('双侧');
  Packs.apply(both, pack, own.texts);
  assert.equal(segmentOf(both, 'operation', 'intraDiagnosis').text, '双膝骨关节炎');
  const spec = segmentOf(both, 'first', 'specialty');
  Packs.detach(spec);
  Core.setSegmentText(both.docs.first, 'specialty', spec.id, '双膝内翻畸形，左膝为重。');
  assert.equal(Packs.saveSlot(both, both.docs.first, 'specialty', own).kind, 'text');
  assert.equal(own.texts['first.specialty@双'], '双膝内翻畸形，左膝为重。');
  assert.equal('first.specialty' in own.texts, false);
  const left = freshCase('左侧');
  Packs.apply(left, pack, own.texts);
  assert.equal(segmentOf(left, 'first', 'specialty').text, '左膝轻度肿胀。', '左右侧病例不用双侧那份');
  const both2 = freshCase('双侧');
  Packs.apply(both2, pack, own.texts);
  assert.equal(segmentOf(both2, 'first', 'specialty').text, '双膝内翻畸形，左膝为重。');
});

test('我的默认里自己写的栏：主要诊断和术式可保存，生成时代替病种包原文并随侧别更新', () => {
  const pack = Packs.byId('pack-own');
  const own = {choices: {}, texts: {}};
  const first = freshCase('左侧');
  Packs.apply(first, pack);
  assert.deepEqual(Packs.saveCase(first, 'diagnosis', own), {kind: 'pack', count: 0}, '没改过的不存');
  first.facts.diagnosis = '左膝关节骨性关节炎';
  assert.deepEqual(Packs.saveCase(first, 'diagnosis', own), {kind: 'text', count: 1});
  assert.equal(own.texts['case.diagnosis'], '{side}膝关节骨性关节炎');
  const next = freshCase('右侧');
  Packs.apply(next, pack, own.texts);
  assert.equal(next.facts.diagnosis, '右膝关节骨性关节炎');
  assert.equal(segmentOf(next, 'first', 'diagnosis').text, '右膝关节骨性关节炎');
  next.facts.side = '左侧';
  Packs.refresh(next);
  assert.equal(next.facts.diagnosis, '左膝关节骨性关节炎', '仍是生成的诊断随侧别更新');
  assert.equal(Packs.saveCase(next, 'diagnosis', own).kind, 'text', '再次保存仍记同一模板');
  assert.equal(own.texts['case.diagnosis'], '{side}膝关节骨性关节炎');
  // 全部保存：主要诊断、术式和各栏一起存；手动添加的日常病程不在内。
  const all = {choices: {}, texts: {}};
  next.facts.treatmentName = '左虚构术（改）';
  const daily = Core.addDoc(next, 'daily');
  Core.setSegmentText(next.docs[daily], 'record', Core.firstSegment(next, next.docs[daily], 'record').id, '虚构病程');
  assert.equal(Packs.saveAll(next, all), 2);
  assert.deepEqual(all.texts, {'case.diagnosis': '{side}膝关节骨性关节炎', 'case.treatment': '{side}虚构术（改）'}, '仍按病种包原文的栏不另存，诊断栏仍引用主要诊断');
});

test('术后首次病程记录按院内模板：生命体征之前是手术简要情况，之后是术后观察及处理；术中诊断与手术记录填一次', () => {
  for (const pack of Packs.all().filter(item => /^pack-guke-/.test(item.id))) {
    for (const [postop, operation, stage] of [['postop', 'operation', ''], ...(pack.docs.postop2 ? [['postop2', 'operation2', '二期']] : [])]) {
      const {surgery, care} = pack.docs[postop];
      const where = pack.id + ' ' + postop;
      assert.deepEqual(Object.keys(pack.docs[postop]), ['surgery', 'care'], where);
      assert.ok(surgery.startsWith('患者于今日{{?' + stage + '手术起止时间}}在'), where + ' 开头：' + surgery.slice(0, 30));
      assert.match(surgery, new RegExp('下[^。]*行\\{(second)?[tT]reatment\\}[^。]*。术中诊断：\\{\\{\\?' + stage + '术中诊断\\}\\}。手术简要经过：'), where);
      assert.equal(surgery.split('（详见手术记录）').length, 2, where + ' 写一次详见手术记录');
      assert.match(surgery, /术毕安返病房，神志清楚[^。]*。$/, where + ' 结尾：' + surgery.slice(-30));
      assert.doesNotMatch(surgery, /生命体征/, where + ' 生命体征在院内格子里写');
      assert.match(care, /^术后需密切观察[^\n]+。术后给予[^\n]+。$/, where + '：' + care.slice(0, 30));
      assert.equal(pack.docs[operation].intraDiagnosis, '{{?' + stage + '术中诊断}}', where);
    }
  }
  const state = freshCase('左侧');
  Packs.apply(state, Packs.byId('pack-guke-pilon-staged'));
  const intra = segmentOf(state, 'operation', 'intraDiagnosis');
  assert.equal(Packs.setPart(state, intra, 0, '虚构术中诊断').length, 2, '手术记录填了，术后首程跟着有');
  assert.match(segmentOf(state, 'postop', 'surgery').text, /术中诊断：虚构术中诊断。/);
  assert.match(segmentOf(state, 'postop2', 'surgery').text, /术中诊断：【待填写：二期术中诊断】。/, '第二次手术分开填');
  assert.equal(Core.docDef('postop').fields.find(field => field.id === 'vitals').kind, 'lock');
});

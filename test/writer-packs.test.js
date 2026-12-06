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
    admission: {specialty: '{side}侧{{轻度|中度|重度}}肿胀，压痛{{阳性|阴性}}，活动度{{?活动度}}。', diagnosis: '{diagnosis}'},
    first: {plan: '1. 拟行{treatment}。\n2. {{|术前宣教。}}'},
    'postday-1': {exam: '术后第1天：切口{{干燥|渗液}}。'},
    'postday-3': {exam: '术后第3天：{{?当日情况}}。'}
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
    docs: {nope: {a: 'x'}, admission: {identity: 'x', hpi: '', specialty: '{{未闭合', exam: '{foo}'}, 'postday-0': {exam: 'x'}}}));
  for (const pattern of [/须以 pack- 开头/, /缺少 title/, /缺少 diagnosis/, /treatment\.kind/, /文书 nope/, /admission\.identity/,
    /admission\.hpi 内容为空/, /未配对/, /只能引用/, /postday-0/, /source\.author/, /source\.review/]) {
    assert.ok(bad.some(message => pattern.test(message)), String(pattern));
  }
  const medical = Packs.problems(fixture({treatment: {kind: 'medical'}, docs: {operation: {process: 'x'}, 'postday-1': {exam: 'x'}}}));
  assert.ok(medical.some(message => /手术文书 operation/.test(message)));
  assert.ok(medical.some(message => /非手术病种包不能写 postday-1/.test(message)));
  assert.deepEqual(Packs.register([fixture({id: 'pack-dup'}), fixture({id: 'pack-dup'})]), ['pack-dup：id 重复']);
});

test('一键生成整套：设定主体，装上术后病程，只填空白栏', () => {
  Packs.register([fixture()]);
  const state = freshCase();
  state.docs.first.slots.plan = {segments: [], na: false};
  Core.addSegment(state, state.docs.first, 'plan', {text: '已手写的计划'});
  const result = Packs.apply(state, Packs.byId('pack-fixture'));
  assert.deepEqual(result, {filled: 4, skipped: 1});
  assert.equal(state.facts.diagnosis, '右虚构病');
  assert.equal(state.facts.treatmentName, '右虚构术');
  assert.equal(state.facts.treatmentKind, 'surgery');
  assert.deepEqual(state.docs.first.slots.plan.segments.map(segment => segment.text), ['已手写的计划'], '已有内容的栏不覆盖');
  assert.equal(segmentOf(state, 'admission', 'specialty').text, '右侧轻度肿胀，压痛阳性，活动度【待填写：活动度】。');
  assert.equal(segmentOf(state, 'admission', 'diagnosis').text, '右虚构病');
  const post = Core.dailyKeys(state).map(key => state.docs[key].postDay);
  assert.deepEqual(post, [1, 3]);
  // 再生成一次不重复装术后病程，也不覆盖。
  assert.deepEqual(Packs.apply(state, Packs.byId('pack-fixture')), {filled: 0, skipped: 5});
  assert.deepEqual(Core.dailyKeys(state).map(key => state.docs[key].postDay), [1, 3]);
});

test('改选项和填空：文字随之更新，点过的选项不再算默认；【待填写】未补不能核对', () => {
  const state = freshCase();
  Packs.apply(state, Packs.byId('pack-fixture'));
  const doc = state.docs.admission;
  const field = Core.layoutFields(Core.normalizeLayout(null), 'admission').find(item => item.id === 'specialty');
  const segment = segmentOf(state, 'admission', 'specialty');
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
  assert.equal(segmentOf(state, 'admission', 'diagnosis').text, '左虚构病');
  assert.equal(Core.fieldStatus(state, doc, field), 'pending');
  // 手动改过的主要诊断不再随侧别自动改。
  state.facts.diagnosis = '手改诊断';
  state.facts.side = '右侧';
  Packs.refresh(state);
  assert.equal(state.facts.diagnosis, '手改诊断');
  assert.equal(segmentOf(state, 'admission', 'diagnosis').text, '手改诊断');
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
  state.docs.first.slots.plan.segments = [];
  const parts = Packs.parse('1. 拟行{treatment}。{{|另加宣教。}}');
  Core.addSegment(state, state.docs.first, 'plan', {module: 'pack:test', parts, text: Packs.render(parts, state.facts)});
  const segment = state.docs.first.slots.plan.segments[0];
  assert.equal(segment.text, '1. 拟行右虚构术。');
  Packs.setPart(state, segment, 3, '另加宣教。');
  assert.equal(segment.text, '1. 拟行右虚构术。另加宣教。');
  assert.equal(Packs.usesSide(Packs.byId('pack-fixture')), true);
});

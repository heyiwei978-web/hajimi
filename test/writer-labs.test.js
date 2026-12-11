import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

// 病历书写台：化验单原文整理（js/writer-labs.js）。全部使用虚构数值。
await import('../js/writer-labs.js');
const Labs = globalThis.HajimiWriterLabs;
const source = fs.readFileSync(new URL('../js/writer-labs.js', import.meta.url), 'utf8');

// 虚构化验单：表格复制（制表符分隔）、中英文名混排、↑↓/H/L 标记、参考范围、上限型参考值。
const SAMPLE = [
  '序号\t项目名称\t结果\t单位\t参考范围',
  '1\t白细胞计数(WBC)\t11.20\t10^9/L\t3.50--9.50',
  '2\t中性粒细胞百分比(NEUT%)\t82.5\t%\t40.0--75.0',
  '3\t中性粒细胞计数(NEUT#)\t9.24\t10^9/L\t1.80--6.30',
  '4\t血红蛋白(HGB)\t98\tg/L\t↓\t130--175',
  '5\t血小板计数(PLT)\t215\t10^9/L\t125--350',
  '凝血酶原时间 PT 12.1 秒 9.4-12.5',
  '凝血酶原活动度 95 % 70-130',
  'APTT 28.0 s 25.1-36.5',
  'D-二聚体 2.30 mg/L FEU H <0.55',
  '钾 K+ 3.2 mmol/L L 3.5～5.3',
  'CK 120 U/L 38-174',
  'CK-MB 15 U/L 0-25',
  '糖化血红蛋白 HbA1c 6.1 % 4.0-6.0',
  '降钙素原 <0.05 ng/ml <0.5',
  '尿常规：隐血 阴性',
  ''
].join('\n');

test('识别常见化验单格式：中英文名、单位换写、↑↓ 与参考范围判断', () => {
  const {items, unknown} = Labs.parse(SAMPLE);
  const by = Object.fromEntries(items.map(item => [item.name, item]));
  assert.deepEqual({...by['白细胞']}, {name: '白细胞', group: '血常规', value: '11.20', unit: '×10⁹/L', flag: '↑', judged: true});
  assert.equal(by['中性粒细胞计数'].unit, '×10⁹/L');
  assert.equal(by['中性粒细胞百分比'].flag, '↑');
  assert.equal(by['血红蛋白'].flag, '↓', '原文箭头');
  assert.equal(by['血小板'].flag, '', '范围内不标');
  assert.equal(by['凝血酶原时间'].unit, 's', '秒换成 s');
  assert.equal(by['凝血酶原活动度'].value, '95', 'PT 活动度不当成 PT');
  assert.equal(by['活化部分凝血活酶时间'].value, '28.0');
  assert.equal(by['D-二聚体'].flag, '↑');
  assert.equal(by['钾'].flag, '↓', '英文 L 标记');
  assert.equal(by['肌酸激酶'].value, '120', 'CK 与 CK-MB 分开');
  assert.equal(by['肌酸激酶同工酶'].value, '15');
  assert.equal(by['糖化血红蛋白'].flag, '↑');
  assert.ok(!by['血红蛋白'] || by['血红蛋白'].value === '98', '糖化血红蛋白不当成血红蛋白');
  assert.equal(by['降钙素原'].value, '<0.05');
  assert.equal(by['降钙素原'].unit, 'ng/mL');
  assert.equal(by['降钙素原'].flag, '');
  assert.deepEqual(unknown, ['序号\t项目名称\t结果\t单位\t参考范围', '尿常规：隐血 阴性']);
});

test('整理成病历句子：按分组排列；只写异常项时补「余所列项目在参考范围内」', () => {
  const {items} = Labs.parse(SAMPLE);
  const all = Labs.sentence(items, 'all');
  assert.match(all.text, /^血常规示白细胞11\.20×10⁹\/L↑，中性粒细胞百分比82\.5%↑，中性粒细胞计数9\.24×10⁹\/L↑，血红蛋白98g\/L↓，血小板215×10⁹\/L；/);
  assert.match(all.text, /；凝血功能示凝血酶原时间12\.1s，凝血酶原活动度95%，活化部分凝血活酶时间28\.0s，D-二聚体2\.30mg\/L FEU↑；/);
  assert.match(all.text, /；炎症指标示降钙素原<0\.05ng\/mL；|炎症指标示降钙素原<0\.05ng\/mL/);
  assert.ok(all.text.indexOf('炎症指标') < all.text.indexOf('凝血功能'), '分组顺序固定');
  assert.match(all.text, /。$/);
  assert.equal(all.note, '');
  const abnormal = Labs.sentence(items, 'abnormal');
  assert.match(abnormal.text, /^血常规示白细胞11\.20×10⁹\/L↑，中性粒细胞百分比82\.5%↑，中性粒细胞计数9\.24×10⁹\/L↑，血红蛋白98g\/L↓；凝血功能示D-二聚体2\.30mg\/L FEU↑；电解质示钾3\.2mmol\/L↓；血糖示糖化血红蛋白6\.1%↑，余所列项目在参考范围内。$/);
});

test('原文没有参考范围或标记时不判断异常，并提示核对', () => {
  const {items} = Labs.parse('白细胞 6.5\n血红蛋白 128 g/L\n血小板 210');
  assert.ok(items.every(item => item.flag === '' && item.judged === false));
  assert.equal(Labs.sentence(items, 'all').text, '血常规示白细胞6.5×10⁹/L，血红蛋白128g/L，血小板210×10⁹/L。');
  assert.match(Labs.sentence(items, 'all').note, /无法|未标注/);
  const abnormal = Labs.sentence(items, 'abnormal');
  assert.equal(abnormal.text, '');
  assert.match(abnormal.note, /无法判断/);
  assert.equal(Labs.sentence(Labs.parse('白细胞 6.5 3.5-9.5').items, 'abnormal').text, '所列检验项目均在参考范围内。');
  assert.deepEqual(Labs.parse(''), {items: [], unknown: []});
  assert.equal(Labs.sentence([], 'all').text, '');
});

test('解析模块不保存、不联网、不写控制台', () => {
  assert.doesNotMatch(source, /localStorage|sessionStorage|fetch\(|XMLHttpRequest|console\.|innerHTML/);
});

import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import {runInNewContext} from 'node:vm';

const context = {
  document: {getElementById: () => null},
  HajimiOrthoExamScenarios: [{
    id: 'fixture-exam', label: '示例情境', region: '示例部位', group: '示例分组', aliases: 'ACL',
    example: '可见局部肿胀。', items: [{name: '触诊项目', kind: 'present'}, {name: '活动项目', kind: 'movement'}]
  }]
};
runInNewContext(readFileSync(new URL('../js/ortho-exam.js', import.meta.url), 'utf8'), context);
const {exampleExam, formatExam, matchesScenario} = context.HajimiOrthoExam;

test('空白查体和未选侧别无正文；不会写入拟诊或默认正常结果', () => {
  assert.equal(formatExam('hip-fracture', 'left', {left: {inspection: '   '}}), '');
  assert.equal(formatExam('hip-fracture', '', {left: {pulse: '减弱'}}), '');
  assert.equal(formatExam('', 'left', {left: {pulse: '减弱'}}), '');
});

test('左右侧结果独立，选择双侧也不会复制单侧所见', () => {
  const exam = {left: {pulse: '减弱'}, right: {inspection: '肿胀'}};
  assert.equal(formatExam('ankle-fracture', 'right', exam), '右侧踝部查体：视诊：肿胀。');
  assert.equal(formatExam('ankle-fracture', 'both', exam),
    '左侧踝部查体：远端动脉搏动：减弱。\n右侧踝部查体：视诊：肿胀。');
  assert.equal(formatExam('ankle-fracture', 'both', {left: exam.left}),
    '左侧踝部查体：远端动脉搏动：减弱。');
});

test('ROM 只使用实际录入，特殊试验仅输出本模板的显式结果', () => {
  const exam = {right: {'屈曲主动': '0°–90°', '屈曲被动': '0°–100°', '屈曲疼痛': '疼痛',
    'Lachman 试验': '阳性', '前抽屉试验': '未检查', '后抽屉试验': '阴性', 'Thompson 试验': '阳性'}};
  assert.equal(formatExam('knee', 'right', exam),
    '右侧膝关节查体：活动度屈曲：主动0°–90°、被动0°–100°、疼痛；特殊试验：Lachman 试验（＋）、后抽屉试验（－）。');
  assert.equal(formatExam('ankle-fracture', 'right', exam), '');
});


test('情境名称和提示不进正文，逐项保留客观结果、未查原因和自填细节', () => {
  const exams = {left: {'item-0': '有', 'item-detail-0': '范围约2 cm', 'item-1': '暂缓检查', 'item-detail-1': '尚未解除制动'},
    right: {'item-0': '未记录', 'item-detail-1': '记录其他表现', pulse: '可触及'}};
  assert.equal(formatExam('fixture-exam', 'both', exams),
    '左侧示例部位查体：触诊项目：有，范围约2 cm；活动项目：暂缓检查，尚未解除制动。\n右侧示例部位查体：活动项目：记录其他表现。');
  assert.equal(formatExam('fixture-exam', 'right', {right: {'item-0': '默认正常'}}), '');
});

test('情境搜索支持全角关键词和检查项目，全部搜索词均需匹配', () => {
  const [scenario] = context.HajimiOrthoExamScenarios;
  assert.equal(matchesScenario(scenario, 'ａｃｌ 触诊'), true);
  assert.equal(matchesScenario(scenario, 'ａｃｌ 不存在'), false);
});


test('选择病种立即返回查体范例，单侧标记跟随选择且双侧只保留单份范例', () => {
  assert.equal(exampleExam('fixture-exam', ''), '患侧示例部位查体：可见局部肿胀。');
  assert.equal(exampleExam('fixture-exam', 'right'), '右侧示例部位查体：可见局部肿胀。');
  assert.equal(exampleExam('fixture-exam', 'both'), '患侧示例部位查体：可见局部肿胀。');
  assert.equal(exampleExam('other', 'left'), '');
  assert.equal(formatExam('fixture-exam', 'left', {left: {}}), '');
});

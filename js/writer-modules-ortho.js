/* 书写台配件：骨科专科查体（改版 M2 框架）。
   框架由 Claude 搭建；各部位的活动度、特殊试验等内容由 GPT 按 docs/writer-module-authoring.md 补写，
   补完并经负责人审核后把 ready 改为 true。ready 为 false 的配件在书写台里显示为「内容待补」，不能装。
   这里只定义查体项目和可选值，不含任何病例的查体结果。 */
(() => {
  'use strict';
  const Modules = globalThis.HajimiWriterModules;
  // 查体配件可装的槽位：入院专科情况、术后首程观察、日常病程查体、出院情况。
  const EXAM_SLOTS = Object.freeze([
    {doc: 'admission', slot: 'specialty'},
    {doc: 'postop', slot: 'watch'},
    {doc: 'daily', slot: 'exam'},
    {doc: 'discharge', slot: 'status'}
  ]);

  // 各部位共用的查体项目（视诊、触诊、肌力、感觉、血运、皮温）。部位特有的活动度和特殊试验由 motions、tests 给出。
  function limbExam({id, title, region, motions = [], tests = [], inspection = ['肿胀', '瘀斑', '畸形', '皮肤破损', '水疱'], ready = false, source}) {
    const params = [
      {id: 'inspection', label: '视诊所见', type: 'multi', choices: inspection},
      {id: 'inspectionOther', label: '视诊补充', type: 'text'},
      {id: 'tenderness', label: '压痛部位', type: 'text'},
      ...motions.map(motion => ({id: 'rom' + motion.id, label: motion.name + '活动度', type: 'number', unit: '°'})),
      ...tests.map(test => ({id: 'test' + test.id, label: test.name, type: 'choice', choices: ['阳性', '阴性']})),
      {id: 'motor', label: '肌力', type: 'choice', choices: ['M5', 'M4', 'M3', 'M2', 'M1', 'M0']},
      {id: 'motorNote', label: '肌力部位或补充', type: 'text'},
      {id: 'sensation', label: '感觉', type: 'choice', choices: ['正常', '减退', '消失', '异常感觉']},
      {id: 'pulse', label: '远端动脉搏动', type: 'choice', choices: ['可触及', '减弱', '未触及']},
      {id: 'crt', label: '毛细血管再充盈', type: 'choice', choices: ['≤2 秒', '>2 秒']},
      {id: 'skin', label: '皮肤颜色及皮温', type: 'choice', choices: ['正常', '苍白', '发绀', '皮温升高', '皮温降低']}
    ];
    const lines = [
      '视诊：{inspection}',
      '视诊补充：{inspectionOther}',
      '压痛：{tenderness}',
      ...motions.map(motion => motion.name + '{rom' + motion.id + '}'),
      ...tests.map(test => test.name + '{test' + test.id + '}'),
      '肌力{motor}',
      '肌力补充：{motorNote}',
      '感觉{sensation}',
      '远端动脉搏动{pulse}',
      '毛细血管再充盈{crt}',
      '皮肤颜色及皮温{skin}'
    ];
    return {id, title, category: 'exam', treatment: 'any', side: true, slots: EXAM_SLOTS, params,
      output: {prefix: '{side}' + region, joiner: '，', end: '。', lines}, ready, source};
  }

  const claude = {author: 'Claude（框架）', review: '待负责人审核'};
  const errors = Modules.register([
    // 已有内容：沿用站内骨科查体书写器（#177）膝关节模板的活动度和特殊试验。
    limbExam({id: 'ortho-exam-knee', title: '膝关节查体', region: '膝关节',
      motions: [{id: 'Flex', name: '屈曲'}, {id: 'Ext', name: '伸直'}],
      tests: [{id: 'Lachman', name: 'Lachman 试验'}, {id: 'AnteriorDrawer', name: '前抽屉试验'},
        {id: 'PosteriorDrawer', name: '后抽屉试验'}, {id: 'McMurray', name: 'McMurray 试验'}],
      ready: true, source: {author: 'Claude，按站内骨科查体书写器（#177）膝关节模板整理', review: '待负责人审核'}}),
    // 不分部位的四肢创伤查体：只有共用项目，可直接使用。
    limbExam({id: 'ortho-exam-limb', title: '四肢创伤通用查体', region: '患肢', ready: true, source: claude}),
    // 以下部位由 GPT 补写 motions（活动度）和 tests（特殊试验），审核后改 ready: true。
    limbExam({id: 'ortho-exam-shoulder', title: '肩关节查体', region: '肩关节', source: claude}),
    limbExam({id: 'ortho-exam-elbow', title: '肘关节查体', region: '肘关节', source: claude}),
    limbExam({id: 'ortho-exam-wrist-hand', title: '腕关节与手查体', region: '腕部及手', source: claude}),
    limbExam({id: 'ortho-exam-hip', title: '髋关节查体', region: '髋关节', source: claude}),
    limbExam({id: 'ortho-exam-ankle-foot', title: '踝关节与足查体', region: '踝部及足', source: claude})
  ]);
  if (errors.length) console.error('骨科查体配件格式有误：', errors);
})();

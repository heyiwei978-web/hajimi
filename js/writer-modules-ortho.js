/* 书写台配件：骨科专科查体（改版 M2 框架）。
   框架由 Claude 搭建；各部位的活动度、特殊试验等内容由 GPT 按 docs/writer-module-authoring.md 补写，
   补完并经负责人审核后把 ready 改为 true。ready 为 false 的配件在书写台里显示为「内容待补」，不能装。
   这里只定义查体项目和可选值，不含任何病例的查体结果。 */
(() => {
  'use strict';
  const Modules = globalThis.HajimiWriterModules;
  // 查体配件可装的槽位：入院专科情况、术后首程观察、日常病程记录、出院情况。
  const EXAM_SLOTS = Object.freeze([
    {doc: 'admission', slot: 'specialty'},
    {doc: 'postop', slot: 'watch'},
    {doc: 'daily', slot: 'record'},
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
  const reviewedSource = references => ({author: 'GPT，按专科查体情境清单（#182）整理；' + references, review: '负责人 2026-12-06 医学审核通过'});
  const errors = Modules.register([
    // 已有内容：沿用站内骨科查体书写器（#177）膝关节模板的活动度和特殊试验。
    limbExam({id: 'ortho-exam-knee', title: '膝关节查体', region: '膝关节',
      motions: [{id: 'Flex', name: '屈曲'}, {id: 'Ext', name: '伸直'}],
      tests: [{id: 'Lachman', name: 'Lachman 试验'}, {id: 'AnteriorDrawer', name: '前抽屉试验'},
        {id: 'PosteriorDrawer', name: '后抽屉试验'}, {id: 'McMurray', name: 'McMurray 试验'}],
      ready: true, source: {author: 'Claude，按站内骨科查体书写器（#177）膝关节模板整理', review: '待负责人审核'}}),
    // 不分部位的四肢创伤查体：只有共用项目，可直接使用。
    limbExam({id: 'ortho-exam-limb', title: '四肢创伤通用查体', region: '患肢', ready: true, source: claude}),
    // 按部位选录既有查体情境中的项目，不带入范例结果；负责人 2026-12-06 医学审核通过后启用。
    limbExam({id: 'ortho-exam-shoulder', title: '肩关节查体', region: '肩关节',
      motions: [{id: 'Flex', name: '前屈'}, {id: 'Abd', name: '外展'},
        {id: 'ER', name: '外旋'}, {id: 'IR', name: '内旋'}],
      tests: [{id: 'Neer', name: 'Neer 试验'}, {id: 'Hawkins', name: 'Hawkins–Kennedy 试验'},
        {id: 'DropArm', name: '落臂试验'}, {id: 'BellyPress', name: '压腹试验'}],
      ready: true, source: reviewedSource('Berg 第10章；Kendall 第6章')}),
    limbExam({id: 'ortho-exam-elbow', title: '肘关节查体', region: '肘关节',
      motions: [{id: 'Flex', name: '屈曲'}, {id: 'Ext', name: '伸直'},
        {id: 'Pron', name: '前臂旋前'}, {id: 'Sup', name: '前臂旋后'}],
      tests: [{id: 'ResistedWristExt', name: '抗阻伸腕诱发痛'}, {id: 'CubitalTinel', name: '肘管 Tinel 征'},
        {id: 'ElbowFlexion', name: '屈肘诱发试验'}, {id: 'BicepsHook', name: '肱二头肌腱 Hook 试验'}],
      ready: true, source: reviewedSource('Berg 第9章；Kendall 第6章；AAOS OrthoInfo')}),
    limbExam({id: 'ortho-exam-wrist-hand', title: '腕关节与手查体', region: '腕部及手',
      motions: [{id: 'Flex', name: '腕掌屈'}, {id: 'Ext', name: '腕背伸'},
        {id: 'RadialDev', name: '腕桡偏'}, {id: 'UlnarDev', name: '腕尺偏'}],
      tests: [{id: 'Phalen', name: 'Phalen 试验'}, {id: 'CarpalTinel', name: '腕管 Tinel 征'},
        {id: 'Finkelstein', name: 'Finkelstein 试验'}, {id: 'ThumbGrind', name: '拇指腕掌关节研磨试验'}],
      ready: true, source: reviewedSource('Berg 第8章；Kendall 第6章')}),
    limbExam({id: 'ortho-exam-hip', title: '髋关节查体', region: '髋关节',
      motions: [{id: 'Flex', name: '屈曲'}, {id: 'Ext', name: '伸展'},
        {id: 'Abd', name: '外展'}, {id: 'Add', name: '内收'},
        {id: 'IR', name: '内旋'}, {id: 'ER', name: '外旋'}],
      tests: [{id: 'FABER', name: 'FABER（4 字）试验'}, {id: 'FADIR', name: 'FADIR 试验'},
        {id: 'Trendelenburg', name: 'Trendelenburg 征'}],
      ready: true, source: reviewedSource('Berg 第11章；Kendall 第7章')}),
    limbExam({id: 'ortho-exam-ankle-foot', title: '踝关节与足查体', region: '踝部及足',
      motions: [{id: 'DF', name: '踝背伸'}, {id: 'PF', name: '踝跖屈'},
        {id: 'Inv', name: '后足内翻'}, {id: 'Ev', name: '后足外翻'}],
      tests: [{id: 'AnteriorDrawer', name: '踝前抽屉试验'}, {id: 'TalarTilt', name: '距骨倾斜试验'},
        {id: 'Thompson', name: 'Thompson 小腿挤压试验'}, {id: 'TarsalTinel', name: '跗管 Tinel 征'}],
      ready: true, source: reviewedSource('Berg 第13章；Kendall 第7章')})
  ]);
  if (errors.length) console.error('骨科查体配件格式有误：', errors);
})();

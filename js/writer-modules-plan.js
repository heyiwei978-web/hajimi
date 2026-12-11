/* 书写台配件：诊疗计划（负责人 12-06 定：先固定关节置换、创伤两套，其他由负责人自行修改）。
   医学内容，需负责人审核。需按本例改写的地方一律写成【待填写：…】，补完前不能核对和复制；
   不写药名、剂量等示例值。 */
(() => {
  'use strict';
  const Modules = globalThis.HajimiWriterModules;
  // 首次病程的诊疗计划、主治医师首次查房的诊疗意见。
  const PLAN_SLOTS = Object.freeze([{doc: 'first', slot: 'plan'}, {doc: 'attending', slot: 'plan'}]);
  const source = {author: 'Claude（初稿）', review: '待负责人审核'};
  const preopTests = '完善术前检查：血常规、尿常规、凝血功能、肝肾功能、电解质、血糖、输血前感染筛查、血型，心电图、胸部影像';

  const errors = Modules.register([
    {id: 'plan-arthroplasty', title: '诊疗计划 · 关节置换', category: 'plan', treatment: 'surgery', slots: PLAN_SLOTS,
      output: {numbered: true, joiner: '\n', lines: [
        '骨科护理常规，【待填写：护理级别】，【待填写：饮食】',
        preopTests + '及患侧关节影像',
        '评估合并症及麻醉风险，必要时请相关科室会诊',
        '评估静脉血栓栓塞风险，按评估结果预防：【待填写：预防措施】',
        '疼痛评估，多模式镇痛：【待填写：镇痛方案】',
        '拟择期行{treatment}，术前向患者及家属说明手术方案、风险及替代方案，签署知情同意书',
        '术前宣教及功能锻炼指导，术后早期康复',
        '根据检查结果及病情变化调整诊疗方案'
      ]}, ready: true, source},
    {id: 'plan-trauma', title: '诊疗计划 · 创伤', category: 'plan', treatment: 'surgery', slots: PLAN_SLOTS,
      output: {numbered: true, joiner: '\n', lines: [
        '骨科护理常规，【待填写：护理级别】，【待填写：饮食】',
        '患肢【待填写：制动方式】，抬高患肢',
        '密切观察患肢血运、感觉、运动及肿胀，警惕骨筋膜室综合征',
        preopTests + '及患肢影像，必要时 CT 检查',
        '消肿、镇痛：【待填写：消肿与镇痛措施】',
        '评估静脉血栓栓塞风险，按评估结果预防：【待填写：预防措施】',
        '评估合并损伤及合并症，必要时请相关科室会诊',
        '待软组织条件允许后拟行{treatment}，术前向患者及家属说明手术方案、风险及替代方案，签署知情同意书',
        '根据检查结果及病情变化调整诊疗方案'
      ]}, ready: true, source}
  ]);
  if (errors.length) console.error('诊疗计划配件格式有误：', errors);
})();

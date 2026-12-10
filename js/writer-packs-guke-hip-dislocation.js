/* 书写台病种包：髋关节后脱位 · 麻醉下闭合复位（创伤基础包）。
   负责人 2026-12-06 要求：除左右侧外全部预设，医生只选侧别；以典型病例为基础，不写不确定的内容。
   《Rockwood and Green's Fractures in Adults》第10版第52章（髋关节脱位与股骨头骨折）。
   默认按成人仪表盘损伤所致单纯髋关节后脱位（Thompson-Epstein Ⅰ型，CT示髋臼后壁、股骨头及股骨颈无骨折）、坐骨神经功能正常书写：
   入院当天伤后6小时内急诊在全身麻醉肌肉松弛下以Allis法闭合复位，透视及CT确认同心圆复位、关节内无骨块，屈髋90°内收内旋检查稳定；
   复位后第1天扶双拐部分负重，伤后6周内避免屈髋超过90°及内收内旋，伤后3个月MRI随访股骨头血运。伴髋臼或股骨头骨折者另作病种包。
   参考：Thompson-Epstein 分型（JBJS Am 1951）；
   Kellam & Ostrum 髋关节脱位复位时间与股骨头坏死的系统评价（J Orthop Trauma 2016）；StatPearls: Hip Dislocation。
   医学内容，需负责人审核。 */
(() => {
  'use strict';
  const ANESTHESIA = '全身麻醉';
  const LABS = '{{#入院检验:血常规、凝血功能、肝肾功能、电解质及血糖未见明显异常，心电图示窦性心律|血常规示白细胞轻度升高，凝血功能、肝肾功能及电解质未见明显异常，心电图示窦性心律}}';
  const HISTORY = '{{#既往史:既往体健|既往有高血压病史，血压控制可|既往有2型糖尿病史，血糖控制可}}';
  const INJURY_TIME = '{{#受伤时间:3小时|2小时|4小时}}';
  const CAUSE = '{{#致伤原因:驾车发生交通事故膝部撞击仪表盘|乘车发生交通事故膝部撞击前排座椅|高处坠落}}';
  const VITALS = '{{体温正常，生命体征平稳|低热，余生命体征平稳}}';
  const DISLOCATION = '{side}股骨头向后上方脱出髋臼，Shenton线中断，髋臼、股骨头及股骨颈未见骨折（Thompson-Epstein Ⅰ型）';
  const REDUCED = '{side}髋关节同心圆复位，关节间隙对称，关节内无游离骨块，髋臼及股骨头未见骨折';
  const NERVE = '{side}足背伸、跖屈及拇趾背伸肌力5级，小腿及足部感觉正常，足背动脉搏动可触及';

  const docs = {
    admission: {
      hpi: '患者' + INJURY_TIME + '前' + CAUSE + '，伤后即感{side}髋部剧烈疼痛，{side}下肢屈曲、内收、内旋、短缩畸形，不能站立行走，无昏迷，无胸腹部疼痛，{side}下肢无麻木。{{急诊X线及CT提示髋关节后脱位，收入院|外院X线提示髋关节后脱位，转入我院}}。伤后神志清楚，精神可，大小便未解。',
      specialty: '{side}髋关节呈屈曲、内收、内旋畸形，{side}下肢短缩约{{3cm|2cm}}，{side}臀部隆起，可触及向后上方脱出的股骨头，大转子上移，髋关节弹性固定，主被动活动受限。{side}膝前方皮肤擦伤，髌骨无压痛，膝关节无肿胀。' + NERVE + '。',
      aux: '骨盆正位及{side}髋关节侧位X线示' + DISLOCATION + '。骨盆CT三维重建示{side}髋关节后脱位，髋臼后壁完整，股骨头及股骨颈未见骨折，关节内未见骨块。{side}膝关节X线未见骨折。\n' + LABS + '。',
      diagnosis: '{diagnosis}'
    },
    first: {
      features: '患者因“' + CAUSE + '致{side}髋部疼痛、畸形伴活动受限' + INJURY_TIME + '”入院，' + HISTORY + '。查体：{side}髋关节屈曲、内收、内旋畸形，下肢短缩，臀部可触及脱出的股骨头，髋关节弹性固定，' + NERVE + '。影像示' + DISLOCATION + '。' + LABS + '。',
      basis: '1. 明确外伤史，屈髋屈膝位膝部受撞击，伤后{side}髋部疼痛、不能站立行走。\n2. 查体{side}髋关节屈曲、内收、内旋、短缩畸形，弹性固定，臀部可触及股骨头。\n3. X线及CT示' + DISLOCATION + '。',
      differential: '1. 髋臼后壁骨折伴髋关节后脱位：CT示髋臼后壁完整，可排除。\n2. 股骨头骨折（Pipkin骨折）：CT示股骨头完整，可排除。\n3. 股骨颈骨折：可有下肢短缩外旋，无弹性固定，CT示股骨颈连续，可排除。\n4. 坐骨神经损伤：坐骨神经支配区感觉运动正常，可排除。',
      diagnosis: '{diagnosis}',
      plan: '1. 骨科护理常规，一级护理，禁食水。\n2. 镇痛，患肢软枕支撑于舒适体位，观察{side}下肢感觉运动及足背动脉搏动。\n3. 急诊完善术前检查。\n4. Caprini评分为中危，予早期下床活动、踝泵运动及足底静脉泵机械预防VTE。\n5. 单纯髋关节后脱位，伤后6小时内复位可降低股骨头坏死风险，于入院当天急诊在全身麻醉下行{treatment}，复位后复查骨盆CT。'
    },
    attending: {
      condition: '患者诉{side}髋部疼痛剧烈，{side}下肢无麻木。查体：{side}髋关节屈曲、内收、内旋畸形，弹性固定，' + NERVE + '。复核X线及CT示' + DISLOCATION + '。',
      opinion: '目前诊断为{diagnosis}。脱位持续时间越长股骨头坏死风险越高，具备急诊复位指征；在全身麻醉肌肉松弛下以Allis法闭合复位，复位后透视及CT确认同心圆复位、关节内无骨块，并检查髋关节稳定性；复位后早期扶拐部分负重，伤后6周内避免屈髋超过90°及内收内旋，随访股骨头血运。',
      plan: '完成急诊术前讨论，核对{side}侧手术标识及影像，于入院当天急诊行{treatment}；复位后急诊复查骨盆CT。'
    },
    preop: {
      summary: '患者因“' + CAUSE + '致{side}髋部疼痛、畸形伴活动受限' + INJURY_TIME + '”入院。入院后查体及影像支持{diagnosis}。' + HISTORY + '。' + LABS + '。',
      preDiagnosis: '{diagnosis}',
      indication: DISLOCATION + '，髋关节弹性固定，具备急诊麻醉下闭合复位指征。',
      operation: '{treatment}',
      anesthesia: ANESTHESIA,
      prep: '急诊术前检查{{无明显异常|异常项已处理，可耐受手术}}；麻醉术前评估可耐受手术；已完成手术侧别标识、C臂准备、禁食水及围手术期宣教；闭合复位失败改行切开复位、股骨头坏死及创伤性关节炎等风险已沟通。\n注意事项：全身麻醉肌肉充分松弛后复位，手法轻柔，避免暴力扭转；复位前透视确认股骨颈无骨折；复位后透视确认同心圆复位，屈髋90°内收内旋检查稳定性；复位后CT排除关节内骨块。'
    },
    operation: {
      preDiagnosis: '{diagnosis}',
      name: '{treatment}',
      anesthesia: ANESTHESIA,
      process: '核对患者身份、{side}侧手术标识及手术名称，完成手术安全核查；' + ANESTHESIA + '满意、肌肉充分松弛后取仰卧位，透视确认{side}股骨颈无骨折。\n助手双手按压两侧髂前上棘固定骨盆，术者屈曲{side}髋、膝关节各90°，沿股骨纵轴向上持续牵引，同时轻柔内外旋股骨（Allis法），闻及弹响，股骨头回纳髋臼，{side}下肢屈曲、内收、内旋畸形消失，双下肢等长。\n透视骨盆正位及{side}髋关节侧位示{side}髋关节同心圆复位，Shenton线连续，股骨头及股骨颈未见骨折。屈髋90°并内收内旋，髋关节稳定，无再脱位。外展枕维持{side}下肢外展中立位，{side}足背动脉搏动可触及。术毕患者清醒后' + NERVE + '，安返病房，急诊复查骨盆CT。'
    },
    postop: {
      brief: '患者今日在' + ANESTHESIA + '下行{treatment}，Allis法复位顺利，历时{{约20分钟|约30分钟}}，透视示{side}髋关节同心圆复位，屈髋90°内收内旋检查稳定。复位后CT示' + REDUCED + '。术毕安返病房，神志清楚，生命体征平稳。',
      management: '监测生命体征及麻醉恢复，镇痛；外展枕维持{side}下肢外展中立位，避免屈髋超过90°及内收内旋；踝泵运动及股四头肌等长收缩，足底静脉泵机械预防VTE；复位后第1天扶双拐下地，{side}下肢部分负重。',
      watch: '观察{side}足背伸、拇趾背伸及足背感觉，警惕坐骨神经损伤；观察髋部疼痛及下肢位置，警惕再脱位；观察下肢肿胀及小腿周径，警惕深静脉血栓。'
    },
    'postday-1': {
      change: '{treatment}后第1天，诉{side}髋部疼痛明显减轻，无下肢麻木。精神{{尚可|欠佳}}，饮食{{可|差}}，大小便正常。',
      exam: '查体：' + VITALS + '。双下肢等长，无旋转畸形，{side}髋部轻度压痛，外展枕在位，' + NERVE + '，双侧小腿软。',
      assessment: '复位后一般情况平稳，髋关节同心圆复位，未见坐骨神经损伤表现。',
      plan: '扶双拐下地，{side}下肢部分负重，避免屈髋超过90°及内收内旋；继续踝泵运动及股四头肌等长收缩。'
    },
    'postday-2': {
      change: '{treatment}后第2天，诉{side}髋部疼痛较前减轻，扶拐行走时轻度不适。精神、饮食及睡眠{{尚可|欠佳}}，大小便正常。',
      exam: '查体：' + VITALS + '。{side}髋部无明显肿胀，轻度压痛，被动活动无弹性固定，' + NERVE + '。扶双拐可独立行走，{side}下肢部分负重。',
      assessment: '恢复顺利，未见再脱位。',
      plan: '继续扶拐部分负重行走、股四头肌及臀肌等长收缩训练；复查骨盆正位X线。'
    },
    'postday-3': {
      change: '{treatment}后第3天，诉{side}髋部轻微疼痛。精神、饮食及睡眠{{可|较前改善}}，大小便正常。',
      exam: '查体：' + VITALS + '。{side}髋部无肿胀，' + NERVE + '，双侧小腿软。复查骨盆正位X线示{side}髋关节同心圆对位，Shenton线连续。',
      assessment: '恢复顺利。',
      plan: '继续扶拐部分负重行走及下肢功能训练；计划今日出院。'
    },
    discharge: {
      admission: '患者因' + CAUSE + '致{side}髋部疼痛、畸形伴活动受限' + INJURY_TIME + '入院，查体{side}髋关节屈曲、内收、内旋、短缩畸形，弹性固定，' + NERVE + '，影像示' + DISLOCATION + '。',
      admitDiagnosis: '{diagnosis}',
      course: '入院当天于伤后6小时内急诊在' + ANESTHESIA + '下行{treatment}，Allis法复位顺利，复位后CT示' + REDUCED + '，屈髋90°内收内旋检查稳定。复位后予镇痛、VTE预防及早期扶拐部分负重行走。住院期间未发生坐骨神经损伤及再脱位。复查X线示{side}髋关节同心圆对位。',
      status: '体温正常，饮食、睡眠及大小便正常，双下肢等长，{side}髋部无肿胀，' + NERVE + '。扶双拐可独立行走，{side}下肢部分负重。',
      orders: '1. 扶双拐行走，{side}下肢部分负重至伤后4周，之后逐步过渡至完全负重；伤后6周内避免屈髋超过90°、内收及内旋，不坐矮凳，不跷二郎腿，不盘腿。\n2. 继续股四头肌、臀肌及髋关节周围肌力训练。\n3. 按出院处方口服镇痛药物。\n4. 伤后6周、3个月、6个月、12个月门诊复查骨盆正位X线，伤后3个月复查{side}髋关节MRI，观察股骨头血运；伤后2年内定期随访股骨头坏死及创伤性关节炎。\n5. 已向患者及家属交代返院指征：髋部或腹股沟区疼痛加重、下肢畸形或不能负重、足下垂或足部麻木、下肢肿痛、胸闷气促。'
    }
  };

  const errors = globalThis.HajimiWriterPacks.register([
    {id: 'pack-guke-hip-dislocation', title: '髋关节后脱位 · 麻醉下闭合复位', diagnosis: '{side}髋关节后脱位',
      treatment: {kind: 'surgery', name: '{side}髋关节后脱位闭合复位术'}, docs,
      ready: true, source: {author: 'Claude，按 Rockwood and Green\'s Fractures in Adults 第10版第52章、Thompson-Epstein 分型、Kellam & Ostrum（J Orthop Trauma 2016）、StatPearls 编写', review: '待负责人医学审核'}}
  ]);
  if (errors.length) console.error('髋关节后脱位病种包格式有误：', errors);
})();

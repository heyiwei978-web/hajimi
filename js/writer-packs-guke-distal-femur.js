/* 书写台病种包：股骨远端骨折 · 切开复位外侧锁定钢板内固定（创伤基础包）。
   负责人 2026-12-06 要求：除左右侧外全部预设，医生只选侧别；以典型病例为基础，不写不确定的内容。
   《Rockwood and Green's Fractures in Adults》第10版第58章（股骨远端骨折）。
   默认按成人外伤所致闭合性股骨远端髁间“T”形骨折（AO/OTA 33C1：关节面简单骨折、干骺端简单骨折）、CT未见冠状面（Hoffa）骨折、血管神经正常书写：
   入院后胫骨结节骨牵引，入院后第4天经外侧髌旁入路直视下复位髁间骨折，拉力螺钉固定关节面（置于钢板外），
   干骺端复位后经肌下插入股骨远端外侧锁定钢板；术后早期膝关节屈伸，不负重6周、12周完全负重；不负重时间可选。
   参考：AO Surgery Reference — Distal femur（33C1, lateral parapatellar approach, LISS/LCP-DF）；
   Gwathmey 等 股骨远端骨折综述（JAAOS 2010）；StatPearls: Distal Femur Fractures。
   关联包：伴外髁冠状面（Hoffa）骨折（AO/OTA 33C3），经同一外侧髌旁入路屈膝显露外髁后部，先复位Hoffa骨块、由前向后置入2枚无头加压螺钉，
   再固定髁间骨折及外侧锁定钢板。
   医学内容，需负责人审核。 */
(() => {
  'use strict';
  const ANESTHESIA = '{{#麻醉方式:腰硬联合麻醉|全身麻醉|神经阻滞复合全身麻醉}}';
  const LABS = '{{#入院检验:血常规、凝血功能、肝肾功能、电解质及血糖未见明显异常，心电图示窦性心律|血常规示白细胞轻度升高，凝血功能、肝肾功能及电解质未见明显异常，心电图示窦性心律}}';
  const HISTORY = '{{#既往史:既往体健|既往有高血压病史，血压控制可|既往有2型糖尿病史，血糖控制可}}';
  const INJURY_TIME = '{{#受伤时间:5小时|3小时|1天}}';
  const CAUSE = '{{#致伤原因:骑电动车摔倒膝部着地|高处坠落|驾车发生交通事故}}';
  const TIMING = '{{#手术时机:第4天|第3天|第5天}}';
  const NWB = '{{#不负重时间:6周|8周}}';
  const BLOOD = '{{#出血量:约200mL|约150mL|约300mL}}';
  const VITALS = '{{体温正常，生命体征平稳|低热，余生命体征平稳}}';
  const FRACTURE = '{side}股骨远端骨折（AO/OTA 33C1型，髁间矢状面骨折、干骺端斜形骨折），关节面台阶约3mm，远折端向后成角移位';
  const DISTAL = '{side}足背动脉及胫后动脉搏动可触及，足趾末梢血运良好，踝及足趾背伸、跖屈有力，足背及足底感觉正常';

  const docs = {
    admission: {
      hpi: '患者' + INJURY_TIME + '前' + CAUSE + '，伤后即感{side}膝部及大腿远端疼痛、肿胀、畸形，不能站立行走，无昏迷及其他部位疼痛。{{急诊X线提示股骨远端骨折，予长腿托板固定后收入院|外院X线提示股骨远端骨折，予托板固定后转入我院}}。伤后神志清楚，精神可，大小便正常。',
      specialty: '下肢托板固定在位，拆除后见{side}膝部及大腿远端明显肿胀，{{皮肤完整，未见张力性水疱|皮肤完整，局部瘀斑}}，大腿远端成角畸形，股骨髁部压痛明显，可触及骨擦感，{side}膝关节因疼痛活动受限，浮髌试验阳性。腘窝无搏动性肿块，大腿及小腿张力不高，双侧足背动脉搏动对称；' + DISTAL + '。',
      aux: '{side}股骨远端及膝关节正侧位X线、CT三维重建示' + FRACTURE + '，未见冠状面（Hoffa）骨折。{side}股骨全长X线未见其他部位骨折，髋关节未见异常。\n' + LABS + '。',
      diagnosis: '{diagnosis}'
    },
    first: {
      features: '患者因“' + CAUSE + '致{side}膝部疼痛、肿胀伴活动受限' + INJURY_TIME + '”入院，' + HISTORY + '。查体：{side}膝部及大腿远端肿胀、成角畸形，股骨髁部压痛、骨擦感，浮髌试验阳性，腘窝无搏动性肿块，' + DISTAL + '。影像示' + FRACTURE + '，未见冠状面骨折。' + LABS + '。',
      basis: '1. 明确外伤史，伤后{side}膝部及大腿远端疼痛、肿胀、畸形，不能站立行走。\n2. 查体股骨髁部压痛、骨擦感，浮髌试验阳性。\n3. X线及CT示' + FRACTURE + '。',
      differential: '1. 胫骨平台骨折：CT示胫骨平台完整，可排除。\n2. 髌骨骨折：髌骨无压痛，X线示髌骨完整，可排除。\n3. 腘动脉损伤：腘窝无搏动性肿块，双侧足背动脉搏动对称，足趾血运良好，不支持，每日观察。',
      diagnosis: '{diagnosis}',
      plan: '1. 骨科护理常规，一级护理，{{普通饮食|糖尿病饮食|低盐低脂饮食}}。\n2. {side}胫骨结节骨牵引，牵引重量5kg，抬高患肢、冰敷，多模式镇痛。\n3. 观察大腿及小腿张力、足背动脉搏动及足趾感觉运动。\n4. 完善术前检查，备血。\n5. Caprini评分为高危，予健侧足底静脉泵机械预防，入院行双下肢静脉超声检查，术后加用低分子肝素药物预防。\n6. 股骨远端关节内移位骨折，具备手术指征，计划入院后' + TIMING + '行{treatment}。'
    },
    attending: {
      condition: '患者诉{side}膝部疼痛{{较入院时减轻|无明显变化}}，精神、饮食及大小便正常。查体：骨牵引在位，{side}膝部肿胀{{较前减轻|同前}}，皮肤出现皱褶，' + DISTAL + '。复核X线及CT示' + FRACTURE + '，未见冠状面骨折。',
      opinion: '目前诊断为{diagnosis}。股骨远端关节内移位骨折，关节面台阶约3mm，非手术治疗难以恢复关节面及力线，遗留创伤性关节炎及膝关节僵硬，具备手术指征；经外侧髌旁入路直视下解剖复位关节面，拉力螺钉固定，干骺端复位恢复长度、力线及旋转后，股骨远端外侧锁定钢板固定，术后早期膝关节功能锻炼。',
      plan: '完成术前讨论，核对{side}侧手术标识、影像及内固定准备，于入院后' + TIMING + '行{treatment}；继续骨牵引及镇痛。'
    },
    preop: {
      summary: '患者因“' + CAUSE + '致{side}膝部疼痛、肿胀伴活动受限' + INJURY_TIME + '”入院。入院后查体及影像支持{diagnosis}。' + HISTORY + '。' + LABS + '。',
      preDiagnosis: '{diagnosis}',
      indication: FRACTURE + '，关节内移位骨折，具备切开复位钢板内固定指征。',
      operation: '{treatment}',
      anesthesia: ANESTHESIA,
      prep: '术前检查{{无明显异常|异常项已处理，可耐受手术}}；麻醉术前评估可耐受手术；已备血；{side}膝部肿胀消退，皮肤出现皱褶；已完成手术侧别标识、C臂及内固定准备、禁食水及围手术期宣教；手术风险及替代治疗方案已沟通。\n注意事项：膝下垫枕屈膝约30°，松弛腓肠肌，纠正远折端向后成角；先解剖复位髁间关节面，拉力螺钉置于钢板覆盖区之外；钢板远端贴合股骨外髁，远端螺钉平行于关节线，螺钉不穿入髁间窝及内侧关节面；恢复股骨长度、外翻力线及旋转；保护腘血管。'
    },
    operation: {
      preDiagnosis: '{diagnosis}',
      name: '{treatment}',
      anesthesia: ANESTHESIA,
      process: '核对患者身份、{side}侧手术标识及手术名称，完成手术安全核查；' + ANESTHESIA + '满意后去除骨牵引，取仰卧位于可透视手术床，{side}膝下垫枕屈膝约30°，{side}大腿近端上无菌气囊止血带，常规消毒铺巾，驱血后止血带充气。\n取{side}膝外侧髌旁切口，远端至Gerdy结节，近端沿股骨外侧延伸，长约{{15cm|18cm}}，切开髂胫束，外侧髌旁切开关节囊，将髌骨向内侧牵开，显露股骨远端关节面，见髁间矢状面骨折，关节面台阶约3mm，干骺端斜形骨折，关节腔内积血。\n清除血肿，冲洗关节腔，以点式复位钳复位内外髁关节面，克氏针临时固定，透视见关节面平整，于钢板覆盖区前方及后方由外向内置入3.5mm拉力螺钉2枚固定髁间骨折。\n纵向牵引配合垫枕纠正远折端后倾，复位干骺端斜形骨折，恢复股骨长度、力线及旋转，点式复位钳维持后置入拉力螺钉1枚。经肌下插入股骨远端外侧锁定钢板，透视确认钢板远端贴合股骨外髁、近端位于股骨干中央，远端髁部置入锁定螺钉{{6枚|5枚}}，近端经小切口置入螺钉4枚，内固定型号见植入物登记。\n透视正侧位示关节面平整，股骨长度、力线及旋转恢复，钢板螺钉位置满意，螺钉未穿入关节及髁间窝。屈伸膝关节0～90°，骨折端稳定。松止血带彻底止血，冲洗切口，关节腔留置引流管1根，缝合关节囊、髂胫束、皮下及皮肤，无菌敷料加压包扎。术中出血' + BLOOD + '，未输血，术毕{side}足背动脉搏动可触及，足趾末梢血运良好，安返病房。'
    },
    postop: {
      brief: '患者今日在' + ANESTHESIA + '下行{treatment}，手术顺利，历时{{约2.5小时|约2小时|约3小时}}，经外侧髌旁入路解剖复位关节面，拉力螺钉固定髁间骨折，股骨远端外侧锁定钢板固定，膝关节屈伸0～90°骨折端稳定，术中出血' + BLOOD + '，未输血。术毕安返病房，神志清楚，生命体征平稳。',
      management: '监测生命体征及麻醉恢复，多模式镇痛，预防性抗菌药物术后24小时内停用；术后12小时起予低分子肝素皮下注射预防VTE，配合足底静脉泵及踝泵运动；患肢抬高、冰敷；术后第1天开始股四头肌等长收缩及膝关节屈伸训练，扶拐下地，{side}下肢不负重。',
      watch: '观察切口渗血及引流量，警惕出血及切口感染；观察大腿及小腿张力、足背动脉搏动及足趾感觉运动，警惕骨筋膜室综合征及血管损伤；观察下肢肿胀及小腿周径，警惕深静脉血栓。'
    },
    'postday-1': {
      change: '{treatment}后第1天，诉{side}膝部切口疼痛{{可耐受|较术毕减轻}}，无足趾麻木。精神{{尚可|欠佳}}，饮食{{可|差}}，大小便正常。',
      exam: '查体：' + VITALS + '。{side}膝部{{轻度|中度}}肿胀，切口敷料{{干燥|少量渗血}}，引流管通畅，引流液约{{100mL|80mL|150mL}}，色暗红；大腿及小腿软，' + DISTAL + '。',
      assessment: '术后一般情况平稳，未见骨筋膜室综合征及血管神经损伤表现。',
      plan: '继续镇痛、冰敷及VTE预防，预防性抗菌药物术后24小时内停用；股四头肌等长收缩及膝关节屈伸训练，扶拐下地，{side}下肢不负重；复查{side}股骨远端正侧位X线。'
    },
    'postday-2': {
      change: '{treatment}后第2天，诉{side}膝部疼痛{{较前减轻|无明显变化}}，无足趾麻木。精神、饮食及睡眠{{尚可|欠佳}}，大小便正常。',
      exam: '查体：' + VITALS + '。{side}膝部肿胀{{较前减轻|同前}}，切口对合整齐，{{敷料干燥，无红肿渗液|边缘轻度红肿，无脓性渗液}}；引流液约{{20mL|15mL}}，色淡红；' + DISTAL + '。{side}膝关节主动屈曲约{{60°|50°|70°}}。{{复查X线示关节面平整，力线恢复，内固定位置满意。|}}',
      assessment: '术后恢复顺利。',
      plan: '拔除引流管，切口换药；继续膝关节屈伸及股四头肌训练，扶拐{side}下肢不负重行走。'
    },
    'postday-3': {
      change: '{treatment}后第3天，诉{side}膝部疼痛{{较前减轻|无明显变化}}。精神、饮食及睡眠{{可|较前改善}}，大小便正常。',
      exam: '查体：' + VITALS + '。{side}膝部肿胀{{较前减轻|同前}}，切口{{对合良好，无红肿渗液|干燥，无新增渗液}}，' + DISTAL + '。{side}膝关节主动屈曲约{{80°|70°|90°}}，伸直无受限，扶拐可独立行走。',
      assessment: '恢复顺利，切口未见感染征象。',
      plan: '继续切口换药及膝关节功能训练；计划今日出院。'
    },
    discharge: {
      admission: '患者因' + CAUSE + '致{side}膝部疼痛、肿胀伴活动受限' + INJURY_TIME + '入院，查体{side}膝部及大腿远端肿胀、成角畸形，股骨髁部压痛、骨擦感，影像示' + FRACTURE + '。',
      admitDiagnosis: '{diagnosis}',
      course: '入院后予{side}胫骨结节骨牵引、镇痛及VTE预防，{side}膝部肿胀消退、皮肤出现皱褶后完成术前讨论及知情沟通，于入院后' + TIMING + '在' + ANESTHESIA + '下行{treatment}，经外侧髌旁入路解剖复位关节面，拉力螺钉及股骨远端外侧锁定钢板固定，术中出血' + BLOOD + '，未输血。术后予镇痛、VTE预防及早期膝关节功能训练，预防性抗菌药物术后24小时内停用。术后恢复顺利，未发生切口感染及深静脉血栓。复查X线示关节面平整，力线恢复，内固定位置满意。',
      status: '体温正常，饮食、睡眠及大小便正常，切口{{对合良好，无红肿渗液，未拆线|愈合良好，已拆线}}，{side}膝部{{少量残余肿胀|无明显肿胀}}，' + DISTAL + '。{side}膝关节主动屈曲约{{80°|70°|90°}}，伸直无受限，扶拐{side}下肢不负重行走。',
      orders: '1. 保持切口清洁干燥，术后14天门诊拆线。\n2. 扶拐行走，{side}下肢不负重' + NWB + '，术后' + NWB + '开始部分负重，术后12周完全负重；每日膝关节屈伸及股四头肌训练，术后6周屈膝达到120°。\n3. 按出院处方完成VTE预防疗程，不自行增减或叠加抗凝药。\n4. 按出院处方口服镇痛药物。\n5. 术后6周、3个月、6个月门诊复查{side}股骨远端正侧位X线及膝关节功能。\n6. 已向患者及家属交代返院指征：切口红肿渗液、持续发热、膝部肿痛明显加重、足趾麻木或发凉、下肢肿痛、胸闷气促，以及切口渗血增多、黑便、血尿。'
    }
  };

  const problems = [];
  function variant(edits) {
    const out = JSON.parse(JSON.stringify(docs));
    for (const [doc, slot, from, to] of edits) {
      const targets = doc === '*' ? Object.entries(out).flatMap(([key, slots]) => Object.keys(slots).map(name => [key, name])) : [[doc, slot]];
      let hit = false;
      for (const [key, name] of targets) {
        if (out[key][name].includes(from)) { out[key][name] = out[key][name].split(from).join(to); hit = true; }
      }
      if (!hit) problems.push(doc + '.' + slot + '：' + from.slice(0, 24));
    }
    const diff = {};
    for (const [key, slots] of Object.entries(out)) {
      for (const [name, text] of Object.entries(slots)) if (docs[key][name] !== text) (diff[key] = diff[key] || {})[name] = text;
    }
    return diff;
  }

  // 关联包：伴外髁冠状面（Hoffa）骨折，先复位Hoffa骨块、由前向后无头加压螺钉固定，再固定髁间骨折及外侧锁定钢板。
  const FRACTURE_HOFFA = '{side}股骨远端骨折（AO/OTA 33C3型，髁间矢状面骨折伴外髁冠状面（Hoffa）骨折、干骺端斜形骨折），关节面台阶约3mm，外髁后部Hoffa骨块向近端移位约4mm，远折端向后成角移位';
  const hoffa = variant([
    ['*', '', '，未见冠状面（Hoffa）骨折', ''],
    ['*', '', '，未见冠状面骨折', ''],
    ['*', '', FRACTURE, FRACTURE_HOFFA],
    ['attending', 'opinion', '经外侧髌旁入路直视下解剖复位关节面，拉力螺钉固定，', '经外侧髌旁入路直视下先复位外髁Hoffa骨块，由前向后置入无头加压螺钉固定，再解剖复位髁间关节面，拉力螺钉固定；外侧锁定钢板不能固定冠状面骨折，Hoffa骨块须以垂直于骨折线的螺钉单独固定；'],
    ['preop', 'prep', 'C臂及内固定准备', 'C臂、无头加压螺钉及内固定准备'],
    ['preop', 'prep', '先解剖复位髁间关节面，拉力螺钉置于钢板覆盖区之外；', '先复位外髁Hoffa骨块，由前向后置入2枚无头加压螺钉，螺钉垂直于骨折线，钉尾埋入软骨下，避开钢板远端螺钉通道；再解剖复位髁间关节面，拉力螺钉置于钢板覆盖区之外；'],
    ['operation', 'process', '见髁间矢状面骨折，关节面台阶约3mm，', '见髁间矢状面骨折及外髁冠状面骨折，外髁后部Hoffa骨块向近端移位，关节面台阶约3mm，'],
    ['operation', 'process', '清除血肿，冲洗关节腔，以点式复位钳复位内外髁关节面，', '清除血肿，冲洗关节腔，屈膝约90°显露外髁后部，以克氏针撬拨复位Hoffa骨块，点式复位钳加压，克氏针临时固定，透视侧位见外髁后部关节面平整，由前向后置入无头加压螺钉2枚固定Hoffa骨块，钉尾埋入软骨下。再以点式复位钳复位内外髁关节面，'],
    ['postop', 'brief', '经外侧髌旁入路解剖复位关节面，拉力螺钉固定髁间骨折，', '经外侧髌旁入路解剖复位关节面，无头加压螺钉固定外髁Hoffa骨块，拉力螺钉固定髁间骨折，'],
    ['discharge', 'course', '经外侧髌旁入路解剖复位关节面，拉力螺钉及股骨远端外侧锁定钢板固定，', '经外侧髌旁入路解剖复位关节面，无头加压螺钉固定外髁Hoffa骨块，拉力螺钉及股骨远端外侧锁定钢板固定髁间及干骺端骨折，']
  ]);
  const errors = globalThis.HajimiWriterPacks.register([
    {id: 'pack-guke-distal-femur', title: '股骨远端骨折 · 外侧锁定钢板内固定', diagnosis: '{side}股骨远端骨折',
      treatment: {kind: 'surgery', name: '{side}股骨远端骨折切开复位钢板内固定术'}, docs,
      ready: true, source: {author: 'Claude，按 Rockwood and Green\'s Fractures in Adults 第10版第58章、AO Surgery Reference（Distal femur）、Gwathmey 等（JAAOS 2010）、StatPearls 编写', review: '待负责人医学审核'}},
    {id: 'pack-guke-distal-femur-hoffa', extends: 'pack-guke-distal-femur', title: '股骨远端骨折伴Hoffa骨折 · 无头加压螺钉＋外侧锁定钢板',
      diagnosis: '{side}股骨远端骨折伴外髁冠状面（Hoffa）骨折', docs: hoffa,
      ready: true, source: {author: 'Claude，按 Rockwood and Green\'s Fractures in Adults 第10版第58章、Nork 等 股骨远端髁间骨折合并冠状面骨折（JBJS Am 2005）、AO Surgery Reference（Distal femur：Hoffa fracture）编写', review: '待负责人医学审核'}}
  ]);
  if (problems.length) errors.push(...problems);
  if (errors.length) console.error('股骨远端骨折病种包格式有误：', errors);
})();

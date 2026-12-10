/* 书写台病种包：桡骨头骨折 · 切开复位无头加压螺钉内固定（创伤基础包）。
   负责人 2026-12-06 要求：除左右侧外全部预设，医生只选侧别；以典型病例为基础，不写不确定的内容。
   《Rockwood and Green's Fractures in Adults》第10版第41章（前臂近端骨折：尺骨鹰嘴、桡骨近端及桡骨头）。
   默认按跌倒手掌撑地所致单纯桡骨头部分关节面骨折（Mason Ⅱ型，骨块2块，移位>2mm），关节腔抽血并注入局麻药后前臂旋转仍有机械性阻挡，
   肘关节稳定，内侧副韧带、下尺桡关节及骨间膜无损伤，入院后第2天前臂旋前位经Kocher入路（肘肌与尺侧腕伸肌间隙）无头加压螺钉固定书写。
   合并肘关节脱位及冠突骨折者见恐怖三联征病种包；桡骨头粉碎无法固定（Mason Ⅲ型）者见本文件的关联包（桡骨头置换）。
   参考：Mason 分型（Johnston、Broberg-Morrey 改良）；AO Surgery Reference — Proximal forearm（radial head, ORIF）；
   StatPearls: Radial Head Fractures；Smith & Hotchkiss 桡骨头安全区（J Shoulder Elbow Surg 1996）；前臂旋前位显露以保护骨间后神经。
   关联包：粉碎骨折（Mason Ⅲ型）行桡骨头置换（骨块拼合测量假体直径，假体高度与冠突外侧缘平齐）。
   医学内容，需负责人审核。 */
(() => {
  'use strict';
  const ANESTHESIA = '{{#麻醉方式:臂丛神经阻滞麻醉|全身麻醉}}';
  const LABS = '{{#入院检验:血常规、凝血功能、肝肾功能、电解质及血糖未见明显异常，心电图示窦性心律|血常规示白细胞轻度升高，凝血功能、肝肾功能及电解质未见明显异常，心电图示窦性心律}}';
  const HISTORY = '{{#既往史:既往体健|既往有高血压病史，血压控制可|既往有2型糖尿病史，血糖控制可}}';
  const INJURY_TIME = '{{#受伤时间:5小时|3小时|1天|2天}}';
  const CAUSE = '{{#致伤原因:行走时不慎摔倒手掌撑地|骑电动车摔倒手掌撑地|运动时摔倒手掌撑地}}';
  const TIMING = '{{#手术时机:第2天|第3天|第4天}}';
  const BLOOD = '{{#出血量:约10mL|约20mL}}';
  const VITALS = '{{体温正常，生命体征平稳|低热，余生命体征平稳}}';
  const SCREWS = '{{#螺钉:2枚|3枚}}';
  const FRACTURE = '{side}桡骨头骨折（Mason Ⅱ型，部分关节面骨折，骨块约占桡骨头关节面1/3，{{#骨块:2块|1块}}，移位约{{#移位:3mm|2.5mm|4mm}}）';
  const BLOCK = '关节腔抽出积血并注入利多卡因后，前臂旋转仍有机械性阻挡';

  const docs = {
    admission: {
      hpi: '患者' + INJURY_TIME + '前' + CAUSE + '，伤后即感{side}肘外侧疼痛、肿胀，肘关节屈伸及前臂旋转受限，无手指麻木，无腕部疼痛，无昏迷及其他部位疼痛。{{急诊X线提示桡骨头骨折，予长臂后托固定后收入院|外院X线提示桡骨头骨折，予长臂后托固定后转入我院}}。伤后神志清楚，精神可，大小便正常。',
      specialty: '{side}肘关节外侧{{肿胀|明显肿胀}}，皮肤完整，桡骨头压痛明显，前臂旋转时疼痛加重并可触及骨擦感；肘关节屈伸约{{30°～100°|40°～90°}}，前臂旋前约{{30°|20°}}、旋后约{{20°|10°}}，' + BLOCK + '。肘关节内侧无压痛，外翻应力试验肘关节稳定；腕部及下尺桡关节无压痛，前臂骨间膜区无压痛。{side}桡动脉搏动可触及，手指末梢血运良好；伸拇、伸指有力，手部感觉运动正常。',
      aux: '{side}肘关节正侧位及桡骨头位X线、CT三维重建示' + FRACTURE + '，关节面台阶约{{2.5mm|3mm}}，肱尺关节及肱桡关节对位正常，冠突、尺骨鹰嘴及肱骨小头未见骨折。{side}腕关节正侧位X线示下尺桡关节对位正常，尺骨变异无改变。\n' + LABS + '。',
      diagnosis: '{diagnosis}'
    },
    first: {
      features: '患者因“' + CAUSE + '致{side}肘外侧疼痛伴活动受限' + INJURY_TIME + '”入院，' + HISTORY + '。查体：{side}肘外侧肿胀，桡骨头压痛，前臂旋转受限，' + BLOCK + '；肘关节内侧无压痛，外翻稳定，下尺桡关节无压痛；伸拇、伸指有力，手部感觉运动正常。影像示' + FRACTURE + '。' + LABS + '。',
      basis: '1. 明确跌倒手掌撑地外伤史，伤后{side}肘外侧疼痛、肿胀及活动受限。\n2. 查体桡骨头压痛，' + BLOCK + '。\n3. X线及CT示' + FRACTURE + '。',
      differential: '1. 肘关节恐怖三联征：肱尺关节对位正常，冠突完整，可排除。\n2. Essex-Lopresti损伤：腕部及下尺桡关节无压痛，前臂骨间膜区无压痛，腕关节X线示下尺桡关节正常，可排除。\n3. 肱骨小头骨折：CT示肱骨小头完整，可排除。',
      diagnosis: '{diagnosis}',
      plan: '1. 骨科护理常规，二级护理，{{普通饮食|糖尿病饮食|低盐低脂饮食}}。\n2. 长臂后托固定，患肢抬高、冰敷，多模式镇痛。\n3. 观察手指血运及伸拇、伸指功能。\n4. 完善术前检查。\n5. Caprini评分为低危，予早期下床活动及踝泵运动预防VTE。\n6. Mason Ⅱ型骨折移位并前臂旋转机械性阻挡，具备手术指征，计划入院后' + TIMING + '行{treatment}。'
    },
    attending: {
      condition: '患者诉{side}肘外侧疼痛{{较入院时减轻|无明显变化}}，无手指麻木，精神、饮食及大小便正常。查体：后托固定在位，{side}肘外侧肿胀{{较前减轻|同前}}，桡骨头压痛，外翻稳定，下尺桡关节无压痛，伸拇、伸指有力，手部感觉正常。复核CT示' + FRACTURE + '。',
      opinion: '目前诊断为{diagnosis}。部分关节面骨折移位>2mm，' + BLOCK + '，非手术治疗遗留前臂旋转受限及创伤性关节炎，具备手术指征；骨块完整可固定，选择无头加压螺钉内固定，术后早期活动。',
      plan: '完成术前讨论，核对{side}侧手术标识、影像及内固定准备，于入院后' + TIMING + '经Kocher入路行{treatment}；继续制动、抬高及消肿。'
    },
    preop: {
      summary: '患者因“' + CAUSE + '致{side}肘外侧疼痛伴活动受限' + INJURY_TIME + '”入院。入院后查体及影像支持{diagnosis}。' + HISTORY + '。' + LABS + '。',
      preDiagnosis: '{diagnosis}',
      indication: FRACTURE + '，' + BLOCK + '，具备切开复位内固定指征。',
      operation: '{treatment}',
      anesthesia: ANESTHESIA,
      prep: '术前检查{{无明显异常|异常项已处理，可耐受手术}}；麻醉术前评估可耐受手术；已完成手术侧别标识、器械及内固定准备、禁食水及围手术期宣教；手术风险及替代治疗方案（含桡骨头置换）已沟通。\n注意事项：前臂旋前位显露，使骨间后神经远离术野，向远端显露不超过桡骨颈；于外侧尺骨副韧带前方切开关节囊，保护外侧尺骨副韧带；无头加压螺钉钉尾埋于软骨下；固定后检查前臂旋转无阻挡；修复环状韧带及关节囊。'
    },
    operation: {
      preDiagnosis: '{diagnosis}',
      name: '{treatment}',
      anesthesia: ANESTHESIA,
      process: '核对患者身份、{side}侧手术标识及手术名称，完成手术安全核查；' + ANESTHESIA + '满意后取仰卧位，{side}上肢外展置于手术桌，上臂近端上气囊止血带，常规消毒铺巾，驱血后止血带充气。\n前臂旋前位，取肘外侧Kocher切口，自肱骨外上髁近端沿肘肌与尺侧腕伸肌间隙斜向远端，长约{{5cm|6cm}}，切开皮肤、皮下组织及深筋膜，经肘肌与尺侧腕伸肌间隙进入，于外侧尺骨副韧带前方纵行切开关节囊及环状韧带，显露桡骨头，保护外侧尺骨副韧带。\n术中见桡骨头前外侧部分关节面骨折，骨块{{#骨块:2块|1块}}，向下移位并轻度翻转，关节腔积血，肱骨小头软骨{{完整|轻度挫伤}}。清除血肿及游离的小骨软骨碎屑，复位骨块，恢复关节面平整，克氏针临时固定，自骨块关节面边缘置入无头加压螺钉' + SCREWS + '，钉尾埋于软骨下，内固定型号见植入物登记。\n透视正侧位示桡骨头复位良好，关节面平整，螺钉未穿出对侧皮质。被动旋转前臂，旋前、旋后无阻挡，活动顺畅，肘关节屈伸及外翻稳定。以可吸收缝线修复环状韧带及关节囊，松止血带彻底止血，冲洗切口，逐层缝合，无菌敷料包扎，前臂吊带保护。术中出血' + BLOOD + '，未输血，术毕{side}桡动脉搏动可触及，手指末梢血运良好，安返病房。'
    },
    postop: {
      brief: '患者今日在' + ANESTHESIA + '下经Kocher入路行{treatment}，手术顺利，历时{{约1小时|约45分钟|约1.5小时}}，桡骨头解剖复位，无头加压螺钉' + SCREWS + '固定，前臂旋转无阻挡，术中出血' + BLOOD + '，未输血。术毕安返病房，神志清楚，生命体征平稳。',
      management: '监测生命体征及麻醉恢复，多模式镇痛，预防性抗菌药物术后24小时内停用；前臂吊带保护，患肢抬高、冰敷；麻醉作用消退后检查并记录伸拇、伸指功能，开始手指主动屈伸；早期下床活动及踝泵运动预防VTE。',
      watch: '观察切口敷料，手指血运及伸拇、伸指功能（骨间后神经），警惕出血、骨间后神经损伤及肘关节僵硬。'
    },
    'postday-1': {
      change: '{treatment}后第1天，诉{side}肘外侧切口疼痛{{可耐受|较术毕减轻}}，无手指麻木。精神{{尚可|欠佳}}，饮食{{可|差}}，大小便正常。',
      exam: '查体：' + VITALS + '。{side}肘外侧{{轻度|中度}}肿胀，切口敷料{{干燥|少量渗血}}；桡动脉搏动可触及，手指末梢血运良好，伸拇、伸指有力，手部感觉正常。',
      assessment: '术后一般情况平稳，未见神经血管损伤表现。',
      plan: '继续抬高患肢、冰敷及镇痛，预防性抗菌药物术后24小时内停用；开始肘关节主动屈伸及前臂旋转训练；复查{side}肘关节正侧位X线。'
    },
    'postday-2': {
      change: '{treatment}后第2天，诉{side}肘外侧疼痛{{较前减轻|无明显变化}}，无手指麻木。精神、饮食及睡眠{{尚可|欠佳}}，大小便正常。',
      exam: '查体：' + VITALS + '。{side}肘外侧肿胀{{较前减轻|同前}}，切口对合整齐，{{敷料干燥，无红肿渗液|边缘轻度红肿，无脓性渗液}}，伸拇、伸指有力。{{复查X线示桡骨头复位良好，螺钉位置满意。|}}肘关节主动屈伸约{{20°～120°|30°～110°}}，前臂旋前约{{60°|50°}}、旋后约{{50°|40°}}。',
      assessment: '术后恢复顺利。',
      plan: '继续镇痛，切口换药；继续肘关节主动屈伸及前臂旋转训练。'
    },
    'postday-3': {
      change: '{treatment}后第3天，诉{side}肘外侧疼痛{{较前减轻|无明显变化}}。精神、饮食及睡眠{{可|较前改善}}，大小便正常。',
      exam: '查体：' + VITALS + '。{side}肘外侧肿胀{{较前减轻|同前}}，切口{{对合良好，无红肿渗液|干燥，无新增渗液}}，伸拇、伸指有力。肘关节主动屈伸约{{10°～130°|20°～120°}}，前臂旋前约{{70°|60°}}、旋后约{{60°|50°}}。',
      assessment: '恢复顺利，切口未见感染征象。',
      plan: '继续切口换药及肘关节功能训练；计划今日出院。'
    },
    discharge: {
      admission: '患者因' + CAUSE + '致{side}肘外侧疼痛伴活动受限' + INJURY_TIME + '入院，查体{side}肘外侧肿胀，桡骨头压痛，' + BLOCK + '，影像示' + FRACTURE + '。',
      admitDiagnosis: '{diagnosis}',
      course: '入院后予后托固定、抬高患肢及镇痛，完成术前讨论及知情沟通，于入院后' + TIMING + '在' + ANESTHESIA + '下经Kocher入路行{treatment}，无头加压螺钉' + SCREWS + '固定，术中出血' + BLOOD + '，未输血。术后予镇痛及肘关节早期功能训练，预防性抗菌药物术后24小时内停用。术后恢复顺利，无明显并发症。复查X线示桡骨头复位良好，内固定位置满意。',
      status: '体温正常，饮食、睡眠及大小便正常，切口{{对合良好，无红肿渗液，未拆线|愈合良好，已拆线}}，{side}肘外侧{{少量残余肿胀|无明显肿胀}}，手指血运良好，伸拇、伸指有力。肘关节主动屈伸约{{10°～130°|20°～120°}}，前臂旋前约{{70°|60°}}、旋后约{{60°|50°}}。',
      orders: '1. 保持切口清洁干燥，术后14天门诊拆线。\n2. 每日肘关节主动屈伸及前臂旋转训练，逐步恢复全范围活动；术后6周内患肢不提重物、不撑地，术后6周开始力量训练。\n3. 按出院处方口服镇痛药物。\n4. 术后2周、6周、3个月门诊复查{side}肘关节正侧位X线及功能。\n5. 已向患者及家属交代返院指征：切口红肿渗液、持续发热、肘部疼痛加重、伸指伸拇无力、肘关节活动度逐渐减小。'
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

  // 关联包：粉碎骨折（Mason Ⅲ型），骨折块3块以上内固定难以获得稳定，行桡骨头置换。
  const arthroplasty = variant([
    ['*', '', FRACTURE, '{side}桡骨头粉碎骨折（Mason Ⅲ型，累及整个桡骨头，骨折块{{#骨块:4块|3块|5块}}，移位明显）'],
    ['admission', 'aux', '，关节面台阶约{{2.5mm|3mm}}', ''],
    ['first', 'plan', 'Mason Ⅱ型骨折移位并前臂旋转机械性阻挡，具备手术指征，', 'Mason Ⅲ型粉碎骨折，内固定难以获得稳定，具备桡骨头置换指征，'],
    ['attending', 'opinion', '部分关节面骨折移位>2mm，', '桡骨头粉碎骨折移位，'],
    ['attending', 'opinion', '骨块完整可固定，选择无头加压螺钉内固定，术后早期活动。', '骨折块3块以上，内固定难以获得稳定，单纯切除桡骨头可致肘关节外翻不稳及桡骨近端移位，选择桡骨头置换，术后早期活动。'],
    ['attending', 'plan', '影像及内固定准备', '影像及桡骨头假体准备'],
    ['preop', 'indication', '具备切开复位内固定指征。', '骨折块3块以上，内固定难以获得稳定，具备桡骨头置换指征。'],
    ['preop', 'prep', '器械及内固定准备', '器械及桡骨头假体准备'],
    ['preop', 'prep', '手术风险及替代治疗方案（含桡骨头置换）已沟通。', '手术风险（含假体松动及肱骨小头磨损）及替代治疗方案（含桡骨头切除）已沟通。'],
    ['preop', 'prep', '无头加压螺钉钉尾埋于软骨下；固定后检查前臂旋转无阻挡；', '取出的桡骨头骨块拼合测量假体直径，假体高度与尺骨冠突外侧缘平齐，避免过长；置入后检查前臂旋转无阻挡、肱桡关节匹配；'],
    ['operation', 'process', '术中见桡骨头前外侧部分关节面骨折，骨块{{#骨块:2块|1块}}，向下移位并轻度翻转，关节腔积血，肱骨小头软骨{{完整|轻度挫伤}}。清除血肿及游离的小骨软骨碎屑，复位骨块，恢复关节面平整，克氏针临时固定，自骨块关节面边缘置入无头加压螺钉' + SCREWS + '，钉尾埋于软骨下，内固定型号见植入物登记。', '术中见桡骨头粉碎骨折，骨折块{{#骨块:4块|3块|5块}}，部分骨块游离，关节腔积血，肱骨小头软骨{{完整|轻度挫伤}}。清除血肿，取出全部桡骨头骨折块，台上拼合测量桡骨头直径；于桡骨颈骨折处以摆锯修整截骨面，扩髓后置入桡骨头假体试模，复位后检查假体高度与尺骨冠突外侧缘平齐，肱桡关节匹配，前臂旋转无阻挡，植入桡骨头假体，型号见植入物登记。'],
    ['operation', 'process', '透视正侧位示桡骨头复位良好，关节面平整，螺钉未穿出对侧皮质。', '透视正侧位示桡骨头假体位置良好，肱桡关节及肱尺关节对位正常。'],
    ['postop', 'brief', '桡骨头解剖复位，无头加压螺钉' + SCREWS + '固定，', '置入桡骨头假体，假体高度合适，'],
    ['postday-2', 'exam', '{{复查X线示桡骨头复位良好，螺钉位置满意。|}}', '{{复查X线示桡骨头假体位置良好，肱桡关节对位正常。|}}'],
    ['discharge', 'course', '无头加压螺钉' + SCREWS + '固定，', '置入桡骨头假体，'],
    ['discharge', 'course', '复查X线示桡骨头复位良好，内固定位置满意。', '复查X线示桡骨头假体位置良好，肱桡关节对位正常。']
  ]);
  const errors = globalThis.HajimiWriterPacks.register([
    {id: 'pack-guke-radial-head', title: '桡骨头骨折 · 无头加压螺钉内固定', diagnosis: '{side}桡骨头骨折',
      treatment: {kind: 'surgery', name: '{side}桡骨头骨折切开复位内固定术'}, docs,
      ready: true, source: {author: 'Claude，按 Rockwood and Green\'s Fractures in Adults 第10版第41章、Mason 分型、AO Surgery Reference（Proximal forearm）、StatPearls 编写', review: '待负责人医学审核'}},
    {id: 'pack-guke-radial-head-arthroplasty', extends: 'pack-guke-radial-head', title: '桡骨头粉碎骨折（Mason Ⅲ型）· 桡骨头置换',
      diagnosis: '{side}桡骨头粉碎性骨折', treatment: {kind: 'surgery', name: '{side}桡骨头置换术'}, docs: arthroplasty,
      ready: true, source: {author: 'Claude，按 Open reduction and internal fixation of fractures of the radial head（J Bone Joint Surg Am 2002：关节面骨折块3块以上内固定效果差）、AO Surgery Reference（Radial head：arthroplasty）、StatPearls 编写', review: '待负责人医学审核'}}
  ]);
  if (problems.length) errors.push(...problems);
  if (errors.length) console.error('桡骨头骨折病种包格式有误：', errors);
})();

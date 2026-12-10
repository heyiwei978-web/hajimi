/* 书写台病种包：髋臼后壁骨折伴髋关节后脱位 · Kocher-Langenbeck入路切开复位内固定（创伤基础包）。
   负责人 2026-12-06 要求：除左右侧外全部预设，医生只选侧别；以典型病例为基础，不写不确定的内容。
   《Rockwood and Green's Fractures in Adults》第10版第51章（髋臼骨折）。
   默认按成人仪表盘损伤所致髋关节后脱位伴单纯后壁骨折（Letournel后壁骨折，骨折块约占后壁关节面45%，伴边缘压缩）书写：
   伤后6小时内急诊闭合复位，复位后股骨髁上骨牵引，CT确认同心圆复位、股骨头及股骨颈无骨折、前后柱完整；入院后第5天健侧卧位经Kocher-Langenbeck入路，
   保护坐骨神经及旋股内侧动脉深支，撬起边缘压缩骨块植骨，拉力螺钉及3.5mm重建钢板支撑固定；术后口服吲哚美辛6周预防异位骨化，足尖着地负重6周、12周完全负重。
   参考：Letournel & Judet《Fractures of the Acetabulum》；AO Surgery Reference — Acetabulum（posterior wall, Kocher-Langenbeck approach）；
   Moed 等 后壁骨折疗效（JBJS Am 2002）；StatPearls: Acetabular Fractures、Hip Dislocation。
   关联包：伴坐骨神经损伤（腓总神经部为主，闭合复位前即有足下垂），经Kocher-Langenbeck入路显露时探查坐骨神经、清除周围血肿，
   术后踝足支具维持踝关节中立位、被动活动防跟腱挛缩，营养神经治疗，伤后3周、3个月、6个月复查肌电图。
   医学内容，需负责人审核。 */
(() => {
  'use strict';
  const ANESTHESIA = '全身麻醉';
  const LABS = '{{#入院检验:血常规、凝血功能、肝肾功能、电解质及血糖未见明显异常，心电图示窦性心律|血常规示白细胞轻度升高，凝血功能、肝肾功能及电解质未见明显异常，心电图示窦性心律}}';
  const HISTORY = '{{#既往史:既往体健|既往有高血压病史，血压控制可|既往有2型糖尿病史，血糖控制可}}';
  const INJURY_TIME = '{{#受伤时间:3小时|5小时|2小时}}';
  const CAUSE = '{{#致伤原因:驾车发生交通事故膝部撞击仪表盘|乘车发生交通事故膝部撞击前排座椅|高处坠落}}';
  const TIMING = '{{#手术时机:第5天|第4天|第6天}}';
  const BLOOD = '{{#出血量:约300mL|约200mL|约400mL}}';
  const VITALS = '{{体温正常，生命体征平稳|低热，余生命体征平稳}}';
  const FRACTURE = '{side}髋臼后壁骨折，骨折块约占后壁关节面的45%，向后上方移位，伴后壁边缘压缩';
  const REDUCED = '{side}髋关节同心圆复位，关节内未见游离骨块，股骨头及股骨颈未见骨折，前柱及后柱完整';
  const NERVE = '{side}足背伸、跖屈及拇趾背伸肌力5级，小腿及足部感觉正常，足背动脉搏动可触及';

  const docs = {
    admission: {
      hpi: '患者' + INJURY_TIME + '前' + CAUSE + '，伤后即感{side}髋部疼痛，{side}下肢屈曲、内收、内旋、短缩畸形，不能站立行走，无昏迷，无胸腹部疼痛。急诊X线及CT提示{side}髋关节后脱位伴髋臼后壁骨折，股骨颈未见骨折，伤后6小时内于急诊在静脉麻醉下行{side}髋关节闭合复位，复位后行{side}股骨髁上骨牵引，收入院。伤后神志清楚，精神可，大小便正常。',
      specialty: '{side}股骨髁上骨牵引在位，牵引重量5kg，针道无渗出。{side}下肢无短缩及旋转畸形，{side}髋部及臀部肿胀，大转子后方及臀部压痛明显，髋关节活动因疼痛受限。{side}膝前方皮肤擦伤，髌骨无压痛，膝关节无肿胀，后抽屉试验阴性。' + NERVE + '。',
      aux: '复位前骨盆正位X线示{side}髋关节后脱位伴髋臼后壁骨折。复位后骨盆正位及{side}髋关节闭孔斜位、髂骨斜位X线示{side}髋关节同心圆复位，髋臼后壁骨折块向后上方移位。复位后骨盆CT三维重建示' + FRACTURE + '，' + REDUCED + '。{side}膝关节X线未见骨折。\n' + LABS + '。',
      diagnosis: '{diagnosis}'
    },
    first: {
      features: '患者因“' + CAUSE + '致{side}髋部疼痛伴活动受限' + INJURY_TIME + '”入院，' + HISTORY + '。伤后{side}髋关节后脱位，已于急诊闭合复位并行{side}股骨髁上骨牵引。查体：{side}髋部及臀部肿胀、压痛，髋关节活动受限，{side}膝前方皮肤擦伤，后抽屉试验阴性，' + NERVE + '。影像示' + FRACTURE + '，' + REDUCED + '。' + LABS + '。',
      basis: '1. 明确外伤史，伤后{side}下肢屈曲、内收、内旋、短缩畸形，不能站立行走。\n2. 复位前X线示{side}髋关节后脱位伴髋臼后壁骨折。\n3. 复位后CT示' + FRACTURE + '。',
      differential: '1. 股骨头骨折（Pipkin骨折）：CT示股骨头完整，可排除。\n2. 髋臼后柱骨折或横形伴后壁骨折：CT示髂坐线连续，前柱及后柱完整，为单纯后壁骨折。\n3. 坐骨神经损伤：坐骨神经支配区感觉运动正常，可排除。\n4. 同侧膝关节后交叉韧带损伤：髌骨无压痛，后抽屉试验阴性，不支持。',
      diagnosis: '{diagnosis}',
      plan: '1. 骨科护理常规，一级护理，普通饮食。\n2. {side}股骨髁上骨牵引，牵引重量5kg，维持髋关节复位，针道护理；患肢外展中立位。\n3. 观察{side}下肢感觉运动及坐骨神经功能。\n4. 完善术前检查，备血。\n5. Caprini评分为高危，予健侧足底静脉泵机械预防，入院行双下肢静脉超声检查，入院第2天起予低分子肝素皮下注射，术前12小时停用。\n6. 髋臼后壁骨折块约占后壁关节面45%伴边缘压缩，髋关节后方不稳定，具备切开复位内固定指征，计划入院后' + TIMING + '行{treatment}。'
    },
    attending: {
      condition: '患者诉{side}髋部疼痛{{较入院时减轻|无明显变化}}，精神、饮食及大小便正常。查体：骨牵引在位，{side}下肢无短缩及旋转畸形，{side}髋部肿胀{{较前减轻|同前}}，' + NERVE + '。复核CT示' + FRACTURE + '，' + REDUCED + '。',
      opinion: '目前诊断为{diagnosis}。后壁骨折块约占后壁关节面45%并伴边缘压缩，髋关节后方不稳定，非手术治疗易再脱位并遗留创伤性关节炎，具备手术指征；经Kocher-Langenbeck入路，保护坐骨神经及旋股内侧动脉深支，撬起边缘压缩骨块并植骨支撑，拉力螺钉及重建钢板支撑固定后壁；术后口服吲哚美辛预防异位骨化，限制负重至术后12周。',
      plan: '完成术前讨论，核对{side}侧手术标识、影像及内固定准备，备血，于入院后' + TIMING + '行{treatment}；继续骨牵引，术前12小时停用低分子肝素。'
    },
    preop: {
      summary: '患者因“' + CAUSE + '致{side}髋部疼痛伴活动受限' + INJURY_TIME + '”入院。入院后查体及影像支持{diagnosis}。' + HISTORY + '。' + LABS + '。',
      preDiagnosis: '{diagnosis}',
      indication: FRACTURE + '，髋关节后方不稳定，具备切开复位内固定指征。',
      operation: '{treatment}',
      anesthesia: ANESTHESIA,
      prep: '术前检查{{无明显异常|异常项已处理，可耐受手术}}；麻醉术前评估可耐受手术；术前12小时已停用低分子肝素；已备悬浮红细胞2U；已完成手术侧别标识、髋臼器械及内固定准备、禁食水及围手术期宣教；手术风险及替代治疗方案已沟通。\n注意事项：伸髋屈膝位松弛坐骨神经，全程保护；外旋肌群于止点约1.5cm处切断，保留股方肌，保护旋股内侧动脉深支；后壁骨块保留关节囊附着；清除关节内碎骨块，撬起边缘压缩骨块并植骨；透视闭孔斜位及髂骨斜位确认后壁复位、螺钉不进入关节。'
    },
    operation: {
      preDiagnosis: '{diagnosis}',
      name: '{treatment}',
      anesthesia: ANESTHESIA,
      process: '核对患者身份、{side}侧手术标识及手术名称，完成手术安全核查；' + ANESTHESIA + '满意后去除骨牵引，取健侧卧位，常规消毒铺巾，{side}下肢消毒包裹，可自由活动。\n采用{side}髋Kocher-Langenbeck入路：以大转子为中心作弧形切口，近端弧向髂后上棘，远端沿股骨干外侧延伸，长约{{16cm|18cm}}。切开阔筋膜，沿纤维方向钝性分开臀大肌。伸髋屈膝位于股方肌表面找到坐骨神经并全程保护。标记梨状肌及闭孔内肌联合腱，于止点约1.5cm处切断，向内侧翻开保护坐骨神经，保留股方肌，保护旋股内侧动脉深支。\n显露髋臼后壁，见后壁骨折块向后上方移位，保留关节囊附着，后壁边缘关节面压缩。以关节囊附着为铰链翻开骨折块，冲洗关节腔，清除关节内血块及小碎骨块，见股骨头软骨{{轻度挫伤|完整}}。以股骨头为模板撬起压缩的边缘骨块，其下方缺损植入{{同种异体骨|取自大转子的自体松质骨}}支撑。\n复位后壁骨折块，克氏针临时固定，平行于关节面置入3.5mm拉力螺钉2枚，将3.5mm重建钢板预弯后自坐骨向髋臼上方髂骨支撑固定后壁，两端各置入螺钉3枚，内固定型号见植入物登记。\n透视骨盆正位、闭孔斜位及髂骨斜位示后壁骨折复位良好，髋关节同心圆对位，螺钉未进入关节。屈髋90°内收内旋检查，髋关节稳定。冲洗切口，将梨状肌及闭孔内肌联合腱缝回止点，留置引流管1根，逐层缝合阔筋膜、皮下及皮肤，无菌敷料包扎。术中出血' + BLOOD + '，未输血，术毕患者清醒后' + NERVE + '，安返病房。'
    },
    postop: {
      brief: '患者今日在' + ANESTHESIA + '下行{treatment}，手术顺利，历时{{约2.5小时|约2小时|约3小时}}，经Kocher-Langenbeck入路撬起边缘压缩骨块植骨支撑，拉力螺钉及重建钢板固定后壁，髋关节同心圆对位、稳定，术中出血' + BLOOD + '，未输血。术毕安返病房，神志清楚，生命体征平稳，{side}足背伸及拇趾背伸有力。',
      management: '监测生命体征及引流量，复查血常规；多模式镇痛，预防性抗菌药物术后24小时内停用；术后12小时起予低分子肝素皮下注射预防VTE，配合足底静脉泵及踝泵运动；口服吲哚美辛预防异位骨化，联合质子泵抑制剂保护胃黏膜；患肢外展中立位，两腿间置外展枕，避免屈髋超过90°及内收内旋；术后第1天开始股四头肌等长收缩，术后第2天扶双拐下地，{side}下肢足尖着地负重。',
      watch: '观察切口及引流量，警惕出血及切口感染；观察{side}足背伸、拇趾背伸及足背感觉，警惕坐骨神经损伤；观察下肢肿胀及小腿周径，警惕深静脉血栓；保持外展中立位，防止髋关节再脱位。'
    },
    'postday-1': {
      change: '{treatment}后第1天，诉{side}髋部切口疼痛{{可耐受|较术毕减轻}}，无足部麻木。精神{{尚可|欠佳}}，饮食{{可|差}}，大小便正常。',
      exam: '查体：' + VITALS + '。{side}髋部切口敷料{{干燥|少量渗血}}，引流管通畅，引流液约{{150mL|100mL|200mL}}，色暗红；外展枕在位，' + NERVE + '，双侧小腿软。',
      assessment: '术后一般情况平稳，未见坐骨神经损伤表现。',
      plan: '继续镇痛、吲哚美辛预防异位骨化及低分子肝素预防VTE，预防性抗菌药物术后24小时内停用；股四头肌等长收缩及踝泵运动；复查骨盆正位及{side}髋关节闭孔斜位、髂骨斜位X线，复查血常规。'
    },
    'postday-2': {
      change: '{treatment}后第2天，诉{side}髋部疼痛{{较前减轻|无明显变化}}，无足部麻木。精神、饮食及睡眠{{尚可|欠佳}}，大小便正常。',
      exam: '查体：' + VITALS + '。切口对合整齐，{{敷料干燥，无红肿渗液|边缘轻度红肿，无脓性渗液}}；引流液约{{30mL|20mL}}，色淡红；' + NERVE + '。{{复查X线示后壁骨折复位良好，髋关节同心圆对位，内固定位置满意。|}}',
      assessment: '术后恢复顺利。',
      plan: '拔除引流管，切口换药；扶双拐下地，{side}下肢足尖着地负重，继续股四头肌及踝泵训练，避免屈髋超过90°及内收内旋。'
    },
    'postday-3': {
      change: '{treatment}后第3天，诉{side}髋部疼痛{{较前减轻|无明显变化}}。精神、饮食及睡眠{{可|较前改善}}，大小便正常。',
      exam: '查体：' + VITALS + '。切口{{对合良好，无红肿渗液|干燥，无新增渗液}}，' + NERVE + '，双侧小腿软。扶双拐可独立行走，{side}下肢足尖着地。',
      assessment: '恢复顺利，切口未见感染征象。',
      plan: '继续切口换药及下肢功能训练；计划今日出院。'
    },
    discharge: {
      admission: '患者因' + CAUSE + '致{side}髋部疼痛伴活动受限' + INJURY_TIME + '入院，伤后{side}髋关节后脱位，急诊闭合复位后行{side}股骨髁上骨牵引，影像示' + FRACTURE + '，' + REDUCED + '。',
      admitDiagnosis: '{diagnosis}',
      course: '入院后予{side}股骨髁上骨牵引、镇痛及VTE预防，完成术前讨论及知情沟通，于入院后' + TIMING + '在' + ANESTHESIA + '下行{treatment}，经Kocher-Langenbeck入路撬起边缘压缩骨块植骨，拉力螺钉及重建钢板固定后壁，术中出血' + BLOOD + '，未输血。术后予镇痛、VTE预防、吲哚美辛预防异位骨化及早期功能训练，预防性抗菌药物术后24小时内停用。术后恢复顺利，未发生坐骨神经损伤、切口感染及髋关节再脱位。复查X线示后壁骨折复位良好，髋关节同心圆对位，内固定位置满意。',
      status: '体温正常，饮食、睡眠及大小便正常，切口{{对合良好，无红肿渗液，未拆线|愈合良好，已拆线}}，' + NERVE + '。扶双拐可独立行走，{side}下肢足尖着地负重。',
      orders: '1. 保持切口清洁干燥，术后14天门诊拆线。\n2. 扶双拐行走，{side}下肢足尖着地负重（不超过10kg）至术后6周，术后6周起部分负重，术后12周完全负重；术后6周内避免屈髋超过90°、内收及内旋，不坐矮凳，不跷二郎腿。\n3. 继续口服吲哚美辛至术后6周预防异位骨化，同时口服质子泵抑制剂。\n4. 按出院处方完成VTE预防疗程，不自行增减或叠加抗凝药。\n5. 术后6周、3个月、6个月、12个月门诊复查骨盆正位及{side}髋关节闭孔斜位、髂骨斜位X线，术后3个月复查{side}髋关节MRI，观察股骨头血运。\n6. 已向患者及家属交代返院指征：切口红肿渗液、持续发热、髋部疼痛加重或下肢畸形、足下垂或足部麻木、下肢肿痛、胸闷气促，以及切口渗血增多、黑便、血尿。'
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

  // 关联包：伴坐骨神经损伤（腓总神经部为主，闭合复位前即已存在），术中经Kocher-Langenbeck入路探查松解坐骨神经，术后踝足支具、肌电图随访。
  const GRADE = '{{#背伸肌力:1级|0级|2级}}';
  const PALSY = '{side}足下垂，踝背伸及拇趾背伸肌力' + GRADE + '，踝跖屈肌力5级，小腿外侧及足背感觉减退，足底感觉正常，足背动脉搏动可触及';
  const sciatic = variant([
    ['admission', 'hpi', '{side}下肢屈曲、内收、内旋、短缩畸形，不能站立行走，', '{side}下肢屈曲、内收、内旋、短缩畸形，{side}足不能背伸，足背麻木，不能站立行走，'],
    ['admission', 'hpi', '急诊X线及CT提示', '急诊复位前查体{side}踝背伸及拇趾背伸不能，小腿外侧及足背感觉减退，X线及CT提示'],
    ['admission', 'hpi', '{side}髋关节闭合复位，复位后行{side}股骨髁上骨牵引，', '{side}髋关节闭合复位，复位后{side}足背伸及足背感觉同复位前，行{side}股骨髁上骨牵引，'],
    ['first', 'basis', '3. 复位后CT示' + FRACTURE + '。', '3. 复位后CT示' + FRACTURE + '。\n4. 闭合复位前即有{side}足下垂，踝背伸及拇趾背伸肌力' + GRADE + '，小腿外侧及足背感觉减退，足底感觉正常，复位后同前。'],
    ['first', 'differential', '3. 坐骨神经损伤：坐骨神经支配区感觉运动正常，可排除。', '3. 腓骨头水平腓总神经损伤：足下垂与髋关节后脱位同时出现，腓骨头处无压痛及皮肤挫伤，符合坐骨神经损伤，不支持。'],
    ['first', 'plan', '3. 观察{side}下肢感觉运动及坐骨神经功能。', '3. 每日记录{side}踝背伸、拇趾背伸肌力及小腿外侧、足背感觉；佩戴{side}踝足支具维持踝关节中立位，踝关节及足趾被动活动，防止跟腱挛缩；营养神经治疗；计划伤后3周行肌电图及神经传导检查。'],
    ['attending', 'condition', NERVE + '。复核CT', NERVE + '，与入院时比较无变化。复核CT'],
    ['attending', 'opinion', '经Kocher-Langenbeck入路，保护坐骨神经及旋股内侧动脉深支，', '合并{side}坐骨神经损伤（腓总神经部为主），闭合复位前即已存在，复位后无变化，为脱位及骨折移位所致；经Kocher-Langenbeck入路，显露坐骨神经后探查其连续性，清除神经周围血肿，全程保护，并保护旋股内侧动脉深支，'],
    ['attending', 'opinion', '限制负重至术后12周。', '限制负重至术后12周；术后踝足支具维持踝关节中立位，肌电图随访神经恢复。'],
    ['*', '', NERVE, PALSY],
    ['preop', 'indication', '具备切开复位内固定指征。', '具备切开复位内固定指征；伴{side}坐骨神经损伤，术中探查松解坐骨神经。'],
    ['preop', 'prep', '手术风险及替代治疗方案已沟通。', '手术风险（含坐骨神经功能恢复不完全）及替代治疗方案已沟通。'],
    ['preop', 'prep', '注意事项：伸髋屈膝位松弛坐骨神经，全程保护；', '注意事项：伸髋屈膝位松弛坐骨神经，显露后探查坐骨神经连续性，清除神经周围血肿，全程保护，避免牵拉；'],
    ['operation', 'process', '伸髋屈膝位于股方肌表面找到坐骨神经并全程保护。', '伸髋屈膝位于股方肌表面找到坐骨神经，向近端探查至坐骨大切迹，见坐骨神经外膜挫伤、周围血肿，神经连续性完整，未见断裂及骨块卡压，清除神经周围血肿，全程保护，避免牵拉。'],
    ['operation', 'process', '术毕患者清醒后' + PALSY + '，', '术毕患者清醒后{side}下肢感觉运动同术前，足背动脉搏动可触及，'],
    ['postop', 'brief', '经Kocher-Langenbeck入路撬起边缘压缩骨块植骨支撑，', '经Kocher-Langenbeck入路探查坐骨神经，见神经外膜挫伤、连续性完整，清除神经周围血肿；撬起边缘压缩骨块植骨支撑，'],
    ['postop', 'brief', '{side}足背伸及拇趾背伸有力。', '{side}下肢感觉运动同术前。'],
    ['postop', 'management', '两腿间置外展枕，', '两腿间置外展枕，{side}踝足支具维持踝关节中立位，踝关节及足趾被动活动，'],
    ['postop', 'management', '配合足底静脉泵及踝泵运动；', '配合足底静脉泵及健侧踝泵运动；'],
    ['postop', 'management', '联合质子泵抑制剂保护胃黏膜；', '联合质子泵抑制剂保护胃黏膜；营养神经治疗；'],
    ['postop', 'watch', '观察{side}足背伸、拇趾背伸及足背感觉，警惕坐骨神经损伤；', '观察{side}足背伸、拇趾背伸及足背感觉，与术前对照，警惕坐骨神经损伤加重；观察踝足支具下皮肤，防止压疮；'],
    ['postday-1', 'change', '无足部麻木。', '{side}足背麻木同术前。'],
    ['postday-1', 'exam', '外展枕在位，', '外展枕及踝足支具在位，'],
    ['postday-1', 'assessment', '未见坐骨神经损伤表现。', '坐骨神经功能同术前，无加重。'],
    ['postday-1', 'plan', '股四头肌等长收缩及踝泵运动；', '股四头肌等长收缩，{side}踝关节及足趾被动活动，健侧踝泵运动；'],
    ['postday-2', 'change', '无足部麻木。', '{side}足背麻木同前。'],
    ['postday-2', 'plan', '扶双拐下地，{side}下肢足尖着地负重，继续股四头肌及踝泵训练，', '佩戴{side}踝足支具扶双拐下地，{side}下肢足尖着地负重，继续股四头肌训练及{side}踝关节被动活动，'],
    ['postday-3', 'exam', '扶双拐可独立行走，', '佩戴踝足支具扶双拐可独立行走，'],
    ['discharge', 'admission', '伤后{side}髋关节后脱位，', '伤后{side}髋关节后脱位伴{side}足下垂、小腿外侧及足背感觉减退，'],
    ['discharge', 'course', '经Kocher-Langenbeck入路撬起边缘压缩骨块植骨，', '经Kocher-Langenbeck入路探查松解坐骨神经（外膜挫伤、连续性完整），撬起边缘压缩骨块植骨，'],
    ['discharge', 'course', '吲哚美辛预防异位骨化及早期功能训练，', '吲哚美辛预防异位骨化、营养神经治疗、{side}踝足支具及早期功能训练，'],
    ['discharge', 'course', '未发生坐骨神经损伤、切口感染及髋关节再脱位。', '未发生切口感染及髋关节再脱位，{side}坐骨神经功能同术前。'],
    ['discharge', 'status', '扶双拐可独立行走，', '佩戴踝足支具扶双拐可独立行走，'],
    ['discharge', 'orders', '\n6. 已向患者及家属交代返院指征：', '\n6. 行走时佩戴{side}踝足支具，夜间佩戴维持踝关节中立位，每日被动活动踝关节及足趾，防止跟腱挛缩及支具压疮；继续营养神经治疗；伤后3周、3个月、6个月复查肌电图，骨科及康复科随访坐骨神经恢复情况。\n7. 已向患者及家属交代返院指征：'],
    ['discharge', 'orders', '足下垂或足部麻木', '足部麻木或无力加重、支具压迫处皮肤破溃']
  ]);
  const errors = globalThis.HajimiWriterPacks.register([
    {id: 'pack-guke-acetabulum', title: '髋臼后壁骨折伴髋关节后脱位 · K-L入路内固定', diagnosis: '{side}髋臼后壁骨折伴髋关节后脱位',
      treatment: {kind: 'surgery', name: '{side}髋臼后壁骨折切开复位内固定术'}, docs,
      ready: true, source: {author: 'Claude，按 Rockwood and Green\'s Fractures in Adults 第10版第51章、Letournel 髋臼骨折分型、AO Surgery Reference（Acetabulum）、Moed 等（JBJS Am 2002）、StatPearls 编写', review: '待负责人医学审核'}},
    {id: 'pack-guke-acetabulum-sciatic', extends: 'pack-guke-acetabulum', title: '髋臼后壁骨折伴髋关节后脱位及坐骨神经损伤 · K-L入路内固定＋坐骨神经探查',
      diagnosis: '{side}髋臼后壁骨折伴髋关节后脱位及{side}坐骨神经损伤', treatment: {kind: 'surgery', name: '{side}髋臼后壁骨折切开复位内固定、坐骨神经探查松解术'}, docs: sciatic,
      ready: true, source: {author: 'Claude，按 Rockwood and Green\'s Fractures in Adults 第10版第51章（髋臼后壁骨折合并坐骨神经损伤）、Letournel 髋臼骨折分型、AO Surgery Reference（Acetabulum）、StatPearls（Hip Dislocation、Sciatic Nerve Injury）编写', review: '待负责人医学审核'}}
  ]);
  if (problems.length) errors.push(...problems);
  if (errors.length) console.error('髋臼后壁骨折病种包格式有误：', errors);
})();

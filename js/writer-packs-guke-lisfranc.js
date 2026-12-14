/* 书写台病种包：跖跗关节骨折脱位（Lisfranc损伤） · 切开复位内固定（创伤基础包）。
   负责人 2026-12-06 要求：除左右侧外全部预设，医生只选侧别；以典型病例为基础，不写不确定的内容。
   《Rockwood and Green's Fractures in Adults》第10版第68章（中足与前足骨折脱位）。
   默认按成人闭合性跖跗关节骨折脱位（Myerson B2型：第1跖跗关节完整，第2至第5跖骨基底向外侧移位，第2跖骨基底内侧撕脱骨块即fleck征）书写：
   急诊手法复位石膏托固定，观察足部骨筋膜室综合征；肿胀消退、皮肤出现皱褶后经足背双切口切开解剖复位：内侧楔骨-第2跖骨基底Lisfranc螺钉、
   第2、3跖跗关节背侧桥接钢板，第4、5跖跗关节经皮克氏针固定（保留外侧柱活动度）；术后不负重6周、6周拔除克氏针、12周完全负重，
   术后4个月取出Lisfranc螺钉及桥接钢板；不负重时间可选。全跖跗关节脱位（Myerson A型）及开放性损伤另作病种包；单纯韧带型损伤一期关节融合用下方关联包。
   参考：Myerson 分型（Foot Ankle 1986）；Kuo 等 Lisfranc损伤切开复位内固定结果（JBJS Am 2000）；StatPearls: Lisfranc Injuries。
   关联包：单纯韧带型Lisfranc损伤（无撕脱骨块，MRI示Lisfranc韧带复合体完全断裂），一期融合第2、3跖跗关节（去除软骨面、
   背侧加压锁定钢板）加Lisfranc螺钉，外侧柱克氏针固定不融合；术后12周CT评估融合，内固定不常规取出。
   参考：Ly & Coetzee 单纯韧带型Lisfranc损伤一期融合与切开复位内固定随机对照研究（J Bone Joint Surg Am 2006）。
   医学内容，需负责人审核。 */
(() => {
  'use strict';
  const COMMON = globalThis.HajimiWriterPackCommon;
  const TCM = COMMON.tcm.fracture;
  const ANESTHESIA = '{{#麻醉方式:腰硬联合麻醉|蛛网膜下腔麻醉|神经阻滞复合全身麻醉|全身麻醉}}';
  const LAB_TESTS = '{{#入院检验:血常规、凝血功能、肝肾功能、电解质及血糖未见明显异常|血常规示白细胞轻度升高，凝血功能、肝肾功能及电解质未见明显异常}}';
  const ECG = '心电图示窦性心律';
  const INJURY_TIME = '{{#受伤时间:3小时|6小时|1天}}';
  const CAUSE = '{{#致伤原因:高处坠落足部着地|下楼梯时踩空扭伤|驾车发生交通事故}}';
  const TIMING = '{{#手术时机:第7天|第5天|第10天}}';
  const NWB = '{{#不负重时间:6周|8周}}';
  const BLOOD = '{{#出血量:约50mL|约30mL|约100mL}}';
  const VITALS = '{{体温正常，生命体征平稳|低热，余生命体征平稳}}';
  const INJURY = '{side}跖跗关节骨折脱位（Lisfranc损伤，Myerson B2型）：第1跖跗关节对位正常，第1、2跖骨基底间隙增宽约4mm，第2跖骨基底内侧撕脱骨块（fleck征），第2至第5跖骨基底向外侧移位';
  const FOOT = '{side}足背动脉及胫后动脉搏动可触及，足趾末梢血运良好，足趾背伸、跖屈有力，足背及足底感觉正常';
  const FIXATION = 'Lisfranc螺钉、第2和第3跖跗关节背侧桥接钢板及第4和第5跖跗关节克氏针固定';

  const COMPLAINT = CAUSE + '致{side}足中部疼痛、肿胀伴活动受限' + INJURY_TIME;
  const ATTENDING_OPINION = '目前诊断为{diagnosis}。跖跗关节骨折脱位属不稳定损伤，闭合复位后第1、2跖骨基底间隙仍增宽，需切开解剖复位、稳定固定，复位质量与远期中足创伤性关节炎及疼痛密切相关。手术方案：足背双切口显露，内侧楔骨与第2跖骨基底间置入Lisfranc螺钉，第2、3跖跗关节背侧桥接钢板固定，第4、5跖跗关节复位后经皮克氏针固定，保留外侧柱活动度；术中应力试验确认第1跖跗关节及楔骨间关节稳定。';
  const docs = {
    first: {
      complaint: COMPLAINT,
      hpi: '患者' + INJURY_TIME + '前' + CAUSE + '，伤后即感{side}足中部疼痛、肿胀，不能站立行走，无昏迷及其他部位疼痛。急诊X线提示{side}跖跗关节骨折脱位，予手法复位、石膏托固定',
      disease: '“{diagnosis}”',
      specialty: '石膏托固定在位，拆除后见{side}足中部明显肿胀，足底内侧皮下淤血斑，皮肤完整，跖跗关节处压痛明显，前足被动外展、旋前时中足疼痛加重；足部张力不高，足趾被动牵拉痛阴性；' + FOOT + '。',
      aux: LAB_TESTS + '。' + '{side}足正位、斜位及侧位X线示' + INJURY + '，侧位示第2跖骨基底向背侧半脱位。{side}足CT三维重建示第2跖骨基底内侧撕脱骨块，第2、3跖跗关节背外侧脱位，第4、5跖跗关节半脱位，内侧楔骨与中间楔骨间隙正常，骰骨未见压缩骨折。手法复位后复查X线示跖跗关节对位改善，第1、2跖骨基底间隙仍增宽。' + ECG + '。',
      tcmDiagnosis: TCM.diagnosis,
      tcmBasis: TCM.basis,
      tcmDifferential: TCM.differential,
      basis: '1. 明确外伤史，伤后{side}足中部疼痛、肿胀，不能站立行走。\n2. 查体足底内侧皮下淤血斑，跖跗关节处压痛，前足外展、旋前应力痛阳性。\n3. X线及CT示' + INJURY + '。',
      differential: '1. 单纯跖骨基底骨折：CT示第2、3跖跗关节脱位，第1、2跖骨基底间隙增宽，可排除。\n2. 骰骨压缩骨折：CT示骰骨未见压缩骨折，可排除。\n3. 足部骨筋膜室综合征：足部张力不高，足趾被动牵拉痛阴性，不支持，已列入每2小时观察。',
      diagnosis: '{diagnosis}',
      plan: COMMON.withTcm('1. 骨科护理常规，一级护理，普通饮食。\n2. 石膏托固定，患肢抬高高于心脏水平，冰敷，多模式镇痛。\n3. 每2小时观察足部张力、足趾被动牵拉痛、足背动脉搏动及足趾感觉运动。\n4. 完善术前检查。\n5. Caprini评分为中危，予健侧足底静脉泵机械预防，术后加用低分子肝素药物预防。\n6. 跖跗关节骨折脱位属不稳定损伤，具备手术指征；先行抬高、冰敷消肿，{side}足背肿胀消退、皮肤出现皱褶后行{treatment}。', TCM)
    },
    attending: {
      record: '患者诉{side}足中部疼痛{{较入院时减轻|无明显变化}}，精神、饮食及大小便正常。查体：石膏托固定在位，{side}足背肿胀{{较前减轻|同前}}，足部张力不高，' + FOOT + '。复核X线及CT示' + INJURY + '；手法复位后第1、2跖骨基底间隙仍增宽。' +
        '\n' + ATTENDING_OPINION +
        '\n' + '继续抬高患肢、冰敷消肿，观察足部张力，每日观察皮肤皱褶征；皮肤出现皱褶后完成术前讨论，行{treatment}。'
    },
    discussion: {
      name: '{treatment}',
      opinion: COMMON.opinion.fixation
    },
    preop: {
      preDiagnosis: '{diagnosis}',
      indication: INJURY + '，属不稳定损伤，闭合复位后第1、2跖骨基底间隙仍增宽，具备切开复位内固定指征。',
      contraindication: '术前检查{{无明显异常|异常项已处理，可耐受手术}}；麻醉术前评估可耐受手术；{side}足背皮肤皱褶征阳性，无手术禁忌。',
      operation: '{treatment}',
      anesthesia: ANESTHESIA,
      prep: '已完成手术侧别标识、C臂及内固定准备、禁食水及围手术期宣教；创伤性关节炎、复位丢失、切口感染、足背神经血管损伤及二次手术取出内固定等风险及替代治疗方案已沟通。\n内侧切口位于第1、2跖骨间，保护足背动脉及腓深神经；外侧切口位于第4跖骨背侧，保护腓浅神经分支；两切口间保留宽皮桥；复位标准为正位第2跖骨内缘与中间楔骨内缘对齐、斜位第4跖骨内缘与骰骨内缘对齐、侧位跖跗关节背侧无台阶；外侧柱以克氏针固定，保留活动度。'
    },
    operation: {
      preDiagnosis: '{diagnosis}',
      name: '{treatment}',
      anesthesia: ANESTHESIA,
      process: '核对患者身份、{side}侧手术标识及手术名称，完成手术安全核查；' + ANESTHESIA + '满意后取仰卧位，{side}大腿近端上气囊止血带，常规消毒铺巾，驱血后止血带充气。\n取{side}足背第1、2跖骨间纵切口，长约{{6cm|7cm}}，于拇长伸肌腱与拇短伸肌之间进入，游离并保护足背动脉及腓深神经，显露第2跖跗关节及内侧楔骨，见第2跖骨基底向背外侧脱位，Lisfranc韧带自第2跖骨基底撕脱并带一小骨块，关节间隙内嵌夹软组织及碎骨块。再取{side}足背第4跖骨背侧纵切口，长约{{5cm|6cm}}，保护腓浅神经分支，显露第3、4跖跗关节，见第3跖跗关节脱位、第4跖跗关节半脱位。\n清除关节间隙内嵌夹组织及碎骨块，于内侧楔骨与第2跖骨基底间以大号点式复位钳夹持复位，克氏针临时固定，透视正位见第2跖骨内缘与中间楔骨内缘对齐，侧位跖跗关节背侧无台阶。自内侧楔骨内侧向第2跖骨基底置入3.5mm全螺纹皮质骨螺钉1枚（Lisfranc螺钉）。第2、3跖跗关节分别以背侧桥接钢板固定，各置入螺钉4枚。第4、5跖跗关节复位后，透视斜位见第4跖骨内缘与骰骨内缘对齐，自第4、5跖骨基底向骰骨各经皮置入1.6mm克氏针1枚，针尾折弯留于皮外。\n透视下行外展及旋前应力试验，第1跖跗关节及内侧楔骨与中间楔骨间无移位，跖跗关节复位良好，内固定位置满意。松止血带彻底止血，冲洗切口，逐层缝合，未留置引流管，无菌敷料包扎，石膏托固定踝关节于中立位。术中出血' + BLOOD + '，未输血，术毕{side}足趾末梢血运良好，安返病房。'
    },
    postop: {
      brief: '患者今日在' + ANESTHESIA + '下行{treatment}，手术顺利，历时{{约2小时|约1.5小时|约2.5小时}}，经足背双切口解剖复位跖跗关节，' + FIXATION + '，术中出血' + BLOOD + '，未输血。术毕安返病房，神志清楚，生命体征平稳。',
      management: '监测生命体征及麻醉恢复，多模式镇痛，预防性抗菌药物术后24小时内停用；石膏托固定，抬高患肢高于心脏水平、冰敷；克氏针针道每日消毒；术后12小时起予低分子肝素皮下注射预防VTE，配合健侧足底静脉泵；麻醉作用消退后开始足趾主动屈伸，术后第1天扶双拐下地，{side}下肢不负重。',
      watch: '观察足部张力、足趾被动牵拉痛及足趾血运，警惕足部骨筋膜室综合征；观察切口皮缘血运及渗液，警惕切口感染及皮缘坏死；观察针道有无红肿渗液；观察下肢肿胀，警惕深静脉血栓。'
    },
    'postday-1': {
      record: '{treatment}后第1天，诉{side}足部切口疼痛{{可耐受|较术毕减轻}}，无足趾麻木。精神{{尚可|欠佳}}，饮食{{可|差}}，大小便正常。' +
        '\n' + '查体：' + VITALS + '。石膏托固定在位，{side}足背{{轻度|中度}}肿胀，足部张力不高，足趾被动牵拉痛阴性，切口敷料{{干燥|少量渗血}}，针道无渗液；' + FOOT + '。' +
        '\n' + '术后一般情况平稳，未见足部骨筋膜室综合征表现。' +
        '\n' + '继续抬高患肢、冰敷、镇痛及VTE预防，预防性抗菌药物术后24小时内停用；针道消毒；足趾主动屈伸及股四头肌训练，扶双拐{side}下肢不负重；复查{side}足正位、斜位及侧位X线。'
    },
    'postday-2': {
      record: '{treatment}后第2天，诉{side}足部疼痛{{较前减轻|无明显变化}}，无足趾麻木。精神、饮食及睡眠{{尚可|欠佳}}，大小便正常。' +
        '\n' + '查体：' + VITALS + '。{side}足背肿胀{{较前减轻|同前}}，两切口对合整齐，皮缘血运良好，{{无红肿渗液|边缘轻度红肿，无脓性渗液}}，针道清洁；' + FOOT + '。{{复查X线示跖跗关节对位良好，第1、2跖骨基底间隙恢复正常，内固定位置满意。|}}' +
        '\n' + '术后恢复顺利，切口及针道未见感染征象。' +
        '\n' + '切口换药，针道消毒；继续抬高患肢、镇痛及VTE预防，扶双拐{side}下肢不负重行走。'
    },
    'postday-3': {
      record: '{treatment}后第3天，诉{side}足部疼痛{{较前减轻|无明显变化}}。精神、饮食及睡眠{{可|较前改善}}，大小便正常。' +
        '\n' + '查体：' + VITALS + '。{side}足背肿胀{{较前减轻|同前}}，切口{{对合良好，无红肿渗液|干燥，无新增渗液}}，针道清洁，' + FOOT + '。扶双拐可独立行走，{side}下肢不负重。' +
        '\n' + '恢复顺利，切口及针道未见感染征象。' +
        '\n' + '继续切口换药、针道护理及功能训练；计划今日出院。'
    },
    discharge: {
      course: '入院后予石膏托固定、抬高患肢、冰敷消肿、镇痛及VTE预防，密切观察足部张力，{side}足背肿胀消退、皮肤出现皱褶后，完成术前讨论及知情沟通，于入院后' + TIMING + '在' + ANESTHESIA + '下行{treatment}，经足背双切口解剖复位，' + FIXATION + '，术中出血' + BLOOD + '，未输血。术后予抬高患肢、镇痛、VTE预防、针道护理及功能训练，预防性抗菌药物术后24小时内停用。术后恢复顺利，未发生足部骨筋膜室综合征、切口及针道感染。复查X线示跖跗关节对位良好，内固定位置满意。',
      status: '体温正常，饮食、睡眠及大小便正常，切口对合良好，无红肿渗液，未拆线，针道清洁，{side}足背{{少量残余肿胀|无明显肿胀}}，' + FOOT + '。石膏托固定在位，扶双拐{side}下肢不负重行走。',
      orders: '1. 保持切口及针道清洁干燥，术后14天门诊拆线。\n2. 石膏托固定至拆线，拆线后改用行走靴；扶双拐{side}下肢不负重' + NWB + '，术后6周门诊拔除克氏针，术后' + NWB + '起穿行走靴逐步负重，术后12周完全负重。\n3. 休息时抬高患肢高于心脏水平。\n4. 按出院处方完成VTE预防疗程，不自行增减或叠加抗凝药。\n5. 按出院处方口服镇痛药物。\n6. 术后2周、6周、12周门诊复查{side}足正位、斜位及侧位X线。\n7. 术后4个月返院取出Lisfranc螺钉及桥接钢板，取出前不进行跑跳运动。\n8. 已向患者及家属交代返院指征：切口或针道红肿渗液、持续发热、足部肿痛明显加重、足趾麻木发凉、小腿肿痛、胸闷气促，以及切口渗血增多、黑便、血尿。'
    }
  };

  const problems = [];
  const variant = edits => globalThis.HajimiWriterPacks.variant(docs, edits, problems);

  // 关联包：单纯韧带型Lisfranc损伤（无撕脱骨块，MRI示Lisfranc韧带复合体完全断裂），一期第2、3跖跗关节融合，外侧柱克氏针固定不融合，内固定不常规取出。
  const INJURY_L = '{side}跖跗关节脱位（单纯韧带型Lisfranc损伤，Myerson B2型）：第1跖跗关节对位正常，第1、2跖骨基底间隙增宽约4mm，未见撕脱骨块，第2至第5跖骨基底向外侧移位';
  const FIX_L = '第2和第3跖跗关节去除关节软骨后以背侧加压锁定钢板融合固定，Lisfranc螺钉固定内侧楔骨与第2跖骨基底，第4和第5跖跗关节克氏针固定';
  const DISLOCATION = COMMON.tcm.dislocation;
  const fusion = variant([
    // 单纯韧带型损伤无骨折：中医按脱位病，术前讨论按关节复位固定交代风险。
    ['first', 'tcmDiagnosis', TCM.diagnosis, DISLOCATION.diagnosis],
    ['first', 'tcmBasis', TCM.basis, DISLOCATION.basis],
    ['first', 'tcmDifferential', TCM.differential, DISLOCATION.differential],
    ['first', 'plan', TCM.plan, DISLOCATION.plan],
    ['discussion', 'opinion', COMMON.opinion.fixation, COMMON.opinion.jointFixation],
    ['first', 'aux', '{side}足CT三维重建示第2跖骨基底内侧撕脱骨块，', '{side}足CT三维重建示跖跗关节诸骨未见骨折，'],
    ['first', 'aux', '骰骨未见压缩骨折。', '骰骨未见压缩骨折。{side}足MRI示Lisfranc韧带复合体（背侧、骨间及跖侧韧带）完全断裂。'],
    ['first', 'basis', '3. X线及CT示' + INJURY + '。', '3. X线及CT示' + INJURY + '；MRI示Lisfranc韧带复合体完全断裂。'],
    ['first', 'differential', '1. 单纯跖骨基底骨折：CT示第2、3跖跗关节脱位，第1、2跖骨基底间隙增宽，可排除。', '1. Lisfranc韧带部分损伤（中足扭伤）：X线示第1、2跖骨基底间隙增宽及第2至第5跖骨基底外侧移位，MRI示韧带复合体完全断裂，可排除。'],
    ['first', 'plan', '6. 跖跗关节骨折脱位属不稳定损伤，具备手术指征；', '6. 跖跗关节单纯韧带型损伤伴脱位，属不稳定损伤，具备手术指征；'],
    ['attending', 'record', ATTENDING_OPINION, '目前诊断为{diagnosis}。跖跗关节单纯韧带型损伤伴脱位，属不稳定损伤，闭合复位后第1、2跖骨基底间隙仍增宽；单纯韧带型损伤切开复位内固定后韧带愈合不可靠，复位丢失及二次手术率较高，一期融合第2、3跖跗关节可获得持久稳定。手术方案：足背双切口显露，去除第2、3跖跗关节软骨面至软骨下骨，复位后内侧楔骨与第2跖骨基底间置入Lisfranc螺钉，第2、3跖跗关节背侧加压锁定钢板融合固定；第4、5跖跗关节复位后经皮克氏针固定，保留外侧柱活动度，不融合；术中应力试验确认第1跖跗关节及楔骨间关节稳定。'],
    ['preop', 'indication', '具备切开复位内固定指征。', '具备切开复位、一期关节融合指征。'],
    ['preop', 'prep', '创伤性关节炎、复位丢失、切口感染、足背神经血管损伤及二次手术取出内固定等风险', '关节不融合、邻近关节退变、复位丢失、切口感染及足背神经血管损伤等风险'],
    ['preop', 'prep', '；外侧柱以克氏针固定，保留活动度。', '；第2、3跖跗关节去除软骨面至软骨下骨并钻孔，复位后加压融合；外侧柱以克氏针固定，保留活动度，不融合。'],
    ['operation', 'process', 'Lisfranc韧带自第2跖骨基底撕脱并带一小骨块，关节间隙内嵌夹软组织及碎骨块。', 'Lisfranc韧带复合体于内侧楔骨与第2跖骨基底间完全断裂，未见撕脱骨块，关节间隙内嵌夹断裂韧带组织。'],
    ['operation', 'process', '清除关节间隙内嵌夹组织及碎骨块，', '清除关节间隙内嵌夹组织，以骨刀及刮匙去除第2、3跖跗关节软骨面至软骨下骨，2.0mm钻头于软骨下骨多处钻孔。'],
    ['operation', 'process', '第2、3跖跗关节分别以背侧桥接钢板固定，各置入螺钉4枚。', '第2、3跖跗关节对合加压后分别以背侧加压锁定钢板固定，各置入螺钉4枚。'],
    ['discharge', 'orders', '门诊复查{side}足正位、斜位及侧位X线。', '门诊复查{side}足正位、斜位及侧位X线，术后12周复查{side}足CT评估关节融合。'],
    ['discharge', 'orders', '7. 术后4个月返院取出Lisfranc螺钉及桥接钢板，取出前不进行跑跳运动。', '7. 关节融合后内固定无需常规取出；CT示关节融合前不进行跑跳运动。'],
    ['*', '', INJURY, INJURY_L],
    ['*', '', FIXATION, FIX_L],
    ['*', '', '跖跗关节骨折脱位', '跖跗关节脱位']
  ]);
  const errors = globalThis.HajimiWriterPacks.register([
    {id: 'pack-guke-lisfranc', title: '跖跗关节骨折脱位（Lisfranc损伤） · 切开复位内固定', diagnosis: '{side}跖跗关节骨折脱位（Lisfranc损伤，Myerson B2型）',
      treatment: {kind: 'surgery', name: '{side}跖跗关节骨折脱位切开复位内固定术'}, docs,
      ready: true, source: {author: 'Claude，按 Rockwood and Green\'s Fractures in Adults 第10版第68章、Myerson 分型（Foot Ankle 1986）、Kuo 等（JBJS Am 2000）、StatPearls 编写', review: '待负责人医学审核'}},
    {id: 'pack-guke-lisfranc-fusion', extends: 'pack-guke-lisfranc', title: '跖跗关节单纯韧带型损伤（Lisfranc损伤） · 一期第2、3跖跗关节融合',
      diagnosis: '{side}跖跗关节脱位（单纯韧带型Lisfranc损伤，Myerson B2型）', treatment: {kind: 'surgery', name: '{side}跖跗关节脱位切开复位、第2和第3跖跗关节一期融合术'}, docs: fusion,
      ready: true, source: {author: 'Claude，按 Rockwood and Green\'s Fractures in Adults 第10版第68章、Ly & Coetzee 单纯韧带型Lisfranc损伤一期融合与切开复位内固定随机对照研究（J Bone Joint Surg Am 2006）、StatPearls（Lisfranc Injuries）编写', review: '待负责人医学审核'}}
  ]);
  if (problems.length) errors.push(...problems);
  if (errors.length) console.error('跖跗关节骨折脱位病种包格式有误：', errors);
})();

(() => {
  const berg = (chapter, first, last) => ({
    label: 'Berg《高级临床技巧与查体诊断》第 2 版，第' + chapter + '章，书页 ' + first + '–' + last +
      '（PDF 第 ' + (first + 8) + '–' + (last + 8) + ' 页）'
  });
  const kendall = (chapter, first, last) => ({
    label: 'Kendall《肌肉测试与功能：姿势与疼痛》第 5 版，第' + chapter + '章，书页 ' + first + '–' + last +
      '（PDF 第 ' + (first + 15) + '–' + (last + 15) + ' 页）'
  });
  const handRef = berg(8, 196, 218);
  const elbowRef = berg(9, 219, 228);
  const shoulderRef = berg(10, 229, 251);
  const hipRef = berg(11, 252, 266);
  const kneeRef = berg(12, 268, 289);
  const footRef = berg(13, 290, 311);
  const upperNerves = kendall(6, 248, 257);
  const upperMuscle = kendall(6, 258, 296);
  const shoulderMuscle = kendall(6, 297, 337);
  const lowerNerves = kendall(7, 362, 369);
  const lowerMotion = kendall(7, 370, 398);
  const ankleMuscle = kendall(7, 399, 415);
  const hipKneeMuscle = kendall(7, 416, 437);
  const childHumerus = {label: 'BOAST 儿童肱骨髁上骨折', url: 'https://www.boa.ac.uk/static/e5f0c99f-85a1-472c-94a110cd2bd966ab/BOASTSupracondylarFracturesHumerusChildren2020-v2-FINAL.pdf'};
  const elbowTendon = {label: 'AAOS OrthoInfo，肘部肱二头肌腱断裂', url: 'https://orthoinfo.aaos.org/en/diseases--conditions/biceps-tendon-tear-at-the-elbow/'};
  const flexorInfection = {label: 'MSD Manual 专业版，感染性屈肌腱鞘炎', url: 'https://www.msdmanuals.com/professional/musculoskeletal-and-connective-tissue-disorders/hand-disorders/infectious-flexor-tenosynovitis'};
  const footAlignment = kendall(7, 440, 445);
  const openFracture = {label: 'BOAST 开放性骨折', url: 'https://www.boa.ac.uk/resource/boast-4-pdf.html'};
  const nerve = {label: 'BOAST 周围神经损伤', url: 'https://www.boa.ac.uk/resource/boast-peripheral-nerve-injury.html'};
  const arterial = {label: 'BOAST 肌肉骨骼创伤合并动脉损伤', url: 'https://www.boa.ac.uk/resource/diagnosis-and-management-of-arterial-injuries-associated-with-musculoskeletal-trauma.html'};
  const compartment = {label: 'BOAST 四肢急性骨筋膜室综合征', url: 'https://www.boa.ac.uk/resource/boast-10-pdf.html'};
  const pji = {label: 'IDSA 假体关节感染指南，怀疑感染的临床表现', url: 'https://www.idsociety.org/practice-guideline/prosthetic-joint-infection/'};
  const vte = {label: 'NICE NG158，疑似下肢深静脉血栓的初始评估', url: 'https://www.nice.org.uk/guidance/ng158/chapter/recommendations'};
  const merckKnee = {label: 'Merck Manual 专业版，膝关节查体', url: 'https://www.merckmanuals.com/professional/musculoskeletal-and-connective-tissue-disorders/approach-to-the-patient-with-joint-symptoms/evaluation-of-the-knee'};
  const merckAnkle = {label: 'MSD Manual 专业版，踝关节查体', url: 'https://www.msdmanuals.com/professional/musculoskeletal-and-connective-tissue-disorders/approach-to-the-patient-with-joint-symptoms/evaluation-of-the-ankle'};
  const merckShoulder = {label: 'Merck Manual 专业版，肩关节查体', url: 'https://www.merckmanuals.com/professional/musculoskeletal-and-connective-tissue-disorders/approach-to-the-patient-with-joint-symptoms/evaluation-of-the-shoulder'};
  const f = (name, help) => ({name, kind: 'present', help});
  const t = (name, help) => ({name, kind: 'test', help});
  const s = (name, help) => ({name, kind: 'sensation', help});
  const m = (name, help) => ({name, kind: 'motor', help});
  const a = (name, help) => ({name, kind: 'movement', help});
  const p = name => ({name, kind: 'pulse'});
  const d = (name, help) => ({name, help});

  const fingers = [d('手指皮色及皮温'), d('手指毛细血管再充盈时间', '记录检查手指及实际时间。')];
  const handBlood = [p('桡动脉搏动'), p('尺动脉搏动'), ...fingers];
  const feet = [d('足趾皮色及皮温'), d('足趾毛细血管再充盈时间', '记录检查足趾及实际时间。')];
  const footBlood = [p('足背动脉搏动'), p('胫后动脉搏动'), ...feet];
  const median = [s('示指掌侧指腹感觉'), m('拇指掌侧外展肌力', '检查拇指垂直于手掌平面抬起的动作，记录是否疼痛限制。')];
  const ain = a('拇示指指尖对捏', '观察是否可保持拇指指间关节及示指远侧指间关节屈曲。');
  const ulnar = [s('小指掌侧指腹感觉'), m('示指外展肌力', '固定手掌，观察指外展，留意伸指代偿。')];
  const radial = [s('第一指蹼背侧感觉'), m('伸腕肌力'), m('掌指关节伸展肌力', '区分指间关节和掌指关节伸展。')];
  const axillary = [s('肩外侧三角肌区感觉'), a('三角肌主动收缩', '急性损伤时记录安全体位下的收缩，避免以抗阻外展诱发疼痛。')];
  const upperDistal = [s('示指掌侧指腹感觉'), s('小指掌侧指腹感觉'), s('第一指蹼背侧感觉'),
    ain, a('手指外展'), a('伸腕及伸指'), ...handBlood];
  const peroneal = [s('第一趾蹼背侧感觉'), s('足背其余区域感觉'), m('踝背伸肌力'),
    m('拇趾背伸肌力', '稳定第一跖骨，重点观察拇趾主动伸展。'), m('足外翻肌力')];
  const tibial = [s('足底感觉', '按受累范围补记内侧、外侧及足跟。'), m('踝跖屈肌力'), m('趾屈曲肌力')];
  const lowerDistal = [s('第一趾蹼背侧感觉'), s('足背其余区域感觉'), s('足底感觉'),
    a('踝背伸'), a('拇趾背伸'), a('踝跖屈及屈趾'), ...footBlood];
  const kneeBlood = [p('腘动脉搏动（可评估时）'), ...footBlood];
  const wound = [d('伤口位置、大小及创缘'), d('出血或渗液情况', '按观察所见记色、性状及量。'),
    f('可见骨、肌腱或其他深部组织外露', '只记录可见所见。')];
  const incision = [d('切口及敷料所见', '记录有无渗湿及切缘对合。'), f('切口周围红斑'),
    f('切口周围皮温升高'), f('切口周围压痛'), d('切口渗出或裂开', '描述颜色、范围、量及变化。')];
  const compartmentChecks = [d('本次查体时间及相较前次变化'),
    d('疼痛变化及镇痛反应'), f('疼痛与损伤程度不相称'), f('相关肌群被动牵伸痛'),
    d('各受累骨筋膜室张力', '注明检查部位及触及张力。')];
  const kneeMotions = ['屈曲', '伸直'];
  const hipMotions = ['屈曲', '伸展', '外展', '内收', '内旋', '外旋'];
  const shoulderMotions = ['前屈', '外展', '外旋', '内旋'];
  const elbowMotions = ['屈曲', '伸直', '旋前', '旋后'];
  const wristMotions = ['掌屈', '背伸', '桡偏', '尺偏'];
  const ankleMotions = ['背伸', '跖屈', '内翻', '外翻'];
  const noStress = '急性骨折或脱位尚未明确、未稳定，或疼痛限制时，活动度和应力试验按情况暂缓。';
  const neuroTiming = '各次查体单独记时间。固定、复位或干预前后分别记录神经血运。';
  const safeWeight = '站立、步态和负重测试限允许负重且能安全完成时。';
  const compare = '逐侧记录，必要时比较健侧。注明疼痛、制动或配合度对结果的影响。';
  const swelling = f('关节积液');
  const patellarTap = t('浮髌试验', '于伸膝位将髌上囊液体向髌骨方向推移后轻压髌骨，注明是否触及冲击感。');
  const lag = d('主动伸膝滞后', '记录被动可伸至的角度与主动伸膝终末角度。');
  const kneeLines = [f('内侧关节线压痛'), f('外侧关节线压痛')];
  const trendelenburg = t('Trendelenburg 征', '患侧承重单腿站立，观察对侧骨盆是否下沉，可补记躯干向支撑侧倾斜。');
  const faber = t('FABER（4 字）试验', '仰卧，受检髋屈曲、外展及外旋，稳定对侧骨盆，记录诱发疼痛的位置及与对侧的差异。');
  const calc = f('跟骨局灶压痛');
  const ache = f('跟腱走行压痛');
  const scope = [];
  function add(group, definitions) {
    definitions.forEach(([id, label, region, aliases, items, guidance, sources, motions]) =>
      scope.push({id: 'scenario-' + id, label, region, group, aliases, items, guidance, sources, motions}));
  }

  add('肩与肩带', [
    ['clavicle', '锁骨骨折', '锁骨区', '锁骨中段 锁骨远端 锁骨近端', [
      f('局部骨性隆起或台阶'), f('骨折端皮肤张力增高或发白'), f('锁骨局灶压痛'), ...upperDistal
    ], '沿锁骨定位压痛及皮肤受压处，勿主动诱发骨擦感。' + neuroTiming, [shoulderRef, openFracture, nerve]],
    ['ac-separation', '肩锁关节损伤或脱位', '肩锁关节', 'AC 肩锁脱位 钩板', [
      f('锁骨远端隆起或肩锁关节台阶'), f('肩锁关节压痛'), f('肩锁关节周围皮肤受压'),
      t('水平内收试验', '稳定急性损伤排除后，缓慢水平内收，记录是否再现肩锁关节局部痛。'), ...handBlood
    ], '先记录局部外形及皮肤。急性明显脱位时，避免强行按压或反复诱发移位。', [shoulderRef, merckShoulder]],
    ['sc-injury', '胸锁关节损伤或脱位', '胸锁关节', 'SC 胸锁脱位 锁骨内侧端', [
      d('胸锁关节轮廓及皮肤'), f('胸锁关节压痛'), d('上肢灌注及神经所见'),
      f('呼吸困难或喘鸣'), f('吞咽困难或声音改变'), ...handBlood
    ], '疑后脱位时，呼吸、吞咽、声音或上肢灌注异常需立即评估，避免反复按压或诱发移位。', [shoulderRef, arterial]],
    ['prox-humerus', '肱骨近端骨折', '肩与上臂近端', '肱骨外科颈 大结节', [
      d('肿胀瘀斑范围与皮肤'), f('肱骨近端局灶压痛'), ...axillary, ...upperDistal
    ], noStress + neuroTiming, [shoulderRef, upperNerves, nerve]],
    ['shoulder-dislocation', '肩关节脱位与复位前后', '肩关节', '盂肱 前脱位 后脱位 方肩', [
      d('肩轮廓、肢位与时间点'), f('肩峰下空虚或肩峰突出'), ...axillary, ...upperDistal
    ], '复位前后分别记录。急性未复位时暂缓诱发不稳的试验和强行活动。', [shoulderRef, upperNerves, nerve, arterial]],
    ['rotator-cuff', '肩袖损伤', '肩关节', '冈上肌 冈下肌 肩胛下肌 肩袖撕裂', [
      f('肱骨大结节压痛'), a('肩胛代偿下抬举'), m('抗阻外展肌力'), m('抗阻外旋肌力'),
      t('落臂试验', '在安全范围内起始于外展，观察能否控制缓慢下降。'),
      t('压腹试验', '观察按腹时能否保持肘在躯干前方，可补记屈腕或肘后移代偿。')
    ], '比较主动和被动活动差异，区分疼痛限制与可重复的力量下降。', [shoulderRef, shoulderMuscle, merckShoulder], shoulderMotions],
    ['subacromial-pain', '肩峰下疼痛或撞击', '肩关节', '肩峰下滑囊炎 疼痛弧', [
      f('大结节或肩峰下压痛'), d('外展疼痛弧', '记录进入和离开痛弧的实际角度。'),
      t('Hawkins–Kennedy 试验', '在肩、肘屈曲的体位轻柔内旋，记录是否复现熟悉疼痛。'),
      t('Neer 试验', '控制肩胛，轻柔被动前举，记录是否再现肩前外侧疼痛。')
    ], '把诱发的疼痛位置、主动/被动范围和抗阻查体结合解读。', [shoulderRef, merckShoulder], shoulderMotions],
    ['adhesive-capsulitis', '冻结肩或肩关节僵硬', '肩关节', '粘连性关节囊炎 肩周炎 被动外旋受限', [
      d('被动活动终点及疼痛'), f('抬举时肩胛提前代偿'), d('外旋测量体位', '注明肘贴体或肩外展位。')
    ], '固定肩胛后比较主动、被动活动。记录各方向实测角度及被动外旋受限程度。', [shoulderRef, merckShoulder], shoulderMotions],
    ['biceps-long-head', '肱二头肌长头病变或断裂', '肩与上臂', '肱二头肌长头肌腱 Popeye Speed', [
      f('结节间沟压痛'), f('上臂前方肌腹向远端隆起'), m('屈肘肌力'), m('前臂旋后肌力'),
      t('Speed 试验', '以前臂旋后、肘伸直轻度抗阻前举，记录疼痛是否定位于结节间沟。')
    ], '结合肌腹外形、局灶压痛和力量。急性断裂疼痛明显时暂缓抗阻。', [shoulderRef, shoulderMuscle, merckShoulder]],
    ['shoulder-instability', '肩关节复发性前方不稳', '肩关节', '恐惧试验 apprehension 肩关节不稳', [
      t('前方恐惧试验', '在安全条件下缓慢外展外旋，记录脱位恐惧感及出现角度。'),
      t('复位试验', '记录向后支持肱骨头后恐惧感是否缓解。'), ...axillary
    ], '适用于稳定期，先确认急性脱位及骨折已排除。单纯疼痛应记录其位置。', [shoulderRef, merckShoulder]],
    ['scapular-winging', '翼状肩胛或肩胛运动异常', '肩胛区', '前锯肌 长胸神经 斜方肌 副神经', [
      d('静息肩胛位置与突出部位'), d('抬臂或缓慢下放时肩胛运动'),
      d('推墙时肩胛表现'), m('前锯肌肌力'), m('斜方肌肌力')
    ], '从后方比较双侧动态表现，分别记录肩胛内侧缘、下角和耸肩代偿。', [shoulderRef, shoulderMuscle, nerve]]
  ]);

  add('上臂、肘与前臂', [
    ['humeral-shaft', '肱骨干骨折', '上臂', '肱骨中段 桡神经 垂腕', [
      d('畸形、肿胀及皮肤'), f('肱骨干局灶压痛'), ...radial, ...median, ...ulnar, ...handBlood
    ], noStress + neuroTiming, [upperNerves, upperMuscle, nerve]],
    ['elbow-dislocation', '肘关节脱位与复位前后', '肘关节', '肘后脱位 冠状突 恐怖三联征', [
      d('肘关节外形、肢位与时间点'), f('局部皮肤受压'), ...upperDistal
    ], noStress + neuroTiming, [elbowRef, upperNerves, arterial, nerve]],
    ['supracondylar', '儿童肱骨髁上骨折', '肘与上臂远端', '小儿髁上骨折 肱动脉 前骨间神经', [
      f('肘前瘀斑或皮肤凹陷'), d('可配合的神经运动动作', '注明因年龄或疼痛无法完成的部分。'),
      ...upperDistal, ...compartmentChecks
    ], '重点记录腕部脉搏、手部灌注及可配合的神经运动。即使手仍呈粉红色，触不到脉搏也要记录并立即按本院流程评估。', [elbowRef, upperNerves, nerve, compartment, childHumerus]],
    ['elbow-fracture', '成人远端肱骨骨折或肘关节周围多发伤', '肘关节', '髁间骨折 肱骨远端 冠突骨折', [
      d('外观、皮肤及最大压痛点'), ...ulnar, ...radial, ...median, ...handBlood
    ], noStress + neuroTiming, [elbowRef, upperNerves, nerve, arterial]],
    ['radial-head', '桡骨头或桡骨颈骨折', '肘外侧', '桡骨小头 Essex-Lopresti', [
      f('桡骨头局灶压痛'), d('前臂旋转疼痛、活动范围或阻挡'),
      f('前臂骨间膜区压痛'), f('远端桡尺关节压痛'), s('第一指蹼背侧感觉'), ...handBlood
    ], '同时查前臂及腕部，分别记录疼痛抑制和可辨认的机械性阻挡。避免强行旋转。', [elbowRef, handRef, nerve]],
    ['olecranon', '尺骨鹰嘴骨折', '肘后方', '鹰嘴骨折 伸肘装置', [
      f('鹰嘴压痛'), f('局部皮肤受压或破口'), a('主动伸肘'), ...ulnar, ...handBlood
    ], noStress + '在安全情况下记录主动伸肘，疼痛限制时注明。', [elbowRef, upperNerves, openFracture]],
    ['forearm-shaft', '尺桡骨干骨折及 Monteggia 或 Galeazzi 损伤', '前臂', '双骨折 孟氏 盖氏 桡骨干 尺骨干', [
      d('前臂畸形、皮肤及压痛分布'), f('肘部异常轮廓或压痛'), f('远端桡尺关节压痛'), ...upperDistal, ...compartmentChecks
    ], '沿前臂检查并补查肘、腕。' + noStress + neuroTiming, [handRef, elbowRef, nerve, compartment]],
    ['lateral-epicondylitis', '肱骨外上髁炎', '肘外侧', '网球肘 Cozen', [
      f('肱骨外上髁及伸肌总腱起点压痛'), t('抗阻伸腕诱发痛', '记录是否复现外上髁附近疼痛。'),
      f('外上髁远端桡管区压痛'), a('握持动作')
    ], '定位最大压痛点，记录抗阻动作是否再现原有疼痛。', [elbowRef, upperMuscle], elbowMotions],
    ['medial-epicondylitis', '肱骨内上髁炎', '肘内侧', '高尔夫球肘 屈肌总腱', [
      f('屈肌旋前肌起点压痛'), t('抗阻屈腕或旋前诱发痛', '记录诱发动作及疼痛位置。'),
      ...ulnar, t('肘管 Tinel 征', '记录是否向环、小指放散。')
    ], '区分内上髁局部疼痛与尺侧手指麻刺。', [elbowRef, upperNerves, upperMuscle]],
    ['cubital-tunnel', '肘管综合征', '肘与手尺侧', '尺神经卡压 cubital tunnel Froment', [
      ...ulnar, s('环指尺侧感觉'), d('小鱼际及骨间肌外形'), t('肘管 Tinel 征', '轻叩肘管，记录尺侧手指是否麻刺。'),
      t('屈肘诱发试验', '记录症状是否向环、小指放散。')
    ], '运动、感觉及诱发结果分别记录，可注明有无肌萎缩或爪形。', [elbowRef, handRef, upperNerves, nerve]],
    ['olecranon-bursa', '鹰嘴滑囊炎或肘后肿块', '肘后方', '鹰嘴滑囊 肘后包块 感染性滑囊炎', [
      d('肿块大小、位置及波动'), f('局部红斑'), f('局部皮温升高'), f('鹰嘴滑囊区压痛'), d('肘关节活动伴痛及体温')
    ], '区分肘后局限肿胀与关节整体肿痛，并记录活动诱发情况。', [elbowRef], elbowMotions],
    ['distal-biceps-triceps', '肘部肱二头肌或肱三头肌腱损伤', '肘关节', '远端肱二头肌 肱三头肌断裂 Hook test', [
      d('肘前或肘后瘀斑及肌腹轮廓'), f('远端肱二头肌腱区局灶压痛或缺损'),
      t('肱二头肌腱 Hook 试验', '屈肘、前臂旋后时记录能否从外侧勾及肌腱。'),
      f('鹰嘴近端肱三头肌腱区缺损'), a('主动伸肘'), a('主动屈肘及旋后'), ...handBlood
    ], '分别记录屈肘、旋后及伸肘功能。急性明显疼痛、肿胀时暂缓抗阻。', [elbowRef, upperMuscle, elbowTendon]]
  ]);

  add('腕、手与手指', [
    ['distal-radius-detail', '桡骨远端骨折与复位前后', '腕与前臂远端', 'Colles Smith Barton 桡骨远端 正中神经', [
      d('腕部畸形、肿胀、皮肤及时间点'), f('桡骨远端局灶压痛'), f('远端桡尺关节压痛'),
      ...median, ain, ...upperDistal.filter(item => ![median[0].name, ain.name].includes(item.name))
    ], noStress + '拇、示、中指麻木新增或加重时，单独记演变及复查时间。' + neuroTiming, [handRef, upperNerves, nerve]],
    ['scaphoid', '疑舟骨骨折', '腕桡侧', '腕舟骨 鼻烟窝 舟骨结节', [
      f('解剖鼻烟窝骨性压痛'), f('舟骨结节压痛'), f('腕桡侧肿胀'), ...fingers
    ], '按解剖部位记录压痛。急性疼痛时避免强力轴向负荷。', [handRef, openFracture]],
    ['metacarpal-phalangeal', '掌骨或指骨骨折与指关节脱位', '手与伤指', '掌骨骨折 近节指骨 远节指骨 指间关节脱位', [
      d('具体手指、节段及最大压痛点'), d('伤指轴线与旋转', '条件允许时观察轻屈指有无交叉或重叠，注明哪一指。'),
      d('指甲及甲床所见'), d('伤指桡、尺侧指腹感觉'), a('伤指主动屈伸'), ...fingers
    ], noStress + '有伤口时补记伤口与骨折的位置关系。', [handRef, upperMuscle, openFracture, nerve]],
    ['open-finger', '手指开放伤伴疑似骨折或神经血管损伤', '伤指', '开放性指骨骨折 切割伤 指神经 指动脉', [
      d('伤指和伤口位置'), ...wound, s('伤指桡侧指腹感觉'), s('伤指尺侧指腹感觉'),
      a('伤指各关节主动屈伸'), ...fingers
    ], '记录伤口和实际可见组织。安全时在局麻、包扎或固定前分指记录感觉及灌注。', [handRef, upperMuscle, openFracture, nerve]],
    ['flexor-tendon', '手指屈肌腱损伤', '伤指', 'FDS FDP 屈肌腱断裂 屈指肌腱断裂 Jersey finger', [
      d('切口部位及屈指级联外形'),
      a('指浅屈肌腱功能', '限制其余手指屈曲，观察受检指能否主动屈曲近侧指间关节，注明小指等变异或疼痛。'),
      a('指深屈肌腱功能', '固定受检指近侧指间关节，单独观察远侧指间关节主动屈曲。'),
      s('伤指桡侧指腹感觉'), s('伤指尺侧指腹感觉'), ...fingers
    ], '逐指逐关节评估并记录。开放伤、疼痛明显或术后限制期间避免抗阻。', [handRef, upperMuscle, nerve]],
    ['extensor-tendon', '手指伸肌腱损伤、锤状指或中央腱束损伤', '伤指', '伸肌腱断裂 mallet Elson boutonniere', [
      d('指背伤口及伸直滞后所在关节'), a('掌指关节主动伸展'), a('近侧指间关节主动伸展'),
      a('远侧指间关节主动伸展'), d('相应关节被动可矫正程度'),
      t('Elson 试验', '适用于稳定且可耐受的疑中央腱束损伤，记录近侧指间关节抗阻伸展与远侧指间关节张力。'), ...fingers
    ], '记录每个关节主动和被动的区别。急性开放损伤或疑骨折未明确时按需暂缓抗阻。', [handRef, upperMuscle]],
    ['thumb-ucl', '拇指掌指关节尺侧副韧带损伤', '拇指掌指关节', '滑雪者拇指 skier gamekeeper UCL', [
      f('掌指关节尺侧压痛'), d('尺侧肿胀与局部隆起'),
      t('拇指掌指关节外翻应力试验', '稳定且排除骨折后分别记检查体位、健侧对照、松弛及终点感。'), ...fingers
    ], '骨折尚未排除、急性疼痛明显时，先记录压痛和皮肤，暂缓应力。', [handRef, upperMuscle]],
    ['carpal-tunnel', '腕管综合征', '腕与手掌', 'CTS 正中神经卡压 腕管 Tinel Phalen', [
      s('拇、示、中指及环指桡侧感觉', '逐指补记，必要时与小指比较。'), s('大鱼际皮肤感觉'),
      f('大鱼际肌萎缩'), median[1], t('Phalen 试验', '屈腕后记录是否再现正中神经分布区症状及出现时间。'),
      t('腕管 Tinel 征', '轻叩腕管，补记麻刺分布。')
    ], '结合麻木分布、肌力和诱发结果，逐项记录。', [handRef, upperNerves, upperMuscle, nerve]],
    ['de-quervain', '桡骨茎突狭窄性腱鞘炎', '腕桡侧', 'De Quervain Finkelstein 第一伸肌腱室 妈妈手', [
      f('第一伸肌腱室压痛'), f('桡骨茎突附近肿胀'), a('主动拇指外展或伸展'),
      t('Finkelstein 试验', '轻柔牵伸第一伸肌腱室，补记疼痛位置。存在急性骨性损伤疑虑时暂缓。')
    ], '区分桡骨茎突区、鼻烟窝及拇指腕掌关节的痛点。', [handRef, upperMuscle]],
    ['trigger-finger', '扳机指或扳机拇指', '掌指关节掌侧与伤指', '屈肌腱鞘炎 A1 滑车 弹响指', [
      f('A1 滑车区压痛'), f('随屈伸移动的结节'), f('主动屈伸时弹响或卡顿'),
      d('锁定位置及解除方式', '记录可自行解锁、需对侧手辅助或固定锁定。'), d('指间关节主动与被动伸直差异')
    ], '定位弹响及压痛，记录锁定角度和能否自行解锁。', [handRef, upperMuscle]],
    ['tfcc-druj', '腕尺侧疼痛、TFCC 或远端桡尺关节不稳', '腕尺侧', '尺侧腕痛 TFCC DRUJ 三角纤维软骨复合体', [
      f('尺骨茎突旁凹陷区压痛'), f('尺侧腕伸肌腱走行压痛'),
      t('远端桡尺关节松动试验', '急性骨折排除且安全时稳定桡骨，比较不同旋转位尺骨头前后移位与终点。'),
      d('旋前旋后疼痛及弹响')
    ], '结合最大压痛点、前臂旋转和稳定性。急性骨折疑虑时暂缓应力检查。', [handRef, upperMuscle], wristMotions],
    ['thumb-cmc', '拇指腕掌关节骨关节炎', '拇指腕掌关节', '第一腕掌关节 CMC1 拇指基底痛 grind', [
      f('拇指基底关节线压痛'), d('虎口张开程度及拇指对掌'), m('捏力或对掌肌力'),
      t('拇指腕掌关节研磨试验', '安全时轻柔轴向加压并旋转，记录是否复现关节基底痛。')
    ], '观察拇指基底外观及对掌受限，分别记录疼痛位置和功能表现。', [handRef, upperMuscle]],
    ['flexor-sheath-infection', '疑手指屈肌腱鞘感染', '手指', 'Kanavel 征 化脓性屈肌腱鞘炎 感染', [
      f('梭形肿胀'), f('静息轻度屈曲位'), f('沿屈肌腱鞘压痛'), f('轻柔被动伸指疼痛'), ...fingers
    ], '逐项记录四项体征及伤口。可疑感染需及时评估，部分体征缺失仍可见于早期。', [handRef, flexorInfection]]
  ]);

  add('髋、骨盆与大腿', [
    ['hip-fracture-detail', '股骨颈或粗隆间骨折', '髋部', '髋部骨折 股骨颈 粗隆间 转子间 转子下', [
      f('患肢短缩'), f('患肢外旋'), d('髋周肿胀瘀斑及最大压痛点'), d('受伤后负重能力'),
      ...lowerDistal
    ], '疑髋部骨折时避免反复旋转、轴向加压或负重验证。外观无明显畸形也应按实际记录。', [hipRef, lowerNerves, nerve]],
    ['hip-dislocation', '髋关节脱位与复位前后', '髋关节', '髋脱位 髋后脱位 髋前脱位 坐骨神经', [
      d('肢体姿势、长短与时间点'), d('髋部轮廓及皮肤'), ...lowerDistal
    ], '分别记录复位前后神经血运，特别留意足背伸、跖屈及感觉分布，避免强行活动。', [hipRef, lowerNerves, nerve, arterial]],
    ['pelvis-acetabulum', '骨盆或髋臼骨折', '骨盆与髋部', '髋臼 骨盆环 骨盆压痛 耻骨联合', [
      d('受检侧髋周、骨盆外观及压痛位置'), d('会阴瘀斑或开放伤'), f('尿道口可见血迹'),
      d('受检侧肢体姿势和长短'), ...lowerDistal
    ], '优先按创伤流程评估。只记录实际查过的项目，避免重复做骨盆挤压或分离试验。', [hipRef, lowerNerves, openFracture, arterial]],
    ['femur-shaft', '股骨干骨折（含儿童）', '大腿', '股骨中段 股骨干 儿童 TEN 弹性髓内钉', [
      d('大腿肿胀、短缩、旋转及皮肤'), f('股骨干局灶压痛'), d('同侧髋膝可安全评估的所见'),
      ...lowerDistal
    ], noStress + neuroTiming + '儿童记录配合度及可观察到的自发活动。', [hipRef, kneeRef, lowerNerves, nerve]],
    ['hip-osteoarthritis', '髋骨关节炎或股骨头坏死相关髋痛', '髋关节', '髋关节炎 ONFH 股骨头坏死 髋内旋', [
      d('步态及辅助器具'), d('疼痛定位', '注明腹股沟、外侧或臀部。'),
      d('屈曲挛缩及测量体位'), faber, trendelenburg
    ], '比较屈曲及内旋受限程度，记录实际测值和疼痛位置。' + safeWeight, [hipRef, lowerMotion, hipKneeMuscle], hipMotions],
    ['hip-impingement', '股骨髋臼撞击或疑髋盂唇病变', '髋关节', 'FAI FADIR 髋臼盂唇 腹股沟痛', [
      f('转动时弹响或卡顿'), d('日常疼痛位置与诱发方向'), faber,
      t('FADIR 试验', '屈髋后轻柔内收、内旋，记录是否复现患者熟悉的腹股沟疼痛。')
    ], '记录诱发位置和活动限制，将单项试验与病史、全套查体和影像结合。', [hipRef, lowerMotion], hipMotions],
    ['greater-trochanter', '大转子疼痛综合征或臀肌腱病', '髋外侧', 'GTPS 大转子滑囊炎 臀中肌 臀小肌', [
      f('大转子外侧局灶压痛'), t('抗阻髋外展诱发痛', '记录痛点、肌力及侧倾代偿。'),
      m('髋外展肌力', '稳定骨盆，避免屈髋及躯干侧倾代偿。'), trendelenburg
    ], '区分大转子局部压痛与腹股沟、臀后疼痛。' + safeWeight, [hipRef, hipKneeMuscle]],
    ['hamstring', '腘绳肌拉伤或近端撕脱', '臀下与大腿后侧', '腘绳肌 坐骨结节 近端肌腱 大腿后侧疼痛', [
      d('瘀斑分布及肌腱轮廓'), f('坐骨结节压痛'), f('大腿后侧局灶压痛'),
      m('抗阻屈膝肌力'), d('牵伸痛位置及角度'), d('远端放射痛或感觉变化')
    ], '定位近端坐骨区或肌腹，并记录力量、疼痛与耐受性，急性明显疼痛时暂缓强力抗阻和牵伸。', [hipRef, kneeRef, lowerMotion, hipKneeMuscle]],
    ['hip-flexor-contracture', '髋屈肌紧张或髋屈曲挛缩', '髋关节', 'Thomas 试验 髂腰肌 股直肌 短缩', [
      t('Thomas 或改良 Thomas 试验', '稳定骨盆并记录对侧髋屈曲时受检大腿与床面的关系。'),
      d('测试时受检膝屈曲角度'), d('骨盆前倾或腰椎代偿'), d('髋关节伸展实测')
    ], '记录采用的体位和固定方式。分别描述髋关节角度与膝关节角度。', [hipRef, lowerMotion]],
    ['hip-length-gait', '下肢长短差、跛行或髋外展无力', '髋与下肢', 'Trendelenburg 臀中肌 步态腿长 长短腿', [
      d('下肢长度与测量标志', '注明测量姿势、解剖标志及双侧实测值。'),
      d('步态、骨盆倾斜与助行器'), trendelenburg, m('髋外展肌力')
    ], '分别描述静态测量和站立功能表现，注明是否受挛缩、疼痛或负重限制。' + safeWeight,
    [hipRef, hipKneeMuscle, kendall(7, 438, 439)]]
  ]);

  add('膝与伸膝装置', [
    ['knee-oa', '膝骨关节炎或慢性膝痛', '膝关节', 'KOA 膝关节炎 膝内翻 膝外翻', [
      d('站立力线、步态及辅助器具'), ...kneeLines, swelling, patellarTap, m('股四头肌肌力'), lag
    ], '记录屈伸实测角度、屈曲挛缩及负重相关表现。' + safeWeight, [kneeRef, hipKneeMuscle, merckKnee], kneeMotions],
    ['knee-effusion', '膝关节积液或急性红肿热痛', '膝关节', '浮髌 关节血肿 滑膜炎 化脓性关节炎', [
      swelling, patellarTap, t('积液波动试验', '记录是否可见液体波动及出现部位。'),
      f('局部红斑'), f('皮温升高'), d('主动与被动活动诱发痛'), d('体温及全身表现')
    ], '记录单侧性及红热、疼痛和活动受限。急性红热痛与被动活动明显疼痛需要及时评估。', [kneeRef, merckKnee], kneeMotions],
    ['acl', '前交叉韧带损伤', '膝关节', 'ACL Lachman 前抽屉 轴移 前叉', [
      swelling, ...kneeLines,
      t('Lachman 试验', '屈膝约20°–30°，固定股骨，前移胫骨。记与对侧的差异及终点感。'),
      t('前抽屉试验', '屈膝约90°，先确认胫骨起始位置，记录前移和终点。'),
      t('轴移试验', '稳定且可配合时记录是否出现复位感。急性疼痛、积液或肌卫明显时可暂缓。')
    ], noStress + compare, [berg(12, 279, 282), merckKnee], kneeMotions],
    ['pcl', '后交叉韧带损伤', '膝关节', 'PCL 后叉 胫骨后坠 后抽屉', [
      swelling, t('胫骨后坠征', '观察屈膝位胫骨相对股骨的静息位置，比较双侧。'),
      t('后抽屉试验', '记录约90°屈膝位胫骨起始位置、后移和终点感。'),
      t('股四头肌主动试验', '安全且可激活股四头肌时，观察收缩带来的前移。')
    ], '临床高度怀疑多韧带损伤或脱位时，先选相应情境记录神经血运。' + noStress,
    [berg(12, 279, 283), merckKnee], kneeMotions],
    ['knee-collateral', '膝内、外侧副韧带及后外侧结构损伤', '膝关节', 'MCL LCL PLC 内翻 外翻 拨盘 Dial', [
      f('内侧副韧带走行压痛'), f('外侧副韧带走行压痛'), f('腓骨小头压痛'),
      t('膝外翻应力试验', '安全时分别记0°和约30°屈膝下的内侧张开、疼痛及终点。'),
      t('膝内翻应力试验', '安全时分别记0°和约30°屈膝下的外侧张开、疼痛及终点。'),
      t('拨盘试验', '需要时比较双侧在屈膝30°和90°时的外旋差异。'), ...peroneal
    ], noStress + compare, [kneeRef, lowerNerves, merckKnee]],
    ['meniscus', '半月板损伤或机械性交锁', '膝关节', '内侧半月板 外侧半月板 桶柄 McMurray Thessaly', [
      ...kneeLines, swelling, d('伸直或屈曲受阻的角度与表现'),
      t('McMurray 试验', '记录诱发侧别、关节线疼痛及可触或可闻弹响。'),
      t('Thessaly 试验', '只在能安全承重时评估并记录所诱发的症状。')
    ], '机械性交锁时记录停在何角度。明显疼痛或可疑骨折时暂缓旋转和负重试验。', [kneeRef, merckKnee], kneeMotions],
    ['patellofemoral', '髌股疼痛、髌骨不稳或脱位后复查', '髌股关节', '髌骨脱位 髌前痛 J 征 髌骨恐惧', [
      f('髌骨内侧缘或内侧支持带压痛'), d('髌骨轨迹及 J 征'), swelling,
      t('髌骨外推恐惧试验', '稳定期在可耐受体位轻推髌骨，记脱位恐惧及出现角度。'), a('直腿抬高'), lag
    ], '急性尚未复位或怀疑髌骨骨折时暂缓恐惧试验。定位压痛并记录伸膝功能。', [kneeRef, merckKnee], kneeMotions],
    ['extensor-mechanism', '髌骨骨折或膝伸肌装置损伤', '膝前方', '股四头肌腱断裂 髌腱断裂 髌骨横断 伸膝装置', [
      f('髌骨局灶压痛'), f('股四头肌腱或髌腱走行缺损', '注明髌上或髌下。'),
      d('髌骨轮廓、髌前皮肤及肿胀'), a('直腿抬高'), a('主动伸膝'), lag, ...footBlood
    ], '记录可完成的主动动作，注明疼痛或肿胀限制。急性不稳定时暂缓强行屈膝和抗阻。', [kneeRef, hipKneeMuscle, merckKnee]],
    ['plateau-detail', '胫骨平台骨折', '膝与小腿近端', '胫骨平台 Schatzker 高能量 外侧平台 内侧平台', [
      d('膝及小腿近端肿胀、张力性水疱与皮肤'), f('平台区压痛'), swelling,
      ...compartmentChecks, ...lowerDistal
    ], '记录各次观察的时点和趋势。对远端灌注异常、进行性疼痛或新发神经异常及时复评。' + noStress, [kneeRef, lowerNerves, compartment, arterial]],
    ['distal-femur', '股骨远端骨折', '膝与大腿远端', '股骨髁 股骨髁上 远端股骨', [
      d('大腿远端及膝周皮肤、肿胀和肢体外形'), f('股骨远端局灶压痛'),
      ...lowerDistal, d('腘窝肿胀与灌注随时间变化')
    ], noStress + neuroTiming, [kneeRef, lowerNerves, arterial]],
    ['knee-dislocation', '膝关节脱位或多韧带损伤', '膝关节', '膝脱位 多韧带 腘动脉 ABI 复位', [
      d('查体阶段、肢位与既往是否复位'), d('腘窝、皮肤与灌注表现'), ...kneeBlood,
      s('第一趾蹼背侧感觉'), s('足背及足底感觉'), a('踝背伸与拇趾背伸'), a('踝跖屈'),
      d('踝肱指数（如已测量）', '记具体数值、侧别及测量时间。')
    ], '即使已自行复位或足部脉搏可触，仍应结合整体灌注和损伤机制按本院血管评估流程处理。' + neuroTiming, [kneeRef, lowerNerves, arterial, nerve]],
    ['baker', '腘窝囊肿或膝后包块', '腘窝', 'Baker 囊肿 腘窝包块 膝后痛', [
      d('包块大小、位置、质地与搏动'), d('伸膝与屈膝位包块变化'), f('腘窝局灶压痛'),
      f('小腿肿胀'), ...footBlood
    ], '可触及搏动时记录其特点并评估血管来源；急性小腿肿痛时同时考虑其他原因。', [kneeRef, merckKnee, vte]],
    ['knee-overuse', '膝前、内侧或外侧过用性疼痛', '膝关节', '髌腱病 鹅足 髂胫束 跑步膝 胫骨结节', [
      f('髌骨下极或髌腱局灶压痛'), f('胫骨结节压痛'),
      f('内侧关节线下方鹅足区压痛'), f('股骨外上髁附近髂胫束压痛'),
      d('负荷动作诱发的疼痛位置和角度'), t('Ober 或改良 Ober 试验', '仅在适应情境且稳定骨盆时记录检查体位和结果。')
    ], '分别记录各解剖痛点，并注明实际诱发动作。' + safeWeight, [kneeRef, berg(12, 285, 288), lowerMotion, hipKneeMuscle], kneeMotions]
  ]);

  add('小腿、踝与足', [
    ['tibial-shaft', '胫骨干或胫腓骨干骨折', '小腿', '胫腓骨 胫骨中段 小腿骨折', [
      d('畸形、肿胀、水疱及皮肤'), f('胫骨干局灶压痛'), d('同侧膝踝相关症状和所见'),
      ...compartmentChecks, ...lowerDistal
    ], '按时点逐次记录皮肤、压痛和远端神经血运。' + noStress + neuroTiming, [kneeRef, footRef, lowerNerves, compartment, nerve]],
    ['ankle-fracture-detail', '踝关节骨折或脱位', '踝部', '内踝 外踝 后踝 双踝 三踝 Pilon 胫骨远端', [
      d('踝畸形、皮肤受压与张力性水疱'), f('内踝后缘或尖端压痛'), f('外踝后缘或尖端压痛'),
      f('胫骨远端局灶压痛'), f('近端腓骨压痛'), ...lowerDistal
    ], '查全腓骨并记录皮肤是否受压或威胁。对疑不稳定骨折、脱位暂缓应力和负重试验。' + neuroTiming, [footRef, merckAnkle, nerve, arterial]],
    ['maisonneuve', '下胫腓联合损伤或疑 Maisonneuve 骨折', '踝与小腿', 'Maisonneuve 腓骨近端 高位踝扭伤 胫骨远端螺旋 下胫腓分离', [
      f('下胫腓联合前方压痛'), f('内踝或三角韧带区压痛'), f('腓骨近端压痛'), d('沿腓骨压痛分布'),
      t('挤压试验', '疑骨折或脱位时暂缓。可安全评估时，补记远端联合区域是否再现疼痛。'),
      t('外旋应力试验', '仅在排除不稳定骨折且可耐受时记录诱发部位。'), ...lowerDistal
    ], '从踝查至腓骨头。急性不稳定损伤以皮肤和神经血运为先。', [footRef, merckAnkle, lowerNerves, nerve]],
    ['lateral-ankle-sprain', '踝外侧韧带扭伤或慢性踝不稳', '踝外侧', 'ATFL CFL 距腓前韧带 跟腓韧带 踝前抽屉', [
      f('距腓前韧带区压痛'), f('跟腓韧带区压痛'), f('第五跖骨基底压痛'), f('近端腓骨压痛'),
      d('伤后及检查时负重能力'),
      t('踝前抽屉试验', '安全时记录距骨前移和终点感。'),
      t('距骨倾斜试验', '安全时记录倾斜方向、松弛及疼痛。'), ...footBlood
    ], '先记录骨性压痛和负重情况，再按安全条件选做稳定性试验。', [footRef, merckAnkle], ankleMotions],
    ['medial-ankle', '踝内侧扭伤或疑三角韧带损伤', '踝内侧', '三角韧带 内踝 内侧踝扭伤', [
      f('内踝骨性压痛'), f('三角韧带区压痛'), f('下胫腓联合压痛'), f('腓骨近端压痛'),
      d('受伤后及检查时负重能力'), ...footBlood
    ], '将内踝骨性压痛与韧带压痛分别记录，合并内外侧痛点时补查全腓骨。' + noStress, [footRef, merckAnkle]],
    ['achilles', '跟腱断裂', '足踝后方', 'Achilles Thompson Simmonds 跟腱断裂 Matles', [
      ache, f('跟腱可触及缺损'), d('双侧足踝自然静息角度差'),
      t('Thompson 小腿挤压试验', '俯卧足悬空，挤压小腿肌腹，记录足跖屈相对对侧是否消失或减弱。'),
      a('主动跖屈'), ...footBlood
    ], '记录静息张力、触诊及挤压结果。急性疑断裂时避免单足提踵或强行背伸。', [berg(13, 300, 306), ankleMuscle, merckAnkle]],
    ['achilles-tendinopathy', '跟腱病或跟腱止点痛', '足踝后方', '跟腱炎 止点性跟腱病 中段跟腱病 Haglund', [
      d('跟腱压痛与增厚部位', '注明止点或距止点距离。'), f('跟骨后上隆起处压痛'),
      d('提踵可完成次数、幅度及疼痛'), d('屈膝与伸膝位踝背伸角度')
    ], '先排查急性断裂，再按疼痛与负重情况评估提踵。', [footRef, ankleMuscle, merckAnkle], ankleMotions],
    ['calcaneus', '跟骨骨折', '后足与足跟', '跟骨 轴向暴力 跟骨结节 骨折水疱', [
      calc, d('后足宽度、瘀斑和水疱'), d('跟骨后方皮肤', '记录受压、发白、紧张、有无破口。'),
      ...lowerDistal
    ], '检查足跟后方皮肤及全足软组织。急性期避免反复挤压或负重。', [footRef, openFracture, nerve]],
    ['talus', '距骨骨折或距下关节脱位', '后足与踝部', '距骨颈 距骨体 距下脱位', [
      d('后足姿势、踝部轮廓及皮肤受压'), f('距骨区局灶压痛'), ...lowerDistal
    ], noStress + neuroTiming, [footRef, merckAnkle, arterial, nerve]],
    ['lisfranc', 'Lisfranc 跖跗关节损伤', '中足', 'Lisfranc 跖跗关节 足底瘀斑 中足扭伤', [
      f('中足足底瘀斑'), f('第一、二跖跗关节局灶压痛'),
      d('中足肿胀、轮廓与负重能力'), d('背侧皮肤受压或伤口'), ...lowerDistal
    ], '检查足背和足底。疑不稳定中足损伤时暂缓强行应力和强制负重。', [footRef, merckAnkle, compartment]],
    ['metatarsals-toes', '跖骨或趾骨骨折', '前足与足趾', '第五跖骨 Jones 跖骨干 趾骨 跖趾关节', [
      d('趾别、跖骨序号及最大压痛点'), d('伤趾轴线和旋转'), d('趾甲、甲床和邻近皮肤'),
      d('伤趾感觉分布'), a('伤趾主动活动'), ...feet
    ], '逐趾记录皮肤和血运。有伤口时标注与骨折的位置关系。', [footRef, ankleMuscle, openFracture]],
    ['hallux-valgus', '拇外翻或第一跖趾关节疼痛', '前足与第一跖趾关节', '拇外翻 拇僵硬 hallux valgus hallux rigidus', [
      d('静态拇趾力线及可矫正性'), f('第一跖趾关节内侧隆起压痛'), f('第一跖趾关节背侧压痛'),
      d('第一跖趾关节主动与被动背伸、跖屈'), d('胼胝和相邻趾排列')
    ], '记录负重与非负重下的排列差异、活动角度及疼痛位置。' + safeWeight, [footRef, lowerMotion, footAlignment]],
    ['plantar-fascia', '足底筋膜痛', '足跟与足底', '足底筋膜炎 跟痛 Windlass', [
      f('跟骨内侧结节足底压痛'), f('足底筋膜近端压痛'), calc,
      t('拇趾被动背伸诱发试验', '稳定足部并轻柔背伸拇趾，记录是否复现典型足底痛。'),
      d('屈膝及伸膝位踝背伸')
    ], '分清足底与跟腱后方痛点，记录负荷关联。高度怀疑骨折时避免诱发试验。', [footRef, lowerMotion, footAlignment]],
    ['flatfoot', '胫后肌腱功能不全、扁平足或足弓异常', '足踝', 'PTTD 成人获得性扁平足 胫骨后肌 足外翻', [
      d('负重足弓与后足力线'), d('非负重足弓及可矫正程度'),
      f('胫后肌腱走行压痛'), a('单足提踵', '补记后足是否随提踵内翻、次数和疼痛。'), m('足内翻肌力')
    ], '对比负重与非负重，注明单足提踵受疼痛、平衡或医嘱限制。' + safeWeight, [footRef, ankleMuscle, footAlignment]],
    ['ankle-stiffness', '踝背伸受限或小腿后群紧张', '踝与小腿', 'Silfverskiöld 跟腱挛缩 腓肠肌 比目鱼肌', [
      d('膝伸直位踝背伸角度'), d('膝屈曲位踝背伸角度'), d('测试时后足与前足位置及代偿'),
      m('踝跖屈肌力')
    ], '膝伸直和屈曲时分别实测踝背伸，稳定后足并注明是否有中足代偿或疼痛。', [footRef, lowerMotion, ankleMuscle]],
    ['tarsal-tunnel', '跗管综合征或足底麻木', '踝内侧与足底', '跗管 胫神经 Tinel 足底神经卡压', [
      ...tibial, t('跗管 Tinel 征', '轻叩内踝后方跗管，记录是否沿足底放散及具体分布。'), ...footBlood
    ], '把足跟、足底内外侧感觉和趾屈运动分项记录，结合灌注及其他神经定位体征。', [footRef, lowerNerves, ankleMuscle, nerve]]
  ]);

  add('围手术期与高风险复查', [
    ['open-upper', '上肢开放性损伤或骨折', '上肢伤处', '开放伤 上肢骨折 创面 损伤', [
      ...wound, ...upperDistal, d('本次查体时间及包扎、固定前后变化')
    ], '记录污染、皮肤张力和止血情况。只描述可见组织，避免反复探查伤口。' + neuroTiming, [handRef, upperNerves, openFracture, nerve]],
    ['open-lower', '下肢开放性损伤或骨折', '下肢伤处', '开放伤 胫骨 踝骨折 足 创口', [
      ...wound, ...lowerDistal, d('本次查体时间及包扎、固定前后变化')
    ], '记录污染、皮肤张力和止血情况。只描述可见组织，避免反复探查伤口。' + neuroTiming, [footRef, lowerNerves, openFracture, nerve]],
    ['compartment-upper', '疑上肢急性骨筋膜室综合征', '上肢伤处', '骨筋膜室 前臂 筋膜室 ACS', [
      ...compartmentChecks, ...upperDistal, d('影响评估的麻醉、意识或制动因素')
    ], '按时点动态记录并及时复评。远端脉搏仍可触及，或部分项目无法评估时，结合全部体征判断。', [compartment, upperNerves]],
    ['compartment-lower', '疑下肢急性骨筋膜室综合征', '下肢伤处', '骨筋膜室 小腿 胫骨 ACS 被动牵拉痛', [
      ...compartmentChecks, ...lowerDistal, d('影响评估的麻醉、意识或制动因素')
    ], '按时点动态记录并及时复评。远端脉搏仍可触及，或部分项目无法评估时，结合全部体征判断。', [compartment, lowerNerves]],
    ['vascular-upper', '上肢创伤后疑动脉损伤或末梢灌注异常', '上肢伤处', '动脉缺血 灌注 血管损伤 肱动脉', [
      d('出血及血肿范围、搏动与变化'), ...upperDistal, d('其他灌注结果及测量时间')
    ], '比较双侧并记录时间。明显灌注异常、持续出血或进行性血肿需立即按创伤血管流程处理。', [arterial, upperNerves]],
    ['vascular-lower', '下肢创伤后疑动脉损伤或末梢灌注异常', '下肢伤处', '下肢缺血 腘动脉 血管损伤 ABI', [
      d('出血及血肿范围、搏动与变化'), ...lowerDistal, d('踝肱指数或其他灌注结果及测量时间')
    ], '比较双侧并记录时间。明显灌注异常、持续出血或进行性血肿需立即按创伤血管流程处理。', [arterial, lowerNerves]],
    ['postop-tka', '全膝关节置换术后复查与康复', '膝关节', 'TKA 关节置换 屈伸 股四头肌 康复 术后', [
      ...incision, swelling, a('直腿抬高'), lag, m('股四头肌肌力'),
      d('步行距离、助行器及协助程度'), d('受限原因或负重医嘱'), ...lowerDistal
    ], '记录术后时点和主动、被动实测。步态及肌力检查依术后活动许可和耐受性开展。', [kneeRef, hipKneeMuscle, pji], kneeMotions],
    ['postop-tha', '髋关节置换术后复查与康复', '髋关节', 'THA HA 全髋 半髋 人工股骨头 术后', [
      ...incision, d('患肢体位、长短感与疼痛部位'), a('下床转移能力'), d('步行距离、助行器及协助程度'),
      d('当前负重及体位限制'), ...lowerDistal
    ], '仅记录实际允许并完成的动作与角度。疑脱位、突发痛或新畸形时，暂缓诱发动作。', [hipRef, hipKneeMuscle, pji], ['屈曲', '外展']],
    ['postop-fixation-upper', '上肢骨折内固定或石膏复查', '上肢术区', '石膏 夹板 钢板 肱骨 桡尺骨 钩板 术后', [
      ...incision, d('支具或石膏贴合、松紧与受压部位'), d('允许范围内主动功能和疼痛'),
      ...upperDistal, d('检查时点及相较前次变化')
    ], '先明确活动限制。无法观察的伤口和无法测量的活动度可标记原因。', [upperNerves, upperMuscle, nerve, compartment]],
    ['postop-fixation-lower', '下肢骨折内固定、支具或石膏复查', '下肢术区', '小腿 髓内钉 石膏 髋人字支具 TEN 内固定 术后', [
      ...incision, d('支具或石膏贴合、松紧与受压部位'), d('允许负重和主动活动情况'), ...lowerDistal,
      d('检查时点及相较前次变化')
    ], '先明确固定与负重要求，记录实际可检查的皮肤、主动运动及灌注。儿童注明可配合程度。', [lowerNerves, lowerMotion, nerve, compartment]],
    ['wound-review', '术后切口红肿、渗液、裂开或疑感染', '术区', '切口感染 假体周围感染 PJI 红热 渗液 伤口 发热', [
      ...incision, d('红斑和肿胀的范围及变化'), d('切口周围是否有波动或可见窦道'),
      d('受累关节活动及诱发痛'), d('体温和全身表现')
    ], '描述切口、皮温、疼痛和渗液的实际变化，按临床流程综合评估。', [pji, openFracture]],
    ['postop-leg-swelling', '术后或制动期单侧下肢肿痛', '下肢', 'DVT VTE 血栓 小腿围 下肢术后 水肿', [
      d('肿胀范围和起始、变化时间'), d('同一水平双侧小腿周径'),
      f('局限于患侧的凹陷性水肿'), f('深静脉走行压痛'),
      d('皮色、皮温及伴随症状'), ...footBlood
    ], '记录周径测量位置及双侧实际值。体征需要结合临床评估和相应检查。', [vte, footRef]]
  ]);

  add('周围神经与分肌群肌力', [
    ['radial-palsy', '桡神经损伤或垂腕', '上肢', '桡神经 垂腕 PIN 骨间后神经', [
      ...radial, m('拇指伸展肌力'), m('肱桡肌屈肘肌力'), d('腕背伸时偏斜与代偿')
    ], '分别检查伸腕、掌指关节伸展和拇指伸展，并标记感觉分布。稳定后再做抗阻。', [handRef, elbowRef, upperNerves, upperMuscle, nerve]],
    ['median-palsy', '正中神经或骨间前神经损伤', '前臂与手', '正中神经 AIN 骨间前 拇指对掌', [
      ...median, ain, m('拇指对掌肌力'), m('前臂旋前肌力'),
      s('大鱼际皮肤感觉'), d('麻木具体手指及分布')
    ], '把捏合动作与感觉分开记，记录疼痛或肌腱损伤等测试限制。', [handRef, upperNerves, upperMuscle, nerve]],
    ['ulnar-palsy', '尺神经损伤或手内在肌无力', '前臂与手', '尺神经 骨间肌 Froment 爪形手 Guyon', [
      ...ulnar, s('手背尺侧感觉'), m('小指外展肌力'), m('环、小指远侧指间关节屈曲肌力'),
      t('Froment 征', '拇示指夹纸时观察拇指指间关节代偿性屈曲。'), d('小鱼际、骨间肌形态和爪形')
    ], '记录麻木是掌侧还是累及手背，分别记录各运动支配功能。', [handRef, elbowRef, upperNerves, upperMuscle, nerve]],
    ['axillary-palsy', '腋神经或臂丛神经损伤', '肩与上肢', '腋神经 臂丛 三角肌 C5 C6 C7 C8 T1', [
      ...axillary, m('屈肘肌力'), m('伸肘肌力'), m('伸腕肌力'), m('屈指肌力'), m('手指外展肌力'),
      d('上肢感觉分布'), d('上肢腱反射（如已评估）')
    ], '广泛无力时逐动作及感觉区记录，注明体位、疼痛与耐受性。' + neuroTiming, [shoulderRef, upperNerves, shoulderMuscle, nerve]],
    ['foot-drop', '腓总神经损伤或足下垂', '小腿与足', '腓总神经 腓深 腓浅 足下垂 腓骨小头', [
      ...peroneal, m('足内翻肌力', '留意胫骨后肌参与，记录是否与外翻无力相伴。'),
      m('踝跖屈肌力'), f('腓骨头旁压痛'), d('足背、足底感觉差别及步态')
    ], '将背伸、伸拇和外翻分别记录。用足内翻、跖屈和感觉分布辅助定位。' + safeWeight,
    [berg(13, 291, 306), lowerNerves, ankleMuscle, nerve]],
    ['tibial-palsy', '胫神经损伤或跖屈无力', '小腿与足底', '胫神经 跖屈无力 屈趾 足底麻木', [
      ...tibial, m('足内翻肌力'), m('踝背伸肌力'), d('跟腱反射（已评估时）'), ...footBlood
    ], '记录足底不同部位的感觉、跖屈和屈趾。若能安全负重，可补记提踵的次数及幅度。', [footRef, lowerNerves, ankleMuscle, nerve]],
    ['femoral-palsy', '股神经损伤或股四头肌无力', '髋与大腿前侧', '股神经 隐神经 膝无力 髌腱反射', [
      m('伸膝肌力', '说明体位、抗重力能力和疼痛代偿。'), m('屈髋肌力'),
      s('大腿前方感觉'), s('小腿内侧感觉'), d('髌腱反射（已评估时）'), lag
    ], '记录肌力及感觉分布，有术后、麻醉或疼痛影响时注明时间和限制。', [hipRef, lowerNerves, hipKneeMuscle, nerve]],
    ['sciatic-palsy', '坐骨神经损伤或髋术后远端无力', '臀部与下肢', '坐骨神经 髋术后 足下垂 腓神经 胫神经', [
      m('屈膝肌力'), ...peroneal, ...tibial, m('足内翻肌力'), ...footBlood
    ], '分别记录腓侧和胫侧功能、术前或复位前基线及变化。急性疼痛或保护性制动时注明限制。', [hipRef, lowerNerves, ankleMuscle, hipKneeMuscle, nerve]],
    ['upper-mmt', '上肢分肌群徒手肌力检查', '上肢', 'MMT MRC 0–5级 手法肌力 康复 肩肘腕手', [
      m('肩外展肌力'), m('肩外旋肌力'), m('屈肘肌力'), m('伸肘肌力'), m('伸腕肌力'),
      m('屈腕肌力'), m('伸指肌力'), m('屈指肌力'), m('拇指掌侧外展肌力'), m('示指外展肌力'),
      d('体位、固定方式、疼痛与代偿')
    ], '逐项记录，体位固定并控制代偿。结果受疼痛、制动或配合限制时说明，无法评估保留原因。', [kendall(1, 4, 9), upperNerves, upperMuscle, shoulderMuscle]],
    ['lower-mmt', '下肢分肌群徒手肌力检查', '下肢', 'MMT MRC 0–5级 手法肌力 康复 髋膝踝', [
      m('屈髋肌力'), m('伸髋肌力'), m('髋外展肌力'), m('髋内收肌力'), m('伸膝肌力'), m('屈膝肌力'),
      m('踝背伸肌力'), m('踝跖屈肌力'), m('足内翻肌力'), m('足外翻肌力'), m('拇趾背伸肌力'),
      d('体位、固定方式、疼痛与代偿')
    ], '逐项记录，体位固定并控制代偿。注明负重限制或抗重力动作的可完成程度。', [kendall(1, 4, 9), lowerNerves, ankleMuscle, hipKneeMuscle]]
  ]);

  add('肩与肩带', [
    ['scapular-fracture', '肩胛骨骨折', '肩胛与肩带', '肩胛体 肩胛颈 肩胛盂 浮肩', [
      f('肩胛骨局灶压痛'), d('肩背瘀斑、肿胀或皮肤伤'), d('同侧胸壁及呼吸相关体征'), ...axillary, ...upperDistal
    ], '按创伤查体优先核对合并损伤及神经血运。' + noStress, [shoulderRef, upperNerves, arterial]]
  ]);

  add('上臂、肘与前臂', [
    ['nursemaid', '幼儿牵拉伤后疑桡骨头半脱位', '小儿肘部', '牵拉肘 保姆肘 pulled elbow', [
      d('静息肢位与自发用手情况'), f('明显肿胀或瘀斑'), f('明确骨性局灶压痛'),
      d('手指灌注与可观察运动'), d('处置前后主动使用患肢情况')
    ], '记录实际可观察到的活动。明显肿胀、畸形或骨性压痛时重新评估其他损伤。', [elbowRef, upperNerves]],
    ['lateral-condyle-child', '儿童肱骨外髁骨折', '小儿肘外侧', '外髁骨折 儿童肱骨远端', [
      f('肱骨外髁局灶压痛'), d('局部肿胀、瘀斑及皮肤'), ...upperDistal
    ], '记录压痛位置和自发活动，注明年龄、配合程度和制动影响。' + noStress, [elbowRef, upperNerves, nerve]]
  ]);

  add('腕、手与手指', [
    ['wrist-dislocation', '月骨或月骨周围脱位', '腕部', '月骨脱位 腕骨脱位 perilunate 正中神经', [
      d('腕肿胀、皮肤和骨性外形'), d('腕局灶压痛位置'), ...median, ...ulnar, ...radial, ...handBlood
    ], '复位前后重点记录手指感觉和拇指运动。急性期暂缓强行屈伸。', [handRef, upperNerves, nerve]],
    ['radial-tunnel', '桡管综合征或骨间后神经受累', '肘外侧与前臂', '桡管 PIN 骨间后神经 前臂近端', [
      f('外上髁远端桡管区压痛'), t('抗阻旋后诱发前臂近端痛', '记录压痛位置和再现的疼痛。'),
      ...radial, m('拇指伸肌肌力'), d('伸腕偏斜与伸指、伸拇的差异')
    ], '区分由疼痛限制的用力和可重复的运动障碍，感觉按实际所见记录。', [elbowRef, handRef, upperNerves, nerve]]
  ]);

  add('髋、骨盆与大腿', [
    ['femoral-neck', '疑股骨颈骨折或隐匿性髋部骨折', '髋部', '股骨颈 隐匿性 Garden 髋部骨折', [
      d('腹股沟及髋周痛、压痛位置'), f('患肢短缩'), f('患肢外旋'),
      d('伤后能否负重或移步'), ...lowerDistal
    ], '记录伤后已发生的负重表现。怀疑骨折时避免让患者再次负重验证，活动试验按情况暂缓。', [hipRef, berg(11, 264, 265), lowerNerves]],
    ['trochanteric-fracture', '股骨粗隆间或粗隆下骨折', '髋外侧与大腿近端', '股骨粗隆 转子间 粗隆下 髋部骨折', [
      d('髋外侧至大腿的肿胀和瘀斑范围'), f('粗隆区或近端大腿局灶压痛'), f('患肢短缩'), f('患肢外旋'),
      ...lowerDistal
    ], '记录软组织变化和远端神经血运，疑不稳定时暂缓髋关节应力或负重检查。', [hipRef, berg(11, 264, 265), lowerNerves, nerve]],
    ['hip-flexor-adductor', '髋内收肌拉伤或腹股沟软组织痛', '髋内侧与腹股沟', '长收肌 耻骨 腹股沟痛 抗阻内收', [
      f('耻骨旁内收肌近端附着附近压痛'), d('大腿内侧和腹股沟压痛分布'),
      t('抗阻髋内收诱发痛', '记录可耐受体位及疼痛是否再现。'), m('髋内收肌力'), faber
    ], '先定位疼痛和明确急性损伤，再选择可耐受的抗阻动作。', [hipRef, hipKneeMuscle]]
  ]);

  add('膝与伸膝装置', [
    ['patella-fracture', '髌骨骨折', '膝前方', '髌骨横断 开放髌骨骨折 髌前 瘀斑', [
      f('髌骨局灶骨性压痛'), d('髌前皮肤挫伤或破口'), d('髌骨形态和可触间隙'),
      a('直腿抬高'), a('主动伸膝'), lag, ...footBlood
    ], '记录皮肤与髌骨骨性所见，注明伸膝能否检查及受疼痛影响。' + noStress, [kneeRef, hipKneeMuscle, openFracture]],
    ['patellar-quad-tendon', '股四头肌腱或髌腱断裂', '膝伸肌装置', '髌腱断裂 股四头肌腱断裂 伸肌装置 髌上 髌下', [
      f('髌上肌腱可触缺损'), f('髌下肌腱可触缺损'), d('髌骨轮廓和相对高度'),
      a('直腿抬高'), a('主动伸膝'), lag
    ], '记录缺损与髌骨的相对位置。避免为追求量化强行抗阻或被动屈膝。', [kneeRef, hipKneeMuscle, merckKnee]],
    ['patellar-support-postop', '膝置换术后髌骨内侧支持结构损伤', '髌股关节', 'TKA 髌骨内侧支持带 髌股韧带 MPFL 铆钉 修复', [
      d('切口与髌周肿胀'), f('髌骨内侧支持带区压痛'), d('髌骨轨迹与外侧偏移'),
      a('直腿抬高'), a('主动伸膝'), lag, d('支具与术者限制')
    ], '仅在获准的活动范围内观察髌骨轨迹与伸膝。术后保护期暂缓应力试验。', [kneeRef, hipKneeMuscle, merckKnee], kneeMotions]
  ]);

  add('小腿、踝与足', [
    ['tibial-pilon', '胫骨远端 Pilon 骨折', '胫骨远端与踝部', 'Pilon 胫骨穹隆 胫骨远端 粉碎性骨折', [
      d('各侧皮肤、水疱、伤口及肿胀范围'), f('胫骨远端骨性压痛'),
      d('查体时点与软组织变化'), ...compartmentChecks, ...lowerDistal
    ], '按部位记录软组织状态，注明固定、复位前后的灌注和神经功能变化。' + noStress, [footRef, openFracture, compartment, arterial]],
    ['proximal-fibula', '近端腓骨骨折或腓骨头撕脱', '膝外侧与小腿近端', '腓骨头 腓骨颈 骨折 腓总神经 arcuate', [
      f('腓骨头或颈局灶压痛'), d('踝内侧与下胫腓联合所见'), d('膝外侧结构及软组织表现'),
      ...peroneal, ...footBlood
    ], '补查同侧踝和神经血运。急性可疑骨性不稳时暂缓内翻、外旋等应力试验。', [kneeRef, footRef, merckAnkle, lowerNerves, nerve]],
    ['fifth-metatarsal', '第五跖骨基底骨折', '足外侧', '第五跖骨基底 Jones 撕脱 骨折 二区', [
      f('第五跖骨基底骨性压痛'), d('压痛沿第五跖骨的具体位置'), f('近端腓骨压痛'),
      d('受伤后负重能力'), d('第五趾感觉'), ...feet
    ], '沿足外侧定位最大压痛点，同时查外踝和近端腓骨。' + noStress, [footRef, merckAnkle]],
    ['toe-amputation', '足趾挤压、坏死或截趾后复查', '前足与足趾', '截趾趾端 缺血 挤压伤 足趾坏死', [
      d('受累趾别、伤口或残端位置'), d('皮肤颜色、温度及边界变化'),
      d('残端或邻近足趾感觉'), d('创缘、渗液及异味'), ...footBlood
    ], '分开记录残端、邻趾和足部灌注，注明敷料遮挡或可检查到的范围。', [footRef, lowerNerves, arterial, openFracture]],
    ['high-arch-toe-deformity', '高弓足、锤状趾或爪形趾', '足与足趾', '高弓足 cavus 爪形趾 锤状趾 胼胝', [
      d('负重与非负重足弓及后足轴线'), d('趾别、受累关节和可矫正性'),
      d('受压部位、胼胝或破溃'), m('踝背伸肌力'), m('足外翻肌力'), d('足底感觉分布')
    ], '检查时标明是否负重，逐趾记录受累关节。明显不对称、进行性畸形或伴无力时补查神经体征。', [footRef, ankleMuscle, footAlignment]]
  ]);

  add('围手术期与高风险复查', [
    ['postop-hip-dislocation', '髋置换术后突发髋痛或疑脱位', '髋关节', 'THA 人工髋关节脱位 突发髋痛 术后', [
      d('突发疼痛的动作和时点'), d('肢体姿势、长度及新发畸形'),
      d('术后基线与本次运动差别'), ...lowerDistal
    ], '停止诱发动作及负重验证，优先评估肢位、疼痛和远端神经血运，分别记录复位前后。', [hipRef, lowerNerves, nerve]],
    ['postop-knee-stiffness', '膝手术后僵硬或屈伸受限', '膝关节', 'TKA 关节纤维化 膝关节僵硬 康复 ROM', [
      d('测量体位、量角标志与实测时间'), d('被动终点感及伴随疼痛'),
      lag, f('膝周肿胀'), f('切口周围皮温升高'), m('股四头肌肌力')
    ], '区分主动与被动范围和疼痛限制，实测到何角度即记何角度。', [kneeRef, lowerMotion, hipKneeMuscle], kneeMotions]
  ]);

  const examples = {
    'clavicle': '锁骨中段肿胀，可见局部成角隆起及瘀斑，表面皮肤完整，无明显发白或受压。锁骨中段有局限性压痛，肩关节活动因疼痛受限。桡动脉搏动可触及，手指色泽及皮温正常，各指可主动屈伸，桡、尺及正中神经代表区感觉未见明显异常。',
    'ac-separation': '肩锁关节区肿胀，锁骨远端隆起，局部可见肩锁关节水平台阶，皮肤完整。肩锁关节压痛明显，主动抬臂因局部疼痛受限。桡动脉搏动可触及，手指主动屈伸及感觉未见明显异常。',
    'sc-injury': '胸锁关节区肿胀，锁骨内侧端较健侧突出，局部压痛。抬臂时局部疼痛加重。本次查体未见喘鸣或声音改变，患肢桡动脉搏动与健侧相近，手部皮温及指端灌注良好。',
    'prox-humerus': '肩及上臂近端肿胀、瘀斑，肱骨近端局灶压痛。肩关节因疼痛暂缓活动度测量。肩外侧三角肌区触觉可辨，在制动位可触及三角肌轻度主动收缩。手指可主动屈伸，桡动脉搏动可触及，指端皮温与色泽正常。',
    'shoulder-dislocation': '肩部轮廓变平，肩峰突出，患臂呈轻度外展位，主动活动因疼痛受限，暂缓被动活动。肩外侧三角肌区感觉可辨，腕及手指可主动屈伸，桡动脉搏动可触及，指端色泽正常。',
    'rotator-cuff': '大结节区压痛。主动外展较被动外展明显受限，抬臂时伴耸肩代偿。抗阻外展诱发肩外侧疼痛，力量较健侧减弱。落臂试验检查中下放控制欠佳，抗阻外旋力量接近健侧。',
    'subacromial-pain': '肩峰下及大结节附近压痛。主动外展中段诱发肩外侧疼痛，越过痛弧后减轻。Hawkins–Kennedy 试验复现肩前外侧疼痛。被动活动较主动活动充分。',
    'adhesive-capsulitis': '肩关节主动及被动活动均受限，肘贴体时被动外旋受限明显。被动前举、外展终末出现疼痛，抬臂时可见肩胛提前上提代偿。局部皮肤无明显红肿。',
    'biceps-long-head': '肩前结节间沟有局限性压痛，主动屈肘时未见肌腹异常向远端隆起。抗阻旋后及 Speed 试验可诱发结节间沟区疼痛，屈肘力量可维持。',
    'shoulder-instability': '肩外观无固定畸形。前方恐惧试验时，外展外旋诱发即将脱位感，给予肱骨头向后支持后恐惧感减轻。肩外侧三角肌区触觉可辨，三角肌可主动收缩。',
    'scapular-winging': '静息时肩胛骨内侧缘轻度突出。双上肢前举及推墙时，患侧肩胛骨内侧缘及下角明显离开胸壁。抗阻前伸时前锯肌力量较健侧减弱，抬臂伴耸肩代偿。',
    'humeral-shaft': '上臂中段肿胀及成角，皮肤完整，肱骨干局部压痛。伸腕与掌指关节伸展较健侧减弱，第一指蹼背侧感觉减退，掌侧示、小指指腹触觉可辨。桡动脉搏动可触及，手指色泽及皮温正常。',
    'elbow-dislocation': '复位前肘关节后方明显隆起，肘呈屈曲位，肘前皮肤紧张。桡动脉搏动可触及，指端皮温正常，可做拇示指指尖对捏及手指外展，手背第一指蹼感觉可辨。',
    'supracondylar': '肘部肿胀，肘前可见瘀斑，皮肤完整。能按指令伸腕、伸指并做拇示指指尖对捏，手指触觉可辨。桡动脉搏动可触及，手指呈粉红色、温暖，毛细血管再充盈约2秒。',
    'elbow-fracture': '肘周明显肿胀及瘀斑，肱骨远端局灶压痛。因骨折疼痛，暂缓肘关节活动度和稳定性检查。示指掌侧、小指掌侧及第一指蹼背侧感觉可辨，手指可主动外展及屈伸，桡动脉搏动可触及。',
    'radial-head': '肘外侧轻度肿胀，桡骨头区局灶压痛。前臂轻柔旋转时肘外侧痛，旋后受限。前臂骨间膜区、腕部远端桡尺关节未触及明显压痛。桡动脉搏动可触及。',
    'olecranon': '肘后局部肿胀，鹰嘴骨性压痛明显，表面皮肤完整。主动伸肘因疼痛不能完成。小指指腹触觉可辨，手指末端温暖，桡动脉搏动可触及。',
    'forearm-shaft': '前臂肿胀和成角，尺桡骨干局部压痛，皮肤紧张，暂缓前臂旋转检查。肘周及远端桡尺关节分别触诊，腕部未见明显畸形。手指主动屈伸和指端感觉可评估，桡动脉搏动可触及，指端温暖。',
    'lateral-epicondylitis': '肱骨外上髁及伸肌总腱起点压痛，握持及抗阻伸腕复现原有肘外侧疼痛。肘关节屈伸及前臂旋转基本保留，肘部未见明显红肿。',
    'medial-epicondylitis': '肱骨内上髁前下方、屈肌总腱起点压痛。抗阻屈腕和旋前诱发局部疼痛。肘管 Tinel 征阴性，小指指腹触觉及示指外展力量与健侧相近。',
    'cubital-tunnel': '肘管区轻叩诱发环指尺侧及小指麻刺，持续屈肘可复现相同症状。小指掌侧感觉较健侧减退，示指外展力量减弱，小鱼际未见明显萎缩。',
    'olecranon-bursa': '鹰嘴后方可见局限隆起，触有波动，表面轻度温热，局部压痛。肘关节主动屈伸基本保留，深屈肘时肘后包块处疼痛。',
    'distal-biceps-triceps': '肘前瘀斑，肱二头肌肌腹较健侧近端隆起，远端肌腱区压痛。屈肘、前臂旋后位 Hook 试验不能从外侧勾及远端肱二头肌腱。主动屈肘和旋后力量下降，主动伸肘可完成。',
    'distal-radius-detail': '腕部肿胀，远端桡骨背侧隆起，桡骨远端压痛明显，皮肤完整。示指掌侧、小指掌侧和第一指蹼背侧触觉可辨。可轻度主动屈伸各指及拇指掌侧外展，桡动脉搏动可触及，指端温暖。',
    'scaphoid': '腕桡侧轻度肿胀，解剖鼻烟窝及舟骨结节处有局限性骨性压痛。腕背伸因疼痛受限。手指可主动屈伸，指端温暖，毛细血管再充盈约2秒。',
    'metacarpal-phalangeal': '环指近节指骨区肿胀，局部骨性压痛，皮肤及甲床完整。轻屈指时环指向邻指偏转。伤指桡、尺侧指腹触觉可辨，指端温暖，毛细血管再充盈约2秒。',
    'open-finger': '示指近节掌桡侧见裂口，创缘不规则，可见少量活动性渗血。示指桡侧指腹触觉减退，尺侧触觉可辨。伤指主动屈曲因疼痛受限，指端呈粉红色，毛细血管再充盈约2秒。',
    'flexor-tendon': '环指中节掌侧见伤口，静息屈指弧度较邻指浅。固定近侧指间关节后，远侧指间关节不能主动屈曲。近侧指间关节仍可主动屈曲。伤指桡、尺侧指腹感觉可辨，指端灌注良好。',
    'extensor-tendon': '中指远侧指间关节背侧肿胀、压痛，呈屈曲位，不能主动伸直。轻柔被动伸展可矫正至中立位。近侧指间关节及掌指关节可主动伸展，指端灌注良好。',
    'thumb-ucl': '拇指掌指关节尺侧肿胀、压痛。轻柔外翻应力检查较健侧松弛，终点感仍可触及。指端皮温及皮色正常，拇指指腹触觉可辨。',
    'carpal-tunnel': '拇、示、中指掌侧指腹触觉减退，小指掌侧触觉保留。腕管 Tinel 征及 Phalen 试验可复现示、中指麻刺。拇指掌侧外展力量轻度减弱，大鱼际无明显萎缩。',
    'de-quervain': '桡骨茎突附近轻度肿胀，第一伸肌腱室走行压痛。拇指主动外展时腕桡侧痛，Finkelstein 试验复现该处疼痛。解剖鼻烟窝未触及明确骨性压痛。',
    'trigger-finger': '环指掌指关节掌侧 A1 滑车区压痛，可触及随屈伸移动的结节。主动由屈曲位伸直时出现弹响，偶需对侧手辅助解锁，解锁后近侧指间关节可被动伸直。',
    'tfcc-druj': '腕尺侧轻度肿胀，尺骨茎突旁凹陷区压痛。前臂旋后及腕尺偏可诱发局部疼痛。远端桡尺关节轻柔前后向检查时，两侧终点感相近。',
    'thumb-cmc': '拇指基底关节背桡侧压痛，虎口展开及对掌幅度较健侧减小。轻柔轴向研磨可复现拇指基底疼痛，捏持时因痛用力不足。',
    'flexor-sheath-infection': '中指梭形肿胀，静息呈轻度屈曲位，掌侧沿屈肌腱鞘压痛。轻柔被动伸指时疼痛明显加重，指端皮色尚红润，毛细血管再充盈约2秒。',
    'hip-fracture-detail': '患肢呈外旋及轻度短缩，髋周及腹股沟压痛，主动抬腿因疼痛不能完成。卧位查体，暂缓髋部应力与负重检查。足背及胫后动脉搏动可触及，踝趾可主动背伸及跖屈，足背和足底感觉可辨。',
    'hip-dislocation': '复位前患肢呈屈髋、内收及内旋位，较健侧短缩，髋部疼痛明显，暂缓被动活动。足背及足底触觉可辨，踝背伸、拇趾背伸和踝跖屈可完成，足背动脉搏动可触及，足趾温暖。',
    'pelvis-acetabulum': '髋周及臀部可见瘀斑，腹股沟深部压痛，患肢主动抬起因疼痛受限。可见会阴皮肤完整，未做骨盆挤压试验。足背及足底感觉可辨，踝趾可主动活动，足背动脉搏动可触及。',
    'femur-shaft': '大腿中段肿胀、成角并缩短，皮肤完整，股骨干局灶压痛。制动位观察足趾可主动屈伸，足背和足底触觉可辨。足背及胫后动脉搏动可触及，足趾温暖。',
    'hip-osteoarthritis': '步行呈轻度痛性跛行，活动时疼痛定位于腹股沟。髋屈曲及内旋较健侧受限，内旋终末诱发腹股沟痛。FABER 试验可诱发同一区域疼痛，髋周皮肤无明显红肿。',
    'hip-impingement': '髋部静息外观未见畸形。屈髋及内旋终末出现腹股沟深部痛，FADIR 试验复现原有症状。FABER 试验时髋前方有牵扯感，活动中未触及明确弹响。',
    'greater-trochanter': '大转子外侧有明确局灶压痛。抗阻髋外展复现髋外侧疼痛，力量较健侧稍弱。患侧单腿站立时对侧骨盆轻度下沉，伴躯干向患侧偏移。',
    'hamstring': '臀下至大腿后侧近端可见瘀斑，坐骨结节下方压痛明显。轻度抗阻屈膝时患侧力量较弱并诱发同部位疼痛。足部触觉未见明显变化。',
    'hip-flexor-contracture': '仰卧位稳定骨盆，屈曲健侧髋后患侧大腿离开床面，放松后仍不能贴床。被动伸髋至终末可见骨盆前倾代偿，患侧髋伸展较健侧受限。',
    'hip-length-gait': '步行时患侧支撑期缩短，躯干向患侧偏移。仰卧位按髂前上棘至内踝比较，患侧略短。患侧单腿站立时对侧骨盆下沉，侧卧位髋外展抗阻力量较健侧减弱。',
    'knee-oa': '站立位呈轻度膝内翻，步行患侧支撑期缩短。内侧关节线压痛，屈伸伴摩擦感，屈曲终末疼痛。主动及被动伸直均轻度受限，膝周未见明显皮温升高。',
    'knee-effusion': '膝周弥漫肿胀，髌上囊饱满，浮髌试验阳性。关节周围皮温增高，主动屈曲受限，轻柔被动屈伸也诱发疼痛。局部皮肤完整。',
    'acl': '膝关节轻度积液，屈膝终末受限。Lachman 试验较健侧前移增加、终点偏软，前抽屉试验阳性。因肿胀和肌卫，轴移试验暂缓。',
    'pcl': '膝关节轻度肿胀。屈膝位可见胫骨后坠，后抽屉检查后移较健侧增加。股四头肌主动收缩可见胫骨由后坠位前移。足背及胫后动脉搏动可触及。',
    'knee-collateral': '膝内侧副韧带走行压痛，屈膝约30°外翻应力检查时内侧间隙较健侧增宽，伸膝位仍有终点感。外侧副韧带区无明显压痛，踝背伸及拇趾背伸可完成。',
    'meniscus': '膝内侧关节线局灶压痛，轻度积液。屈曲旋转时可诱发内侧痛。McMurray 试验复现内侧关节线疼痛并可触及弹响，主动伸直末端受限。',
    'patellofemoral': '髌骨内侧缘及内侧支持带压痛，膝关节少量积液。缓慢伸膝时髌骨终末轻度外移，轻推髌骨向外可引起不稳恐惧感。直腿抬高可完成。',
    'extensor-mechanism': '膝前明显肿胀、瘀斑，髌下肌腱走行可触及局限凹陷。不能维持主动伸膝及直腿抬高，暂缓抗阻检查。足背动脉搏动可触及，足趾温暖。',
    'plateau-detail': '膝关节及小腿近端肿胀，局部皮肤完整，未见张力性水疱。胫骨平台外侧压痛明显，膝关节屈伸因疼痛受限，应力试验暂缓。小腿各骨筋膜室张力未见明显增高，被动牵伸踝趾未诱发明显疼痛。踝及拇趾可主动背伸，第一趾蹼、足背及足底感觉可辨。足背、胫后动脉搏动可触及，足趾温暖，毛细血管再充盈约2秒。',
    'distal-femur': '大腿远端及膝周肿胀、瘀斑，股骨远端有局灶压痛。皮肤完整，膝关节活动度暂缓评估。足背及胫后动脉搏动可触及，足趾温暖，踝与拇趾可主动背伸，足背及足底感觉可辨。',
    'knee-dislocation': '复位后膝关节对位外形改善，膝周仍明显肿胀，腘窝可见瘀斑。足背及胫后动脉搏动可触及，足趾温暖，第一趾蹼感觉较健侧减退，踝及拇趾背伸力量减弱。暂缓韧带应力检查。',
    'baker': '腘窝内侧可触及边界尚清的包块，质韧、有轻压痛，无可触及搏动，伸膝时较显，屈膝时变软。小腿未见明显肿胀，足背动脉搏动可触及。',
    'knee-overuse': '髌骨下极至髌腱近端局灶压痛，下蹲与起立时复现膝前痛。关节线无明显压痛，膝屈伸活动范围基本保留，关节未见明显积液。',
    'tibial-shaft': '小腿中段肿胀、成角，胫骨干局灶压痛，皮肤完整。小腿各骨筋膜室尚软，轻柔被动牵伸足趾未诱发明显疼痛。踝及趾可主动屈伸，第一趾蹼与足底感觉可辨，足背及胫后动脉搏动可触及。',
    'ankle-fracture-detail': '踝周肿胀明显，内、外踝骨性压痛，皮肤未见破损及张力性水疱。近端腓骨未触及明确压痛。踝关节活动和应力试验暂缓。足趾可主动活动，足背、胫后动脉搏动可触及，足趾色泽及皮温正常。',
    'maisonneuve': '内踝周围及下胫腓联合前方压痛，沿腓骨查至近端，腓骨小头下方有骨性压痛。因疑骨折，暂缓挤压与外旋应力试验。足趾可主动屈伸，第一趾蹼感觉可辨，足背动脉搏动可触及。',
    'lateral-ankle-sprain': '外踝前下方肿胀及压痛，以距腓前韧带区为著，外踝后缘、第五跖骨基底及近端腓骨未触及明显骨性压痛。轻柔踝前抽屉试验较健侧松弛，仍可触及终点。足背动脉搏动可触及。',
    'medial-ankle': '内踝下方软组织肿胀，三角韧带区压痛，内踝后缘无明显局灶骨性压痛。下胫腓联合及腓骨近端无明确压痛，负重时踝内侧痛。足趾温暖，足背及胫后动脉搏动可触及。',
    'achilles': '跟腱走行区肿胀，止点近端可触及局限凹陷。俯卧足悬空时患足自然跖屈角度较健侧小，挤压小腿肌腹未见相应足跖屈，Thompson 试验阳性。足背动脉搏动可触及。',
    'achilles-tendinopathy': '跟腱止点近端可触及梭形增厚及压痛，无可触及连续性缺损。可完成单足提踵，幅度较健侧小并诱发跟腱局部痛。踝背伸终末有后侧牵扯感。',
    'calcaneus': '后足增宽、肿胀，足跟外侧及足底可见瘀斑，跟骨局灶压痛。足跟后方皮肤完整，未见发白或局部骨突顶压。足趾可主动屈伸，足背及胫后动脉搏动可触及，足趾温暖。',
    'talus': '踝及后足肿胀，距骨颈区压痛，皮肤紧张，暂缓应力和负重检查。足背及足底触觉可辨，足趾可主动屈伸，足背与胫后动脉搏动可触及。',
    'lisfranc': '中足背侧肿胀，足底中部可见瘀斑，第一、第二跖跗关节间隙局灶压痛。伤后负重困难，本次未行应力及负重试验。足背动脉搏动可触及，足趾皮温正常。',
    'metatarsals-toes': '第二趾近节局部肿胀、瘀斑，近节趾骨骨性压痛，无明显旋转偏斜。趾甲及周围皮肤完整，伤趾感觉可辨，主动屈伸因疼痛受限，趾端再充盈约2秒。',
    'hallux-valgus': '站立位拇趾向外偏斜，第一跖趾关节内侧骨性隆起伴压痛，可见局部受压发红。第一跖趾关节主动背伸较健侧减小，被动背伸终末有痛，相邻第二趾处见受压胼胝。',
    'plantar-fascia': '跟骨内侧结节及足底筋膜近端压痛，被动背伸拇趾复现足跟内侧足底疼痛，跟腱止点未见明显压痛。踝背伸在伸膝位较屈膝位受限。',
    'flatfoot': '站立时内侧纵弓降低、后足外翻，非负重时足弓部分恢复。内踝后方胫后肌腱走行压痛。患侧单足提踵幅度小，后足内翻不明显，抗阻内翻力量较健侧减弱。',
    'ankle-stiffness': '稳定后足测量，伸膝位踝背伸约0°，屈膝位约10°。伸膝位背伸终末可见小腿后侧牵紧，前足可见轻度背伸代偿。踝跖屈肌力可抗阻。',
    'tarsal-tunnel': '内踝后方轻叩可诱发麻刺向足底内侧放散，足底内侧感觉较健侧减退，足跟触觉可辨。踝跖屈及屈趾可完成，足背及胫后动脉搏动可触及。',
    'open-upper': '前臂远端见开放创口，创缘不规则，可见少量渗血，创面内可直接观察到深部软组织。示、小指指腹及第一指蹼背侧感觉可辨，手指可主动屈伸。桡动脉搏动可触及，指端温暖。',
    'open-lower': '小腿中段前内侧见开放创口，创缘不规则，局部渗血，可直接见深部组织。远端足趾温暖，足背及胫后动脉搏动可触及，第一趾蹼和足底感觉可辨，踝及拇趾可主动背伸。',
    'compartment-upper': '与前次查体相比，前臂疼痛加重，镇痛后仍明显。前臂掌侧骨筋膜室张力增高，被动伸指诱发明显疼痛，示指指腹触觉较前减退。桡动脉搏动仍可触及，指端皮温尚可。',
    'compartment-lower': '小腿疼痛较前明显加重，镇痛后仍未缓解。小腿前方肌群张力增高，轻柔被动牵伸时疼痛明显，第一趾蹼背侧感觉较前减退。足背动脉搏动仍可触及。',
    'vascular-upper': '远端手部较健侧苍白、皮温低，指端毛细血管再充盈延迟。桡、尺动脉搏动未触及，示指和小指指腹触觉减退，手指仍有轻度主动屈伸。',
    'vascular-lower': '足部较健侧苍白、皮温低，足趾毛细血管再充盈延迟。足背、胫后动脉搏动未触及，第一趾蹼及足底触觉减退，踝主动背伸较健侧减弱。',
    'postop-tka': '膝周轻度肿胀，切口对合，敷料干燥。主动膝关节活动范围约5°至85°，被动约0°至95°，终末屈曲疼痛。直腿抬高可完成，主动伸膝滞后约5°。扶助行器在监督下步行，足背动脉搏动可触及，踝趾主动活动及足部感觉可评估。',
    'postop-tha': '髋部切口对合，敷料干燥，髋周轻度肿胀。患肢体位自然，可在协助下完成床边转移，使用助行器短距离步行。足背及胫后动脉搏动可触及，足背、足底感觉可辨，踝及拇趾可主动背伸。',
    'postop-fixation-upper': '切口敷料干燥，外固定贴合，暴露皮缘无明显压痕。手指轻度肿胀，能在允许范围内主动屈伸。桡动脉搏动可触及，指端皮温及色泽正常，示指、小指指腹及第一指蹼背侧触觉可辨。',
    'postop-fixation-lower': '切口敷料干燥，外固定可见边缘无明显皮肤受压。足趾轻度肿胀，趾端温暖，毛细血管再充盈约2秒。第一趾蹼和足底暴露区感觉可辨，踝活动因制动暂缓，足趾可主动屈伸。',
    'wound-review': '切口中段可见少量浑浊渗液，局部皮缘分离，周边红斑、皮温升高及压痛。红斑主要位于切口周围，轻柔触诊未触及明确波动。关节轻度活动时切口周边疼痛加重。',
    'postop-leg-swelling': '患侧小腿较健侧肿胀，同一水平测得患侧周径较健侧增加约2厘米。胫前有轻度凹陷性水肿，小腿深部触诊压痛，足趾皮色尚红润，皮温正常，足背及胫后动脉搏动可触及。',
    'radial-palsy': '静息可见腕下垂。伸腕肌力2级，掌指关节伸展肌力1级，拇指伸展减弱。第一指蹼背侧触觉较健侧减退，主动屈指保留。',
    'median-palsy': '拇指掌侧外展及对掌较健侧减弱，拇示指指尖对捏时拇指指间关节及示指远侧指间关节屈曲不足。示指掌侧指腹触觉较健侧减退，小指指腹触觉保留。',
    'ulnar-palsy': '小指掌侧及手背尺侧触觉较健侧减退，骨间肌沟较对侧加深。示指和小指外展力量减弱，拇示指夹纸时可见拇指指间关节代偿性屈曲。',
    'axillary-palsy': '肩外侧三角肌区触觉减退，三角肌主动收缩弱，抗重力外展不能充分完成。屈肘、伸肘、伸腕及手指外展可抗阻，手部触觉与对侧相近。',
    'foot-drop': '步行时患足抬高代偿，踝背伸及拇趾背伸肌力2级，外翻肌力3级，内翻及跖屈可抗阻。第一趾蹼及足背外侧触觉减退，足底触觉保留。',
    'tibial-palsy': '踝跖屈及主动屈趾较健侧减弱，踝背伸力量相近。足底触觉减退，足背触觉可辨。跟腱反射较健侧减弱，足背及胫后动脉搏动可触及。',
    'femoral-palsy': '坐位伸膝不能维持抗重力位，扶托下可伸膝，股四头肌力量下降。大腿前方及小腿内侧触觉减退，髌腱反射较健侧减弱，踝背伸可抗阻。',
    'sciatic-palsy': '踝背伸、拇趾背伸、外翻及跖屈力量下降，以背伸更明显。第一趾蹼和足底触觉减退，屈膝力量较健侧弱。足背及胫后动脉搏动可触及，足趾温暖。',
    'upper-mmt': '坐位检查。肩外展与外旋均为4级，外展时有轻度耸肩代偿。屈肘、伸肘、伸腕及屈腕均为5级，主动伸指、屈指、拇指掌侧外展及示指外展均可抗充分阻力。',
    'lower-mmt': '坐位及卧位分项检查。屈髋、髋外展和伸膝均为4级，屈膝及踝背伸、跖屈为5级，拇趾背伸为5级。伸膝时可完成全范围抗重力活动，抗阻时力量较健侧弱。',
    'scapular-fracture': '肩背部肿胀、瘀斑，肩胛骨体部有局灶压痛。抬臂因疼痛受限，胸壁无明显局灶压痛。肩外侧触觉可辨，桡动脉搏动可触及，腕与手指可主动屈伸。',
    'nursemaid': '患儿患肘轻度屈曲、前臂旋前位，平时自发使用患手明显减少。肘部未见明显肿胀、瘀斑或局灶骨性压痛，手指皮色红润、可见自发活动。',
    'lateral-condyle-child': '肘外侧肿胀，肱骨外髁有局灶骨性压痛，皮肤完整。患儿因痛不愿屈伸肘关节，观察手指可自发屈伸，指端色泽及皮温正常，桡动脉搏动可触及。',
    'wrist-dislocation': '腕部弥漫肿胀，掌侧饱满、压痛，伴拇、示、中指掌侧触觉减退。拇指掌侧外展因疼痛受限，手指末端温暖，桡动脉搏动可触及。暂缓腕关节活动度检查。',
    'radial-tunnel': '肱骨外上髁远端桡管区有深压痛，抗阻旋后可复现前臂近端外侧痛。腕背伸、掌指关节及拇指伸展均可抗阻，第一指蹼背侧触觉与健侧相近。',
    'femoral-neck': '腹股沟深部压痛，静息患肢未见明显短缩或外旋，主动抬腿因疼痛不能完成。伤后行走困难，本次暂缓负重及髋关节应力检查。足背动脉搏动可触及，踝趾主动活动及足部触觉保留。',
    'trochanteric-fracture': '髋外侧至大腿近端肿胀、瘀斑，大转子区骨性压痛明显，患肢呈外旋及短缩。卧位未行负重试验。足背及胫后动脉搏动可触及，足趾可主动屈伸。',
    'hip-flexor-adductor': '腹股沟内侧及耻骨旁内收肌附着区压痛。轻度抗阻内收复现同一部位疼痛，内收力量因疼痛较健侧减弱。髋关节被动屈曲较充分。',
    'patella-fracture': '髌前肿胀、瘀斑，髌骨中部局灶骨性压痛，可触局部间隙。因疼痛不能维持直腿抬高，暂缓抗阻伸膝。足背动脉搏动可触及，足趾温暖。',
    'patellar-quad-tendon': '膝上方肿胀，髌骨上缘近端可触及肌腱缺损，股四头肌收缩时不能维持主动伸膝，直腿抬高不能完成。暂缓抗阻及强行被动屈膝。',
    'patellar-support-postop': '手术切口对合，髌周肿胀，以髌骨内侧支持带区压痛明显。在获准的活动范围内，缓慢伸膝时可见髌骨向外偏移，主动伸膝终末不足。髌骨外推应力试验暂缓。',
    'tibial-pilon': '踝及小腿远端弥漫肿胀，胫骨远端内侧压痛，踝前可见张力性水疱，皮肤未见开放创口。小腿近端软组织张力尚可，足背及胫后动脉搏动可触及，第一趾蹼触觉可辨，足趾可主动屈伸。',
    'proximal-fibula': '腓骨头及颈部局灶骨性压痛，膝外侧轻度肿胀，内踝及下胫腓联合前方亦有压痛。第一趾蹼触觉可辨，拇趾背伸及足外翻可完成，足背动脉搏动可触及。',
    'fifth-metatarsal': '足外侧肿胀，第五跖骨基底有局灶骨性压痛，近端腓骨无明显压痛。伤后负重疼痛，第五趾触觉可辨，趾端色泽及皮温正常。',
    'toe-amputation': '第二趾残端切缘对合，敷料少量血性渗染，残端周围皮肤温暖，邻近足趾颜色红润、感觉可辨。足背及胫后动脉搏动可触及，邻趾末端毛细血管再充盈约2秒。',
    'high-arch-toe-deformity': '站立时足内侧纵弓高、跟骨轻度内翻，第二至第四趾呈爪形，部分可被动矫正。跖骨头下方可见胼胝，足底触觉可辨，踝背伸和足外翻力量较健侧稍弱。',
    'postop-hip-dislocation': '活动后突发髋部疼痛，患肢呈内收内旋位，较前短缩，不能主动抬腿。暂缓髋关节活动和负重。足背、足底感觉可辨，踝及拇趾可主动背伸，足背动脉搏动可触及。',
    'postop-knee-stiffness': '膝周轻度肿胀，切口表面干燥，周围未见明显皮温升高。仰卧位量角测得主动活动度约10°至75°，被动约5°至85°，屈曲终末紧绷并伴痛。主动伸膝较被动终末少约5°。'
  };

  globalThis.HajimiOrthoExamScenarios = Object.freeze(scope.map(scenario => ({
    ...scenario, example: examples[scenario.id.slice('scenario-'.length)]
  })));
})();

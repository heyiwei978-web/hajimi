# 病种包编写说明

2026-12-06 · 负责人自行逐个创建病种包时使用，也可以交给 GPT 按本说明起草

病种包按「主要诊断＋术式」预先写好整套文书里**随病种变化**的内容：专科检查、诊断依据与鉴别、诊疗计划、手术指征、手术经过、术后各天查房、出院医嘱等。在书写台选侧别、选病种包、点「按病种包生成整套」，空白栏会一次填好，医生只改本例不一样的地方。

## 一、新建一个病种包要改的三个地方

1. 新建 `js/writer-packs-<科室>-<病种>.js`，例如 `js/writer-packs-guke-tka.js`，写法见第四节样例。
2. `writer.html` 底部加一行，放在 `writer-packs.js`、`writer-packs-common.js` 之后，`writer.js` 之前：
   `<script defer src="/writer-packs-guke-tka.js?v=1"></script>`
3. `scripts/public-assets.mjs` 的 `PUBLIC_SCRIPTS` 和 `DIRECTORY_SCRIPTS` 两处都加上文件名。

然后运行 `npm test`：`test/writer-packs.test.js` 会自动检查每个病种包的格式，以及页面有没有加载它。开 PR 时改动类型写「医学内容」，需负责人审核；审核后 `ready: true`、`source.review` 写明审核人和日期，再合并上线。

## 二、模板语法

| 写法 | 效果 | 例 |
| --- | --- | --- |
| `{{甲\|乙\|丙}}` | 可点选的选项。**第一个是默认值**，填这个病最典型的所见。默认未改动时显示为黄色，确认整份前会提醒 | `{{轻度\|中度\|重度}}肿胀` |
| `{{\|甲}}` | 第一个选项为空，表示默认不写，需要时点选「甲」 | `{{\|伴髌骨置换。}}` |
| `{{#名称:甲\|乙}}` | 有名称的选项。同名选项在入院至出院的各份文书里同步（术后第 N 天病程除外），例如病程、麻醉方式、假体类型只需选一次。同名选项的可选值应一致 | `{{#麻醉方式:腰硬联合麻醉\|全身麻醉}}` |
| `{{?标签}}` | 必须按本例填写的空（数值、型号、时间等）。没填时显示【待填写：标签】，不能核对和复制 | `主动活动度约{{?主动活动度}}` |
| `{side}` | 病例主体侧别：左 / 右 / 双 | `{side}膝` |
| `{diagnosis}` | 病例主体主要诊断 | `初步诊断：{diagnosis}` |
| `{treatment}` | 病例主体术式 | `拟行{treatment}` |
| `{plannedDate}` `{surgeryDate}` `{admitDate}` `{dischargeDate}` | 病例主体里的拟手术日期、手术日期（取手术开始时间）、入院日期、出院日期，显示为「X月X日」 | `拟于{plannedDate}行{treatment}` |
| `{surgeryStart}` `{surgeryEnd}` | 手术开始、结束时刻，显示为「HH:mm」 | `手术于{surgeryStart}开始` |
| `{secondTreatment}` | 同一次住院第二次手术的术式（见第三节「第二次手术」） | `行{secondTreatment}` |
| `{secondPlannedDate}` `{secondSurgeryDate}` | 第二次手术的拟手术日期、手术日期（取第二次手术开始时间），显示为「X月X日」 | `拟于{secondPlannedDate}行{secondTreatment}` |
| `{secondSurgeryStart}` `{secondSurgeryEnd}` | 第二次手术开始、结束时刻，显示为「HH:mm」 | `手术于{secondSurgeryStart}开始` |

**同名的空只填一次**：首次病程、查房、术前讨论、术前小结、手术记录、术后首程、出院记录里标签相同的 `{{?标签}}` 共用一个值，在任何一处填写，其他各处同步。术后第 N 天病程里的空每天分开填。所以同一件事请用同一个标签（例如都写 `{{?出血量}}`），每天不同的事放在 `postday-N` 里。

`diagnosis` 和 `treatment.name` 字段本身也可以用 `{side}`，生成时会填进病例主体；之后改侧别，仍是病种包生成的诊断和术式会跟着改。

## 三、能写哪些文书和栏目

文书键用下表；术后第 N 天病程写成 `postday-1`、`postday-2`、`postday-3` 等，生成时会自动装上对应的术后病程。栏目 id 与配件相同，见 [writer-module-authoring.md](writer-module-authoring.md) 第四节。

| 文书键 | 常用栏目 |
| --- | --- |
| `first` | `complaint` 主诉、`hpi` 现病史、`disease` 病种、`specialty` 专科检查、`aux` 辅助检查、`tcmDiagnosis` 中医初步诊断、`diagnosis` 西医初步诊断、`tcmBasis` 中医诊断依据、`basis` 西医诊断依据、`tcmDifferential` 中医鉴别诊断、`differential` 西医鉴别诊断、`plan` 诊疗计划 |
| `attending` | `record` 查房记录（一个框） |
| `discussion` | `opinion` 讨论内容（院内格子提示为讨论意见）、`name` 手术名称 |
| `preop` | `preDiagnosis` 术前诊断、`indication` 手术指征、`contraindication` 手术禁忌、`operation` 手术方式、`anesthesia` 拟施麻醉方式、`prep` 注意事项 |
| `operation` | `preDiagnosis`、`intraDiagnosis`、`name`、`anesthesia`、`process` 手术经过 |
| `postop` | `brief`、`management`、`watch` |
| `postday-N` | `record` 住院病程（一个框） |
| `discharge` | `course` 诊疗经过、`status` 出院情况、`orders` 出院医嘱 |

栏目按院内真实空白文书一格一栏（负责人 2026-12-14，[record-writer-hospital-real-20261214.md](record-writer-hospital-real-20261214.md)）：入院记录由院内按首次病程记录生成，书写台不再单列；术前小结的病历摘要、出院记录的入院情况和入院、出院诊断由院内自动带入，病种包不写。嵌在院内固定文字里的格子要能直接接上前后文：
- `first.complaint` 写在院内「以“…”为主诉」的引号里，一句话，不带引号和句末标点；
- `first.hpi` 院内其后接「，今为求进一步诊治，以{病种}收入我科。发病以来，神志清晰……」，结尾不再写收入院和一般情况；
- `first.disease` 写在「以…收入我科」中间；
- `discussion.name` 写 `{treatment}`，与术前小结的手术方式、手术记录的手术名称一致。

主治医师首次查房记录和术后第 N 天病程在院内各是一个框（负责人 2026-12-13），只写 `record` 一栏：原来分栏写的内容按「病情及体征 → 诊断意见 → 诊疗意见」或「病情变化 → 查体及检查所见 → 分析与评估 → 处理及计划」的顺序逐行写在一栏里，不加小标题。

体温、脉率、呼吸、血压、心率在院内首次病程记录里直接填数值，病种包不写。非手术病种包（`treatment.kind: 'medical'`）不能写手术文书和 `postday-N`。

**第二次手术**（同一次住院的分期手术，例如先外固定、肿胀消退后再内固定）：第二次手术的文书键在类型后加 2——`discussion2`、`preop2`、`operation2`、`postop2`，其后的术后病程写成 `postday2-1`、`postday2-2`、`postday2-3`；栏目与第一次手术的同类文书相同。写了这些文书的病种包须在 `treatment.second` 写第二次手术的术式模板（可用 `{side}`），生成时填进病例主体的「第二次手术术式」；没写第二次手术文书的病种包不要写 `treatment.second`。书写台里第二次手术的文书排在出院记录之前，标题加「（第二次手术）」，时限按病例主体里第二次手术的拟手术、开始、结束时间计算。

有名称的选项和同名的空在两次手术之间也同步。两次手术不同的值（例如两次的麻醉方式、体位、出血量）请用不同的名称或标签，例如 `{{#一期麻醉方式:…}}` 和 `{{#二期麻醉方式:…}}`、`{{?一期出血量}}` 和 `{{?二期出血量}}`。

## 四、样例

```js
/* 书写台病种包：<病种> · <术式>。医学内容，需负责人审核。 */
(() => {
  'use strict';
  const errors = globalThis.HajimiWriterPacks.register([{
    id: 'pack-guke-example',
    title: '某病 · 某术式',
    diagnosis: '{side}某病',
    treatment: {kind: 'surgery', name: '{side}某术式'},
    docs: {
      first: {
        specialty: '{side}某部位{{轻度|中度|重度}}肿胀，压痛{{阳性|阴性}}，主动活动度约{{?主动活动度}}。',
        plan: '1. 完善术前检查。\n2. 拟行{treatment}。'
      },
      'postday-1': {record: '切口敷料{{干燥|少量渗血}}，患肢末梢血运{{良好|欠佳}}。'}
    },
    ready: false,
    source: {author: '起草人；参考来源', review: '待负责人医学审核'}
  }]);
  if (errors.length) console.error('病种包格式有误：', errors);
})();
```

## 五、负责人对内容的要求（2026-12-06）

- **除左右侧外全部预设**：医生只选侧别。病程、活动度、出血量、检验结果等写成选项，第一个选项填该病种最典型的情况，不用 `{{?标签}}` 留空。黄色默认选项在确认整份时会统一提醒一次。
- 查体、术式步骤和术语以专业来源为准：AO Surgery Reference、StatPearls（NCBI Bookshelf）、AAOS、中华医学会骨科学分会等指南共识及期刊；来源写在 `source.author` 和 PR 描述里。
- **不写不确定的内容**（负责人 2026-12-06 补充）：以典型病例为基础，所有文字写成已确定的事实或计划，包括各个可选项。不写「必要时」「如有…需…」「待…进一步排除/评估」「视情况」「暂不支持」「争取」「尽早」「X～Y周」这类写法：
  - 鉴别诊断直接写结论和依据（如「血沉及C反应蛋白正常，不支持」）；
  - 计划写明具体做法和时间（如「Caprini评分为高危，予足底静脉泵机械预防，术后加用低分子肝素药物预防」「计划入院后{{#手术时机:第5天|…}}行…」），同一时间在各文书用同名选项保持一致；
  - 出院医嘱写确定的时间表（「术后14天门诊拆线」「术后6周开始部分负重，术后12周完全负重」），返院指征写成「已向患者及家属交代返院指征：…」。
  - `test/writer-packs.test.js` 会检查所有病种包（含可选项）里有没有这类写法。
- 主体时间（`{plannedDate}` 等）可选用，但会在时间未填时出现【待填写】，预设型病种包里尽量用选项代替。
- **只写与主诊断有关的内容**（负责人 2026-12-12）：病种包是为了写得快，不是写一份完整病历。主诊断相关的内容写全，旁支不写：
  - 主诉写在 `first.complaint`，用一个常量（如 `COMPLAINT`）；关联包改了这句时，用到它的各栏一并改。
  - 不写既往合并症（高血压、糖尿病、冠心病等）的选项，也不写随之而来的糖尿病饮食、低盐低脂饮食、内科（心内科）评估、「空腹血糖略高」等；饮食写「普通饮食」。
  - 与主诊断直接相关的既往情况照写在现病史、诊断依据等栏里，例如膝骨关节炎既往保守治疗效果不佳、股骨头坏死的饮酒或激素史、非典型股骨骨折的骨质疏松症病史及抗骨质疏松药物史。
  - `test/writer-packs.test.js` 会检查这几条。
- **中医各格和术前讨论意见用共用内容**（负责人 2026-12-14）：院内首次病程记录有中医初步诊断、中医诊断依据、中医鉴别诊断，诊疗计划最后一条是中医治疗措施；术前讨论记录有讨论意见。这些按病种类别写在 `js/writer-packs-common.js`（`globalThis.HajimiWriterPackCommon`），病种包按类别引用，改一处全部跟着变：
  - 文件开头取 `const COMMON = globalThis.HajimiWriterPackCommon;`、`const TCM = COMMON.tcm.<类别>;`。类别：`fracture` 骨折、`dislocation` 关节脱位、`instability` 复发性肩关节脱位、`spine` 颈椎脱位伴脊髓损伤、`tendon` 肌腱断裂、`kneeOa` 膝骨关节炎、`hipOa` 髋关节骨关节炎、`onfh` 股骨头坏死。
  - `first` 写 `tcmDiagnosis: TCM.diagnosis`、`tcmBasis: TCM.basis`、`tcmDifferential: TCM.differential`；诊疗计划写成 `plan: COMMON.withTcm('1. …\n2. …', TCM)`，中医治疗措施自动排在最后一条并接上序号。
  - `discussion` 写 `name: '{treatment}'`、`opinion: COMMON.opinion.<类别>`。类别：`fixation` 骨折复位固定、`jointFixation` 关节脱位复位固定、`arthroplasty` 关节置换、`softTissue` 韧带肌腱修复重建、`spine` 颈椎前路、`reduction` 闭合复位。讨论意见后院内接「患者诊断明确……根据讨论意见拟实施{手术名称}」，讨论意见不重复这句结论。
  - 关联包病种类别不同时，用 `variant` 把整句换成另一类别的共用内容（例如单纯韧带型 Lisfranc 损伤换成 `dislocation`、桡骨头置换换成 `arthroplasty`）。
  - 中医方药只写方名，不写药味和剂量。
- **术前小结的手术禁忌和注意事项分两格**（负责人 2026-12-14）：`preop.contraindication` 写术前检查、麻醉评估、软组织条件等结论，以「，无手术禁忌。」结尾；`preop.prep` 第一行写已完成的准备和已沟通的风险，第二行写术中注意事项，不再写「注意事项：」栏名。
- **现病史接院内固定文字**（负责人 2026-12-14）：`first.hpi` 院内其后接「，今为求进一步诊治，以…收入我科。发病以来，神志清晰，精神一般，睡眠良好，饮食正常，大小便正常。」，所以不写收入院、转入我院和一般情况，结尾不加标点。留置导尿等与主诊断有关的情况照写。
- 以上几条和整套生成后首次病程记录、术前讨论记录、术前小结没有待补的格子，`test/writer-packs.test.js` 会检查。
- **辅助检查一个格子**（负责人 2026-12-14）：院内首次病程记录只有一个辅助检查格子，`first.aux` 先写化验 `LAB_TESTS`（`{{#入院检验:…}}`），再写影像，心电图 `ECG` 放最后，连成一段、不换行。心电图结论随病例不同时写成有名称的选项 `{{#心电图:…}}`，各文书同步。`test/writer-packs.test.js` 会检查。

## 六、关联病种包（基础包＋伴并发症）

创伤病种包按「一个基础包＋若干伴并发症的关联包」组织，例如「胫骨平台骨折」与「胫骨平台骨折伴腓总神经损伤」。两者是独立的病种包，各自生成完整的整套文书；关联包只写和基础包不同的栏：

```js
globalThis.HajimiWriterPacks.register([{
  id: 'pack-guke-tibial-plateau-peroneal',
  extends: 'pack-guke-tibial-plateau',      // 基础包，须先登记（文件放在基础包之后加载）
  title: '胫骨平台骨折伴腓总神经损伤',
  diagnosis: '{side}胫骨平台骨折伴{side}腓总神经损伤',
  docs: {
    first: {specialty: '……足背伸及伸趾{{无力|不能}}，小腿外侧及足背感觉{{减退|消失}}……', differential: null},  // 写 null 表示去掉基础包的这一栏
    discharge: {orders: '……神经功能随访……'}
  },
  ready: false, source: {author: '…', review: '待负责人医学审核'}
}]);
```

未写的字段（术式、其余各栏）沿用基础包。书写台的病种包列表里，关联包排在基础包下面；选中任一个时，下方会列出与它关联的病种包，点一下即可切换。

关联包和基础包大段相同、只改个别说法时，用 `HajimiWriterPacks.variant(docs, 替换清单, problems)` 生成关联包的 `docs`：它在基础包文书的副本上按顺序替换文字，只返回改动过的栏。替换清单每项为 `[文书, 栏, 原文, 新文]`，文书写 `'*'` 时在全部栏里替换；没有命中的一项记入 `problems`，登记时一并报错。要在别的文书上替换（例如由基础包改写第二次手术的文书），用 `HajimiWriterPacks.replaceText(文书, 替换清单, problems)`。不要在病种包文件里复制这两个函数，测试会检查。

## 七、内容底线

- 默认选项写**典型所见**；不写人名、床号、住院号、具体日期。
- 典型数值（活动度、出血量等）可以作为选项预设，但须是该术式常见范围内的值；药名剂量不写。
- 不写「已完成某检查 / 已签署某同意书」这类本例事实，除非写成需要医生确认的选项。
- 从站内教学病例改写时，保留按病种不变的描述，去掉示例事实。
- 技术检查通过不代表医学内容正确，以负责人审核为准。

# 病种包编写说明

2026-12-06 · 负责人自行逐个创建病种包时使用，也可以交给 GPT 按本说明起草

病种包按「主要诊断＋术式」预先写好整套文书里**随病种变化**的内容：专科检查、诊断依据与鉴别、诊疗计划、手术指征、手术经过、术后各天查房、出院医嘱等。在书写台选侧别、选病种包、点「按病种包生成整套」，空白栏会一次填好，医生只改本例不一样的地方。

## 一、新建一个病种包要改的三个地方

1. 新建 `js/writer-packs-<科室>-<病种>.js`，例如 `js/writer-packs-guke-tka.js`，写法见第四节样例。
2. `writer.html` 底部加一行，放在 `writer-packs.js` 之后、`writer.js` 之前：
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

**同名的空只填一次**：入院记录、首次病程、查房、术前小结、手术记录、术后首程、出院记录里标签相同的 `{{?标签}}` 共用一个值，在任何一处填写，其他各处同步。术后第 N 天病程里的空每天分开填。所以同一件事请用同一个标签（例如都写 `{{?出血量}}`），每天不同的事放在 `postday-N` 里。

`diagnosis` 和 `treatment.name` 字段本身也可以用 `{side}`，生成时会填进病例主体；之后改侧别，仍是病种包生成的诊断和术式会跟着改。

## 三、能写哪些文书和栏目

文书键用下表；术后第 N 天病程写成 `postday-1`、`postday-2`、`postday-3` 等，生成时会自动装上对应的术后病程。栏目 id 与配件相同，见 [writer-module-authoring.md](writer-module-authoring.md) 第四节。

| 文书键 | 常用栏目 |
| --- | --- |
| `admission` | `complaint` 主诉、`hpi` 现病史、`specialty` 专科情况、`labs` 实验室检查、`aux` 辅助检查、`diagnosis` 初步诊断 |
| `first` | `features`、`basis`、`differential`、`diagnosis`、`plan` |
| `attending` | `condition`、`opinion`、`plan` |
| `preop` | `summary`、`preDiagnosis`、`indication`、`operation`、`anesthesia`、`prep` |
| `operation` | `preDiagnosis`、`intraDiagnosis`、`name`、`anesthesia`、`process` |
| `postop` | `brief`、`management`、`watch` |
| `postday-N` | `change`、`exam`、`assessment`、`plan` |
| `discharge` | `admission`、`admitDiagnosis`、`course`、`status`、`dischargeDiagnosis`、`orders` |

既往史、个人史、婚育史、家族史和入院记录的系统查体与主诊断无关，病种包不写；按病种包生成的病例里，这几栏留空时书写台不显示、不计入进度（`writer-core.js` 的 `packOmit`，负责人 2026-12-12 要求病种包只为写得快）。入院记录的「体格检查 · 生命体征」院内引用护理入院评估，病种包也不写，同样留空时不显示（负责人 2026-12-13）。非手术病种包（`treatment.kind: 'medical'`）不能写手术文书和 `postday-N`。

**第二次手术**（同一次住院的分期手术，例如先外固定、肿胀消退后再内固定）：第二次手术的文书键在类型后加 2——`preop2`、`operation2`、`postop2`，其后的术后病程写成 `postday2-1`、`postday2-2`、`postday2-3`；栏目与第一次手术的同类文书相同。写了这些文书的病种包须在 `treatment.second` 写第二次手术的术式模板（可用 `{side}`），生成时填进病例主体的「第二次手术术式」；没写第二次手术文书的病种包不要写 `treatment.second`。书写台里第二次手术的文书排在出院记录之前，标题加「（第二次手术）」，时限按病例主体里第二次手术的拟手术、开始、结束时间计算。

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
      admission: {
        specialty: '{side}某部位{{轻度|中度|重度}}肿胀，压痛{{阳性|阴性}}，主动活动度约{{?主动活动度}}。'
      },
      first: {plan: '1. 完善术前检查。\n2. 拟行{treatment}。'},
      'postday-1': {exam: '切口敷料{{干燥|少量渗血}}，患肢末梢血运{{良好|欠佳}}。'}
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
  - 主诉写在 `admission.complaint`，照搬首次病程「病例特点」里「患者因“…”入院」引号内那句，两处用同一个常量（如 `COMPLAINT`）；关联包改了这句时，主诉一并改。
  - 不写既往合并症（高血压、糖尿病、冠心病等）的选项，也不写随之而来的糖尿病饮食、低盐低脂饮食、内科（心内科）评估、「空腹血糖略高」等；饮食写「普通饮食」。
  - 与主诊断直接相关的既往情况照写在现病史、病例特点等栏里，例如膝骨关节炎既往保守治疗效果不佳、股骨头坏死的饮酒或激素史、非典型股骨骨折的骨质疏松症病史及抗骨质疏松药物史。
  - `test/writer-packs.test.js` 会检查这几条。
- **入院检验分两栏写**（负责人 2026-12-13）：化验（血常规、凝血功能、肝肾功能、电解质等）写在 `admission.labs`「实验室检查」，影像和心电图写在 `admission.aux`「辅助检查」，心电图放在辅助检查最后一行。常量分成化验 `LAB_TESTS`（`{{#入院检验:…}}`）和心电图 `ECG`；病例特点、术前小结仍用 `LABS = LAB_TESTS + '，' + ECG` 合成一句。心电图结论随病例不同时写成有名称的选项 `{{#心电图:…}}`，各文书同步。`test/writer-packs.test.js` 会检查。

## 六、关联病种包（基础包＋伴并发症）

创伤病种包按「一个基础包＋若干伴并发症的关联包」组织，例如「胫骨平台骨折」与「胫骨平台骨折伴腓总神经损伤」。两者是独立的病种包，各自生成完整的整套文书；关联包只写和基础包不同的栏：

```js
globalThis.HajimiWriterPacks.register([{
  id: 'pack-guke-tibial-plateau-peroneal',
  extends: 'pack-guke-tibial-plateau',      // 基础包，须先登记（文件放在基础包之后加载）
  title: '胫骨平台骨折伴腓总神经损伤',
  diagnosis: '{side}胫骨平台骨折伴{side}腓总神经损伤',
  docs: {
    admission: {specialty: '……足背伸及伸趾{{无力|不能}}，小腿外侧及足背感觉{{减退|消失}}……'},
    discharge: {orders: '……神经功能随访……'},
    first: {differential: null}            // 写 null 表示去掉基础包的这一栏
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

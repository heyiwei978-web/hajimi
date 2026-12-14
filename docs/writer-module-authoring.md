# 书写台配件编写说明（给 GPT 及其他协作者）

2026-12-06 · 配合改版方案 [record-writer-modular-plan-20261206.md](record-writer-modular-plan-20261206.md) 第三节

书写台的「配件」是可以装进病历某个栏目（槽位）的内容模块，例如膝关节查体、诊疗计划。配件只描述**要填哪些项目、可选什么值、怎样拼成文字**，书写台负责界面、核对和复制。编写配件不需要改任何页面代码。

## 一、文件与流程

| 内容 | 文件 | 谁写 |
| --- | --- | --- |
| 配件规则（格式校验、生成文字） | `js/writer-modules.js` | Claude，已完成，一般不用改 |
| 骨科查体配件 | `js/writer-modules-ortho.js` | 框架由 Claude 搭好；**各部位内容由 GPT 补写** |
| 诊疗计划配件 | `js/writer-modules-plan.js` | 关节置换、创伤两套 |
| 格式自动检查 | `test/writer-modules.test.js` | 每个配件都会被检查，格式不对 CI 不通过 |

流程：GPT 在分支上补写 → `npm test` 通过 → 开 PR（改动类型写「医学内容」，需负责人医学审核）→ 负责人审核后把该配件的 `ready` 改为 `true`、`source.review` 写明审核人和日期 → 合并上线。`ready: false` 的配件在书写台显示「内容待补」，不能装。

## 二、配件说明书的字段

| 字段 | 必填 | 说明 |
| --- | --- | --- |
| `id` | 是 | 小写字母、数字、连字符，全库唯一，例如 `ortho-exam-shoulder` |
| `title` | 是 | 配件库里显示的名称 |
| `category` | 是 | `exam` 专科检查 / `plan` 诊疗计划 / `course` 病程 / `comorbidity` 合并症 / `other` |
| `treatment` | 否 | `any`（默认）/ `surgery` 只用于手术主体 / `medical` 只用于非手术主体 |
| `slots` | 是 | 可装的槽位，`{doc, slot}`，取值见第四节 |
| `side` | 否 | `true` 表示分左右侧填写；书写台按病例主体的侧别出表，双侧时左右各填一份 |
| `params` | 否 | 要填的项目，见下表 |
| `output` | 是 | 怎样拼成文字，见第三节 |
| `ready` | 是 | 内容写完并审核后才为 `true` |
| `source` | ready 时必填 | `{author, review}`，作者与审核状态 |

`params` 每一项：

| 字段 | 说明 |
| --- | --- |
| `id` | 英文字母开头，只含字母数字，配件内唯一 |
| `label` | 表单上显示的名称 |
| `type` | `text` 自由填写 / `choice` 单选 / `multi` 多选（用「、」相连）/ `number` 数字 |
| `choices` | `choice`、`multi` 必填，可选值列表 |
| `unit` | `number` 可选，生成时紧跟在数字后，例如 `°`、`mmHg` |

## 三、输出规则

`output` 字段：

| 字段 | 说明 |
| --- | --- |
| `lines` | 每行一条，用 `{参数id}` 引用参数；还可用 `{side}`（左/右）、`{diagnosis}`（主要诊断）、`{treatment}`（术式） |
| `prefix` | 段首，例如 `{side}肩关节`；分侧配件必须含 `{side}` |
| `joiner` | 行与行之间的连接符，默认 `；` |
| `end` | 结尾标点，例如 `。` |
| `numbered` | `true` 时每行编号「1. 2. 3.」并换行（适合诊疗计划） |

生成时：

- 一行里引用的参数**全部没填**，这一行整行省略；
- 只填了一部分，没填的位置变成 `【待填写：项目名】`，医生补完前不能核对和复制；
- 固定文字里也可以直接写 `【待填写：…】`，用来强制医生改成本例实际情况（诊疗计划常用）。

## 四、可用槽位

| 文书 `doc` | 槽位 `slot` |
| --- | --- |
| `first` 首次病程 | `complaint` 主诉、`hpi` 现病史、`disease` 病种、`specialty` 专科检查、`aux` 辅助检查、`tcmDiagnosis` 中医初步诊断、`diagnosis` 西医初步诊断、`tcmBasis` 中医诊断依据、`basis` 西医诊断依据、`tcmDifferential` 中医鉴别诊断、`differential` 西医鉴别诊断、`plan` 诊疗计划 |
| `attending` 主治首次查房 | `record` 查房记录（院内一个框，负责人 2026-12-13） |
| `discussion` 术前讨论 | `opinion` 讨论内容、`name` 手术名称 |
| `preop` 术前小结 | `preDiagnosis` 术前诊断、`indication` 手术指征、`contraindication` 手术禁忌、`operation` 手术方式、`anesthesia` 拟施麻醉方式、`prep` 注意事项 |
| `operation` 手术记录 | `preDiagnosis` 术前诊断、`intraDiagnosis` 术中诊断、`name` 手术名称、`anesthesia` 麻醉方式、`process` 手术经过 |
| `postop` 术后首次病程 | `surgery` 手术简要情况、`care` 术后观察及处理（院内是一段，两栏之间是院内生命体征格子，负责人 2026-12-14） |
| `daily` 日常病程 | `record` 住院病程（院内一个框，负责人 2026-12-13） |
| `discharge` 出院记录 | `course` 诊疗经过、`status` 出院情况、`orders` 出院医嘱 |

栏目按院内真实空白文书排列（[record-writer-hospital-real-20261214.md](record-writer-hospital-real-20261214.md)）；入院记录由院内按首次病程记录生成，书写台不再单列。院内自动带入的格子（术前小结病历摘要、出院记录入院情况及入院、出院诊断）和院内直接填写的数值、人员、时间不是槽位。

## 五、骨科查体：GPT 需要补写的内容

`js/writer-modules-ortho.js` 已用 `limbExam()` 搭好每个部位的配件。视诊、压痛、肌力、感觉、远端动脉搏动、毛细血管再充盈、皮温是各部位共用的，不用重写。**每个部位只需补两样：**

- `motions`：活动度项目，`{id, name}`，`id` 用英文（如 `Flex`），`name` 用中文（如 `前屈`）。生成「前屈 90°」。
- `tests`：特殊试验，`{id, name}`。可选值固定为阳性 / 阴性，生成「Neer 征阳性」。

需要时也可以给 `inspection` 传部位特有的视诊选项（默认：肿胀、瘀斑、畸形、皮肤破损、水疱）。

膝关节（`ortho-exam-knee`）已经写好，可作为样例：

```js
limbExam({id: 'ortho-exam-knee', title: '膝关节查体', region: '膝关节',
  motions: [{id: 'Flex', name: '屈曲'}, {id: 'Ext', name: '伸直'}],
  tests: [{id: 'Lachman', name: 'Lachman 试验'}, {id: 'AnteriorDrawer', name: '前抽屉试验'},
    {id: 'PosteriorDrawer', name: '后抽屉试验'}, {id: 'McMurray', name: 'McMurray 试验'}],
  ready: true, source: {author: '…', review: '…'}})
```

待补部位：肩关节、肘关节、腕关节与手、髋关节、踝关节与足。可以新增部位（例如颈部、骨盆），照同样写法加一个 `limbExam({...})`。

## 六、内容底线

- 配件只写**项目和可选值**，不写任何病例的查体结果或检验数值作默认值。
- 诊疗计划等预写文字里，凡是需要按本例改的（药名、剂量、时间、具体检查），一律写成 `【待填写：…】`，不写示例值。
- 不写患者身份信息。
- 术语与站内现有资料一致；新增特殊试验需注明出处，写在 PR 描述里。
- 医学内容由负责人审核，技术检查通过不代表内容正确。

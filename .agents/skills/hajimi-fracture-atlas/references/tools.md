# 本地工具

在项目根目录运行 Node.js 22。`check` 和 `verify` 只需 Node 内置库。`render` 和 `verify-site.cjs` 从当前项目查找已安装的 Playwright 和 Chromium，可沿用 `CHROMIUM_EXECUTABLE_PATH` 指向兼容浏览器。仓库安装时将下面的 `$s` 指向仓库中的技能目录，个人安装时改用实际技能路径。输出放仓库之外的新目录。

```powershell
$s = '.agents/skills/hajimi-fracture-atlas'
$m = "$s/assets/demo.json"
$out = '../atlas-review/demo-01'
node "$s/scripts/atlas.cjs" check $m
node "$s/scripts/atlas.cjs" render $m $out
node "$s/scripts/atlas.cjs" verify $m $out
```

`demo.json` 是两张非医学占位卡，纯本地演练，图内永久写明“虚构演练 · 禁止发布”。演练输出和来源不得用作真实凭证。制作其他部位时另建工作清单，移除虚构内容，不能靠改模式把演练转成成品。

## 真实教学清单

使用 UTF-8 JSON。示例展示字段形状。先核对证据，再把允许公开的原创教学图放到清单所在目录或其子目录。没有图时只做证据表，不用假图走正式流程。

- `mode` 为 `teaching`，`slug` 为工作站病种键，`title` 为卡片总标题，`version` 为本轮版本，`credit` 写真实制作方式，如“AI 教学示意”或“三维教学示意”。每份清单只用一种相符的署名。此工具不处理真实患者资料。
- `sources` 每条含唯一 `id`、`cite`、`scope`、`supports`、`status`。`cite` 是卡面短出处，给到卷章页、表号或能回查的文献定位。`scope` 是本地记录的适用范围。逐条查验后才能填 `checked`，这只表示来源已查，不能替代医学审核。
- `supports` 只标明该段证据真正支持的用途。用 `morphology` 表示形态，其他用途与下文的量值角色同名。每图须引用形态证据，`evaluate` 和 `nonoperative` 分别须有 `surgery` 和 `conservative` 依据。只有分级表时用 `clarify`，保留待核项。为不同用途拆分引用，不能为了通过检查而补写不受原文支持的角色。
- `cards` 每条含稳定的 `id` 字符串（01、02 等）、`key`（英文小写短名）、`group`（分型组名）、`lane`、`title`、`view`、`alt`、`morphology`、`indication`、`note` 与对应 `refs` 来源 ID 数组。`lane` 可用 `nonoperative`、`evaluate`、`clarify`。卡片顺序来自清单，送审索引按处理分组展示，图号不变。超过两位数须先确认站点构建脚本支持。
- 每张真实卡还要填 `art`（相对清单的正斜杠路径，如 `art/01.png`）、`artSha256`（母图 64 位小写 SHA-256）和 `provenance`（本地来源、许可与版本记录）。可用 `(Get-FileHash -Algorithm SHA256 -LiteralPath './art/01.png').Hash.ToLowerInvariant()`。支持 PNG、JPEG、WebP。同一张图做不同解释时先人工核对，脚本会阻止无意重复。
- `indication` 写定性条件与逻辑关系，`metrics` 单列每个数值事实。没有单独阈值用空数组 `[]`，在 `note` 解释证据局限。每条量值填 `role`、`name`、`op`、`value`、`unit`、`context`、`ref`。比较符用 `>`、`<`、`≥`、`≤` 或 `=`。数值用非负十进制字符串。`context` 写测量方法、适用条件、组合与端点含义，`ref` 须在本卡来源中。
- 仅 `surgery` 进入手术评估框。`conservative`、`classification`、`planning`、`measurement` 在框外列示并标明用途。区间可拆为两条注明共同条件的端点。复杂范围、评分、负数或缺少可核原文的判断不要强行改成脚本接受的形式。保留原义，另写结构化说明并人工核对。脚本只能查字段、引用和部分数字格式，不能判断来源真伪、阈值适用性或给医学结论。

## 输出与复查

`render` 使用 700 CSS 像素单列、双倍分辨率、JPEG 质量 96，等待本地字体与图片解码后按整卡高度导出。沿用髌骨后批次的 1400 像素宽度，不需要重做既有 1050 像素宽的卡。浅绿表示可考虑非手术，橙色表示手术评估，蓝灰表示待进一步评估，组名同时用文字标明。母图过小需回看清晰度。排版溢出时精简重复文字或调整版式，不能裁去重要结构、出处或例外。

- `cards/` 是单张图卡。`index.html` 是本地送审页，窄屏可点“展开文字与出处”复核小字。真实版的“待医学审核”只在此页的图片外层。送审页保留为版本记录。公开站的状态由页面单独管理。
- `proof.json` 绑定清单、脚本、版式与成品摘要，用于检测错配和文件变化。`verify` 要与同版清单和程序配套使用。摘要由本地脚本生成，不能证明身份、审核或许可。失败输出不能交付，修复后换新目录再运行。公开包只挑选获准的文件。
- 只读线上验收使用当前批次清单的 `proof.json`。只有在用户指定站点和任务范围内使用，脚本会访问该公开站点。示例中的 `<slug>` 替换为实际疾病键。

```powershell
node "$s/scripts/verify-site.cjs" "$out/proof.json" "https://wdyxzl.icu/classification/guke/<slug>" clear
```

`pending` 代表整组仍显示图外待审提示，`clear` 代表整组已移除。传入的是期望值，不会改变线上状态。脚本拒绝演练清单，使用无登录态浏览器，限定同源 GET。按 `#<slug>-atlas`、`option[data-card]` 和 `#<slug>-NN` 规则检查 390 与 1440 宽度、首尾直达、逐图切换、解码、原图链接、摘要和状态。它只核对列出的图号，补图要额外核对旧图及总数。混合审核状态或不同页面结构须按实际展示方式改写验收，不能用整组结果代替逐图核对。

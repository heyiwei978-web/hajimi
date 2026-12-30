# 全身图谱几何复核

2026 年 12 月 30 日，技术稿 [#288](https://github.com/heyiwei978-web/hajimi/pull/288) 的独立资料。**所有新增模型、名称、附着点和走行均待医学审核。** 展示面只供教学复核。原右腿、左侧教学镜像、全髋 24 镜、原始面和已上传的 368 个分包均保留。没有合并或上线。

[五阶段记录与四视角](../anatomy-body/README.md) · [模型选择和参数](../../content/anatomy/refinement/) · [第三方署名](../../THIRD_PARTY_NOTICES.md) · [R2 逐包记录](r2/receipts.csv)

## 先看有问题的部位

| 复核内容 | 逐项记录 | 结果与限制 |
|---|---|---|
| 肌肉与相邻组织 | [4.0](baseline/pairs-4.0.csv) · [3.0](baseline/pairs-3.0.csv) | 验证两个版本各自的候选。共分离 20 对，8 处仍不足 0.01 mm。原有交会不能一律判作穿模。 |
| 附着参照 | [4.0](baseline/anchors-4.0.csv) · [3.0](baseline/anchors-3.0.csv) | 472 组中有 29 组、233 组中有 24 组距离大于 2 mm。整面最近点仅供筛查，无法证明肌腱端点已落骨。 |
| 孤片与近接 | [主版](baseline/islands-4.0.csv) · [对照](baseline/islands-3.0.csv) · [颈部](neck/neck.csv) | 小分量可以改变最近点。保留源片与主片对照，未指定新的肌腱归属。 |
| 4.0 血管分段 | [157 组](routes/routes.csv) · [540 条分量](routes/route-components.csv) · [校正后复核](branch-checks/bone-routes.json) | 89 组分量均有表面交会，30 组仅部分交会，37 组分离，1 组无对应片。26 个共同邻段保持。 |
| 管与骨 | [全部交会](bone-checks/course.csv) · [邻接](bone-checks/controls.csv) · [轮廓](bone-checks/sections.csv) | 4.0 主候选加补充血管共 455→438 对，17 处原交集共 28.770326 mm³。122 组接触和 141 组短距保留。此项单列。 |
| 名称与侧别 | [源片比对](identity/matches.csv) · [精确同面](shared/shared.csv) · [隔离](held/holds.csv) | FJ2190 标名与位置冲突，仍隔离。相同表面或相同标识均不足以确认解剖名称。 |
| 独立 4.3 参考 | [分量](reference/components.csv) · [邻接](reference/edges.csv) · [共同邻段](reference/neighbours.csv) · [交会](reference/network.csv) | 437 份来源中分出 498 个分量。314 组邻接中 51 组有间距。未跨版本拼接或推断补线。 |
| 独立脊柱试验 | [原片和修整面](spine/spine.json) · [小分量](spine/fragments.csv) | 12 份来源另列。脊髓神经组织和马尾主片的自交面片对从 77 和 19 降至 0。马尾全体原有 61 对，其余 162 个分量保留，仍有 42 对。 |

## 腰椎、马尾和保留小片

[全景](screens/desktop-column.png) · [腰椎正面](screens/desktop-lumbar-front-all.png) · [侧面](screens/desktop-lumbar.png) · [背面](screens/desktop-lumbar-back-all.png) · [斜 45°](screens/desktop-lumbar-quarter-all.png) · [手机左侧颈神经](screens/mobile-cervical.png)

从独立的 4.3 参考版新取 12 份来源，连同原 437 份来源读取 449 份记录。对 867 组神经与相邻结构作包围盒筛查，每组包围盒采用 8 mm 余量，112 组进一步计算。逐组保留原始面、源主片、修整后和避骨后四份[测量记录](spine-checks/comparisons.csv)。有自交的原表面不作实体体积判断。原始马尾与源主片有 8 组远距测量不同，供逐项复核。

| 马尾主片与骨面 | 修整后交集 mm³ | 避骨后交集 mm³ | 避骨后间距 mm | 原切面重叠 mm² | 图示 |
|---|---:|---:|---:|---:|---|
| 第 2 腰椎 | 0.328426 | 0 | 0.049986 | 0.267428 | [窗口](screens/desktop-l2-wide.png) · [放大](screens/mobile-l2-gap.png) |
| 第 3 腰椎 | 0.965892 | 0 | 0.054193 | 0.330456 | [窗口](screens/desktop-l3-wide.png) · [放大](screens/mobile-l3-gap.png) |
| 第 4 腰椎 | 118.032855 | 0 | 0.083269 | 12.634185 | [窗口](screens/desktop-l4-wide.png) · [放大](screens/mobile-l4-gap.png) |
| 第 5 腰椎 | 564.196683 | 0 | 0.055159 | 27.419658 | [窗口](screens/desktop-l5-wide.png) · [放大](screens/mobile-l5-gap.png) |

每组[切面](spine-checks/spine-profiles.json)经过调整后的两个测点与原交叠区中心，调整前后使用同一平面。表内面积只统计 12 mm × 12 mm 的局部窗口，体积统计整组交集。手机放大图用来查看测点间隙。

[手机全段](screens/mobile-lumbar.png) · [第 5 腰椎调整前](screens/mobile-lumbar-near-before.png) · [调整后](screens/mobile-lumbar-near-after.png)

四处合计 683.523856 mm³。主片按高度分层细分后整体平移，最大位移 3.380003 mm。导出再解码检查 [434 个同高度截面](spine-checks/slices.csv)的 439 条轮廓，面积比 0.999999679 至 1.000000279。与降主动脉的间距从 34.135565 变为 34.275785 mm。调整只用于比较表面，不能推定神经根走行。

**仍有两组主要骨面交会**，见[颈椎](screens/desktop-c5.png)和[骶骨](screens/desktop-sacrum.png)。脊髓与第 5 颈椎交集 0.199857 mm³，马尾与第一份骶骨 3,917.333114 mm³。另一份骶骨单独测得 3,918.949125 mm³，不与第一份同时展示或合并计数。另有 11 组神经间交会、3 组神经与其他组织交会保留。2,135 组既有管道与新增骨面筛查还见[降主动脉与第 1、2 腰椎的交会](spine-checks/other-bones.csv)。全部待医学审核。

[逐片查看数据](spine-checks/spine-audit.json)包含原 162 个马尾小分量的独立节点、原序号、来源几何和文件摘要。11 片各有两张朝向相反的重合三角面，单独提供首面法线供着色，顶点和三角面未动。9 片同高分量初始采用俯视。390 × 844 像素下[逐片可见性、边界和标尺](spine-checks/pixels-mobile.json)均通过。微米标尺只是模型坐标换算。参见[水平薄片](screens/mobile-fragment-13.png)和[反向重合面](screens/mobile-fragment-22.png)。

## 同一批结构的交会对数

每一格按原始面、原展示面、独立候选的顺序记录结构对数。新增分支改变了检查范围，表中没有把它们算进原版。

| 数据 | 肌肉与肌肉 | 肌肉与骨 | 肌肉与血管神经 | 管与管 |
|---|---|---|---|---|
| 4.0 | 1235 → 17 → 13 | 1525 → 49 → 46 | 800 → 12 → 12 | 591 → 578 → 570 |
| 3.0 独立对照 | 245 → 46 → 41 | 527 → 34 → 34 | 0 → 0 → 0 | 0 → 0 → 0 |

另加 50 个 4.0 血管条目后，四类对数由 13、46、175、694 变为 13、46、130、694。详见[补充交界](supplement/interfaces.csv)。3.0 的零值是所选对照中没有独立管道。几何相交、实体交叠、解剖路径连续与医学认可各自独立。

## 图示

[左颈袢全景](screens/desktop-ansa.png) · [左侧间距放大](screens/mobile-upper-near.png) · [右拇趾分支](screens/desktop-toe.png) · [右拇趾局部](screens/mobile-toe-near.png)

左颈袢上根与左舌下神经干实测间距 2.883596 mm。右拇趾所选分量与同侧趾底总动脉组最近点有所变化，距离前后均为 19.715707 mm。两例都没有补画路径。

## 资源和验证

[同步草稿 #285](https://github.com/heyiwei978-web/hajimi/pull/285) 新建 368 项，合计 134,847,982 B。源站和公开地址各 368 项通过长度、压缩与解压后 SHA-256 双重核对，覆盖和冲突均为 0。详见[统计及原回执摘要](r2/summary.json)。本目录只保留公开资源核验字段，未附身份凭证或签名请求。

| 离线试验 | 压缩字节 |
|---|---:|
| 4.0 与 3.0 主体候选共 34 包 | 10,331,707 |
| 4.0 补充血管及对应肌肉候选 85 包 | 5,502,411 |
| 侧别冲突隔离 1 包 | 12,414 |
| 3.0 颈部对照 20 包 | 1,544,073 |
| 4.0 避骨试验 17 包 | 697,843 |
| 4.3 独立参考 437 包 | 14,532,165 |
| 4.3 脊柱原始及修整试验 16 包 | 816,273 |
| 4.3 马尾避骨及小片索引 2 包 | 91,815 |
| 本机可选资源共 612 包 | 33,528,701 |

以上离线资源未替换 R2 分包，也不进入站点部署包。复现时配套使用 [技术稿 60b3a7d](https://github.com/heyiwei978-web/hajimi/tree/60b3a7df76320e34c39abd593f5760cfa91db36f/scripts/anatomy) 和本稿[选择参数](../../content/anatomy/refinement/)。[脊柱测量脚本](https://github.com/heyiwei978-web/hajimi/blob/60b3a7df76320e34c39abd593f5760cfa91db36f/scripts/anatomy/atlas_spine_audit.py)逐项核对来源与解码面。[复核台打包入口](https://github.com/heyiwei978-web/hajimi/blob/60b3a7df76320e34c39abd593f5760cfa91db36f/scripts/anatomy/atlas_inspect_pack.mjs)最后三项输入依次为脊柱原始导出目录、测量目录和[同位切面脚本](https://github.com/heyiwei978-web/hajimi/blob/60b3a7df76320e34c39abd593f5760cfa91db36f/scripts/anatomy/atlas_spine_profiles.py)的输出目录。[浏览器检查](https://github.com/heyiwei978-web/hajimi/blob/60b3a7df76320e34c39abd593f5760cfa91db36f/scripts/anatomy/atlas_inspect_test.mjs)需要完整复核包及 WebGL 2。保留每个来源的原始标识、对应摘要与审核状态。4.3 截图及其衍生资料遵循 [CC BY-SA 2.1 日本](https://creativecommons.org/licenses/by-sa/2.1/jp/)，4.0 与 3.0 沿用已登记的 [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)。BodyParts3D, © The Database Center for Life Science (DBCLS)。

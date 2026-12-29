# 全身分层图谱 · 技术验收记录

**待医学审核**。仅供教学演示。不同资料各自保留独立坐标，不能据此比较个体或侧别，不能用于诊疗、测量、手术定位或路径规划。

## 1A　左下肢镜像

左腿 与右腿共用相同资源，在原有表面校正之后对根节点的 X 轴作镜像变换。新增模型下载量为 0 字节。左腿在目录和链接以 `L-` 前缀标识，内部点选、材质与原图谱沿用同一个源 ID。用 `/anatomy?atlas=leftleg&structure=L-ARFA` 打开左股动脉。切到「源面镜像」可看右腿原始 67 个标签的镜像。独立左膝 MRI 保持原样。

| 视图 | 正面 | 外侧 | 背面 | 斜 45° | 剥离 | 单显 |
|---|---|---|---|---|---|---|
| [桌面](leg/1440-page.jpg) | [正](leg/1440-front.jpg) | [侧](leg/1440-lateral.jpg) | [背](leg/1440-back.jpg) | [斜](leg/1440-quarter.jpg) | [大腿](leg/1440-peel.jpg) | [动脉](leg/1440-solo.jpg) |
| [手机](leg/390-page.jpg) | [正](leg/390-front.jpg) | [侧](leg/390-lateral.jpg) | [背](leg/390-back.jpg) | [斜](leg/390-quarter.jpg) | [大腿](leg/390-peel.jpg) | [动脉](leg/390-solo.jpg) |

另见 [320 px 窄屏](leg/320-page.jpg)。[中英文对照](leg/leg-names.csv) 两侧各 260/260，含 101 条有名血管与神经。原侧英文保留供查源。来源、改动与许可见 [第三方声明](../../THIRD_PARTY_NOTICES.md)。

| 组合 | 组合总数 | 既有贴合前 | #248 右腿 | 本次右腿 | 左侧镜像 |
|---|---:|---:|---:|---:|---:|
| 肌肉间 | 861 | 90 | 0 | 0 | 0 |
| 肌肉与骨 | 1,386 | 29 | 0 | 0 | 0 |
| 肌肉与管 | 4,242 | 109 | 5 | 5 | 5 |
| 所有管之间 | 5,050 | 169 | 175 | 175 | 175 |

[计算记录](leg/leg-checks.json)使用实际解码后的 float32 坐标、包围盒筛选和 libigl/CGAL 三角形相交。此机未加载 FCL。前三类与 #248 的逐对三角形计数对齐，第四类扩大至全部管道，表中原有管道数字为本次回测。左右相交集合与逐对面数相同。五对既有足部肌支接触沿用原说明。管道间分支连接和未确认交会分别列在 [右侧逐对表](leg/leg-interfaces.csv) 与 [左侧逐对表](leg/left-interfaces.csv)，均须复核。

[73 项距离](leg/leg-attachments.csv)含 45 个指定骨端、4 个整体与 24 个根部检查，均未超过 2 mm。该距离只验证已标出的局部目标。[101 条路径记录](leg/leg-paths.csv)列出 18 条既有大于 10 mm 的表面位移，包含腓肠神经。本次镜像没有叠加局部位移。用 `python scripts/anatomy/atlas_legs.py docs/anatomy-body/leg` 在安装离线依赖及 Node 的环境复算。

## 持续优化记录

时间为北京时间，2026 年 12 月 30 日。

- 00:01　增加左下肢镜像与四视角，3 个窗口宽度下测试皮肤剥离、单显、切回右腿和源面，新增 260 个有独立标识的可点选项。重测原右腿 73 项距离，超限 0。

- 00:41　新增分区目录、两种肌肉表面的切换和只读分包校验。修正单显放大时工具栏留白随倍率放大导致的末端裁切。桌面与手机画面复核通过。

## 分区模型如何复算

技术分支单独可用左腿镜像。全身分层入口只在相应的数据分支提供清单之后出现。以 Node 22、Python 3.12 和 `scripts/anatomy/requirements.txt` 中的版本为参考。分区管线需要 numpy、scipy、trimesh、libigl、rtree、networkx、fast-simplification、Pillow、manifold3d。无新增 npm 依赖。

1. 将 BodyParts3D 4.0 官方 IS-A 的 `isa_parts_list_e.txt`、`isa_element_parts.txt` 和 `isa_BP3D_4.0_obj_99.zip` 放在同一源目录。与原始清单逐项核验 SHA-256 后才读取 OBJ。保留 FMA、BP、FJ 和每个文件的来源与摘要，源版本不一致即拒绝。
2. 在仓库根运行 `python scripts/anatomy/atlas_build.py --source "<源目录>" --output "<仓库外的输出目录>" --through lower`。按工作副本已收录的范围选择 lower、trunk、upper、head 或 organs。可用 `--archive` 单独指定压缩包路径。
3. 查看 `content/anatomy/body/manifest.json`、双语表、隔离记录和 `docs/anatomy-body/` 的重测结果。展示面把肌肉与固定骨面、管壁及较小肌肉的交界作局部布尔修整。仅在拷贝上尝试闭合、去自交、留出亚毫米间距。校验转换到米后的 float32 数据。拒绝体积严重变化、自交增加或主要连通分量明显受损的结果，保留未解问题。技术阈值不代表医学许可，不能通过减少交叉推断体积正确。
4. GLB 原文与无损传输编码逐包往返核验，仓库外 `objects/` 中的文件按清单的 `key` 对应 R2。部署构建只输出目录和加载代码。运行时同源只读接口仅访问 `assets.wdyxzl.icu/anatomy/v1/` 下列入清单的对象，校验字节数与 SHA-256，不转发凭证、不跟随重定向。没有改 CSP、上传接口或生产配置。
5. 打开 `/anatomy?atlas=whole`，用「本地包」选择本轮输出的 `.a3d` 即可逐区读取。仅使用与当前目录匹配的压缩字节，不读取文件内脚本或标签。分包缺失时目录仍能查阅，在线预览需遵守原有的登录限制。

## 1B　同源骨盆与双下肢

[骨盆正面](pelvis/1440-front.jpg) · [侧面](pelvis/1440-lateral.jpg) · [背面](pelvis/1440-back.jpg) · [斜 45°](pelvis/1440-quarter.jpg) · [手机](pelvis/390-page.jpg)

[双髋正面](hips/1440-front.jpg) · [侧面](hips/1440-lateral.jpg) · [背面](hips/1440-back.jpg) · [斜 45°](hips/1440-quarter.jpg)

[双下肢正面](lower/1440-front.jpg) · [侧面](lower/1440-lateral.jpg) · [背面](lower/1440-back.jpg) · [斜 45°](lower/1440-quarter.jpg) · [管道](lower/1440-routes.jpg) · [源面](lower/1440-source.jpg) · [单显](lower/1440-solo.jpg)

[同源左腿正面](leftleg/1440-front.jpg) · [侧面](leftleg/1440-lateral.jpg) · [背面](leftleg/1440-back.jpg) · [斜 45°](leftleg/1440-quarter.jpg)

00:42　**部分完成**。独立的 BP3D 4.0 [双语索引](../../content/anatomy/body/lower.tsv)共 257 项，276 个 FJ 来源中隔离 1 个侧别冲突片段。命名 257/257，含 66 条血管。新增 31 包，8,313,884 字节，含肌肉源面对照，初始骨盆取 143,534 字节。R2 待上传。四类在已隔离异常片段的同一集合上分别为 265→0、356→0、188→0、97→97。保留管道交会全部待审。原始 276 片段未隔离时为 265、356、190、98，隔离本身不作修复计数。未移动血管。双侧跟腱共 8 项局部距离均为 0，仍须确认接触深度和止点。

优先复核左右腘肌、跖肌的展示面，保留体积约 78% 至 80%，全部 17 个低于 90% 的肌肉见 [表面逐项表](muscle-surfaces.csv)。体积根据三角网格计算，未闭合面和自交会影响估计。原始结构始终可以切换。髋、膝、踝的 joint 字段供后续分组，尚无患者特异的转轴。

- [待审与缺项](../../content/anatomy/body/gaps.tsv)列出没有单独尾骨、髂骨、髋臼等数据的限制。髂骨和髋臼表面随各侧完整髋骨显示，不拆出无来源的边界。另见[骨盆结构参考](https://pmc.ncbi.nlm.nih.gov/articles/PMC8801847/)。
- [双侧跟腱端部](attachments.csv)按[跟腱资料](https://www.ncbi.nlm.nih.gov/books/NBK499917/)选择目标，骨面交叉也记录为 0 mm。未标出其他精确端点的肌腹不作止点合格声明。
- 小趾对跖肌取[中文解剖资料](https://www.kenhub.cn/library/jie-pou-xue/xia-zhi-jie-pou-xue)的用法，[变异与命名](https://www.imaios.cn/en/e-anatomy/anatomical-structures/opponens-digiti-minimi-muscle-of-foot-14224284)待审核。小收肌[名称参照](https://www.imaios.cn/cn/e-anatomy/anatomical-structures/adductor-minimus-14257024)。
- 全部数据维持 pending。沿用 [4.0 官方下载页](https://dbarchive.biosciencedbc.jp/en/bodyparts3d/download.html)与[许可](https://dbarchive.biosciencedbc.jp/en/bodyparts3d/lic.html)，隔离项见 [hold.json](../../content/anatomy/body/hold.json)。

## 2　躯干与脊柱

**躯干与骨盆**　[正面](trunk/1440-front.jpg) · [侧面](trunk/1440-lateral.jpg) · [背面](trunk/1440-back.jpg) · [斜 45°](trunk/1440-quarter.jpg) · [手机](trunk/390-page.jpg)

**脊柱**　[正面](spine/1440-front.jpg) · [侧面](spine/1440-lateral.jpg) · [背面](spine/1440-back.jpg) · [斜 45°](spine/1440-quarter.jpg) · [手机](spine/390-page.jpg)

**胸廓与肩带**　[正面](thorax/1440-front.jpg) · [侧面](thorax/1440-lateral.jpg) · [背面](thorax/1440-back.jpg) · [斜 45°](thorax/1440-quarter.jpg) · [手机](thorax/390-page.jpg)

**深组与骨面**　[正面](trunk-deep/1440-front.jpg) · [侧面](trunk-deep/1440-lateral.jpg) · [背面](trunk-deep/1440-back.jpg) · [斜 45°](trunk-deep/1440-quarter.jpg) · [手机](trunk-deep/390-page.jpg)

01:10　**部分完成**。[躯干表](../../content/anatomy/body/trunk.tsv)新增 214 个结构，命名 214/214。含 24 个椎骨、23 个椎间盘记录（1 个未标节段）、24 根肋骨、14 个肋软骨、胸骨三部分、双侧肩带、78 个肌肉条目、1 个筋膜条目及 43 条血管。累计 471 项。新增区域 47 包共 23,546,332 字节。跨区修整使下肢分包净增 27,301 字节，全套共 78 包 31,887,517 字节。最初缺失的同一来源版本字段仅在两个索引和有完整头信息的同组元素共同支持时才纳入，详见清单中的 headerVersion 和 concept。其余缺项与命名存疑见[登记表](../../content/anatomy/body/gaps.tsv)。

- 累计四类为 643→44、1,015→115、267→7、180→180。躯干及其跨区交界为 378→44、659→115、79→7、83→83。第二轮解决了聚合网格重合边问题，相比初次试算，前三类从 66、129、25 下降至 44、115、7。11 处直接减面尝试未通过体积、连通性或自交检查。保留原面，待修。血管未移动。
- 重新加载全部导出 GLB，四类逐对和交叉三角形数量与报告相符。运行 `python scripts/anatomy/atlas_review.py "<输出目录>" --surfaces` 复核，再用 `node scripts/anatomy/atlas_verify.mjs "<输出目录>"` 核对哈希、解码和本地包读回。后者生成上传清单，无上传动作。执行站点构建后可用 `node scripts/anatomy/atlas_review_server.mjs --package "<输出目录>" "<本地预览目录>"` 打包仅限回环地址的审阅副本。
- [解剖范围依据](../../content/anatomy/body/target-references.json)与[关联表](../../content/anatomy/body/targets.tsv)用于[整块表面距离](target-distances.csv)。腹壁、背部、胸壁 150 组中，源面 16 组、展示面 17 组大于 2 mm，新增 1 组为左肩胛提肌与枢椎，1.9282→2.518072 mm。仅为相邻范围筛查，交叉记 0，不等于逐束止点合格。肋间整组没有逐间隙标识，不把 12 组大间距解释为 12 束肌腱悬空。
- 明确椎骨、胸壁、腹壁的参考范围见[脊柱](https://www.ncbi.nlm.nih.gov/books/NBK525969/)、[胸廓](https://www.kenhub.cn/library/jie-pou-xue/xiong-kuo)与各行来源。数据未经过医学审核。
- Chrome 在 1440、390、320 像素视窗分区加载，浅深组可切换，1440 与 390 像素留四视图。此阶段解剖单测 39/39。

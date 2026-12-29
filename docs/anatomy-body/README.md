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
2. 在仓库根运行 `python scripts/anatomy/atlas_build.py --source "<源目录>" --output "<仓库外的输出目录>" --through lower`。主版可按累积范围选择 lower、trunk、upper、head、organs、surface、neuro 或 pelvic。可用 `--archive` 单独指定压缩包路径。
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

## 3　双上肢

**双上肢**　[正面](upper/1440-front.jpg) · [侧面](upper/1440-lateral.jpg) · [背面](upper/1440-back.jpg) · [斜 45°](upper/1440-quarter.jpg) · [手机](upper/390-page.jpg)

**左臂**　[正面](leftarm/1440-front.jpg) · [侧面](leftarm/1440-lateral.jpg) · [背面](leftarm/1440-back.jpg) · [斜 45°](leftarm/1440-quarter.jpg) · [手机](leftarm/390-page.jpg)

**右臂**　[正面](rightarm/1440-front.jpg) · [侧面](rightarm/1440-lateral.jpg) · [背面](rightarm/1440-back.jpg) · [斜 45°](rightarm/1440-quarter.jpg) · [手机](rightarm/390-page.jpg)

**左手**　[正面](lefthand/1440-front.jpg) · [侧面](lefthand/1440-lateral.jpg) · [背面](lefthand/1440-back.jpg) · [斜 45°](lefthand/1440-quarter.jpg) · [手机](lefthand/390-page.jpg)

**右手**　[正面](righthand/1440-front.jpg) · [侧面](righthand/1440-lateral.jpg) · [背面](righthand/1440-back.jpg) · [斜 45°](righthand/1440-quarter.jpg) · [手机](righthand/390-page.jpg)

**右手血管**　[正面](righthand-routes/1440-front.jpg) · [侧面](righthand-routes/1440-lateral.jpg) · [背面](righthand-routes/1440-back.jpg) · [斜 45°](righthand-routes/1440-quarter.jpg) · [手机](righthand-routes/390-page.jpg)

**上肢血管**　[正面](upper-routes/1440-front.jpg) · [侧面](upper-routes/1440-lateral.jpg) · [背面](upper-routes/1440-back.jpg) · [斜 45°](upper-routes/1440-quarter.jpg) · [手机](upper-routes/390-page.jpg)

独立查看[双手成组血管所在视图](hands/1440-front.jpg)、[左肩](shoulder-left/1440-quarter.jpg)、[右肘](elbow-right/1440-lateral.jpg)、[左腕](wrist-left/1440-front.jpg)和[右髋](hip-right/1440-quarter.jpg)。窗口可缩小至完整骨长。可用 `/anatomy?atlas=whole&region=elbow-right` 查看右肘。

01:29　**部分完成**。[双上肢表](../../content/anatomy/body/upper.tsv)新增 291 个结构，60 骨、96 个肌肉记录、131 条血管、2 条支持带、2 个骨间膜。累计 762/762 双语命名，含 240 条血管。按原有编号给足部拇趾肌名称增加「（足）」区分 10 组与手部同名项。没有改动原右腿包。上肢 31 包 6,279,540 字节，躯干交界净增 71,836 字节，累计 109 包共 38,238,893 字节。两手单独查看时分别带入同侧远达腕手的前臂结构，手部共用编号的三组双侧血管只在合并视图查看。

- 上肢和交界四类为 288→37、329→27、434→7、297→297。累计 931→81、1,344→142、701→14、477→477。全部 GLB 重读通过。上肢仍有左三角肌肩胛冈部、双侧指伸肌与冈下肌 5 项因自交或连通性保护未采纳修整。10 个上肢网格体积估计小于原面 90%。管道均未移位。
- [动脉衔接](connections.csv)从双侧锁骨下、腋、肱至桡、尺及主要掌弓共 12 处，均有交叉，每段为单一网格分量，不能证明管腔畅通。依据见[上肢脉管与神经](https://www.kenhub.com/en/library/anatomy/neurovasculature-of-the-upper-limb)及[臂丛分支](https://www.ncbi.nlm.nih.gov/books/NBK526056/)。未收录臂丛主要分支，另见[缺项与冲突片段](../../content/anatomy/body/gaps.tsv)。
- [整面距离](target-distances.csv)新增 256 组，含胸肩跨区。11 项原始间距已大于 2 mm，展示面仍大于 2 mm。包括两侧肱二头肌短头、尺侧腕屈肌尺头的共腱区域，不为单个肌头强加独立肌腱。累计 406 项中 27→28 高于阈值。手部肌腱未独立分割，参考[指屈肌与鞘](https://www.ncbi.nlm.nih.gov/books/NBK546607/)、[上肢骨骼中文名](https://www.kenhub.cn/videos/shang-zhi-de-zhu-yao-gu-ge)、[掌心动脉](https://www.imaios.cn/cn/e-anatomy/anatomical-structures/arteriae-metacarpeae-palmares-116839052)。
- [关节分组](../../content/anatomy/body/joints.json)预留双侧髋、肩、肘、腕共 8 个独立键。近、远及邻近骨用于检索和取景，旋转轴和中心保持空值。核对稳定 ID、左右、类型、分组完整性与链接。40 项解剖单测、3 组数值回归和 1440、390、320 像素分区显示通过。

## 4　头颈

**头颈**　[正面](head/1440-front.jpg) · [侧面](head/1440-lateral.jpg) · [背面](head/1440-back.jpg) · [斜 45°](head/1440-quarter.jpg) · [手机](head/390-page.jpg)

**颈部与咽喉**　[正面](neck/1440-front.jpg) · [侧面](neck/1440-lateral.jpg) · [背面](neck/1440-back.jpg) · [斜 45°](neck/1440-quarter.jpg) · [手机](neck/390-page.jpg)

**眼眶与神经**　[正面](orbit/1440-front.jpg) · [侧面](orbit/1440-lateral.jpg) · [背面](orbit/1440-back.jpg) · [斜 45°](orbit/1440-quarter.jpg) · [手机](orbit/390-page.jpg)

**颅骨与恒牙**　[正面](skull/1440-front.jpg) · [侧面](skull/1440-lateral.jpg) · [背面](skull/1440-back.jpg) · [斜 45°](skull/1440-quarter.jpg) · [手机](skull/390-page.jpg)

**头颈血管与神经**　[正面](cranial/1440-front.jpg) · [侧面](cranial/1440-lateral.jpg) · [背面](cranial/1440-back.jpg) · [斜 45°](cranial/1440-quarter.jpg) · [手机](cranial/390-page.jpg)

**四区组合**　[正面](all/1440-front.jpg) · [侧面](all/1440-lateral.jpg) · [背面](all/1440-back.jpg) · [斜 45°](all/1440-quarter.jpg) · [手机](all/390-page.jpg)

01:50　**部分完成**。[头颈表](../../content/anatomy/body/head.tsv)新增 292 项，含颅骨 22 块、舌骨、28 颗恒牙、93 个肌肉记录、40 个软组织、40 条血管、33 个眶部神经及相关记录、16 个韧带、8 个软骨、4 个腱、4 个膜与 3 个筋膜相关记录。颈椎沿用阶段 2。累计 1,054/1,054 项双语命名，176 包 49,064,155 字节，头颈 10,746,083 字节，躯干与上肢交界净增 54,863 和 24,316 字节。三级视窗实测、40 项解剖单测通过。另见[深层](head-deep/1440-quarter.jpg)和[血管神经与透明骨](head-routes/1440-quarter.jpg)。

- 按引入阶段，头颈及交界四类分别为 276→38、167→18、96→16、114→114。全模型 1,207→123、1,511→169、797→30、591→591。重新计算相邻肌面后，原躯干范围肌间余量 44→48，肌骨 115→124，列为优化优先项。原右腿和手术演示未改动。新分区血管神经均未移动。
- [整面距离](target-distances.csv)新增 54 组，左、右肩胛舌骨肌至肩胛骨分别 4.49、5.22 mm，均为源面已有。累计 460 项中 29→30 高于 2 mm。总腱环两项、右上睑提肌腱和右中间腱缺逐束端点，[另表](attachments.csv)保留空值。右上睑提肌与腱局部表面重叠，默认显示肌肉，可在目录选择腱单独对照。源文件均保留。
- [血管衔接](connections.csv)新增 12 组，左右颈总及颈内动脉表面间距 62.53、63.39 mm，左右锁骨下及椎动脉 50.15、50.93 mm。基底动脉有两块网格分量。颈外血管、迷走神经、面肌、部分咀嚼肌等见[缺项](../../content/anatomy/body/gaps.tsv)。不延伸管道，不以相交证明通畅。颅骨与头颈名称和范围参照[颅骨](https://www.kenhub.cn/library/jie-pou-xue/lu-gu)、[颈动脉](https://www.ncbi.nlm.nih.gov/books/NBK27421/)、[颈部解剖参考](https://www.ncbi.nlm.nih.gov/books/NBK470534/)。所有结构待医学审核。

## 5　内脏与气道

**胸腹内脏**　[正面](organs-organ/1440-front.jpg) · [侧面](organs-organ/1440-lateral.jpg) · [背面](organs-organ/1440-back.jpg) · [斜 45°](organs-organ/1440-quarter.jpg) · [手机](organs-organ/390-page.jpg)

**心脏**　[正面](heart-organ/1440-front.jpg) · [侧面](heart-organ/1440-lateral.jpg) · [背面](heart-organ/1440-back.jpg) · [斜 45°](heart-organ/1440-quarter.jpg) · [手机](heart-organ/390-page.jpg)

**瓣膜**　[正面](valves-organ/1440-front.jpg) · [侧面](valves-organ/1440-lateral.jpg) · [背面](valves-organ/1440-back.jpg) · [斜 45°](valves-organ/1440-quarter.jpg) · [手机](valves-organ/390-page.jpg)

**气管及支气管树**　[正面](airway-organ/1440-front.jpg) · [侧面](airway-organ/1440-lateral.jpg) · [背面](airway-organ/1440-back.jpg) · [斜 45°](airway-organ/1440-quarter.jpg) · [手机](airway-organ/390-page.jpg)

**肝与胆囊**　[正面](liver-organ/1440-front.jpg) · [侧面](liver-organ/1440-lateral.jpg) · [背面](liver-organ/1440-back.jpg) · [斜 45°](liver-organ/1440-quarter.jpg) · [手机](liver-organ/390-page.jpg)

**消化道与胰脾**　[正面](gut-organ/1440-front.jpg) · [侧面](gut-organ/1440-lateral.jpg) · [背面](gut-organ/1440-back.jpg) · [斜 45°](gut-organ/1440-quarter.jpg) · [手机](gut-organ/390-page.jpg)

**泌尿系统与肾上腺**　[正面](renal-organ/1440-front.jpg) · [侧面](renal-organ/1440-lateral.jpg) · [背面](renal-organ/1440-back.jpg) · [斜 45°](renal-organ/1440-quarter.jpg) · [手机](renal-organ/390-page.jpg)

02:00　**部分完成**。[内脏表](../../content/anatomy/body/organs.tsv)含 23 项心脏结构、23 项气道、8 项肝胆、16 项消化道与胰脾、7 项泌尿及肾上腺。合计 77 项、204 个 OBJ，12 包 2,208,393 字节。另补录鼻中隔软骨、双侧大翼与鼻外侧软骨，3 包 15,723 字节。累计 1,136/1,136 有中英文名，191 包 51,288,271 字节。四类计数不变。已逐包还原，复查 460 个肌肉邻域、24 组血管和 16 组内脏衔接。40 项解剖单测与 9 组视图的 1440、390、320 像素检查通过。直接看内脏可用 `/anatomy?atlas=whole&region=organs`，全身组合默认隐藏该层。

- [表面检查](organ-surfaces.csv)列出六个未闭合网格。32 项记录有自交，27 项仅为独立分量间交叉，5 项有分量内自交。后者是心室壁、源号 III 和 IV 的肝块、左右主支气管。[两两检查](organ-contacts.csv)在 2,926 对里有 154 对表面相交，包含心腔铸型和组织面接触，均保留原始表面。[16 组指定衔接](organ-adjacencies.csv)最近距离均为 0，不代表管腔连通。
- 4.0 分区仅含气道，肺叶缺失。4 个支气管树原名未给左右，按源坐标分组待核。肝脏的两对源分块存在明显重合，不强行解释为完整肝段。盲肠及乙状结肠无独立标记。详见[逐项限制](../../content/anatomy/body/gaps.tsv)。五个心脏标签中的「右」限定心腔或瓣名，逐个绑定原 FMA 与 FJ 编号，未将位置映射到人体右半侧。
- 名称及邻域依据见[支气管](https://www.kenhub.com/en/library/anatomy/bronchi)、[心瓣膜](https://pmc.ncbi.nlm.nih.gov/articles/PMC4209403/)、[肝脏解剖](https://pmc.ncbi.nlm.nih.gov/articles/PMC6448666/)、[小肠](https://www.kenhub.cn/library/jie-pou-xue/xiao-chang)、[肾与输尿管](https://www.kenhub.cn/library/jie-pou-xue/shen-shu-niao-guan-he-shen-shang-xian)、[鼻腔](https://www.kenhub.cn/library/jie-pou-xue/bi-qiang)。仅用于比对，几何与具体结构均待医学审核。

## 持续优化记录

以下时间为 2026 年 12 月 30 日北京时间。每条记录描述当时提交的结果。链接指向当前明细，可在对应提交回看历史文件。

02:15　**第 1 轮 · 管道相交**。对 111 对动静脉交会逐一筛查并[记录](vein-trials.csv)，冻结同其他管道交会的顶点，保持分支、拓扑和神经动脉位置。仅让 5 条静脉的展示面局部让位，最大位移 1.080015 mm。额外核查双向包埋、边长、法向、自交、体积和相邻三角面，无新增管道接触。管道对数 591→586（同类血管 422、动静脉 106、神经间 52、神经与血管 6），交叉面数对 73,831→73,465。其余三类仍为 123/169/30。分支或伴行不能自动判为正常。总量 197 包 51,373,265 字节，净增 84,994 字节。GLB 复算、41 项解剖单测和三档窗口通过。查看[右小指静脉展示面](righthand-routes/1440-vein-display.jpg)及[源面](righthand-routes/1440-vein-source.jpg)。两侧小指源编号各带一片跨掌区的网格，已在页面和清单单独警示。

02:20　**第 2 轮 · 无损传输**。大网格的 32 位三角形索引采用分字节差值编码，保留更小的压缩结果。四个胸廓分包由 7,473,571 字节减至 5,378,331 字节。主版共 197 包，51,373,265→49,278,025 字节，节省 2,095,240 字节。逐个解码比对 GLB 摘要，三角形和坐标未改，原腿的 16 位传输路径不变。42 项解剖测试通过。[深层](trunk-deep/1440-quarter.jpg)、[浅层](trunk-superficial/1440-quarter.jpg)和[全身](all/1440-page.jpg)实测通过。全身组合默认展示面现取 144 包 33,999,888 字节，内脏默认关闭。

02:36　**第 3 轮 · 贴近骨面和管道的肌肉**。按交界占用的体积从小到大再试，限制连通性、体积、自交、相邻接触和登记邻域距离。见[逐项试验](fixed-trials.csv)。四类相交从 123/169/30/586 降到 119/72/14/586。逐包重读复算一致，躯干深层、上肢、颈部、手部三档窗口均通过。总量 199 包 50,513,082 字节，净增 1,235,057 字节。460 个登记邻域仍有 30 处超过 2 mm，比未修整时多一处。左肩胛提肌与 C2 的局部距离由 1.928 增至 2.518 mm，单列为下一轮优先恢复项。

02:53　**第 4 轮 · 肌间交界与 C2 邻域**。检查剩余 119 对肌间交界，按双方体积余量试算，消除 88 对。见[每对处理和限制](mutual-trials.csv)。从左肩胛提肌的原始表面局部恢复 6.227 mm³，对相邻的颈前横突间肌群做互补修整，未添加推测的止点。[C2 表面距离](recovered-areas.csv) 2.518→1.928 mm。460 组中 30→29 组大于 2 mm，较源面没有新增。四类相交 31/72/14/586，GLB 逐包重算通过。主版 200 包，51,634,579 字节，净增 1,121,497 字节。7 组视图 × 3 档视窗通过，43 项解剖单测通过。

02:58　**第 5 轮 · 全部管道走行**。复查 106 对动静脉交会。将相交静脉三角形的六个顶点视作一组，要求同移且前后静脉交叉面集合相等，动脉与神经固定。[逐对试验](vein-groups.csv)没有可接受的新位移。四项计数、模型字节均未改变。6 项离线数值测试通过，包括整段嵌套而表面无交叉的样例。

- 主版 313 条管道的所有顶点与全部面心共 1,600,584 个样本。对每个样本计算到全套骨、肌肉三角形的最近距离，另用绕数绝对值大于 0.5、距面超过 0.01 mm 标出疑似内部样本。位置采用展示坐标 X、Y、Z，单位 mm。未闭合或有自交的参照面已标出，内外分类不可靠。样本数不代表长度或体积。见[每条路径](course-screen.csv)及[最深样本坐标](course-overlaps.csv)。
- 有远于骨肌 10 mm 样本的路径从 82 条变为 78 条，包括大血管和颅内结构。没有新增该类路径。此距离与源面位移分开，无法据此确认悬空。含疑似肌内样本 246→8 条，含疑似骨内样本 183→183 条，其中 64 条深于 2 mm。右腘动脉与胫骨处最深约 6.65 mm。[示例](lower/390-artery-review.jpg)。缺少可证实的新路径，因此仅提示并登记。
- [新增管与骨面检查](course-bones.csv)另计 63,539 种组合，394→392 对表面相交，涉及 185 条展示路径。没有把骨孔附近的交叉直接判定为正常。此数不并入 #248 的四类对数。选择管道可分别查看源面、展示面交叉的结构名称。
- [旧腿 101 条路径](leg/leg-course-screen.csv)共 238,560 个样本，[管与骨](leg/leg-course-bones.csv)3,333 对组合均无表面交叉。疑似肌内 34→4 条，[四处深度](leg/leg-course-overlaps.csv)均小于 0.14 mm。另有趾短伸肌支的三角面交叉，按 #248 仍计五对。未因取样无命中改写相交计数。60 条展示路径有远于骨肌 10 mm 的采样点，既有 18 条位移超过 10 mm。左侧为同一几何的镜像，距离不重复累计。

03:00　**第 6 轮 · 回查源版本和补缺**。按原右腿趾骨模板的三个文件摘要核对 [BodyParts3D 3.0](https://dbarchive.biosciencedbc.jp/data/bodyparts3d/20110915/README_e.html) 并建立独立对照。主版保持 4.0 IS-A，两个版本的网格不叠放。搜索可跨版本跳转，3.0 使用前缀 `BP3-` 并另存原 FMA。276 个对照标签含 200 个主版已有概念、76 个补充概念。合计 1,412 项，按源概念去重为 1,212 个。对照版新增 137 包 76,846,333 字节，累计 337 包 128,480,912 字节。仅访问对照视图时才请求这些模型。三档窗口共 24 次视图检查，另实测同名视神经跨版切换、骨交叉提示、按版本装包，43 项解剖单测通过。

**面肌**　[正面](face3/1440-front.jpg) · [侧面](face3/1440-lateral.jpg) · [背面](face3/1440-back.jpg) · [斜 45°](face3/1440-quarter.jpg) · [手机](face3/390-page.jpg)

**咀嚼肌**　[正面](jaw3/1440-front.jpg) · [侧面](jaw3/1440-lateral.jpg) · [背面](jaw3/1440-back.jpg) · [斜 45°](jaw3/1440-quarter.jpg) · [手机](jaw3/390-page.jpg)

**腹壁与膈**　[正面](wall3/1440-front.jpg) · [侧面](wall3/1440-lateral.jpg) · [背面](wall3/1440-back.jpg) · [斜 45°](wall3/1440-quarter.jpg) · [手机](wall3/390-page.jpg)

**背部**　[正面](dorsal3/1440-front.jpg) · [侧面](dorsal3/1440-lateral.jpg) · [背面](dorsal3/1440-back.jpg) · [斜 45°](dorsal3/1440-quarter.jpg) · [手机](dorsal3/390-page.jpg)

**胸腹与背部**　[正面](trunk3/1440-front.jpg) · [侧面](trunk3/1440-lateral.jpg) · [背面](trunk3/1440-back.jpg) · [斜 45°](trunk3/1440-quarter.jpg) · [手机](trunk3/390-page.jpg)

**胸廓（肺叶可选）**　[正面](chest3/1440-front.jpg) · [侧面](chest3/1440-lateral.jpg) · [背面](chest3/1440-back.jpg) · [斜 45°](chest3/1440-quarter.jpg) · [手机](chest3/390-page.jpg)

**肺叶与气道**　[正面](lungs3-organ/1440-front.jpg) · [侧面](lungs3-organ/1440-lateral.jpg) · [背面](lungs3-organ/1440-back.jpg) · [斜 45°](lungs3-organ/1440-quarter.jpg) · [手机](lungs3-organ/390-page.jpg)

**胸腹脏器**　[正面](viscera3-organ/1440-front.jpg) · [侧面](viscera3-organ/1440-lateral.jpg) · [背面](viscera3-organ/1440-back.jpg) · [斜 45°](viscera3-organ/1440-quarter.jpg) · [手机](viscera3-organ/390-page.jpg)

- [独立清单](../../content/anatomy/body/comparison/manifest.json)覆盖 108 项肌肉、82 项骨、37 项软骨与椎间盘、28 颗恒牙、2 条视神经、2 项筋膜、4 项其他软组织及 13 项内脏层结构。[命名及来源](comparison/names.csv)均待医学审核。
- [网页基准面](comparison/sampling.csv)记录原始 9,370,346 个三角形，合并清理后 9,369,902 个，45 项另作受限减面，最后共 7,830,042 个。双向顶点和面心抽样的最大偏差为 0.297 mm，不能代表所有点的误差上界。67 项基准面未闭合，81 项有自交。重叠多的背阔肌、帽状腱膜在界面提示，严重碎裂的心壁和眉毛未收入。
- 从网页基准面到展示面，[四类交叉](comparison/interfaces.csv) 245/527/0/0→46/81/0/0，逐包重读复算。仅两条视神经参加后两类检测，[两侧均与蝶骨相交](comparison/course-bones.csv)。[233 个肌肉邻域](comparison/target-distances.csv)有 24 个超过 2 mm，无新增。缺少逐束止点，不能把 209 处近接算作已证实的附着。
- [13 个内脏层面](comparison/organ-surfaces.csv)含五个肺叶。右上叶、右中叶、气管未闭合，左下叶有分量内自交。[15 对表面交叉](comparison/organ-contacts.csv)均保留待审。胸廓组合默认不显示肺叶，单独点选「肺叶与气道」时显示。4.0 PART-OF 的肺叶概念指向组成结构，没有可替代的独立叶表面。
- [授权](https://dbarchive.biosciencedbc.jp/en/bodyparts3d/lic.html)与改编说明已同步到 [THIRD_PARTY_NOTICES](../../THIRD_PARTY_NOTICES.md)。范围与术语核对见[面部](https://www.kenhub.cn/library/jie-pou-xue/mian-bu)、[咀嚼肌](https://www.kenhub.com/en/library/anatomy/the-muscles-of-mastication)、[背部](https://www.kenhub.com/en/library/anatomy/overview-of-back-muscles)、[腹直肌](https://www.kenhub.com/en/library/anatomy/rectus-abdominis-muscle)、[膈](https://www.kenhub.com/en/library/anatomy/diaphragm)、[肺](https://www.kenhub.com/en/library/anatomy/the-lung)及[逐项参考表](../../content/anatomy/body/comparison/target-references.json)。

03:05　**第 7 轮 · 肋间肌与肋骨**。首版会让两组肋间肌与最上或最下肋骨的 10 个大间距增加，已放弃。保留相关端部，改在[核对后的 21 对交界](rib-interfaces.csv)修整展示面。肌骨 72→51，其他三类 31/14/586 不变。只更新两份肌肉展示包。与各自源面相比，两组肋间肌估算体积保留 91.63% 和 90.49%，自交从 0/10 降到 0/5。460 组邻域复查仍有 29 组超过 2 mm，无新增。逐个 GLB 复算、313 条路径重查、胸廓和全身等 4 组视图三档窗口通过。主版 51,767,841 字节，含独立对照共 128,614,174 字节，净增 133,262 字节。

03:17　**第 8 轮 · 体表和颅脑**。补入 4.0 整体皮肤、脑与腔隙 96 项及双眼前房、泪湖 4 项。体表新增 1 包 1,483,547 字节，脑和眼部新增 18 包 3,053,570 字节。已核对此前所有 200 个主版 GLB 和传输包的摘要均未变化。主版 1,237 项、219 包、56,304,958 字节，含对照累计 1,513 项、356 包、133,151,291 字节。四类对数仍为 31/51/14/586。44 项解剖单测、10 组视图三档窗口、分层剥开、中脑水管检索与单显、GLB 复算均通过。

**体表与骨架**　[正面](surface/1440-front.jpg) · [侧面](surface/1440-lateral.jpg) · [背面](surface/1440-back.jpg) · [斜 45°](surface/1440-quarter.jpg) · [手机](surface/390-page.jpg)

**脑与脑室**　[正面](brain-organ/1440-front.jpg) · [侧面](brain-organ/1440-lateral.jpg) · [背面](brain-organ/1440-back.jpg) · [斜 45°](brain-organ/1440-quarter.jpg) · [手机](brain-organ/390-page.jpg)

**大脑表面**　[正面](cortex-organ/1440-front.jpg) · [侧面](cortex-organ/1440-lateral.jpg) · [背面](cortex-organ/1440-back.jpg) · [斜 45°](cortex-organ/1440-quarter.jpg) · [手机](cortex-organ/390-page.jpg)

**大脑深部与间脑**　[正面](core-organ/1440-front.jpg) · [侧面](core-organ/1440-lateral.jpg) · [背面](core-organ/1440-back.jpg) · [斜 45°](core-organ/1440-quarter.jpg) · [手机](core-organ/390-page.jpg)

**脑干与小脑**　[正面](brainstem-organ/1440-front.jpg) · [侧面](brainstem-organ/1440-lateral.jpg) · [背面](brainstem-organ/1440-back.jpg) · [斜 45°](brainstem-organ/1440-quarter.jpg) · [手机](brainstem-organ/390-page.jpg)

**脑室系统**　[正面](ventricles-organ/1440-front.jpg) · [侧面](ventricles-organ/1440-lateral.jpg) · [背面](ventricles-organ/1440-back.jpg) · [斜 45°](ventricles-organ/1440-quarter.jpg) · [手机](ventricles-organ/390-page.jpg)

- 全身组合默认不加载体表和内脏类模型。体表与骨架视图默认用 24% 不透明度显示独立表面，可[剥开](surface/390-peeled.jpg)。[皮肤检查](skin-checks.json)确认 203,382 个三角面、单一闭合体、未检出自交。逐项与其余 1,236 个结构比较，源面及展示面均有 [165 项相交](skin-contacts.csv)，其中骨面 22 项。未按皮肤轮廓修改任何骨、肌肉或管道。该表面不能用于体表定位。
- [全部器官层](organ-surfaces.csv)现有 173 项，9 项未闭合、41 项有自交，9 项包括同分量自交。[535 对交会](organ-contacts.csv)包含组织和腔隙铸型，均原样记录。新增 8 组[表面邻域](organ-adjacencies.csv)，均有交会。不能据此确认腔隙相通。源编号左右相反的上丘臂、小脑幕单侧片段未收录。通用终纹未推断侧别。来源不明或有瑕疵的表面单列[缺项](../../content/anatomy/body/gaps.tsv)和[隔离依据](../../content/anatomy/body/fragment-review.json)。
- 命名与范围核对见[神经解剖](https://www.kenhub.cn/library/jie-pou-xue/shen-jing-jie-pou-xue)、[间脑](https://www.kenhub.cn/library/jie-pou-xue/jian-nao)、[大脑表面](https://www.kenhub.com/en/library/anatomy/topography-of-the-cerebral-hemispheres)、[脑干](https://www.kenhub.com/en/library/anatomy/the-brainstem)、[脑室](https://www.kenhub.com/en/library/anatomy/lateral-ventricles)、[泪器](https://www.kenhub.com/en/library/anatomy/lacrimal-apparatus)。脑和腔隙按区域归入可单独开关的器官层。大脑深部视图默认将双侧大脑白质调至 16% 不透明度。

03:34　**第 9 轮 · 盆底**。4.0 [新增 9 项](../../content/anatomy/body/pelvic.tsv)，5 包 432,206 字节。先固定此前 1,237 项，复核 219 份既有资源及标签完全一致。主版累计 1,246 项、224 包、56,737,164 字节，含独立对照累计 1,522 项、361 包、133,583,497 字节。常规首屏仍为髋骨、骶骨和髂血管，5 包 143,534 字节。45 项解剖单测、图谱四视图和三档窗口、检索定位、源面切换、GLB 逐项复读及 313 条路径重测通过。

**盆底与髂血管**　[正面](floor/1440-front.jpg) · [侧面](floor/1440-lateral.jpg) · [背面](floor/1440-back.jpg) · [斜 45°](floor/1440-quarter.jpg) · [手机](floor/390-page.jpg)

**盆底深层与半透明骨盆**　[正面](floor-deep/1440-front.jpg) · [侧面](floor-deep/1440-lateral.jpg) · [背面](floor-deep/1440-back.jpg) · [斜 45°](floor-deep/1440-quarter.jpg) · [手机](floor-deep/390-page.jpg)

- 增加[上方观](floor-deep/1440-top.jpg)与[下方观](floor-deep/1440-bottom.jpg)。用 `/anatomy?atlas=whole&region=floor&layers=deep&angle=bottom` 打开深层，亦可[聚焦左髂尾肌](floor/390-floor-focus.jpg)。
- 四类按新增结构计为 28→0、14→0、3→0、0→0 对。主版合计 1,235→31、1,525→51、800→14、591→586 对。只修整 8 份肌肉展示面。[各步固定参照](floor-fit.csv)用已处理的邻肌，顺序计数与全部源面对数有别。展示面均为单闭合分量，未检出自交，估算体积保留 91.54% 至 96.69%。新增 12 组表面邻域距离均不超过 0.017 mm，累计 29/472 超过 2 mm，未增加超限项。缺少尾骨独立骨面和逐束止点。另有直肠相关 7 对及腱弓相关 10 对[跨层交会](floor-neighbors.csv)，全部待医学审核。
- [隔离明细](../../content/anatomy/body/hold.json)包含同概念同侧近重合的 6 张网格，另有 3 份右侧源网格在提取主要闭合分量时[隔离极小碎片](../../content/anatomy/body/fragment-review.json)。双侧腱弓按单个源概念归入筋膜层。核对范围参见[盆底肌](https://www.kenhub.com/en/library/anatomy/muscles-of-the-pelvic-floor)、[肛提肌](https://www.kenhub.com/en/library/anatomy/levator-ani)、[尾骨肌](https://www.kenhub.com/en/library/anatomy/coccygeus-muscle)、[复旦大学局部解剖学材料](https://xtjp.fudan.edu.cn/Upload/Files/201804100314393640155.pdf)。所有表面交会及中文译名仍待医学审核。

03:39　**第 10 轮 · 标注与缺项追查**。主版 1,246/1,246、对照 276/276、既有腿和镜像各 260/260 有中文和英文名。主版和对照共有 200 个相同的 FMA 概念，逐一对照中英文名、左右和组织层，未发现不一致。1,522 个条目共 1,322 个不同 FMA。没有变动任何模型包。解剖单测 46 项、离线单测 10 项通过。

- [成对核对](lateral-pairs.csv)按英文去除独立的 left 或 right 后归组，复查中文首字、译名、区域、组织层及深浅。主版 529 对，对照 102 对。另有 [21 项单侧标签](lateral-single.csv)，逐项附说明，选中后也可在网页查看。单侧可能源于不同分部、单侧独有命名或缺少对应文件，未镜像补造。主版 25 个双侧合组、142 个中线或无左右区分的结构和 1 个未标侧别的终纹余项不纳入配对。旧腿[左右对应](leg/leg-names.csv)另查 260 对。以上为技术比对，中文译名与解剖范围待医学审核。
- [名称查找](source-coverage.csv)覆盖 4.0 IS-A、4.0 PART-OF、3.0 的 2,905、1,368、1,523 个概念以及相应文件索引。4.0 PART-OF 的 1,258 个 FJ 均在 IS-A 的 2,234 个 FJ 中。[5 个肺叶的 280 项组成元素](lobe-elements.csv)逐项核对后均为支气管或血管相关标签，主版收录其中 98 项。3.0 另有 5 个独立肺叶网格。各索引中未检出匹配的尾骨、臂丛、正中、尺、桡、迷走神经独立英文标签，颈外静脉只有属支概念。检索结果受英文检索式和版本限制，不能排除其他版本或异名。
- [来源摘要和数量](source-identity.json)可从 [4.0 下载页](https://dbarchive.biosciencedbc.jp/en/bodyparts3d/download.html)的两种树表和 [3.0 发布版](https://dbarchive.biosciencedbc.jp/data/bodyparts3d/20110915/README_e.html)复算。把 `partof_parts_list_e.txt`、`partof_element_parts.txt` 和前述两个源版本输入放在同一目录，运行 `python scripts/anatomy/atlas_terms.py --source "<源目录>"`，4.0 IS-A 的 OBJ 压缩包亦可单独用 `--archive` 指定。

04:06　**第 11 轮 · 残余小片交叉**。主版肌间 31→18、肌骨 51→50、肌管 14→14、管间 586→586。11 项肌肉展示面更新，新增 11 个对象 5,576,939 字节，替换后净减 10,196 字节。两版共 361 包 133,573,301 字节。主版 472 组邻域超 2 mm 仍有 29 组，新增 0。按 313 条走行重测，异常筛查项数量不变。46 项解剖测试、12 项离线测试、7 个视图在 1440、390、320 三档窗口通过。

- [14 处逐项记录](fine-interfaces.csv)和[复算限制](../../content/anatomy/body/fine-interfaces.tsv)包含 6 次沿曲面衰减的局部调整和 8 次微量边缘修整。偏移上限 0.12 mm，刀具余量上限 0.045 mm。逐对排查新接触、分量嵌套、自交、邻域距离及体积变化。毫米小数仅为数值计算结果，未据此指定真实组织间隙。全部待医学审核。
- 发现按整批数据重算时，后加入的体表会改变 3 条手指静脉的局部求解。已将体表、神经解剖补充与盆底分回对应导入阶段，维持其余各轮锁定的展示路径。体表与所有结构的交会仍单查。对照版从 3.0 原包重建，276 个条目和 137 个对象逐一核对一致。

04:16　**第 12 轮 · 双肩交界与窄屏取景**。主版四类 18/50/14/586→18/50/14/582。替换 5 包后生成 9 包，新对象 2,156,198 字节，净增 35,585 字节。主版 228 包 56,762,553 字节，两版 365 包 133,608,886 字节。313 条路径、472 组邻域和已导出 GLB 重查，超过 2 mm 的邻域仍为 29 组。46 项解剖测试、14 项离线测试、8 个视图三档窗口通过。

- [肩部 4 对动静脉](shoulder-paths.csv)分开。只改变两侧旋肱前静脉的展示网格，右侧最大约 0.94 mm，左侧约 0.90 mm。保留其余分支交会的面编号，逐顶点与面中心排查是否有完全被另一结构包围的碎片。右侧一张 8 面孤片原来位于旋肱后动脉网格内，随附近静脉展示面移动。未把它解释为新的解剖分支。
- 按原有交界修整 [4 处肌肉边界](shoulder-muscles.csv)，本步每项估算体积变化小于 0.03%。右三角肌锁骨部的源面是单分量，原展示面 4 个分量变为 3 个。此前修整产生的一枚 4 面碎片约 0.000004 mm³ 随之消失。与体表交会的三角面对数从 131 降至 128。全体表交会仍为 165 项。源网格和肩部动脉均未更改。所有边界待医学审核。
- [390 像素正面](upper/390-front.jpg)与[斜 45°](upper/390-quarter.jpg)把按键放在手指下方。仅全身分层取景预留底部空间，原有右腿与演示布局不变。新增 [WebGL 拖动实测工具](../../scripts/anatomy/atlas_benchmark.mjs)，仅访问本机审核包，按实际绘制帧去重。

04:27　**第 13 轮 · 颈根部与右胸背**。主版 18/50/14/582→17/50/12/582。新增 3 包 1,294,815 字节，净增 3,178 字节，两版共 365 包 133,612,064 字节。复读 GLB、重测 472 组表面邻域与 313 条路径。29 组超过 2 mm，未增加。管道疑似进入肌内的条目由 8 降至 7，骨面筛查仍有 392 对相交。颈部、头深层、躯干深层、躯干和胸廓三个窗口宽度通过。

- [逐项变化](margin-fit.csv)包含三次展示面修整。右胸骨舌骨肌与左头臂静脉、左胸骨舌骨肌与左颈内静脉、右胸髂肋肌与右上后锯肌分开。按原有顶点及三角面中心检查到另一表面的最近距离。正反两个方向都列出 99 分位数、最大值、超过 2 mm 的样本数。这些是表面差异，不追踪组织点位移。三项从修整前展示面到修整后展示面的最大采样距离依次约 3.83、4.56、2.29 mm，反向约 1.90、1.11、2.74 mm。
- 本轮各项分量数未变，相对最初源面均保留约 90% 至 92% 的估算体积。双侧舌骨及胸骨柄的整肌邻域距离不变。右胸髂肋肌无独立目标面记录，边界与端点均待医学审核。

04:35　**第 14 轮 · 左第 4 肋**。主版 17/50/12/582→17/49/12/582。新增 1 包 1,241,876 字节，净增 11,995 字节。主版合计 228 包 56,777,726 字节，含 3.0 为 365 包 133,624,059 字节。逐包解码与 GLB 一致，复测 313 条路径和 472 组距离，超 2 mm 的仍有 29 组。胸廓、躯干及全身组合三档观察窗和上轮审查项回归通过。

- 左第 4 肋与双侧肋间内肌群的展示面交叉由 3,360 对三角面降至 0，按结构仅减少 1 对。[24 个参照面](rib-final.csv)中，该肋的最短距离从 0 变为约 0.04 mm。其余 23 个距离复测变化均小于 0.0002 mm，含远于 2 mm 的参照项。原有分量数 23 不变，本轮体积保留约 99.01%，较源面保留约 90.72%。修整前到修整后的最大采样距离约 4.73 mm，反向约 1.69 mm。未通过分量、体积或间距限制的其他肋骨修整没有采纳。
- 肋间内肌群与最内肌群仍有 113,838 对展示三角面交会，源面是 60,203 对。两面经历局部重剖分，面数对不能代表相交体积。此处未解决，分层与边界优先审核。

04:36　**第 15 轮 · 交会复核**。新增[主版 1,769 对](crossings.csv)和[3.0 对照 142 对](comparison/crossings.csv)可定位记录。1,911 对共 3,426 个局部组，逐项从已导出的展示 GLB 重算三角面数对。两次生成的索引和两张表字节一致。模型与相交统计不变，新增按需读取的定位索引 189,393 字节（仓库原文件），常规首屏不请求。48 项解剖单测、17 项离线单测、2 项分区及镜像浏览器回归通过。

- 在“全身分层”选“交会复核”。按数据版本和组织类型分为 15 组，选结构对后可切换全貌与局部、互换半透明的一侧、单独显示、手动旋转或切回源面。当前版本未列出的组合回到骨盆并提示。每条记录使用两个稳定编号，例为 `/anatomy?atlas=whole&contact=FMA9757~FMA9758&patch=2`，0 表示全貌。页面按需读取只含这两项的相关分包。受保护预览仍需匹配的本地包。
- [桌面动静脉](review/1440-av.jpg) · [手机肌骨](review/390-mb.jpg) · [肋间局部](review/390-rib.jpg) · [胃脾](review/320-organs3.jpg) · [互换](review/320-organs3-switch.jpg)。桌面、390 与 320 宽度检查换组、局部定位、深链接、互换、展开、搜索退出和无效跨版本请求。
- 主版四类为 660 对。另含管骨 392 对、体表 165 对、盆底补充 17 对、器官或腔隙 535 对。3.0 的四类 127 对，器官 15 对。此处的“交会”是几何表面相交或接触，不等于已确认穿模或正常分支。共用任一侧网格顶点的相交三角面对连成一组，按两面包围盒交集的外包范围取景。遇到组织遮挡可互换或旋转，不能据此测量、定位真实止点或规划手术。
- 复算用 `python scripts/anatomy/atlas_crossings.py --models "<包含两版已导出 GLB 的目录>"`。索引与 365 个有序分包哈希绑定，缺少相应结构、混合版本、局部计数不符或越界均会阻止发布该索引。

04:41　**第 16 轮 · 目录响应与本机传输**。保持全部模型字节。全身视图切换标注 6 次、隐藏及还原 6 次，检测按钮身份与目录直接子节点变化。旧版 12 次合计移除或插入 30,216 个节点，新版 0，焦点按钮保留。用同一浏览器分别对两个完整包重复操作，计入同步布局时间，桌面 1,246 项的中位数从 61.20 ms 降至 4.05 ms，窄屏从 59.90 ms 降至 4.10 ms。295 项肩带与上肢分别从 13.10 降至 1.65 ms、14.60 降至 1.60 ms。这是页面更新时间，与 GPU 帧率分开统计。

- 本机回环服务按浏览器请求压缩文本资源。所有文本的响应体共 3,380,623→912,673 字节，33 个文件使用 gzip。逐文件核对还原后的哈希，检查拒绝 gzip 的请求、HEAD 长度和 365 个模型响应，均与清单一致。模型已经独立压缩，仍按原字节传输。常规首屏含页面、脚本、目录与 5 个骨盆分包，在本机压缩传输中合计 621,045 字节，其中模型 143,534 字节。
- 复测可运行 `node scripts/anatomy/atlas_benchmark.mjs "<本机审核目录>" pelvis upper all`。每个视图独立浏览器上下文，窗口 1440×960 和 390×844、DPR 1。首次加载取页面导航起点到工具栏可用且发生 WebGL 绘制后再等两个动画帧。拖动 2.5 秒，仅计实际清屏的不同绘制帧。记录软件提交重绘频率，无法代表屏幕合成、实体手机或公网 R2 性能。

04:49　**第 17 轮 · 全部骨面近接筛查**。逐个枚举主版 393 块肌肉与 6 项肌腱对 203 张骨面的 80,997 组组合，3.0 另有 108 × 82 共 8,856 组。主版按整面最短距离 ≤2 mm 计 1,861→1,850 组，对照 632→630。主版 [11 组](bone-changes.csv)、对照 [2 组](comparison/bone-changes.csv)从 2 mm 内变为外，均在专项参照表之外。两版都没有新增近接或失去全部近接的结构。模型包不变，20 项离线测试通过。

- [主版逐项](bone-neighborhoods.csv) · [对照逐项](comparison/bone-neighborhoods.csv)。主版 17 个结构在两种表面上都没有 2 mm 内的骨面，包括右上睑提肌腱等。肌肉或肌腱可能邻近其他类型组织。这项全量筛查不识别附着点，也不能据此认定悬空。专项距离另有 4 项和 18 项软骨或筋膜参照，不列入骨面筛查。
- 例外需要看分量。3.0 左腰方肌源面最近处为右第 12 肋附近的一枚单三角面，面积约 0.000063 mm²，距离约 0.004 mm。17,994 面的主要分量距同一根肋骨约 41.34 mm，修整后整体约 41.89 mm。保留源面，未将孤片视为附着点。待医学审核。
- 复算用 `python scripts/anatomy/atlas_neighborhoods.py --models "<模型目录>"`，对照加 `--companion`。输入须与同批次 `interfaces.csv`、`target-distances.csv` 一致。先按包围框剔除，再以已检出的交叉、相邻顶点作肯定判据，余项用点到面和斜交边求最近距离。对跨阈值项独立重算，另与 468 和 215 组骨性专项参照逐个比对。表格随最后一轮模型更新，历史快照可在对应提交查阅。

05:02　**第 18 轮 · 两侧大腿与左胸背近接**。主版全骨面筛查的 11 组变化降为 8 组，1,861→1,853 组距离在 2 mm 内。专项 29/472 仍超过 2 mm，未增加。主版四类仍为 17/49/12/582，3.0 对照未改。[6 处展示面](shallow-checks.csv)重新导出，6 包 2,625,730 字节，净增 457 字节。主版 228 包 56,778,183 字节，两版 365 包 133,624,516 字节。下肢、左下肢、躯干深组和胸廓在三档窗口各通过 4 个视角及目录检查。

- 只用半径 3.5 或 2.25 mm 的窗口限定源面恢复范围，先排除固定邻肌的空间，未把窗口本身并入模型。右、左股二头肌长头到股骨的整面距离分别从 4.78、4.82 降为 1.75、1.77 mm，原来为 1.73、1.76 mm。左长肋提肌群到第 4 胸椎从约 2.003 恢复到 1.438 mm，原 13 个分量在展示面仍为 18 个，估算体积仍只约 81.7%，需要重点复查。局部调整两侧腓肠肌外侧头和左颈最长肌。原有分区跟腱 8 项和其他固定参照不变。未调整旧腿、血管或神经。复读 313 条路径和 1,911 对定位记录。两侧斜方肌的候选与其他邻肌冲突，未采用。
- 代码分支首次脱离内容运行几何测试时缺少隔离清单，已将清单读取移入真实源数据加载步骤，仍要求构建时提供。单独复验 22 项离线测试和 48 项解剖测试通过。

05:02　**第 19 轮 · 分离小片和左右侧复查**。主版 1,078 个带左右标记的结构，3.0 有 205 个。只筛选在各自模型的局部 X 坐标中，整个分量均越过对侧 1 mm 的情况。[主版](side-components.csv)涉及 21 个结构 65 个分量，含 40 枚单三角面。[对照](comparison/side-components.csv)涉及 6 个结构 19 个分量，含 6 枚单三角面。原面和展示面分开统计，共用网格只计一次。没有改名、删除分量或更新任何模型包。24 项离线测试通过。

- 五个被筛出的最大分量都来自主版心腔或心脏瓣膜的源名称。侧别按源概念保留，不能用正中面两边的坐标确定心腔归属。上述分量连同其余小片逐个列为待医学审核。
- 对每组跨 2 mm 的变化，按面积最大分量再测。[主版 8 组中 7 组](bone-main-components.csv)仍发生同向变化，双侧肋间外肌群与第 5 胸椎只看最大分量会忽略其他肌束。[对照 2 组中 1 组](comparison/bone-main-components.csv)仍有同向变化，左腰方肌的对侧单片已单列。两种测法均不能定位止点。
- 在全量近接检查后运行 `python scripts/anatomy/atlas_components.py --models "<模型目录>"`，对照另加 `--companion`。先检验参与比较的整面距离，若与近接表不符会中止。

05:30　**第 20 轮 · 查找缺项和跨版本结构**。[27 组提示](../../content/anatomy/body/search-guides.tsv)区分缺模型、主版部分收录、对照版和旧腿教学。搜索[肺叶](search/390-lobes.jpg)从 0 项变为 5 项，点选切至 3.0。搜索[尾骨](search/1440-coccyx.jpg)仍列出 4 块名字含尾骨的肌肉，明确缺独立尾骨。搜索[腓肠神经](search/320-sural.jpg)可转到独立教学页查看合组示意和历史路径提示。两侧各 101 条教学路径可按代码定位，左侧镜像独立编号。主版和对照版的模型数量不因检索提示增加。

- Chrome 在 1440、390 和 320 像素窗口验证了左股神经新标签页定位 L-NRFE、切换左肺上叶及回到右股骨。50 项解剖测试、26 项离线几何测试和 2 项入口回归通过。
- 主版重新从原始包干净构建，各分包与逐项报告一致，清单语义一致，采用重新构建的字段顺序。校正第 14 轮日志中的转录错误，FMA9757 与 FMA9758 从源面的 60,203 对三角面变为展示面的 113,838 对，按导出物和明细复核。两版仍合计 365 包 133,624,516 字节。

05:32　**第 21 轮 · 3.0 对照版局部肌骨交叉**。只对三个开放网格中可验证闭合的最大分量作局部修整。左、右多裂肌各处理 21、23 对，右胸小肌 3 对。[47 对逐项结果](comparison/local-bones.csv)均分开，最近距离 0.012781–0.017455 mm。四类由 46/81/0/0 变为 46/34/0/0。主版和旧腿未动。新导出 3 个展示包 1,198,822 字节，基准面全部保留，对照版 140 包 78,045,155 字节，两版合计 368 包 134,823,338 字节。

- 其他分量共 6,196 个三角面保持原状。三处最大分量估算体积保留率至少 99.93795%，双向最大采样距离 0.249562 mm。自交三角面数对分别从 39、52、60 减为 13、5、7，仍有开放面和自交。肌间相交结构对保持 46，重新三角化后相关面数对 148,476→148,676。上述数值均不表示组织安全距离或医学审核结论。
- 8,856 组骨面排查无新增变化，233 个专项参照仍有 24 个超过 2 mm。两条视神经和器官报告未变。用原始压缩包重新构建，140 个 GLB、压缩分包及结构清单均与增量结果逐字节相同。检查报告的隔离原因键序有差异，逐字段相同，采用干净构建结果。用三种窗口重查[背部](dorsal3)、[胸廓](chest3)、[胸腹](trunk3)。

05:34　**第 22 轮 · 交会投影核验**。复读 368 包，结构对 1,864 组，局部 3,337 组。逐组在三角面上寻找同属两面的点，按 0.001 mm 存储并记录两个三角面下标。[主版 2,973 组](crossing-samples.csv)和[对照版 363 组](comparison/crossing-samples.csv)可显示[交会白环](review/390-rib.jpg)。另用独立的正交投影、重心坐标与线段距离检查每个点，量化后到任一选中三角面的最大距离 0.000805 mm。此精度只用于核查数值转换，网格没有这种医学精度。模型包不变。

- [例外](review/390-exception.jpg)为对照版 BP3-FMA13377 和 BP3-FMA13892 的第 3 组，检测器只报 1 对三角面，其中一面有重合顶点。无法确认实际交点，保留检测记录，取消该组投影。该结构对另有两组可验证的交会。
- 白环为展示面的一处投影，可能位于可见表面之后。切至源面、两项全貌、关闭标注、隐藏一项或单显时取消。Chrome 三种宽度验证上述切换、互换、定位链接、退化面提示、版本隔离及返回分区。50 项解剖测试及 28 项离线测试通过。

05:42　**第 23 轮 · 管道内部和分支排查**。重新枚举主版全部 48,828 对，面相交 591→582 对。动脉间 280、静脉间 142、神经间 52、动静脉 102、动脉与神经 6。[逐对表](tube-pairs.csv)中 503 对能在闭合体上双向计算重叠，79 对至少一侧未通过检查，不提供体积。3.0 只有两条视神经，互不相交。[计算汇总](tube-pairs.json)。32 项离线测试通过，未改资源。

- 同类交会也需要逐条判断。几何上把一个分量完全包含在另一管内时，单看相交面数会漏掉。将每个没有交叉的分量取首面首点，以绕数筛查。原面 4 个、展示面 3 个相关记录，未增加。展示面涉及肋间后动脉群的同一小片与主动脉弓及胸主动脉降段，另有肋间前静脉群小片与半奇静脉。它们在同一结构对内另有交叉面。涉及未通过闭合体检查的分组，保留疑点。
- 左环指与左小指掌侧固有静脉仍有 255 对交叉面，体积估算增加约 0.00000652 mm³，已列出。未据此认定走行或汇合正确。复算用 `python scripts/anatomy/atlas_tube_pairs.py --models "<模型目录>"`，对照版另加 `--companion`。表格跟随最新导出物更新。

06:05　**第 24 轮 · 双侧肩胛区静脉**。按两条相邻动脉共同约束每侧肩胛上静脉，固定与其他静脉交叉的面和位于其内部的顶点。仅调整展示面。[4 对交会](scapular-paths.csv)合计 221 对交叉三角面降为 0，闭合体双向重叠复算为 0，最近表面距离 0.030392–0.040882 mm。主版四类 17/49/12/582 → 17/49/12/578。还剩同类 474 对，动静脉 98 对，动脉与神经 6 对。499 对可测闭合体重叠，79 对未给可靠体积。未新增闭合分量包埋疑点。36 项离线测试通过。

- 右、左最大局部位移为 0.569256 和 0.495895 mm，估算体积比分别为 0.9997759、0.9992569。双侧锁骨和肩胛骨内的[取样数](scapular-bones.csv)保持不变，不能排除原始入骨问题。与右侧 FMA4755 的交叉面数和重叠体积不变，重叠体积占较小体积的比例由 0.078685% 增至 0.078702%。左侧另固定 25 个相邻静脉内的顶点，核对修正前后交叉三角面编号一致。
- 重查 48,828 对管道、313 条走行、472 组骨面参照、皮肤和盆底。保留两版的 1,860 对交会及 3,333 处局部记录，除上述四对外位置与原记录相同，3,332 处有可投影样本。上肢 39 包 6,513,382 字节，其中本轮重新分组 6 包 288,331 字节，净增 24,644 字节。主版 228 包 56,802,827 字节，两版 368 包 134,847,982 字节。

06:11　**第 25 轮 · 逐项医学复核**。[逐条 CSV](review-list.csv)和[结构化清单](review-list.json)含 31 组、3,498 条观察，一项结构可有多条。每条记录可按版本、部位、分组、中文、英文或编号检索，编号已知时提供对应模型链接。四类交叉以外的体表、管道与骨、盆底和器官等仍单独列出。18 条既有大位移、4 段缺失连接、4 项无端点和 53 组参照超限分别可筛选。补入右侧 FMA4755 百分比的正确单位。没有改变几何或审核状态。

- 本机运行 `python scripts/anatomy/atlas_checklist.py` 后，按本文本地预览打包方式生成「打开医学复核清单.cmd」。清单与分包清单指纹必须一致。仅在回环地址提供，清单和页面均不放入站点 dist。下载 CSV 与上表相同。在 1440、390、320 px 逐页核对 146 页与链接，抽查双侧腓肠神经、3.0 眼球、右肩胛上静脉、退化面和普通交会。复现并修复触控时搜索框失焦导致落点偏移。见 [电脑](checklist/1440-start.jpg)、[手机](checklist/390-nerve.jpg)、[窄屏](checklist/320-vein.jpg)。

06:22　**第 26 轮 · 导出复现与取景回归**。重新读取 4.0 原始压缩包的 5,552,864 个源三角面，无缓存重建主版。因重建启动后收紧了相邻静脉保护，先核对修改前的 228 个 GLB 与 228 个分包，再从原始两条静脉重算受影响步骤。最后 1,246 项源面和展示面的全部顶点及面索引逐项相等，结构清单逐字段一致，228 个 GLB 和各分包摘要与最终导出一致。未改动模型。

- 默认构建的 57 种分区或分层视图，按 1440、390、320 px 各测试一次。171 次均无版本串用、意外加载器官或横向溢出。电脑、手机均有正侧背斜四视角，另附三种宽度完整页面。补充 [左髋](hip-left)、[右髋](hip-right)、[左肘](elbow-left)、[右腕](wrist-right)和[独立右下肢](rightleg)。另测 15 类交会、退化面提示及搜索。WebGL 检查使用本地同字节模型包模拟分包服务，不能证明 R2 上有对应资源。
- 本地审核包共校验 368 次逐包 GET，完整的 89 个静态文件路径有摘要校验。损坏容器被拒，正确容器可在模型请求失败后恢复。复核清单的键盘跳转、翻页、所有主链接及触控抽查可用 `node scripts/anatomy/atlas_checklist_test.mjs "<本机审核目录>"` 复验。

06:39　**第 27 轮 · 没有穿过表面的小片**。修整后两个表面不相交，仍可能有一片完全在另一个表面内。对原面及展示面分别枚举主版 279,816、对照 14,850 组肌肌、肌骨、肌管结构对。读取原有全配对表，在有交叉的结构对上重新计算相交面下标并核对计数，排除每个实际穿过参照面的分量。其余分量首点绝对绕数超过 0.5 时再检查极值点和面心，方向、孔洞、重叠边界均可能造成误判。闭合、开放和反向合成网格与 libigl 比对通过。复算用 `python scripts/anatomy/atlas_enclosures.py --models "<模型目录>"`，独立版加 `--companion`。离线单测 40/40。

| 数据 | 原面疑点记录 | 展示面疑点记录 | 展示面涉及的结构对 | 其中整对无表面交会 | 原面未见同方向信号 |
|---|---:|---:|---:|---:|---:|
| [4.0](muscle-inclusions.csv) | 1,257 | 92 | 39 | 62 条涉及 30 对 | 55 条涉及 28 个方向 |
| [3.0](comparison/muscle-inclusions.csv) | 131 | 43 | 19 | 24 条涉及 11 对 | 25 条涉及 12 个方向 |

- 方向指哪个结构的小片落在另一个结构内。切开后形成独立分量，本来相交的局部可能变成这种信号。原面没有同向信号不能证明本轮才出现重叠。四类原计数仍有效，**不能用表面交叉归零宣称没有内部重叠**。没有删除、平移或隐藏这些疑点。
- [4.0 复核](inclusion-depths.csv)和[3.0 复核](comparison/inclusion-depths.csv)另按首面下标提取每个分量，再与完整参照做三角形相交，135 项分量本身均无交叉面。用所有顶点和面心检查快速绕数及到参照三角面的最近距离。0.01 mm 用于筛除近面数值不确定性。134 项至少有一个绝对绕数过半且离面超过此值的样本。结果不代表实体体积、组织安全距离或真性病变。
- 主版闭合正向 69 条、负向 13 条、其余 10 条。对照版 38、1、4 条。负向边界可能代表空腔。整对没有表面交叉、分量闭合正向、参照通过网格体积测试且未检出自交者分别 31、3 条，优先复核。例为右侧 FMA22744 与 FMA32547、左侧 FMA22745 与 FMA32548，分离小片分别 172、164 个三角面，最远取样距离约 2.45 mm。
- [医学复核清单](review-list.csv)增至 3,633 条、32 组。选择「分量内部疑点」按结构打开。旧交会链接的白环仅指相交三角面，不能定位不相交的小片。模型包和原审核状态不变。

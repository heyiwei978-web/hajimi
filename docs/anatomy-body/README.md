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

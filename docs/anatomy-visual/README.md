# 膝关节图谱材质与整膝核验

[后续的肌腱衔接和轮廓复核](junctions/README.md)记录双侧表面渐变、移开肌肉后的轮廓处理及同镜头对照。下文留存首轮材质版的做法与数据。

**解剖教学示意，非患者模型，待医学审核。** 教学材质示意，非 MRI/组织学测量。仅供研究教学，禁用于诊疗、测量或手术规划。

[进入左膝教学](https://hajimi-git-feat-anatomy-knee-heyiwei978-1117.vercel.app/anatomy) · [原分割](https://hajimi-git-feat-anatomy-knee-heyiwei978-1117.vercel.app/anatomy?atlas=mri&quality=native) · [独立右膝](https://hajimi-git-feat-anatomy-knee-heyiwei978-1117.vercel.app/anatomy?atlas=long) · [120 项逐条清单](../anatomy-coverage.md) · [量化结果](checks.json) · [设计依据](design-contract.md)

从工作站「学习 → 骨科解剖」进入。按「纯色」关闭材质，按「材质」恢复，保持当前镜头、选中项和透明度。按「展开」旋转或双指缩放，按「收起」或 Esc 回到分层控件。「原分割」另行关闭补建、定位示意和之前的教学轮廓修饰。矢状面保留标签原色。手机先加载轻量版，桌面默认原密度。

## 整膝同机位对照

Windows Chrome 的 WebGL 画面，旧版为 `9718247`。两版使用相同的浏览器窗口、模型密度、观察方向、层和相机参数。图中关闭标注以免高亮影响颜色。截图来自本地构建。预览地址可能要求登录。

| 机位 | 上一版 | 本轮 |
| --- | --- | --- |
| 桌面正面 | ![桌面正面旧](before-1366-whole.jpg) | ![桌面正面新](after-1366-whole.webp) |
| 桌面后面 | ![桌面后面旧](before-1366-rear.jpg) | ![桌面后面新](after-1366-rear.webp) |
| 手机正面 | ![手机正面旧](before-390-whole.jpg) | ![手机正面新](after-390-whole.jpg) |
| 手机后面 | ![手机后面旧](before-390-rear.jpg) | ![手机后面新](after-390-rear.jpg) |
| 独立右膝 | ![右膝旧](before-1366-long.jpg) | ![右膝新](after-1366-long.webp) |

[桌面入口](after-1366-start.webp) · [手机入口](after-390-start.jpg) · [左膝展开](after-1366-immersive.jpg) · [右膝长段手机展开](after-390-large-long.jpg) · [原分割](after-1366-original.webp) · [矢状切面](check-current-cut.jpg)

| 分层 | 桌面 1366 × 920 | 手机模拟 390 × 844 |
| --- | --- | --- |
| 内侧 | [整膝](after-1366-inside.webp) | [整膝](after-390-inside.jpg) |
| 外侧 | [整膝](after-1366-outside.webp) | [整膝](after-390-outside.jpg) |
| 关节内 | [交叉韧带](after-1366-front.webp) · [平台与半月板](after-1366-plateau.webp) | [交叉韧带](after-390-front.jpg) · [平台与半月板](after-390-plateau.jpg) |
| 伸膝装置 | [旧](before-1366-extensor.jpg) · [新](after-1366-extensor.webp) | [旧](before-390-extensor.jpg) · [新](after-390-extensor.jpg) |
| 旋转后放大核验 | [旧](before-1366-rotation.jpg) · [新](after-1366-rotation.webp) | [旧](before-390-rotation.jpg) · [新](after-390-rotation.jpg) · [伸膝装置交界](after-390-large-zoom.jpg) |

[肌腱层关闭后看股外侧肌](after-1366-vl.jpg) · [股内侧肌](after-1366-vm.jpg) · [骨面](after-1366-skeleton.webp) · [后方韧带](after-1366-posterior.webp) · [关节囊](after-1366-capsule.webp) · [滑囊](after-1366-bursae.webp) · [血管和神经](after-1366-back.webp)

## 四轮观察与取舍

1. 先检查股内侧肌、股外侧肌、股四头肌腱、髌韧带、股骨和髌骨。[第一版](r1-1366-extensor.jpg)看到了斜向肌束和纵向腱纹，但骨面颗粒重，腱的色带过亮。
2. 降低骨面起伏，调整照明，补上各肌肉和肌腱的方向。冷蓝软骨、深青半月板和紫灰韧带分开。复核[独立右膝](r2-1366-long.jpg)时，发现按单个邻近点提亮会出现圆斑。
3. 改为沿相邻区域渐变。[第三版](r3-1366-extensor.jpg)曾试用横截面细纹，在股内侧肌转角出现散斑，舍弃了这种采样。
4. 保留沿走向的双投影，投影过渡和肌束朝向视线处衰减细纹。窄画布去掉第二组高频采样。收窄上一版边缘处理范围，保留 MSAA、细线保护与原分割对照。未改动几何资产。

## 方向与证据范围

[材质程序](../../js/anatomy-materials.mjs)在本地创建一张 512 × 512 的可重复纹理，几种尺度的带状变化与独立的骨面明暗共用这张纹理。颜色、片元法线和反射粗糙度随组织变化。光照可随相机改变，纹理位置由对象坐标确定。肌腱和髌韧带均用银蓝色。支持带、囊膜等多方向薄层仅作低对比非定向处理。指示线和小血管不画肌束。未使用私人图片中的像素、闭源纹理、图标或模型。

- 伸膝装置按图 493、494、497 和[股四头肌与伸膝装置](https://pmc.ncbi.nlm.nih.gov/articles/PMC2772911/)、[肌腱分层研究](https://pmc.ncbi.nlm.nih.gov/articles/PMC5095096/)核对。股内侧肌和股外侧肌向髌区的走向相反。左膝 SPL12 与补建 EDQT 最近顶点约相距 16.2 mm，因此未绘制两者的交汇或虚构延续。
- 按图 493、497、498 及[鹅足解剖研究](https://pmc.ncbi.nlm.nih.gov/articles/PMC5908566/)复核内侧转弯。左膝缝匠肌、半腱肌腱、股薄肌腱和右膝独立缝匠肌分别给出沿途偏移。左右来源的侧向轴单独确定。
- 按图 497、498、[腓肠肌内侧头研究](https://pmc.ncbi.nlm.nih.gov/articles/PMC9644967/)和[比目鱼肌研究](https://pmc.ncbi.nlm.nih.gov/articles/PMC5910694/)限制解释范围。不同区域可有不同羽状角。这里只表现整体走向，不能据此读出局部羽状角、实际纤维数或组织学状态。
- 在两套独立模型里分别取上下截面中心和相邻表面的走向，逐一设置肌肉和腱的轴向、张开程度。共用 61 组方向设置，包含 35 个肌肉标签以及有明确大致走向的腱和韧带。方向参数和宽度均为教学设计值。左膝股二头肌保留合并标签。
- 对 13 对肌腱邻接关系，取肌肉表面到配对腱最近顶点距离在最小值加 2 mm 以内的点。沿点云第一主轴取两端各 15% 的均值，按毫米取整形成短段。靠近该段时，肌束分层提亮。该范围仅控制色泽，不能据以判断同一标本的真实邻接、附着或边界。部分配对腱为教学重建。

## 颜色和运动核验

在浏览器内为测试生成深度遮挡掩膜，向内缩两像素，读取相同视图截图中三个组织的 sRGB 中位数，转到 D65 Lab 计算 ΔE76。下列是实测像素差异，受光线、背景和透明度影响。未设医学合格阈值。

| 同框组织 | 未高亮时骨与腱 | 未高亮时骨与韧带 | 未高亮时腱与韧带 | 选中腱或韧带，最小两两差 | 韧带 60% 不透明，最小两两差 |
| --- | ---: | ---: | ---: | ---: | ---: |
| [外侧](after-1366-lateral.webp) SPL97、42、33 | 21.1 | 35.8 | 24.3 | [21.1](check-current-lateral-label.jpg) | 13.3 |
| [内侧](after-1366-medial.webp) SPL96、47、34 | 18.0 | 32.0 | 29.9 | 18.1 | [18.0](check-current-medial-alpha.jpg) |

两种视窗分别选中股内侧肌、股四头肌腱、髌韧带、髌骨。四项高亮时髌骨与股四头肌腱的最小色差为 26.7，与髌韧带为 34.9。把选中项调为 60% 不透明时分别降至 14.9 和 25.7。薄组织与后方颜色会混合，可用纯色或单显复核。

用相同机位的材质图减去纯色图，取亮度差，扣除标准差为 5 像素的高斯低频分量。在旋转前后按同一顶点重投影采样，再以固定屏幕像素作对照。保留面向视线且两次投影都在对应结构掩膜内的样本。下表为 Pearson 相关系数，仅作本次画面稳定性检查。样本量和固定像素结果见[原始指标](checks.json)。

| 视窗 | 实际转角 | 股内侧肌 | 髌韧带 | 股四头肌腱 | 髌骨 |
| --- | ---: | ---: | ---: | ---: | ---: |
| 1366 | 14.24° | 0.963 | 0.965 | 0.960 | 0.851 |
| 390 | 14.25° | 0.943 | 0.951 | 0.937 | 0.789 |

## 功能与开销

- 两种视窗均从 /study 打开 /anatomy，逐项搜索、读取标注，并在可见像素处用实际页面的射线点选。各 138/138，通过的编号、标注、可见像素计数与[上轮记录](../anatomy-edges/picks.json)逐行一致。图 493–499 范围内去重 120/120 可定位，含 40 项 MRI 分割、38 项原创教学重建、27 项表面标志、15 项方位或路径等示意。图 499 超出膝周范围的 17 项仍在清单中说明。
- 材质与纯色切换不改变 48 个 SPL 标签的位置、法线与索引摘要。两档各往返两次，进入原分割后 48/48 逐字节恢复。上轮教学版的[轮廓校正](../anatomy-edges.md)仍可独立关闭。
- 新增的按需材质模块为 11,183 字节，本地 gzip 4,476 字节，无外部纹理请求。所有模型文件不变。手机整膝 11 个几何与校正请求共 4,837,881 字节，桌面原密度共 23,198,059 字节。以上不含页面与查看器。首页、书写台和学习页进入图谱前均未请求三维资源。
- 本地 Windows Chrome、RTX 4060 Ti、回环服务，每档三个新浏览器上下文。390 × 844、DPR 2 的轻量版首帧提交为 399–1,452 ms，中位 481 ms，切原密度中位 749 ms。1366 × 920、DPR 1 的原密度首帧提交为 966–1,029 ms，中位 1,004 ms，切轻量中位 155 ms。拖动时 WebGL 帧提交约 59–60 次/秒。未测手机硬件、Safari、公网或 GPU 实际上屏帧率。
- Node 22 下 `npm ci` 后可用 `npm run build:local`。从项目目录运行 `python -m http.server 4173 --bind 127.0.0.1 --directory dist`，访问 [本地入口](http://127.0.0.1:4173/anatomy/)。静态服务器不模拟线上路由和登录。按站点路由验收使用 `node --test --test-name-pattern="骨科解剖" e2e/site.test.cjs`。
- 本地 505 项单元与运行测试、13 项解剖浏览器测试、lint、常规及本地构建通过。审计 0 阻塞，保留两条既有提示。Khronos 校验 33 个模型，0 错误、0 警告、0 提示。320 与 390 宽度模拟触控复核单指旋转、双指缩放、图版筛选和直达链接。专项覆盖原分割、剖面、弱网及 WebGL 不可用、下载失败与只读跳转。全站浏览器套件另见 PR 核验记录。

## 来源、许可和限制

左膝基于 [SPL Knee Atlas 2015](https://www.openanatomy.org/atlas-pages/atlas-spl-knee.html)，Jen Richolt、Marianna Jakab、Ron Kikinis，Brigham and Women’s Hospital 的 Surgical Planning Laboratory。[完整权利声明](NOTICE.txt)随截图保留。[源清单](../../content/anatomy/spl/manifest.json) · [教学补建和依据](../../content/anatomy/spl/teaching.json) · [边缘校正](../../content/anatomy/spl/edges.json)。

右膝为 [Universiti Malaya 独立下肢模型](https://doi.org/10.22452/RD/5T6TZ7)，Jeevaraaj N Vivekanandan 和 Juliana Binti Usman，2026，[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)。使用既有选取、重定向、减面后的[右侧模型](../../content/anatomy/context/manifest.json)，添加教学材质和灯光。两名来源主体未做配准或混拼。全身和旧版骨肌仍为独立的 [BodyParts3D](https://dbarchive.biosciencedbc.jp/en/bodyparts3d/lic.html) 场景。

私有参考图仅用于视觉目标核对。书中图版只用于核对位置和层次。原书、书中插图、私人截图和第三方软件资产均未引入。保留了 MRI 采集上下断面、股外侧肌与补建腱的间隔、薄层锯齿和局部开放边。纹理可帮助辨认组织，未增加解剖精度或真实结构数量。仍需负责人复核纤维走向示意、层次、附着、变异及教学使用范围。

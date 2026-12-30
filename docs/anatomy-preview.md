# 骨科解剖教学预览 · 4.0 轻量版

本文记录初版。当前的双侧髂胫束、观察方向和透视点选见[膝周观察与核验](anatomy-inspection.md)。

当前膝部默认加载较密的 3.0 网格，本文记录 4.0 轻量版和全身概览。可用 `/anatomy?quality=lite` 打开轻量版。新版体积、操作、原始网格和同角度截图见 [膝部精细度对照](anatomy-detail.md)。

**解剖教学示意，非患者模型，待医学审核。** 这是通用成人男性模型。负责人仍需复核结构对应、左右侧别、中文译名、简化质量和教学范围。严禁用于患者测量、诊断或手术规划。

## 查看与复核

在「学习 → 骨科解剖」点「轻量 4.0」，也可在原版构建打开 `/anatomy`。默认右膝。切换全身骨架后，点击膝部附近的骨骼，再点「进入右膝详情」或「进入左膝详情」。其他部位仅供骨性定位。勾选肌肉可叠加观察，关闭骨骼可单看肌肉。选中结构后可隐藏、单独显示或调整不透明度。触屏可拖动和双指缩放。

| 390 × 844 全身定位 | 390 × 844 右膝 |
| --- | --- |
| ![全身骨架定位](anatomy-preview/390-body.jpg) | ![点选右髌骨](anatomy-preview/390-right.jpg) |

![左膝骨肌叠加及髌骨来源](anatomy-preview/1366-muscle.jpg)
![左股内侧肌高亮](anatomy-preview/1366-selected.jpg)

上图来自首次提交 4.0 模型时的 Chrome 本地构建。目录支持中英文名、FMA 和 BP。已登记的编号可只读定位，例如 `/anatomy?structure=FMA24477` 选中右胫骨，详情提供既有 Schatzker 分型的普通链接。未知编号回到右膝。页面不读写病历，不填充查体、诊断或手术指征。

- 全身有 48 个可选骨性条目，包括按组选择的肋骨、手足骨等。每侧膝部可选股骨、胫骨、髌骨、腓骨和 12 个肌肉条目。目录共 72 项，涉及 230 个不重复的源元素。
- 每侧肌肉包括股直肌、股外侧肌、股内侧肌、股中间肌、缝匠肌、半腱肌、半膜肌、股二头肌长头与短头、腘肌、腓肠肌内侧头与外侧头。选中时改变颜色。非选中肌肉默认 65% 不透明。透明表面可能出现排序伪影，可用单显复核。
- 前后交叉韧带、半月板、其他区域精细结构待补。暂不提供起止点、神经支配等解说。页面只链接 [SPL Knee Atlas](https://www.openanatomy.org/atlas-pages/atlas-spl-knee.html) 供研究参考，没有混入其他个体的几何。

## 来源与转换

BodyParts3D, © The Database Center for Life Science licensed under [CC Attribution 4.0 International](https://creativecommons.org/licenses/by/4.0/)

[官方下载](https://dbarchive.biosciencedbc.jp/en/bodyparts3d/download.html) · [README](https://dbarchive.biosciencedbc.jp/data/bodyparts3d/LATEST/README_e.html) · [官方许可](https://dbarchive.biosciencedbc.jp/en/bodyparts3d/lic.html) · [旧 OBJ 文件头许可更正](https://dbarchive.biosciencedbc.jp/update_histories/180)

使用 BodyParts3D 4.0 **IS-A** 的 [结构表](https://dbarchive.biosciencedbc.jp/data/bodyparts3d/LATEST/isa_parts_list_e.txt)、[ELEMENT 表](https://dbarchive.biosciencedbc.jp/data/bodyparts3d/LATEST/isa_element_parts.txt) 和 [OBJ 包](https://dbarchive.biosciencedbc.jp/data/bodyparts3d/LATEST/isa_BP3D_4.0_obj_99.zip)。同一 FMA 在 PART-OF 的 BP 可能不同。本次仅按 IS-A 解析。源包 142,717,267 字节，未放入仓库。具体文件名、输入及输出 SHA-256、各元素包围盒、三角面数、授权与审核状态见 [来源清单](../content/anatomy/manifest.json)。

| 选择项 | IS-A BP | 实际 ZIP 成员 | 源顶点记录 → 唯一位置 | 局部三角面 | GLB 节点与页面详情 |
| --- | --- | --- | ---: | ---: | --- |
| 右髌骨 | BP8390 | `isa_BP3D_4.0_obj_99/FJ3381.obj` | 178 → 155 | 306 | FMA24486 |
| 左髌骨 | BP8378 | `isa_BP3D_4.0_obj_99/FJ3275.obj` | 180 → 157 | 310 | FMA24487 |

1. [选择表](../scripts/anatomy/selection.json) 按 FMA 核对英文名、BP 与元素映射。每个元素只属于一个目录项，复合结构分别解析其组成文件。膝部另核对每个 OBJ 头的 File、Concept 和 Representation ID。全身与局部使用互斥的模型。
2. 对照文件头的毫米边界和实际顶点。正面观察时模型右侧在负 X、左侧在正 X。源数据 Z 向上，前方为负 Y。转换为 glTF 米制坐标 `(x, z, -y) / 1000`，保持相对位置。两侧使用各自的官方文件，转换与渲染均不镜像。部分官方肌肉左右高度对称，左侧文件名带 M，不能据此声称独立采集或比较个体双侧差异。
3. 合并重复顶点，按各元素面数分配简化目标，每个元素目标至少 72 面。全身每条目目标 1,600 面，膝部 15,000 面，低于目标时保留源面。局部八块骨的转换顶点集合已逐个与源 OBJ 比对，一致。局部视野聚焦膝部，完整骨干可缩小查看。三维按索引重算法线、分层着色。二维为同一骨骼的正交投影，不模拟医学影像。

## 体积与测试

| 模型 | GLB 字节 | 三角面 | 对应骨骼投影 WebP 字节 |
| --- | ---: | ---: | ---: |
| 全身骨架 | 837,568 | 67,486 | 38,484 |
| 右膝骨骼 | 76,908 | 6,214 | 13,074 |
| 右膝肌肉 | 565,312 | 46,546 | — |
| 左膝骨骼 | 78,300 | 6,330 | 13,270 |
| 左膝肌肉 | 565,296 | 46,546 | — |

以下体积和测试对应首次 4.0 构建。右膝两层合计 642,220 字节，左膝 643,596 字节。默认只取右膝骨骼。自托管 Three.js 0.180.0、加载器、控制器与查看器模块合计 915,995 字节。五个 GLB、三个投影、构建后的来源清单和查看器模块合计 3,183,599 字节，均按文件原始字节统计。模型和引擎按需加载，`/assets/` 文件名包含内容摘要，CSS 与页面脚本使用站点版本参数。构建不更改 CSP 或授权规则。

- Khronos glTF Validator `2.0.0-dev.3.10` 检查 5 个构建产物，0 错误、0 警告。结构测试校验哈希、层、侧别、节点、骨骼边界、三角面和区域体积。
- 390 与 1366 像素宽度分别核对学习入口、目录、双侧髌骨画布点选、全身定位、骨肌切换、可见性、恢复、只读分型和首页及书写台请求。省流模式、WebGL 不可用、模型失败时可查二维图与目录。静态投影不做三维高亮或测量。
- Windows 无头 Chrome，桌面 RTX 4060 Ti，左膝两层叠加，连续鼠标拖动约 2.6 秒，两种视窗均记录到约 60 次绘制/秒。测量按相邻 WebGL 绘制调用分组，另核对滚轮前后画面发生变化。真实手机帧率、触感和持续使用功耗仍待实测。以上为技术检查，医学验收仍待负责人签字。

## 本地复现

使用 Node.js 22。仓库已有小型预览资产，日常构建无须 Python 或原始下载包。

```sh
npm ci --ignore-scripts --no-audit --no-fund
npm run build
python -m http.server 4173 --bind 127.0.0.1 --directory dist
```

浏览器访问 `http://127.0.0.1:4173/anatomy/`。简单静态服务器仅供直达页面，跨路由回归使用 `npm run test:browser`，需 Playwright Chromium 或设置 `CHROMIUM_EXECUTABLE_PATH` 指向现有 Chrome。发布用构建使用 `npm run build`。

如需复核转换，将上述三个官方输入文件置于仓库外的 `../bp3d`，核对清单散列后在 Python 3.12 独立环境运行。

```sh
python -m pip install -r scripts/anatomy/requirements.txt
python scripts/anatomy/convert.py ../bp3d --inspect
python scripts/anatomy/convert.py ../bp3d --out ../bp-preview
```

保留仓库外的结果供比对。不同平台的数值库或 WebP 编码器可能产生二进制差异。数据版本、归属或几何变化均需重新核验。

# 左膝教学版的轮廓与图版核验

**解剖教学示意，非患者模型，待医学审核。** 仅供研究教学，禁用于诊疗、测量或手术规划。

[打开整膝](https://hajimi-git-feat-anatomy-knee-heyiwei978-1117.vercel.app/anatomy) · [查看源面](https://hajimi-git-feat-anatomy-knee-heyiwei978-1117.vercel.app/anatomy?atlas=mri&quality=native) · [120 项状态表](anatomy-coverage.md) · [逐项点选记录](anatomy-edges/picks.json) · [上一版记录](anatomy-teaching.md)

从「学习 → 骨科解剖」进入。用整膝下方的菜单看各层，或用目录按图版、中文、英文、编号定位。手机默认轻量，桌面默认原密度。**“原密度”控制取样密度，“原分割”关闭全部教学补建、位置示意和本轮边缘校正。** 原分割与矢状面始终可独立检查。扫描上下界仍然可见。

| 桌面 · 1366 × 920 | 390 × 844，DPR 2 |
| --- | --- |
| ![桌面教学](anatomy-edges/new-1366-start.jpg) | ![手机教学](anatomy-edges/new-390-start.jpg) |

## 轮廓改善与保留的缺口

上一轮 [e571c47](https://github.com/heyiwei978-web/hajimi/tree/e571c47) 已经使用多重采样和小视窗超采样。核对原始索引后，股骨 SPL95 有 418 条单邻面边，股二头肌腱 SPL42 有 2,908 条，髌骨关节软骨 SPL86 有 1,210 条。重复坐标处可能有多个索引。仅按相同坐标重计，SPL42 有 32 条单邻面边和 25 条多邻面边，仍有绕序不一致。原分割全部保留。没有给开放边封口、整层翻面、凭空延长截面或生成纤维。

1. **法线与采样**　只合并相同坐标、法向相容的照明信息。邻接法向点积小于 0.67 时跳过局部照明平均。教学画面在光照后用四对相反方向的采样判断孤立高反差点。取样半径受模型投影 0.50 mm 和 4 个渲染像素双重限制。沿一个方向延续的窄线保留更多原色。该步骤影响屏幕边缘锐度，未写入 GLB 或拾取网格。
2. **软组织**　以每个源面片的包围盒向外扩 0.16 mm，按 0.55 mm 网格检查相邻标签。接触候选面片、非流形和开放边、扫描端 |y| ≥ 56.5 mm 以及各已登记锚点 1.5 mm 邻域锁定。游离部分只做有限正反向校正并按 0.02 mm 存差值。面法向变化超过约 20° 或面积不在原面的 72% 至 132% 内时撤销对应顶点的校正并复查。定位保护只涵盖已登记位置，不意味着已确定完整附着足印。
3. **源面保留**　四块骨、四个软骨标签、两块半月板的顶点位移均为零。只在教学索引中略去离散、包围盒对角线 ≤ 1 mm 且未触发保护的肌腱小片。没有用相邻网格填补。切回原分割，两档分别连续往返两次，48 个标签的位置、法线和面索引缓冲区 SHA-256 均与首次进入原分割时相同。
4. **限制**　大收肌腱上段的镂空、股二头肌腱侧缘较大的凹凸、髌骨软骨薄缘和胫神经局部断续仍能看见。真实突起、采集截断与分割误差未必能单凭模型区分。只校正可控制的部分。没有新的高分辨率扫描，也没有证据证明解剖精度提高 100 倍。

| 版本 | 重复坐标对候选 | 移动的去重软组织顶点 | 最大位移 | 教学略去的离散面 | 额外校正包 |
| --- | ---: | ---: | ---: | ---: | ---: |
| 原密度 | 22,858 | 25,430 | 0.142829 mm | 186 | 152,848 B |
| 轻量 | 6,277 | 17,401 | 0.145602 mm | 12 | 70,737 B |

最大位移衡量保留面的对应顶点，未将被略去的小片纳入。连通和几何规则见 [生成脚本](../scripts/anatomy/edges.py)及[逐结构摘要](../content/anatomy/spl/edges.json)。各标签之间的保守保护只约束这次增量，不排除原分割、教学补建或位置符号之间原有的相叠。

## 同镜头实拍

在同一构建内用 e571c47 的查看器和本轮查看器分别载入相同标签，记录镜头坐标、缩放、屏幕尺寸和可见编号，逐一比对。四组整层使用放大两档的 1.5625× 镜头，后三组用原有单显自动适配。图中放大只用于检查。基线查看器在隐藏标注后仍会略微提亮所选组织，新版同步取消提亮，单显无这项差别。此处为实际 Chrome 截图，未后期锐化。

| 观察对象 | 原查看器 | 本轮 |
| --- | --- | --- |
| 内侧 | ![对照内侧](anatomy-edges/former-1366-medial.jpg) | ![本轮内侧](anatomy-edges/present-1366-medial.jpg) |
| 外侧 | ![对照外侧](anatomy-edges/former-1366-lateral.jpg) | ![本轮外侧](anatomy-edges/present-1366-lateral.jpg) |
| 平台 | ![对照平台](anatomy-edges/former-1366-plateau.jpg) | ![本轮平台](anatomy-edges/present-1366-plateau.jpg) |
| 血管神经 | ![对照血管神经](anatomy-edges/former-1366-back.jpg) | ![本轮血管神经](anatomy-edges/present-1366-back.jpg) |
| 股骨 | ![对照股骨](anatomy-edges/former-1366-SPL95.jpg) | ![本轮股骨](anatomy-edges/present-1366-SPL95.jpg) |
| 股二头肌腱 | ![对照股二头肌腱](anatomy-edges/former-1366-SPL42.jpg) | ![本轮股二头肌腱](anatomy-edges/present-1366-SPL42.jpg) |
| 髌骨关节软骨 | ![对照髌骨关节软骨](anatomy-edges/former-1366-SPL86.jpg) | ![本轮髌骨关节软骨](anatomy-edges/present-1366-SPL86.jpg) |

| 390 像素轻量版 | 原查看器 | 本轮 |
| --- | --- | --- |
| 内侧 | ![对照内侧](anatomy-edges/former-390-medial.jpg) | ![本轮内侧](anatomy-edges/present-390-medial.jpg) |
| 外侧 | ![对照外侧](anatomy-edges/former-390-lateral.jpg) | ![本轮外侧](anatomy-edges/present-390-lateral.jpg) |
| 股二头肌腱 | ![对照股二头肌腱](anatomy-edges/former-390-SPL42.jpg) | ![本轮股二头肌腱](anatomy-edges/present-390-SPL42.jpg) |

### 屏幕边缘的变化

在无损 PNG 上，取旧版或新版任一 RGB 通道 3 × 3 邻域跨度大于 65 的像素并集。在同一个集合内，计算四邻域拉普拉斯绝对值的三通道均值。桌面取画面中央宽 80%、高 78%，移动端宽 72%、高 71%，单显的宽度再限至 60% 以去除按钮。表中为 8 位色阶单位。文档图为相同机位另存的 JPEG。这个量对高频毛刺和锐度都敏感，降低也可能来自边缘变柔，不能用于推断解剖误差。

| 观察对象 | 桌面前 → 后 | 390 前 → 后 |
| --- | ---: | ---: |
| 内侧 | 57.84 → 34.08 | 55.79 → 33.13 |
| 外侧 | 59.55 → 34.76 | 57.22 → 34.47 |
| 后方血管神经 | 62.02 → 34.90 | 64.07 → 37.05 |
| 胫骨平台 | 58.90 → 36.07 | 58.45 → 33.69 |
| 股骨 | 75.01 → 43.49 | 96.66 → 66.68 |
| 股二头肌腱 | 62.34 → 29.95 | 92.44 → 65.67 |
| 髌骨关节软骨 | 65.18 → 33.07 | 96.32 → 69.36 |

另以冷蓝色像素检查轮廓。桌面内侧大收肌腱区域蓝色像素从 6,625 变为 6,581，四邻域轮廓跳变从 1,090 降至 953。外侧股二头肌腱区域从 31,326 变为 31,554，跳变从 1,744 **增至 1,776**，孤立连通区由 33 降至 26。两处取样分别为左上角 (286, 0) 至 (383, 170) 和 (432, 0) 至 (555, 458)，右下界不含。筛选 B−R > 22、B−G > 9、G−R > 10、B > 78。按颜色取样可能包含相邻蓝色组织。外侧大尺度轮廓没有统一变短。原分割同镜头开标注复查时，桌面帧一致，390 视窗 720 × 710 图像的 2 个像素出现色差。

## 整膝各层与上一版对比

保留骨与肌腱的色差。将两侧髌支持带做成顺着髌缘变宽、向邻近结构渐收的半透明薄片。滑囊压薄并收窄边缘，仅示潜在间隙。调整腘斜韧带的斜向展开和腘弓状韧带的分支尺度。厚度、透明度和显色服务于教学，未声称测得真实厚度。

| 角度 | e571c47 | 本轮 |
| --- | --- | --- |
| 前面 | ![旧前面](anatomy-edges/old-1366-whole.jpg) | ![新前面](anatomy-edges/new-1366-whole.jpg) |
| 后面 | ![旧后面](anatomy-edges/old-1366-posterior.jpg) | ![新后面](anatomy-edges/new-1366-posterior.jpg) |
| 浅层滑囊 | ![旧浅层滑囊](anatomy-edges/old-1366-bursae.jpg) | ![新浅层滑囊](anatomy-edges/new-1366-bursae.jpg) |

| 视图 | 桌面 | 390 像素轻量 |
| --- | --- | --- |
| 前面 | ![桌面前面](anatomy-edges/new-1366-whole.jpg) | ![移动前面](anatomy-edges/new-390-whole.jpg) |
| 后面 | ![桌面后面](anatomy-edges/new-1366-posterior.jpg) | ![移动后面](anatomy-edges/new-390-posterior.jpg) |
| 内侧 | ![桌面内侧](anatomy-edges/new-1366-medial.jpg) | ![移动内侧](anatomy-edges/new-390-medial.jpg) |
| 外侧 | ![桌面外侧](anatomy-edges/new-1366-lateral.jpg) | ![移动外侧](anatomy-edges/new-390-lateral.jpg) |
| 胫骨平台 | ![桌面胫骨平台](anatomy-edges/new-1366-plateau.jpg) | ![移动胫骨平台](anatomy-edges/new-390-plateau.jpg) |
| 浅层滑囊 | ![桌面浅层滑囊](anatomy-edges/new-1366-bursae.jpg) | ![移动浅层滑囊](anatomy-edges/new-390-bursae.jpg) |
| 膝周动脉 | ![桌面膝周动脉](anatomy-edges/new-1366-arteries.jpg) | ![移动膝周动脉](anatomy-edges/new-390-arteries.jpg) |
| 腘窝血管与神经 | ![桌面腘窝血管与神经](anatomy-edges/new-1366-back.jpg) | ![移动腘窝血管与神经](anatomy-edges/new-390-back.jpg) |
| 关节囊 | ![桌面关节囊](anatomy-edges/new-1366-capsule.jpg) | ![移动关节囊](anatomy-edges/new-390-capsule.jpg) |
| 滑膜 | ![桌面滑膜](anatomy-edges/new-1366-synovial.jpg) | ![移动滑膜](anatomy-edges/new-390-synovial.jpg) |

### 组织色核对

对未显示高亮的外侧 SPL97 / SPL42 / SPL33 和内侧 SPL96 / SPL47 / SPL34，按可见掩膜内缩 2 像素后取实拍中位 RGB。骨、腱、侧副韧带三者中最小 CIE76 色差，外侧为 31.7，内侧为 27.1。分别选中肌腱和韧带后分别不低于 31.7 和 27.2。韧带不透明度降至 60% 后两侧最小色差 16.5。默认正面髌骨与髌韧带为 46.3，髌骨与共同腱为 41.8。详见[颜色样本](anatomy-edges/colors.json)。矢状面直接绘制源分割标签，不套用教学修饰。

| 观察 | 外侧 | 内侧 |
| --- | --- | --- |
| 无选中高亮 | ![外侧无选中高亮](anatomy-edges/check-current-lateral.jpg) | ![内侧无选中高亮](anatomy-edges/check-current-medial.jpg) |
| 肌腱 | ![外侧肌腱](anatomy-edges/check-current-lateral-label.jpg) | ![内侧肌腱](anatomy-edges/check-current-medial-label.jpg) |
| 侧副韧带 | ![外侧侧副韧带](anatomy-edges/check-current-lateral-ligament.jpg) | ![内侧侧副韧带](anatomy-edges/check-current-medial-ligament.jpg) |
| 透明度 | ![外侧透明度](anatomy-edges/check-current-lateral-alpha.jpg) | ![内侧透明度](anatomy-edges/check-current-medial-alpha.jpg) |

![矢状面](anatomy-edges/check-current-cut.jpg)

## 补齐的 15 个示意入口

[图版与逐项限制](anatomy-coverage.md)单列 40 项源分割、38 项教学重建、27 项表面标志和 15 项方向、薄层、开放轮廓或动脉走行。扫描外的血管与标本保留间隔。旋腓骨支在比目鱼肌附着区留空。调整默认视角，防止胫前动脉与腓动脉投影看似连接。胫后返动脉从腘肌深面走行，原视角在 390 视窗仅可点 3 像素，剥离遮挡后为 57 像素。

第一次滑膜返折示意在骨性避碰后仍与交叉韧带标签相叠。复查原始分割，改为髁间窝下部有空间的局部薄层，并在上面观显示。按原标签栅格复核顶点和三角形中心，滑膜返折 4,052 个样本未落在其他标签上。胫后返动脉与旋腓骨支在扫描范围内的样本也未命中其他标签。已纳入生成断言。该检查不覆盖所有面内点，也无法证明标本存在这些组织。胫前动脉和返支路径可进入胫骨前肌区，方位区与轮廓刻意叠加于参考面上。详见 [overlaySamplesByLabel](../content/anatomy/spl/teaching.json)。

| 分层入口 | 桌面 | 手机示例 |
| --- | --- | --- |
| [外侧 · 股二头肌两头方位](https://hajimi-git-feat-anatomy-knee-heyiwei978-1117.vercel.app/anatomy?structure=GDBS) | ![外侧 · 股二头肌两头方位](anatomy-edges/new-1366-biceps.jpg) | 见点选记录 |
| [内侧 · 胫侧副韧带斜纤维](https://hajimi-git-feat-anatomy-knee-heyiwei978-1117.vercel.app/anatomy?structure=GDOF) | ![内侧 · 胫侧副韧带斜纤维](anatomy-edges/new-1366-fibres.jpg) | 见点选记录 |
| [前面 · 股直肌腱浅层](https://hajimi-git-feat-anatomy-knee-heyiwei978-1117.vercel.app/anatomy?structure=GDRF) | ![前面 · 股直肌腱浅层](anatomy-edges/new-1366-lamina.jpg) | 见点选记录 |
| [髁间 · 交叉韧带滑膜返折](https://hajimi-git-feat-anatomy-knee-heyiwei978-1117.vercel.app/anatomy?structure=GDPF) | ![髁间 · 交叉韧带滑膜返折](anatomy-edges/new-1366-reflection.jpg) | ![髁间 · 交叉韧带滑膜返折](anatomy-edges/new-390-reflection.jpg) |
| [上面 · 滑膜附着线](https://hajimi-git-feat-anatomy-knee-heyiwei978-1117.vercel.app/anatomy?structure=GDAS) | ![上面 · 滑膜附着线](anatomy-edges/new-1366-rim.jpg) | 见点选记录 |
| [外侧 · 关节腔间隙轮廓](https://hajimi-git-feat-anatomy-knee-heyiwei978-1117.vercel.app/anatomy?structure=GDJC) | ![外侧 · 关节腔间隙轮廓](anatomy-edges/new-1366-cavity.jpg) | ![外侧 · 关节腔间隙轮廓](anatomy-edges/new-390-cavity.jpg) |
| [膝降动脉 · 共干示例](https://hajimi-git-feat-anatomy-knee-heyiwei978-1117.vercel.app/anatomy?structure=GDDG) | ![膝降动脉 · 共干示例](anatomy-edges/new-1366-proximal.jpg) | 见点选记录 |
| [前面 · 髌周动脉与胫前返支](https://hajimi-git-feat-anatomy-knee-heyiwei978-1117.vercel.app/anatomy?structure=GDPN) | ![前面 · 髌周动脉与胫前返支](anatomy-edges/new-1366-network.jpg) | ![前面 · 髌周动脉与胫前返支](anatomy-edges/new-390-network.jpg) |
| [胫腓动脉 · 扫描外延伸示意](https://hajimi-git-feat-anatomy-knee-heyiwei978-1117.vercel.app/anatomy?structure=GDAT) | ![胫腓动脉 · 扫描外延伸示意](anatomy-edges/new-1366-supply.jpg) | ![胫腓动脉 · 扫描外延伸示意](anatomy-edges/new-390-supply.jpg) |
| [后面 · 返支与旋腓骨支变异](https://hajimi-git-feat-anatomy-knee-heyiwei978-1117.vercel.app/anatomy?structure=GDPR) | ![后面 · 返支与旋腓骨支变异](anatomy-edges/new-1366-deepFlow.jpg) | ![后面 · 返支与旋腓骨支变异](anatomy-edges/new-390-deepFlow.jpg) |

| 滑膜返折定位 | 胫后返动脉定位 |
| --- | --- |
| ![滑膜返折定位](anatomy-edges/new-1366-GDPF.jpg) | ![胫后返动脉定位](anatomy-edges/new-390-GDPR.jpg) |

## 运行与复核

- 在 Node 22 下运行 `npm ci` 和 `npm run build:local`，按仓库路由从 `/study` 进入。静态检查也可在仓库根目录运行 `python -m http.server 4173 --bind 127.0.0.1 --directory dist` 并打开 [本地教学页](http://127.0.0.1:4173/anatomy/)。简单静态服务不模拟站点登录或路由重写。
- 原始资料与工具链见[源面转换](anatomy-joint.md)和[此前教学步骤](anatomy-teaching.md)。按顺序运行 `python scripts/anatomy/teaching.py /path/to/atlas.zip`、`python scripts/anatomy/edges.py`、`npm run build:local`。本地重新生成，教学 GLB、清单与两份校正包逐字节相同。静态教学投影从 WebGL 导出并附许可。Khronos glTF Validator 复核本轮涉及的 18 个分层源模型、教学 GLB 和独立长段参照共 20 个，0 错误、0 警告。
- 本地通过 `npm test`、`npm run lint`、`npm run build`、`npm run build:local`、`npm run audit:quality:check` 与 `node --test --test-name-pattern="骨科解剖" e2e/site.test.cjs`。质量审计保留两条既有示例值提示。专项包含原分割、剖面、省流、无 WebGL、解压和网络故障、校正包单独失败及重试、双侧选取和原有只读跳转。
- 从学习入口逐项检索，按实际深度掩膜选择画布像素并用页面拾取射线核对编号。每档检查 48 个源标签、42 个重建件、33 个表面点与 15 个位置示意。最后改动的示意项另跑两档。标注和点选各通过 138/138。这些是自动化点击，不能替代真实手机上的指尖操作。
- 手机轻量版整膝 4,837,881 字节，桌面原密度 23,198,059 字节，包含 9 层源面、教学包和校正包，不含页面、库与二维投影。原密度由桌面或用户选择加载，两个密度不会同时显示。
- Windows 无头 Chrome，RTX 4060 Ti，本地回环，每种视窗 3 轮。390 × 844 轻量首帧提交中位数 399 ms，切换原密度 735 ms。1366 × 979 原密度首帧提交中位数 946 ms，切轻量 159 ms。按 WebGL 提交时间戳计算拖动时约 59–60 帧/秒。尚未验证真实手机、Safari、公网、GPU 实际上屏帧率或临床准确性。

## 来源及许可

本页截图与两份边缘校正数据基于 [SPL Knee Atlas 2015](https://www.openanatomy.org/atlas-pages/atlas-spl-knee.html)，Jen Richolt、Marianna Jakab、Ron Kikinis，Brigham and Women’s Hospital 的 Surgical Planning Laboratory。含教学修饰与独立位置说明。[原模型与摘要](../content/anatomy/spl/manifest.json) · [完整权利声明](anatomy-edges/NOTICE.txt)。未更改仓库许可、原分割或其他主体模型，未引入用户原书插图。每项内容仍待负责人医学审核。

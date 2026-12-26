# 左膝整体解剖 · 图版核对与几何验收

**解剖教学示意，非患者模型，待医学审核。** 研究教学使用，禁止诊疗、患者测量和手术规划。技术验收不代替负责人审核。仅在草稿 PR #244 预览。

[从学习页进入](https://hajimi-git-feat-anatomy-knee-heyiwei978-1117.vercel.app/study) · [整膝](https://hajimi-git-feat-anatomy-knee-heyiwei978-1117.vercel.app/anatomy) · [交叉韧带](https://hajimi-git-feat-anatomy-knee-heyiwei978-1117.vercel.app/anatomy?structure=SPL31) · [半月板](https://hajimi-git-feat-anatomy-knee-heyiwei978-1117.vercel.app/anatomy?structure=SPL82) · [腘窝](https://hajimi-git-feat-anatomy-knee-heyiwei978-1117.vercel.app/anatomy?structure=SPL62) · [清单](../content/anatomy/spl/manifest.json) · [许可](../content/anatomy/spl/NOTICE.txt)

## 整体与分层

默认打开一套左膝 MRI 分割，全部 48 个独立标签均可点选。切换「原始面」只替换网格，保留角度、缩放和当前分层。选「矢状面」移动滑块查看同一分割图里的 87 个位置。搜索支持中文、英文、ACL、PCL、MCL、LCL、SPL 或旧的 FMA 编号。标签被遮挡时可用目录选择或切换预设。切回全身或双膝骨肌时整套替换。撤下旧的单结构特写入口，停止构建特写资源。之前的图文记录和来源测试保留作历史凭证。

| 390 × 844 触屏视窗 | 上面观选中内侧半月板 |
| --- | --- |
| ![左膝九层](anatomy-joint/ui-390.jpg) | ![同一标本胫骨平台](anatomy-joint/phone-plateau.jpg) |

![桌面三栏](anatomy-joint/ui-1366.jpg)

| 上版 f5d27d4 左膝三层 | 本版同方向左膝九层 · 原始面 |
| --- | --- |
| ![原前面](anatomy-joint/before-front.jpg) | ![新前面](anatomy-joint/after-front.jpg) |
| ![原后面](anatomy-joint/before-back.jpg) | ![新后面](anatomy-joint/after-back.jpg) |
| ![原骨层](anatomy-joint/before-bone.jpg) | ![新骨层](anatomy-joint/view-skeleton.jpg) |

两个独立来源，各自在身体坐标下取正前和正后方向，正交视野纵向约 153.6 mm，画布约 670 × 576 CSS 像素。旧版依靠两次 1.25 倍原生缩放，模型尺度按 BodyParts3D 推定。各自居中，体位、个体、裁切端、默认亮边和实际分割范围有差异。没有跨标本配准。截图直接由网页采集，不能用于比较病理变化。

| 交叉韧带 · 隐藏髌骨与髌韧带，淡化股骨 | 上面观 · 隐藏股骨与髌骨 |
| --- | --- |
| ![前面](anatomy-joint/view-front.jpg) | ![平台](anatomy-joint/view-plateau.jpg) |
| 下面观 · 股骨关节软骨 | 矢状面 · 同标本标签 |
| ![股骨软骨](anatomy-joint/view-condyle.jpg) | ![矢状面](anatomy-joint/view-section.jpg) |
| 内侧 · 肌腱与侧副韧带 | 外侧 · 肌腱与侧副韧带 |
| ![内侧](anatomy-joint/view-medial.jpg) | ![外侧](anatomy-joint/view-lateral.jpg) |

![后面 · 腘窝血管神经](anatomy-joint/view-back.jpg)

## 书籍核对

核对版本为 Frank H. Netter《奈特人体解剖学彩色图谱》，张卫光主译，人民卫生出版社 2015 年版。原始 PDF 共 672 页，以电子页 3 的版权页、书签和各图页脚为准。图版只作解剖关系和名词对照，部分为右膝或不同屈伸位。没有复制原书插图、段落或文件，也未据图推算未知几何。

下表为本次自定的**可独立选取组织**核对表。每行对照一个图版。对同一组织跨图去重，左右和不同切面不重复计数，骨性标志并入所属骨，角、附着区、层次、细支与动脉网不另加分。软骨按关节面分区。肌腱和肌腹分开。只有模型确有独立标签才计入已定位，局部段也计一个，故覆盖率不能解释为长度完整度或医学验收率。

7 个核心图版筛选 82 项，41 项能在标本中独立选取，41 项缺独立标签，**清单覆盖 50%**。清单有明确范围，不涵盖书中全部文字和标线。表内数字对应 SPL 编号。右膝 BodyParts3D 不参与计数。

| 图版 · 纸页 · 电子页 | 观察与复核 | 已定位 | 无独立分割，待补 |
| --- | --- | --- | --- |
| 图 493 · 534 · 550 | 内外侧。内侧辨认鹅足区肌腱与胫侧副韧带，外侧对照腓骨头、股二头肌腱和腓总神经。髂胫束片段没有延伸到胫骨止点。 | 髌骨 (98)、股内侧肌 (13)、股外侧肌 (12)、缝匠肌 (19)、股薄肌 (18)、半腱肌腱 (47)、半膜肌 (16)、大收肌腱 (41)、胫侧副韧带 (34)、髌韧带 (35)、比目鱼肌 (23)、髂胫束 (43)、股二头肌 (15)、腓侧副韧带 (33)、股二头肌腱 (42)、腓总神经 (61)、腓骨长肌 (26)、胫骨前肌 (24)、股薄肌腱 (48) | 股四头肌腱、髌内侧支持带、髌外侧支持带、关节囊、半膜肌腱、半膜肌囊、鹅足囊、髂胫束下囊、腓侧副韧带下囊、跖肌、股二头肌腱下囊、缝匠肌腱 |
| 图 494 · 535 · 551 | 前面及开放关节。前面观先看髌骨和髌韧带，隐藏前方结构后看半月板及髌下脂肪体。模型保持原扫描姿态，无翻转髌骨或屈曲模拟。 | 股骨 (95)、髌骨 (98)、股外侧肌 (12)、股内侧肌 (13)、髂胫束 (43)、腓侧副韧带 (33)、股二头肌腱 (42)、腓总神经 (61)、腓骨长肌 (26)、趾长伸肌 (25)、胫骨前肌 (24)、胫侧副韧带 (34)、半腱肌腱 (47)、股薄肌腱 (48)、髌韧带 (35)、腘肌腱 (44)、内侧半月板 (82)、外侧半月板 (81)、髌下脂肪体 (9)、髌骨关节软骨 (86) | 股中间肌、膝关节肌、股直肌腱、股四头肌腱、髌内侧支持带、髌外侧支持带、腓侧副韧带下囊、股二头肌腱下囊、髂胫束下囊、缝匠肌腱、鹅足囊、滑膜、髌上囊、髌下滑膜襞、翼状襞、腘肌下隐窝 |
| 图 495 · 536 · 552 | 关节面和上下关系。从胫骨上方分辨两侧半月板和交叉韧带。股骨下面观显示关节软骨。前后角附着区未逐一分割。 | 髌韧带 (35)、髂胫束 (43)、腘肌腱 (44)、腓侧副韧带 (33)、前交叉韧带 (31)、后交叉韧带 (32)、胫侧副韧带 (34)、内侧半月板 (82)、外侧半月板 (81)、髌下脂肪体 (9)、胫骨外侧关节软骨 (84)、胫骨内侧关节软骨 (85) | 髌内侧支持带、髌外侧支持带、关节囊、腘斜韧带、腘弓状韧带、后半月板股骨韧带、半膜肌腱、髌上囊、髌下滑膜襞、滑膜、腘肌下隐窝 |
| 图 496 · 537 · 553 | 交叉和侧副韧带。以前后方向对照交叉韧带，以腓骨所在侧辨认腓侧副韧带。未把胫侧副韧带拆成浅深层。 | 前交叉韧带 (31)、后交叉韧带 (32)、腓侧副韧带 (33)、胫侧副韧带 (34)、外侧半月板 (81)、内侧半月板 (82)、腘肌腱 (44) | 膝横韧带、后半月板股骨韧带 |
| 图 497 · 538 · 554 | 前后位骨性定位和后面深层。骨性标志看股骨髁、胫骨平台和腓骨。后面剥离腓肠肌观察腘肌。未重建书中的 X 线片。 | 股骨 (95)、胫骨 (96)、腓骨 (97)、髌骨 (98)、半腱肌 (17)、缝匠肌 (19)、半膜肌 (16)、股薄肌 (18)、腓肠肌内侧头 (20)、腓肠肌外侧头 (21)、胫侧副韧带 (34)、髂胫束 (43)、股二头肌 (15)、股二头肌腱 (42)、腓总神经 (61)、腘肌 (22)、腓侧副韧带 (33) | 腘斜韧带、腘弓状韧带、半膜肌腱、跖肌、小腿骨间膜、半膜肌囊、腓肠肌内侧头腱下囊、腓肠肌外侧头腱下囊 |
| 图 498 · 539 · 555 | 后面和矢状关系。移动矢状面，依次辨认髌骨、髌骨软骨、股骨软骨和髌韧带深面的脂肪体。截面色块来自原分割，不描述滑囊边界。 | 股骨 (95)、胫骨 (96)、大收肌腱 (41)、腓肠肌内侧头 (20)、腓肠肌外侧头 (21)、胫侧副韧带 (34)、腓侧副韧带 (33)、股二头肌腱 (42)、腘肌 (22)、髌骨 (98)、髌韧带 (35)、髌下脂肪体 (9)、外侧半月板 (81)、股骨关节软骨 (83)、髌骨关节软骨 (86) | 半膜肌腱、腘斜韧带、腘弓状韧带、腓骨头后韧带、腓肠肌内侧头腱下囊、腓肠肌外侧头腱下囊、股二头肌腱下囊、半膜肌囊、小腿骨间膜、跖肌、关节囊、膝关节肌、股四头肌腱、髌上脂肪体、髌上囊、髌前皮下囊、髌下皮下囊、髌下深囊、滑膜 |
| 图 499 · 540 · 556 | 膝周动脉。腘动脉在后方，核对膝上内、外侧分支和膝中动脉。未复现完整髌动脉网。 | 腘动脉 (71)、膝上内侧动脉 (73)、膝上外侧动脉 (74)、膝中动脉 (75) | 膝降动脉、膝下内侧动脉、膝下外侧动脉、胫前返动脉、胫后返动脉、旋腓骨支、胫前动脉、胫后动脉、腓动脉 |

### 补充图版与待审核项

- 图 471（纸 512，电子 528）及图 492（纸 533，电子 549）核对大、小隐静脉及腘窝横断关系，补充 72、77、78。长段静脉只保留扫描范围。
- 图 504–505（纸 545–546，电子 561–562）、图 508–509（纸 549–550，电子 565–566）核对腘部深层、比目鱼肌近端和膝周动脉。图 527–528（纸 568–569，电子 584–585）核对神经，补充 62、63、64。肌支的精细分布仍需医学复核。
- 46 沿用源表 soleus tendon 的工作译名「比目鱼肌腱」。书图可见相关腱弓，未确认与该网格等同，未计入匹配。61 的原文为 peroneus nerve，按腓骨头旁的走行暂译「腓总神经」。不据此补画浅深分支。
- 未区分股二头肌两头、交叉韧带束、胫侧副韧带浅深层及半月板前后角附着点。髂胫束和半腱肌肌腹在这一标本中很短。其余未覆盖的结构还包括隐神经、膝关节支及关节周围小血管。所有术语、侧别、覆盖边界和临床教学适用性待负责人逐项检查。

## 几何精度和 100 倍目标

**没有达到 100 倍。** 不同人体、扫描范围和分割方法无法给出共同的解剖误差倍数。可复核的量是相同观察范围的有效网格密度、首个可见三角面和标签覆盖。没有加密、镜像或重复摆放。原始面沿用发布者的 MRI 重建，保留真实扫描边缘与条纹。表面密度不能提高 MRI 的空间分辨率。

- 上一版整体左膝是 BodyParts3D 3.0。默认 4 块骨 25,906 面。开启肌肉和筋膜后 17 个网格，肌肉 12 项 180,150 面，髂胫束 63,670 面，总计 269,726 面，来自公开 OBJ 的 25,906、692,920、244,884 面。原先单独显示的特写未计入。此组数据包含伸出视野的长骨与肌肉，不直接比较总数。
- 本版同一左膝的扫描视野有限。依据各自胫骨最高与股骨最低点的中点，取上下各 42 mm 的共同范围。按三角形重心筛选，面积取所选三角形的面积总和。单位为 面 / mm²。七项肌肉为股内侧肌、股外侧肌、半膜肌、缝匠肌、腘肌及腓肠肌内外侧头。排除肌头拆分方式不同的股二头肌、只在一套来源中存在的肌肉、范围内缺段的半腱肌肌腹和髂胫束。
- 比较四骨同范围，**449,150 / 11,154 = 40.27 倍面数，40.50 倍面密度**。七项肌肉面密度相对旧版分发网格约 30.63 倍，相对旧版公开原始 OBJ 约 6.61 倍。不同个体还会影响表面积、姿态和视觉效果。

| 同范围结构 | 原 3.0 公开 OBJ · 面数 / 密度 | 原整膝已分发 · 面数 / 密度 | 新轻量 · 面数 / 密度 | 新原始面 · 面数 / 密度 |
| --- | ---: | ---: | ---: | ---: |
| 骨骼 4 项 | 11,154 / 0.398 | 11,154 / 0.398 | 67,685 / 2.429 | 449,150 / 16.116 |
| 肌肉 7 项 | 88,006 / 2.253 | 18,950 / 0.486 | 54,261 / 2.278 | 354,563 / 14.898 |
| 髂胫束 | 26,567 / 4.680 | 6,051 / 1.065 | 此范围缺段 | 此范围缺段 |
| 半腱肌肌腹 | 7,037 / 2.735 | 1,419 / 0.553 | 此范围缺段 | 此范围缺段 |

可见性另用 1024 × 1024 正交射线测量，各自对准胫骨横截面包围盒中心和上述关节高度，视野 153.6 mm 见方。全层开启，每条射线只保留第一个相交面，正反面均可命中，再按三角面 ID 去重。不计相机外和被遮挡的面。这是可见几何抽样，与浏览器的像素混合、背面剔除有差别。

| 方向 | 原整膝 · 面数 / 结构数 | 新轻量 · 面数 / 结构数 | 新原始面 · 面数 / 结构数 | 新原始面与旧分发面数比 |
| --- | ---: | ---: | ---: | ---: |
| 前面 | 12,215 / 16 | 38,280 / 38 | 212,243 / 38 | 17.38 倍 |
| 后面 | 10,515 / 11 | 32,199 / 35 | 193,073 / 35 | 18.36 倍 |

## 来源、许可和转换

采用 [SPL Knee Atlas 官方说明](https://www.openanatomy.org/atlas-pages/atlas-spl-knee.html) 与 [SPL 作者仓库固定提交](https://github.com/mhalle/spl-knee-atlas/tree/b8cb94143b88775671737e5bcad7783120ea5066)。2015 年 9 月 MRI 教学图谱，经作者发布的半自动分割和重建。通过 3D Slicer 许可 Part B 在规定条件下允许衍生和分发。研究用途，明确不推荐临床使用，另有免责、赔偿、保留许可和禁止背书条款。发布前请负责人复核许可适用性。改编声明、署名及完整 B/C 条款保存在每个新 GLB、切面文件、来源清单、本页及站点许可栏。没有同意额外下载协议。原书、原始 MRI、原始分割卷、下载包均不发布。

1. 对照 knee.ctbl、atlasStructure.json、48 个 VTK 文件名、模型编号与原分割。MRI 512 × 512 × 120，间距 0.27344 × 0.27344 × 1 mm。标签体 512 × 512 × 119，间距约 0.27734 × 0.27734 × 1 mm。二者用各自坐标头。只读取强度数据的头信息。
2. Slicer RAS 毫米转换为 glTF (-R, S, A) / 1000，正交旋转，行列式 +1。腓骨、外侧半月板、腓侧副韧带、外侧胫骨软骨和股外侧肌的 R 均小于对应内侧结构。髌骨在前、腘动脉在后、股骨在胫骨上方，支持左膝判断。逐个检查 VTK 顶点到同号标签的邻域，四舍五入后每轴 ±1 个体素，最低命中率 99.15%。此项仅检查对应关系。
3. 从二进制 VTK 三角条带恢复绕序。去除 231 个零面积或重复索引面，其余全部保留。按源法线复核，每项同向比例最低 99.08%。所有结构都有开放边，11 项存在局部绕序不连续，其中包括髌下脂肪体、部分小血管、神经及肌腱。轻量版另有合计 30 条多于两面共用的边。没有补齐断面或建立实体，不能据此量体积或做力学分析。
4. 原始面 GLB 读回，逐面核对索引，float32 转换最大顶点偏差 0.00000411 mm。轻量版逐结构用二次误差简化，目标保留约 15%，小结构至少 1,300 面。源顶点至简化面的距离各项 P95 最大 0.04467 mm，单点最大 0.40579 mm。两种数字都只衡量转换误差。
5. 矢状面抽取分割体第 84、88、…、428 列（从 0 起），每 4 列一面，87 个真实标签截面。行程编码逐像素比对，只显示已命名的 48 个标签，其余透明。由内向外滑动，颜色与可见层同步，不插值。半透明度小于 50% 时隐藏该组织的剖面色块。分割和发布者重建表面之间可能有小缝或错层。
6. 备选 [Dryad S192803](https://doi.org/10.5061/dryad.zkh1893gw) 公开元数据标 CC0-1.0，版本 273935 的 STLs.zip 为 141,495,698 字节。该环境的 README 下载接口返回 401，没有导入其几何或据此宣称网格精度。[Open Knee(s)](https://doi.org/10.18735/b0zv-n395) 仍有单独下载协议，未同意、未引入。独立的 BodyParts3D 骨肌视图继续沿用各自 CC BY 4.0 的[来源](../content/anatomy/detail/manifest.json)，不与 SPL 叠加。

### 实际文件

| 图层 | 原始面数 | 原始 GLB 字节 | 原始面 gzip 字节 | 轻量面数 | 轻量 gzip 字节 |
| --- | ---: | ---: | ---: | ---: | ---: |
| 骨 | 535,508 | 9,128,456 | 4,823,277 | 80,323 | 802,039 |
| 关节软骨 | 363,470 | 5,712,388 | 3,304,268 | 54,520 | 558,011 |
| 半月板 | 66,165 | 814,992 | 621,805 | 9,925 | 104,351 |
| 韧带 | 163,901 | 1,995,368 | 1,550,797 | 24,583 | 248,669 |
| 髌下脂肪体 | 148,568 | 2,691,112 | 1,348,386 | 22,284 | 228,656 |
| 肌腱与髂胫束 | 170,311 | 2,155,684 | 1,638,846 | 25,542 | 291,204 |
| 肌肉 | 734,790 | 9,693,648 | 6,833,251 | 110,642 | 1,093,447 |
| 血管 | 137,275 | 1,685,168 | 1,290,081 | 21,957 | 228,624 |
| 神经 | 56,365 | 705,524 | 527,310 | 9,606 | 104,953 |
| 合计 | 2,376,353 | 34,582,340 | 21,938,021 | 359,382 | 3,659,954 |

轻量 GLB 解压后 4,590,260 字节。首次只加载九个轻量文件，按层切换原始面，矢状面另取 532,603 字节。二维骨骼正面投影 18,962 字节。大小不含 HTML、JS 和三维引擎。每个模型保留 SHA-256、源文件、表面误差、开放边和左右方向信息。体积较大的原始面在离开该密度或标本后释放。原始面失败退回轻量，再失败时保留二维和目录。无网络信息接口时也不自动下载原始面。

## 运行与复核

在 Node 22 下运行 `npm ci` 和 `npm run build:local`，按 vercel.json 的 rewrites 服务 dist，访问 /study → 骨科解剖，或直接访问 /anatomy/。用 `node --test --test-name-pattern='骨科解剖' e2e/site.test.cjs` 运行本地入口测试。模型已在分支内，运行不必获取源包。

复现转换时将按固定提交下载的 [ZIP](https://codeload.github.com/mhalle/spl-knee-atlas/zip/b8cb94143b88775671737e5bcad7783120ea5066) 与 [Slicer 许可](https://github.com/Slicer/Slicer/blob/main/License.txt) 留在仓库外，脚本校验两者摘要。Python 3.12 依赖见 scripts/anatomy/requirements.txt。在 Windows 上，PyMeshLab 自动加载一组非必需插件遇到编码错误，实测按官方扩展接口只加载 meshing、sampling、measure 三个插件后运行相同转换代码。

```sh
python scripts/anatomy/spl.py /data/atlas.zip /data/License.txt
python scripts/anatomy/compare.py /data/BodyParts3D_3.0_obj_95.zip
```

如本地 Windows 只在加载非必需插件时报编码错误，可在已安装上述依赖的环境中，把下面的脚本保存在仓库外，以 `python load_filters.py scripts/anatomy/spl.py D:/data/atlas.zip D:/data/License.txt` 执行。路径仅在该进程生效。

```python
import importlib.util, os, pathlib, runpy, sys
base = pathlib.Path(importlib.util.find_spec('pymeshlab').origin).parent
sys.path.insert(0, str(base))
os.environ['QT_PLUGIN_PATH'] = str(base)
os.environ['PATH'] = str(base) + os.pathsep + os.environ['PATH']
import pmeshlab
for item in ('meshing', 'sampling', 'measure'):
    pmeshlab.load_plugin(str(base / 'lib' / 'plugins' / ('filter_' + item + '.dll')))
sys.modules['pymeshlab'] = pmeshlab
sys.argv.pop(0)
sys.path.insert(0, str(pathlib.Path(sys.argv[0]).resolve().parent))
runpy.run_path(sys.argv[0], run_name='__main__')
```

### 本地开发检查记录

- 在仓库外重新转换，22 个输出文件逐字节一致。另在 390 像素窗口用目录逐一选取并单显两种密度的全部 48 项，核对 96 次名称、ID 和实际绘制索引数。

- 复核旧版 f5d27d4 和新标本，以上表格为逐结构转换、重新读回与射线抽样结果。
- 移除特写流程，保留全身定位、左右骨肌、原深链接、Schatzker 只读跳转、搜索和图层交互。学习入口实测 320、390、1366 像素无横向滚动。首次剖切直接显示网格背面时出现重叠杂色，已改为同一标本的原始标签剖面。测试覆盖真实髌骨与剖面点选、切换、断网、无 WebGL、无解压支持、无 connection 和省流模式。
- Windows 无头 Chrome、RTX 4060 Ti，环回地址，全层开启，各三轮。以默认帧缓冲提交对应面数的最后一个绘制命令计，390 × 844（DPR 2）轻量首绘中位 273 ms，原始面切换 448 ms。1366 × 979（DPR 1）分别 262 ms 和 446 ms。持续拖动约 1.9 秒，按实际提交绘制的动画帧时间戳，两种视窗两档均约 60 帧每秒。此为桌面 GPU 提交速率，无真机、Safari、屏幕呈现时间或公网耗时结论。
- 499 项单元测试通过。解剖专项 9 组通过。构建、lint、只读病历质量门禁通过，质量检查仍有 2 个原示例数值提示。Windows 端全站浏览器回归和 Linux CI 结果在 PR 记录，医学审核状态保持 pending。

- Khronos glTF Validator 2.0.0-dev.3.10 复读构建出的 31 个模型，零错误、零警告。CDP 单指旋转、双指缩放、切面加载失败后重试、原始面中断后切到右膝均通过。首页、书写台、学习页在打开解剖页前无模型或引擎请求。

## 许可全文

```text
SPL Knee Atlas, September 2015. Jen Richolt, Marianna Jakab, Ron Kikinis. Surgical Planning Laboratory, Brigham and Women’s Hospital. Modified educational visualization: VTK to indexed glTF, rigid axis/unit conversion, optional reduced display mesh. Research only. No clinical use.

https://www.openanatomy.org/atlas-pages/atlas-spl-knee.html

https://github.com/mhalle/spl-knee-atlas/tree/b8cb94143b88775671737e5bcad7783120ea5066

All or portions of this licensed product (such portions are the "Software") have been obtained under license from The Brigham and Women's Hospital, Inc. and are subject to the following terms and conditions:

PART B. DOWNLOADING AGREEMENT - License from Brigham with Right to
Sublicense ("Software License").

1. As used in this Software License, "you" means the individual
   downloading and/or using, reproducing, modifying, displaying and/or
   distributing the Software and the institution or entity which
   employs or is otherwise affiliated with such individual in
   connection therewith. The Brigham and Women's Hospital,
   Inc. ("Brigham") hereby grants you, with right to sublicense, with
   respect to Brigham's rights in the software, and data, if any,
   which is the subject of this Software License (collectively, the
   "Software"), a royalty-free, non-exclusive license to use,
   reproduce, make derivative works of, display and distribute the
   Software, provided that:

(a) you accept and adhere to all of the terms and conditions of this
Software License;

(b) in connection with any copy of or sublicense of all or any portion
of the Software, all of the terms and conditions in this Software
License shall appear in and shall apply to such copy and such
sublicense, including without limitation all source and executable
forms and on any user documentation, prefaced with the following
words: "All or portions of this licensed product (such portions are
the "Software") have been obtained under license from The Brigham and
Women's Hospital, Inc. and are subject to the following terms and
conditions:"

(c) you preserve and maintain all applicable attributions, copyright
notices and licenses included in or applicable to the Software;

(d) modified versions of the Software must be clearly identified and
marked as such, and must not be misrepresented as being the original
Software; and

(e) you consider making, but are under no obligation to make, the
source code of any of your modifications to the Software freely
available to others on an open source basis.

2. The license granted in this Software License includes without
   limitation the right to (i) incorporate the Software into
   proprietary programs (subject to any restrictions applicable to
   such programs), (ii) add your own copyright statement to your
   modifications of the Software, and (iii) provide additional or
   different license terms and conditions in your sublicenses of
   modifications of the Software; provided that in each case your use,
   reproduction or distribution of such modifications otherwise
   complies with the conditions stated in this Software License.

3. This Software License does not grant any rights with respect to
   third party software, except those rights that Brigham has been
   authorized by a third party to grant to you, and accordingly you
   are solely responsible for (i) obtaining any permissions from third
   parties that you need to use, reproduce, make derivative works of,
   display and distribute the Software, and (ii) informing your
   sublicensees, including without limitation your end-users, of their
   obligations to secure any such required permissions.

4. The Software has been designed for research purposes only and has
   not been reviewed or approved by the Food and Drug Administration
   or by any other agency. YOU ACKNOWLEDGE AND AGREE THAT CLINICAL
   APPLICATIONS ARE NEITHER RECOMMENDED NOR ADVISED. Any
   commercialization of the Software is at the sole risk of the party
   or parties engaged in such commercialization. You further agree to
   use, reproduce, make derivative works of, display and distribute
   the Software in compliance with all applicable governmental laws,
   regulations and orders, including without limitation those relating
   to export and import control.

5. The Software is provided "AS IS" and neither Brigham nor any
   contributor to the software (each a "Contributor") shall have any
   obligation to provide maintenance, support, updates, enhancements
   or modifications thereto. BRIGHAM AND ALL CONTRIBUTORS SPECIFICALLY
   DISCLAIM ALL EXPRESS AND IMPLIED WARRANTIES OF ANY KIND INCLUDING,
   BUT NOT LIMITED TO, ANY WARRANTIES OF MERCHANTABILITY, FITNESS FOR
   A PARTICULAR PURPOSE AND NON-INFRINGEMENT. IN NO EVENT SHALL
   BRIGHAM OR ANY CONTRIBUTOR BE LIABLE TO ANY PARTY FOR DIRECT,
   INDIRECT, SPECIAL, INCIDENTAL, EXEMPLARY OR CONSEQUENTIAL DAMAGES
   HOWEVER CAUSED AND ON ANY THEORY OF LIABILITY ARISING IN ANY WAY
   RELATED TO THE SOFTWARE, EVEN IF BRIGHAM OR ANY CONTRIBUTOR HAS
   BEEN ADVISED OF THE POSSIBILITY OF SUCH DAMAGES. TO THE MAXIMUM
   EXTENT NOT PROHIBITED BY LAW OR REGULATION, YOU FURTHER ASSUME ALL
   LIABILITY FOR YOUR USE, REPRODUCTION, MAKING OF DERIVATIVE WORKS,
   DISPLAY, LICENSE OR DISTRIBUTION OF THE SOFTWARE AND AGREE TO
   INDEMNIFY AND HOLD HARMLESS BRIGHAM AND ALL CONTRIBUTORS FROM AND
   AGAINST ANY AND ALL CLAIMS, SUITS, ACTIONS, DEMANDS AND JUDGMENTS
   ARISING THEREFROM.

6. None of the names, logos or trademarks of Brigham or any of
   Brigham's affiliates or any of the Contributors, or any funding
   agency, may be used to endorse or promote products produced in
   whole or in part by operation of the Software or derived from or
   based on the Software without specific prior written permission
   from the applicable party.

7. Any use, reproduction or distribution of the Software which is not
   in accordance with this Software License shall automatically revoke
   all rights granted to you under this Software License and render
   Paragraphs 1 and 2 of this Software License null and void.

8. This Software License does not grant any rights in or to any
   intellectual property owned by Brigham or any Contributor except
   those rights expressly granted hereunder.

PART C. MISCELLANEOUS

This Agreement shall be governed by and construed in accordance with
the laws of The Commonwealth of Massachusetts without regard to
principles of conflicts of law. This Agreement shall supercede and
replace any license terms that you may have agreed to previously with
respect to Slicer.
```

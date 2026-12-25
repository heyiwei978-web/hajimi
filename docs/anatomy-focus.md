# 双膝局部特写与原始几何复核

**解剖教学示意，非患者模型，待医学审核。** 进入[右股内侧肌](https://hajimi-git-feat-anatomy-knee-heyiwei978-1117.vercel.app/anatomy?structure=FMA38932)、[右髂胫束](https://hajimi-git-feat-anatomy-knee-heyiwei978-1117.vercel.app/anatomy?structure=FMA58776)或[右髌骨](https://hajimi-git-feat-anatomy-knee-heyiwei978-1117.vercel.app/anatomy?structure=FMA24486)，点击画布左下角的「局部特写」。也可以从「学习 → 骨科解剖」进入，选「精细 3.0」下的一项结构。

特写只显示选中结构。左右按钮切换网格，保留旋转和缩放。点「返回图谱」恢复三层场景、透明度、选择和原镜头。手机可单指旋转、双指缩放。无 WebGL 或省流模式保留原二维入口，轻量模式不请求特写文件。

| 390 像素入口 | 右股内侧肌局部特写 |
| --- | --- |
| ![入口](anatomy-focus/entry.jpg) | ![肌肉特写](anatomy-focus/close.jpg) |

## 同一肌肉和筋膜，恢复官方源三角面

左右列使用相同的 3.0 模型、位置、镜头、缩放、光照和材质。左列直接取自上一版 `6fb01c1` 的分层 GLB，右列使用相同编号的原始 OBJ。截图从网页实际画布采集，390 × 844 像素，前三组均放大两档。每列都只看一项结构。

| 原有简化面 | 局部原始面 |
| --- | --- |
| ![右股内侧肌原有](anatomy-focus/vm-a.jpg) | ![右股内侧肌原始面](anatomy-focus/vm-b.jpg) |
| ![右腘肌原有](anatomy-focus/pop-a.jpg) | ![右腘肌原始面](anatomy-focus/pop-b.jpg) |
| ![右髂胫束原有](anatomy-focus/it-a.jpg) | ![右髂胫束原始面](anatomy-focus/it-b.jpg) |
| ![左髂胫束原有](anatomy-focus/lt-a.jpg) | ![左髂胫束原始面](anatomy-focus/lt-b.jpg) |

股内侧肌的收窄处、腘肌的纵向起伏和髂胫束边缘在放大后保留更多源表面变化。有些棱线在原始数据里就存在，不能解释为已确认的肌纤维、附着点或病变。

特写取每侧原有膝部中心上下各 75 毫米的范围，保留与该范围相交的所有原始三角面。以毫米计的范围来自 3.0 模型尺度推定。两边都使用同样的显示裁切，边缘没有封口，不能作为解剖起止点。只合并重合点、转换坐标并压缩，没有补面、细分或平滑。3.0 官方下载包本身已减面 95%。「原始面」指保留这份公开源文件里的三角面。

| 结构 | 同范围原有 → 特写三角面 | 原有表面误差 P95（毫米） | 特写请求字节 |
| --- | ---: | ---: | ---: |
| 右股内侧肌 | 4,150 → 17,210 | 0.1283 | 141,165 |
| 右腘肌 | 2,867 → 10,966 | 0.1273 | 99,049 |
| 右髂胫束 | 7,639 → 28,862 | 0.0453 | 229,404 |
| 左髂胫束 | 8,005 → 31,788 | 0.0433 | 247,104 |
| 右侧 12 项肌肉和 1 项筋膜 | 59,738 → 261,485 | 逐项见清单 | 2,256,550 |
| 左侧 12 项肌肉和 1 项筋膜 | 58,385 → 257,897 | 逐项见清单 | 2,200,019 |

双侧 26 个局部共 118,123 → 519,382 面，约 4.40 倍。每次只取一项。用 PyMeshLab 测量范围内去重源顶点到分发三角表面的最近距离，比较同一批源顶点。复读压缩产物后，全部 26 项中的最大距离为 0.00001521 毫米，余量来自 float32 转换。这个数只反映几何转换，不表示临床精度。

## 独立的旧版骨面

3.0 骨面已经完整保留。官方 [2009 年 2 月 9 日归档](https://dbarchive.biosciencedbc.jp/data/bodyparts3d/20090209/) 提供 VTK 0.1 文件，其 README 将 0.1 定义为保留原面数的 10%。实测外表面三角面密度约为现有 3.0 的 1.74 到 2.05 倍。两组使用相同观察方向、正交视野、材质和照明，并按各自骨骼范围独立居中。版本间局部形态和姿态有差异，不做配准或误差推断。

| 3.0 当前骨面 | 2009 归档单骨 |
| --- | --- |
| ![右髌骨后面](anatomy-focus/pt-a.jpg) | ![右髌骨后面 2009](anatomy-focus/pt-b.jpg) |
| ![股骨远端](anatomy-focus/fem-a.jpg) | ![股骨远端 2009](anatomy-focus/fem-b.jpg) |
| ![右胫骨平台](anatomy-focus/tib-a.jpg) | ![右胫骨平台 2009](anatomy-focus/tib-b.jpg) |
| ![左髌骨后面](anatomy-focus/lpt-a.jpg) | ![左髌骨后面 2009](anatomy-focus/lpt-b.jpg) |

![桌面左胫骨特写](anatomy-focus/desktop.jpg)

| 单骨 | 3.0 外表面 | 2009 外表面 | 2009 文件全部面 |
| --- | ---: | ---: | ---: |
| 右 / 左髌骨 | 1,334 / 1,338 | 2,670 / 2,676 | 2,670 / 2,676 |
| 右 / 左股骨 | 12,990 / 13,202 | 22,698 / 23,044 | 46,802 / 47,074 |
| 右 / 左胫骨 | 6,850 / 6,822 | 13,782 / 14,046 | 13,782 / 14,046 |
| 右 / 左腓骨 | 4,622 / 4,544 | 9,244 / 9,116 | 9,244 / 9,116 |

每个股骨文件有外壳和反向内壳。密度使用外壳面数除以外壳实际面积。表格为整骨统计，长骨只展示膝端，髌骨整块显示。旧版同侧骨骼之间也存在几何穿插，例如右髌骨与股骨、左腓骨与胫骨。特写始终只挂载一块骨，禁止据此推断关节间隙、骨厚度或患者实际情况。原图谱不加载这组骨面。没有将旧骨骼、现有软组织或不同版本拼在同一场景内。

## 体积与测试

- 上一版的 9 个分层模型与全身概览、4 个筋膜模型、5 张回退图都原样保留。首页、书写台、学习页在打开解剖前请求的图谱资源为 0。默认右膝仅加载 364,164 字节骨层，首次点特写才请求 31,980 字节的清单和一个压缩 GLB。特写缓存最多保留两项，退出或切换会中止未完成请求，失败后保留当前 3.0 网格，可重试。
- 新增 34 项压缩文件共 5,802,002 字节，最大单件为右股骨 434,967 字节。右膝原三层加最大一项及清单合计 3,085,318 字节，不含网页和 Three.js。3.0 软组织原始局部 GLB 总和 6,278,868 字节，gzip 后 4,456,569 字节。单骨合计 2,050,788 → 1,345,433 字节。全部 47 个解压后 GLB 经 Khronos Validator 验证，0 错误、0 警告。
- 320 像素下逐个打开 34 项，检查可见像素、横向溢出和缓存淘汰。390、1366 像素下验证入口、左右侧、关闭恢复、重复加载、请求中断、失败重试和轻量回退。模拟没有 `navigator.connection` 的浏览器。触屏手势用 Chrome DevTools Protocol 发送。
- Windows 无头 Chrome，RTX 4060 Ti。以下是每组 3 轮中位数。以默认帧缓冲中首次提交目标面数的绘制为终点，单骨用右股骨，包含首次清单下载。肌肉用右股内侧肌，打开时清单已缓存。拖动约 2.3 秒，统计不同动画帧时间戳。没有实测 iPhone、Safari、Android 硬件或公网。

| 环境 | 右膝首绘 | 单骨首次打开 | 缓存切回 | 肌肉首次打开 | 单骨旋转 |
| --- | ---: | ---: | ---: | ---: | ---: |
| 390 × 844，DPR 2，本机 | 216 ms | 54 ms | 15 ms | 33 ms | 约 60 FPS |
| 1366 × 880，DPR 1，本机 | 226 ms | 52 ms | 15 ms | 27 ms | 约 60 FPS |
| 390 像素，10 Mbps、80 ms、禁 HTTP 缓存 | 1,998 ms | 616 ms | 15 ms | 235 ms | 约 60 FPS |

本机第一轮 390 像素首绘含着色器预热，为 1,236 ms。上一版同机本地首绘中位数为 205 / 203 ms，本版为 216 / 226 ms。模型首载字节没有增加，脚本和界面有增量，未验证统计显著性。

## 来源与复现

[34 项来源及 SHA-256 清单](../content/anatomy/focus/manifest.json) · [转换脚本](../scripts/anatomy/focus.py) · [原三层验收](anatomy-inspection.md) · [署名与归档附加条款](../content/anatomy/focus/LICENSE.md)

[2009 VTK](https://dbarchive.biosciencedbc.jp/data/bodyparts3d/20090209/BodyParts3D-vtk-0.1.zip) 使用官方 partsList.txt 中的独立左右 FMA 器官。按成员读取 ZIP 并检查 CRC 与散列。将该目录的 README_e.html、partsList.txt 和 8 个 VTK 成员放入仓库外的 `../bp09`，直接以 FMA 编号命名。按[原始网格对照](anatomy-detail.md)准备 `../bp3` 与 Python 环境。运行以下命令在仓库外重建和核查。

```sh
python scripts/anatomy/focus.py ../bp09 ../bp3 --out ../focus-check
node --test test/anatomy-focus.test.js
npm run build
node --test --test-name-pattern="骨科解剖" e2e/site.test.cjs
```

[3.0 许可](https://dbarchive.biosciencedbc.jp/data/bodyparts3d/20110915/README_e.html#Sec3) · BodyParts3D, Copyright© The Database Center for Life Science, licensed under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).

[LSDB 2026 年许可更正](https://dbarchive.biosciencedbc.jp/update_histories/180)说明下载数据已更新至 CC BY 4.0。2009 归档 VTK 的 README 仍单列旧许可。本次单独保留其署名和附加条款，随 8 个派生模型及其截图一并提供。单骨坐标经转换，合并重合点并增加顶点环境遮蔽。

BodyParts3D, Copyright© 2008 The Database Center for Life Science licensed by [CC Attribution-Share Alike 2.1 Japan](https://creativecommons.org/licenses/by-sa/2.1/jp/) · [2009 Standard License and Additional License](https://dbarchive.biosciencedbc.jp/data/bodyparts3d/20090209/README_e.html#Sec3).

### Additional License

1. You must display this Additional License along with the Standard License when distributing any derivative work based on part of whole of the data from this database.

2. When you conduct research by using this database, and describe the research results in an article or paper, you always need to cite this database, and specify the name and URL of this database in the article or paper.

3.You need to contact the Licensor shown below to request a license for use of this database or any part thereof not licensed under the Standard License and the above Additional License.

Research Organization of Information and Systems, Database Center for Life Science, info [at] dbcls [dot] rois [dot] ac [dot] jp

**审核状态仍为 pending。** 未确认同版半月板、前后交叉韧带独立网格，继续标为待补。表面起伏、左右侧别、术语和适用范围待医学负责人审核。通用成人模型禁止用于患者测量、诊断及手术规划。

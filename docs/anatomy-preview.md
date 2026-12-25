# 骨科解剖开发预览

解剖教学示意，非患者模型，待医学审核。只有负责人可以验收解剖结构、中文名、侧别、简化质量和教学范围。页面不读取病历或患者资料，不生成诊断、查体或手术指征。

## 当前范围

`/study` 的「骨科解剖」入口指向静态目录 `/anatomy`。`/anatomy?structure=FMA24477` 选中右胫骨。目录仅接受已登记的编号，未知编号回到右膝。胫骨详情通过普通链接打开已有的 Schatzker 分型。没有病历回写或存储。

**本次中间提交仍为文字目录。** 已接入六项膝部骨性结构索引，尚未核验 OBJ，不能用于几何验收。预选表大于已开放目录。只有确认真实源文件、简化结果、左右与区域检查后才将对应项接入预览。没有使用替代形状。SPL Knee Atlas 仅为研究参考链接。

## 来源与树

BodyParts3D, © The Database Center for Life Science licensed under CC Attribution 4.0 International

- [官方下载](https://dbarchive.biosciencedbc.jp/en/bodyparts3d/download.html) · [README](https://dbarchive.biosciencedbc.jp/data/bodyparts3d/LATEST/README_e.html) · [官方许可](https://dbarchive.biosciencedbc.jp/en/bodyparts3d/lic.html) · [旧 OBJ 文件头更正](https://dbarchive.biosciencedbc.jp/update_histories/180) · [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)
- 使用 4.0 **IS-A** 的 [结构表](https://dbarchive.biosciencedbc.jp/data/bodyparts3d/LATEST/isa_parts_list_e.txt) 和 [ELEMENT 对照](https://dbarchive.biosciencedbc.jp/data/bodyparts3d/LATEST/isa_element_parts.txt)，其中有双侧股四头肌各部、腓肠肌各头等条目。同一 FMA 在 PART-OF 有不同的 BP，不混用两棵树。
- 右髌骨在 IS-A 对应 FMA24486 / BP8390 / FJ3381，左髌骨对应 FMA24487 / BP8378 / FJ3275。FJ 是元素标识，必须继续核对压缩包中的实际成员和几何。官方左侧部分肌肉的元素标识带 M，不能仅凭编号断言它们为独立采集的结构。转换不创建镜像。

## 复现和后续验收

在仓库外准备官方 `isa_parts_list_e.txt`、`isa_element_parts.txt`、`isa_BP3D_4.0_obj_99.zip`。构建或部署不会获取源包。先在仓库外检查输出，坐标单位、方向和覆盖范围需根据实际文件验证。转换器的输入、数值范围和变换仍待源包验证。

```sh
python3 -m venv ../bp-env
. ../bp-env/bin/activate
python -m pip install -r scripts/anatomy/requirements.txt
python scripts/anatomy/convert.py ../bp3d --inspect
python scripts/anatomy/convert.py ../bp3d --out ../bp-preview
```

每个源元素只归属一个目录结构。概览和局部是互斥的精度层级。验收时核对 OBJ SHA256、实际顶点及包围盒、GLB 的 FMA 节点、Khronos glTF Validator、画布点击和对应目录项，左右髌骨各走一遍。检查三维失败的二维回退、模型下载量和实际手机帧率。

```sh
npm ci
npm run build
python3 -m http.server 4173 -d dist --bind 127.0.0.1
```

在 `http://127.0.0.1:4173/anatomy/` 查看。Python 静态服务器不提供其他 Vercel 路由，完整入口和跨页面回归使用 `npm run test:browser`。

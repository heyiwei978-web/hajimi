# 实施与复核

1. 先读 [DESIGN.md](DESIGN.md)、[设计依据](design-contract.md)、[工作站规范](../interface-design.md)和[120 项清单](../anatomy-coverage.md)。
2. 保持站点字栈、12–14 px 控件、桌面三栏与手机单列。使用炭灰底、象牙骨、赭红肌、银蓝腱、灰紫韧带、浅蓝软骨。使用已有网格与原创程序材质，禁止上传参考图或移植纹理。
3. 在 1366 和 390 窗口从 /study 进入 /anatomy。首组验证股内外侧肌方向不同、股四头肌腱与髌韧带可辨、骨保留起伏。检查旋转、缩放、纯色和原分割，再看其余层。
4. 按 [肌腱交界复核](junctions/README.md) 检查双侧渐变、肌腱裸露边缘与原分割。用 `python scripts/anatomy/compare_junctions.py` 复算截图指标。
5. 按 [初版核验记录](README.md) 查实拍和限制。Node 22 执行 npm ci、npm run build:local、npm test、npm run lint、npm run test:browser。医学审核状态保留 pending。

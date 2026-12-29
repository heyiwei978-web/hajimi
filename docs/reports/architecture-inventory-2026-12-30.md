# 架构盘点附表 · 2026-12-30

对应 [盘点报告](architecture-audit-2026-12-30.md)，固定在 `a245804`。入口与行数来自 Git 跟踪文件。引用列采用路由、文件名或 API 路径的静态命中，展示调用方、构建登记或测试示例，不能推断运行频率。所有路径均相对仓库根目录。

## A. 根页面、共用脚本与样式（42 个文件，10,193 行）

| 入口文件 | 行数 | 职责 | 路由或引用位置举例 |
| --- | --- | --- | --- |
| `404.html` | 29 | 未找到页面 | `config/site-modules.mjs`、`scripts/build-home.mjs`、`scripts/public-assets.mjs` |
| `admin.css` | 31 | 管理面板 | `admin.html`、`scripts/public-assets.mjs` |
| `admin.html` | 188 | 管理面板 | `/admin` ← vercel.json |
| `app.js` | 778 | 病历模板主流程及交互 | `index.html`、`scripts/audit-clinical-library.mjs`、`scripts/clinical-compiler.mjs` 等 4 处 |
| `case-workspace-preview.css` | 252 | 工作区预览样式 | `index.html`、`scripts/build-home.mjs`、`scripts/public-assets.mjs` |
| `classification.css` | 279 | 骨折分型与图谱 | `classification.html`、`ecg.html`、`scripts/public-assets.mjs` |
| `classification.html` | 97 | 骨折分型与图谱 | `/classification` ← vercel.json |
| `cms.css` | 60 | 内容管理样式 | `admin.html`、`index.html`、`scripts/public-assets.mjs` |
| `departments.js` | 1,350 | 科室和模板入口 | `index.html`、`scripts/clinical-compiler.mjs` |
| `duty-orders.css` | 118 | 值班医嘱 | `duty-orders.html`、`scripts/public-assets.mjs` |
| `duty-orders.html` | 68 | 值班医嘱 | `/duty/orders` ← vercel.json |
| `duty.css` | 16 | 值班入口 | `404.html`、`duty-orders.html`、`duty.html` 等 5 处 |
| `duty.html` | 74 | 值班入口 | `/duty` ← vercel.json |
| `ecg.css` | 292 | 心电图学习 | `ecg.html`、`scripts/public-assets.mjs` |
| `ecg.html` | 59 | 心电图学习 | `/ecg` ← vercel.json |
| `home.html` | 90 | 生成的首页 | scripts/build-home.mjs → / |
| `index.html` | 149 | 首页和模板库源布局 | scripts/build-home.mjs、scripts/clinical-compiler.mjs |
| `labs.css` | 105 | 检验指标 | `labs.html`、`scripts/public-assets.mjs` |
| `labs.html` | 47 | 检验指标 | `/labs` ← vercel.json |
| `library-personal.css` | 3 | 个人模板操作 | `index.html`、`scripts/build-home.mjs`、`scripts/public-assets.mjs` |
| `materials-books.html` | 121 | 跨书检索与出处 | `/materials/books` ← vercel.json |
| `materials-library.css` | 1,416 | 个人资料库与阅读 | `materials-books.html`、`materials-library.html`、`scripts/public-assets.mjs` |
| `materials-library.html` | 387 | 个人资料库与阅读 | `/materials/library` ← vercel.json |
| `note-case.css` | 71 | 文书病例工作区 | `note.html`、`scripts/public-assets.mjs` |
| `note.css` | 68 | 文书生成工作台 | `note.html`、`scripts/public-assets.mjs` |
| `note.html` | 276 | 文书生成工作台 | `/note` ← vercel.json |
| `password-hash.html` | 39 | 口令配置辅助 | `/admin/password` ← vercel.json |
| `pathway.css` | 198 | 临床路径 | `pathway.html`、`scripts/public-assets.mjs` |
| `pathway.html` | 249 | 临床路径 | `/pathway` ← vercel.json |
| `personal-workstation.css` | 335 | 个人工作台 | `scripts/build-home.mjs`、`scripts/public-assets.mjs` |
| `private-gallery.css` | 19 | 私有图库 | `admin.html`、`scripts/public-assets.mjs` |
| `record-quality-v2.js` | 164 | 冻结的医学源资料 | `scripts/code-style.mjs` |
| `search-core.js` | 35 | 共用检索逻辑 | `index.html`、`scripts/audit-clinical-library.mjs`、`scripts/build-home.mjs` 等 6 处 |
| `search.html` | 56 | 统一检索 | `/search` ← vercel.json |
| `site-search.css` | 55 | 站内检索 | `search.html`、`scripts/public-assets.mjs` |
| `styles.css` | 1,193 | 站点通用样式 | `404.html`、`admin.html`、`classification.html` 等 17 处 |
| `theme.css` | 817 | 全站主题与通用组件 | `404.html`、`admin.html`、`classification.html` 等 19 处 |
| `tools-page.css` | 95 | 工具页面 | `tools.html`、`scripts/public-assets.mjs` |
| `tools.html` | 49 | 临床工具集 | `/tools` ← vercel.json |
| `workstation-sections.html` | 96 | 工作台栏目源模板 | scripts/build-home.mjs |
| `writer.css` | 131 | 结构化书写台 | `writer.html`、`scripts/public-assets.mjs` |
| `writer.html` | 238 | 结构化书写台 | `/writer` ← vercel.json |

## B. 页面脚本（101 个文件，23,065 行）

| 入口文件 | 行数 | 职责 | 路由或引用位置举例 |
| --- | --- | --- | --- |
| `js/admin-content.js` | 89 | 管理端内容表单和图片关联 | `admin.html`、`scripts/public-assets.mjs` |
| `js/admin.js` | 205 | 管理会话、编辑器及操作反馈 | `admin.html`、`scripts/public-assets.mjs` |
| `js/classification-data.js` | 716 | 分型列表数据 | `classification.html`、`scripts/department-build.mjs`、`scripts/site-search-build.mjs` 等 4 处 |
| `js/classification-detail-v2-lower.js` | 434 | 下肢分型详情 | `classification.html`、`js/classification.js`、`scripts/site-search-build.mjs` 等 4 处 |
| `js/classification-detail-v2-pelvis-foot.js` | 328 | 骨盆及足部分型详情 | `classification.html`、`js/classification.js`、`scripts/site-search-build.mjs` 等 4 处 |
| `js/classification-detail-v2-upper.js` | 418 | 上肢分型详情 | `classification.html`、`js/classification.js`、`scripts/site-search-build.mjs` 等 4 处 |
| `js/classification-lower-atlas.js` | 388 | 加载分型索引和图卡 | `classification.html`、`js/classification.js`、`scripts/public-assets.mjs` |
| `js/classification-treatment.js` | 208 | 分型相关处理信息 | `classification.html`、`js/classification.js`、`scripts/public-assets.mjs` |
| `js/classification.js` | 191 | 分型检索、筛选和展示 | `classification.html`、`scripts/public-assets.mjs` |
| `js/cms-core.js` | 231 | 客户端内容接口和数据处理 | `index.html`、`scripts/build-home.mjs`、`scripts/clinical-compiler.mjs` 等 4 处 |
| `js/comorbidity-modules.js` | 460 | 合并症独立模块 | `scripts/build-home.mjs`、`scripts/clinical-compiler.mjs`、`scripts/public-assets.mjs` |
| `js/duty-orders.js` | 420 | 医嘱读写、编辑和复制 | `duty-orders.html`、`scripts/public-assets.mjs` |
| `js/duty.js` | 49 | 值班页面操作 | `duty.html`、`scripts/public-assets.mjs` |
| `js/ecg-basics-data.js` | 73 | 心电图专题数据 | `ecg.html`、`scripts/ecg-compiler.mjs`、`scripts/public-assets.mjs` |
| `js/ecg-book-data-2.js` | 412 | 心电图专题数据 | `ecg.html`、`scripts/ecg-compiler.mjs`、`scripts/public-assets.mjs` |
| `js/ecg-book-data-3.js` | 268 | 心电图专题数据 | `ecg.html`、`scripts/ecg-compiler.mjs`、`scripts/public-assets.mjs` |
| `js/ecg-book-data-4.js` | 209 | 心电图专题数据 | `ecg.html`、`scripts/ecg-compiler.mjs`、`scripts/public-assets.mjs` |
| `js/ecg-book-data-5.js` | 282 | 心电图专题数据 | `ecg.html`、`scripts/ecg-compiler.mjs`、`scripts/public-assets.mjs` |
| `js/ecg-book-data.js` | 390 | 心电图专题数据 | `ecg.html`、`scripts/ecg-compiler.mjs`、`scripts/public-assets.mjs` |
| `js/ecg-calculators.js` | 57 | 心电图计算工具 | `ecg.html`、`scripts/ecg-compiler.mjs`、`scripts/public-assets.mjs` |
| `js/ecg-calipers.js` | 84 | 心电图测量卡尺 | `ecg.html`、`scripts/ecg-compiler.mjs`、`scripts/public-assets.mjs` |
| `js/ecg-cases-data.js` | 48 | 心电图专题数据 | `ecg.html`、`scripts/ecg-compiler.mjs`、`scripts/public-assets.mjs` |
| `js/ecg-classic.js` | 391 | 经典心电图条目 | `ecg.html`、`scripts/ecg-compiler.mjs`、`scripts/public-assets.mjs` |
| `js/ecg-data.js` | 1,418 | 心电图专题数据 | `ecg.html`、`scripts/ecg-compiler.mjs`、`scripts/public-assets.mjs` |
| `js/ecg-periop-data.js` | 90 | 心电图专题数据 | `ecg.html`、`scripts/ecg-compiler.mjs`、`scripts/public-assets.mjs` |
| `js/ecg-search.js` | 138 | 心电图搜索 | `ecg.html`、`materials-books.html`、`materials-library.html` 等 6 处 |
| `js/ecg-waveforms.js` | 222 | 心电波形绘制 | `ecg.html`、`scripts/ecg-compiler.mjs`、`scripts/public-assets.mjs` |
| `js/ecg.js` | 557 | 管理心电图页面和交互 | `ecg.html`、`ecg.css`、`scripts/ecg-compiler.mjs` 等 4 处 |
| `js/error-report.js` | 51 | 收集页面错误并上报摘要 | `scripts/error-reporter.mjs`、`scripts/public-assets.mjs` |
| `js/home.js` | 67 | 首页组件和会话交互 | `scripts/build-home.mjs`、`scripts/public-assets.mjs` |
| `js/image-upload.js` | 16 | 图片上传处理 | `admin.html`、`index.html`、`scripts/clinical-compiler.mjs` 等 4 处 |
| `js/labs-data.js` | 376 | 检验数据 | `labs.html`、`scripts/site-search-build.mjs`、`scripts/public-assets.mjs` |
| `js/labs.js` | 162 | 检验条目检索与展示 | `labs.html`、`writer.html`、`scripts/public-assets.mjs` |
| `js/library-loader.js` | 74 | 按需加载模板库 | `scripts/build-home.mjs`、`scripts/clinical-compiler.mjs`、`scripts/public-assets.mjs` |
| `js/library-personal.js` | 66 | 个人模板状态 | `index.html`、`scripts/build-home.mjs`、`scripts/clinical-compiler.mjs` 等 4 处 |
| `js/library-ui.js` | 91 | 阅读器通用界面 | `index.html`、`scripts/build-home.mjs`、`scripts/clinical-compiler.mjs` 等 4 处 |
| `js/materials-books.js` | 799 | 跨书筛选、命中、出处与图像查看 | `materials-books.html`、`scripts/public-assets.mjs` |
| `js/materials-hub.js` | 70 | 资料入口与访问状态 | `scripts/build-home.mjs`、`scripts/public-assets.mjs` |
| `js/materials-library.js` | 1,129 | 私人资料的列表、上传和阅读状态 | `materials-library.html`、`scripts/public-assets.mjs` |
| `js/materials-pdf.js` | 275 | PDF 解析与页面渲染 | `materials-library.html`、`scripts/public-assets.mjs` |
| `js/note-case-core.js` | 85 | 文书工作区数据校验和共用处理 | `note.html`、`api/_note-cases.js`、`scripts/public-assets.mjs` |
| `js/note-case.js` | 625 | 文书工作区交互和保存 | `note.html`、`scripts/public-assets.mjs` |
| `js/note-documents.js` | 151 | 文书类型和配置 | `note.html`、`scripts/public-assets.mjs` |
| `js/note-workflow.js` | 40 | 文书流程控制 | `note.html`、`scripts/public-assets.mjs` |
| `js/note.js` | 634 | 文书生成交互与请求 | `note.html`、`scripts/public-assets.mjs` |
| `js/ortho-exam-scenarios.js` | 717 | 骨科查体场景数据 | `note.html`、`tools.html`、`scripts/public-assets.mjs` |
| `js/ortho-exam.js` | 387 | 骨科查体交互 | `note.html`、`tools.html`、`scripts/public-assets.mjs` |
| `js/password-hash.js` | 44 | 口令配置辅助页面逻辑 | `password-hash.html`、`scripts/public-assets.mjs` |
| `js/pathway-official.js` | 266 | 路径参考数据 | `pathway.html`、`scripts/site-search-build.mjs`、`scripts/public-assets.mjs` |
| `js/pathway.js` | 123 | 路径选择与展示 | `pathway.html`、`scripts/site-search-build.mjs`、`scripts/public-assets.mjs` |
| `js/private-gallery.js` | 99 | 私有图库读写及预览 | `admin.html`、`api/private-gallery.js`、`api/private-image.js` 等 4 处 |
| `js/route-shell.js` | 53 | 页面路由外壳 | `ecg.html`、`ecg.css`、`scripts/clinical-compiler.mjs` 等 4 处 |
| `js/site-search.js` | 171 | 全站搜索交互 | `search.html`、`scripts/public-assets.mjs` |
| `js/special-exams.js` | 85 | 专科检查展示 | `scripts/build-home.mjs`、`scripts/clinical-compiler.mjs`、`scripts/public-assets.mjs` |
| `js/tools-page.js` | 380 | 工具选择和计算交互 | `tools.html`、`scripts/public-assets.mjs` |
| `js/workspace.js` | 32 | 工作台通用交互 | `admin.html`、`duty-orders.html`、`duty.html` 等 16 处 |
| `js/writer-core.js` | 386 | 书写台状态和编排 | `writer.html`、`js/writer-modules.js`、`js/writer-packs.js` 等 5 处 |
| `js/writer-labs.js` | 151 | 书写台检验结果处理 | `writer.html`、`scripts/public-assets.mjs` |
| `js/writer-modules-ortho.js` | 93 | 骨科书写模块 | `writer.html`、`scripts/public-assets.mjs` |
| `js/writer-modules-plan.js` | 38 | 计划模块 | `writer.html`、`scripts/public-assets.mjs` |
| `js/writer-modules.js` | 125 | 模块登记和校验 | `writer.html`、`scripts/writer-authoring-schema.mjs`、`scripts/public-assets.mjs` |
| `js/writer-packs-common.js` | 89 | 病种包公共内容 | `writer.html`、`scripts/public-assets.mjs` |
| `js/writer-packs-guke-ac-joint.js` | 120 | 骨科病种包登记，供书写台选择 | `writer.html`、`scripts/public-assets.mjs` |
| `js/writer-packs-guke-acetabulum.js` | 149 | 骨科病种包登记，供书写台选择 | `writer.html`、`scripts/public-assets.mjs` |
| `js/writer-packs-guke-ankle.js` | 141 | 骨科病种包登记，供书写台选择 | `writer.html`、`scripts/public-assets.mjs` |
| `js/writer-packs-guke-atypical-femur.js` | 149 | 骨科病种包登记，供书写台选择 | `writer.html`、`scripts/public-assets.mjs` |
| `js/writer-packs-guke-calcaneus.js` | 128 | 骨科病种包登记，供书写台选择 | `writer.html`、`scripts/public-assets.mjs` |
| `js/writer-packs-guke-cervical.js` | 136 | 骨科病种包登记，供书写台选择 | `writer.html`、`scripts/public-assets.mjs` |
| `js/writer-packs-guke-clavicle.js` | 125 | 骨科病种包登记，供书写台选择 | `writer.html`、`scripts/public-assets.mjs` |
| `js/writer-packs-guke-distal-femur.js` | 124 | 骨科病种包登记，供书写台选择 | `writer.html`、`scripts/public-assets.mjs` |
| `js/writer-packs-guke-distal-humerus.js` | 142 | 骨科病种包登记，供书写台选择 | `writer.html`、`scripts/public-assets.mjs` |
| `js/writer-packs-guke-distal-radius.js` | 138 | 骨科病种包登记，供书写台选择 | `writer.html`、`scripts/public-assets.mjs` |
| `js/writer-packs-guke-femoral-neck.js` | 145 | 骨科病种包登记，供书写台选择 | `writer.html`、`scripts/public-assets.mjs` |
| `js/writer-packs-guke-femoral-shaft.js` | 144 | 骨科病种包登记，供书写台选择 | `writer.html`、`scripts/public-assets.mjs` |
| `js/writer-packs-guke-forearm-shaft.js` | 135 | 骨科病种包登记，供书写台选择 | `writer.html`、`scripts/public-assets.mjs` |
| `js/writer-packs-guke-hip-dislocation.js` | 138 | 骨科病种包登记，供书写台选择 | `writer.html`、`scripts/public-assets.mjs` |
| `js/writer-packs-guke-humeral-shaft.js` | 141 | 骨科病种包登记，供书写台选择 | `writer.html`、`scripts/public-assets.mjs` |
| `js/writer-packs-guke-intertrochanteric.js` | 102 | 骨科病种包登记，供书写台选择 | `writer.html`、`scripts/public-assets.mjs` |
| `js/writer-packs-guke-knee-dislocation.js` | 151 | 骨科病种包登记，供书写台选择 | `writer.html`、`scripts/public-assets.mjs` |
| `js/writer-packs-guke-lisfranc.js` | 142 | 骨科病种包登记，供书写台选择 | `writer.html`、`scripts/public-assets.mjs` |
| `js/writer-packs-guke-metacarpal.js` | 128 | 骨科病种包登记，供书写台选择 | `writer.html`、`scripts/public-assets.mjs` |
| `js/writer-packs-guke-olecranon.js` | 121 | 骨科病种包登记，供书写台选择 | `writer.html`、`scripts/public-assets.mjs` |
| `js/writer-packs-guke-patella.js` | 97 | 骨科病种包登记，供书写台选择 | `writer.html`、`scripts/public-assets.mjs` |
| `js/writer-packs-guke-pelvic-ring.js` | 145 | 骨科病种包登记，供书写台选择 | `writer.html`、`scripts/public-assets.mjs` |
| `js/writer-packs-guke-periprosthetic-femur.js` | 152 | 骨科病种包登记，供书写台选择 | `writer.html`、`scripts/public-assets.mjs` |
| `js/writer-packs-guke-pilon.js` | 209 | 骨科病种包登记，供书写台选择 | `writer.html`、`scripts/public-assets.mjs` |
| `js/writer-packs-guke-proximal-humerus.js` | 123 | 骨科病种包登记，供书写台选择 | `writer.html`、`scripts/public-assets.mjs` |
| `js/writer-packs-guke-quadriceps-tendon.js` | 134 | 骨科病种包登记，供书写台选择 | `writer.html`、`scripts/public-assets.mjs` |
| `js/writer-packs-guke-radial-head.js` | 129 | 骨科病种包登记，供书写台选择 | `writer.html`、`scripts/public-assets.mjs` |
| `js/writer-packs-guke-scaphoid.js` | 119 | 骨科病种包登记，供书写台选择 | `writer.html`、`scripts/public-assets.mjs` |
| `js/writer-packs-guke-scapula.js` | 136 | 骨科病种包登记，供书写台选择 | `writer.html`、`scripts/public-assets.mjs` |
| `js/writer-packs-guke-shoulder-instability.js` | 136 | 骨科病种包登记，供书写台选择 | `writer.html`、`scripts/public-assets.mjs` |
| `js/writer-packs-guke-subtrochanteric.js` | 105 | 骨科病种包登记，供书写台选择 | `writer.html`、`scripts/public-assets.mjs` |
| `js/writer-packs-guke-talus.js` | 146 | 骨科病种包登记，供书写台选择 | `writer.html`、`scripts/public-assets.mjs` |
| `js/writer-packs-guke-terrible-triad.js` | 124 | 骨科病种包登记，供书写台选择 | `writer.html`、`scripts/public-assets.mjs` |
| `js/writer-packs-guke-tha.js` | 143 | 骨科病种包登记，供书写台选择 | `writer.html`、`scripts/public-assets.mjs` |
| `js/writer-packs-guke-tibial-plateau.js` | 125 | 骨科病种包登记，供书写台选择 | `writer.html`、`scripts/public-assets.mjs` |
| `js/writer-packs-guke-tibial-spiral.js` | 119 | 骨科病种包登记，供书写台选择 | `writer.html`、`scripts/public-assets.mjs` |
| `js/writer-packs-guke-tka.js` | 97 | 骨科病种包登记，供书写台选择 | `writer.html`、`scripts/public-assets.mjs` |
| `js/writer-packs.js` | 470 | 病种包登记和校验 | `writer.html`、`scripts/writer-authoring-schema.mjs`、`scripts/public-assets.mjs` |
| `js/writer.js` | 931 | 书写台页面编排和预览 | `writer.html`、`scripts/public-assets.mjs` |

## C. API 入口与内部模块（36 个文件，3,319 行）

| 入口文件 | 行数 | 职责 | 路由或引用位置举例 |
| --- | --- | --- | --- |
| `api/_auth.js` | 147 | 会话签发、读取与续期，验证管理员口令并提供配置自检 | `api/_content-history.js`、`api/_note-case-handler.js`、`api/_security.js` 等 12 处 |
| `api/_blob-auth.js` | 57 | 私有 Blob 读写适配，逐次检查静态凭据和选项白名单 | `api/_book-service.js`、`api/_content-store.js`、`api/_duty-orders-store.js` 等 14 处 |
| `api/_book-answer.js` | 61 | 按证据校验 AI 摘录及出处，控制调用和异常 | `api/_book-service.js` |
| `api/_book-figures.js` | 101 | 校验私有图包、定位插图并管理缓存 | `api/_book-search.js`、`api/_book-service.js`、`scripts/build-book-figures.mjs` |
| `api/_book-matches.js` | 78 | 计算检索命中与高亮片段 | `api/_book-search.js` |
| `api/_book-search.js` | 253 | 校验目录与分块，执行筛选、召回及结果组织 | `api/_book-service.js`、`scripts/build-book-figures.mjs` |
| `api/_book-service.js` | 157 | 协调书目、分块回执、检索、插图与回答 | `api/materials.js` |
| `api/_book-stream.js` | 63 | 解析上游流式响应并增量交付条目 | `api/_book-answer.js` |
| `api/_book-terms.js` | 40 | 统一索引和检索的分词、分片规则 | `api/_book-matches.js`、`api/_book-search.js`、`scripts/build-book-figures.mjs` 等 4 处 |
| `api/_client-error.js` | 41 | 校验浏览器报错，按权限提供查阅与清空 | `api/login-log.js` |
| `api/_content-history.js` | 16 | 管理员读取或恢复内容历史版本 | `api/content.js` |
| `api/_content-store.js` | 103 | 封装内容读取、修订冲突和历史存储 | `api/_book-answer.js`、`api/_book-figures.js`、`api/_book-service.js` 等 14 处 |
| `api/_duty-orders-seed.js` | 10 | 提供值班医嘱初始化数据 | `api/_duty-orders-store.js` |
| `api/_duty-orders-store.js` | 110 | 保存医嘱及修订，处理冲突 | `api/duty-orders.js` |
| `api/_login-log.js` | 66 | 汇总成功及失败的登录记录 | `api/login-log.js`、`api/login.js` |
| `api/_materials-store.js` | 585 | 处理私有资料的元数据、分块及版本管理 | `api/_book-service.js`、`api/materials.js` |
| `api/_memory-limit.js` | 40 | 提供进程内限流计数器 | `api/_monitoring.js`、`api/_note-limit.js`、`api/_rate-limit.js` |
| `api/_monitoring.js` | 160 | 汇总错误、去重、限流并包装服务端处理器 | `api/_client-error.js`、`api/content.js`、`api/duty-orders.js` 等 12 处 |
| `api/_note-case-handler.js` | 26 | 验证会话后分发个人文书工作区请求 | `api/note-generate.js` |
| `api/_note-cases.js` | 95 | 按用户读写文书工作区及校验修订 | `api/_note-case-handler.js` |
| `api/_note-limit.js` | 60 | 限制 AI 接口请求额度 | `api/_book-service.js`、`api/note-generate.js` |
| `api/_note-models.js` | 22 | 读取并缓存可选模型列表 | `api/note-generate.js` |
| `api/_private-gallery.js` | 17 | 校验图库元数据与私有图像路径 | `api/private-gallery.js`、`api/private-image.js` |
| `api/_rate-limit.js` | 99 | 处理登录失败计数、节流及成功后的清理 | `api/login.js` |
| `api/_security.js` | 59 | 执行方法、同源、会话、请求标识与请求体检查 | `api/_client-error.js`、`api/_content-history.js`、`api/_note-case-handler.js` 等 14 处 |
| `api/content.js` | 29 | GET 受发布开关和会话约束，PUT 写内容，history 分发历史操作 | `/api/content` ← `js/admin.js`、`js/cms-core.js` |
| `api/duty-orders.js` | 27 | GET / PUT / POST 管理值班医嘱 | `/api/duty-orders` ← `js/duty-orders.js` |
| `api/image.js` | 59 | GET 校验内容图片的公开资格或管理员身份后读取 | `/api/image` ← `js/admin-content.js`、`js/cms-core.js` |
| `api/login-log.js` | 21 | GET 读取登录记录，errors 分发错误上报和管理 | `/api/login-log` ← `js/admin.js`、`js/error-report.js` |
| `api/login.js` | 34 | POST 校验口令、节流并签发会话 | `/api/login` ← `js/admin.js`、`js/cms-core.js` |
| `api/materials.js` | 202 | GET / POST / PUT / DELETE 分发私人资料、书目、插图与跨书检索 | `/api/materials` ← `js/materials-books.js`、`js/materials-hub.js`、`js/materials-library.js` |
| `api/note-generate.js` | 351 | GET / POST 分发文书存取、模型列表和 AI 生成 | `/api/note-generate` ← `js/note-case.js`、`js/note.js` |
| `api/private-gallery.js` | 53 | GET / POST 管理私有图库 | `/api/private-gallery` ← `js/private-gallery.js` |
| `api/private-image.js` | 23 | GET 在图库校验后读取私有图片 | `/api/private-image` ← `js/private-gallery.js` |
| `api/session.js` | 21 | GET 报告会话状态并按条件续期，DELETE 退出 | `/api/session` ← `js/admin.js`、`js/cms-core.js`、`js/home.js`、`js/materials-books.js` |
| `api/upload.js` | 33 | POST 校验图片后写私有存储 | `/api/upload` ← `js/admin.js`、`js/cms-core.js` |

## D. 构建、开发与运维脚本（41 个文件，4,052 行）

| 入口文件 | 行数 | 职责 | 路由或引用位置举例 |
| --- | --- | --- | --- |
| `scripts/agent-context.mjs` | 42 | 校验文档清单、常驻指令字节数、直接依赖许可 | CLI + test/agent-context.test.js |
| `scripts/asset-versions.mjs` | 42 | 对构建产物计算内容摘要并更新资源引用 | `scripts/build-home.mjs` |
| `scripts/atlas-assets.mjs` | 77 | 推导图谱对象名，检查外置地址，列出同步清单 | `scripts/build-home.mjs`、`scripts/lower-atlas.mjs`、`scripts/sync-atlas-to-r2.mjs` |
| `scripts/audit-clinical-library.mjs` | 95 | 复核临床账本及受控修订入口 | `package.json`、`scripts/clinical-conditional-language-audit.mjs`、`scripts/operative-conditional-audit.mjs` |
| `scripts/backup-blob.mjs` | 103 | 备份与核验私有对象，本次未执行 | `.github/workflows/blob-backup.yml`、`scripts/restore-blob.mjs` |
| `scripts/book-passages.mjs` | 244 | 从 OCR 结果分段并绑定页码 | `scripts/build-book-figures.mjs`、`scripts/build-book-index.mjs` |
| `scripts/build-book-figures.mjs` | 241 | 导入工具，生成书籍图包和引用 | 导入 CLI + test/book-figures-build.test.js |
| `scripts/build-book-index.mjs` | 141 | 导入工具，构建跨书索引分块 | 导入 CLI + test/book-index.test.js |
| `scripts/build-home.mjs` | 173 | 汇总站点构建、模板开关、搜索与发布校验 | `package.json` |
| `scripts/cleanup-rate-state.mjs` | 50 | 统计或按指定参数清理限流状态，本次未执行 | `.github/workflows/blob-backup.yml` |
| `scripts/clinical-audit-rules.mjs` | 138 | 定义质量审查规则 | `scripts/clinical-quality-audit.mjs` |
| `scripts/clinical-baseline.mjs` | 7 | 固定既有历史基线的提交及摘要 | `scripts/clinical-inventory.mjs` |
| `scripts/clinical-compiler.mjs` | 141 | 编译医学源数据、清单和页面 | `scripts/audit-clinical-library.mjs`、`scripts/build-home.mjs` |
| `scripts/clinical-conditional-language-audit.mjs` | 36 | 检查条件表述并给出统计 | `package.json` |
| `scripts/clinical-inventory.mjs` | 250 | 对照临床身份、正文摘要和历史基线 | `scripts/audit-clinical-library.mjs`、`scripts/clinical-compiler.mjs`、`scripts/clinical-new-disease.mjs` 等 4 处 |
| `scripts/clinical-new-disease.mjs` | 121 | 按既有结构建立待审核新病种 | `package.json` |
| `scripts/clinical-quality-audit.mjs` | 39 | 执行质量报告及阻断检查 | `package.json` |
| `scripts/clinical-source.mjs` | 86 | 加载病种源和索引 | `scripts/audit-clinical-library.mjs`、`scripts/clinical-compiler.mjs`、`scripts/clinical-new-disease.mjs` 等 4 处 |
| `scripts/clinical-updates.mjs` | 112 | 生成或应用已授权的账本修订 | `scripts/audit-clinical-library.mjs` |
| `scripts/code-style.mjs` | 139 | 检查编码、语法、禁止写法与页面基线 | `package.json` |
| `scripts/css-guard.mjs` | 220 | 检查层叠覆盖、未使用规则与预算 | `package.json` |
| `scripts/department-build.mjs` | 72 | 生成科室入口页面 | `scripts/build-home.mjs`、`scripts/clinical-compiler.mjs` |
| `scripts/ecg-compiler.mjs` | 105 | 拆分并编译心电图壳和数据 | `scripts/build-home.mjs`、`scripts/site-search-build.mjs` |
| `scripts/error-reporter.mjs` | 22 | 给页面注入错误上报脚本 | `scripts/build-home.mjs` |
| `scripts/evaluate-note-generation.mjs` | 95 | 准备合成评估集，可选外部调用，本次未执行 | CLI，见 docs/note-generation-acceptance-20261116.md |
| `scripts/fixtures/note-cases.mjs` | 55 | 提供文书评估用虚构样本 | `scripts/evaluate-note-generation.mjs` |
| `scripts/hash-password.mjs` | 19 | 本地口令配置工具，本次未执行 | CLI，见 api/_auth.js |
| `scripts/lower-atlas.mjs` | 90 | 根据目录核验上下肢图像与摘要，生成分型索引 | `scripts/build-home.mjs` |
| `scripts/navigation-build.mjs` | 166 | 同步导航并更新构建页面 | `package.json`、`scripts/build-home.mjs`、`theme.css` |
| `scripts/operative-conditional-audit.mjs` | 50 | 检查手术相关条件表述 | `package.json` |
| `scripts/pdfjs-build.mjs` | 89 | 复制 PDF.js 运行资源及写入拼音表 | `scripts/build-home.mjs` |
| `scripts/perf-baseline.mjs` | 102 | 用本地浏览器采集页面性能指标 | `package.json` |
| `scripts/pinyin-initials.mjs` | 42 | 解析拼音首字母映射 | `scripts/pdfjs-build.mjs`、`scripts/site-search-build.mjs` |
| `scripts/pinyin-table.mjs` | 44 | 生成首字母映射数据 | CLI，生成 config/pinyin-initials.json |
| `scripts/public-assets.mjs` | 45 | 定义公开资源白名单、源路径和髌骨卡片 | `scripts/atlas-assets.mjs`、`scripts/build-home.mjs`、`scripts/clinical-compiler.mjs` 等 6 处 |
| `scripts/public-resources.mjs` | 35 | 校验路由目标和公开资源引用完整性 | `scripts/build-home.mjs` |
| `scripts/restore-blob.mjs` | 37 | 备份验证和显式恢复入口，本次未执行 | CLI，见 docs/backup.md |
| `scripts/site-search-build.mjs` | 191 | 生成站内公开检索数据 | `scripts/build-home.mjs` |
| `scripts/subtype-figures.mjs` | 174 | 维护亚型和插图的对应关系 | `scripts/lower-atlas.mjs` |
| `scripts/sync-atlas-to-r2.mjs` | 93 | 计算缺失项并同步到对象存储，本次未执行 | `.github/workflows/atlas-r2-sync.yml` |
| `scripts/writer-authoring-schema.mjs` | 29 | 导出书写台模块与病种包定义 | CLI + test/writer-authoring-schema.test.js |

## E. 数据源与测试边界

| 入口 | 行数 | 职责及消费者 |
| --- | --- | --- |
| `content/clinical-library/baseline.json` | 13,328 | 历史账本或发布策略，供 clinical-inventory.mjs、clinical-updates.mjs 核验 |
| `content/clinical-library/publication.json` | 8,153 | 历史账本或发布策略，供 clinical-inventory.mjs、clinical-updates.mjs 核验 |
| `content/clinical-library/records.jsonl` | 5,361 | 历史账本或发布策略，供 clinical-inventory.mjs、clinical-updates.mjs 核验 |
| `content/clinical-library/revisions.json` | 5,305 | 历史账本或发布策略，供 clinical-inventory.mjs、clinical-updates.mjs 核验 |
| `content/clinical-library/source/fuke/妊娠组织物残留.json` | 123 | 医学源或历史对照，供 clinical-source.mjs、临床编译和身份核验 |
| `content/clinical-library/source/guke/THA.json` | 848 | 医学源或历史对照，供 clinical-source.mjs、临床编译和身份核验 |
| `content/clinical-library/source/guke/TKA.json` | 1,703 | 医学源或历史对照，供 clinical-source.mjs、临床编译和身份核验 |
| `content/clinical-library/source/guke/人工股骨头置换.json` | 793 | 医学源或历史对照，供 clinical-source.mjs、临床编译和身份核验 |
| `content/clinical-library/source/guke/桡骨远端骨折.json` | 763 | 医学源或历史对照，供 clinical-source.mjs、临床编译和身份核验 |
| `content/clinical-library/source/guke/股骨转子间骨折.json` | 826 | 医学源或历史对照，供 clinical-source.mjs、临床编译和身份核验 |
| `content/clinical-library/source/guke/肩锁关节脱位.json` | 813 | 医学源或历史对照，供 clinical-source.mjs、临床编译和身份核验 |
| `content/clinical-library/source/guke/胫骨干骨折.json` | 763 | 医学源或历史对照，供 clinical-source.mjs、临床编译和身份核验 |
| `content/clinical-library/source/guke/胫骨平台骨折.json` | 482 | 医学源或历史对照，供 clinical-source.mjs、临床编译和身份核验 |
| `content/clinical-library/source/guke/通用场景.json` | 38 | 医学源或历史对照，供 clinical-source.mjs、临床编译和身份核验 |
| `content/clinical-library/source/guke/锁骨骨折.json` | 763 | 医学源或历史对照，供 clinical-source.mjs、临床编译和身份核验 |
| `content/clinical-library/source/index.json` | 598 | 医学源或历史对照，供 clinical-source.mjs、临床编译和身份核验 |
| `content/clinical-library/source/legacy-rendered.json` | 377 | 医学源或历史对照，供 clinical-source.mjs、临床编译和身份核验 |
| `content/clinical-library/source/puwai/肝脓肿.json` | 101 | 医学源或历史对照，供 clinical-source.mjs、临床编译和身份核验 |
| `content/clinical-library/source/shennei/化疗药物性肾功能损伤.json` | 79 | 医学源或历史对照，供 clinical-source.mjs、临床编译和身份核验 |
| `content/fracture-atlas/lower-limb/catalog.json` | 30,076 | 分型索引，由 scripts/lower-atlas.mjs 和 atlas-assets.mjs 读取 |
| `content/fracture-atlas/upper-limb/catalog.json` | 27,238 | 分型索引，由 scripts/lower-atlas.mjs 和 atlas-assets.mjs 读取 |

| 图片目录 | JPG 数 | 总字节 | 消费者 |
| --- | --- | --- | --- |
| `content/fracture-atlas/lower-limb/cards` | 668 | 381,900,368 | 构建、摘要校验及 R2 同步工具 |
| `content/fracture-atlas/lower-limb/thumbs` | 693 | 20,004,225 | 构建、摘要校验及 R2 同步工具 |
| `content/fracture-atlas/patella` | 25 | 16,704,077 | 构建、摘要校验及 R2 同步工具 |
| `content/fracture-atlas/upper-limb/cards` | 533 | 288,791,050 | 构建、摘要校验及 R2 同步工具 |
| `content/fracture-atlas/upper-limb/thumbs` | 533 | 14,588,946 | 构建、摘要校验及 R2 同步工具 |

测试由 `node --test test/*.test.js` 和 `node --test e2e/*.test.cjs` 收集。辅助文件由测试导入。来源列取测试内对源脚本和页面的直接引用示例，其他运行时依赖可能由夹具间接注入。

| 测试或夹具 | 行数 | 类型 | 直接关联示例 |
| --- | --- | --- | --- |
| `e2e/materials-library.test.cjs` | 538 | 浏览器回归 | `api/_auth.js`、`api/_book-service.js`、`api/_materials-store.js` |
| `e2e/private-gallery.test.cjs` | 100 | 浏览器回归 | `admin.html`、`api/_auth.js`、`api/_content-history.js` |
| `e2e/site.test.cjs` | 4,402 | 浏览器回归 | `404.html`、`api/note-generate.js`、`app.js` |
| `test/_later-reviewed-groups.js` | 31 | 测试夹具 | 间接依赖或本地夹具 |
| `test/_offline-blob.js` | 123 | 测试夹具 | 间接依赖或本地夹具 |
| `test/_removed-cases.js` | 14 | 测试夹具 | `scripts/clinical-inventory.mjs` |
| `test/agent-context.test.js` | 36 | 单元 / 集成 | `app.js`、`scripts/agent-context.mjs` |
| `test/app-markers.test.js` | 25 | 单元 / 集成 | `app.js`、`scripts/clinical-source.mjs` |
| `test/atlas-external.test.js` | 76 | 单元 / 集成 | `classification.html`、`scripts/atlas-assets.mjs`、`scripts/build-home.mjs` |
| `test/backup.test.js` | 116 | 单元 / 集成 | `api/content.js`、`api/login-log.js`、`scripts/backup-blob.mjs` |
| `test/blob-auth.test.js` | 313 | 单元 / 集成 | `api/_auth.js`、`api/_blob-auth.js`、`api/_content-store.js` |
| `test/book-figures-build.test.js` | 137 | 单元 / 集成 | `api/_book-search.js`、`api/content.js`、`scripts/build-book-figures.mjs` |
| `test/book-index.test.js` | 182 | 单元 / 集成 | `api/_book-answer.js`、`api/_book-search.js`、`api/_book-terms.js` |
| `test/book-stream.test.js` | 103 | 单元 / 集成 | `api/_book-answer.js` |
| `test/case-templates.test.js` | 55 | 单元 / 集成 | `departments.js`、`index.html`、`scripts/audit-clinical-library.mjs` |
| `test/classification-treatment.test.js` | 48 | 单元 / 集成 | `classification.html`、`js/classification-data.js`、`js/classification-detail-v2-lower.js` |
| `test/classification.test.js` | 93 | 单元 / 集成 | `classification.html`、`js/classification-data.js`、`js/classification-detail-v2-lower.js` |
| `test/clavicle-complete.test.js` | 39 | 单元 / 集成 | `scripts/audit-clinical-library.mjs`、`scripts/clinical-compiler.mjs`、`scripts/clinical-inventory.mjs` |
| `test/clinical-compiler.test.js` | 110 | 单元 / 集成 | `index.html`、`js/cms-core.js`、`scripts/clinical-compiler.mjs` |
| `test/clinical-copy-style.test.js` | 117 | 单元 / 集成 | 间接依赖或本地夹具 |
| `test/clinical-departments.test.js` | 48 | 单元 / 集成 | `config/site-modules.mjs`、`scripts/clinical-compiler.mjs`、`scripts/clinical-inventory.mjs` |
| `test/clinical-inventory.test.js` | 115 | 单元 / 集成 | `app.js`、`departments.js`、`index.html` |
| `test/clinical-json-source.test.js` | 63 | 单元 / 集成 | `app.js`、`departments.js`、`scripts/clinical-compiler.mjs` |
| `test/clinical-links.test.js` | 37 | 单元 / 集成 | `index.html`、`js/library-loader.js`、`scripts/clinical-compiler.mjs` |
| `test/clinical-new-disease.test.js` | 67 | 单元 / 集成 | `scripts/clinical-new-disease.mjs`、`scripts/clinical-source.mjs`、`scripts/public-assets.mjs` |
| `test/clinical-quality-audit.test.js` | 70 | 单元 / 集成 | `scripts/clinical-audit-rules.mjs`、`scripts/clinical-compiler.mjs` |
| `test/clinical-updates.test.js` | 162 | 单元 / 集成 | `index.html`、`scripts/audit-clinical-library.mjs`、`scripts/clinical-compiler.mjs` |
| `test/code-style.test.js` | 50 | 单元 / 集成 | `scripts/code-style.mjs` |
| `test/comorbidity-modules.test.js` | 197 | 单元 / 集成 | `js/comorbidity-modules.js` |
| `test/content-store.test.js` | 115 | 单元 / 集成 | `api/_content-history.js`、`api/_content-store.js`、`api/content.js` |
| `test/continuous-reader.test.js` | 184 | 单元 / 集成 | `departments.js` |
| `test/css-layering.test.js` | 47 | 单元 / 集成 | `scripts/css-guard.mjs`、`scripts/public-assets.mjs`、`theme.css` |
| `test/department-build.test.js` | 150 | 单元 / 集成 | `classification.html`、`config/site-modules.mjs`、`departments.js` |
| `test/duty-orders.test.js` | 191 | 单元 / 集成 | `api/_auth.js`、`api/_duty-orders-seed.js`、`api/_duty-orders-store.js` |
| `test/e2e-waits.test.js` | 13 | 单元 / 集成 | 间接依赖或本地夹具 |
| `test/ecg-framework.test.js` | 125 | 单元 / 集成 | `ecg.html`、`js/ecg-book-data-5.js`、`js/ecg-calipers.js` |
| `test/ecg.test.js` | 191 | 单元 / 集成 | `js/ecg-basics-data.js`、`js/ecg-book-data-2.js`、`js/ecg-book-data-3.js` |
| `test/home-build.test.js` | 21 | 单元 / 集成 | `home.html`、`index.html`、`js/home.js` |
| `test/home-stats.test.js` | 15 | 单元 / 集成 | `home.html`、`scripts/public-assets.mjs`、`workstation-sections.html` |
| `test/intertrochanteric-preop-20261029.test.js` | 33 | 单元 / 集成 | 间接依赖或本地夹具 |
| `test/intertrochanteric-update.test.js` | 72 | 单元 / 集成 | `departments.js`、`scripts/audit-clinical-library.mjs`、`scripts/clinical-compiler.mjs` |
| `test/js-directory.test.js` | 33 | 单元 / 集成 | `app.js`、`departments.js`、`js/note.js` |
| `test/labs-audit.test.js` | 384 | 单元 / 集成 | `api/_duty-orders-seed.js`、`js/ecg-book-data-3.js`、`js/ecg-cases-data.js` |
| `test/labs.test.js` | 53 | 单元 / 集成 | `config/site-modules.mjs`、`js/ecg-data.js`、`js/labs-data.js` |
| `test/legacy-chain.mjs` | 49 | 测试夹具 | `index.html`、`scripts/public-assets.mjs` |
| `test/lower-atlas.test.js` | 42 | 单元 / 集成 | `scripts/public-assets.mjs` |
| `test/lumbar-withdrawal.test.js` | 136 | 单元 / 集成 | `departments.js`、`index.html`、`js/library-personal.js` |
| `test/materials-api.test.js` | 684 | 单元 / 集成 | `api/_auth.js`、`api/_book-figures.js`、`api/_book-service.js` |
| `test/materials-ui.test.js` | 76 | 单元 / 集成 | `config/site-modules.mjs`、`js/materials-hub.js`、`js/materials-library.js` |
| `test/mobile-homepage.test.js` | 19 | 单元 / 集成 | `ecg.css`、`personal-workstation.css`、`theme.css` |
| `test/mobile-navigation.test.js` | 31 | 单元 / 集成 | `departments.js`、`index.html`、`styles.css` |
| `test/monitoring.test.js` | 136 | 单元 / 集成 | `api/_client-error.js`、`api/_monitoring.js`、`app.js` |
| `test/navigation-build.test.js` | 112 | 单元 / 集成 | `classification.html`、`config/site-modules.mjs`、`index.html` |
| `test/note-case-framework.test.js` | 207 | 单元 / 集成 | `api/_auth.js`、`api/_note-case-handler.js`、`api/_note-cases.js` |
| `test/note-clinical.test.js` | 66 | 单元 / 集成 | `api/note-generate.js`、`scripts/fixtures/note-cases.mjs` |
| `test/note-generate.test.js` | 401 | 单元 / 集成 | `api/_auth.js`、`api/note-generate.js`、`config/site-modules.mjs` |
| `test/note-workflow.test.js` | 93 | 单元 / 集成 | `api/note-generate.js`、`js/note-workflow.js` |
| `test/ortho-audit-runtime.test.js` | 64 | 单元 / 集成 | `index.html`、`scripts/public-assets.mjs` |
| `test/ortho-exam-scenarios.test.js` | 22 | 单元 / 集成 | `js/ortho-exam-scenarios.js` |
| `test/ortho-exam.test.js` | 61 | 单元 / 集成 | `js/ortho-exam.js` |
| `test/page-icons.test.js` | 14 | 单元 / 集成 | `index.html`、`scripts/public-assets.mjs` |
| `test/pathway.test.js` | 51 | 单元 / 集成 | `departments.js`、`index.html`、`js/pathway-official.js` |
| `test/performance-stage2.test.js` | 63 | 单元 / 集成 | `js/cms-core.js`、`js/ecg-search.js`、`js/note.js` |
| `test/private-gallery.test.js` | 127 | 单元 / 集成 | `api/_auth.js`、`api/_content-store.js`、`api/content.js` |
| `test/public-resources.test.js` | 23 | 单元 / 集成 | `index.html`、`scripts/public-resources.mjs` |
| `test/rate-limit-memory.test.js` | 128 | 单元 / 集成 | `api/_memory-limit.js`、`api/_monitoring.js`、`api/_note-limit.js` |
| `test/rate-state-cleanup.test.js` | 68 | 单元 / 集成 | `api/_blob-auth.js`、`api/content.js`、`api/login-log.js` |
| `test/readable-text.test.js` | 37 | 单元 / 集成 | `scripts/public-assets.mjs` |
| `test/reviewed-operative-pass.test.js` | 29 | 单元 / 集成 | `scripts/clinical-compiler.mjs` |
| `test/route-shell.test.js` | 103 | 单元 / 集成 | `departments.js`、`ecg.html`、`js/ecg.js` |
| `test/search-runtime.test.js` | 49 | 单元 / 集成 | `search-core.js` |
| `test/security-log-dispatch.test.js` | 13 | 单元 / 集成 | `api/login-log.js` |
| `test/security.test.js` | 507 | 单元 / 集成 | `api/_auth.js`、`api/_content-history.js`、`api/_login-log.js` |
| `test/shared-header-versions.test.js` | 71 | 单元 / 集成 | `admin.html`、`app.js`、`classification.html` |
| `test/site-optimization.test.js` | 37 | 单元 / 集成 | `app.js`、`departments.js`、`index.html` |
| `test/site-registry.test.js` | 144 | 单元 / 集成 | `config/site-modules.mjs`、`departments.js`、`home.html` |
| `test/site-search.test.js` | 120 | 单元 / 集成 | `config/site-modules.mjs`、`index.html`、`js/ecg-search.js` |
| `test/special-exams.test.js` | 97 | 单元 / 集成 | `js/comorbidity-modules.js`、`js/special-exams.js` |
| `test/template-refresh.test.js` | 32 | 单元 / 集成 | `departments.js`、`js/cms-core.js` |
| `test/tha-complete.test.js` | 55 | 单元 / 集成 | `scripts/audit-clinical-library.mjs`、`scripts/clinical-compiler.mjs`、`scripts/clinical-inventory.mjs` |
| `test/tka-complete.test.js` | 62 | 单元 / 集成 | `scripts/audit-clinical-library.mjs`、`scripts/clinical-compiler.mjs`、`scripts/clinical-inventory.mjs` |
| `test/tka-refinement.test.js` | 75 | 单元 / 集成 | `index.html`、`scripts/clinical-compiler.mjs` |
| `test/upper-atlas.test.js` | 43 | 单元 / 集成 | 间接依赖或本地夹具 |
| `test/writer-authoring-schema.test.js` | 43 | 单元 / 集成 | `scripts/writer-authoring-schema.mjs` |
| `test/writer-core.test.js` | 375 | 单元 / 集成 | `index.html`、`js/writer-core.js`、`js/writer.js` |
| `test/writer-labs.test.js` | 82 | 单元 / 集成 | `js/labs.js`、`js/writer-labs.js` |
| `test/writer-modules.test.js` | 163 | 单元 / 集成 | `js/writer-core.js`、`js/writer-modules-ortho.js`、`js/writer-modules.js` |
| `test/writer-packs.test.js` | 914 | 单元 / 集成 | `js/writer-core.js`、`js/writer-packs-common.js`、`js/writer-packs.js` |

## F. 远程分支全量清单

快照为北京时间 2026-12-30 00:11，按提交时间从早到晚。已合入的判断需要当前分支头属于 main 历史，或同名分支以同一提交为头的 PR 已合入 main。压缩合并后不一定满足祖先关系。仅有同名旧 PR 的不算。最后提交日期用北京时间，天数按经过的完整 24 小时计算，超龄严格按时间差大于 60 天判定。未确认表示这两条证据都缺少，不能推断从未合并。

共 231 条，祖先证据 10 条，PR 精确匹配 205 条，并集 205 条。超龄 54 条，其中 47 条有合入证据。保留默认分支、开放 PR 和用途未明项。其余请负责人核对保留目的、历史回退与部署禁用规则后逐项决定。

| 分支 | 当前头 | 最后提交 | 天数 | 超 60 天 | 证据 / 处置 |
| --- | --- | --- | --- | --- | --- |
| `clinical-progress-and-opnotes-20261009` | `44a673dd` | 2026-10-09 | 81 | 是 | 未确认，保留 |
| `preview/disease-case-workspace` | `51b6085b` | 2026-10-10 | 80 | 是 | 已合入 [#2](https://github.com/heyiwei978-web/hajimi/pull/2) · 祖先 |
| `fix/ortho-course-discharge-rounds` | `94677d22` | 2026-10-10 | 80 | 是 | 已合入 [#3](https://github.com/heyiwei978-web/hajimi/pull/3) · 祖先 |
| `feature/classification-hub-17-ortho` | `21ae8bf5` | 2026-10-10 | 80 | 是 | 已合入 [#4](https://github.com/heyiwei978-web/hajimi/pull/4) · 祖先 |
| `feature/classification-morphology-v2` | `a8332f9a` | 2026-10-10 | 80 | 是 | 已合入 [#5](https://github.com/heyiwei978-web/hajimi/pull/5) · 祖先 |
| `security/image-access-scrypt` | `d5654d9e` | 2026-10-11 | 79 | 是 | 已合入 [#6](https://github.com/heyiwei978-web/hajimi/pull/6) |
| `layout/nav-consistency` | `cf95f32b` | 2026-10-11 | 79 | 是 | 已合入 [#7](https://github.com/heyiwei978-web/hajimi/pull/7) |
| `security/pbkdf2-browser-hash` | `37fcbb38` | 2026-10-11 | 79 | 是 | 已合入 [#8](https://github.com/heyiwei978-web/hajimi/pull/8) |
| `ecg/atlas-batch2` | `3989e723` | 2026-10-11 | 79 | 是 | 已合入 [#9](https://github.com/heyiwei978-web/hajimi/pull/9) |
| `ecg/references-review` | `13687ffe` | 2026-10-11 | 79 | 是 | 已合入 [#10](https://github.com/heyiwei978-web/hajimi/pull/10) |
| `ecg/batch1-subtypes` | `97e2bdf1` | 2026-10-12 | 78 | 是 | 已合入 [#11](https://github.com/heyiwei978-web/hajimi/pull/11) |
| `ecg/batch3-periop` | `7dc28c26` | 2026-10-12 | 78 | 是 | 已合入 [#12](https://github.com/heyiwei978-web/hajimi/pull/12) |
| `ecg/batch4-basics-tools` | `96d3d8e3` | 2026-10-12 | 78 | 是 | 已合入 [#13](https://github.com/heyiwei978-web/hajimi/pull/13) |
| `ecg/batch5-cases-reports` | `d55c62c3` | 2026-10-12 | 78 | 是 | 已合入 [#14](https://github.com/heyiwei978-web/hajimi/pull/14) |
| `ecg/batch6-textbook` | `627b32af` | 2026-10-12 | 78 | 是 | 已合入 [#15](https://github.com/heyiwei978-web/hajimi/pull/15) |
| `ecg/batch7-arrhythmia` | `5f9cac9e` | 2026-10-12 | 78 | 是 | 已合入 [#16](https://github.com/heyiwei978-web/hajimi/pull/16) |
| `ecg/batch8-ischemia-pacing` | `bf6df902` | 2026-10-12 | 78 | 是 | 已合入 [#17](https://github.com/heyiwei978-web/hajimi/pull/17) |
| `ecg/batch9-pacing` | `bfa91ed9` | 2026-10-12 | 78 | 是 | 已合入 [#18](https://github.com/heyiwei978-web/hajimi/pull/18) |
| `ecg/batch10-final` | `74c0de50` | 2026-10-12 | 78 | 是 | 已合入 [#19](https://github.com/heyiwei978-web/hajimi/pull/19) |
| `ecg/review-pass` | `50d1c234` | 2026-10-12 | 78 | 是 | 已合入 [#20](https://github.com/heyiwei978-web/hajimi/pull/20) |
| `ecg-framework-v2` | `d500ddf8` | 2026-10-12 | 78 | 是 | 已合入 [#21](https://github.com/heyiwei978-web/hajimi/pull/21) |
| `audit/clinical-tka-quality-20261012` | `b88e06b9` | 2026-10-12 | 78 | 是 | 未确认，保留 |
| `fix/tka-record-coherence-20261012` | `72509b52` | 2026-10-12 | 78 | 是 | 未确认，保留 |
| `audit/operative-factual-writing-20261013` | `c7548464` | 2026-10-13 | 77 | 是 | 未确认，保留 |
| `refactor/site-registry-phase1` | `d3bef652` | 2026-10-15 | 75 | 是 | 未确认，保留 |
| `security/blob-static-token` | `1381147e` | 2026-10-15 | 75 | 是 | 已合入 [#27](https://github.com/heyiwei978-web/hajimi/pull/27) · 祖先 |
| `chore/clinical-library-slimming` | `02cb3772` | 2026-10-19 | 71 | 是 | 已合入 [#25](https://github.com/heyiwei978-web/hajimi/pull/25) · 祖先 |
| `feat/ortho-comorbidity-modules-20261021` | `0b83ef43` | 2026-10-21 | 69 | 是 | 已合入 [#28](https://github.com/heyiwei978-web/hajimi/pull/28) · 祖先 |
| `content/remove-lumbar-records-20261024` | `2fe8a112` | 2026-10-24 | 66 | 是 | 已合入 [#29](https://github.com/heyiwei978-web/hajimi/pull/29) |
| `content/complete-case-templates-20261024` | `dda8b9c9` | 2026-10-24 | 66 | 是 | 已合入 [#30](https://github.com/heyiwei978-web/hajimi/pull/30) |
| `fix/site-audit-20261024` | `2a5de00f` | 2026-10-24 | 66 | 是 | 已合入 [#31](https://github.com/heyiwei978-web/hajimi/pull/31) |
| `content/review-backlog-20261024` | `256ddb4b` | 2026-10-24 | 66 | 是 | 已合入 [#32](https://github.com/heyiwei978-web/hajimi/pull/32) |
| `dependabot/npm_and_yarn/npm_and_yarn-1eb7494842` | `bf02bd7a` | 2026-10-25 | 65 | 是 | 已合入 [#33](https://github.com/heyiwei978-web/hajimi/pull/33) |
| `content/tka-daily-pod14-20261025` | `9b598a18` | 2026-10-25 | 65 | 是 | 已合入 [#34](https://github.com/heyiwei978-web/hajimi/pull/34) |
| `content/tha-complete-daily-20261025` | `87603d72` | 2026-10-25 | 65 | 是 | 已合入 [#35](https://github.com/heyiwei978-web/hajimi/pull/35) |
| `codex/clavicle-complete-20261025` | `b774e66d` | 2026-10-25 | 65 | 是 | 已合入 [#36](https://github.com/heyiwei978-web/hajimi/pull/36) |
| `fix/ecg-title-and-html-route` | `50d8a37d` | 2026-10-27 | 63 | 是 | 已合入 [#37](https://github.com/heyiwei978-web/hajimi/pull/37) |
| `perf/layout-stability-20261027` | `b742d6c1` | 2026-10-27 | 63 | 是 | 未确认，保留 |
| `feat/private-gallery-20261027` | `a131f9e0` | 2026-10-27 | 63 | 是 | 已合入 [#39](https://github.com/heyiwei978-web/hajimi/pull/39) · 祖先 |
| `chore/ortho-cases-20261027` | `cc85643c` | 2026-10-28 | 63 | 是 | 未确认，保留 |
| `fix/intertrochanteric-preop-20261029` | `e23bbb02` | 2026-10-29 | 61 | 是 | 已合入 [#40](https://github.com/heyiwei978-web/hajimi/pull/40) |
| `perf/layout-stability-rebased-20261029` | `30262fc3` | 2026-10-29 | 61 | 是 | 已合入 [#41](https://github.com/heyiwei978-web/hajimi/pull/41) |
| `release/reconcile-live-catalog-20261029` | `595fe533` | 2026-10-29 | 61 | 是 | 已合入 [#42](https://github.com/heyiwei978-web/hajimi/pull/42) |
| `docs/agents-guide-20261030` | `94fcb273` | 2026-10-30 | 60 | 是 | 已合入 [#43](https://github.com/heyiwei978-web/hajimi/pull/43) |
| `security/zod-override-20261030` | `0b2dac49` | 2026-10-30 | 60 | 是 | 已合入 [#44](https://github.com/heyiwei978-web/hajimi/pull/44) |
| `fix/ui-nav-cleanup-20261030` | `3653d343` | 2026-10-30 | 60 | 是 | 已合入 [#50](https://github.com/heyiwei978-web/hajimi/pull/50) |
| `chore/remove-dead-patch-scripts-20261030` | `f4f23700` | 2026-10-30 | 60 | 是 | 已合入 [#51](https://github.com/heyiwei978-web/hajimi/pull/51) |
| `refactor/shared-header-versions-20261030` | `c48a42eb` | 2026-10-30 | 60 | 是 | 已合入 [#52](https://github.com/heyiwei978-web/hajimi/pull/52) |
| `docs/division-of-labor-20261030` | `bbc3d47b` | 2026-10-30 | 60 | 是 | 已合入 [#53](https://github.com/heyiwei978-web/hajimi/pull/53) |
| `fix/mobile-home-disclaimer-20261030` | `637874ba` | 2026-10-30 | 60 | 是 | 已合入 [#54](https://github.com/heyiwei978-web/hajimi/pull/54) |
| `docs/content-flattening-plan-20261030` | `980c6a3e` | 2026-10-30 | 60 | 是 | 已合入 [#55](https://github.com/heyiwei978-web/hajimi/pull/55) |
| `feat/merge-case-chapters-20261030` | `bb80933e` | 2026-10-30 | 60 | 是 | 已合入 [#56](https://github.com/heyiwei978-web/hajimi/pull/56) |
| `refactor/clinical-json-source-20261030` | `aaf1f98c` | 2026-10-30 | 60 | 是 | 已合入 [#57](https://github.com/heyiwei978-web/hajimi/pull/57) |
| `feat/clinical-new-disease-20261030` | `a950fff5` | 2026-10-30 | 60 | 是 | 已合入 [#58](https://github.com/heyiwei978-web/hajimi/pull/58) |
| `feat/knowledge-base-20261031` | `b112cfca` | 2026-10-31 | 59 | — | 未确认，保留 |
| `fix/ui-polish-20261031` | `304ee5ce` | 2026-10-31 | 59 | — | 已合入 [#60](https://github.com/heyiwei978-web/hajimi/pull/60) |
| `fix/site-review-20261031` | `41baf6fc` | 2026-10-31 | 59 | — | 已合入 [#61](https://github.com/heyiwei978-web/hajimi/pull/61) |
| `fix/test-later-reviewed-groups-20261101` | `f1e59cdb` | 2026-11-01 | 58 | — | 已合入 [#63](https://github.com/heyiwei978-web/hajimi/pull/63) |
| `clinical/ac-hook-plate-case-20261101` | `30da645d` | 2026-11-01 | 58 | — | 已合入 [#62](https://github.com/heyiwei978-web/hajimi/pull/62) |
| `fix/republish-ac-dislocation-20261101` | `08376b9e` | 2026-11-01 | 58 | — | 已合入 [#64](https://github.com/heyiwei978-web/hajimi/pull/64) |
| `chore/remove-withdrawn-cases-20261101` | `f864a011` | 2026-11-01 | 58 | — | 已合入 [#65](https://github.com/heyiwei978-web/hajimi/pull/65) |
| `clinical/tibial-plateau-content-review-20261101` | `8e3077ea` | 2026-11-01 | 58 | — | 未确认，保留 |
| `ccr-3e7c1532-eu4zi2` | `084085d4` | 2026-11-02 | 57 | — | 已合入 [#76](https://github.com/heyiwei978-web/hajimi/pull/76) |
| `fix/cms-refresh-exam-fields-20261102` | `3e023535` | 2026-11-02 | 57 | — | 已合入 [#77](https://github.com/heyiwei978-web/hajimi/pull/77) |
| `feat/case-page-compact-20261102` | `b158c1d2` | 2026-11-03 | 56 | — | 已合入 [#78](https://github.com/heyiwei978-web/hajimi/pull/78) |
| `feat/library-header-unify-20261102` | `b1f00910` | 2026-11-03 | 56 | — | 已合入 [#80](https://github.com/heyiwei978-web/hajimi/pull/80) |
| `feat/tools-compact-20261102` | `525eb484` | 2026-11-03 | 56 | — | 已合入 [#79](https://github.com/heyiwei978-web/hajimi/pull/79) |
| `feat/entry-cards-compact-20261102` | `48480d43` | 2026-11-03 | 56 | — | 已合入 [#82](https://github.com/heyiwei978-web/hajimi/pull/82) |
| `feat/ortho-dept-compact-20261102` | `77df413e` | 2026-11-03 | 56 | — | 已合入 [#83](https://github.com/heyiwei978-web/hajimi/pull/83) |
| `fix/favicon-missing-20261102` | `7ee59ea9` | 2026-11-07 | 52 | — | 已合入 [#81](https://github.com/heyiwei978-web/hajimi/pull/81) |
| `feat/library-cards-compact-20261107` | `b4379c5c` | 2026-11-07 | 52 | — | 已合入 [#84](https://github.com/heyiwei978-web/hajimi/pull/84) |
| `feat/pathway-hero-compact-20261107` | `8cbcb44d` | 2026-11-07 | 52 | — | 已合入 [#85](https://github.com/heyiwei978-web/hajimi/pull/85) |
| `feat/ecg-footer-compact-20261107` | `ad36ffe1` | 2026-11-08 | 51 | — | 已合入 [#86](https://github.com/heyiwei978-web/hajimi/pull/86) |
| `feat/ecg-related-backlinks-20261107` | `5d9d1257` | 2026-11-08 | 51 | — | 已合入 [#87](https://github.com/heyiwei978-web/hajimi/pull/87) |
| `fix/ecg-search-specific-20261107` | `28d0cb70` | 2026-11-08 | 51 | — | 已合入 [#88](https://github.com/heyiwei978-web/hajimi/pull/88) |
| `feat/ecg-atlas-compact-20261107` | `bce7a897` | 2026-11-08 | 51 | — | 已合入 [#89](https://github.com/heyiwei978-web/hajimi/pull/89) |
| `feat/ecg-toc-jump-20261107` | `5de6303d` | 2026-11-08 | 51 | — | 已合入 [#90](https://github.com/heyiwei978-web/hajimi/pull/90) |
| `test/record-directory-race-20261108` | `8a2b0a52` | 2026-11-08 | 51 | — | 已合入 [#91](https://github.com/heyiwei978-web/hajimi/pull/91) |
| `feat/ecg-classic-12lead-20261108` | `f1e3ffa4` | 2026-11-08 | 51 | — | 已合入 [#92](https://github.com/heyiwei978-web/hajimi/pull/92) |
| `content/ecg-refs-aliases-20261108` | `1f10f288` | 2026-11-08 | 51 | — | 已合入 [#93](https://github.com/heyiwei978-web/hajimi/pull/93) |
| `feat/ecg-classic-batch2-20261108` | `e5761733` | 2026-11-08 | 51 | — | 已合入 [#94](https://github.com/heyiwei978-web/hajimi/pull/94) |
| `docs/ecg-audit-20261108` | `05601de7` | 2026-11-08 | 51 | — | 已合入 [#99](https://github.com/heyiwei978-web/hajimi/pull/99) |
| `ccr-387883de-vh41uc` | `dd028426` | 2026-11-08 | 51 | — | 已合入 [#103](https://github.com/heyiwei978-web/hajimi/pull/103) |
| `chore/labs-audit-20261110` | `56980720` | 2026-11-10 | 49 | — | 已合入 [#104](https://github.com/heyiwei978-web/hajimi/pull/104) |
| `content/labs-standards-20261110` | `b01f6e6f` | 2026-11-10 | 49 | — | 已合入 [#105](https://github.com/heyiwei978-web/hajimi/pull/105) |
| `fix/tools-si-units-20261110` | `3d1c393b` | 2026-11-10 | 49 | — | 已合入 [#106](https://github.com/heyiwei978-web/hajimi/pull/106) |
| `feat/labs-item-source-20261110` | `cfc6d705` | 2026-11-10 | 49 | — | 已合入 [#107](https://github.com/heyiwei978-web/hajimi/pull/107) |
| `content/labs-remaining-20261110` | `e81ca8dc` | 2026-11-10 | 49 | — | 已合入 [#108](https://github.com/heyiwei978-web/hajimi/pull/108) |
| `ccr-c84e814d-tltvei` | `7bb7b2f7` | 2026-11-11 | 48 | — | 已合入 [#116](https://github.com/heyiwei978-web/hajimi/pull/116) |
| `feat/note-generator-20261113` | `9e719351` | 2026-11-14 | 45 | — | 已合入 [#117](https://github.com/heyiwei978-web/hajimi/pull/117) |
| `feat/note-aggressive-completion-20261115` | `89666d92` | 2026-11-15 | 44 | — | 已合入 [#119](https://github.com/heyiwei978-web/hajimi/pull/119) · 祖先 |
| `fix/note-usability-20261115` | `f924d25e` | 2026-11-15 | 44 | — | 已合入 [#120](https://github.com/heyiwei978-web/hajimi/pull/120) · 祖先 |
| `chore/remove-claude-specific-rules-20261115` | `24995672` | 2026-11-15 | 44 | — | 已合入 [#121](https://github.com/heyiwei978-web/hajimi/pull/121) |
| `fix/ai-record-quality-20261116` | `50d49754` | 2026-11-16 | 43 | — | 已合入 [#122](https://github.com/heyiwei978-web/hajimi/pull/122) |
| `feat/note-workflow-20261116` | `736b2cd1` | 2026-11-16 | 43 | — | 已合入 [#123](https://github.com/heyiwei978-web/hajimi/pull/123) |
| `feat/ai-note-template-routing-codex-20261115` | `fdf4326c` | 2026-11-16 | 43 | — | 已合入 [#118](https://github.com/heyiwei978-web/hajimi/pull/118) |
| `docs/migration-status-20261116` | `0b4e62e0` | 2026-11-16 | 43 | — | 未确认，保留 |
| `fix/liver-unit-validation-20261116` | `8e050aae` | 2026-11-16 | 43 | — | 未确认，保留 |
| `feat/complete-case-framework-20261117` | `fc4e1c97` | 2026-11-18 | 41 | — | 已合入 [#128](https://github.com/heyiwei978-web/hajimi/pull/128) |
| `feat/personal-workstation-v5` | `9074b37c` | 2026-11-18 | 41 | — | 已合入 [#129](https://github.com/heyiwei978-web/hajimi/pull/129) |
| `feat/qinglan-palette-20261118` | `0b9704c0` | 2026-11-18 | 41 | — | 已合入 [#130](https://github.com/heyiwei978-web/hajimi/pull/130) |
| `fix/layout-sidebar-dept-grid-20261118` | `034cba0f` | 2026-11-18 | 41 | — | 已合入 [#131](https://github.com/heyiwei978-web/hajimi/pull/131) |
| `refactor/css-dead-overrides-20261118` | `e3b93a51` | 2026-11-18 | 41 | — | 已合入 [#132](https://github.com/heyiwei978-web/hajimi/pull/132) |
| `refactor/css-merge-layers-20261118` | `58f2879f` | 2026-11-18 | 41 | — | 已合入 [#133](https://github.com/heyiwei978-web/hajimi/pull/133) |
| `chore/css-layering-guard-20261118` | `432a43a4` | 2026-11-18 | 41 | — | 已合入 [#134](https://github.com/heyiwei978-web/hajimi/pull/134) |
| `feat/error-monitoring-20261118` | `194e8f7d` | 2026-11-18 | 41 | — | 已合入 [#135](https://github.com/heyiwei978-web/hajimi/pull/135) |
| `refactor/js-directory-20261118` | `6574e08e` | 2026-11-19 | 40 | — | 已合入 [#136](https://github.com/heyiwei978-web/hajimi/pull/136) |
| `chore/remove-retired-chain-20261118` | `ece3b151` | 2026-11-19 | 40 | — | 已合入 [#137](https://github.com/heyiwei978-web/hajimi/pull/137) |
| `fix/legacy-fetch-race-20261118` | `e7f99f1f` | 2026-11-19 | 40 | — | 已合入 [#140](https://github.com/heyiwei978-web/hajimi/pull/140) |
| `chore/code-style-20261118` | `68337430` | 2026-11-19 | 40 | — | 已合入 [#138](https://github.com/heyiwei978-web/hajimi/pull/138) |
| `feat/blob-offsite-backup-20261118` | `336f3225` | 2026-11-19 | 40 | — | 已合入 [#139](https://github.com/heyiwei978-web/hajimi/pull/139) |
| `security/session-version-20261119` | `6ba19a91` | 2026-11-19 | 40 | — | 已合入 [#142](https://github.com/heyiwei978-web/hajimi/pull/142) |
| `security/rate-limit-hardening-20261120` | `000e0b7c` | 2026-11-20 | 39 | — | 已合入 [#143](https://github.com/heyiwei978-web/hajimi/pull/143) |
| `perf/immutable-cache-20261120` | `770f90ae` | 2026-11-20 | 39 | — | 已合入 [#145](https://github.com/heyiwei978-web/hajimi/pull/145) |
| `security/csp-style-20261120` | `ac2fff79` | 2026-11-20 | 39 | — | 已合入 [#146](https://github.com/heyiwei978-web/hajimi/pull/146) |
| `chore/test-docs-20261121` | `e2584677` | 2026-11-21 | 38 | — | 已合入 [#150](https://github.com/heyiwei978-web/hajimi/pull/150) |
| `security/rate-state-cleanup-20261121` | `c36828c6` | 2026-11-21 | 38 | — | 已合入 [#151](https://github.com/heyiwei978-web/hajimi/pull/151) |
| `refactor/fewer-innerhtml-20261121` | `71866d46` | 2026-11-21 | 38 | — | 已合入 [#152](https://github.com/heyiwei978-web/hajimi/pull/152) |
| `refactor/css-color-tokens-20261121` | `8c5d034a` | 2026-11-21 | 38 | — | 已合入 [#153](https://github.com/heyiwei978-web/hajimi/pull/153) |
| `perf/classification-lazy-20261120` | `81c3ce05` | 2026-11-21 | 38 | — | 已合入 [#147](https://github.com/heyiwei978-web/hajimi/pull/147) |
| `perf/image-etag-20261121` | `eeafea34` | 2026-11-21 | 38 | — | 已合入 [#154](https://github.com/heyiwei978-web/hajimi/pull/154) |
| `chore/perf-baseline-20261121` | `92d477ce` | 2026-11-21 | 38 | — | 已合入 [#155](https://github.com/heyiwei978-web/hajimi/pull/155) |
| `fix/cls-loading-space-20261121` | `f41d6452` | 2026-11-21 | 38 | — | 已合入 [#156](https://github.com/heyiwei978-web/hajimi/pull/156) |
| `refactor/format-app-js-20261121` | `e82ae3ee` | 2026-11-21 | 38 | — | 已合入 [#157](https://github.com/heyiwei978-web/hajimi/pull/157) |
| `refactor/css-color-tokens-2-20261121` | `43edbae6` | 2026-11-21 | 38 | — | 已合入 [#159](https://github.com/heyiwei978-web/hajimi/pull/159) |
| `refactor/fewer-important-20261121` | `180f271d` | 2026-11-21 | 38 | — | 已合入 [#160](https://github.com/heyiwei978-web/hajimi/pull/160) |
| `claude/cool-bell-pgtjgs` | `0c02b6b5` | 2026-11-21 | 38 | — | 已合入 [#141](https://github.com/heyiwei978-web/hajimi/pull/141) |
| `fix/legacy-chain-race-20261122` | `4a36b708` | 2026-11-22 | 37 | — | 已合入 [#161](https://github.com/heyiwei978-web/hajimi/pull/161) |
| `perf/drop-unused-ecg-assets-20261120` | `83be6342` | 2026-11-22 | 37 | — | 已合入 [#144](https://github.com/heyiwei978-web/hajimi/pull/144) |
| `perf/ecg-split-20261120` | `dc7b0294` | 2026-11-22 | 37 | — | 已合入 [#148](https://github.com/heyiwei978-web/hajimi/pull/148) |
| `fix/a11y-card-links-20261120` | `1552a6fc` | 2026-11-22 | 37 | — | 已合入 [#149](https://github.com/heyiwei978-web/hajimi/pull/149) |
| `fix/flaky-ctrl-click-test-20261122` | `0b4c5df4` | 2026-11-22 | 37 | — | 已合入 [#162](https://github.com/heyiwei978-web/hajimi/pull/162) |
| `refactor/app-dead-code-20261121` | `ef170037` | 2026-11-22 | 37 | — | 已合入 [#158](https://github.com/heyiwei978-web/hajimi/pull/158) |
| `fix/home-entry-cleanup-20261122` | `49e911aa` | 2026-11-22 | 37 | — | 已合入 [#163](https://github.com/heyiwei978-web/hajimi/pull/163) |
| `fix/site-404-page-20261116` | `62d52940` | 2026-11-22 | 37 | — | 已合入 [#127](https://github.com/heyiwei978-web/hajimi/pull/127) |
| `fix/home-account-dup-20261122` | `977d6799` | 2026-11-22 | 37 | — | 已合入 [#164](https://github.com/heyiwei978-web/hajimi/pull/164) |
| `feat/home-search-shortcut-20261122` | `c2c77de9` | 2026-11-22 | 37 | — | 已合入 [#165](https://github.com/heyiwei978-web/hajimi/pull/165) |
| `feat/home-layout-favorites-20261122` | `0271d93b` | 2026-11-23 | 36 | — | 已合入 [#166](https://github.com/heyiwei978-web/hajimi/pull/166) |
| `fix/internal-link-arrows-20261122` | `ce7764a5` | 2026-11-23 | 36 | — | 已合入 [#167](https://github.com/heyiwei978-web/hajimi/pull/167) |
| `feat/home-recommended-20261122` | `aeaaca97` | 2026-11-23 | 36 | — | 已合入 [#168](https://github.com/heyiwei978-web/hajimi/pull/168) |
| `feat/search-pinyin-initials-20261122` | `6c63b935` | 2026-11-23 | 36 | — | 已合入 [#169](https://github.com/heyiwei978-web/hajimi/pull/169) |
| `perf/cls-ecg-note-library-20261122` | `b40eec4a` | 2026-11-23 | 36 | — | 已合入 [#170](https://github.com/heyiwei978-web/hajimi/pull/170) |
| `fix/note-link-color-20261122` | `f1ebd225` | 2026-11-23 | 36 | — | 已合入 [#171](https://github.com/heyiwei978-web/hajimi/pull/171) |
| `feat/unified-navigation-20261122` | `9b0bf1a4` | 2026-11-23 | 36 | — | 已合入 [#172](https://github.com/heyiwei978-web/hajimi/pull/172) |
| `feat/ortho-note-workflow-20261126` | `79f47a1f` | 2026-11-26 | 33 | — | 未确认，保留 |
| `feat/ortho-exam-workspace` | `2cee39ab` | 2026-11-28 | 31 | — | 未确认，保留 |
| `feat/personal-materials-api-20261128` | `5c9d4571` | 2026-11-28 | 31 | — | 已合入 [#175](https://github.com/heyiwei978-web/hajimi/pull/175) |
| `feat/orthopedic-exam-writer-20261128` | `66e0819a` | 2026-11-28 | 31 | — | 已合入 [#177](https://github.com/heyiwei978-web/hajimi/pull/177) |
| `dependabot/npm_and_yarn/vercel/blob-2.9.0` | `69c967e1` | 2026-12-02 | 27 | — | 已合入 [#180](https://github.com/heyiwei978-web/hajimi/pull/180) |
| `fix/pause-record-templates-20261204` | `863b5d2a` | 2026-12-04 | 25 | — | 已合入 [#183](https://github.com/heyiwei978-web/hajimi/pull/183) |
| `docs/record-writer-plan-20261206` | `43af97f0` | 2026-12-06 | 23 | — | 已合入 [#184](https://github.com/heyiwei978-web/hajimi/pull/184) |
| `feat/record-writer-prototype-20261206` | `a077cfda` | 2026-12-06 | 23 | — | 已合入 [#185](https://github.com/heyiwei978-web/hajimi/pull/185) |
| `docs/record-writer-phase2-plan-20261206` | `9b6bc730` | 2026-12-06 | 23 | — | 已合入 [#186](https://github.com/heyiwei978-web/hajimi/pull/186) |
| `feat/ortho-exam-scenarios` | `e948882e` | 2026-12-06 | 23 | — | 已合入 [#181](https://github.com/heyiwei978-web/hajimi/pull/181) |
| `docs/record-writer-modular-plan-20261206` | `04172f5d` | 2026-12-06 | 23 | — | 已合入 [#188](https://github.com/heyiwei978-web/hajimi/pull/188) |
| `feat/writer-chassis-m1-20261206` | `f68c5a8b` | 2026-12-06 | 23 | — | 已合入 [#189](https://github.com/heyiwei978-web/hajimi/pull/189) |
| `feat/writer-modules-m2-20261206` | `f0493a82` | 2026-12-06 | 23 | — | 已合入 [#190](https://github.com/heyiwei978-web/hajimi/pull/190) |
| `content/writer-plan-modules-20261206` | `91afdf3a` | 2026-12-06 | 23 | — | 已合入 [#191](https://github.com/heyiwei978-web/hajimi/pull/191) |
| `clinical/writer-ortho-exam-20261206` | `bbe8f982` | 2026-12-06 | 23 | — | 已合入 [#192](https://github.com/heyiwei978-web/hajimi/pull/192) |
| `feat/writer-entry-20261206` | `27df4a6a` | 2026-12-06 | 23 | — | 已合入 [#193](https://github.com/heyiwei978-web/hajimi/pull/193) |
| `feat/writer-packs-20261206` | `3dc0a12c` | 2026-12-06 | 23 | — | 已合入 [#194](https://github.com/heyiwei978-web/hajimi/pull/194) |
| `content/writer-pack-tka-20261206` | `934d0260` | 2026-12-07 | 22 | — | 已合入 [#195](https://github.com/heyiwei978-web/hajimi/pull/195) |
| `content/writer-pack-tibial-plateau-20261206` | `c2ba050a` | 2026-12-07 | 22 | — | 已合入 [#196](https://github.com/heyiwei978-web/hajimi/pull/196) |
| `content/writer-packs-hip-fracture-20261206` | `6c7faf0a` | 2026-12-07 | 22 | — | 已合入 [#197](https://github.com/heyiwei978-web/hajimi/pull/197) |
| `content/writer-packs-trauma3-20261206` | `c2c49c72` | 2026-12-07 | 22 | — | 已合入 [#198](https://github.com/heyiwei978-web/hajimi/pull/198) |
| `content/writer-packs-fixes-20261207` | `82e33156` | 2026-12-07 | 22 | — | 已合入 [#199](https://github.com/heyiwei978-web/hajimi/pull/199) |
| `feat/writer-second-surgery-20261210` | `af5c18fb` | 2026-12-10 | 19 | — | 已合入 [#204](https://github.com/heyiwei978-web/hajimi/pull/204) |
| `feat/writer-my-defaults-20261208` | `52a883c1` | 2026-12-10 | 19 | — | 已合入 [#200](https://github.com/heyiwei978-web/hajimi/pull/200) |
| `claude/focused-mccarthy-haphi6` | `8fa90a11` | 2026-12-10 | 19 | — | 已合入 [#205](https://github.com/heyiwei978-web/hajimi/pull/205) |
| `dependabot/github_actions/actions/checkout-7` | `f81381a5` | 2026-12-10 | 19 | — | 已合入 [#178](https://github.com/heyiwei978-web/hajimi/pull/178) |
| `feat/writer-copy-format-20261208` | `8f330374` | 2026-12-10 | 19 | — | 已合入 [#201](https://github.com/heyiwei978-web/hajimi/pull/201) |
| `claude/writer-mobile-overflow-17969127758985` | `ed748ae9` | 2026-12-10 | 19 | — | 已合入 [#207](https://github.com/heyiwei978-web/hajimi/pull/207) |
| `feat/writer-lab-paste-20261208` | `0f55a4df` | 2026-12-10 | 19 | — | 已合入 [#202](https://github.com/heyiwei978-web/hajimi/pull/202) |
| `dependabot/github_actions/actions/setup-node-7` | `3d7dd9da` | 2026-12-10 | 19 | — | 已合入 [#179](https://github.com/heyiwei978-web/hajimi/pull/179) |
| `feat/personal-materials-ui-20261128` | `12ff21bf` | 2026-12-10 | 19 | — | 已合入 [#176](https://github.com/heyiwei978-web/hajimi/pull/176) |
| `security/note-privacy-filter-20261116` | `bb839577` | 2026-12-10 | 19 | — | 已合入 [#125](https://github.com/heyiwei978-web/hajimi/pull/125) |
| `feat/writer-values-core-20261206` | `3d4f1e62` | 2026-12-11 | 18 | — | 已合入 [#187](https://github.com/heyiwei978-web/hajimi/pull/187) |
| `content/ortho-exam-scenarios` | `d0491fe5` | 2026-12-11 | 18 | — | 已合入 [#182](https://github.com/heyiwei978-web/hajimi/pull/182) |
| `claude/comment-cleanup-179706492831471` | `658d75af` | 2026-12-12 | 17 | — | 已合入 [#208](https://github.com/heyiwei978-web/hajimi/pull/208) |
| `claude/auto-checks-179706626021574` | `0a51e123` | 2026-12-12 | 17 | — | 已合入 [#209](https://github.com/heyiwei978-web/hajimi/pull/209) |
| `claude/mobile-overflow-179706674313403` | `a8d6099e` | 2026-12-12 | 17 | — | 已合入 [#210](https://github.com/heyiwei978-web/hajimi/pull/210) |
| `claude/dead-code-179706776614049` | `2f8970c8` | 2026-12-12 | 17 | — | 已合入 [#211](https://github.com/heyiwei978-web/hajimi/pull/211) |
| `claude/pack-variant-17970694369086` | `d3e7af38` | 2026-12-12 | 17 | — | 已合入 [#212](https://github.com/heyiwei978-web/hajimi/pull/212) |
| `claude/test-waits-17970698104101` | `fdecf9c5` | 2026-12-12 | 17 | — | 已合入 [#213](https://github.com/heyiwei978-web/hajimi/pull/213) |
| `claude/tools-css-179706850812527` | `7bcff24a` | 2026-12-12 | 17 | — | 已合入 [#214](https://github.com/heyiwei978-web/hajimi/pull/214) |
| `claude/sweep-parallel-179708316910364` | `8cb1d43a` | 2026-12-12 | 17 | — | 已合入 [#215](https://github.com/heyiwei978-web/hajimi/pull/215) |
| `claude/ci-timeout-17970850002901` | `c9dd8292` | 2026-12-12 | 17 | — | 已合入 [#216](https://github.com/heyiwei978-web/hajimi/pull/216) |
| `claude/pack-slim-179709391817491` | `a0cb7099` | 2026-12-13 | 16 | — | 已合入 [#218](https://github.com/heyiwei978-web/hajimi/pull/218) |
| `claude/writer-pack-fields-179709379223468` | `5ff82dbc` | 2026-12-13 | 16 | — | 已合入 [#217](https://github.com/heyiwei978-web/hajimi/pull/217) |
| `claude/admission-labs-179716452427488` | `4708c755` | 2026-12-13 | 16 | — | 已合入 [#221](https://github.com/heyiwei978-web/hajimi/pull/221) |
| `claude/labs-content-17971647788851` | `8a8c9c26` | 2026-12-13 | 16 | — | 已合入 [#222](https://github.com/heyiwei978-web/hajimi/pull/222) |
| `claude/rounds-one-box-17971649629663` | `d969d17f` | 2026-12-13 | 16 | — | 已合入 [#223](https://github.com/heyiwei978-web/hajimi/pull/223) |
| `claude/complaint-short-179712392923027` | `79fe20e2` | 2026-12-13 | 16 | — | 开放 [#219](https://github.com/heyiwei978-web/hajimi/pull/219)，保留 |
| `feat/writer-hospital-real-fields-20261214` | `c9cb9baf` | 2026-12-14 | 15 | — | 已合入 [#224](https://github.com/heyiwei978-web/hajimi/pull/224) |
| `content/writer-pack-tcm-20261214` | `5fafb201` | 2026-12-14 | 15 | — | 已合入 [#225](https://github.com/heyiwei978-web/hajimi/pull/225) |
| `feat/writer-save-mine-no-times-20261214` | `a9aae168` | 2026-12-14 | 15 | — | 已合入 [#226](https://github.com/heyiwei978-web/hajimi/pull/226) |
| `feat/writer-postop-hospital-20261214` | `5a56d0cd` | 2026-12-14 | 15 | — | 已合入 [#227](https://github.com/heyiwei978-web/hajimi/pull/227) |
| `content/writer-postop-hospital-20261214` | `20f76bba` | 2026-12-14 | 15 | — | 已合入 [#228](https://github.com/heyiwei978-web/hajimi/pull/228) |
| `clinical/ortho-indications-review-20261214` | `f88d8862` | 2026-12-15 | 15 | — | 开放 [#229](https://github.com/heyiwei978-web/hajimi/pull/229)，保留 |
| `docs/hajimi-site-skills-20261215` | `e57dba15` | 2026-12-15 | 14 | — | 未确认，保留 |
| `content/patella-cards-16-25-20261216` | `74c12d6d` | 2026-12-16 | 13 | — | 已合入 [#230](https://github.com/heyiwei978-web/hajimi/pull/230) |
| `feat/patella-teaching-cards-20261216` | `7e05ea8f` | 2026-12-16 | 13 | — | 已合入 [#231](https://github.com/heyiwei978-web/hajimi/pull/231) |
| `content/patella-cards-01-15-20261216` | `c512cf54` | 2026-12-16 | 13 | — | 已合入 [#232](https://github.com/heyiwei978-web/hajimi/pull/232) |
| `feat/patella-cards-01-15-20261216` | `34e04cbf` | 2026-12-16 | 13 | — | 已合入 [#233](https://github.com/heyiwei978-web/hajimi/pull/233) |
| `fix/patella-remove-review-label-20261216` | `160db92b` | 2026-12-16 | 13 | — | 已合入 [#234](https://github.com/heyiwei978-web/hajimi/pull/234) |
| `docs/hajimi-fracture-atlas-skill-20261216` | `24bd9266` | 2026-12-16 | 13 | — | 已合入 [#235](https://github.com/heyiwei978-web/hajimi/pull/235) |
| `content/lower-atlas-20261217` | `9549c16f` | 2026-12-17 | 12 | — | 已合入 [#236](https://github.com/heyiwei978-web/hajimi/pull/236) |
| `feat/lower-atlas-20261217` | `34f4e5ee` | 2026-12-17 | 12 | — | 已合入 [#237](https://github.com/heyiwei978-web/hajimi/pull/237) |
| `content/upper-atlas-20261217` | `ba3118e3` | 2026-12-17 | 12 | — | 已合入 [#238](https://github.com/heyiwei978-web/hajimi/pull/238) |
| `feat/upper-atlas-20261217` | `6c3d3a7d` | 2026-12-17 | 12 | — | 已合入 [#239](https://github.com/heyiwei978-web/hajimi/pull/239) |
| `content/upper-atlas-revisions-20261217` | `275baa97` | 2026-12-17 | 12 | — | 已合入 [#240](https://github.com/heyiwei978-web/hajimi/pull/240) |
| `fix/atlas-image-source-20261220` | `fb11bc5c` | 2026-12-20 | 9 | — | 已合入 [#241](https://github.com/heyiwei978-web/hajimi/pull/241) |
| `content/limb-atlas-artwork-20261220` | `64185db6` | 2026-12-20 | 9 | — | 已合入 [#242](https://github.com/heyiwei978-web/hajimi/pull/242) |
| `fix/atlas-inline-classification-20261220` | `a30439a2` | 2026-12-20 | 9 | — | 已合入 [#243](https://github.com/heyiwei978-web/hajimi/pull/243) |
| `feat/atlas-r2-external` | `7dc00a6b` | 2026-12-26 | 3 | — | 已合入 [#245](https://github.com/heyiwei978-web/hajimi/pull/245) |
| `chore/atlas-r2-sync` | `7b6f8da2` | 2026-12-27 | 2 | — | 已合入 [#246](https://github.com/heyiwei978-web/hajimi/pull/246) |
| `refactor/agent-context-audit-20261212` | `8ba769a9` | 2026-12-28 | 1 | — | 已合入 [#220](https://github.com/heyiwei978-web/hajimi/pull/220) |
| `docs/hajimi-focused-changes-20261229` | `280d32f1` | 2026-12-29 | 0 | — | 开放 [#247](https://github.com/heyiwei978-web/hajimi/pull/247)，保留 |
| `fix/anatomy-contact` | `c4481ea0` | 2026-12-29 | 0 | — | 未确认，保留 |
| `feat/tha-storyboard` | `9d9b7382` | 2026-12-29 | 0 | — | 未确认，保留 |
| `feat/private-book-search-20261229` | `3f1b860a` | 2026-12-29 | 0 | — | 已合入 [#250](https://github.com/heyiwei978-web/hajimi/pull/250) |
| `fix/backup-isolation-20261229` | `c7045136` | 2026-12-29 | 0 | — | 开放 [#251](https://github.com/heyiwei978-web/hajimi/pull/251)，保留 |
| `feat/book-search-refinements-20261229` | `b1c66da9` | 2026-12-29 | 0 | — | 已合入 [#253](https://github.com/heyiwei978-web/hajimi/pull/253) |
| `feat/tha-motion` | `f03b1339` | 2026-12-29 | 0 | — | 未确认，保留 |
| `ci/tha-motion-fcb538f3e` | `69fe8404` | 2026-12-29 | 0 | — | 未确认，保留 |
| `feat/tha-exposure` | `85bb27de` | 2026-12-29 | 0 | — | 未确认，保留 |
| `chore/tha-exposure-ci-85bb27de9` | `fb5c1640` | 2026-12-29 | 0 | — | 未确认，保留 |
| `feat/anatomy-knee` | `7477880a` | 2026-12-29 | 0 | — | 开放 [#244](https://github.com/heyiwei978-web/hajimi/pull/244)，保留 |
| `fix/resume-book-import-20261229` | `e378fead` | 2026-12-29 | 0 | — | 已合入 [#255](https://github.com/heyiwei978-web/hajimi/pull/255) |
| `feat/private-book-figures-20261229` | `ecd7a695` | 2026-12-29 | 0 | — | 已合入 [#256](https://github.com/heyiwei978-web/hajimi/pull/256) |
| `main` | `a2458044` | 2026-12-29 | 0 | — | 默认，保留 |

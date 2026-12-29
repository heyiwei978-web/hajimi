# hajimi 架构盘点 · 2026-12-30

从最新 main 建独立分支，CI、预览与技术审核通过后由负责人决定合并，合并会自动发布到生产。
医学正文和身份账本另走差异预览、负责人授权及审核，技术测试不能代签。
只改源文件，公开产物遵循白名单，图谱由外部存储交付，书籍、私有资料、会话和病例信息不得进入公开产物或日志。

**优先处理**　异常记录和图谱配置报错均可携带原文，已用无敏感内容的合成标记复现。外置构建有 8,703,617 B、0 张 JPG，未配置的本地模式有 730,623,523 B。没有查阅生产数据、生产日志或任何真实凭据，不能由此认定已发生泄露。

**取样边界**　[main 基线 a245804](https://github.com/heyiwei978-web/hajimi/commit/a24580440894b83f14c433f2b72a09ca1bbdabe1) 共 2,891 个跟踪文件。远端状态截至北京时间 00:11，早于本报告 PR。读过 [AGENTS.md](../../AGENTS.md)、[发布流程](../deployment-workflow.md)、[路由和构建配置](../../vercel.json)、[包配置](../../package.json) 及 docs 下 76 项清单。下文文件名均相对仓库根目录。

**查阅明细**　[逐文件入口、引用、行数及 231 条分支](architecture-inventory-2026-12-30.md)。下列结果记录当次观察，后续改动与决策单独留痕。

## 1. 模块边界

| 范围 | 文件 | 文本行 | 入口和边界 |
| --- | --- | --- | --- |
| 根页面、脚本、样式 | 42 | 10,193 | index.html、workstation-sections.html 经 build-home.mjs 输出页面。统计含生成的 home.html |
| js/ | 101 | 23,065 | 页面脚本、公共客户端、教学数据与书写台病种包，通过 public-assets.mjs 白名单发布 |
| api/ | 36 | 3,319 | 11 个 HTTP 文件，25 个内部模块。按会话、内容、资料、值班、文书与监控分派 |
| scripts/ | 41 | 4,052 | 构建、质量审计、临床源工具、书籍导入及备份脚本，含一个合成夹具 |
| config/ | 6 | 333 | site-modules.mjs 注册导航，record-templates.mjs 控制公开范围，其他文件约束上下文、CSS、代码和拼音表 |
| content/ | 2476 | 100,043 | 临床源和账本由 clinical-source / clinical-inventory 消费。图谱目录供构建与 R2 同步，只统计文本行 |
| test/ | 85 | 9,778 | Node 单元与集成测试、历史核验、离线存储夹具 |
| e2e/ | 3 | 5,040 | Playwright 经本地 dist 和 rewrites 核验页面、资料库与私有图库 |

前端通过原生 HTML/CSS/JS 和同源 API 组合。部署命令为 `npm run build`，产物目录为 `dist/`。浏览器回归使用 `build:local`，会启用模板，不能由它推断正式公开范围。

## 2. 数据流与访问边界

| 浏览器或任务 → 接口 → 去向 | 谁可访问 | 数据与限制 |
| --- | --- | --- |
| 工作台 → 静态 HTML、脚本、公开检索索引 → 同源 dist | 公开 | 公开页面与教学资料。/bl 默认是暂停页，模板不随公开构建发布 |
| 分型页 → 同源目录 → R2 图片 | 公开 | 教学图。只对外置构建成立，索引仍同源。仓库保留图像源文件 |
| 管理页 → /api/login、session → 会话及登录计数 | 登录入口公开，管理状态限有效会话 | 私有凭据、会话及风控元数据。登录和退出均有副作用 |
| 管理页与模板页 → /api/content、image → 私有 Blob | 写入和历史限管理员，匿名读取受发布开关与发布状态限制 | 私有模板、修订与内容图片。暂停时不向匿名请求提供模板 |
| 管理页 → /api/upload、private-gallery、private-image → 私有 Blob | 管理员 | 私有图像和清单。图片上传校验与读取路径分开 |
| 资料库 → /api/materials → 私有 Blob | 管理员会话 | 个人 PDF、分块、文本、进度。路径和标识不代表授权 |
| 跨书页 → /api/materials → _book-service → 私有 Blob | 管理员会话 | 书文本、分片、插图、索引。索引离线生成，浏览器上传须通过鉴权，禁止入公开仓库 |
| 跨书回答 → _book-answer → 外部 AI | 登录且显式确认，受额度限制 | 问题与选定证据片段离开站点。普通检索不调用 AI；未调用真实服务 |
| 值班页 → /api/duty-orders → 私有 Blob | 管理员 | 值班资料，客户端草稿仅本次会话 |
| 文书页 → /api/note-generate → 用户工作区或外部 AI | 管理员 | 文书相关内容，存储与生成分派独立，生成受输入和额度限制。不得使用真实患者资料 |
| 页面报错 → /api/login-log 的 errors 分派 → 私有监控记录 | 同源标识的公开 POST，管理查看或清空限管理员 | 异常摘要和路径。登录记录也由该入口分派，保留同源上报的既有例外 |
| API → _monitoring → 私有 Blob | 内部记录，管理员查看 | 5xx 或异常摘要。存储私有仍需最小化 |
| main 图谱工作流 → sync-atlas-to-r2 → R2 | 既有受控工作流 | 只补缺图。本轮未运行同步、生产核查、备份、清理或恢复 |

核查入口为 api/_security.js、_auth.js、_blob-auth.js、_client-error.js、_book-service.js 和每个公开处理器。本站登录后按管理员会话校验，未发现供普通用户独立使用的第二角色。Blob 适配器每次校验静态凭据及允许的参数，未读取实际配置值。

## 3. 直接依赖与审计

| 阶段 | 包及锁定版本 | 安装目录字节 | 用途及引用证据 |
| --- | --- | --- | --- |
| 运行时 | @vercel/blob 2.9.0 | 939,705 | api/_blob-auth.js:1 读写客户端及多个存储模块的冲突错误类型 |
| 开发 / 构建 | pdfjs-dist 4.10.38 | 37,350,025 | scripts/pdfjs-build.mjs:26 复制本地阅读器、worker、字体与字符映射，部分进入 dist |
| 开发 / 测试 | playwright 1.65.1 | 5,064,151 | e2e/site.test.cjs:8、scripts/perf-baseline.mjs:85 浏览器驱动，另有 playwright-core 13,971,424 B |
| 传递版本约束 | zod 4.6.7 | 6,148,944 | package.json 的 overrides 约束传递依赖，不计入三个直接依赖 |

Node 22.24.0、npm 10.9.9 按锁文件执行 npm ci，禁用安装脚本。逐包递归相加普通文件字节，不含浏览器二进制。三项直接依赖都有使用依据。npm audit --json 当次共 0 个已知漏洞。npm outdated --json 报告新版本 @vercel/blob 3.0.1、pdfjs-dist 6.5.438、playwright 1.66.1，三项 wanted 均等于当前精确锁定版本。前两项仅建议专项兼容性评估，Playwright 等 #244 的依赖文件协调后再评估。

## 4. 重复逻辑候选

对非数据型脚本和测试去除空行、整行注释和行首尾空白，滑动比较连续 10 条有效行，至少 5 行包含英文词，同一文件中的命中不得重叠。未发现重复三处的可抽取业务逻辑。唯一完全相同的窗口为 `test/clavicle-complete.test.js:1–10`、`test/tha-complete.test.js:1–10`、`test/tka-complete.test.js:1–10`，复核为测试导入与一次初始化。仅在夹具继续扩展时评估共用初始化，保留各自独立断言。本方法不能识别改名或语义近似的重复。

## 5. 死代码、注释与待办

| 对象 | 证据与置信度 | 建议 |
| --- | --- | --- |
| scripts/evaluate-note-generation.mjs | 静态文件名扫描未见其他代码引用。低。docs/note-generation-acceptance-20261116.md:64、67 明列手动入口 | 保留，无自动调用不代表无用途 |
| 函数 | 按具名 function 声明和全局词元计数筛查，仅出现一次的非导出声明为 0。中，未追踪别名、回调或动态注册 | 没有高置信删除项 |
| 大段注释 | 复核连续 8 行以上注释命中，包含注册说明、接口约束、字符串内注释符。中，未确认停用的整段实现 | 保留规则说明 |
| TODO / FIXME | 大小写不敏感词匹配的 23 行均为 writer-todo 等界面标识或对应测试，未确认代码注释中的待办。中 | 无可可靠计龄的过期待办 |

## 6. 超过 500 行或 50,000 字节的文件

两项任一严格超限即列入。源代码 13 个、测试 5 个。含数据的 JS 单独列出，避免把数据表当成重构对象。只列建议边界，不授权改动或拆分。

| 源代码或测试 | 行 | 字节 | 建议边界 |
| --- | --- | --- | --- |
| `api/_materials-store.js` | 585 | 29,328 | 可按分块、元数据与条件写入分离，先锁定冲突语义 |
| `app.js` | 778 | 97,688 | 根脚本冻结，保留。按加载、阅读、编辑分区写测试 |
| `departments.js` | 1,350 | 85,642 | 根脚本冻结，科室数据与交互分界留待专项评估 |
| `e2e/materials-library.test.cjs` | 538 | 28,523 | 阅读器与上传流程可分组，共享离线夹具 |
| `e2e/site.test.cjs` | 4,402 | 315,899 | 按页面场景拆，先与图谱 PR 协调 |
| `js/ecg.js` | 557 | 63,280 | 可按检索和波形交互分离，先核对编译拆包 |
| `js/materials-books.js` | 799 | 35,415 | 优先把筛选与流式回答的状态更新拆开验证 |
| `js/materials-library.js` | 1,129 | 46,067 | 优先按分块上传、列表、阅读器分界，保留失败草稿 |
| `js/note-case.js` | 625 | 32,660 | 按编辑状态和存储适配分界，先补保存失败用例 |
| `js/note.js` | 634 | 34,647 | 按请求和显示分界，模型、提示及协议维持原样 |
| `js/tools-page.js` | 380 | 75,994 | 按工具交互和计算入口分界，计算规则不动 |
| `js/writer.js` | 931 | 48,463 | 按编排、表单和预览分界，复制打印须逐字比对 |
| `materials-library.css` | 1,416 | 23,720 | 可分列表、上传与阅读器，先测窄屏及层叠 |
| `styles.css` | 1,193 | 54,823 | 按布局与页面组件分批，保留覆盖顺序 |
| `test/materials-api.test.js` | 684 | 36,430 | 个人资料、索引、插图三组，保留鉴权反例 |
| `test/security.test.js` | 507 | 29,557 | 按会话、写入和限流分组 |
| `test/writer-packs.test.js` | 914 | 69,799 | 与医学 PR 重叠，保留，按注册与数据规则分组 |
| `theme.css` | 817 | 57,334 | 按主题变量和共享控件划界，保留层叠顺序 |

数据文本 25 个，生成物、锁文件和历史产物 8 个，说明文件 2 个。二进制图片单列于附表 E，不以行数判断。

| 类别 | 路径 | 行 | 字节 |
| --- | --- | --- | --- |
| 数据 | `api/_duty-orders-seed.js` | 10 | 214,353 |
| 数据 | `config/pinyin-initials.json` | 25 | 62,866 |
| 数据 | `content/clinical-library/baseline.json` | 13,328 | 356,226 |
| 数据 | `content/clinical-library/publication.json` | 8,153 | 319,176 |
| 数据 | `content/clinical-library/records.jsonl` | 5,361 | 4,419,318 |
| 数据 | `content/clinical-library/revisions.json` | 5,305 | 267,599 |
| 数据 | `content/clinical-library/source/guke/THA.json` | 848 | 76,144 |
| 数据 | `content/clinical-library/source/guke/TKA.json` | 1,703 | 239,912 |
| 数据 | `content/clinical-library/source/guke/人工股骨头置换.json` | 793 | 66,370 |
| 数据 | `content/clinical-library/source/guke/桡骨远端骨折.json` | 763 | 61,976 |
| 数据 | `content/clinical-library/source/guke/股骨转子间骨折.json` | 826 | 82,587 |
| 数据 | `content/clinical-library/source/guke/肩锁关节脱位.json` | 813 | 55,795 |
| 数据 | `content/clinical-library/source/guke/胫骨干骨折.json` | 763 | 62,804 |
| 数据 | `content/clinical-library/source/guke/胫骨平台骨折.json` | 482 | 64,661 |
| 数据 | `content/clinical-library/source/guke/锁骨骨折.json` | 763 | 65,637 |
| 数据 | `content/clinical-library/source/index.json` | 598 | 20,559 |
| 数据 | `content/clinical-library/source/legacy-rendered.json` | 377 | 137,506 |
| 文档 | `content/fracture-atlas/lower-limb/README.md` | 758 | 129,781 |
| 数据 | `content/fracture-atlas/lower-limb/catalog.json` | 30,076 | 1,340,286 |
| 文档 | `content/fracture-atlas/upper-limb/README.md` | 606 | 100,414 |
| 数据 | `content/fracture-atlas/upper-limb/catalog.json` | 27,238 | 1,181,679 |
| 生成 / 历史 | `docs/reports/clinical-library-slimming/body-hash-comparison.jsonl` | 5,361 | 3,220,803 |
| 生成 / 历史 | `docs/reports/clinical-library-slimming/build-comparison.json` | 2,479 | 91,940 |
| 生成 / 历史 | `docs/reports/clinical-library-slimming/controlled-updates/body-hash-comparison.jsonl` | 5,361 | 3,220,803 |
| 生成 / 历史 | `docs/reports/clinical-library-slimming/controlled-updates/build-comparison.json` | 2,479 | 91,940 |
| 生成 / 历史 | `docs/reports/clinical-library-slimming/controlled-updates/github-actions.log` | 1,204 | 91,092 |
| 生成 / 历史 | `docs/reports/clinical-library-slimming/controlled-updates/unit-tests-detailed.tap` | 746 | 23,487 |
| 生成 / 历史 | `docs/reports/clinical-library-slimming/unit-tests-detailed.tap` | 650 | 20,312 |
| 数据 | `js/classification-data.js` | 716 | 25,306 |
| 数据 | `js/ecg-book-data-2.js` | 412 | 52,268 |
| 数据 | `js/ecg-book-data.js` | 390 | 50,195 |
| 数据 | `js/ecg-data.js` | 1,418 | 152,499 |
| 数据 | `js/labs-data.js` | 376 | 55,151 |
| 数据 | `js/ortho-exam-scenarios.js` | 717 | 87,971 |
| 生成 / 历史 | `package-lock.json` | 584 | 20,003 |

## 7. 开放 PR 与远程分支

| PR 与标题 | 开龄 / 天 | 目标 | CI、预览和冲突 | 建议 |
| --- | --- | --- | --- | --- |
| [#251](https://github.com/heyiwei978-web/hajimi/pull/251) fix(backup): 拆分异地备份与手动限流清理，补齐校验和失败提示 | 0 | main | 单测通过，预览成功，无冲突 | 继续核对备份和恢复，技术复审后再决定 |
| [#247](https://github.com/heyiwei978-web/hajimi/pull/247) docs: 补充最小改动与保存失败时的处理原则 | 0 | main | 单测通过，预览成功，无冲突 | 保留其保存失败规则，协调与宪法草案的顺序 |
| [#244](https://github.com/heyiwei978-web/hajimi/pull/244) feat(anatomy): 膝关节与整条右腿图谱，补建趾骨、肌腱和神经血管（待医学审核）（草稿） | 4 | main | 未见单测结论，预览成功，有冲突 | 保持草稿，待医学审核及原作者解决冲突 |
| [#229](https://github.com/heyiwei978-web/hajimi/pull/229) clinical(writer): 核对并修订首批骨科手术指征（草稿） | 15 | main | 单测通过，预览成功，无冲突 | 保持草稿，待医学审核 |
| [#219](https://github.com/heyiwei978-web/hajimi/pull/219) content(writer): 主诉统一缩短到 20 字以内，出院记录入院情况用同一句 | 16 | main | 单测通过，预览成功，有冲突 | 待负责人确认医学口径及原作者处理冲突 |

PR 的生产冒烟作业仅支持手动触发，跳过不计作通过。#244 的 612 条文件名已按页补齐。#247 占用 AGENTS.md，#244 涉及构建、依赖与文档清单。负责人明确允许在独立分支追加新文档登记并保留 #247 条款整合协作规则，其余重叠路径避开。

共 231 条远程分支（含 main），205 条当前头有合入证据，54 条超过 60 天未提交，交集 47 条。参见[逐条日期和合入依据](architecture-inventory-2026-12-30.md#f-远程分支全量清单)。不批量删除，不据年代关闭 PR。

## 8. 构建与部署体积

| npm run build 模式 | 用时（秒） | 文件数 | dist 字节 | JPG |
| --- | --- | --- | --- | --- |
| 默认本地 | 21.040 | 2780 | 730,623,523 | 2452 |
| 外置图谱 | 23.489 | 328 | 8,703,617 | 0 |

外置模式使用发布流程中已公开的图谱基址作本地输入，未接触平台变量。逐项核对上下肢索引及髌骨 data-src，共 2,477 个引用、2,452 个不同 URL，全部指向外部图谱，dist 中 JPG 为 0。所有 vercel.json 重写目标存在，library.html 为暂停页。未联网逐张请求图片。

建议外置产物上限为 `ceil(8,703,617 × 1.20) = 10,444,341` B。文件实际字节求和，未压缩，不含函数、缓存、平台计费或源仓库。未配置开关时本地回退仍成立，不能将该模式用于体积验收。

| 外置 Top 10 | 字节 | 本地 Top 10 | 字节 |
| --- | --- | --- | --- |
| `assets/pdfjs/pdf.worker.min.mjs` | 1,375,838 | `assets/pdfjs/pdf.worker.min.mjs` | 1,375,838 |
| `assets/lower-atlas-f1d36803ac18.json` | 1,080,531 | `assets/lower-atlas-99a3d96e2f0a.json` | 1,047,267 |
| `assets/upper-atlas-724b66492910.json` | 949,072 | `assets/upper-atlas-38efacd6dd44.json` | 923,488 |
| `assets/ecg-data-dd74aa0043cfa08744fb.js` | 460,670 | `assets/patella-16-fb1ba4d8f259.jpg` | 874,099 |
| `assets/pdfjs/pdf.min.mjs` | 352,645 | `assets/patella-17-41bc234d780a.jpg` | 846,630 |
| `assets/pdfjs/standard_fonts/LiberationSans-Italic.ttf` | 162,036 | `assets/leg-L128-01-4df1fbd63ef1.jpg` | 846,011 |
| `assets/pdfjs/standard_fonts/LiberationSans-Regular.ttf` | 139,512 | `assets/patella-19-d707430106e6.jpg` | 844,970 |
| `assets/pdfjs/standard_fonts/LiberationSans-Bold.ttf` | 137,052 | `assets/leg-L123-03-7375917a7822.jpg` | 837,641 |
| `assets/pdfjs/standard_fonts/LiberationSans-BoldItalic.ttf` | 135,124 | `assets/leg-L128-02-90c0b08f1e3c.jpg` | 837,424 |
| `ortho-exam-scenarios.js` | 87,971 | `assets/patella-20-0bb7406127c1.jpg` | 833,012 |

## 9. 风险与验证

分级依据为后果与触发机会。P0 表示可能造成私有内容外流的路径，应优先阻断。下表中的风险不代表已发生线上事故。工作量为单项相对估计。

| 级别 | 证据和触发条件 | 影响 × 机会 | 处置建议 / 工作量 |
| --- | --- | --- | --- |
| P0 | js/error-report.js 的 error 和 unhandledrejection、api/_monitoring.js 的异常分支保留自由文本。离线注入无敏感含义的标记，两次上报和监控记录均出现该标记，500 响应未回显 | 私有内容进入监控 × 异常时可能 | 仅允许已知类别和必要定位信息，异常与上报均测，保持响应和限流。中 |
| P0 | scripts/atlas-assets.mjs:18–30 无效输入和带查询的地址会进入异常消息，带用户信息的 URL 会被接受并沿用原文 | 配置进入日志或产物 × 误配时 | 报错仅提示变量名和规则，拒绝携带凭据的地址，保留正常 URL 和本地模式。小 |
| P1 | scripts/build-home.mjs:121 起无配置时可正常生成 730 MB 产物。public-resources 只核引用，未校验总体积 | 预览存储异常增长 × 漏配时 | 外置模式做整包门禁，缺开关时给明确提醒；不修改 #244 占用文件。中 |
| P1 | 审阅状态与合并互不替代。#244 和 #219 有冲突，#229 与 #219 涉及医学内容 | 冲突或误发 × 并行变更时 | 按原作者、负责人和技术审核分流，保持未合并。中 |
| P2 | 205 条分支仍指向已合入的提交，另有 13 个超限源码文件 | 复核成本 × 日常积累 | 只读报告按周列清单，人审后再处置。中 |
| P2 | 现有接口含 JSON、流式响应和图像字节，鉴权与公开例外各异；api/ 未检出 console.log、warn、error、info 或 debug 调用 | 强行统一响应将影响调用方 × 改协议时 | 保留契约，优先验证出错分支。跨接口新增错误字段、认证或限流变更另行评审。小 |

### 复测入口

1. 取上文提交，用 `git ls-tree -r --name-only HEAD` 和 `git ls-files -z` 取清单，按 UTF-8 的 LF 计行并补末尾无换行的一行，字节取 stat.size。引用用文件名、/api/ 路径、导入及路由表交叉查找。以内容为主的登记表、种子、病种包、JSON 和历史报告单列。
2. 使用 `gh pr list --state open --json number,title,createdAt,headRefName,baseRefName,mergeable,isDraft,statusCheckRollup,changedFiles,files`，文件页不够时按 pull files 分页。GraphQL refs 按 100 条一页取 heads 的 name、target.oid 与 committedDate，对照 `git rev-list main` 与合入 main 的 PR 原分支及 headRefOid。历史快照随合并和时间变化。
3. `npm ci --ignore-scripts --no-audit --no-fund` 后运行 `npm run lint`、`npm test`、`npm run audit:quality:check` 及 `npm run test:browser`。用 `npm audit --json` 和 `npm outdated --json` 分别记录已知漏洞与版本差，工具报告过期时非零不等于审计失败。
4. 独立工作树两次运行 `npm run build`，分别不设和按发布文档设置本次进程的 ATLAS_ASSET_BASE_URL。每次结束立即递归统计普通文件，按字节降序取前十，检查 JPG、分类索引和路由目标。浏览器回归会重建 dist，切勿混用读数。
5. 用内存记录器包装会抛出虚构标记的处理器，并用独立脚本环境截取浏览器 error 与 unhandledrejection 上报，只比较标记是否出现。对图谱校验器传入无效格式、带查询和带用户信息的虚构 URL，只比较拒绝与回显布尔值。

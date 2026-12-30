# hajimi 架构与接入指南

先读[协作宪法](../AGENTS.md)和[数据与交接清单](constitution.md)，再按改动范围查源码。本文按 `main` 的 `edb2732` 核对模块和工作流，保留 `a245804` 的历史构建基线。线上状态以对应提交的部署记录和实际核验为准。

## 一次请求会经过哪里

```mermaid
flowchart TD
  src["页面、js、config、content"] --> build["scripts/build-home.mjs"]
  build --> static["dist 白名单与同源索引"]
  user["浏览器"] -->|"公开静态资源"| static
  user -->|"公开教学图"| r2["Cloudflare R2"]
  cards["图谱变更合入 main"] --> sync["同步缺图"] --> r2
  models["三维模型清单变更合入 main"] --> verify["独立核验并补缺"] --> r2
  user -->|"同源请求"| http["api 下的 HTTP 入口"]
  http --> gate["方法、会话、同源、标识与大小校验"]
  gate -->|"登录与会话"| session["身份验证与限流"]
  gate -->|"发布范围控制"| cms["模板、内容及关联图片"]
  gate -->|"管理员"| priv["资料、书籍、文书、医嘱、图库"]
  gate -->|"公开上报与管理分开"| errors["错误摘要和限流"]
  session --> storage["私有 Blob 适配器"]
  cms --> storage
  priv --> storage
  errors --> storage
  priv -->|"文书生成或已确认的书籍回答"| model["外部 AI 接口"]
```

图中列出各处理器负责的校验，公开错误上报有独立校验，不能假定每个请求都经过同一中间件。浏览器通过同源接口请求业务数据，教学图片通过 `img-src` 放行的外置域名加载。AI 调用由服务端发起。

## 构建与发布

| 来源 | 消费者 | 要守住的边界 |
| --- | --- | --- |
| [站点注册表](../config/site-modules.mjs)、页面模板 | navigation-build、department-build、build-home | 导航、栏目、科室按登记生成，路由目标与 [vercel.json](../vercel.json) 一致 |
| [公开白名单](../scripts/public-assets.mjs)、js/、根样式 | [站点构建](../scripts/build-home.mjs) | 只发布批准的页面和资源，禁止复制仓库根目录。PDF.js 运行文件在构建时从锁定依赖复制 |
| 医学源 JSON 和历史账本 | clinical-source、clinical-inventory、clinical-compiler | 医学差异先走第 6.2 节。公开模板默认暂停，/bl 保留提示页。禁止擅开 HAJIMI_ENABLE_RECORD_TEMPLATES |
| `content/diseases/` 病种登记与骨架 | [病种构建](../scripts/disease-pages.mjs) → `diseases-data.js` → `/diseases` | #263 的 36 个骨架页待医学审核。公开数据不含病例正文、书籍原文或影像资料。术式名待审，演示尚未接入。见[病种页记录](disease-pages-progress.md) |
| 教学图源和目录 | [图像命名](../scripts/atlas-assets.mjs)、lower-atlas、[R2 同步](../.github/workflows/atlas-r2-sync.yml) | 图像对象名共享同一来源。预览与生产分别核对外置开关，索引保留同源 |
| [三维模型清单](../config/anatomy-r2.json)及源文件 | [交付模型校验](../scripts/anatomy-models.mjs) → [独立 R2 工作流](../.github/workflows/anatomy-r2-sync.yml) | #286 单独核对 40 件模型。只在 `anatomy/v1/` 补缺，保留旧对象。公开域名上的文件摘要全部匹配后，才可合入引用它们的页面。清单合入不代表页面已发布或通过医学审核 |
| 已批准页面与检索材料 | site-search-build、asset-versions、[公开引用核验](../scripts/public-resources.mjs) | 站内公开搜索与登录后的跨书检索分开。校验重写、资源链接和清单，不将文档或源资料当公开文件 |

`npm run build` 输出 dist，`npm run build:local` 额外编译模板供回归。模板开关与图片外置开关互相独立。#265 在生成图谱地址前校验 `ATLAS_ASSET_BASE_URL`，异常不回显输入。缺省时告警并复制图片到本地，不能部署这份产物。预览和生产须各自确认配置，见[环境变量说明](environment-variables.md)。

[历史盘点](reports/architecture-audit-2026-12-30.md)在 `a245804` 实测外置构建有 328 个文件、8,703,617 字节，2,452 个不同图片 URL 均为外部路径。#267 在[站点 CI](../.github/workflows/security-smoke.yml)的浏览器回归后用示例域名重新构建，由[部署检查](../scripts/check-deployment-build.mjs)核对重写目标、模板暂停状态、图谱清单和 10,444,341 字节预算。这个检查不读取平台配置，仍须核实实际图片加载和资源体积。发布与回滚见[操作规则](constitution.md)和[现行流程](deployment-workflow.md)。

## 接口与数据

| 入口 | 校验与去向 | 审查要点 |
| --- | --- | --- |
| login、session、login-log | 登录限流及口令校验、会话状态或退出、管理员查看登录记录 | 仅看会话状态不能证明写入成功。errors 的同源 POST 是受限例外，查看和清空限管理员。#266 对新记录和重复合并项限制字段，详见[错误记录](error-monitoring.md) |
| content、image、upload | 模板、历史及图像经私有存储适配器 | GET 受发布开关、已发布状态或管理员身份约束。写入及历史须授权，保持版本冲突、备份、类型与体积检查 |
| private-gallery、private-image | 管理员会话 → 图库登记和私有图片 | 已知对象名不授予读取权，不把私图放到公开教学图域名 |
| materials | 管理员会话 → 私人资料存储或图书服务 | 列表、PDF、文本、分片、校验回执与插图必须在鉴权后处理。资料库搜索不能混进站点索引 |
| duty-orders | 管理员会话 → 医嘱版本存储 | 写入校验修订与冲突，值班草稿只留当前会话 |
| note-generate | 管理员会话 → 文书存储或 AI 接口 | 个人工作区按会话身份隔离。生成受输入、模型、额度、时限和返回完整性检查，失败保留编辑状态 |

[文书生成接口](../api/note-generate.js)在查询模型和消耗配额前校验 AI 配置（#270）。自定义 `NOTE_AI_BASE_URL` 必须是无身份信息、查询或片段的 HTTPS 地址。缺少密钥或地址无效时返回 503，不发起上游请求。配置校验不代表批准更换供应商。

跨书检索入口是 `js/materials-books.js`。离线工具 book-passages、build-book-index 和 build-book-figures 只应处理受控本地输入。上传由资料接口校验分块和回执后提交目录。检索由 [图书服务](../api/_book-service.js) 读取私有分片。纯检索只返回命中。选择回答且确认后，服务端才可能将问题与选定证据发往 AI，并校验返回条目的出处。插图经目录和图包校验单独读取。禁止用真实书籍或病例作为仓库测试夹具。

### 存储分工

| 位置 | 可放 | 不可放或限制 |
| --- | --- | --- |
| Git 公开仓库 | 源码、合成夹具、经许可的教学资料、图谱源与摘要、架构记录 | 凭据、书文本及其索引、患者信息、私人文档、真实备份 |
| dist | 白名单静态文件和批准的公开索引 | 私有内容、整套源文件、部署图谱大图、大模型、Markdown |
| R2 公开教学资源 | 分开登记和同步的骨折图片及三维模型，须有公开许可并按内容寻址 | 不放私人图库、书籍插图、病例或用户上传。新增模型另审 |
| 私有 Blob | 管理数据、修订、个人资料、书籍、图库、医嘱、文书及必要监控状态 | 只通过服务端访问。[适配器](../api/_blob-auth.js) 每次检查静态凭据和选项，禁止改用客户端令牌或隐式回退 |
| 浏览器 | 非敏感偏好标识、允许的会话内草稿 | 不持久化凭据、书籍内容或患者信息。会话由服务端管理 |
| 外部 AI | 已授权功能所需的最少输入和已确认的检索证据 | 未经确认的外发、真实患者资料、重试时重复计费或把上游原文写进日志 |

加密备份有排除项。恢复职责、日志限制和例外清单见[数据分级](constitution.md#哪些数据能去哪)。技术加固不授权查询真实存储或改变供应商。

## 已采用的决定

- [ADR 0001 · 教学图谱图片外置](adr/0001-atlas-r2.md) 解释本地模式、外置模式和同步职责。
- [ADR 0002 · 跨书索引保留在私有存储](adr/0002-private-books.md) 解释公开站内搜索和私有检索的边界。
- [ADR 0003 · 原生页面与 Node 构建](adr/0003-native-web.md) 解释框架、依赖和资源白名单约束。

新增决定使用 [ADR 模板](adr/0000-template.md)。保留历史依据，替代方案和重新评估条件须分开写。提案不得把尚未合并的 PR 描述为现行行为。

## 新功能接入清单

- [ ] 写出页面、调用方、用户可见行为和权限。查注册表、路由、开放 PR、并行工作树及冲突。
- [ ] 列出输入、输出、存储、缓存、保留期限、可见范围、备份与恢复人。确认是否触及医学正文、身份、外部 AI 或付费。
- [ ] 区分公开、登录、管理员与跨用户边界。明确拒绝请求不能访问哪些存储或泄露哪些信息。
- [ ] 评估新增资源与依赖体积，登记公开白名单、文档清单和必要的决策记录。
- [ ] 明确成功、冲突、写入结果不明、配置缺失及超时的行为。避免自动重试有副作用的请求。
- [ ] 使用离线夹具验证成功与拒绝路径，检查错误响应、日志字段、草稿保留和回滚办法。
- [ ] 复核默认构建和实际预览。分别记录测试、技术审核、医学审核和批准状态，等待负责人决定。

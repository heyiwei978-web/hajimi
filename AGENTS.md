# AGENTS.md — 哈基米工作站（hajimi）

## 0. 协作、审核与授权

所有助手权限相同，按负责人当前任务分工；GPT/Codex 优先复杂开发、规划、安全及审核，DeepSeek Harness 优先日常维护，均可互补。网站 AI 病历生成继续使用 DeepSeek API；未经独立评估与授权不得更改模型、接口、提示词或输出协议。

从最新 main 建分支，先上传并开 PR，禁止直接推 main 或自行合并。医学内容与代码改动分别列明、拆分 PR。CI、Vercel 预览和技术审核必须通过；尽量由独立审核者复核，不能把自审说成独立审核。涉及医学内容必须由负责人另行审核，不能以测试或 AI 判断代替。只有负责人明确授权合并该 PR 才可合并（合并即生产上线）。

## 1. 项目与资料入口

个人临床工作台，生产域名 wdyxzl.icu；教学示例不是实际患者病历，不收集或保存真实患者信息。原生 HTML/CSS/JS、Vercel Functions、Blob、Node 22。按任务读取下列来源，不要默认加载整个 docs/；历史计划、审核记录不是当前授权。

| 任务 | 权威入口 |
| --- | --- |
| 构建、导航、公开资源 | package.json、config/site-modules.mjs、scripts/public-assets.mjs、scripts/navigation-build.mjs |
| 代码与样式 | scripts/code-style.mjs、scripts/css-guard.mjs、config/*-budget.json、docs/interface-design.md |
| 书写台 | js/writer-core.js、js/writer-modules.js、js/writer-packs.js、docs/writer-module-authoring.md、docs/writer-pack-authoring.md |
| 医学源数据 | content/clinical-library/source/、docs/clinical-identity-ledger-update-plan.md、docs/new-disease-workflow.md |
| API、安全、私有资料 | FIREWALL.md、docs/error-monitoring.md、docs/private-gallery.md |
| 发布、备份 | docs/deployment-workflow.md、docs/backup.md |
| Agent 文档审计 | config/agent-context.json、scripts/agent-context.mjs、docs/agent-context-evaluation.md |

## 2. 技术约束

不引入前端框架、UI 库、外部字体、CDN 或新 npm 依赖，除非任务明确授权；新增依赖须审查并更新受测的依赖清单。使用本机字体、按需内联 Tabler SVG，保留 THIRD_PARTY_NOTICES.md。代码、CSS、CSP 与无障碍的可检查细节以检查器及测试为准；不能为过门禁而放宽检查器或预算。

## 3. 源文件而非生成产物

改源文件，不手改生成的 home.html、dist/ 或资源哈希。新页面脚本放 js/，登记发布白名单；根目录冻结脚本、医学源资料 record-quality-v2.js 不移动或擅自删除。不得恢复已退役的旧病历生成链，不添加补丁式运行时 DOM/CSS 修正；原规则在 Git 历史及对应测试中。

## 4. 验证

npm ci → npm run lint → npm test → npm run audit:quality:check → npm run test:browser（先安装 Playwright Chromium）。
浏览器检查用构建后的 dist/ 与 vercel.json rewrites，不能用打开源 HTML 替代。已有 Chromium 可设置 CHROMIUM_EXECUTABLE_PATH。另按范围运行 audit:clinical、audit:operative、audit:conditional。依赖或环境受限时如实记录，不修改测试来掩盖失败。CI 以 .github/workflows/security-smoke.yml 为准。

## 5. 注册与构建

导航、科室、栏目归属改 config/site-modules.mjs；路由同步 vercel.json，运行 npm run sync:nav。手机底部固定组件须考虑 --site-tabbar-height 与安全区。公开文件通过 scripts/public-assets.mjs；docs/、config/、scripts/、content/ 和 Markdown 不得发布。心电图来源、顶栏与资产版本由相应构建脚本维护；先查源码及对应测试，不手工复制生成逻辑。

## 6. 医学内容（最高风险）

### 6.1 默认不改正文

未经明确授权，不改变任何医学正文、病例事实、数值、诊断、药物、术式、分型、公式或参考来源。界面重构必须保持复制、打印的原正文逐字不变。不得用常规术式替代实际病例事实、将可选操作写成已完成；不确定事实保留【待核实】。合并症独立模块不得拼进原病历；三套 TKA 病例身份独立，腰椎病例不得恢复。病种包或配件是待医生核对的模板，不能视作本例事实。

### 6.2 稳定身份与医学授权

baseline.json、records.jsonl、retiredChain 等历史账本不改写；永久 ID、归属、排序、名称、阶段、类型不变；revisions.json 只追加经审核批次。按 docs/clinical-identity-ledger-update-plan.md 在仓库外生成差异预览 → 负责人明确授权 → 应用对应 proposalHash。不得自行授权或重初始化账本。

负责人回复“授权”仅适用于最近一次消息里唯一且同时提供改动范围与全文或差异预览的 proposalHash；内容变更即失效，必须重新预览、重新授权。默认审核人 zhao（负责人另有说明除外），--review-reference 记录负责人在会话回复“授权”及日期。病种包/配件的 ready 与 source.review 只能在实际取得医学审核后更新，详见其编写说明。

### 6.3 源数据

修改对应病种 JSON 的正文，不改字段、字段顺序或记录位置。新病种用 npm run clinical:new，不手写索引或结构；填写后走 6.2。index.json 的 sequence、legacy-rendered.json、旧链历史仅供原账本核对，不手改。旧链参考 test/legacy-chain.mjs 和提交 540efe1。

### 6.4 医学验证

运行质量门禁及相关 audit:*、测试。通过只证明技术一致性，不是临床签字认证。保留历史审核、来源和负责人决定；新进展新增记录，不倒改旧记录。

## 7. 安全、隐私与生产

不提交密码、哈希、Token、会话密钥、Cookie、.env、环境变量值、真实患者信息或未脱敏图片。敏感值只在 Vercel 环境变量；报告只写变量名。不得擅自修改安全响应头、CSP、路由拦截、认证、限流、存储隔离或发布配置。新接口默认导出使用 withMonitoring；上报不含页面正文、输入、查询参数或患者信息。写入同源/管理标识、体积上限、图像签名、未发布内容及私人图库边界见 FIREWALL.md；公开错误上报的既有例外不得扩展。浏览器收藏/字号只存标识，值班草稿仅 sessionStorage。

不在测试/脚本登录生产、写 Blob 或访问生产私有数据；使用虚构凭据、随机密钥和内存存储。备份仅限已授权的 GitHub Actions 加密流程，不在会话运行真实备份/恢复；恢复由负责人执行。

## 8. 界面

移动优先，统一青岚设计系统；阅读字号 18/20/22px，目录、正文、预览同步，复制/打印不受字号高亮影响。保持语义按钮、label、状态播报、键盘焦点、减少动画、缩放与安全区；破坏性操作先确认。样式直接改原规则，避免叠加；删除元素同步删除样式。预算例外须在 PR 明示并经审核。界面改动检查 390px 手机、电脑、横向滚动、导航、搜索、预览/复制/打印与临床工具。

## 9. Git 与发布

分支使用 feat/、fix/、perf/、refactor/、security/、content/、clinical/、docs/、chore/；提交简短前缀。PR 记录工具/模型、类型、医学审核状态、范围、原因、影响页面、实际检查结果、截图（界面改动）、风险。CI 与预览通过、医学审核完成且负责人明确授权后才能合并。合并后核对对应生产提交 READY 及正式域名；异常如实报告，不自行回滚。不手动创建生产部署、提升、修改别名/域名或回滚，除非具体授权；保留历史禁用分支配置。详见 docs/deployment-workflow.md。

## 10. 完成报告与停止条件

列明文件、目的、命令、实际结果、移动/桌面验证、医学/身份/安全/发布影响、未完成事项。缺乏医学授权、需变更账本/安全/发布边界、要求冲突或需访问生产数据时停止，不猜测；具体更新的文档与本文件冲突时报告冲突，不将旧计划当作授权。

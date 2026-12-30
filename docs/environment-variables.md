# 运行配置与缺失行为

按使用场景查变量，基于主线 `edb2732`。表中“必需”指对应功能工作所需。这里不记录变量值，也不证明任何环境已经配置。密钥由负责人在对应环境的安全存储中管理。预览、生产和 Actions 分别核对，禁止把生产凭据复制到开发机或发到工单。变更及重新部署须另行授权。

## 登录和私有存储

| 变量名 | 用途和要求 | 未设置或无效时 |
| --- | --- | --- |
| `HAJIMI_ADMIN_USER` | 管理员账号。生产应显式设置 | 缺失时登录和会话读取沿用兼容账号，管理端安全检查提示。改名会影响旧会话 |
| `HAJIMI_ADMIN_PASSWORD_HASH` | 管理密码校验。首选，生产应配置 | 缺失或空白时才走旧校验。非空但格式错误会拒绝登录，不回退 |
| `HAJIMI_ADMIN_PASSWORD_SHA256` | 仅兼容旧校验，可选 | 有有效新校验时无需此项。两种都没有时密码校验失败。迁移与移除要单独确认 |
| `HAJIMI_SESSION_SECRET` | 会话签发和校验，必需 | 缺失或空白时已有会话无效，账号密码正确仍不能签发，登录返回 503。短于 32 个字符的检查是提示。更换会令旧会话失效 |
| `HAJIMI_SESSION_VERSION` | 会话批量失效控制，可选 | 缺失时使用空版本，切换版本会令不匹配的会话失效 |
| `BLOB_READ_WRITE_TOKEN` | 私有内容、资料、检索、日志及持久限流等的静态 Blob 凭据，访问存储时必需 | API 的存储封装会在调用 SDK 前拒绝空白和格式错误，不回退到其他身份。各接口降级不同，登录限流和生成配额仍有实例内计数，不能据此认定跨实例持久化正常 |

读取点在 [登录](../api/login.js)、[认证与管理端检查](../api/_auth.js)、[Blob 认证](../api/_blob-auth.js)、[登录限流](../api/_rate-limit.js)与[生成配额](../api/_note-limit.js)。普通访问者无需提供上述变量。不得用真实私有对象探测配置是否生效。

## 构建和可选服务

| 变量名 | 用途和要求 | 未设置或无效时 |
| --- | --- | --- |
| `ATLAS_ASSET_BASE_URL` | 图谱图片的 HTTPS 基址。预览和生产外置构建须使用 CSP 允许的 R2 域名 | 缺失或空白时构建告警，转为本地模式并复制大图，不要部署此产物。[外置构建检查](../scripts/check-deployment-build.mjs)会拒绝本地模式。非空基址若无效、含身份信息、查询、片段、未编码的 `&` 或连续 `$$`，构建会停止且不回显原值 |
| `HAJIMI_ENABLE_RECORD_TEMPLATES` | 模板库构建开关，默认保持暂停 | 未显式启用时不发布模板页。浏览器回归中的启用构建不表示获准恢复公开访问 |
| `NOTE_AI_API_KEY` | 生成、模型目录和资料问答的服务认证，使用 AI 时必需 | 未配置时相应 AI 操作不可用，返回 503。检索和查阅原文无需 AI 凭据 |
| `NOTE_AI_BASE_URL` | 生成、模型目录和资料问答共用的 HTTPS 基址。须核对服务主机和路径 | 缺失或空白时使用预设服务。非空地址若无效或含身份信息、查询或片段，需要调用 AI 的请求在查询模型或消耗配额前返回 503，不向服务商发送请求 |
| `NOTE_AI_MODEL` | 默认模型，可选 | 空白或缺失沿用预设模型。变更外发对象、模型或费用边界需先确认 |

读取点在[站点构建](../scripts/build-home.mjs)、[资源处理](../scripts/atlas-assets.mjs)、[模板开关](../config/record-templates.mjs)、[生成与模型目录](../api/note-generate.js)和[问答](../api/_book-answer.js)。先在隔离环境使用合成请求和离线替身。不要用真实资料或病例调试服务去向。

## 运维与本地验证

| 变量名 | 场景和要求 | 未设置时 |
| --- | --- | --- |
| `CLOUDFLARE_ACCOUNT_ID`、`CLOUDFLARE_API_TOKEN` | [图谱同步](../scripts/sync-atlas-to-r2.mjs)和[三维模型上传](../scripts/sync-anatomy-to-r2.mjs)共用的账号与授权。站点构建无需提供 | 缺少任一项时图谱同步和模型上传失败。图谱预演也需要凭据并访问远端。模型默认或 `--check` 仅离线核验，`--verify` 读取公开对象，两者均无需凭据 |
| `GITHUB_ACTIONS`、`GITHUB_REPOSITORY`、`GITHUB_REF` | Actions 自动提供。[三维模型同步](../.github/workflows/anatomy-r2-sync.yml)的 `--upload` 仅允许在本仓库主线工作流中执行 | 任一缺失或不匹配时拒绝上传。不要在本机模拟这些条件 |
| `BLOB_READ_WRITE_TOKEN`、`BACKUP_PASSPHRASE` | [异地备份](../.github/workflows/blob-backup.yml)分别用于存储访问和归档加密，均必需 | 任一缺失或空白时预检失败。口令不足 20 个字符或含换行也会失败。当前备份不触发限流清理，勿重跑[拆分前的旧任务](backup.md) |
| `BLOB_READ_WRITE_TOKEN` | [独立限流清理](../.github/workflows/cleanup-rate-state.yml)仅读取此项凭据，无需备份口令 | 缺失或空白时预检失败。仅在主线手动运行，默认读取列表并统计。实际删除需另行授权，新建运行并按[清理说明](backup.md#独立清理过期限流状态)确认，不得重跑删除任务 |
| `CHROMIUM_EXECUTABLE_PATH`、`CHROMIUM_SINGLE_PROCESS` | 指定本地浏览器路径、在支持的测试中切换进程模式，均可选 | 使用 Playwright 的常规启动方式，需已有匹配浏览器 |
| `PRIVATE_GALLERY_SCREENSHOT`、`NOTE_EVIDENCE_DIR`、`NOTE_WORKFLOW_EVIDENCE_DIR`、`HAJIMI_CASE_SCREENSHOT_ROOT` | [浏览器测试](../e2e/)可选截图文件或目录 | 不输出对应的可选截图。只使用合成数据，留在受控目录 |
| `VERCEL_BLOB_RETRIES`、`BLOB_STORE_ID`、`VERCEL_OIDC_TOKEN`、`VERCEL_BLOB_API_URL`、`NEXT_PUBLIC_VERCEL_BLOB_API_URL` | [离线夹具](../test/_offline-blob.js)隔离 SDK 环境，应用无需另行配置这些名称 | 测试自行处理重试和身份隔离，不要为了单测填写真实凭据 |

[生成评估](../scripts/evaluate-note-generation.mjs)默认只准备合成资料。联网模式另外要求非生产的 `NOTE_AI_API_KEY` 和调用授权。排查配置时只记录读取位置、是否满足要求、状态码和计数。不要输出环境快照、请求体或原始异常。

## 更新时如何复查

在仓库根目录执行下列静态检索，仅提取源码里的变量名。另查动态下标、工作流的前置判断和测试隔离列表。新增变量须写用途、必要性、缺失行为、读取点和合成回归，不提交实际配置。

```sh
git grep -h -o -E '(process\.env|secrets|env|vars)\.[A-Z][A-Z_0-9]+' -- '*.js' '*.mjs' '*.cjs' '*.yml' | sort -u
```

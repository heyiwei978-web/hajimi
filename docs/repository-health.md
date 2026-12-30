# 每周仓库健康报告

报告只列出证据和建议。它不会改动仓库、分支、PR、存储对象或生产配置，也不创建 Issue 或评论。报告中的 P0 是本页定义的告警，不能排除隐私、鉴权等其他风险。

## 本地查看

在 Node 22、Git 和 npm 可用的完整工作树运行。已有构建时直接读取 `dist/`。要对比部署体积，先按[部署流程](deployment-workflow.md)以图谱外置、病历模板暂停模式构建。本地模式会包含大图并触发体积告警，不能代表线上产物。

```sh
node scripts/repo-health-report.mjs --offline
node scripts/repo-health-report.mjs > ../report.md
node scripts/repo-health-report.mjs --json > ../report.json
node scripts/repo-health-report.mjs --previous ../report.json --json > ../next.json
node --test test/repo-health-report.test.js
```

重定向的文件由调用者保存，请置于工作树外，不要提交。`--previous` 接受上次完整 JSON 或其中的 `snapshot`。不要把输入和输出指向同一文件。首次运行、没有上次快照或上期没有构建时，相应差值标为无可比值。Markdown 留有历史摘要，JSON 另外提供机器可读的 `delta`。

- `--offline` 只读 Git 和本地文件，跳过 GitHub 和 npm 查询。默认查询当前项目的 npm 过期数量与安全审计汇总，会向已配置的 npm 注册表发送依赖元数据。
- 在进程环境提供只读 `GITHUB_TOKEN` 可查询 GitHub。缺失时保留本地报告，远端状态标为未取得。`GITHUB_REPOSITORY` 指定仓库，默认本项目。不要把凭证写进命令、报告或文件。
- 退出码 0 表示已检查项未触发 P0。1 表示超出构建预算或开放超过 30 天且 CI 失败，包括草稿。2 表示采集异常，或在 `--strict` 下未取得远端、CI、非空构建或依赖计数。若同时满足，已发现的 P0 优先。未知不能当作通过。

## 怎么读

| 指标 | 口径与人工动作 |
| --- | --- |
| PR | 按创建时间算，超过 14 天要推进或说明保留原因，超过 30 天优先复查。按实际时长严格大于判断，列表显示完整天数。CI 看头提交汇总，无法读取时仅对公开库尝试匿名查询公开检查和提交状态。未知时到 PR 的 Checks 核实。 |
| 分支 | 按最后提交时间，超过 60 天列为久未更新。仅当同名分支的当前提交与已合入 main 的 PR 头提交一致时标为有证据。保留 main，不推断改名、手工合入或后续新提交的状态。 |
| 源码 | Git 跟踪的 JS、MJS、CJS、HTML、CSS，含测试，排除文档、技能、生成首页及单列的数据模块。超过 500 行列明细。新增数据模块时同步复核 `dataModule`。 |
| 代码线索 | 扫描仅出现一次的具名函数声明，另找常见注释中的 TODO 或 FIXME。只列位置。最早十条按 Git blame 原行日期排序，浅克隆及不可追溯项标未知。文本启发式会漏掉动态引用或误报，须复查并运行测试。 |
| 构建 | 普通文件字节相加，不跟随符号链接。列前十。外置基线 8,703,617 B 加 20% 向上取整，超过 10,444,341 B 告警。 |
| 存储 | 没有授权读取生产余量。Vercel 的 Storage → Blob → 对应存储的 Usage、Cloudflare 的 R2 → 存储桶 → Metrics 由负责人核对。 |
| 依赖 | 只保留 npm outdated 包数与 npm audit 漏洞总数。缺数据先查注册表和网络，升级另走兼容性复核。 |

阈值统一在脚本顶部 `limits`。变更需单独说明理由、同步本表和边界测试，体积预算还需同步架构规范与构建检查并由负责人批准。

## 在 GitHub 查看

工作流合入默认分支后，周一北京时间 09:00（UTC 01:00）计划运行。手动入口为 Actions → Repository health → Run workflow，选择已审核的分支。使用默认只读身份，仅仓库内容和 PR 读取权限，无需新密钥。构建使用保留示例域名模拟外置开关，不访问真实图谱桶，不验证平台变量。

同组只运行一份，按 [GitHub 并发队列规则](https://docs.github.com/en/actions/reference/workflows-and-actions/workflow-syntax#concurrency) 最多排队 100 份。查看运行的 Summary 和 Artifacts，下载 Markdown 与 JSON，保留期设为 90 天，实际受仓库策略限制。P0 仍上传已生成报告。安装、构建或渲染本身失败时先查失败步骤。

使用 [Actions 缓存](https://github.com/actions/cache) 传递日期、行数和字节数。缓存可能过期或被逐出，需要可靠对比时下载前次 artifact 并用 `--previous`。不为读取历史增加其他权限。

## 负责人处置

1. 查最新 CI、分支归属、合入证据及新提交。医学和图谱类先等医学审核。
2. 按条记录保留理由、负责人和决定。逐项确认后才能手动处置。涉及数据、生产或删除还须明确范围和恢复办法。
3. 下周对照报告确认结果。需要主动提醒时另审 Issue 提醒方案，当前不会自动发送。

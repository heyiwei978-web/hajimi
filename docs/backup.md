# 异地备份与独立限流清理

异地备份将 Vercel Blob 中的后台内容和历史、值班医嘱、AI 病历案例、私人图库等数据加密后存为 GitHub Actions 构件。每周备份和手动备份都不会触发限流清理。

## 怎么运行

- `.github/workflows/blob-backup.yml` 每周六 19:17 UTC（北京时间周日 03:17）计划运行，实际启动可能延迟。负责人也可从 GitHub → Actions → Offsite data backup → Run workflow 选择最新 `main` 新建运行。
- **不要重跑拆分前的旧任务。** GitHub 的 Re-run 沿用原提交。旧版一旦成功，仍会自动执行真实清理。
- `scripts/backup-blob.mjs` 下载数据，按 `manifest.json` 复核文件大小和 SHA-256。通过后打包并用 AES-256 加密（OpenSSL，PBKDF2 迭代 60 万次），校验密文。即使下载或加密失败，也会尝试移除运行器上的临时明文。任一步失败都会阻止后续上传。
- **范围限制**　排除三类限流计数器和个人资料库的所有 PDF 原件分片（`personal-materials/chunks/`）。资料库目录、收藏、历史和文本索引仍在范围内。请独立保留 PDF 原件，单靠这份构件无法恢复 PDF。
- **只上传加密后的文件**。本仓库是公开的，登录 GitHub 的人都可能下载到构件，没有口令无法解密。

## 首次设置（站点负责人）

1. 在 Vercel 项目 Settings → Environment Variables 中找到 `BLOB_READ_WRITE_TOKEN` 的值。
2. 生成一个至少 20 个字符的单行随机口令，**离线保存**在密码管理器或纸质记录里。口令丢失后，备份就无法解密。
3. 在 GitHub 仓库 Settings → Secrets and variables → Actions → New repository secret 中添加两项：`BLOB_READ_WRITE_TOKEN`（上面的值）和 `BACKUP_PASSPHRASE`（口令）。
4. 在获准正式备份后，从最新 `main` 新建运行。确认任务成功、构件 `hajimi-blob-日期` 包含加密包和校验文件，再在仓库外的受控目录离线验证。

Vercel 的环境变量不会自动同步给 GitHub。不要把实际值贴入工单、命令行、日志或仓库。

## 失败时先看哪里

打开本次运行的 Summary 和失败步骤，保留上一次可用的构件。GitHub 的通知是否送达取决于个人 Actions 通知设置。

| 阶段 | 排查方法 |
| --- | --- |
| 配置预检 | 错误逐项列出未收到的变量名，或提示口令不足 20 个字符。核对仓库 Secrets 名称和可见范围，空白值也会失败 |
| 准备环境 | 检查代码检出、Node 和锁文件依赖安装 |
| 下载和校验 | 核对存储权限、目标数据量、分页与下载完整性。空备份、异常路径跳过和清单校验错误都会阻止上传。约定排除项不算异常 |
| 加密或临时文件移除 | 检查运行器磁盘和打包工具，勿上传明文排查 |
| 上传 | 检查构件存储配额和上传步骤。只有加密包及对应校验文件都可下载并通过离线核验，才能确认本次备份可用 |

## 下载和解密

```bash
# 从 Actions 运行页面下载构件并解压，得到 hajimi-blob-XXXX.tar.gz.enc 和 .sha256
sha256sum -c hajimi-blob-XXXX.sha256
mkdir backup
openssl enc -d -aes-256-cbc -pbkdf2 -iter 600000 -in hajimi-blob-XXXX.tar.gz.enc | tar -xzf - -C backup   # 会提示输入口令
node scripts/backup-blob.mjs --verify backup
```

`backup/files/` 下的目录结构与 Blob 中的路径一致，JSON 可以直接打开查看。

## 恢复（仅在数据丢失时由负责人手动操作）

```bash
node scripts/restore-blob.mjs backup                                    # 只校验并显示数量和时间，不写入
BLOB_READ_WRITE_TOKEN=... node scripts/restore-blob.mjs backup --apply --confirm=<manifest 里的 createdAt>
```

恢复会覆盖同名文件，备份之后新增的文件不会被删除。`--confirm` 必须填入该备份的创建时间，防止用错备份。恢复后到 `/admin` 核对内容。AI 助手不得自行运行恢复（AGENTS.md §7）。

## 局限

- 每周一次：两次备份之间的改动，要靠 Vercel Blob 自身和后台的历史版本兜底。
- 每份构件保留 90 天，所以最多能找回约 13 份。需要更长期保存的，请定期下载到本地。

## 独立清理过期限流状态

`.github/workflows/cleanup-rate-state.yml` 仅允许在 `main` 手动运行，不定时执行，也不监听备份结果。只使用存储令牌，不需要备份口令。

1. **预览**　负责人在 Actions → Rate-limit state cleanup → Run workflow 选择 `main`，保留默认值。预览会读取存储列表并统计数量，不删除文件。
2. **实际删除**　取得单独授权后新建一次运行，勾选 `apply` 并在 `confirmation` 填写 `DELETE-EXPIRED`。这一步按执行时的状态重新列举。未正确确认或重跑删除任务会失败。
3. **部分失败**　已处理的批次不会自动回滚。重新预览并核对剩余数量，不要直接重试删除。

清理范围仅限 `security/login-rate/`、`security/note-rate/` 和 `monitoring/rate/` 下符合 64 位十六进制文件名的 JSON 计数器。只处理至少 24 小时未更新的记录，单次最多 5,000 个。站点接口的存储权限不变。不要在会话中使用生产令牌运行脚本。

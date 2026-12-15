# 哈基米工作站怎样从一个样例做成常用功能

从[早期骨科样板](https://github.com/heyiwei978-web/hajimi/commit/a5bfdd6d9e650db7fac5534798b39707b943a334)到书写台 [#228](https://github.com/heyiwei978-web/hajimi/pull/228)，反复出现的判断标准是**让使用者更快完成一件真实的事，同时保住原来的资料和操作结果**。例如写文书时，终点是逐栏粘贴后能核对，打开网页只是第一步。

下表从已合并的工作中归纳做法。过去的实现用来解释取舍，当前入口和审核规则以仓库 [AGENTS.md](../AGENTS.md) 及现行专项文档为准。

## 从历史改动提炼的六种做法

| 当时遇到的问题 | 做过的调整 | 下次先验证什么 |
| --- | --- | --- |
| 资料多，用户要自己拼出一套记录 | [按病种连续阅读](https://github.com/heyiwei978-web/hajimi/commit/449fe9e0385ac89025bd59544b9acdf5fb90a7ad)，再以[完整病例](https://github.com/heyiwei978-web/hajimi/pull/30)组织结果 | 用户要找一条、读一套，还是带走某一栏？保留章节定位和单独复制 |
| 新想法容易一次铺得太大 | 书写台从[流程计划](https://github.com/heyiwei978-web/hajimi/pull/184)到[空白原型](https://github.com/heyiwei978-web/hajimi/pull/185)，再分开做[整套生成](https://github.com/heyiwei978-web/hajimi/pull/194)和[首个病种包](https://github.com/heyiwei978-web/hajimi/pull/195) | 先用一份样表跑通，再试一个例外。第二个例子出现后提取共用部分 |
| 反复输入同一信息，和实际接收栏位对不上 | 依据[空白文书调整栏位](https://github.com/heyiwei978-web/hajimi/pull/224)，再[补齐内容](https://github.com/heyiwei978-web/hajimi/pull/225)，加入[逐栏默认值](https://github.com/heyiwei978-web/hajimi/pull/226) | 记录要填几次、粘贴几次、哪些内容必须本人确认。换一例检查手写值和个体信息不会串用 |
| 各栏入口和查找方式不一致 | [全站搜索](https://github.com/heyiwei978-web/hajimi/pull/109)、[拼音首字母](https://github.com/heyiwei978-web/hajimi/pull/169)和[五项主导航](https://github.com/heyiwei978-web/hajimi/pull/172)收拢入口 | 新功能能否放入已有栏目？从首页、搜索结果和直达链接进去是否落在同一条内容上？ |
| 资料既有公开条目，也有私人收藏 | [检验资料先列审核差异](https://github.com/heyiwei978-web/hajimi/pull/104)。个人资料库先做[私有接口](https://github.com/heyiwei978-web/hajimi/pull/175)，再接[阅读器和检索](https://github.com/heyiwei978-web/hajimi/pull/176) | 分别确认谁能看、来源允许怎么用、谁审核过。私人资料不会随页面构建进入公共索引 |
| 手机看不到按钮，原有测试却通过 | [定位长选项撑宽网格](https://github.com/heyiwei978-web/hajimi/pull/207)，[去掉全局裁切并扫描可见边界](https://github.com/heyiwei978-web/hajimi/pull/210)，再[去掉固定等待](https://github.com/heyiwei978-web/hajimi/pull/213) | 先让原问题可观察。除了无横向滚动，还要确认按钮完整、能点击、能复制，返回后仍在原处 |

## 怎样交给 Codex

在含有这些文件的仓库分支中，选最贴近当前目标的一项。日常小修不必重新规划一整套栏目。

| 想完成的工作 | 可直接使用的请求 |
| --- | --- |
| [新增栏目或功能](../.agents/skills/hajimi-build-module/SKILL.md) | `$hajimi-build-module 先规划一个资料区学习清单，用两个公开条目说明入口、使用路径和验收，不修改代码。` |
| [改进已用页面](../.agents/skills/hajimi-improve-page/SKILL.md) | `$hajimi-improve-page 手机选完长选项后看不到复制键，请复现并修复，给出改前改后对照。` |
| [整理和核对医学资料](../.agents/skills/hajimi-review-content/SKILL.md) | `$hajimi-review-content 先对照分型整理教学图、图注和来源，列出一型多图及待核实项，不发布。` |

**一次改进的验收记录**可以只写五行。以手机图谱为例，以下是拟验收的情境，尚无测试结论。

1. 入口和目标　从已有分型深链接进入，看清两张相似示例的区别。
2. 原有障碍　需要来回翻找，预期可以在同一页比较。
3. 最小试验　一个病种、两个获准示例、一个缺图状态，保留原分型顺序。
4. 成功证据　记录查到目标所需的点击次数，检查缩略图、放大、对照、关闭后焦点和原链接，核对无关页面未加载图集。
5. 待决事项　分别列出图文复用范围、医学审核和是否上线。技术演示只回答操作能否走通。

## 可以借用的外部做法

| 参考项目 | 适合借用的部分 | 怎样落到本站 |
| --- | --- | --- |
| [GitHub Spec Kit](https://github.com/github/spec-kit) | 从使用目标推导验收、计划和任务 | 对跨模块需求先写一页流程，列出明确不做的事。小改动直接用复现步骤 |
| [Superpowers 的根因排查](https://github.com/obra/superpowers/blob/main/skills/systematic-debugging/SKILL.md)与[完成前验证](https://github.com/obra/superpowers/blob/main/skills/verification-before-completion/SKILL.md) | 保留原现场，验证假设后再改动 | 复用同一套合成输入，对照修改前后的用户结果 |
| [NHS 的摘要列表](https://github.com/nhsuk/nhsuk-service-manual/blob/main/app/views/design-system/components/summary-list/index.njk)与[可展开说明](https://github.com/nhsuk/nhsuk-service-manual/blob/main/app/views/design-system/components/details/index.njk) | 让用户逐项核对，把少数人需要的长解释收起 | 书写台对齐标签和值，分型页优先展示关键区别与必要提醒 |
| [Microsoft Playwright CLI](https://github.com/microsoft/playwright-cli) | 让自动化工具输出简短的操作结果，按需查看快照 | 沿用现有 Playwright 测试，平时只读失败摘要，定位时再看对应截图和事件 |
| [Lighthouse CI](https://github.com/GoogleChrome/lighthouse-ci/blob/main/docs/configuration.md) | 把性能指标和资源预算用于对比 | 先用站内已有的 `npm run perf:baseline` 比较同一条路由，稳定后再评估阈值 |

这些项目只供方法比较。本次没有引入它们的依赖或更改 CI。

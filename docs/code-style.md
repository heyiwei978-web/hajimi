# 代码规范

运行 `npm run lint`；CI 同时执行 `test/code-style.test.js` 和 `test/css-layering.test.js`。规则的权威来源如下，不再维护重复的文字清单。

| 约束 | 源码与配置 |
| --- | --- |
| 编码、缩进、换行 | `.editorconfig`、`scripts/code-style.mjs` 的 `textProblems` |
| 语法、禁止写法 | `syntaxProblems`、`forbiddenProblems` |
| HTML 拼接预算 | `htmlSinkCounts`、`config/code-budget.json`、`test/code-style.test.js` |
| 页面无障碍基线 | `pageBaselineProblems` |
| CSS 防叠加及预算 | `scripts/css-guard.mjs`、`config/css-budget.json` |

新增 DOM 优先使用 `textContent`、`createElement`、`replaceChildren`，避免扩大 XSS 风险。医学源资料、生成文件以及病历正文空格的检查例外以检查器为准，不擅自改写。确需例外时在 PR 说明理由，由审核者确认；不能为了过测试放宽规则或预算。

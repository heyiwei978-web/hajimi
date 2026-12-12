import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {textProblems, syntaxProblems, forbiddenProblems, htmlSinkCounts, countHtmlSinks, pageBaselineProblems, pageBaselineIssues} from '../scripts/code-style.mjs';

// 代码规范（docs/code-style.md，2026-11-18）。本地运行 `npm run lint` 可一次列出全部问题。
const budget = JSON.parse(fs.readFileSync(new URL('../config/code-budget.json', import.meta.url), 'utf8')).htmlSinks;

test('文本格式：UTF-8、LF 换行、末尾换行、空格缩进、无行尾空格、JSON 合法', () => {
  assert.deepEqual(textProblems(), []);
});

test('所有脚本都能通过语法检查', () => {
  assert.deepEqual(syntaxProblems(), []);
});

test('不使用被禁止的写法（eval、内联脚本和事件、禁止缩放、transition: all、页面里的 console.log 等）', () => {
  assert.deepEqual(forbiddenProblems(), []);
});

test('直接拼接 HTML 的写法只减不增', () => {
  for (const [file, n] of Object.entries(htmlSinkCounts())) {
    assert.ok(n <= (budget[file] || 0), `${file} 有 ${n} 处 innerHTML/insertAdjacentHTML，超过预算 ${budget[file] || 0}。请改用 textContent 和 DOM 方法`);
  }
});

test('检查器本身：识别 HTML 拼接写法，忽略注释和比较', () => {
  assert.equal(countHtmlSinks('a.innerHTML = x; b.innerHTML += y; c.outerHTML=z; d.insertAdjacentHTML("beforeend", s);'), 4);
  assert.equal(countHtmlSinks('// a.innerHTML = x\n/* b.innerHTML = y */ if (c.innerHTML === "") {}'), 0);
});

test('每个页面都有 lang="zh-CN"、viewport-fit=cover 和指向 <main> 的「跳到主要内容」链接', () => {
  assert.deepEqual(pageBaselineProblems(), []);
});

test('检查器本身：页面无障碍基线', () => {
  const page = (body, head = '<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">', lang = ' lang="zh-CN"') =>
    `<!doctype html>\n<html${lang}>\n<head>${head}</head>\n<body class="x">\n${body}\n</body>\n</html>\n`;
  const skip = '<a class="skip-link" href="#m">跳到主要内容</a>';
  assert.deepEqual(pageBaselineIssues(page(`${skip}\n<main id="m"></main>`)), []);
  assert.deepEqual(pageBaselineIssues(page(`<script src="/a.js"></script>\n${skip}\n<main id="m"></main>`)), [], '前面只有 <script> 时可以');
  assert.deepEqual(pageBaselineIssues(page('<a class="ws-skip" href="#m">跳到主要内容</a><main id="m" tabindex="-1"></main>')), []);
  assert.match(pageBaselineIssues(page('<main id="m"></main>'))[0], /第一个元素应是「跳到主要内容」链接/, '没有跳转链接');
  assert.match(pageBaselineIssues(page(`<header><a href="/">首页</a></header>${skip}<main id="m"></main>`))[0], /第一个元素/, '跳转链接前面还有可聚焦的内容');
  assert.match(pageBaselineIssues(page(`${skip}<main id="other"></main>`))[0], /#m 应是页面里唯一的 <main>/, '目标不存在');
  assert.match(pageBaselineIssues(page(`${skip}<div id="m"></div>`))[0], /<main>/, '目标不是 <main>');
  assert.match(pageBaselineIssues(page(`${skip}<main id="m"></main><p data-x id="m"></p>`))[0], /唯一/, '目标 id 重复');
  assert.deepEqual(pageBaselineIssues(page(`${skip}<main id="m"></main>`, '<meta name="viewport" content="width=device-width">')), ['viewport 缺少 viewport-fit=cover']);
  assert.deepEqual(pageBaselineIssues(page(`${skip}<main id="m"></main>`, undefined, '')), ['<html> 缺少 lang="zh-CN"']);
});

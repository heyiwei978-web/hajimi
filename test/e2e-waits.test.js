import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

// 浏览器测试不写固定等待：CI 慢时等不够会漏报，等多了又拖慢测试。
// 改为等具体的事情发生（waitForFunction、waitForResponse、等页面自己的 Promise），定时器用 page.clock 控制。
test('浏览器测试里没有固定等待（waitForTimeout）', () => {
  const dir = new URL('../e2e/', import.meta.url);
  for (const file of fs.readdirSync(dir).filter(name => /\.[cm]?js$/.test(name))) {
    const source = fs.readFileSync(new URL(file, dir), 'utf8');
    assert.doesNotMatch(source, /\.waitForTimeout\(/, file + ' 里有固定等待，请改为等具体事件或用 page.clock');
  }
});

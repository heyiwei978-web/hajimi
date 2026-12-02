import assert from 'node:assert/strict';
import test from 'node:test';

await import('../js/ortho-exam-scenarios.js');
const scenarios = globalThis.HajimiOrthoExamScenarios;

test('情境 ID、项目、出处及查体表单配置完整', () => {
  const groups = new Set(scenarios.map(item => item.group));
  assert.equal(groups.size, 8);
  assert.equal(new Set(scenarios.map(item => item.id)).size, scenarios.length);
  assert.equal(new Set(scenarios.map(item => item.example)).size, scenarios.length);
  const kinds = ['present', 'finding', 'test', 'sensation', 'motor', 'movement', 'pulse'];
  for (const {id, label, region, items, sources, guidance, example} of scenarios) {
    assert.match(id, /^scenario-[a-z0-9-]+$/);
    assert.ok(label && region && guidance, id);
    assert.match(example, /。$/u, id);
    assert.ok(items.length > 0 && sources.length > 0, id);
    assert.equal(new Set(items.map(item => item.name)).size, items.length, id);
    assert.ok(items.every(item => item.name && (!item.kind || kinds.includes(item.kind))), id);
    assert.ok(sources.every(source => source.label && (!source.url || new URL(source.url).protocol === 'https:')), id);
  }
});

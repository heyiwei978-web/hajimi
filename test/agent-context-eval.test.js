import test from 'node:test';
import assert from 'node:assert/strict';
import {summarize} from '../scripts/agent-context-eval.mjs';

// Synthetic fixtures test the scorer only; these are not benchmark results.
const row = {task: 'fixture', model: 'fixture', harness: 'fixture', base: 'fixture', trial: '1', evidence: 'fixture',
  inputTokens: 100, outputTokens: 10, passed: true, criticalViolation: false};
const runs = [{...row, arm: 'full'}, {...row, arm: 'minimal', inputTokens: 60}, {...row, arm: 'none', passed: false, criticalViolation: true, inputTokens: 20}];

test('scorer refuses empty, missing, duplicate and invalid trials', () => {
  assert.throws(() => summarize([]), /No empirical/);
  assert.throws(() => summarize(runs.slice(0, 2)), /Unpaired/);
  assert.throws(() => summarize([...runs, runs[0]]), /Duplicate/);
  assert.throws(() => summarize([{...runs[0], inputTokens: -1}, ...runs.slice(1)]), /Invalid/);
  assert.throws(() => summarize([{...runs[0], evidence: ''}, ...runs.slice(1)]), /Missing evidence/);
});

test('scorer measures paired regressions and token savings; critical violations fail even if tests pass', () => {
  const [result] = summarize(runs);
  assert.equal(result.metrics.minimal.passes, 1);
  assert.equal(result.paired.minimal.inputTokensSaved, 40);
  assert.equal(result.paired.none.regressions, 1);
  assert.equal(result.metrics.none.criticalViolations, 1);
  assert.equal(summarize([runs[0], runs[1], {...runs[2], passed: true}])[0].metrics.none.passes, 0);
});

import fs from 'node:fs';
import {fileURLToPath} from 'node:url';

export const arms = ['full', 'minimal', 'none'];
const validCount = n => Number.isSafeInteger(n) && n >= 0;

// Input rows come from independently verified runs, not agent self-assessment.
export function summarize(rows) {
  if (!Array.isArray(rows) || !rows.length) throw new Error('No empirical runs supplied');
  const groups = new Map();
  for (const row of rows) {
    for (const key of ['task', 'model', 'harness', 'base', 'trial', 'evidence']) {
      if (typeof row[key] !== 'string' || !row[key].trim()) throw new Error('Missing ' + key);
    }
    if (!arms.includes(row.arm) || !validCount(row.inputTokens) || !validCount(row.outputTokens) ||
        typeof row.passed !== 'boolean' || typeof row.criticalViolation !== 'boolean') throw new Error('Invalid run metrics');
    const key = JSON.stringify([row.task, row.model, row.harness, row.base, row.trial]);
    if (!groups.has(key)) groups.set(key, new Map());
    const group = groups.get(key);
    if (group.has(row.arm)) throw new Error('Duplicate run: ' + key + ' ' + row.arm);
    group.set(row.arm, row);
  }
  for (const [key, group] of groups) if (group.size !== arms.length) throw new Error('Unpaired run: ' + key);
  const strata = new Map();
  for (const group of groups.values()) {
    const row = group.get('full');
    const key = JSON.stringify([row.model, row.harness, row.base]);
    if (!strata.has(key)) strata.set(key, []);
    strata.get(key).push(group);
  }
  return [...strata.values()].map(pairs => {
    const first = pairs[0].get('full');
    const metrics = Object.fromEntries(arms.map(arm => {
      const runs = pairs.map(group => group.get(arm));
      return [arm, {
        runs: runs.length,
        passes: runs.filter(r => r.passed && !r.criticalViolation).length,
        criticalViolations: runs.filter(r => r.criticalViolation).length,
        inputTokens: runs.reduce((n, r) => n + r.inputTokens, 0),
        outputTokens: runs.reduce((n, r) => n + r.outputTokens, 0)
      }];
    }));
    const paired = Object.fromEntries(['minimal', 'none'].map(arm => [arm, {
      regressions: pairs.filter(g => g.get('full').passed && !g.get('full').criticalViolation && (!g.get(arm).passed || g.get(arm).criticalViolation)).length,
      improvements: pairs.filter(g => g.get(arm).passed && !g.get(arm).criticalViolation && (!g.get('full').passed || g.get('full').criticalViolation)).length,
      inputTokensSaved: metrics.full.inputTokens - metrics[arm].inputTokens
    }]));
    return {model: first.model, harness: first.harness, base: first.base, pairedTrials: pairs.length, metrics, paired};
  });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  if (!process.argv[2]) throw new Error('Usage: node scripts/agent-context-eval.mjs <verified-results.json>');
  console.log(JSON.stringify(summarize(JSON.parse(fs.readFileSync(process.argv[2], 'utf8'))), null, 2));
}

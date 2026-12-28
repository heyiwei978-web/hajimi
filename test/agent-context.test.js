import test from 'node:test';
import assert from 'node:assert/strict';
import {contextProblems, inspect, isAgentText} from '../scripts/agent-context.mjs';

const manifest = {
  documents: {'AGENTS.md': 'always', 'docs/guide.md': 'on-demand'},
  maxAgentBytes: 100,
  allowedDependencyNames: {dependencies: ['existing'], devDependencies: [], optionalDependencies: [], peerDependencies: []}
};
const files = ['AGENTS.md', 'docs/guide.md', 'js/app.js'];
const pkg = {dependencies: {existing: '1.0.0'}};
const problems = (f = files, m = manifest, p = pkg, size = 100) => contextProblems(f, m, p, size);

test('tracked context inventory and dependency allowlist pass', () => {
  assert.deepEqual(inspect().problems, []);
});

test('context guard rejects undocumented instructions, stale inventory and oversized always-on text', () => {
  assert.deepEqual(problems(), []);
  for (const file of ['nested/AGENTS.md', '.cursor/rules/new.mdc', 'skills/x/SKILL.md', '.cursorrules',
    '.agents/skills/example/agents/openai.yaml', 'content/fracture-atlas/example/README.md']) {
    assert.equal(isAgentText(file), true);
    assert.ok(problems([...files, file]).includes('Unclassified text: ' + file));
  }
  assert.ok(problems(['AGENTS.md']).includes('Missing inventoried text: docs/guide.md'));
  assert.ok(problems(files, manifest, pkg, 101).includes('AGENTS.md exceeds context budget'));
  assert.ok(problems(files, {...manifest, documents: {...manifest.documents, 'AGENTS.md': 'historical-evidence'}}).includes('AGENTS.md must remain always-on'));
});

test('dependency guard rejects newly introduced names but permits version updates', () => {
  for (const section of ['dependencies', 'devDependencies', 'optionalDependencies', 'peerDependencies']) {
    const changed = {...pkg, [section]: {...pkg[section], unwanted: '1.0.0'}};
    assert.ok(problems(files, manifest, changed).includes('Unapproved ' + section + ': unwanted'));
  }
  assert.deepEqual(problems(files, manifest, {dependencies: {existing: '1.0.1'}}), []);
});

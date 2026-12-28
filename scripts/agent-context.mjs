import fs from 'node:fs';
import path from 'node:path';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';

const ROOT = fileURLToPath(new URL('../', import.meta.url));
export const policy = JSON.parse(fs.readFileSync(new URL('../config/agent-context.json', import.meta.url), 'utf8'));
const kinds = new Set(['always', 'on-demand', 'design-history', 'historical-evidence', 'license', 'review-template']);
export const isAgentText = file => /(?:\.mdx?$|\.mdc$|(?:^|\/)\.cursorrules$|(?:^|\/)(?:skills|\.agents|\.cursor\/rules)\/.*\.(?:txt|yaml|yml)$)/i.test(file);

export function contextProblems(files, manifest, pkg, agentBytes) {
  const out = [];
  const actual = new Set(files.filter(isAgentText));
  for (const file of actual) if (!Object.hasOwn(manifest.documents, file)) out.push('Unclassified text: ' + file);
  for (const [file, kind] of Object.entries(manifest.documents)) {
    if (!actual.has(file)) out.push('Missing inventoried text: ' + file);
    if (!kinds.has(kind)) out.push('Unknown document class: ' + file);
  }
  if (manifest.documents['AGENTS.md'] !== 'always') out.push('AGENTS.md must remain always-on');
  if (!Number.isSafeInteger(manifest.maxAgentBytes) || manifest.maxAgentBytes <= 0 || agentBytes > manifest.maxAgentBytes) out.push('AGENTS.md exceeds context budget');
  for (const section of ['dependencies', 'devDependencies', 'optionalDependencies', 'peerDependencies']) {
    const allowed = manifest.allowedDependencyNames[section] || [];
    for (const name of Object.keys(pkg[section] || {})) if (!allowed.includes(name)) out.push('Unapproved ' + section + ': ' + name);
  }
  return out;
}

export function inspect(root = ROOT) {
  const files = execFileSync('git', ['ls-files', '-z'], {cwd: root, encoding: 'utf8'}).split('\0').filter(Boolean);
  const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
  const bytes = file => fs.statSync(path.join(root, file)).size;
  const agentBytes = bytes('AGENTS.md');
  const problems = contextProblems(files, policy, pkg, agentBytes);
  const inventory = files.filter(isAgentText).map(file => ({file, kind: policy.documents[file] || 'unclassified', bytes: bytes(file)}));
  return {baselineAgentBytes: policy.baselineAgentBytes, agentBytes, savedBytes: policy.baselineAgentBytes - agentBytes, inventory, problems};
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const report = inspect();
  console.log(JSON.stringify(report, null, 2));
  process.exitCode = report.problems.length ? 1 : 0;
}

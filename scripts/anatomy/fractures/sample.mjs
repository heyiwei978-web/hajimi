// Stream sampled Three.js poses to the local CGAL process. No browser or GL.
import {execFileSync, spawn} from 'node:child_process';
import {existsSync, readFileSync, readdirSync, writeFileSync} from 'node:fs';
import {basename, dirname, join, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {parseArgs} from 'node:util';
import {Readable} from 'node:stream';
import {pipeline} from 'node:stream/promises';
import {hash, loadSources, localImport, poseHash, sourceHash} from './sources.mjs';
import {collector, schedule} from './collector.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const read = path => JSON.parse(readFileSync(path, 'utf8').replace(/^\uFEFF/, ''));
const usage = [
  'node sample.mjs --id fx-femoral-neck-cannulated-screw --output result.json',
  '  [--repo PATH] [--board PATH] [--python PATH] [--hz 24] [--shots 1-4,6] [--times 1.5,3.1]',
  '  [--rules known.json] [--rules review.json] [--summary short.json] [--all-faces]',
  '  [--inventory | --emit | --sources] [--synthetic]',
  'Shot numbers start at 1. Times and rule windows are absolute seconds.',
  'By default poses go directly from Node to Python. No large capture file is created.',
].join('\n');

function rulesFor(raw, inventory, plan) {
  const rules = [], skippedRules = [];
  for (const [i, r] of raw.entries()) {
    const owners = inventory.owners;
    if (!owners.includes(r.a) || !owners.includes(r.b)) {
      if (plan.complete) throw Error('Unknown/inactive owner in rule ' + i + ': ' + r.a + ' / ' + r.b);
      skippedRules.push({index: i, a: r.a, b: r.b, reason: 'Owner outside sampled shots'});
      continue;
    }
    const covered = plan.frames[0].t <= r.start && plan.frames.at(-1).t >= r.end &&
      !plan.frames.some((f, j, arr) => j > 0 && f.shot > arr[j - 1].shot + 1 &&
        r.start < f.t && r.end > arr[j - 1].t);
    if (!plan.complete && r.required && !covered) {
      skippedRules.push({index: i, a: r.a, b: r.b, reason: 'Required window only partly sampled or outside selection'});
      rules.push({...r, required: false});
    } else rules.push(r);
  }
  return {rules, skippedRules};
}

async function send(source, python, options) {
  const args = ['-I', '-B', '-X', 'utf8', join(here, 'dynamic.py'), '-'];
  if (options.output) args.push('--output', resolve(options.output));
  if (options.summary) args.push('--summary', resolve(options.summary));
  if (options['all-faces']) args.push('--all-faces');
  const child = spawn(python, args, {windowsHide: true, stdio: ['pipe', 'inherit', 'inherit']});
  const close = new Promise((resolve, reject) => {
    child.on('error', reject);
    child.on('close', (code, signal) => resolve(signal ? 2 : code ?? 2));
  });
  const results = await Promise.allSettled([pipeline(Readable.from(source, {objectMode: false}), child.stdin), close]);
  for (const item of results) if (item.status === 'rejected') throw item.reason;
  return results[1].value;
}

async function run() {
  const options = Object.fromEntries(
    ['repo', 'python', 'id', 'board', 'hz', 'shots', 'times', 'rules', 'output', 'summary'].map(k => [k, {type: 'string'}]));
  options.rules.multiple = true;
  for (const k of ['synthetic', 'all-faces', 'inventory', 'emit', 'sources', 'help']) {
    options[k] = {type: 'boolean'};
  }
  const {values: args} = parseArgs({options});
  if (args.help) { console.log(usage); return 0; }
  if (args.output && args.summary && resolve(args.output) === resolve(args.summary)) {
    throw Error('Summary and detailed report require different files');
  }
  for (const file of [args.output, args.summary]) {
    if (file && existsSync(file)) throw Error('Refusing to overwrite ' + file);
    if (file && !existsSync(dirname(resolve(file)))) throw Error('Missing report directory for ' + file);
  }
  if (Number(!!args.inventory) + Number(!!args.emit) + Number(!!args.sources) > 1
      || (args.emit && args.output) || ((args.emit || args.inventory || args.sources) && args.summary)) {
    throw Error('Incompatible output modes');
  }
  const save = value => {
    const text = JSON.stringify(value, null, 2);
    if (args.output) writeFileSync(args.output, text + '\n', {flag: 'wx'});
    else console.log(text);
    return 0;
  };
  const repo = resolve(args.repo || join(here, '../../..'));
  const python = args.python || 'python';
  const T = await localImport(repo, 'node_modules/three/build/three.module.js');
  const hz = Number(args.hz || 24);
  const id = args.synthetic ? 'synthetic' : args.id || (args.board && basename(args.board, '.json'));
  if (args.sources) return save((await loadSources(repo)).log);
  if (!id || !/^[a-z][a-z0-9-]*$/.test(id)) throw Error(usage);
  let board, rig, revision = 'fixture', defaults = [];
  const metadata = {node: process.version, three: T.REVISION, policyFiles: []};
  if (args.synthetic) {
    const {fixture} = await import('./sample-fixture.mjs');
    ({board, rig, rules: defaults} = fixture(T));
  } else {
    const candidates = ['fractures', 'procedures'].map(d => join(repo, 'content/anatomy', d, id + '.json'));
    const path = args.board ? resolve(args.board) : candidates.find(existsSync);
    if (!path) throw Error('Missing fracture storyboard: ' + id);
    board = read(path);
    if (board.id !== id) throw Error('Storyboard ID does not match ' + id);
    metadata.boardSha256 = hash(readFileSync(path));
    metadata.poseSha256 = poseHash(board);
    const dir = join(repo, 'js');
    metadata.sourcesSha256 = Object.fromEntries(readdirSync(dir)
      .filter(x => /^anatomy-.*\.mjs$/.test(x)).sort().map(x => [x, sourceHash(join(dir, x))]));
    metadata.rigSha256 = metadata.sourcesSha256['anatomy-fracture-rig.mjs'];
    if (!metadata.rigSha256) throw Error('Missing js/anatomy-fracture-rig.mjs');
    const {fractureRig} = await localImport(repo, 'js/anatomy-fracture-rig.mjs');
    const {sources, log} = await loadSources(repo);
    metadata.sourceMeshes = log;
    rig = fractureRig(board, sources);
    try {
      revision = execFileSync('git', ['-C', repo, 'rev-parse', 'HEAD'], {encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore']}).trim();
    } catch {
      revision = 'local-files';
    }
  }
  const allRules = [...defaults];
  const times = args.times ? args.times.split(',').map(Number) : [];
  const current = {...metadata.sourcesSha256, boardSha256: metadata.boardSha256,
    poseSha256: metadata.poseSha256, overlaySha256: metadata.sourceMeshes?.overlaySha256};
  for (const file of args.rules || []) {
    const overlay = read(file);
    const extra = Array.isArray(overlay) ? overlay : overlay.rules;
    if (!Array.isArray(extra)) throw Error('Rules must be an array or a {rules:[...]} object');
    const changed = [];
    for (const [key, digest] of Object.entries(overlay.source ?? {})) {
      if (digest === current[key]) continue;
      if (!key.endsWith('.mjs')) throw Error('Contact rules are for different inputs: ' + key);
      changed.push(key);
    }
    if (changed.length) console.error('Review changed geometry code: ' + changed.join(', '));
    metadata.policyFiles.push({name: basename(file), sha256: hash(readFileSync(file)),
      count: extra.length, changed});
    allRules.push(...extra);
    times.push(...(overlay.times ?? []));
  }
  const duration = board.shots.reduce((s, shot) => s + shot.seconds, 0);
  for (const r of allRules) for (const t of [r.start, r.end]) if (t > 0 && t < duration) times.push(t);
  const plan = schedule(board.shots, hz, args.shots, times);
  const capture = collector(T, rig, board, plan);
  const inventory = capture.inventory();
  const {rules, skippedRules} = rulesFor(allRules, inventory, plan);
  Object.assign(metadata, {complete: plan.complete, requestedHz: hz, selected: inventory.selected,
    skipped: inventory.skipped, skippedRules, notes: inventory.notes, warnings: inventory.warnings,
    contactHints: Object.fromEntries(Object.entries(inventory.active)
      .filter(([, row]) => row.hints).map(([id, row]) => [id, row.hints]))});
  if (args.inventory) return save({animation: id, sourceRevision: revision, metadata, ...inventory});
  console.error(JSON.stringify({animation: id, frames: plan.frames.length, hz, owners: inventory.ownerCount,
    components: Object.keys(capture.objects).length, skipped: Object.keys(inventory.skipped).length,
    selected: plan.selected, warnings: inventory.warnings.length}));
  function* lines() {
    const header = {format: 'fx-mesh-v1', animation: id, sourceRevision: revision, metadata,
      meshes: capture.meshes, objects: capture.objects, rules};
    if (plan.complete) Object.assign(header, {duration: plan.duration, hz, shots: board.shots.length});
    yield JSON.stringify(header) + '\n';
    let count = 0;
    for (const frame of capture.replay()) {
      yield JSON.stringify(frame) + '\n';
      if (++count % 250 === 0) console.error('Samples streamed ' + count + ' / ' + plan.frames.length);
    }
  }
  if (args.emit) {
    await pipeline(Readable.from(lines(), {objectMode: false}), process.stdout);
    return 0;
  }
  return send(lines(), python, args);
}

run().then(code => {process.exitCode = code;}).catch(err => {
  console.error(err.stack || String(err));
  process.exitCode = 2;
});

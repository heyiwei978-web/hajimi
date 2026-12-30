// Build a new offline kit. Never replace an existing kit or a web/R2 asset.
import {createHash} from 'node:crypto';
import {existsSync, mkdirSync, readFileSync, writeFileSync} from 'node:fs';
import {dirname, isAbsolute, join, relative, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {gunzipSync} from 'node:zlib';
import {reviewServer} from './atlas_review_server.mjs';

const file = fileURLToPath(import.meta.url);
const code = dirname(file);
const hash = data => createHash('sha256').update(data).digest('hex');
const read = (...path) => readFileSync(join(...path));
const json = (...path) => JSON.parse(read(...path).toString('utf8'));
const put = (path, bytes) => writeFileSync(path, bytes, {flag:'wx'});
function under(dir, path) {
  const d = relative(resolve(dir), resolve(path));
  return !isAbsolute(d) && !d.startsWith('..');
}
function one(routes, prefix) {
  const matches = routes.filter(path => path.startsWith('/assets/anatomy-' + prefix + '-'));
  if (matches.length !== 1) throw new Error('Unexpected base asset set ' + prefix);
  return matches[0];
}

export function validateObject(folder, entry) {
  if (!/^[0-9a-f]{64}\.glb\.gz$/.test(entry.asset) || entry.asset !== entry.gzipSha256 + '.glb.gz'
      || entry.review !== 'pending') throw new Error('Unrecognised inspection asset');
  const bytes = read(folder, 'objects', entry.asset);
  if (entry.gzipBytes !== bytes.length || hash(bytes) !== entry.gzipSha256) throw new Error('Gzip mismatch');
  const glb = gunzipSync(bytes, {maxOutputLength: 32000000});
  if (entry.glbBytes !== glb.length || hash(glb) !== entry.glbSha256 || glb.toString('ascii',0,4) !== 'glTF'
      || glb.readUInt32LE(4) !== 2 || glb.readUInt32LE(8) !== glb.length) throw new Error('GLB mismatch');
  const header = JSON.parse(glb.toString('utf8',20,20+glb.readUInt32LE(12)));
  const names = new Set(header.nodes.map(n => n.name));
  const ids = entry.objects?.map(o => o.id) ?? [entry.node];
  if (names.size !== ids.length || header.nodes.length !== ids.length || ids.some(id => !names.has(id))
      || header.buffers.some(b => b.uri) || header.images?.length) throw new Error('Node or resource mismatch');
  return bytes;
}

export function validateMeasurement(p) {
  const verify = (pts, distance) => {
    if (!Number.isFinite(distance) || distance < 0 || !Array.isArray(pts) ||
        pts.length !== (distance === 0 ? 1 : 2) ||
        pts.some(q=>!Array.isArray(q) || q.length !== 3 || !q.every(Number.isFinite))) {
      throw new Error('Invalid point count or coordinates');
    }
    if (distance && Math.abs(Math.hypot(...pts[0].map((v,i)=>v-pts[1][i]))-distance) > .000003) {
      throw new Error('Distance mismatch');
    }
  };
  if (!Number.isSafeInteger(p.hits) || p.hits < 0 || (p.hits > 0) !== (p.distance === 0)
      || p.review !== 'pending' || p.a === p.b) throw new Error('Invalid review measurement');
  verify(p.points,p.distance);
  if (p.beforePoints) verify(p.beforePoints,p.baseline);
  if (p.beforePoint) verify([p.beforePoint],0);
}

export function validateNeighbours(ref) {
  const gaps = ref.edges.filter(e=>!e.hits);
  const rows = ref.network.neighbours;
  const index = new Map(ref.models.map(m=>[m.id,m]));
  const displays = (id,k)=>index.get(id)?.objects.some(o=>o.id===k && !o.isolated);
  if (!Array.isArray(rows) || gaps.length !== rows.length) throw new Error('Incomplete gap review');
  for (const [i,r] of rows.entries()) {
    const g = gaps[i], keys = ref.network.groups[r.cohort] || [];
    if (r.a!==g.a || r.b!==g.b || r.distance!==g.distance || r.review!=='pending' ||
        ![r.a,r.b].every(id=>keys.includes(id)) ||
        !displays(g.a,r.first) || !displays(g.b,r.last)) throw new Error('Gap endpoints mixed');
    const layer = index.get(g.a).layer;
    const matches = new Set();
    for (const m of r.shared) {
      if (!keys.includes(m.id) || !r.candidates.includes(m.id) || [g.a,g.b].includes(m.id)
          || !displays(m.id,m.node) || matches.has(m.node) || layer==='bone'
          || index.get(g.b).layer!==layer || index.get(m.id).layer!==layer
          || m.contacts.length!==2) throw new Error('Invalid adjacent component');
      matches.add(m.node);
      for (const [j,c] of m.contacts.entries()) {
        const node = j===0 ? r.first : r.last;
        if (c.node!==node) throw new Error('Invalid adjacent endpoint');
        validateMeasurement({a:node,b:m.node,hits:c.hits,distance:0,points:[c.point],review:r.review});
      }
    }
  }
}

export function validateIntervals(ref) {
  const expected = new Map();
  const nodes = new Map();
  for (const m of ref.models) {
    if (m.mode==='uncertain' || m.layer==='bone') continue;
    const parts = m.objects.filter(o=>!o.isolated);
    for (const [i,o] of parts.entries()) {
      nodes.set(o.id,m);
      for (const p of parts.slice(i+1)) expected.set(o.id+'|'+p.id,m);
    }
  }
  const rows = ref.network.intervals;
  if (!Array.isArray(rows) || rows.length!==expected.size) throw new Error('Incomplete intra-file check');
  const touches = new Set(ref.network.pairs.filter(p=>p.hits && p.category==='管-管')
    .map(p=>p.cohort+'|'+[p.a,p.b].sort().join('|')));
  for (const r of rows) {
    const key = r.a+'|'+r.b, m = expected.get(key);
    if (!m || r.parent!==m.id || r.collection!==/^set of /i.test(m.en) ||
        !Array.isArray(r.adjacent) || (r.collection && r.adjacent.length) || !r.note) {
      throw new Error('Invalid intra-file pair');
    }
    expected.delete(key);
    validateMeasurement(r);
    const seen = new Set();
    for (const h of r.adjacent) {
      const f = nodes.get(h.node), mark = h.endpoint+'|'+h.node;
      if (!f || f.layer!==m.layer || f.id===m.id || f.id!==h.owner ||
          ![r.a,r.b].includes(h.endpoint) || seen.has(mark) ||
          !touches.has(m.mode+'|'+[m.id,f.id].sort().join('|'))) throw new Error('Invalid intra-file neighbour');
      validateMeasurement({a:h.endpoint,b:h.node,hits:h.hits,distance:0,points:[h.point],review:r.review});
      seen.add(mark);
    }
  }
}

export function validateSides(ref) {
  const rows = ref.network.sides;
  const labels = new Map();
  const all = new Map();
  for (const m of ref.models) {
    const match = /\b(left|right)\b/i.exec(m.en);
    for (const o of m.objects) {
      all.set(o.id,{m,o});
      if (!match) continue;
      const a = o.bounds[0][0], b = o.bounds[1][0], left = match[1].toLowerCase()==='left';
      const projection = (left ? b<0 : a>0) ? 'opposite' : (left ? a<0 : b>0) ? 'crossing' : 'consistent';
      labels.set(o.id,{m,o,a,b,projection});
    }
  }
  if (!Array.isArray(rows) || rows.length!==labels.size) throw new Error('Incomplete side survey');
  for (const r of rows) {
    const result = labels.get(r.node);
    if (!result || result.m.id!==r.parent || r.review!=='pending' || result.o.isolated!==r.isolated ||
        result.a!==r.minX || result.b!==r.maxX || result.projection!==r.projection) throw new Error('Invalid side survey');
    labels.delete(r.node);
    if (r.projection!=='opposite') continue;
    if (!r.isolated || !result.m.note || !r.sameFile?.length || !Array.isArray(r.otherFiles)) {
      throw new Error('Opposite-side component in default view');
    }
    const checked = new Set();
    for (const group of ['sameFile','otherFiles']) for (const x of r[group]) {
      validateMeasurement(x);
      const peer = all.get(x.b);
      if (x.a!==r.node || checked.has(x.b) || !peer || peer.o.isolated || peer.m.layer!==result.m.layer ||
          (group==='sameFile')!==(peer.m.id===result.m.id) || (group==='otherFiles' &&
          (!x.hits || !ref.network.groups[result.m.mode].includes(peer.m.id)))) throw new Error('Invalid side comparison');
      checked.add(x.b);
    }
  }
}

function validateReference(ref) {
  validateSides(ref);
  validateIntervals(ref);
  validateNeighbours(ref);
  const groups = Object.values(ref.network.groups);
  const objects = new Set(), ids = new Set();
  for (const m of ref.models) {
    if (!/^BP43-FJ\d+M?$/.test(m.id) || !m.zh || !m.en || ids.has(m.id)
        || !m.objects.some(o=>!o.isolated) || m.objects.some(o=>!o.id.startsWith(m.id+'-') || objects.has(o.id))
        || new Set(m.objects.map(o=>o.id)).size !== m.objects.length
        || !['primary','comparison','uncertain'].includes(m.mode)
        || (m.mode === 'uncertain') === groups.some(g=>g.includes(m.id))) throw new Error('Invalid reference metadata');
    ids.add(m.id);
    for (const o of m.objects) objects.add(o.id);
  }
  for (const row of [...ref.edges,...ref.network.pairs]) {
    validateMeasurement(row);
    if (!ids.has(row.a) || !ids.has(row.b) ||
        !groups.some(g=>g.includes(row.a) && g.includes(row.b))) throw new Error('Reference variants mixed');
  }
}

export function validateResults(trial, report, anchors) {
  const changed = new Set(trial.models.map(m=>m.id));
  const expected = new Set(trial.actions.flatMap(a=>a.changed));
  if (trial.review !== 'pending' || changed.size !== trial.models.length ||
      expected.size !== changed.size || [...changed].some(id=>!expected.has(id))) {
    throw new Error('Trial action mismatch');
  }
  const fixes = report.pairs.filter(pair=>!pair.hits);
  const repairs = report.repairs;
  if (fixes.length !== repairs.length || repairs.some((p,i)=>{
    const match = fixes[i];
    return !changed.has(p.subject) || !p.beforePoint || p.hits !== 0 ||
      p.a !== match.a || p.b !== match.b || p.distance !== match.distance ||
      p.baseline !== match.baseline || JSON.stringify(p.points) !== JSON.stringify(match.points);
  })) throw new Error('Repair evidence mismatch');
  for (const p of [...anchors.nearby,...anchors.targets]) {
    if (p.baseline !== p.distance && !p.beforePoints) throw new Error('Missing previous measurement');
  }
}

export function validateScenes(ref, scenes) {
  const modes = new Map(ref.models.map(row => [row.id, row.mode]));
  const used = new Set(), labels = new Set();
  for (const row of scenes) {
    if (!/^[a-z0-9-]+$/.test(row.id) || !row.zh || !row.note || labels.has(row.id)) throw new Error('Invalid scene ID');
    labels.add(row.id);
    for (const [group, ids] of [['primary',row.parts],['comparison',row.other]]) {
      if (!ids && group === 'comparison') continue;
      if (!ids?.length || new Set(ids).size !== ids.length) throw new Error('Duplicate or empty scene');
      for (const id of ids) {
        const bone = ref.models.find(p => p.id === id)?.layer === 'bone';
        if (modes.get(id) === 'uncertain' || !ref.network.groups[group].includes(id) && !(group === 'comparison' && bone)) {
          throw new Error('Unapproved mixed segment ' + id);
        }
        used.add(id);
      }
    }
  }
  for (const [id, mode] of modes) if (!used.has(id) && mode !== 'uncertain') throw new Error('Unused segment ' + id);
}

export function build(base, trials, study, evidence, selection, dest) {
  if (existsSync(dest) || [base,trials,study,evidence,selection,resolve(code,'../..')].some(d => under(d,dest))) {
    throw new Error('Specify a new, separate output directory');
  }
  const old = json(base,'review.json');
  // Checks the old route allowlist, all bytes, the content index and bundle.
  reviewServer(base);
  const routes = Object.keys(old.files);
  const catalog = one(routes,'body-catalog'), viewer = one(routes,'viewer');
  const body = json(base,'site',catalog.slice(1));
  const indexed = new Map(body.parts.map(p => [p.id, p]));
  const bundle = read(base,old.bundle);
  const members = new Map(JSON.parse(bundle.toString('utf8',8,8+bundle.readUInt32LE(4))));
  if (body.parts.length !== indexed.size || body.packs.length !== 368 || members.size !== body.packs.length
      || body.packs.some(p => members.get(p.sha256) !== p.bytes)) throw new Error('Unexpected protected asset index');
  const ref = json(study,'segments.json'), scenes = json(selection,'scenes.json');
  validateReference(ref);
  validateScenes(ref, scenes);
  const variants = [], extra = new Map();
  for (const target of ['4.0', '3.0']) {
    const trial = json(trials,'candidates-' + target + '.json');
    const report = json(evidence,'report-' + target + '.json');
    const anchors = json(evidence,'anchors-' + target + '.json');
    if (trial.manifest !== json(selection,'candidates.json').manifests[target]) throw new Error('Manifest mismatch');
    for (const m of trial.models) {
      if (indexed.get(m.id)?.zh !== m.zh || m.node !== 'TRY-' + m.id) throw new Error('Unmapped adjustment');
      extra.set('/inspection/' + m.asset,validateObject(trials,m));
    }
    validateResults(trial, report, anchors);
    for (const row of [...report.pairs,...report.repairs,...anchors.nearby,...anchors.targets,...(anchors.routes ?? []),...(anchors.tendons ?? [])]) {
      validateMeasurement(row);
      if (![row.a,row.b].every(id => indexed.has(id) && id.startsWith('BP3-') === (target === '3.0'))
          || row.review !== 'pending') throw new Error('Unrecognised evidence pair');
    }
    variants.push({target,trial,report,anchors});
  }
  for (const m of ref.models) extra.set('/inspection/' + m.asset,validateObject(study,m));
  const index = {version:1, catalog, viewer, scenes, ref, variants};
  extra.set('/inspection.json',Buffer.from(JSON.stringify(index)));
  for (const ext of ['html','css','js']) {
    extra.set('/inspection.' + ext,read(code,'atlas_inspect.' + (ext === 'js' ? 'mjs' : ext)));
  }
  mkdirSync(dest,{recursive:true});
  mkdirSync(join(dest,'site','assets'),{recursive:true});
  mkdirSync(join(dest,'site','inspection'));
  mkdirSync(join(dest,'site','anatomy'));
  const cfg = {...old,files:{...old.files}};
  for (const key of routes) {
    const data = read(base,'site',key.slice(1));
    if (hash(data) !== old.files[key]) throw new Error('Protected resource changed');
    put(join(dest,'site',key.slice(1)),data);
  }
  for (const [key,bytes] of extra) {
    put(join(dest,'site',key.slice(1)),bytes);
    cfg.files[key] = hash(bytes);
  }
  put(join(dest,cfg.bundle),bundle);
  put(join(dest,'review.json'),JSON.stringify(cfg,null,2) + '\n');
  put(join(dest,'review.mjs'),read(code,'atlas_review_server.mjs'));
  for (const f of ['打开全身图谱.cmd','打开医学复核清单.cmd','使用说明.txt']) put(join(dest,f),read(base,f));
  put(join(dest,'打开本轮复核.cmd'),'@echo off\r\nsetlocal\r\ncd /d "%~dp0"\r\nnode.exe "%~dp0review.mjs" --inspect --open\r\nif errorlevel 1 pause\r\n');
  put(join(dest,'本轮复核说明.txt'),'\ufeff' + [
    '解剖图谱 · 本机复核包', '',
    '解压到新目录。Windows 下双击“打开本轮复核.cmd”。使用已安装的 Node.js 22 或 24，不需要联网。',
    '其他系统可在本目录运行 node review.mjs --inspect ，用支持 WebGL 2 的浏览器打开终端显示的本机地址。',
    '关闭终端即可停止服务。访问文献链接时才需要网络。',
    '“打开全身图谱”和“打开医学复核清单”保留上一版内容。以下试验面仅用于几何复核，所有医学结论待审核。',
    '4.0 与 3.0 的对照只在各自的版本内进行。4.3 为独立参考，不能与旧版拼接，也没有填补未知路径。',
    '圆点和虚线标记实测表面位置与距离，不能作为肌腱止点、血管通畅或神经连续的依据。',
    '', variants[0].trial.credit, variants[0].trial.license,
    '4.0 和 3.0 的改动包括变换坐标、索引、局部展示面分离和源面恢复。原包与试验分包分开保留。',
    ref.credit, ref.licenseUrl, ref.source + '/tree/' + ref.commit, ref.changes,
    '4.3 各文件的名称、署名、版本、独立分量及文件摘要见 site/inspection.json 中的 ref.models。'
  ].join('\r\n') + '\r\n');
  reviewServer(dest);
  console.log('Verified',members.size,'original packs,',extra.size-4,'optional assets,',extra.get('/inspection.json').length,'index bytes');
}

if (process.argv[1] && resolve(process.argv[1]) === file) {
  if (process.argv.length !== 8) throw new Error('Expected base variants reference evidence specs new-directory');
  build(...process.argv.slice(2).map(p => resolve(p)));
}

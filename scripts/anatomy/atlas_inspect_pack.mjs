// Build a new offline kit. Never replace an existing kit or a web/R2 asset.
import {createHash} from 'node:crypto';
import {existsSync, mkdirSync, readFileSync, writeFileSync} from 'node:fs';
import {dirname, isAbsolute, join, relative, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {gunzipSync} from 'node:zlib';
import {collectBones} from './atlas_bone_pack.mjs';
import {collectSpine} from './atlas_spine_pack.mjs';
import {collectNeck} from './atlas_neck_pack.mjs';
import {collectBranches} from './atlas_branch_pack.mjs';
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

export function validateGapLines(data, {target, trial, anchors, context, indexed, source, candidates}) {
  const archives = {
    '4.0':'ac7d9ab0b3d75b4c75445f0f39e3782f309bbb321d2191f449773107ae504793',
    '3.0':'4d9459548a723f528df26df62e7debf5dc24c58d983dc4f1889e02117dad2ded'
  };
  const equal = (a,b)=>JSON.stringify(a)===JSON.stringify(b);
  const match = k=>indexed.has(k) && k.startsWith('BP3-')===(target==='3.0');
  const list = anchors.targets.filter(x=>x.distance>2);
  const expected = new Set(list.flatMap(p=>[p.a,p.b]));
  if (!archives[target] || data.edition!==target || data.archive!==archives[target] ||
      data.manifest!==trial.manifest || data.anchors!==source || data.candidates!==candidates ||
      data.review!=='pending' || !equal(data.excludedLayers,['skin']) ||
      data.rows.length!==list.length || Object.keys(data.inputs).length!==expected.size) {
    throw new Error('Incorrect measurement sources');
  }
  for (const k of expected) {
    const refs = data.inputs[k];
    if (!match(k) || !refs?.length || !equal(refs.map(p=>p.element),indexed.get(k).elements) ||
        refs.some(p=>!/^[a-f0-9]{64}$/.test(p.sha256) ||
          [p.triangles,p.degenerate,p.duplicate].some(n=>!Number.isSafeInteger(n)||n<0) ||
          p.triangles<=p.degenerate+p.duplicate)) throw new Error('Unexpected measurement OBJ');
  }
  for (const [i,row] of data.rows.entries()) {
    const {a,b} = list[i], reference = list[i], original = context.provenance.find(p=>p.a===a && p.b===b);
    if (row.a!==a || row.b!==b || row.review!=='pending' ||
        !equal(row.raw.points,original?.raw.points) || !equal(row.trial.points,reference.points) ||
        reference.beforePoints && !equal(row.display.points,reference.beforePoints) ||
        row.raw.distance!==reference.source || row.display.distance!==reference.baseline ||
        row.trial.distance!==reference.distance || Math.abs(row.obj.distance-row.raw.distance)>.0003) {
      throw new Error('Stale gap measurement');
    }
    for (const key of ['obj','raw','display','trial']) {
      const m = row[key];
      validateMeasurement({...m,a,b,review:row.review});
      if (m.distance<=2) throw new Error('Unexpected gap threshold');
      if (key==='obj') continue;
      const seen = new Set([a,b]);
      for (const item of m.others) {
        const {id,cuts,intervals,solid,coplanarCandidates} = item;
        if (seen.has(id) || !match(id) || indexed.get(id).layer==='skin' || item.review!=='pending' ||
            !Number.isSafeInteger(coplanarCandidates) || coplanarCandidates<0 || typeof solid!=='boolean' ||
            solid && coplanarCandidates || !solid && intervals.length ||
            !cuts.length && !intervals.length && !coplanarCandidates ||
            cuts.some((x,j)=>!Number.isFinite(x) || x<=0 || x>=m.distance || j>0 && x<=cuts[j-1])) {
          throw new Error('Invalid gap intersection');
        }
        seen.add(id);
        const edges = [0,...cuts,m.distance];
        let end = 0;
        for (const range of intervals) {
          const [start,stop] = range;
          const n = edges.indexOf(start);
          if (range.length!==2 || !Number.isFinite(stop) || n<0 || start<end || stop<=start ||
              n===edges.length-1 || Math.abs(edges[n+1]-stop)>.000002) throw new Error('Invalid interior interval');
          end=stop;
        }
      }
    }
  }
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

export function validateContext(ctx,anchors,indexed,changed) {
  const key = p=>p.a+'|'+p.b;
  const targets = new Map(anchors.targets.map(p=>[key(p),p]));
  const above = new Set(anchors.targets.filter(p=>p.distance>2).map(key));
  if (ctx.review!=='pending' || !Array.isArray(ctx.comparisons) ||
      !Array.isArray(ctx.provenance) || ctx.provenance.length!==above.size) throw new Error('Missing distance origins');
  for (const p of ctx.provenance) {
    const expected = targets.get(key(p));
    validateMeasurement(p.raw);
    if (!above.delete(key(p)) || p.review!=='pending' || key(p.raw)!==key(p) ||
        expected.distance!==p.distance || Math.abs(expected.source-p.raw.distance)>.00001) {
      throw new Error('Mismatched raw support');
    }
    for (const group of [p.rawSupport,p.trialSupport]) {
      if (group.length!==2 || group.some(g=>!g.length ||
          g.some(t=>!Number.isInteger(t.index) || t.index<1 || !Number.isInteger(t.faces) || t.faces<1))) {
        throw new Error('Unverified connected piece');
      }
    }
    const single = p.rawSupport.some(g=>g.every(t=>t.faces===1));
    if (single!==!!p.largestSource) throw new Error('Single-triangle support needs separate check');
    if (single) {
      validateMeasurement(p.largestSource);
      if (key(p.largestSource)!==key(p)) throw new Error('Principal pair mismatch');
    }
  }
  const islands = new Set();
  if (ctx.islands.limit!==32 || ctx.islands.tested!==targets.size || !Array.isArray(ctx.islands.rows)) {
    throw new Error('Incomplete sensitivity check');
  }
  for (const row of ctx.islands.rows) {
    const pair = key(row);
    if (islands.has(pair) || row.review!=='pending' || targets.get(pair)?.distance!==row.distance ||
        row.small.length!==2 || !row.small.some(g=>g.length) ||
        row.small.flat().some(n=>!Number.isInteger(n) || n<1 || n>ctx.islands.limit) ||
        !['retainedWitness','measured','noLargePart'].includes(row.status) ||
        (row.status==='measured')!==!!row.filtered) throw new Error('Invalid sensitivity check');
    islands.add(pair);
    if (row.filtered) {
      validateMeasurement(row.filtered);
      if (key(row.filtered)!==pair || row.filtered.distance<row.distance-.000003) throw new Error('Changed minimum');
    }
  }
  const groups = new Set();
  for (const g of ctx.comparisons) {
    const ids = [g.subject,g.companion,g.bone], parts = ids.map(k=>indexed.get(k));
    const refs = [[0,2],[0,1],[1,2]];
    const name = g.subject+'|'+g.bone;
    if (groups.has(name) || new Set(ids).size!==3 || ids.some(k=>changed.has(k) || k.startsWith('BP3-')) ||
        parts.some((p,i)=>!p || p.layer!==(i===2?'bone':'muscle') || p.side!==parts[0].side) ||
        !['left','right'].includes(parts[0].side) || g.review!=='pending' ||
        !g.note || !g.group || !g.url.startsWith('https://') || g.measures.length!==3) {
      throw new Error('Invalid muscle head comparison');
    }
    groups.add(name);
    for (const [i,p] of g.measures.entries()) {
      validateMeasurement(p);
      const [a,b] = refs[i];
      if (p.a!==ids[a] || p.b!==ids[b] || p.hits || (i===0)!==(p.distance>2) ||
          (b===2 && p.distance!==targets.get(key(p))?.distance)) throw new Error('Incorrect head endpoint');
    }
  }
}

export function validateVessels(rows, indexed, trial, report, rules) {
  const layer = p => p.layer==='vessel' ? p.vein ? 'vein' : 'artery' : p.layer;
  const key = (a,b)=>[a,b].sort().join('/');
  const changed = new Set(trial.models.filter(m=>m.layer==='vessel').map(m=>m.id));
  const fixes = new Map(report.repairs.filter(x=>changed.has(x.subject)).map(x=>[key(x.a,x.b),x]));
  const partial = new Map(rules.filter(x=>x.kind==='partial' && changed.has(x.subject))
    .map(x=>[key(x.subject,x.neighbor),x]));
  const guards = new Set(rules.filter(x=>changed.has(x.subject) && x.protect).map(x=>key(x.subject,x.protect)));
  const marks = new Set(), seen = new Set();
  for (const x of rows) {
    validateMeasurement(x);
    const p = indexed.get(x.a), q = indexed.get(x.b), id = key(x.a,x.b);
    if (!p || !q || p.layer!=='vessel' || !changed.has(x.a) || seen.has(id)
        || x.a.startsWith('BP3-')!==x.b.startsWith('BP3-') || x.layer!==layer(q)
        || x.same!==(layer(p)===layer(q)) || !Array.isArray(x.beforePoints)
        || !Number.isSafeInteger(x.beforeHits) || x.beforeHits<0 || (x.beforeHits>0)!==(x.baseline===0)
        || !Number.isFinite(x.delta) || Math.abs(x.distance-x.baseline-x.delta)>.0000001) {
      throw new Error('Invalid vessel evidence');
    }
    seen.add(id);
    const fix = fixes.get(id);
    if (x.mode==='separated') {
      if (!fix || fix.subject!==x.a || x.hits || x.beforeHits!==fix.baseline || x.distance!==fix.distance
          || x.distance<.01) throw new Error('Unverified vessel separation');
      marks.add(x.a);
      fixes.delete(id);
    } else if (x.mode==='reduced') {
      const task = partial.get(id);
      const record = report.pairs.find(row=>key(row.a,row.b)===id);
      const action = trial.actions.find(row=>row.subject===x.a && row.kind==='Partial');
      if (!task || !record || !action || x.a!==task.subject || x.b!==task.neighbor || !p.vein || q.layer!=='muscle'
          || x.beforeHits!==record.baseline || x.hits!==record.hits || !x.hits || x.beforeHits!==task.expected
          || x.beforeHits-x.hits!==task.selected || !x.local || x.local.hits || x.local.distance<=.001
          || x.overlapMm3?.length!==2 || !x.overlapMm3.every(v=>Number.isFinite(v) && v>0)
          || x.overlapMm3[0]<=x.overlapMm3[1] || x.overlapComponents?.length!==2
          || !x.overlapComponents.every(n=>Number.isSafeInteger(n) && n>0)
          || x.overlapComponents[0]!==x.overlapComponents[1]+1
          || JSON.stringify(action.overlapMm3)!==JSON.stringify(x.overlapMm3)
          || JSON.stringify(action.overlapComponents)!==JSON.stringify(x.overlapComponents)
          || JSON.stringify(task.window)!==JSON.stringify(x.window)
          || JSON.stringify(action.point)!==JSON.stringify(x.beforePoints[0])) throw new Error('Invalid partial contact');
      validateMeasurement({...x,...x.local});
      for (const pt of [...x.beforePoints,...x.local.points]) {
        if (!pt.every((n,i)=>n>=x.window[0][i] && n<=x.window[1][i])) throw new Error('Point outside patch');
      }
      marks.add(x.a);
      partial.delete(id);
    } else if (x.mode==='contact') {
      if (!x.hits || !x.beforeHits) throw new Error('Unverified retained contact');
    } else {
      if (x.mode!== (guards.has(id)?'protected':'near') || x.hits || x.beforeHits
          || Math.min(x.baseline,x.distance)>2 || x.same && Math.abs(x.delta)>.00015
          || x.mode==='protected' && !x.same
          || x.oldSitesMm?.length!==2 || !x.oldSitesMm.every(v=>Number.isFinite(v)&&v>=0)
          || ['artery','vein','nerve'].includes(x.layer) && !['screened','unverified'].includes(x.enclosure)) {
        throw new Error('Unverified vessel proximity');
      }
      guards.delete(id);
    }
  }
  if (guards.size || fixes.size || partial.size || marks.size!==changed.size) throw new Error('Incomplete vessel evidence');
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

// Labels may share stored coordinates. The two releases remain separate scenes.
export function validateShared(groups, main, ref) {
  const labels = new Map(ref.models.map(q=>[q.id,q]));
  if (groups.length!==3) throw new Error('Expected three separate cohorts');
  for (const [i,name] of ['extended','primary','comparison'].entries()) {
    const group = groups[i];
    const expected = new Set(i ? ref.network.groups[name].filter(k=>labels.get(k).layer!=='bone') : main);
    if (group.name!==name || !expected.size || group.labels.length!==expected.size ||
        new Set(group.labels).size!==expected.size || group.labels.some(k=>!expected.has(k))) {
      throw new Error('Different tube cohort');
    }
    const seen = new Set();
    for (const r of group.pairs) {
      const key = r.a+'/'+r.b;
      if (!expected.has(r.a) || !expected.has(r.b) || r.a>=r.b || seen.has(key) || r.review!=='pending' ||
          !Number.isSafeInteger(r.vertices) || r.vertices<1 || !Number.isSafeInteger(r.faces) || r.faces<0) {
        throw new Error('Invalid shared positions');
      }
      if (r.faces) {
        if (r.vertices<3 || [r.same,r.opposite,r.ambiguous].some(n=>!Number.isSafeInteger(n) || n<0) ||
            r.same+r.opposite+r.ambiguous!==r.faces || !Number.isFinite(r.areaMm2) || r.areaMm2<=0 ||
            !Array.isArray(r.point) || r.point.length!==3 || !r.point.every(Number.isFinite)) {
          throw new Error('Invalid common triangle');
        }
      } else if (['point','areaMm2','same','opposite','ambiguous'].some(k=>k in r)) {
        throw new Error('Position match without shared triangle');
      }
      seen.add(key);
    }
  }
}

export function validateLinks(rows, selection, ref) {
  const models = new Map(ref.models.filter(q=>q.region==='leg' && q.layer!=='bone').map(q=>[q.id,q]));
  const used = new Set();
  if (rows.length!==selection.models.length || !rows.length || selection.review!=='pending') {
    throw new Error('Incomplete lower limb index');
  }
  for (const [i,r] of rows.entries()) {
    const m = selection.models[i];
    if (Object.keys(m).some(k=>m[k]!==r[k]) || r.review!=='pending' || used.has(r.id) ||
        r.id!=='BP43-'+r.element || !['reference','unsided','side-conflict','group-conflict'].includes(r.status) ||
        r.sameIndexed!==true || r.sameStored!==true || !/^FMA\d+$/.test(r.older) ||
        r.conceptChanged!==(r.fma!==r.older) || !/^[a-f0-9]{64}$/.test(r.oldSha256) ||
        !Number.isSafeInteger(r.sourceTriangles) || r.sourceTriangles<1 || !Number.isSafeInteger(r.vertices) ||
        r.vertices<3 || typeof r.held!=='boolean' || (r.basePart && r.basePart!==r.older)) {
      throw new Error('Inconsistent source comparison');
    }
    const p = models.get(r.id);
    if (r.status==='reference') {
      if (!p || p.mode!=='primary' || p.sha256!==r.sha256 || p.fma!==r.fma || p.en!==r.en || p.zh!==r.zh ||
          p.objects.reduce((n,o)=>n+o.faces,0)!==r.sourceTriangles) throw new Error('Different lower limb source');
      models.delete(r.id);
    } else if (p) throw new Error('Isolated name found in leg collection');
    used.add(r.id);
  }
  if (models.size) throw new Error('Missing cross-check');
}

export function build(base, trials, study, evidence, selection, dest, ...folders) {
  if (![0,3,4,6,9,10,12,13,14].includes(folders.length)) throw new Error('Incomplete vessel folders');
  if (existsSync(dest) || [base,trials,study,evidence,selection,...folders,resolve(code,'../..')].some(d => under(d,dest))) {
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
    const context = json(evidence,'context-' + target + '.json');
    validateContext(context,anchors,indexed,new Set(trial.models.map(p=>p.id)));
    if (target==='4.0' && JSON.stringify(context.comparisons.map(({measures,...g})=>g))!==
        JSON.stringify(json(selection,'attachment-groups.json'))) throw new Error('Unverified comparison list');
    const vessels = json(evidence,'vessels-' + target + '.json');
    validateVessels(vessels,indexed,trial,report,json(selection,'candidates.json').rules);
    const variant={target,trial,report,anchors,context,vessels};
    if (folders.length>=14) {
      variant.lines=json(folders[13],'gaps-'+target+'.json');
      validateGapLines(variant.lines,{...variant,indexed,source:hash(read(evidence,'anchors-'+target+'.json')),
        candidates:hash(read(trials,'candidates-'+target+'.json'))});
    }
    variants.push(variant);
  }
  for (const m of ref.models) extra.set('/inspection/' + m.asset,validateObject(study,m));
  const index = {version:1, catalog, viewer, scenes, ref, variants};
  if (folders.length) {
    index.branches = collectBranches({trials,selection,folders:folders.slice(0,3),indexed,primary:variants[0],
      validateObject,validateMeasurement,extra});
  }
  if (folders.length >= 4) {
    index.neck = collectNeck({folder:folders[3],selection,indexed,variants,validateObject,validateMeasurement,extra});
  }
  if (folders.length>=6) {
    const links = json(folders[4],'matches.json');
    const shared = json(folders[5],'shared.json');
    if (links.review!=='pending' || links.tree!==ref.mapSHA256 || links.archive!==index.branches.index.archive ||
        links.definition!==hash(read(selection,'lower-sources.json')) || links.segments!==hash(read(selection,'segments.json')) ||
        shared.review!=='pending' || shared.branches!==hash(read(folders[0],'index.json')) ||
        shared.reference!==hash(read(study,'segments.json')) || shared.primary!==hash(read(trials,'candidates-4.0.json'))) {
      throw new Error('Tube comparisons belong to another study');
    }
    validateLinks(links.rows,json(selection,'lower-sources.json'),ref);
    const ids = [...body.parts,...index.branches.index.models]
      .filter(p=>!p.id.startsWith('BP3-') && ['nerve','vessel'].includes(p.layer)).map(p=>p.id);
    validateShared(shared.groups,ids,ref);
    index.links = links;
    index.shared = shared;
  }
  if (folders.length>=9) {
    index.bones = collectBones({folders:folders.slice(0,10),selection,indexed,variants,branches:index.branches,
      extra,validateObject,validateMeasurement});
  }
  if (folders.length>=12) {
    index.spine = collectSpine({folders:folders.slice(10,13),selection,study,ref,extra,validateObject,validateMeasurement});
  }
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
    ...(index.branches ? [index.branches.index.credit,
      '“分支”展示独立的 4.0 补充对照。肌肉候选仅在“补充后”启用，原版及主候选分开保留。',
      '侧别存疑的 FJ2190 只在“侧别冲突”中展示。对侧反射仅用于离线测量，画面保留原坐标。',
      '补充分量、原出处、独立标识及压缩前后摘要见 site/inspection.json 中的 branches。'] : []),
    ...(index.neck ? [index.neck.credit,
      '“附着”下的中间腱观察保留原名。“前段”和“后段”按三角面中心沿前后轴的跨度各取 20%。',
      '3.0 区分主片和全部分片。4.0 仅右侧有同名对象，画面保留原展示面。几何关系不证明归属。',
      '20 个 3.0 对照结构及 3 个复用骨模型的来源见 site/inspection.json 中的 neck。'] : []),
    ...(index.shared ? [
      '“交叉”下的同坐标核查按同一版本可见血管神经分组。仅计精确相同的坐标。标记位于最大同面三角形中心。',
      '“分段”下的下肢来源对照只显示 4.3 原面。版本间同一文件的编号差异及隔离记录见 site/inspection.json 中的 links。'
    ] : []),
    ...(index.bones ? [
      '“穿模”中的避骨对照只在 4.0 主候选和补充模型上比较少数血管。与骨的交会单列，未计入原来四类。',
      '轮廓取两个主轴方向的切面，将每个交点按原三角形边内位置映射至候选表面，再计算向量面积比。',
      '采样最深点并非连续曲面的最大深度。几何交会也可能涉及骨孔或邻近分支。'
    ] : []),
    ...(index.bones?.profiles ? [
      '同位切面通过调整后的两个最近点，另一个方向指向最近的原重叠分量体积中心。局部视野 12 mm。',
      '缩放同步，标尺以毫米计。切面位置不随显示状态改变。局部几何视图不对应医学影像或标准解剖切面。'
    ] : []),
    ...(index.spine ? [
      '“分段”内的脊柱与马尾使用独立 4.3 源，左侧神经按源片提供，未绘制缺段或推断神经根。',
      '原始全部、原主片、自交修整面和局部位移分开复核。马尾另保留原来的小分量组。',
      '马尾小分量可逐片切换。两张反向重合面的分量共用首面法线着色，微米标尺仅表示模型坐标换算。',
      '原始面自交时不计算实体交集。第 5 颈椎、骶骨交会仍待审核，两份骶骨单独查看。',
      '模式与来源见 site/inspection.json 内的 spine。局部修整与位移均只供形态比较。'
    ] : []),
    ...(variants.every(r=>r.lines) ? [
      '“附着”里的“测线与邻近组织”只显示同版两测点之间的几何关系。逐项记录原始面、既有展示和候选面。',
      '区间只对经检查的闭合体计算。开放面或自交面只标横交。没有横交也不能确定附着或通路。'
    ] : []),
    ...(index.spine?.profiles ? [
      '第 2 至第 5 腰椎提供同位切面。两图比较修整后的马尾主片与避骨面，原小分量不参与。'
    ] : []),
    ref.credit, ref.licenseUrl, ref.source + '/tree/' + ref.commit, ref.changes,
    '4.3 各文件的名称、署名、版本、独立分量及文件摘要见 site/inspection.json 中的 ref.models。'
  ].join('\r\n') + '\r\n');
  reviewServer(dest);
  console.log('Verified',members.size,'original packs,',extra.size-4,'optional assets,',extra.get('/inspection.json').length,'index bytes');
}

if (process.argv[1] && resolve(process.argv[1]) === file) {
  if (![8,11,12,14,17,18,20,21,22].includes(process.argv.length)) throw new Error('Expected base variants reference evidence specs new-directory [branches route-checks isolated [neck [sources shared [course audit survey [profiles [spinal study [spinal-sections [gap-lines]]]]]]]]');
  build(...process.argv.slice(2).map(p => resolve(p)));
}

// An optional 4.0 cohort. No 3.0, 4.3 or quarantined element can enter a regional scene.
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';

const read = (...path) => readFileSync(join(...path));
const json = (...path) => JSON.parse(read(...path).toString('utf8'));
const digest = (...path) => createHash('sha256').update(read(...path)).digest('hex');
const same = (a,b) => JSON.stringify(a)===JSON.stringify(b);
const count = n => Number.isSafeInteger(n) && n>0;
const valid = n => Number.isFinite(n) && n>=0;
const owner = (id,node) => node.startsWith(id+'-') && /^[1-9]\d*$/.test(node.slice(id.length+1));
const compatible = (side,p) => side==='all' || !['left','right'].includes(p.side) || p.side===side;
const check = (ok,why) => { if (!ok) throw new Error('Invalid 4.0 branch review: '+why) };

function inventory(indexed,tsv,entries) {
  const models = new Map(Array.from(indexed).filter(([id])=>/^FMA\d+$/.test(id)));
  const used = new Set(Array.from(models.values()).flatMap(m=>m.elements));
  const [header,...spec] = tsv.trim().split(/\r?\n/).map(line=>line.split('\t'));
  check(entries.length>0 && entries.length===spec.length && header[0]==='id','supplement list');
  const nodes = new Set();
  for (const [i,m] of entries.entries()) {
    const row = Object.fromEntries(header.map((k,j)=>[k,spec[i][j]]));
    check(/^FMA\d+$/.test(m.id) && !models.has(m.id) && m.zh && m.en && m.review==='pending' &&
      ['id','representation','zh','en','side','layer','region','joint'].every(k=>(m[k]??'')===row[k]) &&
      !m.held && m.layer==='vessel' && typeof m.vein==='boolean' && row.elements===m.elements.join(',') &&
      same(m.elements,m.sources.map(x=>x.element)) && m.objects.some(o=>!o.isolated),'source group '+m.id);
    for (const s of m.sources) {
      check(!used.has(s.element) && !s.held && s.headerVersion==='4.0' && s.concept===m.id &&
        s.representation===m.representation && /^[a-f0-9]{64}$/.test(s.sha256) &&
        /^FJ\d+M?$/.test(s.element) && m.objects.some(o=>o.element===s.element),'source '+s.element);
      used.add(s.element);
    }
    for (const o of m.objects) {
      const lo=o.bounds[0][0], hi=o.bounds[1][0];
      const side=lo>0?'left':hi<0?'right':'crossing';
      check(!nodes.has(o.id) && m.elements.includes(o.element) && owner(m.id+'-'+o.element,o.id) &&
        o.side===side && count(o.faces) && o.isolated===(o.faces<=8) &&
        (o.isolated || (o.volume && !o.selfIntersections && o.faces>8)),'component '+o.id);
      nodes.add(o.id);
    }
    models.set(m.id,m);
  }
  return models;
}

export function branchSelection(m,r) {
  check(m && !m.id.startsWith('HOLD-') && compatible(r.side,m),'wrong side');
  const elements = r.elements?.[m.id];
  if (!m.objects) {
    check(!elements && !(m.side==='both' && r.side!=='all' && m.layer==='vessel'),'primary filter');
    return null;
  }
  const group = m.objects.filter(o=>!o.isolated && (r.side==='all' || m.side!=='both' || o.side===r.side));
  if (elements===undefined) {
    check(group.length,'empty side');
    return group;
  }
  check(Array.isArray(elements) && new Set(elements).size===elements.length &&
    elements.every(id=>group.some(o=>o.element===id)),'wrong element');
  return group.filter(o=>elements.includes(o.element));
}

export function branchScenes(scenes,models) {
  const included = new Set(), ids = new Set();
  for (const r of scenes) {
    check(/^branches-[a-z0-9-]+$/.test(r.id) && !ids.has(r.id) && r.zh && r.note && r.review==='pending' &&
      ['all','left','right'].includes(r.side) && ['front','back','quarter','lateral'].includes(r.orientation) &&
      r.parts.length && new Set(r.parts).size===r.parts.length &&
      Object.keys(r.elements??{}).every(k=>r.parts.includes(k)),'scene '+r.id);
    ids.add(r.id);
    for (const id of r.parts) {
      const m = models.get(id);
      check(m && ['vessel','bone','cartilage','muscle','nerve'].includes(m.layer),'unknown region member '+id);
      const group = branchSelection(m,r);
      if (group) {
        check(group.length,'empty regional source');
        for (const o of group) included.add(o.id);
      }
    }
  }
  for (const m of models.values()) if (m.objects) {
    check(m.objects.every(o=>o.isolated || included.has(o.id)),'unlisted region '+m.id);
  }
}

export function branchRoutes(data,spec,models,verify) {
  const seen = new Set(), touched = new Set();
  check(same(data.sources,spec.sources) && data.rows.length===spec.rows.length && spec.review==='pending','route register');
  for (const [i,r] of data.rows.entries()) {
    const ref = spec.rows[i], ends = [models.get(r.a),models.get(r.b)];
    const key = [r.a,r.b].sort().join('|')+'|'+r.side;
    check(!seen.has(key) && Object.keys(ref).every(k=>same(r[k],ref[k])) && same(r.elements,ref.elements) &&
      r.review==='pending' && r.note && r.group && /^https:\/\//.test(data.sources[r.source]) &&
      ['left','right','all'].includes(r.side) && r.a!==r.b && ends.every(m=>m?.layer==='vessel') &&
      ends[0].vein===ends[1].vein && Object.keys(r.elements??{}).every(k=>k===r.a || k===r.b),'comparison '+key);
    seen.add(key);
    const selected = ends.map(m=>branchSelection(m,r));
    check(r.counts.length===2 && selected.every((g,j)=>g ? g.length===r.counts[j] : count(r.counts[j])),'component totals');
    if (r.counts.includes(0)) {
      check(r.status==='absent' && r.hits===null && r.distance===null &&
        !r.points.length && !r.pieces.length && !r.common.length,'missing segment');
      continue;
    }
    verify(r);
    const state = !r.hits?'gap':r.pieces.some(p=>!p.hits)?'partial':'contact';
    const pieces = new Set();
    check(state===r.status && (state==='gap' || !r.common.length) &&
      r.pieces.length===r.counts[0]+r.counts[1],'route status');
    for (const [j,m] of ends.entries()) {
      const rows = r.pieces.filter(p=>p.owner==='ab'[j]);
      check(rows.length===r.counts[j] && rows.reduce((s,p)=>s+p.hits,0)===r.hits &&
        Math.abs(Math.min(...rows.map(p=>p.distance))-r.distance)<=.0000021,'measurement subtotals');
      for (const p of rows) {
        const good = selected[j] ? selected[j].some(o=>o.id===p.id && o.faces===p.faces) : owner(m.id,p.id);
        check(good && !pieces.has(p.id) && count(p.faces),'wrong route component');
        verify({a:r.a,b:r.b,review:r.review,...p});
        pieces.add(p.id);
        touched.add(p.id);
      }
    }
    const shared = new Set();
    for (const c of r.common) {
      const m = models.get(c.id);
      check(m?.layer==='vessel' && m.vein===ends[0].vein && compatible(r.side,m) &&
        !ends.includes(m) && !shared.has(c.component) && (m.objects ?
          m.objects.some(o=>o.id===c.component && !o.isolated && compatible(r.side,o)) :
          owner(c.id,c.component)),'mixed or duplicate adjacent component');
      shared.add(c.component);
      for (const [j,p] of [c.withA,c.withB].entries()) {
        check(p.hits>0,'missing adjacent contact');
        verify({a:ends[j].id,b:c.id,review:r.review,...p});
      }
    }
  }
  for (const m of models.values()) if (m.objects) {
    check(m.objects.every(o=>o.isolated || touched.has(o.id)),'missing component checks');
  }
}

export function branchHolds(holds,spec,models,verify) {
  check(holds.results.length===spec.length && holds.results.length>0,'held elements');
  for (const [i,r] of holds.results.entries()) {
    const m=r.model, rule=r.spec, source=models.get(rule.source), other=models.get(rule.other);
    const reference = other?.objects?.filter(o=>o.element===rule.otherElement && !o.isolated && o.side==='right');
    const a=new Set(m.objects.map(o=>o.id)), b=new Set(reference?.map(o=>o.id));
    check(same(rule,spec[i]) && r.review==='pending' && rule.review==='pending' && m.id==='HOLD-'+rule.element &&
      !models.has(m.id) && m.held && m.side==='unconfirmed' && source?.held && source.side==='right' &&
      m.sourceSide===source.side && source.en===m.en && source.representation===m.representation &&
      m.concept===source.id && m.layer==='vessel' && m.vein && source.vein && other?.vein && m.zh===rule.zh &&
      m.sources.length===1 && m.sources[0].held && m.sources[0].element===rule.element &&
      !Array.from(models.values()).some(p=>p.elements.includes(rule.element)) &&
      count(rule.counts) && [a.size,b.size,r.samples.length,m.objects.length].every(n=>n===rule.counts) &&
      m.objects.every(o=>!o.isolated && o.side==='left' && o.bounds[0][0]>0 &&
        o.element===rule.element && owner(m.id+'-'+o.element,o.id)),'not isolated');
    for (const q of [...r.samples,r.total]) {
      check(q.counts.length===2 && q.counts.every(count) && valid(q.p95Mm) && valid(q.largestMm) &&
        q.p95Mm<=q.largestMm && q.volumeMm3.length===2 && q.volumeMm3.every(v=>valid(v) && v>0),'reflection statistics');
    }
    for (const [j,side] of ['left','right'].entries()) {
      const guide=models.get(rule[side+'Control']);
      check(guide?.side===side && guide.layer==='vessel' && guide.vein &&
        r.samples.reduce((s,p)=>s+p.counts[j],0)===r.total.counts[j],'guide identity');
      for (const x of r.samples) {
        check((j?b.delete(x.b):a.delete(x.a)) && x.review==='pending','disputed component');
        verify({a:j?other.id:m.id,b:guide.id,review:r.review,...x[side]});
      }
    }
  }
}

export function branchInterfaces(data,cuts,variants,models,primary,verify) {
  const primaryIds = new Set(primary.trial.models.map(m=>m.id));
  const ids = new Set(), targets = new Map();
  check(cuts.length===variants.length,'cut count');
  for (const [i,m] of variants.entries()) {
    const k=m.id, p=models.get(k), task=cuts[i];
    check(!primaryIds.has(k) && !ids.has(k) && k===task.subject && m.node==='TRY-'+k &&
      m.layer==='muscle' && p?.layer===m.layer && p.zh===m.zh && p.en===m.en &&
      task.targets.length && Object.keys(m.sections).length===task.targets.length,'variant '+k);
    ids.add(k);
    for (const t of task.targets) {
      const key=t.id+'|'+k, s=m.sections[t.id];
      check(models.get(t.id)?.objects && !targets.has(key) && count(t.triangles) &&
        [s?.longest,s?.longitudinal].every(q=>q && count(q.count) && q.lost===0 &&
          valid(q.minimum.fraction) && q.minimum.fraction>=.8),'section '+key);
      targets.set(key,t.triangles);
    }
  }
  const seen=new Set();
  for (const r of data.pairs) {
    const a=models.get(r.a), b=models.get(r.b), key=r.a+'|'+r.b, pair=[r.a,r.b].sort().join('|');
    const kind=b?.layer==='vessel' ? a?.vein===b.vein?'same':'mixed' : b?.layer;
    check(a?.objects && b && a!==b && !seen.has(pair) && r.kind===kind && r.review==='pending' && r.note &&
      [r.source,r.baseline,r.display,r.hits].every(n=>n===0 || count(n)) &&
      r.fixed===targets.has(key) && !!r.hits===(!!r.baseline && !r.fixed),'interface '+key);
    seen.add(pair);
    if (!r.baseline) {
      check((r.source || r.display) && !r.points && !r.originalPoints,'inactive interface');
      continue;
    }
    verify(r);
    verify({...r,hits:r.baseline,distance:0,points:r.originalPoints});
    if (r.fixed) {
      check(r.baseline===targets.get(key) && r.distance>=.01,'separation '+key);
      targets.delete(key);
    } else if (r.baseline!==r.hits) {
      check(ids.has(r.b) && r.changes?.overlapMm3?.length===2 &&
        r.changes.overlapMm3.every(valid) && r.changes.overlapMm3[0]>=r.changes.overlapMm3[1],'altered peer '+key);
    }
  }
  check(targets.size===0,'unverified cuts');
  for (const [k,prior] of Object.entries(primary.report.metrics)) {
    const m=data.metrics[k];
    const kinds = k==='肌肉-血管神经'?['muscle']:k==='管-管'?['same','mixed']:[];
    const active=data.pairs.filter(r=>kinds.includes(r.kind) && r.baseline);
    const n=[active.length,active.filter(r=>r.hits).length];
    check(m.primary===prior.candidate && same(m.primaryFaces,[prior.candidateFaces,prior.candidateFaces]) &&
      same(m.supplemental,n) && same(m.combined,n.map(x=>x+m.primary)),'pair counts '+k);
  }
  for (const r of [...data.other,...data.nearby]) {
    check(ids.has(r.a) && r.layer===models.get(r.b)?.layer && valid(r.before) && valid(r.after),'adjacent surface');
  }
}

export function collectBranches({trials,selection,folders,indexed,primary,validateObject,validateMeasurement,extra}) {
  const [surfaces,checks,isolated] = folders;
  const index=json(surfaces,'index.json'), evidence=json(surfaces,'interfaces.json');
  const routes=json(checks,'routes.json'), holds=json(isolated,'holds.json');
  const scenes=json(selection,'branch-scenes.json');
  const baseline=digest(trials,'candidates-4.0.json'), branch=digest(surfaces,'index.json');
  check(primary.target==='4.0' && index.dataset==='BodyParts3D 4.0' &&
    [index,evidence,routes,holds].every(r=>r.review==='pending' && r.manifest===primary.trial.manifest) &&
    [index,evidence,routes].every(r=>r.primary===baseline) && routes.branches===branch && holds.branches===branch &&
    index.interfaces===digest(surfaces,'interfaces.json'),'different release or baseline');
  const models=inventory(indexed,read(selection,'branches.tsv').toString('utf8'),index.models);
  branchScenes(scenes,models);
  branchInterfaces(evidence,json(selection,'branch-cuts.json'),index.variants,models,primary,validateMeasurement);
  branchRoutes(routes,json(selection,'branch-routes.json'),models,validateMeasurement);
  branchHolds(holds,json(selection,'branch-holds.json'),models,validateMeasurement);
  for (const m of [...index.models,...index.variants,...holds.results.map(r=>r.model)]) {
    const key='/inspection/'+m.asset;
    check(!extra.has(key),'reused asset');
    extra.set(key,validateObject(m.held?isolated:surfaces,m));
  }
  return {index,evidence,routes,holds,scenes};
}

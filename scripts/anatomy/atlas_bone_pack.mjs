// Validate a separate 4.0 preview against the exact inputs used by the course audit.
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';

const read = (dir, name) => readFileSync(join(dir, name));
const hash = (dir, name) => createHash('sha256').update(read(dir,name)).digest('hex');
const parse = (dir, name) => JSON.parse(read(dir,name).toString('utf8'));
const same = (a,b) => JSON.stringify(a)===JSON.stringify(b);
const positive = x => Number.isFinite(x) && x>0;
const count = x => Number.isSafeInteger(x) && x>=0;
const check = (test,why) => { if (!test) throw Error('Invalid bone review '+why); };
const pair = (a,b)=>[a,b].sort().join('/');

export function validateSection(row) {
  const {axis,minimum,maximum,count:n} = row;
  check(Array.isArray(axis) && axis.length===3 && Math.abs(Math.hypot(...axis)-1)<.000001 &&
    count(n) && n && minimum.ratio>=.8 && maximum.ratio<=1.2 && maximum.ratio>=minimum.ratio,'sections');
  for (const v of [minimum,maximum]) {
    check(count(v.points) && v.points>=3 && v.centre?.length===3 && v.centre.every(Number.isFinite) &&
      positive(v.beforeMm2) && positive(v.transportedMm2) && Number.isFinite(v.level) &&
      Math.abs(v.transportedMm2/v.beforeMm2-v.ratio)<.000001,'contour');
  }
}

export function validateClearance(proof, movement, control) {
  check(positive(movement) && movement<=1.5 && proof.parts.length>0 && count(proof.sourceIntersections) &&
    control?.mode==='protected' && Math.abs(control.delta)<=.00005,'guide');
  for (const p of proof.parts) {
    const bound = p.before-movement;
    check(count(p.faces) && p.faces && p.after>=.01 && p.lowerBound>=.01 &&
      Math.abs(p.lowerBound-bound)<.000003,'swept distance');
  }
  check(Math.abs(Math.min(...proof.parts.map(p=>p.before))-control.baseline)<.000002 &&
    Math.abs(Math.min(...proof.parts.map(p=>p.after))-control.distance)<.000002,'guide minima');
}

export function validateBalance(m) {
  const r=m.rule, p=m.proof, b=p.balance, volumes=m.volumeMm3;
  check(volumes.length===3 && volumes.every(positive) && volumes[0]===volumes[1] &&
    Math.abs(volumes[2]/volumes[0]-p.volumeRatio)<.000001,'volume ratio');
  if (!r.recover) {
    check(!b && !r.guard_band && !r.padding,'unrequested balance');
    return;
  }
  const v=volumes[2]-volumes[0];
  check(positive(r.recover) && r.recover<=1 && (!r.guard_band || r.guide) &&
    (r.padding==null || r.padding>=0 && r.padding<=6) && b?.initialChangeMm3<0 &&
    b.solvedChangeMm3<=.000001 && b.solvedChangeMm3>=b.initialChangeMm3*(1-r.recover)-.000001 &&
    Math.abs(v)<=Math.abs(b.initialChangeMm3)+.000001 && Math.abs(v-b.solvedChangeMm3)<=.001001,'balance');
}

export function validateBonePairs(report, index, models, validateMeasurement) {
  const {results,controls,checked,current,prior,sections}=report;
  const n = layer=>[...models.values()].filter(m=>layer.includes(m.layer)).length;
  const variants = new Map(index.variants.map(m=>[m.id,m]));
  check(checked===n(['bone'])*n(['vessel','nerve']) && prior===results.length &&
    results.filter(r=>!r.fixed).length===current && prior-current===variants.size &&
    variants.size===index.variants.length && Object.keys(sections).length===variants.size,'totals');
  const seen = new Set(), stations = new Set(), fixed = new Set(), checks = new Map();
  for (const r of controls) {
    const id = pair(r.a,r.b);
    validateMeasurement(r);
    check(variants.has(r.a) && models.has(r.b) && !checks.has(id) &&
      ['contact','near','protected','separated'].includes(r.mode) &&
      Math.abs(r.distance-r.baseline-r.delta)<.0000001,'control pair');
    if (r.mode==='contact') {
      check(r.hits && r.hits===r.beforeHits &&
        (!r.overlapMm3 || Math.abs(r.overlapMm3[0]-r.overlapMm3[1])<=.000001),'contact');
    } else if (r.mode==='separated') {
      check(!r.hits && r.beforeHits && variants.get(r.a).rule.bone===r.b,'separation');
    } else {
      check(!r.hits && !r.beforeHits && Math.abs(r.delta)<=.00015 && r.oldSitesMm?.length===2 &&
        r.oldSitesMm.every(v=>v>=0&&v<=.00015),'neighbouring distance');
    }
    checks.set(id,r);
  }
  for (const r of results) {
    const k=pair(r.a,r.b), p=models.get(r.a);
    // The course inventory records a count in "baseline". The generic
    // measurement helper expects the prior distance, zero for a crossing.
    validateMeasurement({...r,baseline:0});
    check(!seen.has(k) && p?.layer===r.layer && ['vessel','nerve'].includes(r.layer) &&
      models.get(r.b)?.layer==='bone' && r.closed.length===2 && r.closed.every(v=>typeof v==='boolean') &&
      (r.closed.every(Boolean) ? Number.isFinite(r.overlapMm3) && r.overlapMm3>=0 : r.overlapMm3===null) &&
      [r.seed,r.blocked,r.inside,r.insideFixed,r.beforeHits].every(count) && r.beforeHits>0 &&
      r.insideFixed<=r.inside && r.blocked<=r.seed && r.beforeHits===r.baseline &&
      [r.maxDepth,r.freeDepth,r.lockedDepth].every(t=>Number.isFinite(t)&&t>=0) &&
      Math.max(r.freeDepth,r.lockedDepth)===r.maxDepth,'residual pair');
    seen.add(k);
    if (!r.fixed) {
      check(r.hits===r.beforeHits && (!checks.has(k) || checks.get(k).mode==='contact'),'unchanged triangle count');
      continue;
    }
    const m=variants.get(r.a), t=checks.get(k);
    check(!fixed.has(r.a) && !r.supplemental && !r.shifted && !r.blocked && !r.insideFixed &&
      r.layer==='vessel' && m?.layer==='vessel' && m.zh===p.zh && m.node==='TRY-'+r.a &&
      m.rule.subject===r.a && m.rule.bone===r.b && m.rule.review==='pending' && m.rule.hits===r.beforeHits &&
      /^https:\/\/(?:www\.ncbi\.nlm\.nih\.gov\/books\/NBK|pubmed\.ncbi\.nlm\.nih\.gov\/)\d+\/$/.test(m.rule.url) &&
      r.step===m.routeShiftMm && positive(r.step) && r.step<=1.5 && r.step<=m.rule.step+.00015 &&
      m.triangles[0]===m.triangles[1] && m.euler[0]===m.euler[1] && m.selfIntersections.every(x=>x===0) &&
      m.movedVertices>0 && m.proof.guards>=m.proof.tipVertices && m.proof.tipVertices>=2 &&
      m.proof.principalStretch[0]>=.8 && m.proof.principalStretch[1]<=1.2 && m.proof.minimumCosine>=.9 &&
      Math.abs(m.proof.volumeRatio-1)<=.025,'candidate');
    check(t?.mode==='separated' && m.before.hits===r.beforeHits && t.beforeHits===r.beforeHits &&
      positive(r.overlapMm3) && r.overlapMm3===m.initialOverlapMm3 && same(t.overlapMm3,[r.overlapMm3,0]) &&
      !r.hits && !m.after.hits && r.distance>=.01 && r.distance===m.after.distance && r.distance===t.distance &&
      same(r.points,m.after.points) && same(r.beforePoints,m.before.points) &&
      same(t.points,r.points) && same(t.beforePoints,r.beforePoints),'candidate measurement');
    validateBalance(m);
    for (const b of m.proof.protectedSites) {
      check(['near','protected'].includes(checks.get(pair(r.a,b))?.mode),'missing witness');
    }
    if (m.rule.guide) {
      const key=pair(r.a,m.rule.guide);
      validateClearance(m.proof.guide,r.step,checks.get(key));
      stations.add(key);
    }
    for (const name of ['whole','patch']) validateSection(sections[r.a][name]);
    fixed.add(r.a);
  }
  check(fixed.size===variants.size && controls.filter(r=>r.mode==='protected').length===stations.size,'links');
}

export function collectBones({folders,selection,indexed,variants,branches,extra,validateObject,validateMeasurement}) {
  const [folder,reportDir,survey] = folders.slice(6,9);
  const index = parse(folder,'adjustments.json'), report=parse(reportDir,'course.json');
  const context = parse(survey,'bone-contacts.json');
  const original = parse(selection,'bone-routes.json');
  check(report.index===hash(folder,'adjustments.json') && index.definition===hash(selection,'bone-routes.json') &&
    index.screen===hash(survey,'bone-contacts.json') && index.branches===hash(folders[0],'index.json') &&
    report.definition===index.definition && report.screen===index.screen &&
    index.dataset===branches.index.dataset && index.license===branches.index.license &&
    [context,index,report].every(t=>t.review==='pending' && t.manifest===variants[0].trial.manifest &&
      t.primary===branches.index.primary && t.branches===index.branches) &&
    same(original,index.variants.map(m=>m.rule)) && same(report.sourceOnly,context.sourceOnly) &&
    report.checked===context.tested && context.contacts.length===report.results.length,'inputs');
  for (const [i,r] of context.contacts.entries()) {
    const t=report.results[i];
    check(Object.keys(r).every(k=>same(r[k],k==='hits'?t.beforeHits:t[k])),'baseline row');
  }
  const main = [...indexed.values()].filter(p=>!p.id.startsWith('BP3-'));
  const models = new Map([...main,...branches.index.models].map(p=>[p.id,p]));
  const used = new Set([...variants[0].trial.models,...branches.index.variants].map(m=>m.id));
  validateBonePairs(report,index,models,validateMeasurement);
  for (const [kind,z] of Object.entries(branches.evidence.metrics)) {
    check(report.metrics[kind]?.pairs===z.combined[1],'unchanged interactions');
  }
  for (const m of index.variants) {
    const key='/inspection/'+m.asset;
    check(!used.has(m.id) && !extra.has(key),'stacked change or asset');
    extra.set(key,validateObject(folder,m));
  }
  return {index,report};
}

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

export function validateSourceNode(model, variant, supplemental) {
  const {sourceNode,originalAsset,rule,proof}=variant;
  if (!supplemental) {
    check(!sourceNode && !rule.sourceNode && !originalAsset && !model.objects && !proof.component,'primary source');
    return;
  }
  const o=model.objects?.filter(t=>t.id===sourceNode);
  const c=proof.component;
  check(rule.sourceNode===sourceNode && model.stage==='branches' && !model.held &&
    model.asset===originalAsset && model.id===variant.id && o?.length===1 &&
    o[0].id.startsWith(model.id+'-'+o[0].element+'-') && !o[0].isolated && o[0].volume &&
    o[0].selfIntersections===0 && variant.triangles[0]===o[0].faces && variant.components===1 &&
    c?.principalStretch[0]>=.8 && c.principalStretch[1]<=1.2 && c.minimumCosine>=.9 &&
    Math.abs(c.volumeRatio-1)<=.025,'original component');
}

export function validateRouteGuard(m, rows, moving) {
  const rule = m.rule.routeGuard, proof = m.proof.component?.routeGuard;
  if (rule===undefined && proof===undefined) return;
  check(rule && proof && m.sourceNode && !moving.has(rule.owner) && ['left','right'].includes(rule.side) &&
    positive(rule.weight) && rule.weight<=.8 && rule.distance>2 &&
    ['owner','side','distance'].every(k=>rule[k]===proof[k]),'branch guard');
  const list=rows.filter(r=>r.side===rule.side && pair(r.a,r.b)===pair(m.id,rule.owner));
  check(list.length===1 && list[0].review==='pending','missing branch relation');
  const row=list[0], key=row.a===m.id?'a':'b';
  const source=row.pieces.find(p=>p.id===m.sourceNode && p.owner===key);
  check(source && source.hits===0 && source.distance===proof.distance &&
    same(key==='a'?source.points:[...source.points].reverse(),proof.priorPoints),'original branch witness');
  for (const points of [proof.priorPoints,proof.points]) {
    check(points.length===2 && points.every(p=>p.length===3 && p.every(Number.isFinite)) &&
      Math.abs(Math.hypot(...points[0].map((v,i)=>v-points[1][i]))-proof.distance)<.000002,'branch clearance');
  }
}

export function validateBalance(m) {
  const r=m.rule, p=m.proof, b=p.balance, volumes=m.volumeMm3;
  check(volumes.length===3 && volumes.every(positive) && volumes[0]===volumes[1] &&
    Math.abs(volumes[2]/volumes[0]-(p.component || p).volumeRatio)<.000001,'volume ratio');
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
    validateSourceNode(p,m,r.supplemental);
    check(!fixed.has(r.a) && !r.shifted && !r.blocked && !r.insideFixed &&
      r.layer==='vessel' && m?.layer==='vessel' && m.zh===p.zh && m.node==='TRY-'+(m.sourceNode || r.a) &&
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

function loopStats(paths, width, x) {
  let area=0, nearest=Infinity;
  check(Array.isArray(paths) && paths.length>0,'empty slice');
  for (const path of paths) {
    check(Array.isArray(path) && path.length>=3 && path.every(p=>Array.isArray(p) && p.length===2 &&
      p.every(k=>Number.isFinite(k) && Math.abs(k)<=width/2+.000001)),'slice window');
    for (let i=0;i<path.length;i++) {
      const [a,b]=path[i], [c,d]=path[(i+1)%path.length], u=c-a, v=d-b;
      area+=(a*d-b*c)/2;
      const t=Math.min(1,Math.max(0,((x-a)*u-b*v)/Math.max(1e-24,u*u+v*v)));
      nearest=Math.min(nearest,Math.hypot((a-x)+u*t,b+v*t));
    }
  }
  check(positive(area),'slice area');
  return {area,nearest};
}

export function validateProfile(p, m) {
  const {axes,span,gap,origin,paths,errorMm}=p;
  const dot = (a,b)=>a.reduce((s,x,i)=>s+x*b[i],0);
  check(m.rule.bone===p.bone && positive(gap) && Math.abs(m.after.distance-gap)<.00000051 &&
    span===12 && gap>=.01 && gap<span/4 && axes?.length===3 && [origin,...axes].every(v=>
      Array.isArray(v) && v.length===3 && v.every(Number.isFinite)) && axes.every((u,i)=>
      axes.every((v,j)=>Math.abs(dot(u,v)-(i===j?1:0))<1e-8)),'slice frame');
  const [u,v,w]=axes;
  check(dot(w,u.map((_,i)=>u[(i+1)%3]*v[(i+2)%3]-u[(i+2)%3]*v[(i+1)%3]))>.999999,'orientation');
  check(errorMm.length===2 && errorMm.every(x=>x>=0 && x<=.00001),'trace bounds');
  for (const [i,name] of ['after','bone'].entries()) {
    const x=gap*(i-.5);
    check(origin.every((c,j)=>Math.abs(c+x*u[j]-m.after.points[i][j])<.000001) &&
      Math.abs(loopStats(paths[name],span,x).nearest-errorMm[i])<.000001,'slice witness');
  }
  const old=loopStats(paths.before,span,0), overlap=loopStats(paths.overlap,span,0);
  check(positive(p.overlapMm2) && Math.abs(overlap.area-p.overlapMm2)<.000001 &&
    overlap.area<=old.area+.000001 && overlap.area<=loopStats(paths.bone,span,0).area+.000001,'slice overlap');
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
  const moving=new Set(index.variants.map(m=>m.id));
  if (index.variants.some(m=>m.rule.routeGuard)) {
    check(report.branchRoutes===index.branchRoutes &&
      index.branchRoutes===hash(selection,'branch-routes.json'),'branch definitions');
  }
  for (const m of index.variants) validateRouteGuard(m,branches.routes.rows,moving);
  for (const [kind,z] of Object.entries(branches.evidence.metrics)) {
    check(report.metrics[kind]?.pairs===z.combined[1],'unchanged interactions');
  }
  for (const m of index.variants) {
    const key='/inspection/'+m.asset;
    check(!used.has(m.id) && !extra.has(key),'stacked change or asset');
    extra.set(key,validateObject(folder,m));
  }
  if (folders.length===10) {
    const slices = parse(folders[9],'profiles.json');
    check(slices.review==='pending' && slices.index===report.index &&
      Object.keys(slices.items).length===index.variants.length,'matched slices');
    for (const m of index.variants) validateProfile(slices.items[m.id],m);
    return {index,report,profiles:slices.items};
  }
  return {index,report};
}

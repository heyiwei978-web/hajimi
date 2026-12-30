// Isolated 4.3 neural surfaces. The catalogue never selects this instead
// of an original and never loads two representations of the same sacrum.
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
import {validateProfile} from './atlas_bone_pack.mjs';

const stages = ['original','principal','cleaned','adjusted'];
const read = (dir,file)=>readFileSync(join(dir,file));
const hash = (dir,file)=>createHash('sha256').update(read(dir,file)).digest('hex');
const json = (dir,file)=>JSON.parse(read(dir,file).toString('utf8'));
const positive = x=>Number.isFinite(x) && x>0;
const integer = x=>Number.isSafeInteger(x) && x>=0;
const pending = m=>m.review==='pending';
const unique = values=>new Set(values).size===values.length;
const same = (a,b)=>JSON.stringify(a)===JSON.stringify(b);

export function validateSpineView(scene,models) {
  if (!/^spine-[a-z0-9-]+$/.test(scene.id) || !pending(scene) || !scene.zh || !scene.note
      || !Array.isArray(scene.parts) || !scene.parts.length || !unique(scene.parts)
      || scene.parts.some(k=>models.get(k)?.mode!=='primary')
      || !scene.parts.some(k=>models.get(k).repair)
      || !['front','back','lateral','quarter'].includes(scene.orientation)
      || !positive(scene.bone) || scene.bone>100) throw new Error('Invalid spinal scene');
}

export function validateSpinePair(row,models,rule,verify) {
  const {a,b,measurements:series} = row, target = a===rule.subject && rule.targets.includes(b);
  if (!models.get(a)?.repair || !models.has(b) || models.get(b).mode==='uncertain'
      || row.target!==target || row.alternative!==(models.get(b).mode==='comparison') || !pending(row)
      || !series || Object.keys(series).length!==4) throw new Error('Invalid neural comparison');
  for (const mode of stages) {
    const v=series[mode];
    if (!v) throw new Error('Missing neural view');
    verify({...v,a,b,review:row.review});
    const solid = v.overlapMm3!==null;
    if (solid && (mode==='original' || mode==='principal' || !Number.isFinite(v.overlapMm3) || v.overlapMm3<0
        || !Number.isFinite(v.maxDepthMm) || v.maxDepthMm<0 || !integer(v.overlapParts) || !integer(v.embedded)
        || !v.hits && (v.overlapParts || v.overlapMm3 || v.embedded || v.maxDepthMm))
        || !solid && [v.overlapParts,v.embedded,v.maxDepthMm].some(n=>n!==null)) {
      throw new Error('Unverified solid measurement');
    }
  }
  const {original,principal,cleaned,adjusted} = series;
  if (!!original.hits!==!!principal.hits || !!original.hits!==!!cleaned.hits) {
    throw new Error('Repair changed measured contacts');
  }
  if (target) {
    if (models.get(b).layer!=='bone' || row.alternative || !cleaned.hits || !positive(cleaned.overlapMm3)
        || adjusted.hits || adjusted.overlapMm3!==0 || adjusted.distance<.02 || adjusted.distance>.25) {
      throw new Error('Unverified lumbar separation');
    }
  } else if (cleaned.hits!==adjusted.hits || cleaned.overlapMm3!==adjusted.overlapMm3
      || cleaned.overlapParts!==adjusted.overlapParts || cleaned.embedded!==adjusted.embedded
      || cleaned.maxDepthMm!==adjusted.maxDepthMm
      || Math.min(cleaned.distance,adjusted.distance)<=2 && cleaned.distance!==adjusted.distance
      || a!==rule.subject && !same(cleaned,adjusted)) {
    throw new Error('Protected neural contact changed');
  }
}

export function validateShift(rule,proof,model,pack) {
  const h=rule.heightsMm, d=rule.travelMm;
  if (!pending(rule) || !rule.note || rule.view!=='cleaned' || rule.subject!==model.id
      || model.repair?.resultSHA256!==rule.baseline || !/^[a-f0-9]{64}$/.test(rule.resultSHA256)
      || !rule.targets.length || !unique(rule.targets)
      || h.length!==d.length || h.length<3 || h.length>20 || d[0]!==0 || d.at(-1)!==0
      || h.some((y,i)=>!Number.isFinite(y) || !Number.isFinite(d[i]) || d[i]<0 || d[i]>3.5
        || i && (y-h[i-1]<.2498 || Math.abs(d[i]-d[i-1])/(y-h[i-1])>.3102))) {
    throw new Error('Invalid axial translation');
  }
  const g=proof.geometry, base=model.geometry.cleaned;
  if (!positive(proof.maximumMm) || proof.maximumMm!==Math.max(...d) || !positive(proof.exportedMaximumMm)
      || Math.abs(proof.maximumMm-proof.exportedMaximumMm)>.00001
      || !Number.isFinite(proof.storageErrorMm) || proof.storageErrorMm<0 || proof.storageErrorMm>.00001
      || !positive(proof.volumeRatio) || Math.abs(proof.volumeRatio-1)>.000002
      || !positive(proof.areaRatio) || Math.abs(proof.areaRatio-1)>.02
      || !positive(proof.normalCosine) || proof.normalCosine<.94
      || proof.stretch?.length!==2 || !proof.stretch.every(positive) || proof.stretch[0]<.84 || proof.stretch[1]>1.17
      || !integer(proof.sections) || !proof.sections || proof.contours<proof.sections || !integer(proof.contours)
      || !integer(proof.lockedTips) || !proof.lockedTips || proof.areaRatioRange?.length!==2
      || !proof.areaRatioRange.every(v=>positive(v) && Math.abs(v-1)<.000011)
      || !integer(proof.newVertices) || g.vertices!==base.vertices+proof.newVertices
      || !integer(proof.moved) || !integer(proof.oldVerticesMoved) || proof.oldVerticesMoved>proof.moved
      || proof.moved>g.vertices || proof.oldVerticesMoved>base.vertices || proof.moved===0
      || g.selfIntersections!==0 || !g.closed || g.components!==1 || g.minFaceMm2<=1e-7
      || g.euler!==base.euler || g.coincidentVertices!==base.coincidentVertices || pack.faces!==g.faces
      || !pending(pack) || pack.node!==rule.subject || pack.view!=='adjusted' || pack.layer!==model.layer) {
    throw new Error('Invalid stored neural adjustment');
  }
}

export function validatePieces(pieces,rows,subject) {
  if (!pending(pieces) || pieces.id!==subject || pieces.layer!=='nerve' || !rows.length
      || pieces.objects?.length!==rows.length || pieces.objects.some(({id,...p},i)=>
        id!==subject+'-small-'+p.component || !same(p,rows[i]) || p.component!==i+2
        || p.owner!==subject || !pending(p) || !integer(p.vertices) || p.vertices<3
        || !integer(p.faces) || !p.faces
        || !positive(p.areaMm2) || !integer(p.selfIntersections)
        || !Number.isFinite(p.maximum) || p.maximum<0 || p.bounds?.length!==2
        || !p.bounds.every(v=>v.length===3 && v.every(Number.isFinite))
        || !p.bounds[0].every((lo,j)=>lo<=p.bounds[1][j]))
      || !same(pieces.sheets,pieces.objects.filter(p=>p.vertices===3 && p.faces===2).map(p=>p.id))) {
    throw new Error('Fragment node or geometry does not match the source');
  }
}

function validateOriginal(item,source,fragments) {
  const {views,repair,geometry:g} = item;
  if (!pending(item) || !views.original || Object.keys(source).some(k=>!same(item[k],source[k]))) {
    throw new Error('Changed spinal source');
  }
  if (!repair) {
    if (Object.keys(views).length!==1 || item.layer==='nerve' || !g.closed || g.selfIntersections || g.components!==1
        || g.faces!==views.original.faces) throw new Error('Unexpected bone or organ variant');
    return;
  }
  if (item.layer!=='nerve' || item.mode!=='primary' || !views.cleaned
      || views.cleaned.faces!==repair.resultFaces || views.original.faces!==repair.sourceFaces
      || g.principal.faces!==repair.mainFaces || g.original.selfIntersections!==repair.sourceSelf
      || g.principal.selfIntersections!==repair.mainSelf || !g.cleaned.closed || g.cleaned.components!==1
      || g.cleaned.selfIntersections!==0 || g.cleaned.euler!==repair.resultEuler
      || g.forward.maximum>.11 || g.reverse.maximum>.001 || g.forward.p999>.002
      || fragments.length!==repair.fragments || Object.keys(views).length!==(fragments.length?4:2)
      || fragments.length && (!views.fragments || !views.principal || views.principal.faces!==repair.mainFaces
        || fragments.some((f,i)=>f.component!==i+2 || !pending(f) || !integer(f.faces) || !f.faces)
        || fragments.reduce((a,r)=>a+r.faces,0)!==views.fragments.faces
        || views.fragments.faces+views.principal.faces!==views.original.faces)) {
    throw new Error('Missing source components or invalid neural repair');
  }
}

export function checkSpinalSections(data,audit,link) {
  const targets=audit.comparisons.filter(p=>p.target);
  if (!pending(data) || data.subject!==audit.rule.subject || data.index!==link ||
    !data.items || targets.length!==Object.keys(data.items).length ||
    !unique(targets.map(p=>p.b))) throw new Error('Stale spinal profiles');
  for (const {a,b,measurements,alternative} of targets) {
    if (!Object.hasOwn(data.items,b) || alternative || a!==data.subject || !audit.rule.targets.includes(b)
        || !positive(measurements.cleaned.overlapMm3) || measurements.adjusted.overlapMm3!==0) {
      throw new Error('Invalid spinal section pair');
    }
    validateProfile(data.items[b],{rule:{bone:b},after:measurements.adjusted});
  }
  return data.items;
}

export function collectSpine({folders,selection,study,ref,validateObject,validateMeasurement,extra}) {
  const [spine,out,sections]=folders;
  const spec=json(selection,'spine.json'), info=json(spine,'spine.json'), audit=json(out,'spine-audit.json');
  const scenes=json(selection,'spine-scenes.json'), rule=json(selection,'spine-shift.json');
  if (!pending(spec) || !pending(info) || !pending(audit) || info.definition!==hash(selection,'spine.json')
      || info.reference!==hash(study,'segments.json') || audit.spine!==hash(spine,'spine.json')
      || audit.reference!==info.reference || audit.source!==info.definition
      || audit.definition!==hash(selection,'spine-shift.json') || !same(rule,audit.rule)
      || ['commit','source','mapSHA256','license','licenseUrl','dataset','credit'].some(k=>
        info[k]!==spec[k] || spec[k]!==ref[k])
      || info.models.length!==spec.models.length || !same(spec.sources,info.sources)
      || !Object.values(spec.sources).every(u=>u.startsWith('https://www.ncbi.nlm.nih.gov/books/'))) {
    throw new Error('Mismatched spinal study or reference release');
  }
  const models = new Map(ref.models.map(m=>[m.id,m]));
  function attach(folder,pack,k,mode) {
    const key='/inspection/'+pack.asset;
    if (pack.node!==k || pack.layer!==models.get(k).layer || pack.view!==mode || !integer(pack.faces)
        || !pack.faces || extra.has(key) || pack.bounds?.length!==2
        || !pack.bounds.every(v=>v.length===3 && v.every(Number.isFinite))
        || !pack.bounds[0].every((lo,i)=>lo<=pack.bounds[1][i])) throw new Error('Wrong spinal pack');
    extra.set(key,validateObject(folder,pack));
  }
  for (const [i,m] of info.models.entries()) {
    if (models.has(m.id) || !same(m.repair,spec.repairs[m.id])) throw new Error('Duplicate or altered selection');
    validateOriginal(m,spec.models[i],info.fragments.filter(f=>f.owner===m.id));
    models.set(m.id,m);
    for (const [mode,v] of Object.entries(m.views)) attach(spine,v,m.id,mode);
  }
  if (info.fragments.some(f=>!spec.repairs[f.owner]) || !scenes.length || !unique(scenes.map(p=>p.id))) {
    throw new Error('Incomplete spinal scenes');
  }
  for (const scene of scenes) validateSpineView(scene,models);
  validateShift(rule,audit.proof,models.get(rule.subject),audit.pack);
  attach(out,audit.pack,rule.subject,'adjusted');
  validatePieces(audit.pieces,info.fragments.filter(f=>f.owner===rule.subject),rule.subject);
  const supplemental='/inspection/'+audit.pieces.asset;
  if (extra.has(supplemental)) throw new Error('Repeated fragment bundle');
  extra.set(supplemental,validateObject(out,audit.pieces));
  const seen=new Set(), targets=new Set();
  for (const p of audit.comparisons) {
    validateSpinePair(p,models,rule,validateMeasurement);
    if (p.target) targets.add(p.b);
    seen.add([p.a,p.b].sort().join('/'));
  }
  for (const p of audit.fixedContacts) {
    validateMeasurement(p);
    const a=models.get(p.a), b=models.get(p.b);
    if (!p.hits || a?.mode!=='primary' || !['vein','artery','nerve'].includes(a.layer)
        || a.views || b?.layer!=='bone' || !b.views || p.alternative!==(b.mode==='comparison')) {
      throw new Error('Unknown additional bone comparison');
    }
    seen.add([p.a,p.b].sort().join('/'));
  }
  const tubes=ref.models.filter(m=>m.mode==='primary' && m.layer!=='bone').length;
  const count=ref.network.groups.primary.length+info.models.length, neural=Object.keys(spec.repairs).length;
  if (audit.boxMarginMm!==8 || audit.neuralTests!==neural*count-neural*(neural+1)/2
      || audit.fixedTests!==tubes*info.models.filter(m=>m.layer==='bone').length
      || seen.size!==audit.comparisons.length+audit.fixedContacts.length
      || targets.size!==rule.targets.length) throw new Error('Incorrect spinal measurement coverage');
  const profiles=sections && checkSpinalSections(json(sections,'spine-profiles.json'),audit,
    hash(out,'spine-audit.json'));
  return {models:info.models, sources:info.sources, scenes, audit, profiles};
}

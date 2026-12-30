// This module is used only by the local, read-only inspection packager.
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';

const read = (dir, file) => readFileSync(join(dir, file));
const digest = bytes => createHash('sha256').update(bytes).digest('hex');
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const ensure = ok => { if (!ok) throw new Error('Invalid tendon study'); };

export function validateNeckSeries(group, spec, indexed, validateMeasurement) {
  const {rows,comparisons,principalFaces,totalFaces,windowFaces,...saved} = group;
  const {subject,side,release,neighbors,controls} = spec;
  ensure(same(saved,spec) && spec.review === 'pending' && ['3.0','4.0'].includes(release)
    && ['right','left'].includes(side) && indexed.get(subject)?.layer === 'tendon'
    && indexed.get(subject).side === side && new Set([subject,...neighbors]).size === neighbors.length+1
    && rows.length === neighbors.length && comparisons.length === controls.length
    && [totalFaces,principalFaces,windowFaces.anterior,windowFaces.posterior].every(x=>Number.isSafeInteger(x)&&x>0)
    && windowFaces.anterior + windowFaces.posterior <= principalFaces && principalFaces <= totalFaces);
  for (const id of [subject,...neighbors]) {
    ensure(id.startsWith('BP3-') === (release==='3.0') && !id.startsWith('BP43-') &&
      [side,'midline'].includes(indexed.get(id)?.side));
  }
  rows.forEach((r,i)=>{
    const {a,b,review,principal,whole,anterior,posterior} = r;
    ensure(a===subject && b===neighbors[i] && review==='pending');
    for (const value of [principal,whole,anterior,posterior]) {
      ensure(same(Object.keys(value).sort(),['distance','hits','points']));
      validateMeasurement({...value,a,b,review});
    }
    ensure(anterior.hits+posterior.hits <= principal.hits && principal.hits <= whole.hits
      && principal.distance >= whole.distance - .000002
      && principal.distance <= Math.min(anterior.distance,posterior.distance) + .000002);
  });
  comparisons.forEach((row,i)=>{
    ensure(same([row.a,row.b],controls[i]) && neighbors.includes(row.a) && neighbors.includes(row.b)
      && indexed.get(row.a)?.layer==='muscle');
    validateMeasurement(row);
  });
}

export function validateNeckContacts(contacts, indexed, newIds, validateMeasurement) {
  const existing = new Map();
  for (const kind of ['whole','principal']) {
    const {pairs,metrics} = contacts[kind];
    ensure(same(Object.keys(metrics),['肌肉-肌肉','肌肉-骨骼','肌肉-血管神经','管-管']));
    const seen = new Set();
    for (const p of pairs) {
      const key = p.a + '/' + p.b;
      ensure(!seen.has(key) && [p.a,p.b].every(k=>k.startsWith('BP3-') && indexed.has(k))
        && (newIds.has(p.a)||newIds.has(p.b)) && p.hits>0 && Object.hasOwn(metrics,p.category));
      const x = indexed.get(p.a).layer, y = indexed.get(p.b).layer;
      ensure(x==='muscle' && p.category===(
        y==='muscle'?'肌肉-肌肉':y==='bone'?'肌肉-骨骼':['nerve','vessel'].includes(y)?'肌肉-血管神经':''));
      validateMeasurement(p);
      if (kind==='whole') existing.set(key,p.hits);
      else ensure(existing.get(key)>=p.hits);
      seen.add(key);
    }
    for (const [label,q] of Object.entries(metrics)) {
      ensure(Number.isSafeInteger(q.tested) && q.tested >= q.contacts &&
        q.contacts===pairs.filter(p=>p.category===label).length &&
        q.tested===contacts.whole.metrics[label].tested);
    }
  }
}

export function collectNeck({folder,selection,indexed,variants,validateObject,validateMeasurement,extra}) {
  const result = JSON.parse(read(folder,'neck.json'));
  const named = read(selection,'neck-surfaces.json'), series = read(selection,'neck-series.json');
  const spec = JSON.parse(named), visits = JSON.parse(series);
  ensure(digest(named)===result.labels && digest(series)===result.study &&
    [visits,result,spec].every(x=>x.review==='pending') && same(spec.manifests,result.manifests) &&
    variants.every(x=>x.trial.manifest===result.manifests[x.target]) &&
    same(spec.links,result.links) && spec.links.every(s=>/^https:\/\/(?:www|pubmed|pmc)\.ncbi\.nlm\.nih\.gov\//.test(s)) &&
    spec.models.length===result.models.length && result.models.length===23 &&
    visits.groups.length===3 && result.groups.length===visits.groups.length &&
    result.origin.dataset==='BodyParts3D 3.0' && result.origin.review==='pending');
  const lookup = new Map(indexed), fresh = new Set(), all = new Set();
  result.models.forEach((m,i)=>{
    const s = spec.models[i];
    ensure(Object.entries(s).every(([k,v])=>m[k]===v) && m.id==='BP3-'+m.element &&
      /^FMA\d+$/.test(m.element) && !all.has(m.id) && m.reuse===indexed.has(m.id) &&
      m.review==='pending' && m.zh && m.en && /^[0-9a-f]{64}$/.test(m.sourceSha256));
    all.add(m.id);
    if (m.reuse) {
      ensure(!m.asset && !m.objects && ['zh','en','layer'].every(k=>m[k]===indexed.get(m.id)[k]));
    } else {
      ensure(!lookup.has(m.id) && !extra.has('/inspection/'+m.asset) &&
        m.objects.length && m.objects.reduce((n,o)=>n+o.faces,0)===m.faces &&
        m.objects.every((o,j)=>o.id===(j?m.id+'-piece-'+(j+1):m.id) && o.isolated===(j>0) &&
          Number.isSafeInteger(o.faces) && o.faces>0 && (j?o.faces<=32:o.faces>32)));
      extra.set('/inspection/'+m.asset,validateObject(folder,m));
      fresh.add(m.id);
    }
    lookup.set(m.id,m);
  });
  ensure(fresh.size===20);
  result.groups.forEach((group,i)=>validateNeckSeries(group,visits.groups[i],lookup,validateMeasurement));
  validateNeckContacts(result.contacts,lookup,fresh,validateMeasurement);
  return result;
}

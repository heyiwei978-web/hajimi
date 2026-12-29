import {createHash} from 'node:crypto';
import {existsSync, readFileSync} from 'node:fs';

const root = new URL('../content/anatomy/body/', import.meta.url);
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const read = file => readFileSync(new URL(file, root), 'utf8');
const valid = value => /^[a-f0-9]{64}$/.test(value);
const layerNames = new Set(['bone', 'muscle', 'vessel', 'nerve', 'tendon', 'ligament', 'fascia', 'membrane', 'skin', 'organ', 'cartilage', 'dental', 'soft']);

export function regionalIndex(data, reference) {
  const earlier = reference.dataset === 'BodyParts3D 3.0';
  if (data.dataset !== reference.dataset || data.tree !== (earlier ? '20110915' : 'IS-A') ||
      (earlier && data.source !== reference.source) || data.review !== 'pending' ||
      data.license !== reference.license || data.credit !== reference.credit ||
      Object.entries(reference.inputs).some(([key, value]) => data.inputs[key] !== value)) {
    throw new Error('BP3D source release or rights changed');
  }
  const byId = new Map(), inventory = new Set(), names = new Set();
  const parts = data.parts.map(part => {
    const {id, en, zh, representation, review, layer, side, region, stage, bounds,
      depth, joint, vein, direction, sources, aliases, shapeFlags, volumeRatio, routeShiftMm} = part;
    const nameValid = earlier ?
      /^BP3-FMA\d+$/.test(id) && stage === 'comparison' && representation === id.slice(4) &&
      /^[a-z]+3$/.test(region) && sources.length === 1 && sources[0].element === representation &&
      sources[0].file === 'BodyParts3D_3.0_obj_95/' + representation + '.obj' :
      /^FMA\d+$/.test(id) && stage !== 'comparison' && !/3$/.test(region);
    if (!nameValid || !en || !zh || !representation || byId.has(id) || names.has(zh) ||
        review !== 'pending' || !layerNames.has(layer) || !stage || !region ||
        (!['left','right','midline','both'].includes(side) &&
          !(side === 'unspecified' && id === 'FMA61974' && stage === 'neuro' && sources[0]?.element === 'FJ1825')) ||
        (side === 'left' && !zh.startsWith('左')) || (side === 'right' && !zh.startsWith('右')) ||
        !sources.some(s => !s.held) || sources.some(s => !valid(s.sha256) || inventory.has(s.element)) ||
        bounds.length !== 2 || bounds.some(v => v.length !== 3 || v.some(n => !Number.isFinite(n))) ||
        (routeShiftMm != null && (layer !== 'vessel' || vein !== true || !Number.isFinite(routeShiftMm) ||
          routeShiftMm <= 0 || routeShiftMm > 1.5 || part.triangles !== part.displayTriangles)) ||
        (layer === 'muscle' && (!direction || Math.abs(Math.hypot(...direction)-1) > .001))) {
      throw new Error('Invalid regional part ' + id);
    }
    byId.set(id, part);
    names.add(zh);
    for (const s of sources) inventory.add(s.element);
    return {id, en, zh, representation, layer, side, region, stage, bounds, depth, joint,
      vein, direction, aliases, shapeFlags, volumeRatio, routeShiftMm, held: sources.some(s => s.held || s.isolatedFaces),
      otherRepresentations:[...new Set(sources.map(s => s.representation).filter(k => k && k !== representation))],
      elements: sources.filter(s => !s.held).map(s => s.element)};
  });
  const seen = new Set(), keys = new Set();
  const packs = data.models.map(entry => {
    const {key, sha256, glbSha256, bytes, packed, locality, glbBytes, layer, region,
      version, side, depth, parts: ids, triangles} = entry;
    if (key !== 'anatomy/v1/' + sha256 + '.glb.pack.gz' || keys.has(key) ||
        !valid(sha256) || !valid(glbSha256) || !Number.isSafeInteger(bytes) || bytes <= 0 || bytes > 3800000 ||
        !Number.isSafeInteger(glbBytes) || glbBytes <= 0 || glbBytes > 20000000 ||
        !ids.length || !['display','shared','source'].includes(version)) throw new Error('Invalid pack');
    keys.add(key);
    let sum = 0;
    for (const id of ids) {
      const p = byId.get(id);
      if (!p || p.layer !== layer || p.region !== region || p.side !== side || (p.depth || 'all') !== depth ||
          (layer !== 'muscle' && !p.routeShiftMm && version !== 'shared') ||
          (p.routeShiftMm && version === 'shared') ||
          (layer === 'muscle' && version === 'shared' && (!entry.sameSurfaces || p.triangles !== p.displayTriangles)) ||
          seen.has(id + version) || seen.has(id + 'shared') ||
          (version === 'shared' && (seen.has(id + 'source') || seen.has(id + 'display')))) {
        throw new Error('Mismatched pack ' + id);
      }
      sum += version === 'display' ? p.displayTriangles : p.triangles;
      seen.add(id + version);
    }
    if (sum !== triangles) throw new Error('Regional triangle count mismatch');
    return {sha256, bytes, packed, locality, glbBytes, layer, version, parts: ids};
  });
  for (const {id, layer, routeShiftMm} of parts) {
    const versions = (layer === 'muscle' || routeShiftMm) && !seen.has(id+'shared') ? ['display','source'] : ['shared'];
    if (versions.some(v => !seen.has(id + v))) throw new Error('Incomplete model set ' + id);
  }
  return {parts, packs, review: 'pending', credit: data.credit, license: data.license};
}

// Only bone selection groups. No joint pivots or movement assumptions.
export function regionalJoints(data, parts) {
  if (data.review !== 'pending' || !Array.isArray(data.groups)) throw new Error('Unreviewed grouping');
  const byId = new Map(parts.map(p => [p.id,p]));
  const ids = new Set();
  const groups = [];
  for (const group of data.groups) {
    const {id, zh, proximal, distal, context, side, axis, pivot, review} = group;
    const bones = [...proximal, ...distal, ...context];
    if (!/^(hip|shoulder|elbow|wrist)-(left|right)$/.test(id) || ids.has(id) ||
        id.split('-')[1] !== side || !zh?.startsWith(side === 'left' ? '左' : '右') ||
        !proximal.length || !distal.length || new Set(bones).size !== bones.length ||
        review !== 'pending' || axis !== null || pivot !== null) throw new Error('Invalid joint ' + id);
    ids.add(id);
    // Earlier phases can be reconstructed without subsequent stage anatomy.
    if (!id.startsWith('hip-') && !parts.some(p => p.stage === 'upper')) continue;
    if (bones.some(k => byId.get(k)?.side !== side || byId.get(k).layer !== 'bone')) {
      throw new Error('Unconfirmed side or unknown bone ' + id);
    }
    groups.push({id,zh,side,proximal,distal,context});
  }
  if (groups.length !== (parts.some(p => p.stage === 'upper') ? 8 : 2)) {
    throw new Error('Missing joint groups');
  }
  return groups;
}

function checkLabels(manifest, prefix) {
  for (const stage of new Set(manifest.parts.map(p => p.stage))) {
    if (!/^[a-z]+$/.test(stage)) throw new Error('Unexpected region name');
    const lines = read(prefix + stage + '.tsv').trimEnd().split(/\r?\n/);
    const expected = manifest.parts.filter(p => p.stage === stage);
    if (lines.length !== expected.length+1 || expected.some((p, i) => {
      const src = {...p, elements: p.sources.map(s => s.element).join(',')};
      return lines[0].split('\t').map(k => src[k] || '').join('\t') !== lines[i+1];
    })) throw new Error('Rebuild changed anatomy table ' + stage);
  }
}

// The older release is an independent study. An explicit namespace and
// release-specific metadata prevent it being treated as extra 4.0 limbs.
export function companionIndex(other, reference, limb) {
  const comparison = {dataset:'BodyParts3D 3.0',source:limb.bodyParts3D,
    inputs:limb.inputs,credit:reference.credit,license:limb.license};
  return regionalIndex(other, comparison);
}

export function regionalCatalog(reference) {
  const manifest = JSON.parse(read('manifest.json'));
  checkLabels(manifest,'');
  const index = regionalIndex(manifest, reference);
  const models = manifest.models.slice();
  if (existsSync(new URL('comparison/manifest.json',root))) {
    const other = JSON.parse(read('comparison/manifest.json'));
    const sibling = companionIndex(other,reference,JSON.parse(read('../context/limb.json')));
    checkLabels(other,'comparison/');
    index.parts.push(...sibling.parts);
    index.packs.push(...sibling.packs);
    models.push(...other.models);
    if (new Set(index.packs.map(p => p.sha256)).size !== index.packs.length ||
        new Set(index.parts.map(p => p.id)).size !== index.parts.length) throw new Error('Study collision');
  }
  return {index,models};
}

// This is navigation metadata only. Bind it to both complete pack inventories
// so a stale location can never silently focus a different surface revision.
export function checkCrossings(data, index) {
  if (![1,2].includes(data.version) || data.index !== sha(JSON.stringify(index.packs.map(p => p.sha256))) ||
      !Array.isArray(data.pairs) || !data.pairs.length) throw new Error('Wrong crossing catalogue');
  const known = new Map(index.parts.map(p => [p.id,p]));
  const seen = new Set();
  const tube = layer => layer === 'vessel' || layer === 'nerve';
  for (const row of data.pairs) {
    const [a,b,kind,before,after,sites] = row;
    const x = known.get(a), y = known.get(b), id = [a,b].sort().join('~');
    if (!Array.isArray(row) || row.length !== 6 || !x || !y || a === b || seen.has(id) ||
        (x.stage === 'comparison') !== (y.stage === 'comparison') ||
        !Number.isInteger(kind) || kind < 0 || kind > 7 ||
        !Number.isSafeInteger(before) || before < 0 || !Number.isSafeInteger(after) || after < 1 ||
        !Array.isArray(sites) || !sites.length) throw new Error('Invalid crossing pair ' + id);
    const [p,q] = [x.layer,y.layer];
    const family = [
      p === 'muscle' && q === 'muscle',p === 'muscle' && q === 'bone',
      p === 'muscle' && tube(q),tube(p) && tube(q),tube(p) && q === 'bone',
      q === 'skin',x.stage === 'pelvic' || y.stage === 'pelvic',p === 'organ' && q === 'organ'
    ];
    if (!family[kind]) throw new Error('Crossing tissues disagree ' + id);
    seen.add(id);
    let total = 0;
    for (const box of sites) {
      const degenerate = data.version === 2 && box?.length === 8 && box[7] === 0;
      if (!Array.isArray(box) || (!degenerate && box.length !== (data.version === 2 ? 10 : 7)) ||
          !box.every(Number.isSafeInteger) || box[0] < 1 ||
          box[0] > after) throw new Error('Invalid triangle count ' + id);
      total += box[0];
      for (let i=0;i<3;i++) {
        const lo = box[i+1], hi = box[i+4];
        if (data.version === 2 && !degenerate && (box[7+i] < 100*lo || box[7+i] > 100*hi)) {
          throw new Error('Invalid review point ' + id);
        }
        if (lo > hi || [x,y].some(part => lo < part.bounds[0][i]*10000 - 25 ||
            hi > part.bounds[1][i]*10000 + 25)) throw new Error('Crossing outside objects ' + id);
      }
    }
    if (total !== after) throw new Error('Incomplete crossing index ' + id);
  }
  return data;
}

// Strictly data-driven. Regional anatomy can direct a search to the teaching
// scene, but the scene itself keeps different IDs, geometry and coordinates.
export function searchGuides(tsv, regional, limb) {
  const lines = tsv.trimEnd().split(/\r?\n/);
  if (lines.shift() !== 'type\tterms\ttargets\tnote') throw new Error('Search guide header changed');
  const legs = limb.filter(p => p.layer === 'vessel' || p.layer === 'nerve').map(({id,zh,en,side}) => {
    if (!/^[A-Z][A-Z0-9]{2,9}$/.test(id) || !zh || !en || side !== 'right') {
      throw new Error('Unrecognized teaching reference');
    }
    return [id,zh,en];
  });
  const ids = new Set(legs.map(row => row[0]));
  const byId = new Map(regional.map(p => [p.id,p]));
  const seen = new Set();
  if (ids.size !== legs.length) throw new Error('Duplicate teaching ID');
  const guides = lines.map(line => {
    const fields = line.split('\t');
    const [type,keys,targets,note] = fields;
    if (fields.length !== 4 || !['leg','missing','related','comparison'].includes(type) ||
        !keys || !note || note.length > 110) throw new Error('Invalid search guide');
    const terms = keys.split('|'), links = targets ? targets.split(' ') : [];
    for (const term of terms) {
      if (!term || term !== term.trim().toLowerCase() || seen.has(term)) throw new Error('Invalid term ' + term);
      seen.add(term);
    }
    if ((type === 'missing') !== !links.length || new Set(links).size !== links.length ||
        (type === 'leg' && (links.length !== 1 || !ids.has(links[0])))) throw new Error('Invalid guide target');
    if (type !== 'leg') {
      for (const target of links) {
        const item = byId.get(target);
        if (!item || (item.stage === 'comparison') !== (type === 'comparison')) {
          throw new Error('Unlisted or mixed study target ' + target);
        }
      }
    }
    return [terms,note,type === 'leg' ? [] : links,type === 'leg' ? links[0] : null];
  });
  return {legs,guides};
}

export function publishRegional(emit, reference) {
  if (!existsSync(new URL('manifest.json', root))) return null;
  const {index} = regionalCatalog(reference);
  if (existsSync(new URL('search-guides.tsv',root))) {
    index.lookup = searchGuides(read('search-guides.tsv'),index.parts,JSON.parse(read('../context/limb.json')).parts);
  }
  if (existsSync(new URL('joints.json', root))) {
    index.joints = regionalJoints(JSON.parse(read('joints.json')),index.parts);
  }
  if (existsSync(new URL('surface-colors.json', root))) {
    const colors = JSON.parse(read('surface-colors.json'));
    for (const p of index.parts) {
      if (!Object.hasOwn(colors,p.id)) continue;
      const [hex,alpha] = colors[p.id];
      if (!/^[0-9a-f]{6}$/.test(hex) || !Number.isInteger(alpha) || alpha < 1 || alpha > 100 ||
          !['soft','organ','dental','skin'].includes(p.layer)) throw new Error('Invalid tissue tone ' + p.id);
      p.color = parseInt(hex,16);
      if (alpha !== 100) p.alpha = alpha;
    }
  }
  for (const prefix of ['','comparison/']) {
    const file = prefix + 'course-flags.json';
    if (!existsSync(new URL(file, root))) continue;
    const byId = new Map(index.parts.map(p => [p.id,p]));
    for (const [key, course] of Object.entries(JSON.parse(read(file)))) {
      const p = byId.get(key);
      if (!p || !['vessel','nerve'].includes(p.layer) || (p.stage === 'comparison') !== !!prefix) {
        throw new Error('Invalid route note ' + key);
      }
      for (const variant of ['source','display']) {
        const links = course[variant];
        if (!Array.isArray(links) || links.length !== 2 || links.some((ids,i) =>
          !Array.isArray(ids) || new Set(ids).size !== ids.length || ids.some(id =>
            byId.get(id)?.layer !== (i ? 'muscle' : 'bone') ||
            (byId.get(id).stage === 'comparison') !== !!prefix))) throw new Error('Invalid contact ' + key);
      }
      p.course = course;
    }
  }
  if (existsSync(new URL('review-notes.json', root))) {
    const cautions = JSON.parse(read('review-notes.json'));
    for (const p of index.parts) {
      if (!Object.hasOwn(cautions,p.id)) continue;
      const note = cautions[p.id];
      if (typeof note !== 'string' || !note.trim() || note.length > 180 ||
          (note.match(/FJ\d+M?/g) || []).some(k => !p.elements.includes(k))) throw new Error('Invalid source note ' + p.id);
      p.reviewNote = note;
    }
  }
  if (existsSync(new URL('lateral-notes.tsv', root))) {
    const notes = read('lateral-notes.tsv').trimEnd().split(/\r?\n/);
    if (notes.shift() !== 'id\tnote') throw new Error('Invalid lateral notes header');
    const used = new Set();
    const byId = new Map(index.parts.map(p => [p.id,p]));
    for (const row of notes) {
      const fields = row.split('\t');
      const [id,note] = fields;
      if (fields.length !== 2 || !note || note.length > 120 || used.has(id)) {
        throw new Error('Invalid lateral note ' + id);
      }
      used.add(id);
      const part = byId.get(id);
      if (!part) continue; // Earlier reconstructions can omit a later study.
      if (part.side !== 'left' && part.side !== 'right') throw new Error('Unpaired side ' + id);
      part.reviewNote ||= note + '。';
    }
  }
  if (existsSync(new URL('alternatives.json', root))) {
    const byId = new Map(index.parts.map(p => [p.id,p]));
    const paired = new Set();
    index.alternatives = JSON.parse(read('alternatives.json')).filter(pair => {
      const [a,b] = pair.map(k => byId.get(k));
      if (!a && !b) return false;
      if (pair.length !== 2 || !a || !b || a.layer !== 'muscle' || b.layer !== 'tendon' ||
          a.region !== b.region || a.side !== b.side || pair.some(k => paired.has(k))) {
        throw new Error('Invalid comparison surfaces');
      }
      pair.forEach(k => paired.add(k));
      return true;
    });
  }
  const url = emit('body-catalog.json', JSON.stringify(index));
  const module = emit('body-study.js', read('../../../js/anatomy-body.mjs'));
  const verification = new URL('r2-verification.json', root);
  const ready = existsSync(verification) &&
    JSON.parse(read('r2-verification.json')).index === sha(JSON.stringify(index.packs.map(p => p.sha256)));
  let crossings;
  if (existsSync(new URL('crossings.json', root))) {
    const data = checkCrossings(JSON.parse(read('crossings.json')),index);
    crossings = emit('body-crossings.json', JSON.stringify(data));
  }
  return {url, module, ready, crossings};
}

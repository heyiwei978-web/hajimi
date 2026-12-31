import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {test} from 'node:test';
import {gunzipSync, gzipSync} from 'node:zlib';
import {reorder} from '../js/anatomy-transport.mjs';

const read = name => readFileSync(new URL('../content/anatomy/' + name, import.meta.url));
const manifest = name => JSON.parse(read(name + '.json'));
const digest = data => createHash('sha256').update(data).digest('hex');
const base = manifest('spl/manifest');
const supplement = manifest('spl/teaching');
const context = manifest('context/manifest');
const plates = manifest('plates');
const limb = manifest('context/limb');
const geometry = supplement.parts.filter(p => !p.parent);
const landmarks = supplement.parts.filter(p => p.parent);

function open(folder, model, notice) {
  const data = read(folder + '/' + model.file);
  assert.equal(digest(data), model.sha256);
  assert.equal(data.length, model.bytes);
  const bytes = gunzipSync(data);
  assert.equal(bytes.length, model.glbBytes);
  assert.equal(digest(bytes), model.glbSha256);
  const size = bytes.readUInt32LE(12);
  const info = JSON.parse(bytes.subarray(20, 20+size));
  assert.equal(info.asset.copyright, notice);
  const result = new Map();
  for (const node of info.nodes) {
    const prim = info.meshes[node.mesh].primitives[0];
    const accessor = info.accessors[prim.attributes.POSITION];
    const start = 28 + size + info.bufferViews[accessor.bufferView].byteOffset;
    const vertex = index => [0,1,2].map(k => 1000*bytes.readFloatLE(start+12*index+4*k));
    const indices = info.accessors[prim.indices];
    const wide = indices.componentType === 5125;
    const offset = 28 + size + info.bufferViews[indices.bufferView].byteOffset;
    for (let i = 0; i < indices.count; i++) {
      const id = wide ? bytes.readUInt32LE(offset + 4*i) : bytes.readUInt16LE(offset + 2*i);
      assert.ok(id < accessor.count);
    }
    result.set(node.name, {vertex, count: accessor.count, triangles: indices.count/3,
      digest: digest(bytes.subarray(start, start+12*accessor.count))});
  }
  assert.equal(result.size, info.nodes.length);
  return result;
}

test('补建片层保持独立命名和研究许可，关节面标志必须落在真实源顶点上', () => {
  assert.equal(supplement.review, 'pending');
  assert.equal(supplement.splArchiveSha256, base.archiveSha256);
  assert.equal(supplement.notice, base.notice);
  assert.equal(geometry.length, 57);
  assert.equal(geometry.filter(p => p.id.startsWith('ED')).length, 42);
  assert.equal(landmarks.length, 33);
  const meshes = open('spl', supplement.model, base.notice);
  assert.deepEqual([...meshes.keys()], geometry.map(p => p.id));
  assert.equal(new Set([...meshes.values()].map(m => m.digest)).size, geometry.length);
  assert.ok(Object.values(base.mobile).reduce((n,p) => n+(p.bytes||0), supplement.model.bytes) < 5000000);
  const layers = new Set(base.parts.map(p => p.layer));
  for (const layer of layers) {
    for (const [key, mesh] of open('spl', base.native[layer], base.notice)) meshes.set(key, mesh);
  }
  const vertices = new Map();
  const key = xyz => xyz.map(k => Math.round(k*100)).join('/');
  const point = (id, xyz) => {
    const source = meshes.get(id);
    assert.ok(source);
    if (!vertices.has(id)) {
      const keys = new Set();
      for (let i = 0; i < source.count; i++) keys.add(key(source.vertex(i)));
      vertices.set(id, keys);
    }
    if (vertices.get(id).has(key(xyz))) return;
    // A rounded coordinate at a bin edge must still coincide within 0.001 mm.
    for (let i = 0; i < source.count; i++) {
      if (Math.hypot(...source.vertex(i).map((v,k) => v-xyz[k])) < .001) return;
    }
    assert.fail('Unknown source location ' + id);
  };
  for (const p of supplement.parts) {
    assert.equal(p.side, 'left');
    assert.equal(p.review, 'pending');
    if (p.parent) {
      assert.ok(!meshes.has(p.id));
      point(p.parent, p.positionMm);
      continue;
    }
    assert.match(supplement.references[p.reference], /^https:\/\//);
    const mesh = meshes.get(p.id);
    assert.equal(mesh.triangles, p.triangles);
    if (p.checkedSamples === 0) {
      assert.ok(['GDPT','GDFA','GDJC'].includes(p.id));
      assert.equal(p.minGuardMm, null);
    } else assert.ok(p.minGuardMm >= 0 && p.maxCorrectionMm < 5);
    for (const {vertex, sourceMm, label, gapMm} of p.anchors) {
      point(label, sourceMm);
      const distance = Math.hypot(...mesh.vertex(vertex).map((v,k) => v-sourceMm[k]));
      assert.ok(Math.abs(distance-gapMm) < .001);
    }
  }
});

test('大学右膝对照与 SPL 隔离，图版遗漏、定位和替代标本分别核算', () => {
  assert.equal(context.review, 'pending');
  assert.equal(context.license, 'https://creativecommons.org/licenses/by/4.0/');
  assert.equal(context.archiveSha256, '0c6c7fa81329dba949e00c7d99de37afef0352368eb5b386eb8034ec0b66ec86');
  const models = open('context', context.model, context.notice);
  assert.equal(models.size, 32);
  assert.ok(context.model.bytes < 5e6);
  for (const part of context.parts) {
    assert.equal(part.review, 'pending');
    assert.equal(part.side, 'right');
    assert.equal(models.get(part.id).triangles, part.triangles);
    assert.ok(part.vertexErrorMm[1] < .5);
    assert.match(part.file, /\.stl$/);
  }
  const left = new Set([...base.parts, ...supplement.parts].map(p => p.id));
  assert.equal(plates.review, 'pending');
  assert.deepEqual(plates.plates.map(p => p.n), [493,494,495,496,497,498,499]);
  for (const row of plates.plates) {
    assert.equal(row.page, row.n+41);
    assert.equal(row.pdf, row.n+57);
    assert.equal(new Set(row.ids).size, row.ids.length);
    assert.ok([...row.ids, ...row.related].every(id => left.has(id) && !models.has(id)));
    assert.ok(Object.values(row.extra).every(id => models.has(id)));
  }
  for (const [name, entry] of Object.entries(manifest('projections'))) {
    const image = read(entry.file);
    assert.equal(digest(image), entry.sha256);
    assert.ok(image.includes(name === 'limb' ? limb.notice : name === 'context' || name === 'leg' ? context.notice : base.notice));
  }
});

test('同侧右下肢从髋至足按原坐标共用 32 项并新增 35 项，不重复标签', () => {
  const extra = manifest('context/leg');
  const all = [...context.parts, ...extra.parts];
  for (const key of ['source','file','license','review','side','archiveSha256','transform','notice']) {
    assert.equal(extra[key], context[key]);
  }
  assert.equal(extra.shared.sha256, context.model.sha256);
  assert.ok(extra.model.bytes + context.model.bytes <= 5e6);
  assert.equal(new Set(all.map(p => p.file)).size, 67);
  assert.equal(new Set(all.map(p => p.sha256)).size, 67);
  assert.deepEqual(all.map(p => p.id), Array.from({length: 67}, (_,i) => 'UM' + (i+1)));
  assert.deepEqual(all.reduce((counts, {layer}) => {
    counts[layer] = (counts[layer] || 0) + 1;
    return counts;
  }, {}),
    {bone:13, cartilage:4, meniscus:1, ligament:5, tendon:2, muscle:42});
  const meshes = open('context', extra.model, context.notice);
  assert.equal(meshes.size, 35);
  for (const part of extra.parts) {
    assert.equal(part.review, 'pending');
    assert.equal(part.side, 'right');
    assert.match(part.sha256, /^[\da-f]{64}$/);
    assert.ok(part.sourceTriangles >= part.triangles && part.vertexErrorMm[1] < .5);
    const mesh = meshes.get(part.id);
    assert.equal(mesh.triangles, part.triangles);
    // Test actual GLB extrema against the LPS source. Mirroring, moving to a
    // local origin or swapping posterior/superior coordinates must all fail.
    const [lo,hi] = part.boundsLPS;
    const min = [Infinity,Infinity,Infinity], max = [-Infinity,-Infinity,-Infinity];
    for (let i=0; i<mesh.count; i++) {
      const pos = mesh.vertex(i);
      for (let k=0; k<3; k++) {
        min[k] = Math.min(min[k], pos[k]);
        max[k] = Math.max(max[k], pos[k]);
      }
    }
    const source = [lo[0],lo[2],-hi[1],hi[0],hi[2],-lo[1]];
    assert.ok([...min,...max].every((v,k) => Math.abs(v-source[k]) < .5), part.id);
  }
  assert.match(all[40].zh, /合并/);
  assert.match(all[66].file, /Tendon_Archilles/);
  assert.equal(all[66].zh, '跟腱');
  assert.ok(manifest('projections').leg);
});

test('右腿图谱按跖列补足 14 块趾骨，异源模板与教学路径不重复原分割', () => {
  const extra = manifest('context/leg');
  const augmented = [...context.parts, ...extra.parts].filter(p => p.id !== 'UM41').concat(limb.parts);
  assert.equal(augmented.length, 256);
  assert.equal(new Set(augmented.map(p => p.id)).size, 256);
  assert.equal(limb.review, 'pending');
  assert.equal(limb.license, context.license);
  assert.deepEqual(limb.um, [context.model.glbSha256, extra.model.glbSha256]);
  assert.match(limb.notice, /BodyParts3D/);
  assert.ok(limb.notice.includes(context.notice));
  const all = Object.values(limb.models).flatMap(m => [...open('context', m, limb.notice)]);
  assert.equal(all.length, limb.parts.length + limb.retractions.length);
  const meshes = new Map(all);
  assert.equal(new Set(all.map(([,m]) => m.digest)).size, all.length);
  const ids = prefix => limb.parts.filter(p => p.id.startsWith(prefix));
  assert.deepEqual(['MT','PH','SE','TN','LG','RT','SH','BU','AR','VE','NR'].map(k => ids(k).length),
    [5,14,2,22,28,5,9,4,36,26,39]);
  assert.equal(new Set(ids('PH').map(p => p.fma)).size, 14);
  assert.deepEqual(ids('PH').map(p => p.id), ['PH11','PH13', ...[2,3,4,5].flatMap(n => [1,2,3].map(i => 'PH'+n+i))]);
  for (const part of limb.parts) {
    assert.equal(part.review, 'pending');
    assert.equal(part.side, 'right');
    assert.ok(part.plates.length && part.plates.every(n => n >= 470 && n <= 529));
    assert.equal(meshes.get(part.id).triangles, part.triangles);
    if (part.kind === 'component') assert.equal(part.parentSource, 'UM41');
    else if (part.kind === 'template') {
      assert.match(part.sha256, /^[0-9a-f]{64}$/);
      assert.ok(part.scale > 0 && part.reference && part.fma && part.sourceTriangles >= part.triangles);
    } else {
      assert.equal(part.insideBoneSamples, 0);
      assert.equal(part.samples, meshes.get(part.id).count + part.triangles);
      assert.equal(part.vein, part.id.startsWith('VE'));
      assert.ok(part.note && part.runs.length);
      assert.ok(part.runs.every(r => r.stations >= 7 && r.controlsMm.length >= 2));
    }
  }
  // Check distal direction and laterality on decoded geometry.
  const centre = id => {
    const {vertex, count} = meshes.get(id);
    const xyz = [0,0,0];
    for (let i=0; i<count; i++) vertex(i).forEach((x,j) => { xyz[j] += x/count; });
    return xyz;
  };
  assert.ok(centre('PH13')[0] > centre('PH53')[0]);
  for (let n=1; n<=5; n++) {
    const path = ['MT'+n, ...ids('PH'+n).map(p => p.id)].map(centre);
    assert.ok(path.slice(1).every((p,i) => p[1] < path[i][1]));
  }
  assert.deepEqual(limb.retractions.map(p => p.id), ['UM62','UM63','UM65','UM66','UM64']);
  const um = open('context', extra.model, context.notice);
  for (const p of limb.retractions) {
    const source = um.get(p.id), teaching = meshes.get(p.id);
    assert.equal(p.review, 'pending');
    assert.equal(teaching.count, source.count);
    assert.equal(teaching.triangles, source.triangles);
    assert.notEqual(teaching.digest, source.digest);
    assert.ok(p.volumeRatio > .83 && p.peakMm < 12);
  }
  assert.equal(ids('TN').flatMap(p => p.runs.filter(r => r.muscle && r.contactRing === 2)).length, 24);
  assert.deepEqual(ids('NR').filter(p => p.target).map(p => p.target).sort(), ['UM62','UM63','UM65','UM66']);
  for (const digit of [1,2,3,4,5]) {
    const groups = limb.parts.filter(p => p.digit === digit);
    assert.deepEqual(groups.map(p => p.id), ['ARD','NRD','VED'].map(s => s + digit));
    assert.deepEqual(groups.map(p => p.runs.length), [2,8,2]);
    assert.ok(groups.every(p => p.references.length && p.angle === 'plantar' && p.zone === 'foot'));
  }
  assert.ok(manifest('projections').limb);
});

test('右足背和踝部按图版分层，检查实际网格的分叉、附着与腱鞘', () => {
  const parts = new Map(limb.parts.map(p => [p.id, p]));
  const meshes = new Map(Object.values(limb.models).flatMap(m => [...open('context', m, limb.notice)]));
  const centre = (id, index, ring) => {
    const {runs} = parts.get(id);
    const n = runs[index].stations;
    const i = ring < 0 ? n + ring : ring;
    assert.ok(i >= 0 && i < n, id);
    const start = 12*(i + runs.slice(0,index).reduce((s,r) => s+r.stations, 0));
    const average = [0,0,0];
    for (let j = 0; j < 12; j++) meshes.get(id).vertex(start+j).forEach((v,k) => { average[k] += v/12; });
    return average;
  };
  const gap = (a,b) => Math.hypot(...a.map((x,i) => x-b[i]));
  let joins = 0, rims = 0;
  for (const [id,p] of parts) {
    if (!p.runs) continue;
    let count = 0;
    for (const [index,r] of p.runs.entries()) {
      count += (r.host ? 20 : 12)*r.stations;
      for (const j of r.joins || []) {
        assert.ok(gap(centre(id,index,j.at), centre(j.parent,j.run,j.ring)) < .001, id);
        joins++;
      }
      if (r.host) {
        assert.equal(p.layer, 'sheath');
        assert.equal(r.rings[1]-r.rings[0]+1, r.stations);
        for (const i of [0,1]) assert.ok(gap(centre(r.host,0,r.rings[i]), r.controlsMm[i]) < .001, id);
      }
      for (const [i,bone] of (r.attachments || []).entries()) {
        if (!bone) continue;
        assert.ok(/^(UM|MT)/.test(bone) && r.rimGapMm[i] > 0 && r.rimGapMm[i] < .4, id);
        rims++;
      }
    }
    assert.equal(meshes.get(id).count, count, id);
  }
  assert.equal(joins, 96);
  assert.equal(rims, 85);
  assert.deepEqual(parts.get('LGATF').runs[0].attachments, ['UM3','UM34']);
  assert.deepEqual(parts.get('LGCF').runs[0].attachments, ['UM3','UM35']);
  assert.deepEqual(parts.get('LGTTN').runs[0].attachments, ['UM2','UM36']);
  assert.equal(parts.get('RTEI').runs.length, 3);
  assert.deepEqual(parts.get('SHPC').hosts, ['TNPL','TNPB']);
  assert.equal(parts.get('NRMB').motorTarget, 'UM64');
  assert.deepEqual(parts.get('ARPN').runs.map(r => r.joins[0].parent),
    [1,2,3,4,5].flatMap(i => ['ARD'+i, 'ARD'+i]));
  for (const [i,pair] of [['NRDC','NRDD'],['NRDD','NRCW'],['NRCW','NRDC'],['NRDC','NRCW'],['NRCW','NRLD']].entries()) {
    const groups = limb.parts.filter(p => p.dorsalDigit === i+1);
    assert.deepEqual(groups.map(p => p.id), ['ARX','VEX','NRX'].map(prefix => prefix+(i+1)));
    assert.ok(groups.every(p => p.angle === 'dorsal' && p.runs.length === 2 && p.references.length));
    assert.deepEqual(groups[2].runs.map(r => r.joins[0].parent), pair);
  }
});

test('体表四区共用接缝，只来自教学右下肢，保留开口和待审标记', () => {
  const skin = manifest('context/skin');
  const meshes = open('context', skin.model, skin.notice);
  assert.equal(skin.license, limb.license);
  assert.equal(skin.review, 'pending');
  assert.equal(skin.side, 'right');
  assert.ok(skin.notice.includes(limb.notice));
  assert.match(skin.notice, /not measured skin/);
  for (const m of [context.model, manifest('context/leg').model, ...Object.values(limb.models)]) {
    assert.equal(skin.inputs[m.file], m.glbSha256);
  }
  assert.equal(skin.audit.outside, 0);
  assert.ok(skin.audit.vertexAndFaceCentres > 900000);
  assert.ok(skin.audit.proximalBoundaryEdges > 0);
  assert.deepEqual([...meshes.keys()], ['SKTH', 'SKKN', 'SKCA', 'SKFT']);
  let lower;
  for (const p of skin.parts) {
    const m = meshes.get(p.id);
    assert.equal(p.layer, 'skin');
    assert.equal(p.review, 'pending');
    assert.equal(p.triangles, m.triangles);
    const points = Array.from({length: m.count}, (_,i) => m.vertex(i));
    const ring = y => new Set(points.filter(v => Math.abs(v[1]-y) < .0001).map(v => v.join()));
    if (lower) assert.deepEqual(ring(p.boundsMm[1][1]), lower);
    lower = ring(p.boundsMm[0][1]);
    if (p.id !== 'SKFT') assert.ok(lower.size > 40);
  }
});

test('右腿含按需皮肤的五个传输包逐字节还原到标准 GLB，总和不超过 5 MB', () => {
  const files = [context.model, manifest('context/leg').model, ...Object.values(limb.models), manifest('context/skin').model];
  let bytes = 0;
  for (const file of files) {
    const glb = gunzipSync(read('context/'+file.file));
    const packed = gzipSync(reorder(glb, false), {level:9});
    bytes += packed.length;
    assert.equal(digest(reorder(gunzipSync(packed), true)), file.glbSha256);
  }
  assert.ok(bytes <= 5000000);
});

test('图版去重保留 120 项，示意线、薄层及方位不可计为分割或独立实测组织', () => {
  const guides = supplement.parts.filter(p => p.guideType);
  const ids = [...new Set(plates.plates.flatMap(p => p.ids))];
  assert.equal(ids.length, 120);
  for (const [prefix, n] of Object.entries({SPL:40, ED:38, LM:27, GD:15})) {
    assert.equal(ids.filter(id => id.startsWith(prefix)).length, n);
  }
  assert.equal(plates.plates.at(-1).outside.length, 17);
  assert.equal(guides.length, 15);
  for (const part of guides) {
    assert.ok(part.id.startsWith('GD') && !part.parent && part.anchors.length);
    assert.ok(plates.plates.find(p => p.n === part.plate).ids.includes(part.id));
    assert.match(part.method, /not a measured tissue/);
    if (['GDPF','GDPR','GDCF'].includes(part.id)) assert.deepEqual(part.overlaySamplesByLabel, {});
    if (part.layer === 'vessel') {
      assert.ok(Object.keys(part.overlaySamplesByLabel).every(id => ['SPL9','SPL24'].includes(id)));
    }
    assert.ok(part.evidence && part.note && part.citations.length);
    for (const key of part.citations) assert.match(supplement.references[key], /^https:\/\//);
  }
  const guide = id => guides.find(p => p.id === id);
  assert.ok(['GDBL','GDBS'].every(id => guide(id).anchors.some(a => a.label === 'SPL15')));
  assert.ok(guide('GDOF').anchors.some(a => a.label === 'SPL34'));
  assert.equal(guide('GDJC').guideType, 'boundary');
  assert.deepEqual(guides.filter(p => p.guideType === 'variant').map(p => p.id).sort(), ['GDCF','GDPR']);
});

test('教学边缘校正逐顶点核查，原骨、软骨和半月板不移位，断面和附着定位保留', () => {
  const info = manifest('spl/edges');
  assert.equal(info.review, 'pending');
  assert.equal(info.model, supplement.model.sha256);
  assert.equal(info.source, base.archiveSha256);
  for (const quality of ['mobile', 'native']) {
    const asset = info[quality];
    const bytes = read('spl/' + asset.file);
    const data = gunzipSync(bytes);
    assert.equal(asset.bytes, bytes.length);
    assert.equal(digest(bytes), asset.sha256);
    assert.equal(data.length, asset.glbBytes);
    assert.equal(digest(data), asset.glbSha256);
    const start = 4 + data.readUInt32LE(0);
    const header = JSON.parse(data.subarray(4, start));
    assert.equal(header.notice, base.notice);
    assert.deepEqual(header.parts, asset.parts);
    assert.equal(header.stepMm, info.stepMm);
    assert.equal(Object.keys(header.parts).length, 48);
    const layers = new Set(base.parts.map(p => p.layer));
    let end = start;
    let download = asset.bytes + supplement.model.bytes;
    for (const layer of layers) {
      download += base[quality][layer].bytes;
      const meshes = open('spl', base[quality][layer], base.notice);
      for (const [key, mesh] of meshes) {
        const row = header.parts[key], offset = start + row.offset;
        assert.equal(row.vertices, mesh.count);
        assert.equal(offset%4, 0);
        for (let i = 0; i < row.pairs; i++) {
          const indices = [0, 4].map(d => data.readUInt32LE(offset + i*8 + d));
          assert.notEqual(indices[0], indices[1]);
          assert.ok(indices.every(k => k < mesh.count));
          assert.deepEqual(...indices.map(mesh.vertex));
        }
        assert.ok(row.omit.every(i => layer === 'tendon' && i >= 0 && i < mesh.triangles));
        assert.equal(new Set(row.omit).size, row.omit.length);
        const afterPairs = offset + row.pairs*8;
        end = Math.max(end, afterPairs + (row.deltas ? 3*mesh.count : 0));
        if (['bone','cartilage','meniscus'].includes(layer)) {
          assert.equal(row.deltas, false);
          assert.equal(row.maxMm, 0);
          continue;
        }
        const anchors = supplement.parts.flatMap(p => (p.anchors || [])
          .filter(a => a.label === key).map(a => a.sourceMm));
        let max = 0;
        for (let i = 0; i < mesh.count; i++) {
          const j = afterPairs + 3*i;
          const shift = Math.hypot(data.readInt8(j), data.readInt8(j+1), data.readInt8(j+2))*header.stepMm;
          if (!shift) continue;
          max = Math.max(max, shift);
          const [x,y,z] = mesh.vertex(i);
          assert.ok(Math.abs(y) < 56.5);
          assert.ok(anchors.every(a => Math.hypot(x-a[0],y-a[1],z-a[2]) >= 1.5));
        }
        assert.ok(max <= .15 && max < info.guardMm && Math.abs(max-row.maxMm) < .000001);
      }
    }
    if (quality === 'mobile') assert.ok(download <= 5000000);
    assert.equal(end, data.length);
  }
});

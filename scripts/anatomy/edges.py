"""Bounded, reversible teaching-display corrections. Source GLBs stay intact.

python scripts/anatomy/edges.py   (after teaching.py)
Unit: mm. No interpolation across a gap, surface hole filling, volume extrapolation
or cross-label welding. Positions are quantised deltas relative to each source.
"""
import gzip
import json
import struct
import numpy as np
from scipy.sparse import csr_matrix
from scipy.sparse.csgraph import connected_components
from compare import ROOT, load
from convert import sha, check

BASE = ROOT / 'spl'
STEP, GUARD, CELL = .02, .16, .55
N = 300
FIXED = {'bone', 'cartilage', 'meniscus'}
LIMIT = {'tendon': .15, 'muscle': .14, 'nerve': .10, 'ligament': .11,
         'vessel': .09, 'pad': .10}


def cells(mesh):
    """Enumerate every cell touched by each expanded triangle bounding box.

    If any cell is shared by different labels, lock the entire triangle. This
    conservative broad phase includes nonadjacent vertices and long faces.
    """
    v = np.asarray(mesh.vertices)
    for first in range(0, len(mesh.faces), 24000):
        t = v[mesh.faces[first:first+24000]]
        low = np.floor((t.min(1)-GUARD)/CELL).astype('i') + N//2
        high = np.floor((t.max(1)+GUARD)/CELL).astype('i') + N//2
        check(low.min() >= 0 and high.max() < N, 'outside grid')
        size = high-low+1
        count = np.prod(size, axis=1)
        offset = np.cumsum(count)-count
        idx = np.repeat(np.arange(len(count), dtype='i'), count)
        local = np.arange(len(idx), dtype='i')-offset[idx]
        x, y, z = low.T
        a, b, _ = size.T
        key = ((z[idx] + local//(a*b)[idx])*N + y[idx]+(local//a[idx])%b[idx])*N + x[idx]+local%a[idx]
        yield first, key, offset


def bounds(meshes):
    grid = np.zeros(N**3, 'u1')
    for label, (name, m) in enumerate(meshes.items(), 1):
        if name.startswith('GD'):
            continue  # annotations are not tissues
        for _, key, _ in cells(m):
            existing = grid[key]
            grid[key] = np.where((existing==0) | (existing==label), label, 255)
    return grid


def adjust(mesh, layer, grid, anchors):
    xyz, f = np.asarray(mesh.vertices), np.asarray(mesh.faces)
    # Identical coordinates only. Keep the original triangle adjacency for
    # picking. The renderer joins normals at compatible seam pairs only.
    v, first, ids = np.unique(xyz, axis=0, return_index=True, return_inverse=True)
    ids = ids.ravel()
    dup = np.flatnonzero(first[ids] != np.arange(len(xyz)))
    pairs = np.column_stack((dup, first[ids[dup]])).astype('<u4')
    if layer in FIXED:
        return pairs, None, [], dict(locked=len(v), moved=0, maxMm=0, p95Mm=0)
    faces = ids[f]
    locked = abs(v[:, 1]) >= 56.5
    for start, key, offsets in cells(mesh):
        shared = np.maximum.reduceat(grid[key], offsets) == 255
        locked[faces[start:start+len(offsets)][shared]] = True
    for a in anchors:
        locked[np.sum((v-a)**2, axis=1) < 2.25] = True
    # Preserve cut edges and nonmanifold regions, including subvoxel strands.
    edges = np.sort(faces[:, [0,1,1,2,2,0]].reshape(-1, 2), axis=1)
    codes, counts = np.unique(edges[:, 0]*len(v)+edges[:, 1], return_counts=True)
    i, j = np.divmod(codes, len(v))
    locked[i[counts!=2]] = locked[j[counts!=2]] = True
    adj = csr_matrix((np.ones(len(i)), (i,j)), shape=(len(v),len(v)))
    adj = adj + adj.T
    # On the tendons only, flag detached sub-mm flecks for the teaching
    # index buffer. Preserve all continuous sheets, cut faces, contacts,
    # attachment guards and any larger detached structures. Never fill a gap.
    omit = []
    if layer == 'tendon':
        components, labels = connected_components(adj, directed=False)
        main = np.argmax(np.bincount(labels))
        for number in range(components):
            if number == main:
                continue
            member = labels == number
            if (np.linalg.norm(np.ptp(v[member], axis=0)) <= 1.0 and
                    not locked[member].any()):
                omit.extend(np.flatnonzero(member[faces[:, 0]]).tolist())
    degree = np.maximum(1, np.asarray(adj.sum(axis=1)))
    # Symmetric forward/reverse local filtering on free patches. Suppress
    # slice stair-steps; constrain total displacement, not per-pass distance.
    a = v.copy()
    for factor in (.47,-.45,.47,-.45,.47,-.45):
        a += (adj @ a / degree - a) * factor
        a[locked] = v[locked]
    shift = a-v
    norm = np.linalg.norm(shift, axis=1)
    shift *= np.minimum(1, (LIMIT[layer]-.0174)/np.maximum(norm,1.e-7))[:, None]
    delta = np.rint(shift/STEP).astype('i1')

    def normals(x):
        a,b,c = x[faces].transpose(1,0,2)
        return np.cross(b-a,c-a)

    original = normals(v)
    length = np.linalg.norm(original, axis=1)
    # Reject folds, sharp normal changes and large area changes. Recheck
    # all neighbours after pinning each additional set.
    for _ in range(40):
        new = normals(v + STEP*delta)
        area = np.linalg.norm(new, axis=1)
        bad = ((area < length*.72) | (area > length*1.32) |
               ((new*original).sum(axis=1) < length*area*.94))
        if not bad.any():
            break
        delta[faces[bad]] = 0
    check(not bad.any() and not delta[locked].any(), 'face/guard')
    moved = np.linalg.norm(delta*STEP, axis=1)
    check(moved.max() <= LIMIT[layer] < GUARD, 'shift')
    return pairs, delta[ids], sorted(omit), dict(locked=int(locked.sum()), moved=int((moved>0).sum()),
                                   maxMm=round(float(moved.max()), 6),
                                   p95Mm=round(float(np.percentile(moved,95)), 6))


def build(quality, base, teaching):
    sources = {p['id']: p for p in base['parts']}
    files = sorted(BASE.glob(quality+'-*.glb.gz'))
    for file in files:
        layer = file.name.split('-')[1].split('.')[0]
        check(sha(file.read_bytes()) == base[quality][layer]['sha256'], file.name)
    models = load(files)
    ed = BASE / teaching['model']['file']
    check(sha(ed.read_bytes()) == teaching['model']['sha256'], 'Teaching mismatch')
    check(set(models) == set(sources), 'SPL IDs')
    grid = bounds({**models, **load([ed])})
    payload, rows = bytearray(), {}
    anchors = [(p['parent'], p['positionMm']) for p in teaching['parts'] if p.get('parent')]
    anchors += [(a['label'], a['sourceMm']) for p in teaching['parts'] for a in p.get('anchors', [])]
    for key, m in models.items():
        layer = sources[key]['layer']
        pairs, d, omit, stats = adjust(m, layer, grid, [a for k,a in anchors if k==key])
        payload.extend(bytes((-len(payload)) % 4))
        rows[key] = dict(offset=len(payload), pairs=len(pairs), vertices=len(m.vertices),
                         deltas=d is not None, omit=omit, **stats)
        payload.extend(pairs.tobytes())
        if d is not None:
            payload.extend(d.tobytes())
        print(quality, key, len(pairs), stats['moved'], stats['maxMm'])
    header = json.dumps(dict(notice=base['notice'], parts=rows, stepMm=STEP,
                             use='Modified teaching display, not measured geometry. Research only.'),
                        ensure_ascii=False, separators=(',', ':')).encode('utf8')
    header += b' ' * ((-len(header)) % 4)
    raw = struct.pack('<I', len(header))+header+payload
    data = gzip.compress(raw, compresslevel=9, mtime=0)
    name = 'edges-'+quality+'.bin.gz'
    (BASE/name).write_bytes(data)
    return dict(file=name, bytes=len(data), glbBytes=len(raw), sha256=sha(data),
                glbSha256=sha(raw), parts=rows)


if __name__ == '__main__':
    base = json.loads((BASE/'manifest.json').read_bytes())
    teaching = json.loads((BASE/'teaching.json').read_bytes())
    record = dict(review='pending', notice=base['notice'], source=base['archiveSha256'],
                  model=teaching['model']['sha256'], guardMm=GUARD, stepMm=STEP,
                  note='Display only. Exact seam pairs, fixed bones/cartilage/menisci. Registration unchanged.')
    for quality in ('mobile', 'native'):
        record[quality] = build(quality, base, teaching)
        print('size', record[quality]['bytes'])
    (BASE/'edges.json').write_text(json.dumps(record, ensure_ascii=False, indent=2)+'\n',
                                   encoding='utf8', newline='\n')

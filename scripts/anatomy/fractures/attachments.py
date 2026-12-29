"""Recheck the 45 tendon tips, four whole interfaces and 24 roots from #248."""
import argparse
import csv
import io
import json
from pathlib import Path
import sys
import time

import igl
import numpy as np
from scipy.spatial import cKDTree

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
from baseline import GitInputs, REV, load
from mesh_contact import Surface, intersections


def edges(vertices, faces):
    ids = np.vstack((faces[:, [0, 1]], faces[:, [1, 2]], faces[:, [0, 2]]))
    ids = np.unique(np.sort(ids, axis=1), axis=0)
    p, q = vertices[ids[:, 0]], vertices[ids[:, 1]]
    return .5 * (p + q), .5 * np.linalg.norm(q - p, axis=1), p, q - p


def dot(a, b):
    return np.einsum('ij,ij->i', a, b)


def local(a, b, limit):
    # Keep any face capable of beating the nearest known vertex pair.
    ids = a.candidates(b.lower - limit, b.upper + limit)
    if not len(ids):
        raise ValueError('Incorrect distance bound')
    f = a.faces[a.indices[ids]]
    used, inverse = np.unique(f.reshape(-1), return_inverse=True)
    return a.vertices[used], np.asarray(inverse.reshape(-1, 3), dtype=np.int64)


def gap(a, b):
    # Distinct surfaces in 3D attain a nonzero minimum at a vertex/triangle
    # or two edges. Parallel edge minima also have a vertex/triangle witness.
    if len(intersections(a, b)):
        return 0.0
    limit = cKDTree(a.vertices).query(b.vertices)[0].min() + 1e-9
    va, fa = local(a, b, limit)
    vb, fb = local(b, a, limit)
    best = min(igl.point_mesh_squared_distance(va, vb, fb)[0].min(),
               igl.point_mesh_squared_distance(vb, va, fa)[0].min())
    if best <= 0.0:
        return 0.0
    ca, ra, aa, u = edges(va, fa)
    cb, rb, bb, v = edges(vb, fb)
    threshold = np.sqrt(best) + 1e-9
    candidates = cKDTree(ca).sparse_distance_matrix(
        cKDTree(cb), threshold + ra.max() + rb.max(), output_type='coo_matrix')
    i, j = candidates.row, candidates.col
    keep = candidates.data <= ra[i] + rb[j] + threshold
    i, j = i[keep], j[keep]
    w, u, v = bb[j] - aa[i], u[i], v[j]
    normal = np.cross(u, v)
    det = dot(normal, normal)
    s = dot(np.cross(w, v), normal)
    t = dot(np.cross(w, u), normal)
    keep = (s > 0) & (s < det) & (t > 0) & (t < det)
    if keep.any():
        d2 = dot(w[keep], normal[keep]) ** 2 / det[keep]
        best = min(best, d2.min())
    return float(np.sqrt(best))


def attachment_section(a, b, index, p, faces):
    if not a.startswith('TN'):
        if (a, b) not in {('UM13', 'UM4'), ('UM13', 'UM2'), ('UM14', 'UM4'), ('UM67', 'UM35')}:
            raise ValueError('Unknown whole-mesh pair')
        return 'whole', 0, None, faces
    runs = p[a]['runs']
    i = int(index) - 1
    start = sum(12 * r['stations'] for r in runs[:i])
    stop = start + 12 * runs[i]['stations']
    if p[b]['layer'] == 'muscle':
        if runs[i].get('muscle') != b or stop - start < 60:
            raise ValueError('Muscle does not agree with the recorded root anchor')
        tag = 'root'
        stop = start + 60
    else:
        if p[b]['layer'] != 'bone' or stop - start < 24:
            raise ValueError('Invalid distal tendon endpoint')
        tag = 'tip'
        start = stop - 24
    section = faces[(faces.min(axis=1) >= start) & (faces.max(axis=1) < stop)] - start
    return tag, start, stop, section


def check(src):
    start = time.perf_counter()
    p, original, fitted, faces, _ = load(src)
    rows = list(csv.reader(io.StringIO(src.read('docs/anatomy-contact/attachments.csv').decode())))[1:]
    results = []
    count = {'tip': 0, 'whole': 0, 'root': 0}
    failures = []
    targets = {}
    errors = []
    for a_name, index, b_name, before, after, sample, review in rows:
        a, b = a_name.split(' ')[0], b_name.split(' ')[0]
        tag, lo, hi, f = attachment_section(a, b, index, p, faces[a])
        count[tag] += 1
        item = dict(a=a, b=b, index=index, region=tag, review=review, sampled=bool(sample))
        for stage, data, ref in [('original', original, before), ('teaching', fitted, after)]:
            if (stage, b) not in targets:
                targets[stage, b] = Surface(data[b], faces[b])
            d = gap(Surface(data[a][lo:hi], f), targets[stage, b])
            item[stage] = d
            expected = 0.0 if ref == '相交' else float(ref)
            errors.append(abs(d - expected))
            if abs(d - expected) > .00000501:
                failures.append(dict(a=a, b=b, index=index, stage=stage, actual=d, csv=expected))
        if item['teaching'] >= {'tip': .005, 'whole': .05, 'root': .01}[tag]:
            failures.append(dict(a=a, b=b, index=index, region=tag, gap=item['teaching']))
        results.append(item)
    if count != {'tip': 45, 'whole': 4, 'root': 24}:
        raise ValueError('Unexpected attachment count')
    return {
        'sourceRevision': REV, 'sourceSha256': src.hashes, 'groupCounts': count,
        'units': 'mm in the teaching meshes. Engineering tolerances only.',
        'algorithm': 'CGAL face contacts and closest vertex/triangle or edge/edge separation',
        'maximumTeachingGaps': {tag: max(r['teaching'] for r in results if r['region'] == tag)
                                for tag in count},
        'maximumAbsoluteCsvDifference': max(errors),
        'limits': 'A minimum surface gap cannot certify a whole insertion or its anatomical accuracy.',
        'records': results, 'failures': failures, 'passed': not failures,
        'elapsedSeconds': round(time.perf_counter() - start, 3),
    }


if __name__ == '__main__':
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument('--repo', type=Path, default=HERE.parents[2])
    ap.add_argument('--output', type=Path)
    args = ap.parse_args()
    report = check(GitInputs(args.repo))
    if args.output:
        with args.output.open('x', encoding='utf-8', newline='\n') as stream:
            print(json.dumps(report, ensure_ascii=False, allow_nan=False, indent=2), file=stream)
    print(json.dumps({k: v for k, v in report.items() if k not in ('sourceSha256', 'records')},
                     ensure_ascii=False, allow_nan=False, indent=2))
    raise SystemExit(0 if report['passed'] else 1)

"""Cross-check the actual rendered triangles in mm. Does not certify anatomy."""
import csv
import itertools
import json
from pathlib import Path

import igl
import numpy as np
import trimesh
from igl.copyleft import cgal

BASE = Path(__file__).resolve().parents[2]
KINDS = ("肌肉-肌肉", "肌肉-骨骼", "肌肉-血管神经", "管-管")
TUBES = {"nerve", "vessel"}


def write_rows(file, rows):
    file.parent.mkdir(parents=True, exist_ok=True)
    with file.open("w", newline="", encoding="utf-8") as stream:
        csv.writer(stream, lineterminator="\n").writerows(rows)


def write_json(file, data):
    file.parent.mkdir(parents=True, exist_ok=True)
    file.write_text(json.dumps(data, ensure_ascii=False, indent=2, allow_nan=False) + "\n",
                    encoding="utf-8", newline="\n")


def layers(parts, meshes):
    return {layer: sorted(k for k in meshes if parts[k]["layer"] == layer)
            for layer in ("muscle", "bone", "vessel", "nerve", "tendon")}


def tests(parts, meshes):
    groups = layers(parts, meshes)
    m, b = groups["muscle"], groups["bone"]
    p = sorted(groups["vessel"] + groups["nerve"])
    return [itertools.combinations(m, 2), itertools.product(m, b),
            itertools.product(m, p), itertools.combinations(p, 2)]


def contacts(a, b):
    # Same as contact_check.py: closed AABB test followed by all pairs of
    # intersecting faces. CGAL is also used for self-intersections in #248.
    if (a.bounds[1] < b.bounds[0]).any() or (b.bounds[1] < a.bounds[0]).any():
        return np.empty((0, 2), dtype=np.int64)
    hits = cgal.intersect_other(a.vertices, a.faces, b.vertices, b.faces,
                                detect_only=True)[0]
    return np.unique(hits, axis=0) if hits.size else np.empty((0, 2), dtype=np.int64)


def audit(parts, meshes):
    check = []
    for kind, pairs in zip(KINDS, tests(parts, meshes)):
        tested, hit = 0, {}
        for a, b in pairs:
            tested += 1
            n = len(contacts(meshes[a], meshes[b]))
            if n:
                hit[(a, b)] = n
        check.append((tested, hit))
        print(kind, tested, len(hit), sum(hit.values()), flush=True)
    return check


def report(before, after, parts, dest, reason, prefix=""):
    rows = [["类别", "结构A", "名称A", "结构B", "名称B", "修前三角面对", "修后三角面对", "说明"]]
    metrics = {}
    for kind, (n, pre), (total, post) in zip(KINDS, before, after):
        assert n == total
        metrics[kind] = dict(tested=n, before=len(pre), after=len(post),
                             trianglesBefore=sum(pre.values()), trianglesAfter=sum(post.values()))
        for a, b in sorted(set(pre) | set(post)):
            rows.append([kind, prefix + a, parts[a]["zh"], prefix + b, parts[b]["zh"],
                         pre.get((a, b), 0), post.get((a, b), 0),
                         reason(a, b) if (a, b) in post else "未再检出面交叉"])
    write_rows(dest, rows)
    return metrics


def mesh(v, f):
    return trimesh.Trimesh(np.asarray(v, dtype=np.float64), np.asarray(f, dtype=np.int64),
                           process=False)


def vertex_gap(a, b):
    return np.sqrt(igl.point_mesh_squared_distance(a.vertices, b.vertices, b.faces)[0].min())


def gap(a, b):
    """Minimum surface distance. Also check interior edge-edge minima."""
    if len(contacts(a, b)):
        return 0.0
    d = min(vertex_gap(a, b), vertex_gap(b, a))
    if d == 0:
        return 0.0
    # All boundary solutions (vertex-face, vertex-edge, vertex-vertex) were
    # included above. For a pair of skew segments check the line minimizer
    # only when both parameters are interior to their respective segments.
    va = a.vertices[a.edges_unique]
    vb = b.vertices[b.edges_unique]
    if len(va) > len(vb):
        va, vb = vb, va
    alo, ahi = va.min(axis=1), va.max(axis=1)
    blo, bhi = vb.min(axis=1), vb.max(axis=1)
    acts = (alo <= bhi.max(0) + d).all(1) & (ahi >= blo.min(0) - d).all(1)
    if not acts.any():
        return float(d)
    candidates = (blo <= ahi[acts].max(0) + d).all(1) & (bhi >= alo[acts].min(0) - d).all(1)
    blo, bhi, vb = blo[candidates], bhi[candidates], vb[candidates]
    for start in range(0, len(va[acts]), 64):
        u = va[acts][start:start+64]
        i, j = np.where(((u.min(1)[:, None] <= bhi + d) &
                         (u.max(1)[:, None] >= blo - d)).all(2))
        if not len(i):
            continue
        x, y = u[i], vb[j]
        p, q, r = x[:, 1] - x[:, 0], y[:, 1] - y[:, 0], y[:, 0] - x[:, 0]
        n = np.cross(p, q)
        norm = (n*n).sum(1)
        s = (np.cross(r, q)*n).sum(1)
        t = (np.cross(r, p)*n).sum(1)
        ok = (s > 0) & (s < norm) & (t > 0) & (t < norm)
        if ok.any():
            d = min(d, (np.abs((r[ok]*n[ok]).sum(1)) / np.sqrt(norm[ok])).min())
    return float(d)

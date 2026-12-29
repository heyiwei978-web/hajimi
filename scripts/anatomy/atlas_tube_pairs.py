"""Screen tube overlaps and disconnected inclusions, on exported GLBs only.

No physiological interpretation. Solids are tested only on closed components
with consistent orientation, no self-intersection and matching signed volume.
Intersecting open meshes remain on the review list even without a volume.
"""
import argparse
from collections import Counter
import csv
from itertools import combinations
from pathlib import Path

import igl
import numpy as np
from scipy.sparse import csr_matrix
from scipy.sparse.csgraph import connected_components

from atlas_geometry import TUBES, write_json, write_rows
from atlas_relax import Sheet, intersect, self_count, solid
from atlas_review import DEST, exported
from atlas_source import ROOT


def kind(part):
    return "神经" if part["layer"] == "nerve" else "静脉" if part["vein"] else "动脉"


class Tube(Sheet):
    def __init__(self, obj):
        super().__init__(obj)
        self.closed = obj.is_volume and not self_count(obj)
        self.body = None
        edges = obj.edges_unique
        graph = csr_matrix((np.ones(len(edges)), tuple(edges.T)), shape=(len(self.v),)*2)
        self.n, labels = connected_components(graph, directed=False)
        self.component = labels[self.f[:, 0]]
        self.samples = np.unique(self.component, return_index=True)[1]
        self.points = self.v[self.f[self.samples, 0]]
        if len(self.points) != self.n:
            raise ValueError("Unused tube vertex")
        if self.closed:
            volume = np.bincount(self.component, weights=obj.triangles_center[:, 0] *
                                 obj.face_normals[:, 0] * obj.area_faces)
            if (volume <= 0).any():
                self.closed = False
            else:
                body = solid(obj)
                if (body.num_tri() > 0 and np.isclose(body.volume(), obj.volume,
                                                      atol=1e-6, rtol=1e-8)):
                    self.body = body

    def inside(self, other, touched):
        # A connected, non-intersecting surface cannot cross a closed
        # boundary. For an open reference, this is only a winding signal.
        available = np.ones(self.n, dtype=bool)
        available[self.component[touched]] = False
        ids = np.flatnonzero(available & ((self.points >= other.lo) &
                                       (self.points <= other.hi)).all(axis=1))
        if not len(ids):
            return []
        winding = igl.winding_number(other.v, other.f, self.points[ids])
        if not np.isfinite(winding).all():
            raise ValueError("Invalid winding")
        return self.samples[ids[np.abs(winding) > .5]].tolist()


def measure(a, b):
    hits = intersect(a, b)
    no_hits = np.empty(0, dtype=int)
    i, j = (no_hits, no_hits) if hits is None else hits
    left = a.inside(b, i)
    right = b.inside(a, j)
    shared = None
    if a.body is not None and b.body is not None:
        if not (len(i) or left or right):
            shared = 0.
        else:
            # Test both orders before accepting the estimate.
            x, y = a.body ^ b.body, b.body ^ a.body
            if x.status().name != "NoError" or y.status().name != "NoError":
                raise ValueError("Solid intersection failed")
            shared = x.volume()
            if (not np.isclose(shared, y.volume(), rtol=1e-7, atol=1e-6) or
                    not -1e-7 <= shared <= min(a.body.volume(), b.body.volume())+1e-6):
                raise ValueError("Inconsistent intersection volume")
            shared = max(shared, 0.)
    return len(i), left, right, shared


def run(directory, source, report, output):
    parts, raw, display = exported(directory, source)
    keys = sorted(k for k,p in parts.items() if p["layer"] in TUBES)
    changed = {k for k in keys if not np.array_equal(display[k].vertices, raw[k].vertices)}
    original = {k: Tube(raw[k]) for k in keys}
    current = {k: Tube(display[k]) if k in changed else original[k] for k in keys}
    for k in keys:
        if not np.array_equal(original[k].f, current[k].f):
            raise ValueError("Topology changed " + k)
    with (report/"interfaces.csv").open(encoding="utf8", newline="") as stream:
        expected = {(a,b): (int(s),int(t)) for group,a,_,b,_,s,t,_ in csv.reader(stream)
                    if group == "管-管"}
    columns = ["A", "名称A", "层A", "分区A", "B", "名称B", "层B", "分区B", "原面数对", "展示面数对",
               "原重叠 mm³", "展示重叠 mm³", "展示占较小体积 %", "原A未交叉片在B内", "原B未交叉片在A内",
               "展示A未交叉片在B内", "展示B未交叉片在A内", "A闭合检查", "B闭合检查", "审核链接", "说明"]
    rows = []
    categories = Counter()
    stats = Counter()
    def number(x):
        return "" if x is None else round(x, 8)
    def listing(v):
        return " ".join(map(str, v))
    for a,b in combinations(keys, 2):
        stats["tested"] += 1
        x, y = current[a], current[b]
        if all(np.any((m[a].hi < m[b].lo) | (m[b].hi < m[a].lo)) for m in (original, current)):
            continue
        old = measure(original[a], original[b])
        new = measure(x,y) if a in changed or b in changed else old
        if (old[0], new[0]) != expected.pop((a,b), (0,0)):
            raise ValueError("Mismatched face pairs " + a + " " + b)
        before, prev_a, prev_b, pre = old
        after, left, right, post = new
        if not (before or after or left or right or prev_a or prev_b):
            continue
        first, second = kind(parts[a]), kind(parts[b])
        stats["before"] += int(bool(before))
        stats["after"] += int(bool(after))
        stats["nestedBefore"] += len(prev_a) + len(prev_b)
        stats["nestedAfter"] += len(left) + len(right)
        stats["newNested"] += len(set(left)-set(prev_a)) + len(set(right)-set(prev_b))
        stats["pairsWithNested"] += int(bool(left or right))
        stats["noSurfaceCrossing"] += int(bool(left or right) and not after)
        note = []
        pct = None
        if after:
            group = "-".join(sorted((first, second)))
            categories[group] += 1
            stats["solidTested"] += int(post is not None)
            if first != second:
                note.append("异类管道，复核路径与局部交会")
            else:
                note.append("同类管道，需区分分支或汇合与重叠")
        elif before:
            note.append("展示面交叉已消除")
        if left or right:
            note.append("疑有未交叉的分量位于另一管内，列首面下标从0起")
        if post is None:
            note.append("至少一方未通过闭合体检查，内外判断受限，不估体积")
        else:
            pct = 100*post/min(x.body.volume(),y.body.volume())
            if pre is not None and post > pre+1.e-6:
                stats["largerOverlap"] += 1
                note.append("复查重叠体积增加")
        path = "/anatomy?atlas=whole&contact=" + a + "~" + b if after else ""
        rows.append([a,parts[a]["zh"],first,parts[a]["region"],b,parts[b]["zh"],second,
                     parts[b]["region"],before,after,number(pre),number(post),number(pct),
                     listing(prev_a),listing(prev_b),listing(left),listing(right),
                     bool(x.closed),bool(y.closed),path,"，".join(note+["待医学审核"])])
        if len(rows)%100 == 0:
            print("Tube pairs",len(rows),flush=True)
    if expected:
        raise ValueError("Skipped expected crossings")
    rows.sort(key=lambda row:(not (row[15] or row[16]), not row[9], row[2]==row[6],
                              -(row[12] or 0), row[0],row[4]))
    write_rows(output/"tube-pairs.csv",[columns,*rows])
    result = dict(stats=stats, categories=categories, moved=sorted(changed),
                  noSolid=[k for k in keys if current[k].body is None])
    write_json(output/"tube-pairs.json",result)
    print(stats,categories,len(result["noSolid"]),flush=True)


if __name__ == "__main__":
    cmd = argparse.ArgumentParser()
    cmd.add_argument("--models", type=Path, required=True)
    cmd.add_argument("--dest", type=Path, default=DEST)
    cmd.add_argument("--companion", action="store_true")
    args = cmd.parse_args()
    suffix = "comparison" if args.companion else ""
    run(args.models, ROOT/suffix, DEST/suffix, args.dest/suffix)

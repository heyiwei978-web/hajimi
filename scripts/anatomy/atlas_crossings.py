"""Locate every residual review pair on the actual, exported display GLBs.

A contact patch is a group of intersecting triangle pairs linked by a shared
mesh vertex on either object. The conservative bounds are for framing only.
They do not describe penetration depth, a diagnosis or real vessel junctions.
"""
import argparse
import csv
from collections import Counter
from functools import lru_cache
from hashlib import sha256
import json
from pathlib import Path

import numpy as np
from scipy.sparse import csr_matrix
from scipy.sparse.csgraph import connected_components

from atlas_geometry import KINDS, write_rows
from atlas_relax import Sheet, intersect
from atlas_review import DEST, exported
from atlas_source import ROOT


def patches(a, b, pair):
    ia, ib = pair
    if not len(ia) or len(ia) != len(ib):
        raise ValueError("Expected a non-empty intersection")
    lo = np.maximum(a.low[ia], b.low[ib])
    hi = np.minimum(a.high[ia], b.high[ib])
    if np.any(lo > hi):
        raise ValueError("Disjoint intersecting triangles")
    # Bipartite graph. One node per hit and one per referenced vertex.
    # Prefix the second mesh's indices so unrelated vertex IDs cannot join.
    n = len(ia)
    vertices = np.column_stack([a.f[ia], b.f[ib] + len(a.v)])
    refs = np.unique(vertices.ravel(), return_inverse=True)[1]
    size = n + int(refs.max()) + 1
    graph = csr_matrix((np.ones(n * 6, dtype=np.int8),
                        (np.repeat(np.arange(n), 6), refs + n)), shape=(size, size))
    count, labels = connected_components(graph, directed=False)
    labels = labels[:n]
    low, high = np.full((count, 3), np.inf), np.full((count, 3), -np.inf)
    np.minimum.at(low, labels, lo)
    np.maximum.at(high, labels, hi)
    # Round outwards to tenths of a millimeter. Integer storage avoids
    # implying exact intersection positions from arbitrary mesh precision.
    boxes = np.hstack((np.floor(10 * low), np.ceil(10 * high))).astype(np.int64)
    groups = [[int(c), *box.tolist()] for c, box in zip(np.bincount(labels), boxes)]
    if len(groups) != count or sum(g[0] for g in groups) != n:
        raise ValueError("Incomplete component graph")
    return sorted(groups, key=lambda g: (-g[0], *g[1:]))


def cases(folder, companion):
    def read(file):
        with (folder / file).open(encoding="utf8", newline="") as f:
            it = csv.reader(f)
            next(it)
            yield from it
    for kind, a, _, b, _, before, after, note in read("interfaces.csv"):
        if int(after):
            yield KINDS.index(kind), a, b, int(before), int(after), note
    if not companion:
        for a, _, b, _, before, after, note in read("course-bones.csv"):
            if int(after):
                yield 4, a, b, int(before), int(after), note
        for a, _, _, _, before, after, note in read("skin-contacts.csv"):
            if int(after):
                yield 5, a, "FMA7163", int(before), int(after), note
        for a, _, b, _, _, before, after, note in read("floor-neighbors.csv"):
            if int(after):
                yield 6, a, b, int(before), int(after), note
    for _, a, _, b, _, count, note in read("organ-contacts.csv"):
        if int(count):
            yield 7, a, b, int(count), int(count), note


def study(folder, source, models, variant, output):
    parts, _, surfaces = exported(models, source)
    other = variant == "3.0"
    rows = []
    columns = [["版本", "分组", "结构A", "名称A", "分区A", "结构B", "名称B", "分区B",
                "原面数对", "展示面数对", "局部组数", "审核链接", "限制"]]
    seen = set()
    kinds = [*KINDS, "管道-骨骼", "体表", "盆底补充", "器官与腔隙"]
    tally = Counter()

    @lru_cache(maxsize=80)
    def sheet(k):
        return Sheet(surfaces[k])

    for kind, a, b, before, after, note in cases(folder, other):
        key = frozenset((a, b))
        if len(key) != 2 or key in seen:
            raise ValueError("Duplicate pair " + a + " " + b)
        seen.add(key)
        x, y = sheet(a), sheet(b)
        pair = intersect(x, y)
        if pair is None or len(pair[0]) != after:
            raise ValueError(f"Changed display triangles {a}, {b}, {after}")
        groups = patches(x, y, pair)
        url = "/anatomy?atlas=whole&contact=" + a + "~" + b
        rows.append([a, b, kind, before, after, groups])
        columns.append([variant, kinds[kind], a, parts[a]["zh"], parts[a]["region"],
                        b, parts[b]["zh"], parts[b]["region"], before, after, len(groups), url, note])
        tally[kind] += 1
        if len(rows) % 250 == 0:
            print(variant, len(rows), "pairs", flush=True)
    write_rows(output / "crossings.csv", columns)
    hashes = [v["sha256"] for v in json.loads((source/"manifest.json").read_text(encoding="utf8"))["models"]]
    print(variant, len(rows), tally, sum(len(row[-1]) for row in rows), "patches", flush=True)
    return hashes, rows


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--models", type=Path, required=True)
    parser.add_argument("--companion", type=Path)
    parser.add_argument("--dest", type=Path, default=DEST)
    parser.add_argument("--source", type=Path, default=ROOT)
    parser.add_argument("--report", type=Path, default=DEST)
    parser.add_argument("--catalog", type=Path, default=ROOT / "crossings.json")
    args = parser.parse_args()
    hashes, rows = study(args.report, args.source, args.models, "4.0", args.dest)
    if (ROOT / "comparison" / "manifest.json").exists():
        h, r = study(DEST / "comparison", ROOT / "comparison", args.companion or args.models,
                     "3.0", args.dest / "comparison")
        hashes.extend(h)
        rows.extend(r)
    fingerprint = sha256(json.dumps(hashes, separators=(",", ":")).encode("ascii")).hexdigest()
    lines = [json.dumps(r, separators=(",", ":")) for r in rows]
    args.catalog.write_text('{"version":1,"index":"' + fingerprint + '","pairs":[\n' +
                            ",\n".join(lines) + '\n]}\n', encoding="utf8", newline="\n")
    print("Index", fingerprint, "pairs", len(rows), "bytes", args.catalog.stat().st_size, flush=True)


if __name__ == "__main__":
    main()

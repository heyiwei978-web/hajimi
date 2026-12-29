"""Exhaustive 2 mm screening without inferring tendon ends or named insertions."""
import argparse
import csv
from collections import Counter
from functools import lru_cache
from pathlib import Path

import numpy as np
from scipy.spatial import cKDTree

from atlas_geometry import mesh, write_rows, write_json
from atlas_relax import Sheet, compact, intersect
from atlas_review import DEST, distance, edge_gap, exported
from atlas_source import ROOT

LIMIT = 2.


def within(a, b, tree=None, contact=None, limit=LIMIT):
    if contact is True:
        return True
    # Reject only when axis-aligned enclosing boxes are definitely too far.
    gap = np.maximum(0., np.maximum(a.lo - b.hi, b.lo - a.hi))
    if gap @ gap > limit * limit:
        return False
    if contact is None and intersect(a, b) is not None:
        return True
    eps = 1e-6
    ia = a.possible(b.lo-limit-eps, b.hi+limit+eps)
    if not len(ia):
        return False
    ib = b.possible(a.low[ia].min(0)-limit-eps, a.high[ia].max(0)+limit+eps)
    if not len(ib):
        return False
    ia = a.possible(b.low[ib].min(0)-limit-eps, b.high[ib].max(0)+limit+eps, ia)
    if not len(ia):
        return False
    # A pair of close vertices is a positive witness. A miss is inconclusive:
    # vertex-face and skew edge-edge distances can be smaller than any such pair.
    if tree is not None and tree.query(a.v[np.unique(a.f[ia])],
                                       distance_upper_bound=limit+eps)[0].min() <= limit:
        return True
    am, bm = mesh(*compact(a.v, a.f[ia])), mesh(*compact(b.v, b.f[ib]))
    return edge_gap(am, bm) <= limit


def load_csv(path):
    with path.open(encoding="utf8", newline="") as f:
        return list(csv.reader(f))[1:]


def screen(folder, dest, source, reports):
    parts, raw, display = exported(folder, source)
    ids = sorted(k for k, p in parts.items() if p["layer"] in ("muscle", "tendon"))
    bones = sorted(k for k, p in parts.items() if p["layer"] == "bone")
    references = {(r[0], r[2]): (float(r[5]), float(r[6]))
                  for r in load_csv(reports / "target-distances.csv")}
    surface = {(r[1], r[3]): (bool(int(r[5])), bool(int(r[6])))
               for r in load_csv(reports / "interfaces.csv") if r[0] == "肌肉-骨骼"}
    total = Counter()
    rows = [["ID", "名称", "分区", "类型", "检查骨面数", "原面2mm内数", "展示面2mm内数",
             "失去近接", "新增近接", "已列参照数", "展示面2mm内骨面ID", "说明"]]
    changed = [["ID", "名称", "分区", "类型", "骨ID", "骨名", "原面 mm", "展示面 mm",
                "方向", "是否在专项参照表", "说明"]]
    seen = set()

    @lru_cache(maxsize=48)
    def bone(key, variant):
        obj = (raw, display)[variant][key]
        return Sheet(obj), cKDTree(obj.vertices)

    boxes = [{k: m[k].bounds for k in bones} for m in (raw, display)]
    for i, k in enumerate(ids):
        p = parts[k]
        group = p["layer"]
        total[group] += 1
        a, q = Sheet(raw[k]), Sheet(display[k])
        near = [set(), set()]
        registered = 0
        for j in bones:
            base = (False, False) if group == "muscle" else (None, None)
            flags = surface.get((k, j), base)
            pair = references.get((k, j))
            if pair is not None:
                registered += 1
                seen.add((k, j))
            for index, obj in enumerate((a, q)):
                low, high = boxes[index][j]
                clear = (low > obj.hi + LIMIT).any() or (high < obj.lo - LIMIT).any()
                if clear and flags[index]:
                    raise ValueError("Inconsistent intersection " + k + " " + j)
                if clear:
                    close = False
                elif flags[index] is True:
                    close = True
                else:
                    ref, tree = bone(j, index if raw[j] is not display[j] else 0)
                    close = within(obj, ref, tree, flags[index])
                if close:
                    near[index].add(j)
                if pair and abs(pair[index]-LIMIT) > 1e-5 and close != (pair[index] <= LIMIT):
                    raise ValueError("Reference result changed " + k + " " + j)
        before, after = near
        total["originalNear"] += len(before)
        total["displayNear"] += len(after)
        total["lost"] += len(before-after)
        total["gained"] += len(after-before)
        total["withoutNear"] += int(not after)
        total["lostAll"] += int(bool(before) and not after)
        total["withReference"] += int(registered > 0)
        rows.append([k, p["zh"], p["region"], group, len(bones), len(before), len(after),
                     len(before-after), len(after-before), registered, " ".join(sorted(after)),
                     "仅筛查整张表面，不能据此判断起止点。待医学审核"])
        for j in sorted(before ^ after):
            start = distance(raw[k], raw[j])
            end = distance(display[k], display[j])
            if (start <= LIMIT) != (j in before) or (end <= LIMIT) != (j in after):
                raise ValueError("Boundary classification changed " + k + " " + j)
            changed.append([k, p["zh"], p["region"], group, j, parts[j]["zh"],
                            round(start, 6), round(end, 6), "失去近接" if j in before else "新增近接",
                            "是" if (k, j) in references else "否", "全表面距离，非附着点。待医学审核"])
            print(changed[-1][:9], flush=True)
        if (i+1) % 25 == 0:
            print("Screened", i+1, "/", len(ids), flush=True)
    total.update({"bones":len(bones), "checked":len(ids)*len(bones),
                  "checkedReferences":len(seen), "allReferenceRows":len(references)})
    if total["originalNear"]-total["lost"]+total["gained"] != total["displayNear"]:
        raise ValueError("Unbalanced counts")
    write_rows(dest / "bone-neighborhoods.csv", rows)
    write_rows(dest / "bone-changes.csv", changed)
    write_json(dest / "bone-neighborhoods.json", dict(sorted(total.items())))
    print("Screened all", dest.name, total, flush=True)


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--models", type=Path, required=True)
    parser.add_argument("--dest", type=Path, default=DEST)
    parser.add_argument("--companion", action="store_true")
    args = parser.parse_args()
    subdir = "comparison" if args.companion else ""
    screen(args.models, args.dest / subdir, ROOT / subdir, DEST / subdir)

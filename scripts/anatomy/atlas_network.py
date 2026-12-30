"""Full pair census of a separate reference release, with contact locations."""
from itertools import combinations, product

import numpy as np

from atlas_enclosures import winding
from atlas_geometry import write_rows
from atlas_landmarks import witness
from atlas_relax import Sheet, intersect


def cohorts(models, edges):
    """Do not overlay alternative representations or assign uncertain segments."""
    primary = {k for k, p in models.items() if p["mode"] == "primary"}
    prior = {k for k, p in models.items() if p["mode"] == "comparison"}
    shared = set()
    for row in edges:
        ab = {row["a"], row["b"]}
        if ab & prior:
            shared.update(ab & primary)
    return {"primary": sorted(primary), "comparison": sorted(prior | shared)}


def inside(sheet, other, probes):
    if ((sheet.hi < other.lo) | (other.hi < sheet.lo)).any():
        return []
    # Once all triangle intersections have been excluded, each connected
    # component of an embedded closed surface lies on one side. Do not
    # apply this test to unresolved or isolated pieces.
    selected = [p for p in probes if (p >= other.lo).all() and (p <= other.hi).all()]
    if not selected:
        return []
    w = np.abs(winding(other, selected))
    if not np.isfinite(w).all() or (np.abs(w - .5) < .05).any():
        raise ValueError("Uncertain containment")
    return [np.round(p, 6).tolist() for p, n in zip(selected, w) if n > .5]


def census(index, scene, pieces, edges, out):
    groups = cohorts(index, edges)
    planned = {frozenset((e["a"], e["b"])): e for e in edges}
    sheet = {k: Sheet(scene[k]) for k in set().union(*groups.values())}
    probes = {k: [pieces[x["id"]].vertices[0] for x in index[k]["objects"] if not x["isolated"]]
              for k in sheet}
    rows, totals, kept = [], {}, set()
    for cohort, ids in groups.items():
        tubes = [k for k in ids if index[k]["layer"] != "bone"]
        bones = [k for k in ids if index[k]["layer"] == "bone"]
        stats = {}
        for category, pairs in (("管-管", combinations(tubes, 2)), ("管-骨", product(tubes, bones))):
            count, crossing, enclosed, triangles = 0, 0, 0, 0
            for a, b in pairs:
                count += 1
                hits = intersect(sheet[a], sheet[b])
                pair = frozenset((a, b))
                if hits is None:
                    if pair in planned and planned[pair]["hits"]:
                        raise ValueError("Missing expected crossing")
                    left = inside(sheet[a], sheet[b], probes[a])
                    right = inside(sheet[b], sheet[a], probes[b])
                    if not (left or right):
                        continue
                    enclosed += 1
                    observation = dict(hits=0, insideA=left, insideB=right, points=left+right)
                    note = "分量取样提示包容，检查层次和孤片"
                else:
                    observation = witness(scene[a], scene[b], hits=hits)
                    if pair in planned and observation["hits"] != planned[pair]["hits"]:
                        raise ValueError("Contact count mismatch")
                    triangles += observation["hits"]
                    crossing += 1
                    note = ("已列邻近区域，未证实管腔或分支连续" if pair in planned
                            else "同类管道表面交会，需核对分叉、伴行或穿模"
                            if index[a]["layer"] == index[b]["layer"]
                            else "不同类别表面交会，需核对走行与穿模")
                rows.append(dict(cohort=cohort, category=category, a=a, b=b, planned=pair in planned,
                                 **observation, note=note, review="pending"))
                kept.add(pair)
            stats[category] = dict(tested=count, intersecting=crossing, facePairs=triangles,
                                   separateEnclosures=enclosed)
        totals[cohort] = stats
    for pair, row in planned.items():
        if row["hits"] and pair not in kept:
            raise ValueError("Incompatible group or label")
    table = [["分组", "类别", "ID A", "结构 A", "ID B", "结构 B", "相交面数对", "另计包容",
              "计划邻接", "首个见证点 mm", "限制", "审核"]]
    for row in rows:
        a, b = row["a"], row["b"]
        table.append([row["cohort"], row["category"], a, index[a]["zh"], b, index[b]["zh"],
                      row["hits"], int(not row["hits"]), int(row["planned"]),
                      " ".join(map(str, row["points"][0])), row["note"], "待医学审核"])
    write_rows(out / "network.csv", table)
    return dict(groups=groups, totals=totals, pairs=rows)

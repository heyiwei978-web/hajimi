"""Full pair census of a separate reference release, with contact locations."""
from itertools import combinations, product
import re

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


def within_files(index, pieces, network):
    """Separate intra-file geometry from the inter-file census.

    Preserve all pairs in collections without treating their spacing as
    dropped segments. Check individual contacts with same-layer neighbours
    for records whose original name does not designate a set.
    """
    rows = []
    by_node = {}
    for key, item in index.items():
        nodes = [o["id"] for o in item["objects"] if not o["isolated"]]
        if item["mode"] == "uncertain" or item["layer"] == "bone" or len(nodes) < 2:
            continue
        collection = item["en"].lower().startswith("set of ")
        if not collection:
            peers = set()
            for edge in network["pairs"]:
                if not edge["hits"] or edge["cohort"] != item["mode"]:
                    continue
                pair = {edge["a"], edge["b"]}
                if key in pair:
                    peers.update(pair - {key})
            for node in nodes:
                by_node[node] = []
                for peer in sorted(peers):
                    if index[peer]["layer"] != item["layer"]:
                        continue
                    for other in index[peer]["objects"]:
                        if other["isolated"]:
                            continue
                        name = other["id"]
                        m, n = pieces[node], pieces[name]
                        hits = intersect(Sheet(m), Sheet(n))
                        if hits is not None:
                            cross = witness(m, n, hits=hits)
                            by_node[node].append(dict(node=name, owner=peer, point=cross["points"][0],
                                                      hits=cross["hits"]))
        for a, b in combinations(nodes, 2):
            x, y = pieces[a], pieces[b]
            event = witness(x, y)
            if not event["hits"]:
                u, v = Sheet(x), Sheet(y)
                if inside(u, v, [x.vertices[0]]) or inside(v, u, [y.vertices[0]]):
                    raise ValueError("Nested components need dedicated inspection")
            nearby = [dict(endpoint=node, **hit) for node in (a, b) for hit in by_node.get(node, [])]
            note = ("来源名称是集合，分量间距不能解释为缺段。" if collection
                    else "两部分来自同一文件，未补线。分量编号按体积排列，不表示走行顺序。")
            rows.append(dict(parent=key, a=a, b=b, collection=collection, adjacent=nearby,
                             **event, note=note, review="pending"))
    return rows


def export_intervals(index, pieces, network, folder):
    rows = within_files(index, pieces, network)
    table = [["来源", "名称", "原名为集合", "分量 A", "分量 B", "面距 mm", "相交面数对",
              "测量点 A mm", "测量点 B mm", "分量 A 同类交会", "分量 B 同类交会", "说明", "复核"]]
    for r in rows:
        p = [" ".join(map(str, v)) for v in r["points"]]
        peers = [" ".join(hit["node"] for hit in r["adjacent"] if hit["endpoint"] == r[t])
                 for t in ("a", "b")]
        table.append([r["parent"], index[r["parent"]]["zh"], int(r["collection"]), r["a"], r["b"],
                      r["distance"], r["hits"], p[0], p[1] if len(p) == 2 else "", *peers, r["note"], "待医学审核"])
    write_rows(folder / "within-files.csv", table)
    return rows


def side_audit(index, pieces, network):
    """Check every labelled component against the source coordinate frame.

    The x sign is a screening signal only. A crossing by itself does not
    establish an error. A wholly opposite-side part must be held separately
    and can never be auto-reassigned, lost or counted as a connection.
    """
    checks = []
    for key, record in index.items():
        side = re.search(r"\b(left|right)\b", record["en"], re.I)
        if not side:
            continue
        direction = 1 if side.group().lower() == "left" else -1
        for elem in record["objects"]:
            k = elem["id"]
            body = pieces[k]
            coord = direction*body.vertices[:, 0]
            flag = "opposite" if coord.max() < 0. else "crossing" if coord.min() < 0. else "consistent"
            checks.append(dict(parent=key, node=k, projection=flag, isolated=elem["isolated"],
                               minX=round(float(body.bounds[0, 0]), 6), maxX=round(float(body.bounds[1, 0]), 6),
                               review="pending"))
            if flag != "opposite":
                continue
            if not elem["isolated"] or not record["note"]:
                raise ValueError("Quarantine opposite-side component " + k)
            hit = []
            neighbors = []
            shell = Sheet(body)
            for peer in network["groups"].get(record["mode"], []):
                if index[peer]["layer"] != record["layer"]:
                    continue
                for o in index[peer]["objects"]:
                    if o["isolated"]:
                        continue
                    j = o["id"]
                    other = pieces[j]
                    if key == peer:
                        neighbors.append(dict(a=k, b=j, **witness(body, other), review="pending"))
                    else:
                        cut = intersect(shell, Sheet(other))
                        if cut is not None:
                            hit.append(dict(a=k, b=j, **witness(body, other, hits=cut), review="pending"))
            checks[-1].update(sameFile=neighbors, otherFiles=hit)
    return checks


def export_sides(index, pieces, network, folder):
    results = side_audit(index, pieces, network)
    rows = [["原名称", "分量", "已隔离", "x 最小值 mm", "x 最大值 mm", "坐标与原名", "同文件主要分量距离 mm",
             "与其他同类分量交会及相交面数", "审核"]]
    labels = {"opposite": "完全在对侧", "crossing": "跨中线", "consistent": "在原名一侧"}
    for r in results:
        near = " ".join(t["b"]+" "+str(t["distance"]) for t in r.get("sameFile", []))
        hits = " ".join(t["b"]+" "+str(t["hits"]) for t in r.get("otherFiles", []))
        rows.append([index[r["parent"]]["zh"], r["node"], int(r["isolated"]), r["minX"], r["maxX"],
                     labels[r["projection"]], near, hits, "仅做几何筛查，待医学审核"])
    write_rows(folder / "side-screen.csv", rows)
    return results

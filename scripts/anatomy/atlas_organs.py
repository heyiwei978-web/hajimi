"""Independent, read-only source quality checks for organ-layer teaching meshes."""
from itertools import combinations
from collections import Counter
import json

import numpy as np
from igl.copyleft import cgal
from trimesh.graph import connected_component_labels

from atlas_geometry import write_rows
from atlas_relax import Sheet, intersect
from atlas_source import ROOT, table


def check_organs(parts, raw, models, dest, distance, root=ROOT):
    keys = sorted(k for k, p in parts.items() if p["layer"] == "organ")
    if not keys:
        return
    labels = {k: parts[k]["zh"] for k in keys}
    blocks, faces = {}, set()
    coverage = [["ID", "部位", "结构", "源文件数", "分量数", "三角形", "封闭", "自交面数对", "分量内面数对", "分量间面数对", "审核状态"]]
    for k in keys:
        obj = models[k]
        if not (np.array_equal(raw[k].vertices, obj.vertices) and np.array_equal(raw[k].faces, obj.faces)):
            raise ValueError("Unexpected organ geometry edit " + k)
        for detail in parts[k]["sources"]:
            if detail.get("held"):
                continue
            if detail["sha256"] in faces:
                raise ValueError("Duplicated OBJ " + k)
            faces.add(detail["sha256"])
        blocks[k] = Sheet(obj)
        label = connected_component_labels(obj.face_adjacency, node_count=len(obj.faces))
        components = len(np.unique(label))
        crosses = cgal.remesh_self_intersections(obj.vertices, obj.faces, detect_only=True)[2]
        n = len(crosses)
        within = int(np.count_nonzero(label[crosses[:,0]] == label[crosses[:,1]])) if n else 0
        notes = []
        if not obj.is_watertight:
            notes.append("开放面或非流形")
        if components > 1:
            notes.append("多分量")
        if within:
            notes.append("分量内自交")
        if n > within:
            notes.append("独立分量交叉")
        coverage.append([k, parts[k]["region"], labels[k], len(parts[k]["sources"]),
                         components, len(obj.faces), "是" if obj.is_watertight else "否", n, within, n-within,
                         "，".join(notes + ["待医学审核"])])
    contacts = [["分区", "A", "结构 A", "B", "结构 B", "交叉面数对", "说明"]]
    hits = {}
    for a,b in combinations(keys, 2):
        cross = intersect(blocks[a], blocks[b])
        if cross is None:
            continue
        s, t = parts[a]["region"], parts[b]["region"]
        group = s if s == t else "跨区"
        note = "源面交叉，不区分贴合或穿插"
        if s == t == "heart" and any("cavity of" in parts[k]["en"] for k in (a,b)):
            note = "含腔隙铸型，不作独立组织边界解释"
        elif "ventricles" in (s,t):
            note = "含脑室或管腔相关面，交会不代表管腔相通"
        elif s == t == "lungs3":
            note = "肺叶或气道表面交会，分界与连续性待复核"
        elif s == t == "airway":
            note = "气道源面交会，未证实气道连续"
        elif s == t == "liver":
            note = "肝胆源面交会，分块和编号待核"
        hits[a,b] = len(cross[0])
        contacts.append([group, a, labels[a], b, labels[b], len(cross[0]), note+"，待医学审核"])
    refs = json.loads((root / "target-references.json").read_text(encoding="utf-8"))
    junctions = [["范围", "A", "结构 A", "B", "结构 B", "源面最近 mm", "交叉面数对", "说明", "范围依据"]]
    seen = set()
    for row in table("organ-adjacencies",root):
        a,b = row["source"],row["target"]
        if a not in parts or b not in parts:
            if root==ROOT and not any(p["stage"]=="neuro" for p in parts.values()) and row["reference"] in ("brainstem","ventricles"):
                continue
            raise ValueError("Missing organ reference "+a+" "+b)
        pair = tuple(sorted((a,b)))
        if pair in seen or a == b or {parts[a]["side"],parts[b]["side"]} == {"left","right"}:
            raise ValueError("Unexpected organ reference")
        seen.add(pair)
        count = hits.get(pair,0)
        d = 0. if count else round(distance(models[a], models[b]), 6)
        note = "分离较大，核实缺段" if d > 2 else "局部近接，不能确认腔隙连通"
        junctions.append([row["region"],a,labels[a],b,labels[b],d,count,note+"，待医学审核",refs[row["reference"]]])
    if root != ROOT:
        junctions[0][5] = "网页基准面最近 mm"
    write_rows(dest / "organ-surfaces.csv",coverage)
    write_rows(dest / "organ-contacts.csv",contacts)
    write_rows(dest / "organ-adjacencies.csv",junctions)
    print("Organ layers",len(keys),"objects",len(faces),"open",sum(row[6]=="否" for row in coverage[1:]),
          "self",sum(row[7]>0 for row in coverage[1:]),"within",sum(row[8]>0 for row in coverage[1:]),"contacts",len(hits),
          Counter(row[0] for row in contacts[1:]), "above 2 mm",sum(row[5]>2 for row in junctions[1:]))

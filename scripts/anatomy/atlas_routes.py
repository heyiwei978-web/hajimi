"""Screen named BP3D vessel transitions. No invented centrelines or shunts."""
import json

from atlas_geometry import write_rows
from atlas_relax import Sheet, intersect
from atlas_source import ROOT, table


def compare(source, target, distance):
    hits = intersect(Sheet(source), Sheet(target))
    if hits is None:
        return round(distance(source, target), 6), 0
    return 0., len(hits[0])


def connections(parts, raw, models, destination, distance):
    refs = json.loads((ROOT / "target-references.json").read_text(encoding="utf-8"))
    paired = set()
    result = [["范围", "近侧ID", "近侧名称", "远侧ID", "远侧名称", "原面间距 mm",
               "展示面间距 mm", "原交叉面数对", "展示交叉面数对", "近侧分量数", "远侧分量数",
               "结论", "范围依据"]]
    pieces = {}
    for line in table("connections"):
        a, b = line["source"], line["target"]
        if a not in parts or b not in parts:
            continue
        if (a, b) in paired or (b, a) in paired or a == b:
            raise ValueError("Duplicate vessel adjacency")
        for k in (a,b):
            if parts[k]["layer"] != "vessel" or parts[a]["vein"] != parts[k]["vein"]:
                raise ValueError("Unexpected vessel type")
            if k not in pieces:
                pieces[k] = len(models[k].split(only_watertight=False))
        if {parts[a]["side"], parts[b]["side"]} == {"left","right"}:
            raise ValueError("Contralateral adjacency")
        paired.add((a,b))
        d0, n0 = compare(raw[a], raw[b], distance)
        d, n = compare(models[a], models[b], distance)
        status = ("源面交会，未证实管腔连通" if n else "近接，未证实管腔连通" if d <= 2
                  else "可见分离，查漏段或标记")
        if max(pieces[a], pieces[b]) > 1:
            status += "，有多个分量"
        result.append([line["region"], a, parts[a]["zh"], b, parts[b]["zh"], d0, d, n0, n,
                       pieces[a], pieces[b], status + "，待医学审核", refs[line["reference"]]])
    if paired:
        write_rows(destination / "connections.csv", result)
        print("Vessel adjacencies", len(paired), "above 2 mm", sum(r[6] > 2 for r in result[1:]))

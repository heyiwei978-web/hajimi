"""Measure shared surface neighbours, never infer a path through them."""
from collections import defaultdict

import igl
import numpy as np

from atlas_geometry import write_rows
from atlas_landmarks import witness
from atlas_relax import Sheet, intersect


def main_nodes(model):
    return [o["id"] for o in model["objects"] if not o["isolated"]]


def locate(point, model, fragments):
    """A file can have several disconnected pieces. Identify the actual endpoint."""
    hits = []
    for k in main_nodes(model):
        obj = fragments[k]
        d = igl.point_mesh_squared_distance(np.array([point]), obj.vertices, obj.faces)[0][0]
        if not np.isfinite(d):
            raise ValueError("Invalid nearest component")
        if d < .000003 ** 2:
            hits.append(k)
    if len(hits) != 1:
        raise ValueError("Missing or ambiguous measured component")
    return hits[0]


def common_surfaces(index, fragments, edges, network):
    same = defaultdict(set)
    for pair in network["pairs"]:
        a, b = pair["a"], pair["b"]
        if (not pair["hits"] or pair["category"] != "管-管"
                or index[a]["layer"] != index[b]["layer"]):
            continue
        cohort = pair["cohort"]
        if not {a, b} <= set(network["groups"][cohort]):
            raise ValueError("Contact outside cohort")
        same[cohort, a].add(b)
        same[cohort, b].add(a)
    observed = []
    for item in edges:
        if item["hits"]:
            continue
        a, b = item["a"], item["b"]
        cohort = "comparison" if "comparison" in (index[a]["mode"], index[b]["mode"]) else "primary"
        if not {a, b} <= set(network["groups"][cohort]):
            raise ValueError("Gap outside cohort")
        first = locate(item["points"][0], index[a], fragments)
        last = locate(item["points"][1], index[b], fragments)
        middle = sorted(same[cohort, a] & same[cohort, b])
        shared = []
        for k in middle:
            for node in main_nodes(index[k]):
                # Require both intersections on ONE connected non-isolated
                # component, including the exact endpoint components above.
                contact = []
                for end in [first, last]:
                    m, q = fragments[end], fragments[node]
                    pair = intersect(Sheet(m), Sheet(q))
                    if pair is None:
                        break
                    result = witness(m, q, hits=pair)
                    contact.append(dict(node=end, hits=result["hits"], point=result["points"][0]))
                if len(contact) == 2:
                    shared.append(dict(id=k, node=node, contacts=contact))
        observed.append(dict(a=a, b=b, cohort=cohort, distance=item["distance"], first=first, last=last,
                             candidates=middle, shared=shared, review="pending"))
    return observed


def export_neighbours(index, fragments, edges, network, folder):
    rows = common_surfaces(index, fragments, edges, network)
    table = [["来源组", "测量分量 A", "结构 A", "测量分量 B", "结构 B", "两面间距 mm", "同类相邻文件",
              "同时接触两端的分量", "名称", "相交面数 A", "相交面数 B", "位置 A mm", "位置 B mm", "状态"]]
    for r in rows:
        for match in r["shared"] or [None]:
            fields = [r["cohort"], r["first"], index[r["a"]]["zh"], r["last"], index[r["b"]]["zh"],
                      r["distance"], " ".join(r["candidates"])]
            if match:
                a, b = match["contacts"]
                fields += [match["node"], index[match["id"]]["zh"], a["hits"], b["hits"],
                           " ".join(map(str, a["point"])), " ".join(map(str, b["point"]))]
            else:
                fields += [""] * 6
            table.append([*fields, "几何邻近，不推断连续性。待医学审核"])
    write_rows(folder / "neighbours.csv", table)
    return rows

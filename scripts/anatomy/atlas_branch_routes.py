"""Measure nearby 4.0 surfaces and individual components, without drawing connections."""
import argparse
import gzip
import io
from pathlib import Path
import re

import numpy as np
import trimesh

from atlas_geometry import BASE, mesh, write_json, write_rows
from atlas_landmarks import witness
from atlas_recheck import load_trial, read
from atlas_relax import Sheet, intersect
from atlas_review import exported
from atlas_segments import components
from atlas_source import ROOT, digest


def read_nodes(root, model):
    """Use geometry in the compressed object, retaining its real node IDs."""
    if (not re.fullmatch(r"[0-9a-f]{64}", model["gzipSha256"])
            or model["asset"] != model["gzipSha256"] + ".glb.gz"
            or model["review"] != "pending" or model["layer"] != "vessel"):
        raise ValueError("Unexpected vessel object")
    packed = (root / "objects" / model["asset"]).read_bytes()
    if len(packed) != model["gzipBytes"] or digest(packed) != model["gzipSha256"]:
        raise ValueError("Vessel gzip mismatch")
    data = gzip.decompress(packed)
    if len(data) != model["glbBytes"] or digest(data) != model["glbSha256"]:
        raise ValueError("Vessel GLB mismatch")
    scene = trimesh.load(io.BytesIO(data), file_type="glb", process=False)
    ids = [o["id"] for o in model["objects"]]
    if set(scene.graph.nodes_geometry) != set(ids) or len(ids) != len(set(ids)):
        raise ValueError("Wrong component inventory")
    nodes = {}
    for row in model["objects"]:
        k = row["id"]
        t, name = scene.graph[k]
        item = scene.geometry[name]
        m = mesh(item.vertices * 1000., item.faces)
        if (not np.array_equal(t, np.eye(4)) or len(m.faces) != row["faces"]
                or not np.array_equal(np.round(m.bounds, 6), row["bounds"])
                or not k.startswith(model["id"] + "-" + row["element"] + "-")):
            raise ValueError("Unrecognised supplementary component " + k)
        if not row["isolated"]:
            nodes[k] = m
    return nodes


def select(key, row, meta, roots, nodes):
    p = meta[key]
    if p["layer"] != "vessel" or key.startswith("BP3-"):
        raise ValueError("Only vessels from the 4.0 cohort may be compared")
    side = row["side"]
    if side != "all" and p["side"] in {"left", "right"} and side != p["side"]:
        raise ValueError("Cross-side vessel pair")
    ids = row.get("elements", {}).get(key)
    if "objects" not in p:
        if ids is not None or p["side"] == "both" and side != "all":
            raise ValueError("Incomplete side information for primary vessel")
        return roots[key]
    available = [o for o in p["objects"] if not o["isolated"]
                 and (side == "all" or p["side"] != "both" or o["side"] == side)]
    if ids is not None:
        allowed = {o["element"] for o in available}
        if len(ids) != len(set(ids)) or not set(ids) <= allowed:
            raise ValueError("Wrong or isolated element")
        available = [o for o in available if o["element"] in ids]
    if not available and ids != []:
        raise ValueError("Unregistered missing surface")
    return {o["id"]: nodes[o["id"]] for o in available}


def measure(left, right):
    """Do not let one touching branch hide gaps in the rest of its group."""
    counts = [len(left), len(right)]
    if not left or not right:
        return dict(status="absent", counts=counts, hits=None, distance=None, points=[], pieces=[])
    both = [trimesh.util.concatenate(list(group.values())) for group in (left, right)]
    result = witness(*both)
    summaries = []
    for i, group in enumerate([left, right]):
        subtotal = 0
        for name, obj in group.items():
            detail = (result if len(group) == 1 else
                      witness(obj, both[1]) if i == 0 else witness(both[0], obj))
            summaries.append(dict(owner="ab"[i], id=name, faces=len(obj.faces), **detail))
            subtotal += detail["hits"]
        if subtotal != result["hits"]:
            raise ValueError("Components disagree with group contact")
        best = min(r["distance"] for r in summaries if r["owner"] == "ab"[i])
        if abs(best - result["distance"]) > .000002:
            raise ValueError("Components disagree with group gap")
    status = "gap" if not result["hits"] else (
        "partial" if any(not r["hits"] for r in summaries) else "contact")
    return dict(**result, counts=counts, pieces=summaries, status=status)


def common(a, b, side, selected, meta, units):
    """Require a single side-compatible component to touch both measured groups.

    A contact can be a crossing. Never turn adjacency into a clinical route.
    In particular two disjoint components of one concept cannot bridge a gap.
    """
    left, right = [trimesh.util.concatenate(list(group.values())) for group in selected]
    result = []
    x, y = Sheet(left), Sheet(right)
    for k, p in meta.items():
        if (k in {a, b} or p["layer"] != "vessel" or p["vein"] != meta[a]["vein"]
                or side != "all" and p["side"] in {"left", "right"} and p["side"] != side):
            continue
        for code, m in units(k).items():
            lo, hi = m.bounds
            if side == "left" and hi[0] < 0 or side == "right" and lo[0] > 0:
                continue
            if any((hi < other.lo).any() or (lo > other.hi).any() for other in (x, y)):
                continue
            piece = Sheet(m)
            first, last = intersect(x, piece), intersect(piece, y)
            if first is not None and last is not None:
                result.append(dict(id=k, component=code, withA=witness(left, m, hits=first),
                                   withB=witness(m, right, hits=last)))
    return sorted(result, key=lambda r: r["component"])


def check_pairs(spec, meta, primary, nodes):
    if spec["review"] != "pending" or not spec["rows"]:
        raise ValueError("Unexpected review status")
    groups, checks, seen = {}, [], set()
    def units(k):
        if k not in groups:
            if k in primary:
                items = components(primary[k])
                groups[k] = {k + "-" + str(i+1): m for i, m in enumerate(items)}
            else:
                groups[k] = {o["id"]: nodes[o["id"]] for o in meta[k]["objects"] if not o["isolated"]}
        return groups[k]

    for row in spec["rows"]:
        a, b = row["a"], row["b"]
        pair = (tuple(sorted((a, b))), row["side"])
        if (a == b or pair in seen or row["side"] not in {"left", "right", "all"}
                or row["review"] != "pending" or not row["note"].strip()
                or not spec["sources"][row["source"]].startswith("https://")
                or meta[a]["vein"] != meta[b]["vein"]
                or set(row.get("elements", {})) - {a, b}):
            raise ValueError("Invalid vessel comparison")
        selected = []
        for k in (a, b):
            units(k)
            selected.append(select(k, row, meta, groups, nodes))
        score = measure(*selected)
        shared = common(a, b, row["side"], selected, meta, units) if score["status"] == "gap" else []
        checks.append(dict(**row, **score, common=shared))
        seen.add(pair)
    touched = {s["id"] for r in checks for s in r["pieces"]}
    if set(nodes) - touched:
        raise ValueError("Unmeasured supplementary components")
    return checks


def run(selection, models, trial, branches, dest):
    if any(dest.resolve().is_relative_to(p.resolve()) for p in [BASE, selection, models, trial, branches]):
        raise ValueError("Use a separate route report directory")
    index = read(branches / "index.json")
    if (index["review"] != "pending" or index["manifest"] != digest((ROOT / "manifest.json").read_bytes())
            or index["primary"] != digest((trial / "candidates-4.0.json").read_bytes())):
        raise ValueError("Different primary atlas")
    parts, _, scene = exported(models)
    primary, _ = load_trial(trial, scene, "4.0", read(selection / "candidates.json"))
    nodes = {}
    for item in index["models"]:
        if item["id"] in parts:
            raise ValueError("Duplicate concept")
        parts[item["id"]] = item
        nodes.update(read_nodes(branches, item))
    spec = read(selection / "branch-routes.json")
    result = check_pairs(spec, parts, primary, nodes)
    data = dict(review="pending", primary=index["primary"], manifest=index["manifest"],
                branches=digest((branches / "index.json").read_bytes()), sources=spec["sources"], rows=result)
    write_json(dest / "routes.json", data)
    labels = dict(contact="均有表面相交", partial="同组部分分量相交", gap="表面有间距", absent="缺少对应分量")
    table = [["组", "侧别", "ID A", "名称 A", "ID B", "名称 B", "A 分量数", "B 分量数", "相交面数对",
              "最小间距 mm", "几何结果", "同时接触两者的同类分量", "说明", "解剖参考", "状态"]]
    pieces = [["组", "侧别", "A", "B", "分量归属", "分量 ID", "面数", "相交面数对", "到另一组最小间距 mm", "状态"]]
    for r in result:
        a, b = r["a"], r["b"]
        table.append([r["group"], r["side"], a, parts[a]["zh"], b, parts[b]["zh"], *r["counts"],
                      r["hits"], r["distance"], labels[r["status"]], ",".join(s["component"] for s in r["common"]),
                      r["note"], spec["sources"][r["source"]],
                      "待医学审核"])
        pieces.extend([[r["group"], r["side"], a, b, s["owner"], s["id"], s["faces"],
                        s["hits"], s["distance"], "待医学审核"] for s in r["pieces"]])
    write_rows(dest / "routes.csv", table)
    write_rows(dest / "route-components.csv", pieces)
    print("Checked", len(result), len(pieces)-1, {k: sum(r["status"] == k for r in result) for k in labels})


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    for name in ("selection", "models", "trial", "branches", "destination"):
        parser.add_argument(name, type=Path)
    run(*vars(parser.parse_args()).values())

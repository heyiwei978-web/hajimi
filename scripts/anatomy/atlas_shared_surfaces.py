"""Look for identical positions and triangles across labels within each visible tube cohort."""
import argparse
from collections import Counter, defaultdict
import gzip
from itertools import combinations
from pathlib import Path
import re

import numpy as np
import trimesh

from atlas_branch_routes import read_nodes
from atlas_geometry import BASE, write_json, write_rows
from atlas_recheck import load_trial, read
from atlas_review import exported
from atlas_segments import components, parse_obj, read_glb, validate_index
from atlas_source import ROOT, digest


def matches(scene):
    """Use exact stored coordinates. A position counts once per label, even across seams."""
    if len(scene) < 2:
        return []
    ids = sorted(scene)
    sizes = [len(scene[k].vertices) for k in ids]
    pts = np.vstack([scene[k].vertices for k in ids])
    if not np.isfinite(pts).all() or min(sizes) < 3:
        raise ValueError("Invalid position array")
    xyz, inv, freq = np.unique(pts, axis=0, return_counts=True, return_inverse=True)
    remap = np.split(inv.reshape(-1), np.cumsum(sizes)[:-1])
    sites = defaultdict(set)
    triangles = defaultdict(dict)
    for k, mapping in zip(ids, remap):
        active = freq[mapping] > 1
        for site in mapping[active]:
            sites[int(site)].add(k)
        m = scene[k]
        for f in mapping[m.faces[active[m.faces].all(axis=1)]]:
            # Distinguish cyclic rotation from reversal. A collapsed or repeated
            # face must not increase the number of unique triangles.
            i, j, h = map(int, f)
            key = tuple(sorted((i, j, h)))
            if i == j or j == h or h == i:
                continue
            tri = xyz[list(key)]
            if not np.any(np.cross(tri[1]-tri[0], tri[2]-tri[0])):
                continue
            sign = 1 if (j-i)*(h-j)*(h-i) > 0 else -1
            triangles[key].setdefault(k, set()).add(sign)
    coincident = Counter()
    for owners in sites.values():
        coincident.update(combinations(sorted(owners), 2))
    faces = defaultdict(list)
    for key, owners in sorted(triangles.items()):
        for a, b in combinations(sorted(owners), 2):
            i, j = owners[a], owners[b]
            winding = "ambiguous" if len(i) + len(j) > 2 else "same" if i == j else "opposite"
            faces[a, b].append((key, winding))
    result = []
    for (a, b), count in sorted(coincident.items()):
        row = dict(a=a, b=b, vertices=count, faces=len(faces[a, b]), review="pending")
        if row["faces"]:
            records = faces[a, b]
            coords = xyz[np.array([v[0] for v in records], dtype=int)]
            normals = np.cross(coords[:, 1]-coords[:, 0], coords[:, 2]-coords[:, 0])
            areas = np.linalg.norm(normals, axis=1) / 2.
            winding = Counter(t for _, t in records)
            row.update(same=winding["same"], opposite=winding["opposite"], ambiguous=winding["ambiguous"],
                       areaMm2=round(float(areas.sum()), 9),
                       point=np.round(coords[int(areas.argmax())].mean(0), 6).tolist())
        result.append(row)
    return result


def reference(root, source, index):
    validate_index(index, (source / "FMA2Obj.txt").read_bytes())
    blocks = {}
    for p in index["models"]:
        if p["mode"] == "uncertain" or p["layer"] == "bone":
            continue
        m, _, _ = parse_obj(p, (source / "obj" / (p["element"] + ".obj")).read_bytes())
        parts = components(m)
        if (not re.fullmatch("[0-9a-f]{64}", p["gzipSha256"])
                or p["asset"] != p["gzipSha256"] + ".glb.gz" or len(parts) != len(p["objects"])):
            raise ValueError("Unrecognized reference object")
        packed = (root / "objects" / p["asset"]).read_bytes()
        glb = gzip.decompress(packed)
        if (digest(packed) != p["gzipSha256"] or len(packed) != p["gzipBytes"]
                or digest(glb) != p["glbSha256"] or len(glb) != p["glbBytes"]):
            raise ValueError("Changed reference model")
        objects = {r["id"]: m for r, m in zip(p["objects"], parts)}
        values = read_glb(glb, objects)
        chosen = [values[o["id"]] for o in p["objects"] if not o["isolated"]]
        if not chosen or p["id"] in blocks:
            raise ValueError("Check reference components")
        blocks[p["id"]] = trimesh.util.concatenate(chosen)
    return blocks


def describe(tag, scene):
    rows = matches(scene)
    print(tag, len(scene), "matched positions", len(rows), "shared triangles",
          sum(r["faces"] > 0 for r in rows), sum(r["faces"] for r in rows), flush=True)
    return dict(name=tag, labels=sorted(scene), pairs=rows)


def scan(selection, models, trial, branches, source, records, destination):
    paths = [selection, models, trial, branches, source, records, BASE]
    if any(destination.resolve().is_relative_to(p.resolve()) for p in paths):
        raise ValueError("Separate output directory required")
    data = read(branches / "index.json")
    if (data["review"] != "pending" or data["manifest"] != digest((ROOT / "manifest.json").read_bytes())
            or data["primary"] != digest((trial / "candidates-4.0.json").read_bytes())):
        raise ValueError("Different candidate release")
    parts, _, display = exported(models)
    active, _ = load_trial(trial, display, "4.0", read(selection / "candidates.json"))
    tubes = {k: active[k] for k, p in parts.items() if p["layer"] in ("vessel", "nerve")}
    for m in data["models"]:
        k = m["id"]
        if k in parts:
            raise ValueError("Repeated concept")
        parts[k] = m
        tubes[k] = trimesh.util.concatenate(list(read_nodes(branches, m).values()))
    groups = [describe("extended", tubes)]
    later = read(records / "segments.json")
    raw = reference(records, source, later)
    parts.update({p["id"]: p for p in later["models"]})
    for tag in ("primary", "comparison"):
        ids = later["network"]["groups"][tag]
        groups.append(describe(tag, {k: raw[k] for k in ids if k in raw}))
    saved = dict(review="pending", primary=data["primary"], branches=digest((branches / "index.json").read_bytes()),
                 reference=digest((records / "segments.json").read_bytes()), groups=groups)
    write_json(destination / "shared.json", saved)
    head = ["范围", "A", "名称 A", "B", "名称 B", "同坐标顶点", "相同三角面", "同向", "反向", "面向混合",
            "相同三角面总面积 mm²", "审核"]
    write_rows(destination / "shared.csv", [head] + [
        [g["name"], r["a"], parts[r["a"]]["zh"], r["b"], parts[r["b"]]["zh"], r["vertices"], r["faces"],
         r.get("same", 0), r.get("opposite", 0), r.get("ambiguous", 0), r.get("areaMm2", 0), "待医学审核"]
        for g in groups for r in g["pairs"]])


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    for name in ("selection", "models", "trial", "branches", "source", "records", "destination"):
        parser.add_argument(name, type=Path)
    scan(*vars(parser.parse_args()).values())

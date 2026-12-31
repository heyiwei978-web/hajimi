"""Same-release, same-layer screening for tubes intersecting bone surfaces.

The legacy course table also includes two source-only pairs. Keep these
rows for provenance, without counting them as new separations.
"""
import argparse
import csv
from functools import lru_cache
import gzip
import io
from pathlib import Path
import re

import igl
import numpy as np
import trimesh

from atlas_branch_routes import read_nodes
from atlas_coincident import flat_mask
from atlas_geometry import BASE, TUBES, mesh, write_json, write_rows
from atlas_recheck import load_trial, read
from atlas_relax import Sheet, intersect, self_count, solid
from atlas_review import DEST, exported
from atlas_source import ROOT, digest


def valid(m):
    return bool(m.is_volume and not np.any(flat_mask(m)) and not self_count(m))


def inside(m, bone):
    """Depth is a vertex sample, not a continuous penetration bound."""
    w = igl.fast_winding_number(bone.vertices, bone.faces, m.vertices)
    if not np.all(np.isfinite(w)):
        raise ValueError("Non-finite winding")
    ids = np.flatnonzero(np.abs(w) > .5)
    if not len(ids):
        return ids, np.empty(0)
    dist = igl.point_mesh_squared_distance(m.vertices[ids], bone.vertices, bone.faces)[0]
    if not np.isfinite(dist).all() or np.any(dist < 0):
        raise ValueError("Invalid vertex depth")
    return ids, np.sqrt(dist)


def measure(a, b, closed):
    if not closed:
        return dict(overlapMm3=None, overlapParts=None, percent=None)
    u, v = solid(a), solid(b)
    if not u.num_tri() or not v.num_tri():
        raise ValueError("Not a closed solid")
    result = u ^ v
    volume = result.volume()
    if not np.isfinite(volume) or volume < -1.e-9 or volume > min(a.volume, b.volume) + 1.e-6:
        raise ValueError("Unexpected intersection volume")
    volume = max(0., volume)
    return dict(overlapMm3=round(volume, 9), overlapParts=len(result.decompose()),
                percent=round(100.*volume / a.volume, 6))


def read_muscle(folder, item):
    k, node = item["id"], item["node"]
    if (node != "TRY-" + k or item["layer"] != "muscle" or item["review"] != "pending"
            or not re.fullmatch("[0-9a-f]{64}", item["gzipSha256"])
            or item["asset"] != item["gzipSha256"] + ".glb.gz"):
        raise ValueError("Invalid supplemental variant")
    data = (folder / "objects" / item["asset"]).read_bytes()
    glb = gzip.decompress(data)
    if (digest(data) != item["gzipSha256"] or len(data) != item["gzipBytes"]
            or digest(glb) != item["glbSha256"] or len(glb) != item["glbBytes"]):
        raise ValueError("Supplemental variant changed")
    scene = trimesh.load(io.BytesIO(glb), file_type="glb", process=False)
    transform, name = scene.graph[node]
    m = scene.geometry[name]
    if (set(scene.graph.nodes_geometry) != {node} or not np.array_equal(transform, np.eye(4))
            or len(m.faces) != item["triangles"][1]):
        raise ValueError("Unexpected supplemental muscle")
    return mesh(m.vertices * 1000., m.faces)


def scenes(selection, models, trial, branches):
    index = read(branches / "index.json")
    if (index["primary"] != digest((trial / "candidates-4.0.json").read_bytes())
            or index["manifest"] != digest((ROOT / "manifest.json").read_bytes())
            or index["review"] != "pending" or index["dataset"] != "BodyParts3D 4.0"):
        raise ValueError("Wrong manifest or primary baseline")
    parts, raw, display = exported(models)
    primary, changed = load_trial(trial, display, "4.0", read(selection / "candidates.json"))
    combined = dict(primary)
    for p in index["models"]:
        k = p["id"]
        if k in parts or k.startswith("BP3-") or p.get("held"):
            raise ValueError("Unexpected additional vessel")
        blocks = read_nodes(branches, p)
        if not blocks:
            raise ValueError("No visible vessel component")
        combined[k] = trimesh.util.concatenate(list(blocks.values()))
        parts[k] = p
    amended = set()
    for p in index["variants"]:
        k = p["id"]
        if k in changed or k in amended or k not in primary or parts[k]["layer"] != "muscle":
            raise ValueError("Overlapping or invalid muscle variant")
        amended.add(k)
        combined[k] = read_muscle(branches, p)
    sources = dict(review="pending", primary=index["primary"], manifest=index["manifest"],
                   branches=digest((branches / "index.json").read_bytes()))
    return sources, parts, raw, primary, combined


def neighbours(model, bounds, pad=0.):
    lo, hi = model.bounds
    for key, (low, high) in bounds.items():
        if (low <= hi + pad).all() and (high >= lo - pad).all():
            yield key


def detail(a, b, hit, fixed, closed):
    touching = np.unique(a.faces[hit[0]])
    ids, depth = inside(a, b)
    locked = np.isin(ids, fixed)
    return dict(hits=len(hit[0]), seed=len(touching), blocked=np.intersect1d(touching, fixed).size,
                inside=len(ids), insideFixed=int(locked.sum()),
                maxDepth=round(float(depth.max(initial=0)), 6),
                lockedDepth=round(float(depth[locked].max(initial=0)), 6),
                freeDepth=round(float(depth[~locked].max(initial=0)), 6),
                **measure(a, b, closed))


def survey(parts, raw, primary, combined, records):
    @lru_cache(maxsize=128)
    def sheet(k):
        return Sheet(combined[k])

    @lru_cache(maxsize=None)
    def clean(k):
        return valid(combined[k])

    rows = []
    bounds = {k: m.bounds for k, m in combined.items()}
    bones = [j for j in combined if parts[j]["layer"] == "bone"]
    tubes = [k for k in combined if parts[k]["layer"] in TUBES]
    pending = {(r[0], r[2]): (int(r[4]), int(r[5])) for r in records}
    if len(pending) != len(records):
        raise ValueError("Duplicate course record")
    source_only = []
    for k in sorted(tubes):
        a = combined[k]
        possible = sorted(set(neighbours(a, bounds)) - {k})
        hits = {j: h for j in possible if j in bones and (h := intersect(sheet(k), sheet(j))) is not None}
        if not hits:
            continue
        # Freeze faces touching any neighbouring structure, across every
        # layer in the supplemental view. The fit rechecks both views.
        others = {j: np.unique(a.faces[h[0]]) for j in possible
                  if (h := hits.get(j) or intersect(sheet(k), sheet(j))) is not None}
        shifted = k in raw and (not np.array_equal(a.vertices, raw[k].vertices)
                                or not np.array_equal(a.faces, raw[k].faces))
        for j, h in hits.items():
            locks = [ids for other, ids in others.items() if other != j]
            frozen = np.unique(np.concatenate(locks)) if locks else np.array([], dtype=int)
            b = combined[j]
            if k in primary:
                if (k, j) not in pending:
                    raise ValueError("New tube-bone pair " + k + " " + j)
                old, prior = pending.pop((k, j))
                if prior != len(h[0]):
                    raise ValueError("Existing course changed " + k + " " + j)
            else:
                old = prior = len(h[0])
            sound = [clean(k), clean(j)]
            stats = detail(a, b, h, frozen, all(sound))
            rows.append(dict(a=k, b=j, supplemental=k not in primary, layer=parts[k]["layer"],
                             source=old, baseline=prior, closed=sound, shifted=shifted, review="pending", **stats))
        if len(rows) // 40 != (len(rows)-len(hits)) // 40:
            print("Measured", len(rows), flush=True)
    for (a, b), (source, prior) in sorted(pending.items()):
        if (not source or prior or a not in primary or b not in primary
                or intersect(sheet(a), sheet(b)) is not None):
            raise ValueError("Unaccounted existing contact")
        source_only.append(dict(a=a, b=b, source=source, baseline=prior, review="pending"))
    return dict(tubes=len(tubes), mainTubes=sum(k in primary for k in tubes), bones=len(bones),
                tested=len(tubes)*len(bones), contacts=rows, sourceOnly=source_only)


def run(selection, models, trial, branches, dest):
    if (dest.exists() or any(dest.resolve().is_relative_to(p.resolve())
                             for p in [BASE, selection, models, trial, branches])):
        raise ValueError("Use a new report directory outside the site and sources")
    sources, parts, raw, main, combined = scenes(selection, models, trial, branches)
    with (DEST / "course-bones.csv").open(encoding="utf-8") as stream:
        legacy = list(csv.reader(stream))[1:]
    data = survey(parts, raw, main, combined, legacy)
    write_json(dest / "bone-contacts.json", dict(**sources, **data))
    headings = ["管道", "名称", "骨", "骨名", "补充组", "管面可量体积", "骨面可量体积", "既有调整",
                "原始面片对", "本次初始面片对", "交会顶点", "交会中重用顶点", "疑在骨内顶点", "其中锁定",
                "最深样点 mm", "锁定最深 mm", "其余最深 mm", "交集 mm³", "交集分量", "占管模型 %", "状态"]
    write_rows(dest / "bone-contacts.csv", [headings] + [
        [r["a"], parts[r["a"]]["zh"], r["b"], parts[r["b"]]["zh"], r["supplemental"],
         *r["closed"], r["shifted"], r["source"], r["hits"], r["seed"], r["blocked"], r["inside"],
         r["insideFixed"], r["maxDepth"], r["lockedDepth"], r["freeDepth"],
         r["overlapMm3"], r["overlapParts"], r["percent"], "待医学审核"] for r in data["contacts"]])
    print("Tested, intersecting and already separated", data["tested"], len(data["contacts"]),
          len(data["sourceOnly"]), flush=True)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    for name in ("selection", "models", "trial", "branches", "destination"):
        parser.add_argument(name, type=Path)
    run(*vars(parser.parse_args()).values())

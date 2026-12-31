"""Compare two source elements while keeping the conflicting label on hold."""
import argparse
import io
from pathlib import Path
import zipfile

import igl
import numpy as np
import trimesh

from atlas_branch_routes import read_nodes
from atlas_branch_surfaces import export_one
from atlas_geometry import BASE, mesh, write_json, write_rows
from atlas_landmarks import witness
from atlas_recheck import read
from atlas_relax import stored
from atlas_review import exported
from atlas_source import ROOT, digest


def samples(m):
    return np.vstack([m.vertices, m.triangles_center, m.vertices[m.edges_unique].mean(1)])


def comparison(a, b):
    """Reflect only the temporary sample reference. Never export a reflection."""
    if (a.bounds[0, 0] <= 0 or b.bounds[1, 0] >= 0 or not a.is_volume or not b.is_volume):
        raise ValueError("Unconfirmed sides for isolated comparison")
    other = mesh(b.vertices * [-1., 1., 1.], b.faces[:, ::-1])
    values = [np.sqrt(igl.point_mesh_squared_distance(samples(x), y.vertices, y.faces)[0])
              for x, y in [(a, other), (other, a)]]
    distances = np.concatenate(values)
    if not np.isfinite(distances).all():
        raise ValueError("Non-finite surface distances")
    return dict(counts=list(map(len, values)), largestMm=round(float(distances.max()), 6),
                p95Mm=round(float(np.percentile(distances, 95)), 6),
                volumeMm3=[round(float(m.volume), 6) for m in (a, b)])


def against(rule, items, held, other, peers):
    def ordered(group):
        return sorted(group.items(), key=lambda x: x[1].bounds[0, 1])
    if (rule["review"] != "pending" or len(held) != len(other) or len(held) != rule["counts"]
            or rule["id"] != "HOLD-" + rule["element"]):
        raise ValueError("Changed held comparison")
    for k, side in (("leftControl", "left"), ("rightControl", "right")):
        p = items[rule[k]]
        if p["side"] != side or p["layer"] != "vessel" or not p["vein"]:
            raise ValueError("Wrong guide surface")
    rows = []
    for (a, x), (b, y) in zip(ordered(held), ordered(other), strict=True):
        row = comparison(x, y)
        row.update(a=a, b=b, left=witness(x, peers[rule["leftControl"]]),
                   right=witness(y, peers[rule["rightControl"]]), review="pending")
        rows.append(row)
    return rows


def inspect(rule, manifest, extra, data, dest, parts, peers):
    k, fj, source = rule["source"], rule["element"], parts[rule["source"]]
    records = [s for s in source["sources"] if s["element"] == fj and s.get("held")]
    if (len(records) != 1 or source["side"] != "right" or not source.get("vein")
            or digest(data) != records[0]["sha256"] or records[0]["concept"] != k
            or records[0]["representation"] != source["representation"]):
        raise ValueError("Can only inspect the pinned, explicitly held element")
    o = trimesh.load(io.BytesIO(data), file_type="obj", force="mesh", skip_materials=True, process=False)
    o.merge_vertices(merge_tex=True, merge_norm=True)
    o.update_faces(o.nondegenerate_faces() & o.unique_faces())
    o.remove_unreferenced_vertices()
    x, y, z = o.vertices.T
    original = mesh(stored(np.column_stack([x, z, -y])), o.faces)
    item = dict(id=rule["id"], zh=rule["zh"], en=source["en"], concept=k, sourceSide=source["side"],
                layer="vessel", vein=True, side="unconfirmed", representation=source["representation"],
                sources=records, held=True, review="pending")
    metadata, _, active = export_one(dest / "objects", item, {fj: original}, {},
                                    manifest["credit"] + " Isolated label comparison only. Axes and units converted.")
    peer = next(p for p in manifest["models"] if p["id"] == rule["other"] and p["vein"])
    pack = read_nodes(extra, peer)
    selected = {t["id"]: pack[t["id"]] for t in peer["objects"]
                if not t["isolated"] and t["element"] == rule["otherElement"]}
    measure = against(rule, parts, active, selected, peers)
    total = comparison(original, trimesh.util.concatenate(list(selected.values())))
    return dict(spec=rule, model=metadata, samples=measure, total=total, review="pending")


def run(selection, archive, models, branches, dest):
    if any(dest.resolve().is_relative_to(p.resolve()) for p in (BASE, selection, models, branches)):
        raise ValueError("Separate inspection output required")
    rules = read(selection / "branch-holds.json")
    index = read(branches / "index.json")
    if (index["review"] != "pending" or index["manifest"] != digest((ROOT / "manifest.json").read_bytes())
            or index["archive"] != digest(archive.read_bytes())):
        raise ValueError("Different atlas release")
    parts, _, peers = exported(models)
    (dest / "objects").mkdir(parents=True, exist_ok=False)
    with zipfile.ZipFile(archive) as z:
        results = []
        for rule in rules:
            s = next(row for row in parts[rule["source"]]["sources"] if row["element"] == rule["element"])
            results.append(inspect(rule, index, branches, z.read(s["file"]), dest, parts, peers))
    table = [["隔离分量", "对照分量", "左侧采样数", "右侧采样数", "最大偏差 mm", "95 分位 mm",
              "左侧参照相交面数对", "右侧参照相交面数对", "状态"]]
    for r in results:
        table.extend([[p["a"], p["b"], *p["counts"], p["largestMm"], p["p95Mm"],
                       p["left"]["hits"], p["right"]["hits"], "隔离，待医学审核"] for p in r["samples"]])
    write_rows(dest / "holds.csv", table)
    write_json(dest / "holds.json", dict(review="pending", manifest=index["manifest"], results=results,
                                          branches=digest((branches / "index.json").read_bytes())))
    print("Isolated objects, measured pairs, bytes", len(results), len(table)-1,
          sum(r["model"]["gzipBytes"] for r in results))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    for name in ("selection", "archive", "models", "branches", "destination"):
        parser.add_argument(name, type=Path)
    run(*vars(parser.parse_args()).values())

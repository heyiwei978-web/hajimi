"""Recheck exported GLB geometry and screen labelled neighbourhoods in mm."""
import argparse
import csv
import io
import json
from pathlib import Path

import igl
import numpy as np
from scipy.spatial import cKDTree
import trimesh

from atlas_geometry import BASE, KINDS, mesh, write_rows
from atlas_relax import Sheet, compact, counts, intersect, scan
from atlas_source import ROOT, digest, table

DEST = BASE / "docs/anatomy-body"


def exported(directory, root=ROOT):
    data = json.loads((root / "manifest.json").read_text(encoding="utf-8"))
    parts = {p["id"]: p for p in data["parts"]}
    raw, models = {}, {}
    for entry in data["models"]:
        glb = (directory / (entry["id"] + ".glb")).read_bytes()
        if digest(glb) != entry["glbSha256"]:
            raise ValueError("Unexpected model " + entry["id"])
        scene = trimesh.load(io.BytesIO(glb), file_type="glb", process=False)
        if set(scene.graph.nodes_geometry) != set(entry["parts"]):
            raise ValueError("Part list changed")
        for k in scene.graph.nodes_geometry:
            transform, node = scene.graph[k]
            obj = scene.geometry[node]
            if not np.array_equal(transform, np.eye(4)):
                raise ValueError("Unrecognised transform")
            m = mesh(np.asarray(obj.vertices, dtype=np.float64)*1000, obj.faces)
            if entry["version"] != "display":
                raw[k] = m
            if entry["version"] != "source":
                models[k] = m
    if set(raw) != set(parts) or set(models) != set(parts):
        raise ValueError("Missing surface")
    return parts, raw, models


def edges(m, distances, upper):
    ids = m.edges_unique
    e = m.vertices[ids]
    half = np.linalg.norm(e[:, 1]-e[:, 0], axis=1)/2
    # One endpoint must be within half an edge length of a minimizer.
    keep = distances[ids].min(1) <= upper + half + 1e-8
    return np.asarray(e[keep]), half[keep]


def closest_surfaces(m, n):
    """For disjoint triangles, return distance and two ordered witnesses in mm."""
    da, _, to_n = igl.point_mesh_squared_distance(m.vertices, n.vertices, n.faces)
    db, _, to_m = igl.point_mesh_squared_distance(n.vertices, m.vertices, m.faces)
    a, b = np.sqrt(da), np.sqrt(db)
    im, jn = int(a.argmin()), int(b.argmin())
    d = min(a[im], b[jn])
    points = (m.vertices[im], to_n[im]) if d == a[im] else (to_m[jn], n.vertices[jn])
    if d == 0:
        return 0., points
    e, h = edges(m, a, d)
    f, g = edges(n, b, d)
    swapped = len(e) > len(f)
    if swapped:
        e, f, h, g = f, e, g, h
    if not len(e):
        return float(d), points
    centers = f.mean(1)
    tree = cKDTree(centers)
    radius = g.max()
    for start in range(0, len(e), 512):
        u = e[start:start+512]
        hits = tree.query_ball_point(u.mean(1), d + h[start:start+len(u)] + radius + 1e-8)
        if not any(hits):
            continue
        i = np.repeat(np.arange(len(u)), [len(x) for x in hits])
        j = np.concatenate(hits).astype(int)
        x, y = u[i], f[j]
        p, q, r = x[:,1]-x[:,0], y[:,1]-y[:,0], y[:,0]-x[:,0]
        normal = np.cross(p, q)
        norm = (normal*normal).sum(1)
        s = (np.cross(r, q)*normal).sum(1)
        t = (np.cross(r, p)*normal).sum(1)
        ok = (s > 0) & (s < norm) & (t > 0) & (t < norm)
        if ok.any():
            ids = np.flatnonzero(ok)
            distances = np.abs((r[ok]*normal[ok]).sum(1)) / np.sqrt(norm[ok])
            best = int(distances.argmin())
            if distances[best] < d:
                d, z = distances[best], ids[best]
                left = x[z, 0] + p[z] * (s[z] / norm[z])
                right = y[z, 0] + q[z] * (t[z] / norm[z])
                points = (right, left) if swapped else (left, right)
    return float(d), points


def edge_gap(m, n):
    return closest_surfaces(m, n)[0]


def distance(m, n):
    a, b = Sheet(m), Sheet(n)
    if intersect(a, b) is not None:
        return 0.
    # Vertex-vertex distance is an upper bound. Restrict the full skew-edge
    # check to triangles that could possibly improve it, keeping ALL edges.
    if len(a.v) > len(b.v):
        a, b = b, a
    d = cKDTree(b.v).query(a.v)[0].min() + .00001
    def trim(s, other):
        ids = s.possible(other.lo - d, other.hi + d)
        return mesh(*compact(s.v, s.f[ids]))
    return edge_gap(trim(a, b), trim(b, a))


def near_areas(parts, raw, models, root=ROOT, destination=DEST):
    refs = json.loads((root / "target-references.json").read_text(encoding="utf-8"))
    result = [["肌肉ID", "肌肉", "目标ID", "目标", "检查范围", "源面最近 mm", "展示面最近 mm",
               "观察", "审核状态", "范围依据"]]
    seen = set()
    for item in table("targets",root):
        a, b = item["source"], item["target"]
        if a not in parts or b not in parts:
            continue
        if (a,b) in seen or parts[a]["layer"] != "muscle" or parts[b]["layer"] not in ("bone","fascia","cartilage"):
            raise ValueError("Unmapped reference")
        if {parts[a]["side"], parts[b]["side"]} == {"left","right"}:
            raise ValueError("Contralateral mapping")
        seen.add((a,b))
        d0 = distance(raw[a], raw[b])
        d1 = distance(models[a], models[b])
        note = "相交或接触" if d1 == 0 else "表面近接" if d1 <= 2 else "整体间距超过 2 mm"
        result.append([a, parts[a]["zh"], b, parts[b]["zh"], item["region"], round(d0,6),
                       round(d1,6), note, "缺少逐束止点，待医学审核", refs[item["reference"]]])
        if len(seen) % 25 == 0:
            print("Proximity", len(seen), flush=True)
    if root != ROOT:
        result[0][5] = "网页基准面最近 mm"
    write_rows(destination / "target-distances.csv", result)
    print("Regions checked", len(seen), "above 2 mm", sum(r[6] > 2 for r in result[1:]),
          "new", sum(r[6] > 2 >= r[5] for r in result[1:]), flush=True)


def recheck(parts, raw, models, destination=DEST):
    with (destination / "interfaces.csv").open(encoding="utf-8", newline="") as f:
        rows = list(csv.reader(f))[1:]
    for i, view in enumerate((raw, models)):
        tests = counts(scan(parts, view))
        for kind, (n, pairs) in zip(KINDS, tests):
            expected = {(r[1], r[3]): int(r[5+i]) for r in rows if r[0] == kind and int(r[5+i])}
            if pairs != expected:
                raise ValueError("Contact report mismatch " + kind)
            print("display" if i else "source", kind, n, len(pairs), sum(pairs.values()), flush=True)


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("directory", type=Path)
    parser.add_argument("--surfaces", action="store_true")
    args = parser.parse_args()
    content = exported(args.directory)
    if args.surfaces:
        recheck(*content)
    if (ROOT / "targets.tsv").exists() and any(p["stage"] == "trunk" for p in content[0].values()):
        near_areas(*content)
    if (ROOT / "organ-adjacencies.tsv").exists():
        from atlas_organs import check_organs
        check_organs(*content, DEST, distance)
    if (ROOT / "connections.tsv").exists():
        from atlas_routes import connections
        connections(*content, DEST, distance)

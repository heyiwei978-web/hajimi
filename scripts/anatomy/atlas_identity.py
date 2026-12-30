"""Compare two released surfaces exactly, with no registration or label transfer."""
import io
import json
import re

import numpy as np
import trimesh

from atlas_geometry import mesh
from atlas_source import ROOT, digest


def oriented(m):
    # Preserve every vertex, every triangle, multiplicity and winding. Only
    # ordering and cyclic rotations of triangle indices may differ.
    order = np.lexsort(m.vertices.T)
    vertices = m.vertices[order]
    if len(np.unique(vertices, axis=0)) != len(vertices):
        raise ValueError("Non-unique vertices require manual comparison")
    labels = np.argsort(order)[m.faces]
    start = labels.argmin(1)
    arranged = labels[np.arange(len(labels))[:, None], (start[:, None] + np.arange(3)) % 3]
    return vertices, arranged[np.lexsort(arranged.T)]


def same_surface(a, b):
    return all(np.array_equal(p, q) for p, q in zip(oriented(a), oriented(b)))


def compare(item, body, folder):
    if folder is None:
        raise ValueError("Original 4.0 models required for comparison")
    catalog = json.loads((ROOT / "manifest.json").read_text(encoding="utf-8"))
    k = item["compareWith"]
    part, = [p for p in catalog["parts"] if p["id"] == k]
    element, = part["sources"]
    if (element["element"] != item["element"] or element["headerVersion"] != "4.0"
            or element["concept"] != k or part["review"] != "pending"):
        raise ValueError("Source identifier does not match the reference")
    pack, = [p for p in catalog["models"] if p["version"] != "display" and k in p["parts"]]
    if not re.fullmatch("[A-Za-z0-9_-]+", pack["id"]):
        raise ValueError("Unexpected pack ID")
    raw = (folder / (pack["id"] + ".glb")).read_bytes()
    if digest(raw) != pack["glbSha256"]:
        raise ValueError("Original GLB changed")
    scene = trimesh.load(io.BytesIO(raw), file_type="glb", process=False)
    transform, node = scene.graph[k]
    q = scene.geometry[node]
    ref = mesh(np.asarray(q.vertices, dtype=float) * 1000, q.faces)
    if not np.array_equal(transform, np.eye(4)) or not same_surface(ref, body):
        raise ValueError("Cannot assert a shared surface")
    return dict(id=k, zh=part["zh"], en=part["en"], file=element["file"],
                sourceSHA256=element["sha256"], glbSHA256=pack["glbSha256"],
                vertices=len(ref.vertices), triangles=len(ref.faces), review="pending")

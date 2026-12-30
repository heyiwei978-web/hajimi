"""Generate matched local slices of two exported surfaces at a remeasured gap.

The plane contains the separation segment. Its second axis points toward
the nearest component centre of the old intersection. It is a local
geometric view, not a named anatomical plane or a lumen measurement.
"""
import argparse
from pathlib import Path

import manifold3d as md
import numpy as np

from atlas_bone_audit import read_candidate
from atlas_geometry import BASE, write_json
from atlas_recheck import read
from atlas_relax import solid
from atlas_review import closest_surfaces, exported
from atlas_source import ROOT, digest


def polygons(section):
    return [np.round(r, 8).tolist() for r in section.to_polygons()]


def trace_gap(paths, point):
    """Point to nearest line segment, including the polygon closing edge."""
    if not paths:
        raise ValueError("Empty section")
    best = np.inf
    for loop in paths:
        v = np.array(loop)
        e = np.roll(v, -1, axis=0)-v
        w = point-v
        t = np.clip((w*e).sum(1) / np.maximum((e*e).sum(1), 1.e-24), 0., 1.)
        best = min(best, np.linalg.norm(w-t[:, None]*e, axis=1).min())
    return float(best)


def centre_of_mass(piece):
    data = piece.to_mesh64()
    v = np.asarray(data.vert_properties[:, :3])
    offset = v.mean(0)
    t = (v-offset)[data.tri_verts]
    weight = np.linalg.det(t)
    if weight.sum() < 1.e-11:
        raise ValueError("Invalid overlap mass")
    return offset + np.average(t.sum(1), weights=weight, axis=0)/4.


def frame(p, q, towards):
    centre = .5*(p+q)
    u = (q-p)/np.linalg.norm(q-p)
    v = towards-centre
    v = v-u*(u@v)
    if np.linalg.norm(v) < 1.e-7:
        v = np.cross(u, np.eye(3)[np.argmin(np.abs(u))])
    v /= np.linalg.norm(v)
    basis = np.stack([u, v, np.cross(u, v)])
    if not np.allclose(basis@basis.T, np.eye(3), rtol=0., atol=1.e-8):
        raise ValueError("Non-orthogonal frame")
    return centre, basis


def profile(a, q, b, expected, span=12.):
    gap, (p, r) = closest_surfaces(q, b)
    if gap < .01 or gap >= span/4 or round(float(gap), 6) != expected:
        raise ValueError("Unmatched gap")
    before, after, bone = [solid(m) for m in (a, q, b)]
    prior = before ^ bone
    if prior.is_empty() or not (after ^ bone).is_empty():
        raise ValueError("Missing or residual overlap")
    centres = [centre_of_mass(piece) for piece in prior.decompose() if piece.volume() > 1.e-10]
    centre, axes = frame(p, r, min(centres, key=lambda c: np.linalg.norm(c-.5*(p+r))))
    matrix = np.column_stack([axes, -axes@centre])
    window = md.CrossSection.square([span, span], center=True)
    old, new, fixed = [s.transform(matrix).slice(0.) ^ window for s in (before, after, bone)]
    overlap = old ^ fixed
    if (not (new ^ fixed).is_empty() or overlap.area() < 1.e-8 or
            min(old.area(), new.area(), fixed.area()) <= 0.):
        raise ValueError("Uninformative or intersecting slice")
    paths = dict(before=polygons(old), after=polygons(new), bone=polygons(fixed), overlap=polygons(overlap))
    errors = [trace_gap(paths[name], np.array([x, 0.])) for name, x in (("after", -.5*gap), ("bone", .5*gap))]
    if max(errors) > 1.e-5:
        raise ValueError("Witness outside traced section")
    return dict(span=span, gap=round(gap, 9), origin=np.round(centre, 9).tolist(),
                axes=np.round(axes, 10).tolist(), paths=paths, errorMm=np.round(errors, 9).tolist(),
                overlapMm2=round(overlap.area(), 9))


def generate(models, folder, destination):
    if destination.exists() or any(destination.resolve().is_relative_to(d.resolve())
                                   for d in (BASE, models, folder)):
        raise ValueError("Use a fresh external output folder")
    path = folder / "adjustments.json"
    index = read(path)
    if index["review"] != "pending" or index["manifest"] != digest((ROOT / "manifest.json").read_bytes()):
        raise ValueError("Unexpected index")
    _, raw, _ = exported(models)
    items = {}
    for m in index["variants"]:
        k, j = m["id"], m["rule"]["bone"]
        if k in items:
            raise ValueError("Duplicate profile")
        a, b = raw[k], raw[j]
        q = read_candidate(folder, m, m["rule"], a, b)
        data = profile(a, q, b, m["after"]["distance"])
        print(k, j, data["gap"], data["overlapMm2"], data["errorMm"], flush=True)
        items[k] = dict(bone=j, **data)
    write_json(destination / "profiles.json", dict(index=digest(path.read_bytes()),
                                                   review="pending", items=items))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    for name in ("models", "folder", "destination"):
        parser.add_argument(name, type=Path)
    generate(**vars(parser.parse_args()))

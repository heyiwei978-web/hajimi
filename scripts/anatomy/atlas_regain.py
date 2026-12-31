"""Recover a bounded patch of a pinned source. Never create a tendon or a bridge."""
from dataclasses import dataclass

import igl
import manifold3d as md
import numpy as np

from atlas_geometry import mesh
from atlas_margin import departures
from atlas_relax import (Sheet, clearance, intersect, metrics, prepare,
                         self_count, solid, to_mesh)
from atlas_review import distance


@dataclass(frozen=True)
class Recovery:
    subject: str
    bone: str
    neighbor: str
    fixed: tuple
    radius: float
    tolerance: float
    offset: float = .012


def closest_patch(m, n):
    """Find a point ON m. The exact edge check remains the reference distance.

    Start on both sides of the gap, with projections of the nearest vertices.
    Alternating projections only select the patch. They never determine
    whether a bone distance passed the threshold.
    """
    def near(points, body):
        return igl.point_mesh_squared_distance(points, body.vertices, body.faces)

    d1, _, y = near(m.vertices, n)
    d2, _, x = near(n.vertices, m)
    i, j = d1.argsort()[:24], d2.argsort()[:24]
    target = np.vstack([y[i], n.vertices[j]])
    for _ in range(5):
        _, _, source = near(target, m)
        ds, _, target = near(source, n)
    return source[ds.argsort()[0]]


def patch_of(source, point, radius):
    if not np.isfinite(radius) or not .1 <= radius <= 3.5:
        raise ValueError("Unbounded selection")
    s = solid(source)
    if not s.num_tri():
        s = prepare(source)
    if s is None:
        raise ValueError("No source volume")
    # The sphere is a selection window, never material to be unioned.
    return s ^ md.Manifold.sphere(radius, 24).translate(tuple(point))


def verify_change(old, q, gaining):
    if not (old.is_volume and q.is_volume) or self_count(q) > self_count(old):
        raise ValueError("Invalid recovered volume or new self-intersections")
    delta = q.volume - old.volume
    if not 0 < (delta if gaining else -delta) <= .0011 * old.volume:
        raise ValueError("Net volume change")
    if metrics(old)[0] != metrics(q)[0] or abs(q.bounds - old.bounds).max() > 2.01:
        raise ValueError("Recovered component or bounds changed")
    if max(departures(old, q)[1], departures(q, old)[1]) > 4:
        raise ValueError("Excessive surface departure")


def restore(rule, parts, raw, scene):
    k, t, j = rule.subject, rule.bone, rule.neighbor
    keys = [k, t, *rule.fixed] + ([j] if j else [])
    if (len(set(keys)) != len(keys) or len({p.startswith("BP3-") for p in keys}) != 1
            or parts[k]["layer"] != "muscle" or parts[t]["layer"] != "bone"
            or (j and parts[j]["layer"] != "muscle")
            or not .00001 <= rule.tolerance <= .002 or not .005 <= rule.offset <= .035):
        raise ValueError("Unapproved selection")
    old, bone = scene[k], scene[t]
    original = distance(raw[k], bone)
    gap = distance(old, bone)
    if not 0 < original < gap or gap <= 2:
        raise ValueError("No measurable loss of proximity")
    point = closest_patch(raw[k], bone)
    patch = patch_of(raw[k], point, rule.radius)
    if not patch.num_tri() or (patch ^ solid(old)).volume() <= 1e-6:
        raise ValueError("Selection is detached")
    for f in rule.fixed:
        fixed = scene[f]
        tool = solid(mesh(fixed.vertices + rule.offset * fixed.vertex_normals, fixed.faces))
        if not tool.num_tri():
            raise ValueError("Invalid protected neighbor")
        patch = patch - tool
    if not patch.num_tri() or (patch ^ solid(old)).volume() <= 1e-6:
        raise ValueError("Remaining source volume is detached")
    recovered = to_mesh((solid(old) + patch).simplify(rule.tolerance))
    verify_change(old, recovered, True)
    after = distance(recovered, bone)
    if not original - .01 <= after < gap - .0001:
        raise ValueError("Proximity not restored within source bounds")
    changed = {k: recovered}
    if j:
        neighbor = scene[j]
        tool = clearance(patch, rule.offset)
        relieved = to_mesh((solid(neighbor) - tool).simplify(rule.tolerance))
        verify_change(neighbor, relieved, False)
        if relieved.volume < .90 * raw[j].volume or intersect(Sheet(recovered), Sheet(relieved)):
            raise ValueError("Neighbor loss or renewed crossing")
        changed[j] = relieved
    return changed

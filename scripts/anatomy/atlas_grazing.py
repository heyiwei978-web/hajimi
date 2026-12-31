"""Resolve limited grazing contacts without cutting away an entire neighbor."""
from dataclasses import dataclass

import manifold3d as md
import numpy as np
import trimesh
from scipy.optimize import linear_sum_assignment

from atlas_geometry import mesh
from atlas_margin import departures
from atlas_segments import components
from atlas_relax import Sheet, intersect, prisms, self_count, solid, to_mesh
from atlas_tubes import nested


@dataclass(frozen=True)
class Grazing:
    subject: str
    targets: tuple
    baseline: tuple
    padding: float
    tolerance: float
    cavity_padding: float = 0.


def match_components(previous, result, relative=.0001, span=.3):
    """Match by location first. Equally many pieces may still hide a loss."""
    def summary(s):
        bodies = s.decompose()
        return np.array([b.bounding_box() for b in bodies]), np.array([b.volume() for b in bodies])

    a, v = summary(previous)
    b, w = summary(result)
    if len(a) != len(b) or not len(a):
        raise ValueError("Component loss or new debris")
    changes = np.abs(a[:, None, :] - b[None, :, :]).max(2)
    i, j = linear_sum_assignment(changes)
    if (changes[i, j].max() > span or
            (np.abs(v[i] - w[j]) > np.maximum(1e-10, np.abs(v[i]) * relative)).any()):
        raise ValueError("Component mismatch")


def cavity_cut(base, obstacle, rule, *, walls_only=False):
    """Handle contact with the wall of a void without connecting its shells.

    A small existing fragment may protrude very slightly out of a negative
    shell. Intersect it with a reduced copy of that void. Never turn a void
    into new solid material. All uninvolved connected surfaces are retained.
    """
    if len(rule.targets) != 1 or not .001 <= rule.cavity_padding <= .01:
        raise ValueError("Unsupported cavity margin")
    bodies, walls = components(base), components(obstacle)
    result, inside_count = [], 0
    for p in bodies:
        local = Sheet(p)
        hits = [(w, hit) for w in walls if (hit := intersect(local, Sheet(w))) is not None]
        if not hits or (walls_only and all(w.volume > 0 for w, _ in hits)):
            result.append(p)
            continue
        if len(hits) != 1 or not p.is_volume or self_count(p):
            raise ValueError("Ambiguous shell contact")
        w, (_, ids) = hits[0]
        original = solid(p)
        if w.volume < 0:
            void = w.copy()
            void.invert()
            if (not void.is_volume or self_count(void) or
                    (original ^ solid(void)).volume() < .9999 * p.volume):
                raise ValueError("No verified grazing cavity")
            reduced = mesh(void.vertices - rule.cavity_padding * void.vertex_normals, void.faces)
            if not reduced.is_volume or self_count(reduced):
                raise ValueError("Invalid reduced cavity")
            part = to_mesh((original ^ solid(reduced)).simplify(.00001))
            inside_count += 1
        else:
            cut = [original, *prisms(w, ids, rule.padding)]
            part = to_mesh(md.Manifold.batch_boolean(cut, md.OpType.Subtract).simplify(rule.tolerance))
        if (not part.is_volume or self_count(part) or len(components(part)) != 1
                or part.euler_number < p.euler_number or not .9999 < part.volume / p.volume < 1.):
            raise ValueError("Lost or perforated shell")
        result.append(part)
    if not inside_count:
        raise ValueError("No intersecting cavity")
    return trimesh.util.concatenate(result)


@dataclass(frozen=True)
class PairedGrazing(Grazing):
    remaining: int = 0


def paired_shave(rule, parts, scene):
    """Cut the protruding fragment within the cavity. On the exterior,
    change the opposing surface, preserving the nearest point to the bone.
    """
    if (len(rule.targets) != 1 or len(rule.baseline) != 1 or
            not 0 < rule.remaining < rule.baseline[0] <= 400):
        raise ValueError("Invalid dual contact")
    a, b = rule.subject, rule.targets[0]
    if (a == b or a.startswith("BP3-") != b.startswith("BP3-") or
            any(parts[k]["layer"] != "muscle" or not scene[k].is_volume for k in (a, b))):
        raise ValueError("Invalid paired muscles")
    x, y = scene[a], scene[b]
    hit = intersect(Sheet(x), Sheet(y))
    if hit is None or len(hit[0]) != rule.baseline[0]:
        raise ValueError("Unexpected contact count")
    q = cavity_cut(x, y, rule, walls_only=True)
    match_components(solid(x), solid(q))
    if (not q.is_volume or self_count(q) > self_count(x) or q.euler_number < x.euler_number
            or max(departures(x, q)[1], departures(q, x)[1]) > .3):
        raise ValueError("Unstable cavity correction")
    back = Grazing(b, [a], [rule.remaining], rule.padding, rule.tolerance)
    r = shave(back, parts, {b: y, a: q})
    return {a: q, b: r}


def shave(rule, parts, scene):
    k = rule.subject
    if (not 1 <= len(rule.targets) <= 4 or len(rule.baseline) != len(rule.targets)
            or len({k, *rule.targets}) != len(rule.targets) + 1
            or not .002 <= rule.padding <= .25
            or not .00001 <= rule.tolerance <= min(.002, rule.padding / 10)
            or parts[k]["layer"] != "muscle" or not scene[k].is_volume):
        raise ValueError("Invalid grazing adjustment")
    base = scene[k]
    src = solid(base)
    tools = []
    for j, count in zip(rule.targets, rule.baseline):
        if (k.startswith("BP3-") != j.startswith("BP3-") or
                parts[j]["layer"] not in {"muscle", "bone"}):
            raise ValueError("Different cohort or unapproved neighbor")
        hits = intersect(Sheet(base), Sheet(scene[j]))
        if hits is None or len(hits[0]) != count or not 1 <= count <= 400:
            raise ValueError("Re-measure baseline")
        if not rule.cavity_padding:
            tools.extend(prisms(scene[j], hits[1], rule.padding))
    if rule.cavity_padding:
        q = cavity_cut(base, scene[rule.targets[0]], rule)
    else:
        clipped = md.Manifold.batch_boolean([src, *tools], md.OpType.Subtract)
        if not clipped.num_tri():
            raise ValueError("Nothing retained")
        q = to_mesh(clipped.simplify(rule.tolerance))
    if len(components(base)) != len(components(q)) or q.euler_number < base.euler_number:
        raise ValueError("Shell or opening count")
    if not q.is_volume or self_count(q) > self_count(base):
        raise ValueError("New open surface or self-intersection")
    if not .9999 < q.volume / base.volume <= 1.000001:
        raise ValueError("Not a grazing contact")
    match_components(src, solid(q))
    if max(departures(base, q)[1], departures(q, base)[1]) > .3:
        raise ValueError("Surface samples too far from baseline")
    for j in rule.targets:
        if intersect(Sheet(q), Sheet(scene[j])) is not None or nested(q, scene[j]):
            raise ValueError("Unresolved crossing or containment")
    return q

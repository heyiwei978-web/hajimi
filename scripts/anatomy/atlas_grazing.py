"""Resolve limited grazing contacts without cutting away an entire neighbor."""
from dataclasses import dataclass

import manifold3d as md
import numpy as np
from scipy.optimize import linear_sum_assignment

from atlas_margin import departures
from atlas_relax import Sheet, intersect, prisms, self_count, solid, to_mesh
from atlas_tubes import nested


@dataclass(frozen=True)
class Grazing:
    subject: str
    targets: tuple
    baseline: tuple
    padding: float
    tolerance: float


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
        tools.extend(prisms(scene[j], hits[1], rule.padding))
    clipped = md.Manifold.batch_boolean([src, *tools], md.OpType.Subtract)
    if not clipped.num_tri():
        raise ValueError("Nothing retained")
    q = to_mesh(clipped.simplify(rule.tolerance))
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

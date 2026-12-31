"""Bounded surface offsets for an independently reviewable artery variant.

All coordinates are millimetres. Original, web and teaching meshes are never
written. The complete same-release neighbourhood is required by adjust().
"""
from dataclasses import dataclass

import numpy as np
from scipy.sparse import csr_matrix
from scipy.sparse.csgraph import dijkstra

from atlas_geometry import mesh
from atlas_landmarks import witness
from atlas_relax import Sheet, intersect, self_count, stored
from atlas_review import edge_gap
from atlas_tubes import contacts, nested, normals, plausible, unit


@dataclass(frozen=True)
class Offset:
    subject: str
    obstacle: str
    triangles: int
    radius: float
    direction: int
    step: float
    protect: str = ""
    lift: float = 0.
    correction: float = 0.


def blend(body, seed, fixed, radius):
    """Two geodesic distances. No influence through space between branches."""
    u, v = body.edges_unique.T
    graph = csr_matrix((body.edges_unique_length, (u, v)), shape=(len(body.vertices),) * 2)

    def distance(ids):
        return dijkstra(graph, indices=np.asarray(ids, dtype=np.int32), directed=False, min_only=True)

    w = np.clip(1. - distance(seed) / radius, 0., 1.)
    if len(fixed):
        w *= np.clip(distance(fixed) / (.35 * radius), 0., 1.)
    return w * w * (3. - 2. * w)


def neighbours(k, j, body, scene):
    """Include every layer, including structures absent from the four reports."""
    result = {}
    lo, hi = body.bounds
    s = Sheet(body)
    for other, m in scene.items():
        if other in (k, j) or k.startswith("BP3-") != other.startswith("BP3-"):
            continue
        a, b = m.bounds
        if (lo <= b).all() and (hi >= a).all():
            pairs = contacts(s, Sheet(m))
            if pairs:
                result[other] = pairs
    return result


def guided(rule, parts, scene, a, direction, weights):
    """Compensate along a measured near gap. Never bridge an existing gap."""
    peer = rule.protect
    if not peer:
        if rule.lift or rule.correction:
            raise ValueError("Unanchored correction")
        return mesh(stored(a.vertices + (weights[:, None] * direction) * rule.step), a.faces)
    if (peer in (rule.subject, rule.obstacle) or peer not in scene or peer.startswith("BP3-")
            or parts[peer]["layer"] != "vessel" or parts[peer].get("vein") is not False
            or not abs(rule.correction) <= .7 * rule.step or not abs(rule.lift) <= .45):
        raise ValueError("Invalid arterial guide")
    guard = scene[peer]
    original = witness(a, guard)
    if (original["hits"] or not .0002 <= original["distance"] <= 2.
            or not guard.is_volume or self_count(guard) or nested(a, guard)):
        raise ValueError("Guide requires a nearby disjoint surface")
    p, q = np.array(original["points"])
    line = unit(p - q)
    cross = np.cross(direction, line)
    if rule.lift and np.linalg.norm(cross) < 1.e-5:
        raise ValueError("Degenerate arterial guide")
    vector = rule.step * (direction + rule.lift * unit(cross)) + line * rule.correction
    result = mesh(stored(a.vertices + weights[:, None] * vector), a.faces)
    if (intersect(Sheet(result), Sheet(guard)) is not None or nested(result, guard)
            or abs(edge_gap(result, guard) - original["distance"]) > .00015):
        raise ValueError("Protected arterial gap changed")
    return result


def adjust(rule, parts, source, scene):
    k, j = rule.subject, rule.obstacle
    if (k == j or k.startswith("BP3-") or j.startswith("BP3-")
            or parts[k]["layer"] != "vessel" or parts[k].get("vein") is not False
            or not (parts[j]["layer"] == "nerve" or
                    (parts[j]["layer"] == "vessel" and parts[j].get("vein") is True))
            or type(rule.direction) is not int or rule.direction not in (0, 1, 2)
            or not .5 <= rule.radius <= 12. or not 0 < rule.step <= 1.5):
        raise ValueError("Unsupported artery offset")
    a, b = scene[k], scene[j]
    if (not np.array_equal(a.faces, source[k].faces) or
            not np.array_equal(a.vertices, source[k].vertices)):
        raise ValueError("Do not stack corrections on an artery")
    if not a.is_volume or not b.is_volume or self_count(a) or self_count(b):
        raise ValueError("Invalid source for surface offset")
    hit = intersect(Sheet(a), Sheet(b))
    if hit is None or len(hit[0]) != rule.triangles:
        raise ValueError("Unexpected crossing")
    prior = neighbours(k, j, a, scene)
    frozen = np.unique(a.faces[[i for pairs in prior.values() for i, _ in pairs]])
    seed = np.unique(a.faces[hit[0]])
    w = blend(a, seed, frozen, rule.radius)
    u, v = -normals(a, hit[0]), normals(b, hit[1])
    direction = (unit(u + v), u, v)[rule.direction]
    q = guided(rule, parts, scene, a, direction, w)
    if (not np.array_equal(q.vertices[frozen], a.vertices[frozen])
            or not np.array_equal(a.faces, q.faces) or not plausible(a, q)):
        raise ValueError("Junction or deformation limit")
    if (intersect(Sheet(q), Sheet(b)) is not None or nested(q, b)
            or edge_gap(q, b) < .01):
        raise ValueError("Insufficient separation")
    if neighbours(k, j, q, scene) != prior:
        raise ValueError("Changed adjacent triangle pairs")
    return q

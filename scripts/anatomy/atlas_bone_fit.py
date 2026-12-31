"""Bounded display-only changes to isolated, closed vessel/bone contacts.

Lock unrelated crossings, contact interiors of closed neighbours, nearby
witness faces and two distant surface patches per component. The latter
are geometric guards, not claims about anatomical branch endpoints.
"""
from dataclasses import dataclass
from functools import lru_cache

import igl
import numpy as np
from scipy.sparse import csr_matrix
from scipy.sparse.csgraph import connected_components, dijkstra
from scipy.spatial import cKDTree

from atlas_bone_context import inside, neighbours, valid
from atlas_geometry import mesh
from atlas_landmarks import witness
from atlas_relax import Sheet, intersect, self_count, stored
from atlas_review import edge_gap
from atlas_segments import components
from atlas_surface_limits import bounded_travel
from atlas_tubes import nested, normals, plausible, unit
from atlas_vascular_fit import blend
from atlas_vessel_balance import redistribute


@dataclass(frozen=True)
class Course:
    subject: str
    bone: str
    hits: int
    field: str
    radius: float
    direction: int
    step: float
    slope: float
    guide: str = ""
    initial: float = 0.
    weight: float = 0.
    recover: float = 0.
    padding: float = 0.
    guard_band: bool = False


def validate(rule, parts):
    a, b = rule.subject, rule.bone
    if (a not in parts or b not in parts or parts[a]["layer"] != "vessel" or parts[b]["layer"] != "bone"
            or a.startswith("BP3-") or b.startswith("BP3-")
            or type(rule.hits) is not int or rule.hits <= 0 or rule.field not in ("graph", "compact")
            or type(rule.direction) is not int or rule.direction not in (0, 1, 2)
            or not 1. <= rule.radius <= 30. or not 0 < rule.step <= 1.49
            or not .1 <= rule.slope <= .18):
        raise ValueError("Invalid vessel/bone rule")
    if (not 0 <= rule.recover <= 1. or not 0 <= rule.padding <= 6.
            or type(rule.guard_band) is not bool or (rule.guard_band and not rule.guide)
            or (not rule.recover and (rule.padding or rule.guard_band))):
        raise ValueError("Invalid volume target")
    if rule.guide:
        g = rule.guide
        if (g in (a, b) or g not in parts or g.startswith("BP3-")
                or parts[g]["layer"] != "vessel" or parts[g].get("vein") is not False
                or parts[a].get("vein") is not True or not 0 < rule.initial <= rule.step
                or not 0 < rule.weight <= .8):
            raise ValueError("Invalid arterial guide")
    elif rule.initial or rule.weight:
        raise ValueError("Missing artery")


def edges(model):
    u, v = model.edges_unique.T
    return csr_matrix((model.edges_unique_length, (u, v)), shape=(len(model.vertices),)*2)


def tips(m):
    graph = edges(m)
    count, labels = connected_components(graph, directed=False)
    chosen = set()

    def dist(i):
        return dijkstra(graph, indices=int(i), directed=False)

    for index in range(count):
        sub = np.flatnonzero(labels == index)
        if len(sub) < 20:
            chosen.update(sub)
            continue
        left = sub[np.argmax(dist(sub[0])[sub])]
        first = dist(left)
        right = sub[np.argmax(first[sub])]
        chosen.update(np.flatnonzero(np.minimum(first, dist(right)) < 1.25))
    return np.array(sorted(chosen), dtype=int)


def compact_weight(m, seed, fixed, radius):
    """Limit the spatial falloff to the same surface neighbourhood."""
    def ramp(dist):
        v = np.clip(dist, 0., 1.)
        return v*v*(3. - 2.*v)

    if not len(seed) or not len(fixed) or np.intersect1d(seed, fixed).size:
        raise ValueError("Compact patch needs separate anchors")
    x = m.vertices
    geo = dijkstra(edges(m), indices=np.asarray(seed, dtype=np.int32), directed=False, min_only=True)
    lo = cKDTree(x[seed]).query(x)[0]
    hi = cKDTree(x[fixed]).query(x)[0]
    if not np.all(lo + hi > 0.):
        raise ValueError("Conflicting patch positions")
    lock = ramp(hi / np.minimum(.72 * radius, lo + hi))
    return lock * ramp(1. - lo / radius) * ramp(2. - geo / radius)


def stretches(a, b):
    """Singular values of the linear map between corresponding tangent planes."""
    def metric(m):
        vectors = m.triangles[:, 1:] - m.triangles[:, :1]
        return vectors @ vectors.transpose(0, 2, 1)

    if not np.array_equal(a.faces, b.faces) or a.vertices.shape != b.vertices.shape:
        raise ValueError("Expected the same triangulation")
    inverse = np.linalg.inv(np.linalg.cholesky(metric(a)))
    eigen = np.linalg.eigvalsh(inverse @ metric(b) @ inverse.transpose(0, 2, 1))
    if not np.isfinite(eigen).all() or eigen.min() <= 0:
        raise ValueError("Invalid surface metric")
    return np.sqrt(np.array([eigen.min(), eigen.max()]))


def assess(a, b, q, fixed):
    if not np.array_equal(q.vertices[fixed], a.vertices[fixed]):
        raise ValueError("Lost protected vessel coordinate")
    low, high = stretches(a, q)
    if not plausible(a, q) or low < .8 or high > 1.2:
        raise ValueError("Tube strain or topology limit")
    if (intersect(Sheet(q), Sheet(b)) is not None or intersect(Sheet(b), Sheet(q)) is not None
            or nested(q, b) or edge_gap(q, b) < .01):
        raise ValueError("Tube is not clear of bone")
    return dict(principalStretch=[round(float(low), 7), round(float(high), 7)],
                minimumCosine=round(float((q.face_normals*a.face_normals).sum(1).min()), 7),
                volumeRatio=round(float(q.volume/a.volume), 9))


def guide_proof(a, q, vessel):
    """A guide can contain several named-together, mutually intersecting pieces.

    Each piece must itself be closed and simple, with a positive distance
    in both states. At an arbitrary point of a linearly swept triangle,
    displacement is a convex combination of its three vertex motions.
    The original global distance minus maximum travel therefore bounds
    the gap to the fixed guide throughout the sweep.
    """
    if not np.array_equal(a.faces, q.faces):
        raise ValueError("Cannot verify a remeshed path")
    motion = float(np.linalg.norm(a.vertices - q.vertices, axis=1).max())
    details = []
    for component in components(vessel):
        if (not valid(component) or any(
                intersect(Sheet(m), Sheet(component)) is not None or nested(m, component) for m in (a, q))):
            raise ValueError("Invalid or enclosed guide component")
        prior, current = edge_gap(a, component), edge_gap(q, component)
        if min(prior - motion, current) < .01:
            raise ValueError("Cannot protect the full guide sweep")
        details.append(dict(faces=len(component.faces), before=round(prior, 6), after=round(current, 6),
                            lowerBound=float(np.floor((prior-motion)*1.e6) / 1.e6)))
    if not details or sum(r["faces"] for r in details) != len(vessel.faces):
        raise ValueError("Incomplete arterial guide")
    if abs(edge_gap(a, vessel) - edge_gap(q, vessel)) > .00005:
        raise ValueError("Arterial guide gap changed")
    return dict(parts=details, sourceIntersections=self_count(vessel))


def fit(rule, parts, source, scene, clean, piece=None):
    validate(rule, parts)
    k, j = rule.subject, rule.bone
    a, b = scene[k], scene[j]
    if (k not in source or not np.array_equal(a.vertices, source[k].vertices)
            or not np.array_equal(a.faces, source[k].faces) or not clean(k) or not clean(j)):
        raise ValueError("No cumulative edits or uncertain solids")
    first = Sheet(a)
    hit = intersect(first, Sheet(b))
    if hit is None or len(hit[0]) != rule.hits:
        raise ValueError("Unexpected tube crossing")
    anchors = tips(a)
    frozen = set(anchors)
    controls = []
    for t in sorted(neighbours(a, {p: m.bounds for p, m in scene.items()}, pad=2.)):
        if t in (k, j):
            continue
        g = scene[t]
        others = intersect(first, Sheet(g))
        if others is not None:
            frozen.update(a.faces[others[0]].ravel().tolist())
            if clean(t):
                frozen.update(inside(a, g)[0].tolist())
            continue
        mark = witness(a, g)
        if mark["distance"] > 2.:
            continue
        point = np.array([mark["points"][0]])
        idx = igl.point_mesh_squared_distance(point, a.vertices, a.faces)[1]
        frozen.update(a.faces[idx].ravel().tolist())
        controls.append(t)
    fixed = np.array(sorted(frozen), dtype=int)
    ids, _ = inside(a, b)
    if len(np.intersect1d(ids, fixed)):
        raise ValueError("Protected contact is inside bone")
    seed = np.union1d(a.faces[hit[0]], ids)
    u, v = -normals(a, hit[0]), normals(b, hit[1])
    vector = [v, unit(v+u), u][rule.direction]
    if piece and piece.guard:
        vector = piece.guard.direction(piece.part, vector)
    field = blend if rule.field == "graph" else compact_weight
    taper = field(a, seed, fixed, rule.radius)

    def offset(direction, amount):
        travel = bounded_travel(a.vertices, a.faces, taper * amount, direction, rule.slope)
        return mesh(stored(a.vertices + travel[:, None]*direction), a.faces)

    if rule.guide:
        if rule.guide not in controls:
            raise ValueError("Guide must be an adjacent vessel with a protected gap")
        vessel = scene[rule.guide]
        initial = offset(vector, rule.initial)
        mark = witness(initial, vessel)
        gap = edge_gap(a, vessel)
        if mark["hits"] or not .01 <= mark["distance"] < gap:
            raise ValueError("Guide does not protect a threatened gap")
        first, second = np.array(mark["points"])
        vector = unit(vector + rule.weight * unit(first - second))
    if rule.recover:
        surface = dijkstra(edges(a), indices=seed.astype(np.int32), min_only=True, directed=False)
        initial = bounded_travel(a.vertices, a.faces, taper*rule.step, vector, rule.slope)
        travel, volume = redistribute(a, vector, initial, fixed, seed, surface, rule, scene.get(rule.guide))
        q = mesh(stored(a.vertices + travel[:, None]*vector), a.faces)
        if (abs(q.volume-a.volume) > abs(volume["initialChangeMm3"])
                or abs(q.volume-a.volume-volume["solvedChangeMm3"]) > .001):
            raise ValueError("Stored volume exceeds the initial change or rounding budget")
    else:
        q = offset(vector, rule.step)
    detail = dict(**assess(a, b, q, fixed), guards=len(fixed), tipVertices=len(anchors),
                  protectedSites=controls, seeds=len(seed), vector=vector.tolist())
    if rule.recover:
        detail["balance"] = volume
    if rule.guide:
        detail["guide"] = guide_proof(a, q, vessel)
    return q, detail, fixed


def fit_all(rules, parts, raw, scene, pieces=None):
    clean = lru_cache(maxsize=None)(lambda k: valid(scene[k]))
    used = set()
    for rule in rules:
        if rule.subject in used:
            raise ValueError("Only one active adjustment per tube")
        used.add(rule.subject)
        yield rule, *fit(rule, parts, raw, scene, clean, (pieces or {}).get(rule.subject))

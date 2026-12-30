"""Reduce a single muscle/vein overlap while retaining the other contacts."""
from dataclasses import dataclass

import igl
import manifold3d as md
import numpy as np
from scipy.spatial import cKDTree

from atlas_clearance import safeguards, validated_solid
from atlas_cut_sections import assess
from atlas_geometry import mesh
from atlas_landmarks import witness
from atlas_relax import Sheet, difference, intersect, stored
from atlas_review import distance
from atlas_surface_limits import bounded_travel
from atlas_tubes import LIMIT, plausible


@dataclass(frozen=True)
class Partial:
    subject: str
    neighbor: str
    envelope: str
    expected: int
    selected: int
    window: list
    direction: list
    step: float
    radius: float
    slope: float
    padding: float
    tolerance: float


def inside(points, window):
    lo, hi = np.asarray(window, dtype=float)
    if not np.isfinite([lo, hi]).all() or np.any(hi <= lo) or max(hi - lo) > 20.:
        raise ValueError("Invalid partial contact window")
    return ((points >= lo) & (points <= hi)).all(1)


def signatures(a, b, hits):
    if hits is None:
        return set()
    def triangle(m, i):
        return tuple(sorted(map(tuple, m.triangles[i])))
    return {(triangle(a, i), triangle(b, j)) for i, j in zip(*hits)}


def verify_pair(a, b, q, r, removed):
    """The residual pairs must be a strict subset even after face renumbering."""
    first, last = intersect(Sheet(a), Sheet(b)), intersect(Sheet(q), Sheet(r))
    if not first or not last or len(first[0]) - len(last[0]) != removed:
        raise ValueError("Unexpected partial contact count")
    if not signatures(q, r, last) < signatures(a, b, first):
        raise ValueError("Moved or new residual intersection")
    volumes = []
    for x, y in ((a, b), (q, r)):
        pieces = (validated_solid(x) ^ validated_solid(y)).decompose()
        volumes.append(sorted(float(c.volume()) for c in pieces))
    raw, result = volumes
    difference_mm = sum(raw) - sum(result)
    if (len(raw) != len(result) + 1 or difference_mm <= 0.
            or not any(np.allclose(raw[:i] + raw[i+1:], result, atol=.000001, rtol=0.)
                       for i in range(len(raw)))):
        raise ValueError("Changed unrelated overlap volumes")
    return dict(overlapMm3=[round(sum(row), 6) for row in volumes],
                overlapComponents=list(map(len, volumes)))


def controls(k, j, body, scene):
    basis = Sheet(body)
    locked, contacts = set(), {}
    for code, piece in scene.items():
        if code == k or code == j:
            continue
        lo, hi = piece.bounds
        if (lo > basis.hi).any() or (hi < basis.lo).any():
            continue
        hits = intersect(basis, Sheet(piece))
        if hits:
            locked.update(body.faces[hits[0]].ravel().tolist())
            contacts[code] = signatures(body, piece, hits)
    return sorted(locked), contacts


def displace(rule, body, skin, seeds, locked):
    direction = np.array(rule.direction, dtype=float)
    if direction.shape != (3,) or not np.isfinite(direction).all() or np.linalg.norm(direction) < .01:
        raise ValueError("Invalid direction")
    direction /= np.linalg.norm(direction)
    d = cKDTree(body.vertices[seeds]).query(body.vertices)[0]
    surface = igl.point_mesh_squared_distance(body.vertices, skin.vertices, skin.faces)[0] ** .5
    caps = np.clip((rule.radius-d) / (rule.radius-3.), 0., 1.) * rule.step
    caps = np.minimum(caps, np.maximum(0., surface-.1))
    caps[locked] = 0.
    shift = bounded_travel(body.vertices, body.faces, caps, direction, rule.slope)
    q = mesh(stored(body.vertices + shift[:, None]*direction), body.faces)
    if (not plausible(body, q) or abs(q.volume / body.volume-1.) > .012
            or not np.array_equal(body.vertices[locked], q.vertices[locked])):
        raise ValueError("Unsafe vessel travel")
    return q


def recess(rule, vessel, muscle):
    """Only clear the remaining small overlap in the selected window."""
    source = validated_solid(muscle)
    pieces = (source ^ validated_solid(vessel)).decompose()
    targets = [c for c in pieces if inside(np.array(c.bounding_box()).reshape(2, 3), rule.window).all()]
    if len(targets) != 1 or not 0. < targets[0].volume() < 1.:
        raise ValueError("Unexpected local residual")
    lo, hi = np.array(targets[0].bounding_box()).reshape(2, 3)
    block = md.Manifold.cube(tuple(hi-lo+.30)).translate(tuple(lo-.15))
    tool = mesh(vessel.vertices + rule.padding*vessel.vertex_normals, vessel.faces)
    cut = validated_solid(tool) ^ block
    result = difference(source, [cut], rule.tolerance)
    if result is None:
        raise ValueError("Empty local adjustment")
    return result


def apply_partial(rule, parts, raw, scene):
    k, j, guard = rule.subject, rule.neighbor, rule.envelope
    if (parts[k]["layer"] != "vessel" or not parts[k]["vein"] or parts[j]["layer"] != "muscle"
            or parts[guard]["layer"] != "skin" or parts[k]["side"] != parts[j]["side"]
            or k.startswith("BP3-") or not 0. < rule.step < LIMIT or not 3. < rule.radius <= 15.
            or not .002 <= rule.padding <= .04 or not .00001 <= rule.tolerance <= rule.padding / 8):
        raise ValueError("Unapproved partial adjustment")
    a, b, skin = scene[k], scene[j], scene[guard]
    hits = intersect(Sheet(a), Sheet(b))
    if hits is None or len(hits[0]) != rule.expected:
        raise ValueError("Changed source intersection")
    selected = inside(a.triangles_center[hits[0]], rule.window)
    if int(selected.sum()) != rule.selected or not 0 < rule.selected < rule.expected:
        raise ValueError("Invalid patch selection")
    point = witness(a, b, hits=tuple(ids[selected] for ids in hits))["points"][0]
    seeds = np.unique(a.faces[hits[0][selected]])
    locked, first = controls(k, j, a, scene)
    _, second = controls(j, k, b, scene)
    q = displace(rule, a, skin, seeds, locked)
    r = recess(rule, q, b)
    safeguards(raw[j], b, r)
    if (r.euler_number != b.euler_number or r.volume < .999 * b.volume
            or controls(k, j, q, scene)[1] != first or controls(j, k, r, scene)[1] != second):
        raise ValueError("Unrelated contact or volume changed")
    near = []
    for code, other in scene.items():
        if parts[code]["layer"] != "bone":
            continue
        gap = np.maximum(0., np.maximum(other.bounds[0]-b.bounds[1], b.bounds[0]-other.bounds[1]))
        if np.linalg.norm(gap) <= 2.:
            d = distance(b, other)
            if d <= 2.:
                if abs(distance(r, other)-d) > .00015:
                    raise ValueError("Changed muscle/bone gap")
                near.append(code)
    info = verify_pair(a, b, q, r, rule.selected)
    info.update(point=point, lockedVertices=len(locked), boneChecks=near,
                veinContacts=len(first), muscleContacts=len(second),
                sections=assess(b, r, q, parts[j]["direction"], minimum=.90))
    return {k: q, j: r}, info

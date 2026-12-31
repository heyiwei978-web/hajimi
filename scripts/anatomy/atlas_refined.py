"""Small local refinements of validated display vessels, in millimetres.

Edge midpoints are inserted on both sides of every split edge. Keep a face
index back to the original mesh, including on transition triangles. This
lets contacts be compared without treating tessellation as a new junction.
"""
from dataclasses import dataclass

import igl
import numpy as np
from scipy.spatial import cKDTree

from atlas_geometry import mesh
from atlas_relax import Sheet, intersect, self_count, solid, stored, to_mesh
from atlas_review import edge_gap
from atlas_surface_limits import MAX_STEP, limited
from atlas_tubes import nested, normals, plausible, unit
from atlas_vascular_fit import neighbours


@dataclass(frozen=True)
class Refined:
    subject: str
    obstacle: str
    triangles: int
    margin: float
    precision: float
    radius: float
    plateau: float
    step: float
    protect: str = ""
    gap: float = 0.
    fixed_original: bool = True
    slope: float = 0.


def split(vertices, faces, parent, selected):
    """Red/green refinement. Untouched faces retain their orientation."""
    chosen = faces[selected]
    pairs = np.stack((chosen, np.roll(chosen, -1, axis=1)), axis=2).reshape(-1, 2)
    edges = np.unique(np.sort(pairs, axis=1), axis=0)
    lookup = {tuple(e): len(vertices) + index for index, e in enumerate(edges)}
    v = np.vstack([vertices, vertices[edges].mean(axis=1)])
    triangles, source = [], []

    def midpoint(a, b):
        return lookup.get((min(a, b), max(a, b)))

    for (a, b, c), ancestor in zip(faces, parent, strict=True):
        i, j, k = midpoint(a, b), midpoint(b, c), midpoint(c, a)
        missing = (i, j, k).count(None)
        if missing == 3:
            new = [(a, b, c)]
        elif missing == 0:
            new = [(a, i, k), (b, j, i), (c, k, j), (i, j, k)]
        elif missing == 2:
            if j is not None:
                a, b, c, i = b, c, a, j
            elif k is not None:
                a, b, c, i = c, a, b, k
            new = [(a, i, c), (i, b, c)]
        else:
            if i is None:
                a, b, c, i, k = c, a, b, k, j
            elif k is None:
                a, b, c, i, k = b, c, a, j, i
            new = [(a, i, k)]
            if np.linalg.norm(v[i] - v[c]) < np.linalg.norm(v[b] - v[k]):
                new.extend([(i, b, c), (i, c, k)])
            else:
                new.extend([(i, b, k), (k, b, c)])
        triangles.extend(new)
        source.extend([ancestor] * len(new))
    return v, np.asarray(triangles), np.asarray(source)


def graded(body, center, margin, precision):
    v, f = np.asarray(body.vertices), np.asarray(body.faces)
    parent = np.arange(len(f))
    for _ in range(6):
        tri = v[f]
        size = np.linalg.norm(tri - np.roll(tri, -1, axis=1), axis=2).max(1)
        low, high = tri.min(1), tri.max(1)
        distance = np.linalg.norm(np.maximum(0, np.maximum(center - high, low - center)), axis=1)
        selected = (distance < margin) & (size > precision)
        if not selected.any():
            break
        if selected.sum() > 6000:
            raise ValueError("Excessive refinement")
        v, f, parent = split(v, f, parent, selected)
    result = mesh(v, f)
    if (not result.is_volume or result.euler_number != body.euler_number
            or abs(result.volume - body.volume) > .000001
            or not np.allclose(result.face_normals, body.face_normals[parent], atol=1.e-7)
            or not np.allclose(np.bincount(parent, result.area_faces), body.area_faces, atol=1.e-8)):
        raise ValueError("Subdivision changed the surface")
    return result, parent


def setup(task, a, b):
    if (not .2 <= task.precision <= 1.5 or not .1 <= task.plateau < task.radius <= task.margin <= 3.
            or not 0 < task.step <= MAX_STEP or type(task.fixed_original) is not bool
            or not (a.is_volume and b.is_volume) or a.body_count != 1 or self_count(a) or self_count(b)):
        raise ValueError("Invalid local refinement")
    hits = intersect(Sheet(a), Sheet(b))
    if not hits or len(hits[0]) != task.triangles:
        raise ValueError("Unexpected vessel crossing")
    overlap = solid(a) ^ solid(b)
    if not overlap.num_tri() or not 0 < overlap.volume() <= .1:
        raise ValueError("Expected a small positive overlap")
    region = to_mesh(overlap)
    center = region.bounds.mean(0)
    if np.linalg.norm(region.vertices - center, axis=1).max() >= task.radius:
        raise ValueError("Crossing extends beyond the adjustment")
    direction = unit(-normals(a, hits[0]) + normals(b, hits[1]))
    base, parent = graded(a, center, task.margin, task.precision)
    return base, parent, center, direction


def project(table, parent):
    return {k: {(int(parent[i]), j) for i, j in hits} for k, hits in table.items()}


def displacement(task, original, base, result):
    """All original vertices are present in order, followed by new edge points."""
    n = len(original.vertices)
    if (not np.array_equal(original.vertices, base.vertices[:n])
            or not np.array_equal(result.faces, base.faces)
            or len(result.vertices) <= n or result.euler_number != original.euler_number
            or (task.fixed_original and not np.array_equal(result.vertices[:n], original.vertices))
            or abs(result.volume / original.volume - 1.) > .005 or not plausible(base, result)):
        raise ValueError("Unsafe refined deformation")
    delta = result.vertices - base.vertices
    move = np.linalg.norm(delta, axis=1)
    projected = (delta[base.faces] * base.face_normals[:, None, :]).sum(2)
    if move.max() > task.step + .0002 or np.max(projected) > .0002:
        raise ValueError("Excessive or outward motion")
    # Maximum over corresponding vertices bounds corresponding points of
    # each triangle by convexity, including across subdivision boundaries.
    return dict(routeShiftMm=round(float(move.max()), 6),
                movedVertices=int((move > 0).sum()), insertedVertices=len(result.vertices) - n,
                movedOriginalVertices=int((move[:n] > 0).sum()),
                originalVertexShiftMm=round(float(move[:n].max()), 6))


def refine(task, parts, source, scene):
    k, j = task.subject, task.obstacle
    if (k == j or k.startswith("BP3-") or j.startswith("BP3-")
            or parts[k]["layer"] != "vessel" or parts[j]["layer"] != "vessel"
            or type(parts[k].get("vein")) is not bool or type(parts[j].get("vein")) is not bool
            or parts[k]["vein"] == parts[j]["vein"]):
        raise ValueError("Expected a separate artery and vein")
    a, b = scene[k], scene[j]
    if (not np.array_equal(a.faces, source[k].faces)
            or not np.array_equal(a.vertices, source[k].vertices)):
        raise ValueError("Do not stack vessel edits")
    base, parent, center, direction = setup(task, a, b)
    v = base.vertices
    prior = neighbours(k, j, a, scene)
    links = neighbours(k, j, base, scene)
    if project(links, parent) != prior:
        raise ValueError("Changed contact in subdivision")
    locked = np.unique(base.faces[[i for pairs in links.values() for i, _ in pairs]])
    distance = np.linalg.norm(v - center, axis=1)
    weight = np.clip((task.radius - distance) / (task.radius - task.plateau), 0., 1.)
    if task.slope:
        weight[locked] = 0.
    elif len(locked):
        reserve = cKDTree(v[locked]).query(v)[0]
        weight *= np.clip(reserve / (.35 * task.radius), 0., 1.)
    if task.fixed_original:
        weight[:len(a.vertices)] = 0.
    # Never intentionally push outward through any incident triangle.
    facing = np.full(len(v), -1.)
    np.maximum.at(facing, base.faces.ravel(), np.repeat(base.face_normals @ direction, 3))
    weight *= np.clip(-facing / .25, 0., 1.)
    guard = None
    if task.protect:
        peer = task.protect
        if (peer in (k, j) or peer not in scene or peer.startswith("BP3-") or peer in prior
                or parts[peer]["layer"] != "vessel" or parts[peer].get("vein") != parts[k]["vein"]
                or not 0 < task.gap <= .5):
            raise ValueError("Invalid refinement guide")
        guard = scene[peer]
        if (not guard.is_volume or self_count(guard) or not .0002 <= edge_gap(a, guard) <= 2.
                or nested(a, guard)):
            raise ValueError("Invalid guide surface")
        shared = igl.point_mesh_squared_distance(v, guard.vertices, guard.faces)[0] ** .5
        weight *= np.clip((shared - task.gap) / (.45 * task.radius), 0., 1.)
    elif task.gap:
        raise ValueError("Missing refinement guide")
    weight = weight * weight * (3. - 2. * weight)
    if task.slope:
        weight = limited(v, base.faces, weight, direction, task.slope)
    q = mesh(stored(v + weight[:, None] * direction * task.step), base.faces)
    displacement(task, a, base, q)
    if (not np.array_equal(q.vertices[locked], stored(v[locked]))
            or project(neighbours(k, j, q, scene), parent) != prior):
        raise ValueError("Changed an adjacent contact")
    if (intersect(Sheet(q), Sheet(b)) is not None or nested(q, b) or edge_gap(q, b) < .01):
        raise ValueError("Insufficient separation")
    if guard is not None and (nested(q, guard) or abs(edge_gap(q, guard) - edge_gap(a, guard)) > .00015):
        raise ValueError("Changed nearby vessel gap")
    stretch = q.edges_unique_length / base.edges_unique_length
    return q, dict(lockedVertices=len(locked), neighbours=len(prior),
                   minNormalDot=round(float((q.face_normals * base.face_normals).sum(1).min()), 6),
                   stretch=[round(float(s), 6) for s in (stretch.min(), stretch.max())],
                   volumeRatio=round(float(q.volume / a.volume), 8))

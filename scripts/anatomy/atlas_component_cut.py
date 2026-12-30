"""Separate bone overlaps on individual source components. Units are mm."""
from dataclasses import dataclass

import igl
import manifold3d as md
import numpy as np
import trimesh

from atlas_clearance import validated_solid
from atlas_geometry import mesh
from atlas_margin import departures
from atlas_relax import Sheet, intersect, metrics, self_count, solid, to_mesh, unified
from atlas_segments import components
from atlas_tubes import nested


@dataclass(frozen=True)
class ComponentCut:
    subject: str
    targets: tuple
    baseline: tuple
    probes: tuple
    offset: float
    tolerance: float


def source_measure(m):
    """Compare signed volume integrals. Never write caps back to the source.

    Some open sources lack isolated, submillimetre triangles. Only permit
    directed, disjoint 3-edge loops. Account for their planar contribution
    numerically on all three axes. This does not resolve self-intersections.
    """
    if not m.is_winding_consistent or not np.isfinite(m.volume) or m.volume <= 0:
        raise ValueError("Invalid winding or volume")
    if m.is_volume:
        return dict(loops=0, estimateMm3=float(m.volume))
    _, first, times = np.unique(m.edges_unique_inverse, return_index=True, return_counts=True)
    edges = m.edges[first[times == 1]]
    if times.max() > 2 or len(edges) % 3 or not len(edges) or len(np.unique(edges)) != len(edges):
        raise ValueError("Unverified open boundaries")
    step = dict(edges)
    if len(step) != len(edges) or set(step) != set(step.values()):
        raise ValueError("Non-manifold open boundary")
    triangles = []
    for a, b in edges:
        c = step[b]
        if step[c] != a or len({a, b, c}) != 3:
            raise ValueError("Non-triangular opening")
        if a < b and a < c:
            triangles.append((a, c, b))
    x, y = m.vertices[edges].transpose(1, 0, 2)
    length = float(np.linalg.norm(y-x, axis=1).max())
    if length > .25:
        raise ValueError("Large open boundary")
    tri = np.concatenate((m.triangles, m.vertices[triangles]))
    tri = tri - m.bounds.mean(0)
    flux = np.cross(tri[:, 1]-tri[:, 0], tri[:, 2]-tri[:, 0])*tri.mean(1)*.5
    estimates = flux.sum(0)
    if (not np.isfinite(estimates).all() or np.ptp(estimates) > 1.e-6
            or abs(estimates.mean()/m.volume - 1.) > .001):
        raise ValueError("Unstable volume estimate")
    return dict(loops=len(triangles), maxEdgeMm=round(length, 6), estimateMm3=float(estimates.mean()))


def cut_piece(piece, cutters, tolerance):
    src = validated_solid(piece)
    carved = md.Manifold.batch_boolean([src, *cutters], md.OpType.Subtract)
    if len(carved.decompose()) != 1:
        raise ValueError("Split component or empty output")
    q = to_mesh(carved.simplify(tolerance))
    if q.is_volume and self_count(q):
        # Unify only the affected closed piece. Coarser clean-up can push
        # previously unaffected triangles beyond the original envelope.
        repair = solid(unified(q.copy()))
        if not repair.num_tri():
            raise ValueError("Could not repair rounded surface")
        q = to_mesh(repair.simplify(min(.0001, tolerance)))
    result = validated_solid(q)
    if (len(components(q)) != 1 or metrics(q)[0] != 1 or q.euler_number < piece.euler_number
            or abs(q.bounds - piece.bounds).max() > 2.
            or not .90 <= q.volume / piece.volume < 1.):
        raise ValueError("Changed component topology, extent or volume")
    if (result - src).volume() > .000001 * piece.volume:
        raise ValueError("Changed material outside source component")
    return q


def screen(old, q, tube):
    """Open vessels have no reliable solid volume. Test unchanged samples."""
    samples = np.vstack((tube.vertices, tube.triangles_center))
    def occupied(body):
        weights = igl.fast_winding_number(body.vertices, body.faces, samples)
        if not np.isfinite(weights).all():
            raise ValueError("Unknown containment")
        return np.abs(weights) >= .5
    before, after = occupied(old), occupied(q)
    if (after & ~before).any():
        raise ValueError("New vessel or nerve samples inside muscle")
    return dict(samples=len(samples), before=int(before.sum()), after=int(after.sum()), added=0)


def clip(rule, parts, raw, scene):
    k, targets = rule.subject, rule.targets
    if (not 1 <= len(targets) <= 3 or len(targets) != len(rule.baseline)
            or len({k, *targets}) != len(targets) + 1
            or len(set(rule.probes)) != len(rule.probes)
            or any(key.startswith("BP3-") for key in (k, *targets, *rule.probes))
            or parts[k]["layer"] != "muscle" or not scene[k].is_volume
            or any(parts[t]["layer"] != "bone" for t in targets)
            or any(parts[t]["layer"] not in {"nerve", "vessel"} for t in rule.probes)
            or not .005 <= rule.offset <= .05 or not .00001 <= rule.tolerance <= .002):
        raise ValueError("Unsupported local bone cut")
    base = scene[k]
    estimate = source_measure(raw[k])
    source = Sheet(base)
    shells = {t: Sheet(scene[t]) for t in targets}
    cutters = {}
    for t, expected in zip(targets, rule.baseline):
        bone = scene[t]
        validated_solid(bone)
        hit = intersect(source, shells[t])
        if hit is None or len(hit[0]) != expected:
            raise ValueError("Changed bone contact")
        cutters[t] = solid(mesh(bone.vertices + rule.offset * bone.vertex_normals, bone.faces))
        if not cutters[t].num_tri():
            raise ValueError("Invalid offset bone")
    old = components(base)
    pieces = []
    edited = []
    for i, piece in enumerate(old):
        local = Sheet(piece)
        adjacent = [t for t in targets if intersect(local, shells[t]) is not None]
        if not adjacent:
            pieces.append(piece)
            continue
        part = cut_piece(piece, [cutters[t] for t in adjacent], rule.tolerance)
        pieces.append(part)
        edited.append(dict(sourceComponent=i+1, bones=adjacent, before=float(piece.volume),
                           after=float(part.volume), euler=[int(piece.euler_number), int(part.euler_number)]))
    q = trimesh.util.concatenate(pieces)
    if (not q.is_volume or self_count(q) > self_count(base)
            or len(components(q)) != len(old) or metrics(q)[0] != metrics(base)[0]
            or not .90 <= q.volume / raw[k].volume <= 1. or q.volume < .99 * base.volume
            or not .90 <= q.volume / estimate["estimateMm3"] <= 1.
            or max(departures(base, q)[1], departures(q, base)[1]) > 4.1):
        raise ValueError("Group topology, source volume or surface bound")
    for t in targets:
        if intersect(Sheet(q), shells[t]) is not None or nested(q, scene[t]):
            raise ValueError("Unresolved target")
    report = {t: screen(base, q, scene[t]) for t in rule.probes}
    return q, dict(components=edited, tubes=report, sourceMeasure=estimate)

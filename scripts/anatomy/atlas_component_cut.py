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
            or max(departures(base, q)[1], departures(q, base)[1]) > 4.1):
        raise ValueError("Group topology, source volume or surface bound")
    for t in targets:
        if intersect(Sheet(q), shells[t]) is not None or nested(q, scene[t]):
            raise ValueError("Unresolved target")
    report = {t: screen(base, q, scene[t]) for t in rule.probes}
    return q, dict(components=edited, tubes=report)

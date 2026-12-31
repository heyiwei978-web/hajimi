"""Separate tiny residual muscle contacts and verify every cutting region."""
from dataclasses import dataclass

import manifold3d as md
import numpy as np

from atlas_clearance import validated_solid
from atlas_margin import departures
from atlas_relax import Sheet, intersect, to_mesh
from atlas_segments import components
from atlas_tubes import nested


@dataclass(frozen=True)
class LocalClearance:
    subject: str
    obstacle: str
    triangles: int
    regions: int
    offsets: tuple
    tolerance: float


def unchanged_topology(base, candidate):
    return (candidate.num_tri() > 0 and candidate.genus() == base.genus()
            and len(candidate.decompose()) == 1)


def isolated_cut(base, tool):
    """Do not let a new perforation cancel a lost hole elsewhere."""
    removed = base ^ tool
    return (tool.genus() == 0 and removed.num_tri() > 0 and removed.genus() == 0
            and len(removed.decompose()) == 1 and unchanged_topology(base, base - tool))


def make_tool(region, padding):
    axes = np.vstack((np.eye(3), -np.eye(3))) * padding
    return md.Manifold.hull_points(np.concatenate([region + shift for shift in axes]))


def choose_margins(base, regions, offsets):
    """Reduce margins on affected regions only. Never accumulate trial cuts."""
    sizes = [offsets[0]] * len(regions)
    for margin in (*offsets[1:], None):
        tools = [make_tool(p, w) for p, w in zip(regions, sizes, strict=True)]
        groups = md.Manifold.batch_boolean(tools, md.OpType.Add).decompose()
        retry = set()
        for group in groups:
            if isolated_cut(base, group):
                continue
            lo, hi = np.asarray(group.bounding_box()).reshape((2, 3))
            members = [i for i, p in enumerate(regions) if (p > lo).all() and (p < hi).all()
                       and (group ^ tools[i]).volume() > 0.]
            if not members:
                raise ValueError("Untraceable cut")
            retry.update(members)
        if not retry:
            return tools, sizes, len(groups)
        if margin is None:
            break
        for i in retry:
            sizes[i] = margin
    raise ValueError("Cannot preserve local openings or components")


def apply_local(rule, parts, scene):
    a, b = rule.subject, rule.obstacle
    if (a == b or any(parts[k]["layer"] != "muscle" for k in (a, b))
            or a.startswith("BP3-") != b.startswith("BP3-") or not 1 <= rule.triangles <= 400
            or not 1 <= rule.regions <= 64 or not 1 <= len(rule.offsets) <= 8
            or list(rule.offsets) != sorted(set(rule.offsets), reverse=True)
            or not all(.001 <= value <= .04 for value in rule.offsets)
            or not .00001 <= rule.tolerance <= min(.0006, min(rule.offsets) / 10)):
        raise ValueError("Invalid local clearance rule")
    m, n = scene[a], scene[b]
    base, peer = map(validated_solid, (m, n))
    if len(base.decompose()) != 1:
        raise ValueError("Only one subject component is supported")
    x, y = Sheet(m), Sheet(n)
    for one, two in ((x, y), (y, x)):
        result = intersect(one, two)
        if result is None or len(result[0]) != rule.triangles:
            raise ValueError("Unexpected baseline contact")
    crossing = base ^ peer
    bodies = sorted(crossing.decompose(), key=lambda p: -p.volume())
    if (len(bodies) != rule.regions or not 0. < crossing.volume() < .00001 * m.volume
            or any(p.genus() or p.volume() <= 0. for p in bodies)):
        raise ValueError("Not a set of small solid overlaps")
    regions = [p.to_mesh64().vert_properties[:, :3] for p in bodies]
    if any(np.ptp(p, axis=0).max() > .5 for p in regions):
        raise ValueError("Nonlocal overlap")
    tools, sizes, groups = choose_margins(base, regions, rule.offsets)
    result = md.Manifold.batch_boolean([base, *tools], md.OpType.Subtract)
    if not unchanged_topology(base, result):
        raise ValueError("Combined cut changes topology")
    q = to_mesh(result.simplify(rule.tolerance))
    surface = validated_solid(q)
    if (len(components(q)) != 1 or q.euler_number != m.euler_number or
            not .9999 < q.volume / m.volume < 1. or
            np.max(np.abs(q.bounds - m.bounds)) > .001 or
            (surface - base).volume() > .00002 or np.min(q.area_faces) <= 0. or
            max(departures(m, q)[1], departures(q, m)[1]) > .1):
        raise ValueError("Excessive post-encoding change")
    if (intersect(Sheet(q), y) is not None or intersect(y, Sheet(q)) is not None
            or nested(q, n) or (surface ^ peer).volume() > 1.e-10):
        raise ValueError("Local overlap remains")
    log = dict(overlaps=len(bodies), patches=groups, marginsMm=sizes,
               overlapMm3=round(float(crossing.volume()), 10),
               removedMm3=round(float((base - surface).volume()), 10),
               outsideMm3=round(float((surface - base).volume()), 10))
    return q, log

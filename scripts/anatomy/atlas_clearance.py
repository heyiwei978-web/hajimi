"""Local display candidates only. All dimensions are in GLB millimetres."""
from dataclasses import dataclass

import manifold3d as md
import numpy as np

from atlas_geometry import mesh
from atlas_margin import departures
from atlas_relax import (Sheet, clean, intersect, metrics, prisms, self_count,
                         solid, to_mesh)
from atlas_tubes import nested


@dataclass(frozen=True)
class Clearance:
    subject: str
    obstacle: str
    triangles: int
    offset: float
    tolerance: float


def validated_solid(m):
    if not (m.is_volume and np.isfinite(m.vertices).all()) or self_count(m):
        raise ValueError("Non-solid, non-finite or self-intersecting input")
    s = solid(m)
    if not s.num_tri():
        raise ValueError("Invalid solid")
    return s


def subtract_margin(a, b, offset, tolerance):
    """Round-trip every proposed separation to float32 before accepting.

    Offsetting a vertex along a mean normal need not cover both faces at a
    crease. Add small convex prisms only at the residual triangle pairs.
    Re-evaluate the difference from the same input, never accumulate a
    series of remeshing errors. Abort on stalled or oversized adjustments.
    """
    if not (.001 <= offset <= .06 and 0 < tolerance <= min(.003, offset / 8)):
        raise ValueError("Invalid margin")
    base = validated_solid(a)
    validated_solid(b)
    tool = solid(mesh(b.vertices + offset * b.vertex_normals, b.faces))
    if not tool.num_tri():
        raise ValueError("Cannot construct clearance surface")
    tools = [tool]
    seen = set()
    other = Sheet(b)
    for _ in range(8):
        result = md.Manifold.batch_boolean([base, *tools], md.OpType.Subtract)
        if not result.num_tri():
            break
        q = to_mesh(result.simplify(tolerance))
        hit = intersect(Sheet(q), other)
        if hit is None:
            if not q.is_volume or self_count(q):
                q = clean(q)
            validated_solid(q)
            if intersect(Sheet(q), other) is None and not nested(q, b):
                return q
            break
        new = set(hit[1]) - seen
        if not new or len(new) > 400:
            break
        seen.update(new)
        tools.extend(prisms(b, np.array(sorted(new)), max(.003, offset * .16)))
    raise ValueError("Unresolved or enclosed interface")


def safeguards(raw, old, new):
    """Reject detached pieces, excessive losses and long surface departures.

    These thresholds limit geometric changes. They do not validate a muscle
    insertion, a surgical plane or the natural shape of a particular body.
    """
    validated_solid(old)
    validated_solid(new)
    if raw.volume <= 0 or not .9 <= new.volume / raw.volume <= 1.005:
        raise ValueError("Source volume")
    if not .935 <= new.volume / old.volume < 1. or np.abs(new.bounds - old.bounds).max() > .12:
        raise ValueError("Local volume or bounds")
    if metrics(old)[0] != metrics(new)[0]:
        raise ValueError("Changed number of components")
    # A matching count alone could conceal the loss of one part and a new
    # sliver elsewhere. Check spatial ownership as well.
    pieces = solid(old).decompose()
    if len(pieces) > 1:
        owner = []
        for q in solid(new).decompose():
            shares = np.array([(q ^ p).volume() for p in pieces])
            if q.volume() <= 0 or shares.max() < .999 * q.volume():
                raise ValueError("Untraceable component")
            owner.append(int(shares.argmax()))
        if len(set(owner)) != len(pieces):
            raise ValueError("Component lost or split")
    bounds = departures(old, new), departures(new, old)
    if max(r[1] for r in bounds) > 3.5:
        raise ValueError("Excessive change in surface samples")
    return bounds


def fit(rule, parts, raw, scene):
    k, j = rule.subject, rule.obstacle
    if (k == j or k.startswith("BP3-") != j.startswith("BP3-") or
            parts[k]["layer"] != "muscle" or parts[j]["layer"] != "muscle"):
        raise ValueError("Unapproved display pair")
    a, b = scene[k], scene[j]
    pairs = intersect(Sheet(a), Sheet(b))
    if pairs is None or len(pairs[0]) != rule.triangles:
        raise ValueError("Baseline contact changed")
    q = subtract_margin(a, b, rule.offset, rule.tolerance)
    safeguards(raw[k], a, q)
    return q

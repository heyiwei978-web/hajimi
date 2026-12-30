"""Slice a local subtraction in two orientations to check thin regions.

Each observation belongs to a connected contour of the original surface
at a station inside the original overlap. The ratio is the contour area
still covered by the result. It is sensitive to taper, oblique sections
and tiny tips. This is an engineering screen only.
"""
import numpy as np

from atlas_clearance import validated_solid


def axes(body, direction):
    # The second basis uses the direction stored with the source model.
    vector = np.asarray(direction, dtype=float)
    if vector.shape != (3,) or not np.isfinite(vector).all() or np.linalg.norm(vector) < .01:
        raise ValueError("Invalid longitudinal direction")
    z = vector / np.linalg.norm(vector)
    x = np.cross(np.eye(3)[np.argmin(abs(z))], z)
    x /= np.linalg.norm(x)
    primary = np.roll(np.eye(3), -(int(np.argmax(body.extents)) + 1), axis=0)
    return dict(longest=primary, longitudinal=np.vstack([x, np.cross(z, x), z]))


def stations(a, b, target, basis, spacing=.15):
    """Midpoint sampling, at least seven stations per overlap component."""
    transform = np.column_stack([basis, np.zeros(3)])
    before, after, peer = (s.transform(transform) for s in (a, b, target))
    rows = []
    for patch in (before ^ peer).decompose():
        if patch.volume() < 1.e-10:
            continue
        lo, hi = np.array(patch.bounding_box()).reshape(2, 3)[:, 2]
        n = max(7, int(np.ceil((hi-lo)/spacing)))
        grid = np.linspace(lo, hi, n+1)
        for height in (grid[1:] + grid[:-1]) * .5:
            focus = patch.slice(height)
            if focus.area() < 1.e-9:
                continue
            old, new = before.slice(height), after.slice(height)
            for contour in old.decompose():
                area = contour.area()
                if area < 1.e-7 or (contour ^ focus).area() < 1.e-8:
                    continue
                retained = contour ^ new
                large = sum(q.area() > area * .0001 for q in retained.decompose())
                rows.append((retained.area() / area, area, retained.area(), large, float(height)))
    return rows


def summarize(rows, axis):
    if not rows or not np.isfinite(rows).all():
        raise ValueError("No usable cross sections")
    def low(subset):
        if not subset:
            return None
        ratio, start, end, pieces, height = min(subset)
        return dict(fraction=round(ratio, 7), beforeMm2=round(start, 7), afterMm2=round(end, 7),
                    positionMm=round(height, 6), contours=pieces)
    return dict(axis=np.round(axis, 9).tolist(), count=len(rows), minimum=low(rows),
                aboveOne=low([r for r in rows if r[1] >= 1.]),
                split=sum(r[3] > 1 for r in rows), lost=sum(r[3] == 0 for r in rows))


def assess(before, after, obstacle, direction, *, minimum=None):
    solids = [validated_solid(m) for m in (before, after, obstacle)]
    result = {}
    for label, basis in axes(before, direction).items():
        rows = stations(*solids, basis)
        result[label] = summarize(rows, basis[2])
        if minimum is not None and any(row[0] < minimum for row in rows):
            raise ValueError("Local cross section below the inspection floor")
    return result

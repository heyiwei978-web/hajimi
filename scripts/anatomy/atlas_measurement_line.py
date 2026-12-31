"""Inspect finite surface measurements. A line between witnesses is not anatomy."""
import numpy as np

from atlas_enclosures import winding
from atlas_relax import Sheet, self_count


# Endpoints in the reports are stored to six decimal places in mm.
EPS = 0.000002


def span(points):
    pair = np.asarray(points, dtype=float)
    if pair.shape != (2, 3) or not np.isfinite(pair).all():
        raise ValueError("Invalid measurement endpoints")
    delta = pair[1] - pair[0]
    length = float(np.linalg.norm(delta))
    if not np.isfinite(length) or length <= 2*EPS:
        raise ValueError("No measurable segment")
    return pair, length, delta/length


def transverse(points, body):
    """Return ordered intersections in the open segment, measured from A.

    Intersect in double precision. Collapse hits on a shared mesh edge, but
    keep multiple passages through the same object. A coplanar triangle is
    not a transverse intersection. Such AABB candidates are reported.
    """
    pair, length, direction = span(points)
    sheet = Sheet(body)
    indices = sheet.possible(pair.min(0)-EPS, pair.max(0)+EPS)
    if not len(indices):
        return [], 0
    a, b, c = sheet.v[sheet.f[indices]].transpose(1, 0, 2)
    u, v = b-a, c-a
    normal = np.cross(u, v)
    scale = np.linalg.norm(normal, axis=1)
    denom = normal @ direction
    near = np.abs(denom) <= scale*1.e-12
    dist = np.einsum("ij,ij->i", normal, a-pair[0])
    uncertain = int((near & (np.abs(dist) <= EPS*scale)).sum())
    valid = ~near
    t = np.divide(dist, denom, out=np.zeros(len(a)), where=valid)
    ok = valid & (t > EPS) & (t < length-EPS)
    if not ok.any():
        return [], uncertain
    p = pair[0]+t[ok, None]*direction
    # Test barycentric coordinates in the intersected plane.
    n = normal[ok]
    at = p-a[ok]
    def weight(x, y):
        return np.einsum("ij,ij->i", np.cross(x, y), n) / (scale[ok]**2)
    i, j = weight(at, v[ok]), weight(u[ok], at)
    inside = (i >= -1.e-10) & (j >= -1.e-10) & (i+j <= 1.+1.e-10)
    hits = []
    for value in np.sort(t[ok][inside]):
        if not hits or value-hits[-1] > EPS:
            hits.append(float(value))
    return hits, uncertain


def passages(points, body, closed):
    """Validate each open interval independently, without a parity assumption."""
    pair, length, direction = span(points)
    if (body.bounds[0] > pair.max(0)+EPS).any() or (body.bounds[1] < pair.min(0)-EPS).any():
        return None
    hits, unresolved = transverse(pair, body)
    if not hits and not unresolved:
        if (body.bounds[0] > pair.min(0)).any() or (body.bounds[1] < pair.max(0)).any():
            return None
    volume = closed() and not unresolved
    intervals = []
    if volume:
        edges = np.array([0., *hits, length])
        centers = (edges[:-1]+edges[1:])*.5
        w = winding(Sheet(body), pair[0]+centers[:, None]*direction)
        if not np.isfinite(w).all() or np.any(np.minimum(abs(w), abs(w-1.)) > .0001):
            volume = False
        else:
            intervals = [[round(float(a), 6), round(float(b), 6)]
                         for a, b, val in zip(edges[:-1], edges[1:], w, strict=True) if val > .5]
    if not hits and not intervals and not unresolved:
        return None
    return dict(cuts=[round(t, 6) for t in hits], intervals=intervals, solid=bool(volume),
                coplanarCandidates=unresolved, review="pending")


def obstacles(a, b, points, scene, verified):
    """Look only in one edition. Exclude the two measured structures and skin."""
    result = []
    for key in sorted(scene):
        if key in (a, b):
            continue
        body = scene[key]
        def closed():
            if key not in verified:
                verified[key] = bool(body.is_volume and not self_count(body))
            return verified[key]
        match = passages(points, body, closed)
        if match:
            result.append(dict(id=key, **match))
    return result

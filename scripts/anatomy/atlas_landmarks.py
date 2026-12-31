"""Reproducible surface witnesses, with no anatomical path interpolation."""
import igl
import numpy as np

from atlas_crossings import sample_point
from atlas_relax import Sheet, intersect
from atlas_review import closest_surfaces


def check(m, point):
    xyz = np.asarray([point], dtype=float)
    errors = igl.point_mesh_squared_distance(xyz, m.vertices, m.faces)[0]
    if not np.isfinite(errors).all() or errors[0] > .00088 ** 2:
        raise ValueError("Off-surface landmark")


def witness(a, b, *, hits=None):
    if hits is None:
        hits = intersect(Sheet(a), Sheet(b))
    if hits is None:
        gap, points = closest_surfaces(a, b)
        p, q = np.round(np.array(points), 6)
        if not np.isfinite(gap) or abs(np.linalg.norm(p - q) - gap) > .000002:
            raise ValueError("Invalid distance witness")
        check(a, p)
        check(b, q)
        return dict(hits=0, distance=round(gap, 6), points=[p.tolist(), q.tolist()])
    # A repeatable location on both surfaces, not a branch point. Select
    # one actual intersecting pair close to the middle of the contact area.
    i, j = hits
    centers = (a.triangles_center[i] + b.triangles_center[j]) * .5
    rank = np.linalg.norm(centers - np.median(centers, 0), axis=1)
    for ix in np.argsort(rank, kind="stable"):
        sample = sample_point(a.triangles[i[ix]], b.triangles[j[ix]])
        if sample is not None:
            point = (np.array(sample[0]) / 1000.).tolist()
            check(a, point)
            check(b, point)
            return dict(hits=len(i), distance=0., points=[point])
    raise ValueError("Could not confirm surface contact")

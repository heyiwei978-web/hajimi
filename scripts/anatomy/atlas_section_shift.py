"""Local translation of entire axial contours in an isolated display model.

Split the source triangles on each change of slope. Inside one slab the
map (x,y,z) -> (x,y,z-f(y)) is affine, invertible and has determinant one.
Each y section is translated as a unit, including any holes. Directly
moving the vertices of long thin faces without splitting them first does
not have those properties. Validate again at GLB precision, including
the registered cross sections, source triangles and coincident seams.
"""
import numpy as np

from atlas_bone_fit import stretches
from atlas_geometry import mesh
from atlas_relax import solid, stored
from atlas_spine_geometry import deviations, geometry


def split_at(q, height, source):
    """Share new edge vertices by index pair. Do not weld touching sheets."""
    y = q.vertices[:, 1]
    tri = np.asarray(q.faces)
    if (not np.isfinite(height) or np.min(np.abs(y-height)) < .001
            or len(source) != len(tri)):
        raise ValueError("Ambiguous split or face ancestry")
    levels = y[tri]
    mask = (levels.min(1) < height) & (levels.max(1) > height)
    if not mask.any():
        raise ValueError("Cut does not meet surface")
    vertices = q.vertices.tolist()
    cache, children, parents = {}, [], []

    def cut(a, b):
        i, j = sorted((int(a), int(b)))
        if (i, j) not in cache:
            t = (height-y[i])/(y[j]-y[i])
            p = q.vertices[i] + t*(q.vertices[j]-q.vertices[i])
            p[1] = height
            cache[i, j] = len(vertices)
            vertices.append(p.tolist())
        return cache[i, j]

    for row in np.flatnonzero(mask):
        above = levels[row] > height
        only = np.flatnonzero(above if above.sum() == 1 else ~above)[0]
        a, b, c = np.roll(tri[row], -only)
        x, r = cut(a, b), cut(a, c)
        children.append([a, x, r])
        # Use the shorter diagonal for the remaining quadrilateral.
        if np.linalg.norm(np.array(vertices[x])-vertices[c]) < np.linalg.norm(np.array(vertices[r])-vertices[b]):
            children.extend([[x, b, c], [x, c, r]])
        else:
            children.extend([[x, b, r], [b, c, r]])
        parents.extend([source[row]]*3)
    return mesh(vertices, np.vstack((tri[~mask], children))), np.r_[source[~mask], parents]


def layers(q, levels, travel):
    h, t = stored(np.asarray(levels, dtype=float)), np.asarray(travel, dtype=float)
    if (h.ndim != 1 or t.shape != h.shape or not 3 <= len(h) <= 20
            or not np.isfinite(h).all() or not np.isfinite(t).all()
            or h[0] <= q.bounds[0, 1] or h[-1] >= q.bounds[1, 1]
            or np.any(np.diff(h) < .25) or t[0] or t[-1] or t.min() < 0. or not 0. < t.max() <= 3.5
            or np.max(np.abs(np.diff(t)/np.diff(h))) > .31):
        raise ValueError("Unexpected support, range or slope")
    p, parents = q, np.arange(len(q.faces))
    for level in h:
        p, parents = split_at(p, level, parents)
    return p, parents, h, t


def displacement(m, heights, travel):
    offsets = np.zeros_like(m.vertices)
    offsets[:, 2] = -np.interp(m.vertices[:, 1], heights, travel)
    return offsets


def confirm_parents(q, p, parents, heights):
    """Prove each oriented child belongs to the recorded source triangle."""
    if (len(parents) != len(p.faces) or parents.min() < 0 or parents.max() >= len(q.faces)
            or not np.array_equal(q.vertices, p.vertices[:len(q.vertices)])):
        raise ValueError("Incorrect parent index")
    totals = np.bincount(parents, weights=p.area_faces, minlength=len(q.faces))
    y = p.triangles[:, :, 1]
    if (not np.allclose(totals, q.area_faces, rtol=1.e-9, atol=1.e-10)
            or np.min((q.face_normals[parents] * p.face_normals).sum(1)) < .9999999
            or any(((y.min(1) < h) & (y.max(1) > h)).any() for h in heights)):
        raise ValueError("Changed orientation, area or unsplit face")
    tri = q.triangles[parents]
    sides = np.roll(tri, -1, axis=1)-tri
    inward = np.cross(q.face_normals[parents, None], sides)
    deltas = p.triangles[:, None]-tri[:, :, None]
    if (np.max(np.abs((q.face_normals[parents, None, None]*deltas).sum(3))) > 1.e-8
            or np.min((inward[:, :, None]*deltas).sum(3)) < -1.e-8):
        raise ValueError("Child outside its source triangle")


def verify_shift(q, p, m, parents, heights, travel):
    """Compare against the original and the exact subdivision separately."""
    confirm_parents(q, p, parents, heights)
    expected = p.vertices + displacement(p, heights, travel)
    if not np.array_equal(stored(expected), m.vertices) or not np.array_equal(p.faces, m.faces):
        raise ValueError("Stored shift or face order changed")
    a, b = geometry(q), geometry(m)
    lo, hi = stretches(p, m)
    path = np.linalg.norm(m.vertices-p.vertices, axis=1)
    moved = path > .00001
    winding = (p.face_normals*m.face_normals).sum(1)
    err = np.linalg.norm(m.vertices-expected, axis=1)
    if (not a["closed"] or not b["closed"] or a["selfIntersections"] or b["selfIntersections"]
            or b["components"] != 1 or b["minFaceMm2"] <= 1.e-7
            or any(a[k] != b[k] for k in ("components", "euler", "coincidentVertices"))
            or lo < .84 or hi > 1.17 or winding.min() < .94 or np.max(err) > .00001
            or abs(m.volume/q.volume-1.) > .000002 or abs(m.area/q.area-1.) > .02
            or abs(path.max()-travel.max()) > .00001):
        raise ValueError("Stored surface exceeded shift limits")
    return dict(geometry=b, maximumMm=float(travel.max()), exportedMaximumMm=round(float(path.max()), 9),
                storageErrorMm=round(float(err.max()), 9), moved=int(moved.sum()),
                oldVerticesMoved=int(moved[:len(q.vertices)].sum()), newVertices=len(p.vertices)-len(q.vertices),
                volumeRatio=round(m.volume/q.volume, 9), areaRatio=round(m.area/q.area, 9),
                normalCosine=round(float(winding.min()), 9), stretch=np.round([lo, hi], 9).tolist(),
                forward=deviations(q, m), reverse=deviations(m, q))


def axial(m):
    if not m.is_volume:
        raise ValueError("Invalid section surface")
    s = solid(mesh(m.vertices[:, [0, 2, 1]]*[1., -1., 1.], m.faces))
    if not s.num_tri():
        raise ValueError("Invalid axial rotation")
    return s


def sections(q, m, heights, travel):
    """Cut both actual surfaces every 0.25 mm and on every slope change."""
    original, actual = axial(q), axial(m)
    levels = np.unique(np.r_[heights, np.arange(np.ceil(heights[0]*4), heights[-1]*4)/4.])
    rows = []
    for h in levels:
        delta = float(np.interp(h, heights, travel))
        a, b = original.slice(h).translate((0., delta)), actual.slice(h)
        difference = (a-b).area() + (b-a).area()
        lo, hi = a.area(), b.area()
        if (not np.isfinite([lo, hi, difference]).all() or lo <= 0. or hi <= 0.
                or difference < -1.e-8 or difference > .00001*lo
                or a.num_contour() != b.num_contour()):
            raise ValueError("Changed axial section at %.9f" % h)
        rows.append(dict(heightMm=round(float(h), 9), offsetMm=round(delta, 9), contours=a.num_contour(),
                         beforeMm2=round(lo, 9), afterMm2=round(hi, 9),
                         differenceMm2=round(max(0., difference), 9)))
    return rows

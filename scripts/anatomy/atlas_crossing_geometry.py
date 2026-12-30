"""Two geometric alternatives for a crossing with unknown front-to-back order.

The centerline of each x section shifts in z, leaving the projection onto
the xy plane unchanged before storage rounding. Each affine slab has unit
determinant. The ends and all controls are checked in the exported frame.
"""
import manifold3d as md
import numpy as np

from atlas_bone_fit import stretches
from atlas_bone_profiles import centre_of_mass, frame, polygons, trace_gap
from atlas_geometry import mesh
from atlas_relax import solid, stored
from atlas_review import closest_surfaces
from atlas_section_shift import axial, confirm_parents, displacement, layers
from atlas_spine_geometry import geometry


def rotate(body, sign):
    if sign not in (-1, 1):
        raise ValueError("Unknown direction")
    return mesh(body.vertices[:, [1, 0, 2]] * [-sign, 1, sign], body.faces)


def split_and_shift(body, levels, distances, sign):
    """Reuse the axial splitter in the orthonormal (−sy, x, sz) frame."""
    if (max(distances) > .6 or not np.array_equal(body.vertices, stored(body.vertices))
            or not np.isfinite(body.vertices).all()):
        raise ValueError("Unexpected input or travel")
    rotated = rotate(body, sign)
    p, parents, h, t = layers(rotated, levels, distances)
    confirm_parents(rotated, p, parents, h)
    target = p.vertices + displacement(p, h, t)
    candidate = mesh(stored(target[:, [1, 0, 2]] * [1, -sign, sign]), p.faces)
    return candidate, (rotated, p, parents, h, t, sign)


def profiles(original, candidate, levels, travel):
    """Compare both decoded cross sections every 0.1 mm and at every split."""
    a, b = axial(original), axial(candidate)
    stations = np.unique(np.r_[levels, np.arange(np.ceil(levels[0]*10), levels[-1]*10)/10.])
    samples = []
    for x in stations:
        offset = float(np.interp(x, levels, travel))
        old = a.slice(x).translate((0., offset))
        new = b.slice(x)
        diff = (old-new).area() + (new-old).area()
        area, adjusted = old.area(), new.area()
        if (not np.isfinite([area, adjusted, diff]).all() or min(area, adjusted) <= 0.
                or not -1.e-9 <= diff <= .0001*area or old.num_contour() != new.num_contour()):
            raise ValueError("Unexpected change of cross section")
        samples.append(dict(xMm=round(float(x), 8), travelMm=round(offset, 8),
                            contours=old.num_contour(), originalMm2=round(area, 9),
                            actualMm2=round(adjusted, 9), differenceMm2=round(max(diff, 0.), 9)))
    return samples


def confirm(m, source):
    q, p, parents, h, t, sign = source
    current = rotate(m, sign)
    expected = p.vertices + displacement(p, h, t)
    if (not np.array_equal(p.faces, current.faces) or
            not np.array_equal(stored(expected), current.vertices)):
        raise ValueError("Unexpected decoded shift")
    # Y coordinates near 1400 mm have a float32 step of about .000119 mm.
    # Check the actual rounding bound on each axis, not only the z travel.
    eps = np.abs(np.spacing((expected/1000.).astype("<f4"))).astype(float)*500.
    error = np.abs(current.vertices-expected)
    outside = (q.vertices[:, 1] <= h[0]) | (q.vertices[:, 1] >= h[-1])
    if (not np.array_equal(q.vertices[outside], current.vertices[:len(q.vertices)][outside])
            or (error > eps+1.e-11).any() or not np.array_equal(current.vertices[:, 1], p.vertices[:, 1])):
        raise ValueError("Changed ends, section positions or rounding")
    lo, hi = stretches(p, current)
    cos = float(np.min((p.face_normals * current.face_normals).sum(1)))
    ratio, areas = current.volume/q.volume, current.area/q.area
    maximum = float(np.max(np.linalg.norm(current.vertices-p.vertices, axis=1)))
    before, after = geometry(q), geometry(current)
    if (not .84 <= lo <= hi <= 1.17 or cos < .94 or abs(ratio-1.) > .000002
            or abs(areas-1.) > .01 or abs(maximum-t.max()) > .00001
            or before["euler"] != after["euler"]
            or any(x["components"] != 1 or x["coincidentVertices"] or not x["closed"]
                   or x["selfIntersections"] or x["minFaceMm2"] < 1.e-7 for x in (before, after))):
        raise ValueError("Invalid section geometry")
    stats = dict(direction=-sign, maximumMm=round(maximum, 9), fixedVertices=int(outside.sum()),
                 newVertices=len(current.vertices)-len(q.vertices), areaRatio=round(float(areas), 9),
                 volumeRatio=round(float(ratio), 9), minCosine=round(cos, 9),
                 stretch=np.round([lo, hi], 9).tolist(), original=before, actual=after,
                 precisionMm=np.round(error.max(axis=0)[[1, 0, 2]], 9).tolist())
    return stats, profiles(q, current, h, t)


def common_plane(old, new, expected, span=8.):
    """Use both moving surfaces at a single physical plane for this alternative."""
    gap, (p, q) = closest_surfaces(*new)
    if not .02 <= gap <= .15 or round(gap, 6) != expected:
        raise ValueError("Unexpected separation")
    a, b, x, y = [solid(m) for m in (*old, *new)]
    previous = a ^ b
    if previous.is_empty() or not (x ^ y).is_empty():
        raise ValueError("Unresolved crossing")
    centers = [centre_of_mass(piece) for piece in previous.decompose() if piece.volume() > 1.e-9]
    origin, axes = frame(p, q, min(centers, key=lambda c: np.linalg.norm(c-(p+q)*.5)))
    matrix = np.column_stack([axes, -axes@origin])
    window = md.CrossSection.square([span, span], center=True)
    u, v, r, s = [m.transform(matrix).slice(0.) ^ window for m in (a, b, x, y)]
    overlap = u ^ v
    if not (r ^ s).is_empty() or overlap.area() < 1.e-8 or min(z.area() for z in (u,v,r,s)) <= 0.:
        raise ValueError("Uninformative plane or residual overlap")
    paths = dict(before=polygons(u), partner=polygons(v), after=polygons(r),
                 second=polygons(s), overlap=polygons(overlap))
    errors = [trace_gap(paths[k], np.array([d, 0.])) for k, d in (("after", -gap/2), ("second", gap/2))]
    if max(errors) > 1.e-5:
        raise ValueError("Measured segment not in the traced plane")
    return dict(span=span, gap=round(float(gap), 9), origin=np.round(origin, 9).tolist(),
                axes=np.round(axes, 10).tolist(), paths=paths, errorMm=np.round(errors, 9).tolist(),
                overlapMm2=round(overlap.area(), 9))

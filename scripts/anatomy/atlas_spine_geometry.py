"""Audit-only repair of closed or pinched neural surfaces in a separate release.

All calculations are in mm, including after each float32 storage round trip.
Source meshes and unassigned fragments are kept available for comparison.
"""
import igl
from igl.copyleft import cgal
import numpy as np
import trimesh

from atlas_geometry import mesh
from atlas_relax import self_count, solid, to_mesh
from atlas_segments import components


def canonical(m):
    """Order split vertices by incident oriented triangles. Never weld a seam."""
    f, v = np.asarray(m.faces), np.asarray(m.vertices)
    _, ranks, counts = np.unique(v, axis=0, return_inverse=True, return_counts=True)
    ranks = ranks.ravel()
    stars = {}
    for i in np.flatnonzero(counts[ranks] > 1):
        rows, cols = np.where(f == i)
        neighbors = ranks[f[rows[:, None], (cols[:, None] + [1, 2]) % 3]]
        stars[i] = tuple(sorted(map(tuple, neighbors.tolist())))

    def key(i):
        return int(ranks[i]), stars.get(i, ())

    if len({key(i) for i in stars}) != len(stars):
        raise ValueError("Ambiguous coincident vertex stars")
    order = sorted(range(len(v)), key=key)
    face = np.argsort(order)[f]
    face = face[np.arange(len(face))[:, None], (face.argmin(1)[:, None] + np.arange(3)) % 3]
    return mesh(v[order], face[np.lexsort(face.T)])


def samples(a):
    return np.vstack([a.vertices, a.triangles_center, a.vertices[a.edges_unique].mean(1)])


def deviations(a, b):
    """Sampled distances, not a bound over the continuum."""
    points = samples(a)
    squared, _, to = igl.point_mesh_squared_distance(points, b.vertices, b.faces)
    d = np.sqrt(squared)
    if not np.isfinite(d).all():
        raise ValueError("Non-finite neural surface deviation")
    i = int(d.argmax())
    return dict(count=len(d), maximum=round(float(d[i]), 9),
                p999=round(float(np.percentile(d, 99.9)), 9),
                sites=np.round([points[i], to[i]], 9).tolist())


def geometry(m):
    return dict(vertices=len(m.vertices), faces=len(m.faces),
                areaMm2=round(float(m.area), 9), signedVolumeMm3=round(float(m.volume), 9),
                selfIntersections=self_count(m), closed=bool(m.is_volume),
                coincidentVertices=len(m.vertices)-len(np.unique(m.vertices, axis=0)),
                euler=int(m.euler_number), components=len(components(m)),
                minFaceMm2=float(m.area_faces.min()))


def surface_parts(m):
    group = components(m)
    main = group[0]
    other = group[1:]
    if (len(main.faces) + sum(len(x.faces) for x in other) != len(m.faces)
            or not main.is_winding_consistent or main.volume <= 0
            or sum(t.area for t in other) > .002 * m.area):
        raise ValueError("Large or unaccounted secondary surface")
    return main, other


def repair(main, tolerance):
    """Resolve duplicate-index seams first, then split existing intersections.

    There is no hole filling, extrusion, skeleton interpolation or smoothing.
    Keep coincident vertices topologically distinct after applying the union.
    """
    if not 0 <= tolerance <= .0015 or not self_count(main):
        raise ValueError("Unexpected repair selection")
    indexed = solid(main)
    if not indexed.num_tri() or len(indexed.decompose()) != 1:
        raise ValueError("Expected one connected non-empty principal surface")
    q = to_mesh(indexed)
    if abs(q.volume - main.volume) > .0001 or not q.is_volume:
        raise ValueError("Index repair changed signed volume")
    v, f, _ = cgal.mesh_boolean(q.vertices, q.faces, type_str="union")
    result = solid(mesh(v, f))
    if not result.num_tri() or len(result.decompose()) != 1:
        raise ValueError("Boolean split a principal surface")
    if tolerance:
        result = result.simplify(tolerance)
    return canonical(to_mesh(result))


def confirm(raw, main, others, restored, rule):
    """Check the actual models decoded from the compressed GLBs."""
    a, b, c = [geometry(x) for x in (raw, main, restored)]
    d0, d1 = deviations(main, restored), deviations(restored, main)
    if (a["components"] != 1 + len(others) or not c["closed"]
            or c["components"] != 1 or c["minFaceMm2"] <= 1.e-7 or c["selfIntersections"]
            or c["coincidentVertices"] > 10 or b["selfIntersections"] <= 0
            or not np.array_equal(main.faces, components(raw)[0].faces)
            or not np.array_equal(main.vertices, components(raw)[0].vertices)
            or abs(restored.volume-main.volume) > .002
            or abs(restored.area/main.area-1.) > .00005
            or d0["maximum"] > .11 or d0["p999"] > .002 or d1["maximum"] > .001
            or a["faces"] != rule["sourceFaces"] or b["faces"] != rule["mainFaces"]
            or a["selfIntersections"] != rule["sourceSelf"] or b["selfIntersections"] != rule["mainSelf"]
            or len(others) != rule["fragments"] or c["faces"] != rule["resultFaces"]
            or c["euler"] != rule["resultEuler"]):
        raise ValueError("Principal surface failed the source and geometry check")
    return dict(original=a, principal=b, cleaned=c, forward=d0, reverse=d1)


def describe_fragments(others, cleaned):
    """Every other source component stays separate from the repair."""
    rows = []
    for i, m in enumerate(others, 2):
        d = deviations(m, cleaned)
        rows.append(dict(component=i, **geometry(m), bounds=np.round(m.bounds, 6).tolist(),
                         maximum=d["maximum"], sites=d["sites"], review="pending"))
    if others:
        batch = trimesh.util.concatenate(others)
        return rows, dict(**geometry(batch), deviation=deviations(batch, cleaned))
    return rows, None

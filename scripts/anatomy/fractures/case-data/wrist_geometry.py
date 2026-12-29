"""Resolve exact BP3D4 triangle IDs and distances on the original right-side surfaces."""
from itertools import combinations

import igl
import numpy as np

from neck_reference import Surface, intersections, unpack


def originals(record):
    meshes = {}
    counts = {}
    sizes = {'FMA23464': 672, 'FMA23467': 834, 'FMA23889': 840, 'FMA9612': 794, 'FMA23914': 1026}
    for name, count in sizes.items():
        source = unpack(record['meshes'][name])
        x = source.vertices[source.faces, 0]
        ids = np.flatnonzero((x < 0).all(axis=1))
        other = np.flatnonzero((x > 0).all(axis=1))
        if len(ids) != count or len(ids) + len(other) != len(x) or source.degenerate:
            raise ValueError('Check BP3D4 side selection and zero-area faces on ' + name)
        used, index = np.unique(source.faces[ids].reshape(-1), return_inverse=True)
        meshes[name] = Surface(source.vertices[used], index.reshape(-1, 3), ids)
        counts[name] = {'total': len(x), 'right': len(ids), 'left': len(other),
                        'straddling': len(x) - len(ids) - len(other), 'zeroArea': source.degenerate}
    return meshes, counts


def point_face(a, b):
    d2, index, point = igl.point_mesh_squared_distance(a.vertices, b.vertices, b.faces)
    i = int(d2.argmin())
    return float(d2[i]), a.vertices[i], point[i]


def edges(mesh):
    lines = np.vstack([mesh.faces[:, [i, (i + 1) % 3]] for i in range(3)])
    return mesh.vertices[np.unique(np.sort(lines, axis=1), axis=0)]


def gap(a, b):
    """For disjoint meshes, test vertices against faces and all interior edge pairs."""
    d, p, q = point_face(a, b)
    d2, q2, p2 = point_face(b, a)
    if d2 < d:
        d, p, q = d2, p2, q2
    ea, eb = edges(a), edges(b)
    lower, upper = eb.min(axis=1), eb.max(axis=1)
    dot = lambda u, v: np.einsum('ij,ij->i', u, v)
    for block in range(0, len(ea), 64):
        segment = ea[block:block + 64]
        extent = np.sqrt(d) + 1e-9
        low, high = segment.min(axis=1) - extent, segment.max(axis=1) + extent
        ia, ib = np.where(((low[:, None] <= upper) & (high[:, None] >= lower)).all(axis=2))
        x, y = segment[ia, 0], eb[ib, 0]
        u, v = segment[ia, 1] - x, eb[ib, 1] - y
        normal = np.cross(u, v)
        det = dot(normal, normal)
        # Parallel edges have a closest endpoint-to-edge pair, covered above.
        mask = det > 0
        normal, det = normal[mask], det[mask]
        x, y, u, v = x[mask], y[mask], u[mask], v[mask]
        s = dot(np.cross(y - x, v), normal) / det
        t = dot(np.cross(y - x, u), normal) / det
        valid = (s > 0) & (s < 1) & (t > 0) & (t < 1)
        if not valid.any():
            continue
        xx = x[valid] + s[valid, None] * u[valid]
        yy = y[valid] + t[valid, None] * v[valid]
        dist = dot(xx - yy, xx - yy)
        i = int(dist.argmin())
        if dist[i] < d:
            d, p, q = float(dist[i]), xx[i], yy[i]
    return {'distance': round(d**.5, 9), 'witness': [p.round(7).tolist(), q.round(7).tolist()]}


def compare(meshes):
    pairs = []
    for left, right in combinations(meshes, 2):
        a, b = meshes[left], meshes[right]
        hits = intersections(a, b)
        row = {'a': left, 'b': right, 'count': len(hits)}
        row.update({'distance': 0, 'sourcePairs': hits.tolist()} if len(hits) else gap(a, b))
        pairs.append(row)
    return pairs

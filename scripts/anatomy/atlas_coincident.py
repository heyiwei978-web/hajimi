"""Collapse only an indexed, zero-length edge shared by two flat faces."""
from dataclasses import dataclass

import numpy as np

from atlas_geometry import mesh
from atlas_relax import self_count
from atlas_segments import components


@dataclass(frozen=True)
class CoincidentEdge:
    subject: str
    faces: tuple


def flat_mask(m):
    """Only exact zero area in the stored coordinates. No size threshold."""
    a, b, c = m.triangles.transpose(1, 0, 2)
    return np.all(np.cross(b - a, c - a) == 0., axis=1)


def collapse(m, faces):
    if (len(faces) != 2 or not np.array_equal(np.flatnonzero(flat_mask(m)), faces)
            or not m.is_volume):
        raise ValueError("Unexpected zero-area inventory")
    left, right = (set(m.faces[i]) for i in faces)
    edge = left & right
    if len(edge) != 2 or len(left | right) != 4:
        raise ValueError("Not an interior edge")
    a, b = sorted(edge)
    if not np.array_equal(m.vertices[a], m.vertices[b]):
        raise ValueError("Distinct positions")
    common = set(m.vertex_neighbors[a]) & set(m.vertex_neighbors[b])
    if common != left ^ right:
        raise ValueError("Unsafe link")
    kept = np.delete(m.faces, faces, axis=0)
    mapped = np.where(kept == b, a, kept)
    used, inv = np.unique(mapped, return_inverse=True)
    q = mesh(m.vertices[used], inv.reshape(-1, 3))
    # Preserve every other triangle in the same order, including its winding.
    if (not np.array_equal(q.triangles, m.vertices[kept]) or len(q.vertices) != len(m.vertices) - 1
            or not q.is_volume or not q.unique_faces().all() or flat_mask(q).any()
            or m.euler_number != q.euler_number or not np.array_equal(m.bounds, q.bounds)
            or len(components(m)) != len(components(q)) or self_count(q) > self_count(m)
            or not np.isclose(m.volume, q.volume, rtol=1e-12, atol=1e-9)):
        raise ValueError("Surface changed")
    return q, dict(collapsedEdge=[int(a), int(b)], zeroAreaFaces=list(faces))

"""Cross-mesh triangle checks using libigl / CGAL. No asset writes."""
import numpy as np
from igl.copyleft import cgal


EMPTY = np.empty((0, 2), dtype=np.int64)
EMPTY.setflags(write=False)


class Surface:
    """One mesh instance in world coordinates, preserving source face numbers."""

    def __init__(self, vertices, faces, face_ids=None):
        x = np.ascontiguousarray(vertices, dtype=np.float64)
        f = np.asarray(faces)
        if x.ndim != 2 or x.shape[1] != 3 or not len(x) or not np.isfinite(x).all():
            raise ValueError('Positions require finite XYZ values')
        if (f.ndim != 2 or f.shape[1] != 3 or not len(f)
                or f.dtype.kind not in 'iu' or f.min() < 0 or f.max() >= len(x)):
            raise ValueError('Triangle indices are missing or out of range')
        f = np.ascontiguousarray(f, dtype=np.int64)
        a, b, c = (x[f[:, i]] for i in range(3))
        # A zero-area triangle has no surface and can fail CGAL preconditions.
        # Keep its original index reserved and report every excluded occurrence.
        active = np.any(np.cross(b - a, c - a) != 0, axis=1)
        self.degenerate = int(len(f) - active.sum())
        if self.degenerate == len(f):
            raise ValueError('All triangles have zero area')
        self.indices = np.flatnonzero(active)
        self.vertices = x
        self.faces = f
        self.face_ids = None if face_ids is None else np.asarray(face_ids, dtype=np.int64)
        if self.face_ids is not None and self.face_ids.shape != (len(f),):
            raise ValueError('Face IDs must follow the original index buffer')
        self.low = np.minimum(a, np.minimum(b, c))[active]
        self.high = np.maximum(a, np.maximum(b, c))[active]
        self.lower = self.low.min(axis=0)
        self.upper = self.high.max(axis=0)

    def candidates(self, low, high):
        # Inclusive boundaries. Touching edges and coplanar triangles must pass.
        match = ((self.high[:, 0] >= low[0]) & (self.low[:, 0] <= high[0])
                 & (self.high[:, 1] >= low[1]) & (self.low[:, 1] <= high[1])
                 & (self.high[:, 2] >= low[2]) & (self.low[:, 2] <= high[2]))
        return np.flatnonzero(match)

    def compact(self, selected):
        source_ids = self.indices[selected]
        mapped = self.face_ids[source_ids] if self.face_ids is not None else source_ids
        if len(source_ids) == len(self.faces):
            return self.vertices, self.faces, mapped
        faces = self.faces[source_ids]
        if len(faces) * 3 < len(self.faces):
            used, inverse = np.unique(faces.reshape(-1), return_inverse=True)
            return self.vertices[used], np.ascontiguousarray(inverse.reshape(-1, 3),
                                                              dtype=np.int64), mapped
        return self.vertices, faces, mapped


def overlap(a0, a1, b0, b1):
    # Inclusive on all three axes. Padding with [+inf, -inf] always fails.
    mask = (a1[..., 2] >= b0[..., 2]) & (b1[..., 2] >= a0[..., 2])
    for axis in (0, 1):
        mask &= a1[..., axis] >= b0[..., axis]
        mask &= b1[..., axis] >= a0[..., axis]
    return mask


def hierarchy(low, high):
    # Successive groups of nearby faces in the original index buffer.
    if len(low) % 32:
        tail = (32 - len(low) % 32, 3)
        low = np.vstack((low, np.full(tail, np.inf)))
        high = np.vstack((high, np.full(tail, -np.inf)))
    levels = [(low, high)]
    for n in (4, 2, 4):
        low = low.reshape(-1, n, 3).min(1)
        high = high.reshape(-1, n, 3).max(1)
        levels.append((low, high))
    return levels


def prune_blocks(a, b, ia, ib):
    """Discard faces whose boxes miss all opposite boxes before CGAL.

    Very large surfaces or dense overlaps fall back to the original candidates.
    These caps limit temporary array memory, never the number of contacts.
    """
    if ((len(ia) + 31) // 32) * ((len(ib) + 31) // 32) > 2_000_000:
        return ia, ib
    left = hierarchy(a.low[ia], a.high[ia])
    right = hierarchy(b.low[ib], b.high[ib])
    a0, a1 = left.pop()
    b0, b1 = right.pop()
    i, j = overlap(a0[:, None, :], a1[:, None, :], b0, b1).nonzero()
    for n in (4, 2, 4):
        if len(i) > 48_000:
            return ia, ib
        if not len(i):
            return i, j
        a0, a1 = left.pop()
        b0, b1 = right.pop()
        u = i[:, None] * n + np.arange(n)
        v = j[:, None] * n + np.arange(n)
        m, p, q = overlap(a0[u, None, :], a1[u, None, :],
                          b0[v][:, None, :, :], b1[v][:, None, :, :]).nonzero()
        i, j = u[m, p], v[m, q]
    return ia[np.unique(i)], ib[np.unique(j)]


def intersections(a, b, stats=None):
    """Distinct pairs of original face IDs. No tolerance expansion or erosion."""
    low = np.maximum(a.lower, b.lower)
    high = np.minimum(a.upper, b.upper)
    if np.any(low > high):
        return EMPTY
    if stats is not None:
        stats['bboxPass'] += 1
        stats['facesBefore'] += len(a.faces) + len(b.faces)
    ia, ib = a.candidates(low, high), b.candidates(low, high)
    if not len(ia) or not len(ib):
        return EMPTY
    # Repeat once with the surviving face bounds if a large mesh wraps a
    # small object, e.g. an intraosseous guide wire. Never clip a source face.
    if len(ia) + len(ib) > 256:
        low2 = np.maximum(a.low[ia].min(axis=0), b.low[ib].min(axis=0))
        high2 = np.minimum(a.high[ia].max(axis=0), b.high[ib].max(axis=0))
        if np.any(low2 > high2):
            return EMPTY
        if np.any(low2 > low) or np.any(high2 < high):
            ia, ib = a.candidates(low2, high2), b.candidates(low2, high2)
            if not len(ia) or not len(ib):
                return EMPTY
    if len(ia) + len(ib) > 24_000:
        before = len(ia) + len(ib)
        ia, ib = prune_blocks(a, b, ia, ib)
        if stats is not None:
            stats['blockChecks'] += 1
            stats['blockExcludedFaces'] += before - len(ia) - len(ib)
        if not len(ia) or not len(ib):
            return EMPTY
    va, fa, ids_a = a.compact(ia)
    vb, fb, ids_b = b.compact(ib)
    if stats is not None:
        stats['preciseTests'] += 1
        stats['facesAfter'] += len(fa) + len(fb)
    cutoff = min(2**31 - 1, max(100000, len(fa) * len(fb)))
    raw = cgal.intersect_other(va, fa, vb, fb, detect_only=True, first_only=False,
                               cutoff=cutoff)[0]
    if not len(raw):
        return EMPTY
    if raw.ndim != 2 or raw.shape[1] != 2 or raw.min() < 0:
        raise ValueError('Unexpected CGAL result')
    return np.unique(np.column_stack((ids_a[raw[:, 0]], ids_b[raw[:, 1]])), axis=0)

"""Track material loops through matching surface triangles. These are not lumen measurements."""
import numpy as np


def loop_edges(m, projection, level):
    """Each crossed mesh edge is shared by exactly two faces of a closed surface."""
    below = projection < level
    if np.any(projection == level):
        raise ValueError("Choose a level between vertex positions")
    pairs = m.edges_unique
    hit = np.logical_xor(below[pairs[:, 0]], below[pairs[:, 1]])
    ids = np.flatnonzero(hit)
    if not len(ids):
        return
    faces = m.faces_unique_edges
    selected = hit[faces]
    used = selected.any(axis=1)
    if not np.all(selected[used].sum(1) == 2):
        raise ValueError("Invalid plane intersection")
    graph = {}
    for i, j in faces[selected].reshape(-1, 2):
        graph.setdefault(i, []).append(j)
        graph.setdefault(j, []).append(i)
    if len(graph) != len(ids) or any(len(e) != 2 for e in graph.values()):
        raise ValueError("Open slice")
    for start in ids:
        if start not in graph:
            continue
        order = []
        previous, at = None, start
        while at in graph:
            i, j = graph.pop(at)
            order.append(at)
            previous, at = at, (j if i == previous else i)
        if at != start or len(order) < 3:
            raise ValueError("Broken contour")
        yield pairs[order]


def vector_area(points):
    # Magnitude of the vector area (half the summed cross products) is
    # independent of rigid motion. A transported loop can be non-planar.
    local = points - points.mean(0)
    return float(.5 * np.linalg.norm(np.cross(local, np.roll(local, -1, axis=0)).sum(0)))


def sample(a, q, axis, step=.2):
    """Transport edge intersections by exactly the same edge coordinates."""
    axis = np.asarray(axis, dtype=float)
    if (axis.shape != (3,) or not np.isfinite(axis).all() or np.linalg.norm(axis) < 1.e-8
            or not np.isfinite(step) or not .01 <= step <= 1.0
            or not np.array_equal(a.faces, q.faces) or not a.is_watertight or not q.is_watertight):
        raise ValueError("Requires matched closed tubes and a valid slice axis")
    axis = axis / np.linalg.norm(axis)
    moved = (a.vertices != q.vertices).any(1)
    if not moved.any():
        raise ValueError("No deformed faces")
    support = a.faces[moved[a.faces].any(1)]
    projection = a.vertices @ axis
    lo, hi = projection[support].min(), projection[support].max()
    n = max(12, int(np.ceil((hi-lo)/step)))
    result = []
    for level in lo + (np.arange(n) + .5) * (hi-lo)/n:
        while np.any(projection == level):
            level = np.nextafter(level, np.inf)
        for pairs in loop_edges(a, projection, level):
            if not moved[pairs].any():
                continue
            i, j = pairs.T
            t = ((level - projection[i]) / (projection[j]-projection[i]))[:, None]
            p, r = [m.vertices[i]*(1.-t)+m.vertices[j]*t for m in (a, q)]
            size = vector_area(p)
            new = vector_area(r)
            if not 0 < size or not 0 < new or not np.isfinite([size, new]).all():
                raise ValueError("Unresolvable slice")
            centre = p.mean(0)
            result.append(dict(level=round(float(level), 6), centre=np.round(centre, 6).tolist(),
                               points=len(p), beforeMm2=size, transportedMm2=new, ratio=new/size))
    return result


def directions(a, q):
    changed = np.any(q.vertices != a.vertices, axis=1)
    local = np.unique(a.faces[changed[a.faces].any(1)])
    for key, x in (("whole", a.vertices), ("patch", a.vertices[local])):
        _, _, vectors = np.linalg.svd(x-x.mean(0), full_matrices=False)
        axis = vectors[0]
        if axis[np.argmax(abs(axis))] < 0:
            axis = -axis
        yield key, axis


def check_sections(a, q):
    checks = {}
    for name, axis in directions(a, q):
        rows = sample(a, q, axis)
        if not rows:
            raise ValueError("No transported contours")
        i = min(rows, key=lambda r: r["ratio"])
        j = max(rows, key=lambda r: r["ratio"])
        if not .8 <= i["ratio"] <= j["ratio"] <= 1.2:
            raise ValueError("Section deformation outside technical review limits")
        checks[name] = dict(axis=np.round(axis, 9).tolist(), count=len(rows), minimum=i, maximum=j)
    return checks

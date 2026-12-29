"""Interface operations for temporary teaching meshes, in millimetres."""
from collections import defaultdict

import manifold3d as md
import numpy as np
import trimesh
from igl.copyleft import cgal

from atlas_geometry import KINDS, mesh, tests


def compact(vertices, faces):
    ids, indices = np.unique(faces.reshape(-1), return_inverse=True)
    return vertices[ids], indices.reshape(-1, 3).astype(np.int64)


def intersect(a, b):
    lo, hi = np.maximum(a.lo, b.lo), np.minimum(a.hi, b.hi)
    if (lo > hi).any():
        return None
    # Eliminating faces entirely outside the overlap cannot remove a hit.
    i = a.possible(lo, hi)
    if not len(i):
        return None
    j = b.possible(lo, hi)
    if not len(j):
        return None
    ai = a.possible(b.low[j].min(0), b.high[j].max(0), i)
    if not len(ai):
        return None
    bj = b.possible(a.low[ai].min(0), a.high[ai].max(0), j)
    if not len(bj):
        return None
    va, fa = compact(a.v, a.f[ai])
    vb, fb = compact(b.v, b.f[bj])
    hits = cgal.intersect_other(va, fa, vb, fb, detect_only=True)[0]
    if len(hits):
        return ai[hits[:, 0]], bj[hits[:, 1]]
    return None


def stored(points):
    return (points / 1000).astype("<f4").astype(float) * 1000


class Sheet:
    def __init__(self, obj):
        self.v, self.f = np.array(obj.vertices), np.array(obj.faces)
        self.lo, self.hi = self.v.min(0), self.v.max(0)
        x = self.v[self.f]
        self.low, self.high = x.min(1), x.max(1)

    def possible(self, lo, hi, ids=None):
        x, y = (self.low, self.high) if ids is None else (self.low[ids], self.high[ids])
        mask = ((x[:, 0] <= hi[0]) & (x[:, 1] <= hi[1]) & (x[:, 2] <= hi[2]) &
                (y[:, 0] >= lo[0]) & (y[:, 1] >= lo[1]) & (y[:, 2] >= lo[2]))
        return np.flatnonzero(mask) if ids is None else ids[mask]


def scan(parts, models, *, include_tubes=True):
    """Equivalent narrow phase to atlas_geometry.audit, retaining face indices."""
    cache = {}
    checks = []
    for kind, pairs in zip(KINDS, tests(parts, models)):
        count = 0
        current = {}
        if not include_tubes and kind == KINDS[-1]:
            break
        for a, b in pairs:
            count += 1
            for k in [a, b]:
                if k not in cache:
                    cache[k] = Sheet(models[k])
            hits = intersect(cache[a], cache[b])
            if hits is not None:
                current[a, b] = hits
        checks.append((count, current))
    return checks


def sizes(checks):
    return [len(h) for _, h in checks]


def counts(checks):
    return [(n, {ab: len(h[0]) for ab, h in group.items()}) for n, group in checks]


def solid(m):
    try:
        return md.Manifold(md.Mesh64(np.array(m.vertices), np.array(m.faces, dtype=np.uint64)))
    except md.ManifoldError:
        return md.Manifold()


def to_mesh(s):
    out = s.to_mesh64()
    return mesh(stored(out.vert_properties[:, :3]), out.tri_verts.astype(np.int64))


def self_count(m):
    return len(cgal.remesh_self_intersections(m.vertices, m.faces, detect_only=True)[2])


def unified(m):
    # Some BP3D components intersect or touch at a vertex. Only materialise
    # solids on copies. Neither the source view nor the protected layers use them.
    if not m.is_watertight:
        trimesh.repair.fill_holes(m)
    if not m.is_watertight or not m.is_winding_consistent:
        return m
    if self_count(m):
        v, f, _ = cgal.mesh_boolean(m.vertices, m.faces, type_str="union")
        cleaned = mesh(v, f)
        if not cleaned.is_watertight:
            pieces = [p for p in cleaned.split(only_watertight=False) if len(p.faces) >= 4]
            if pieces:
                cleaned = trimesh.util.concatenate(pieces)
        if len(cleaned.faces) and solid(cleaned).num_tri():
            return cleaned
    return m


def prepare(m):
    candidate = unified(m.copy())
    if not candidate.is_watertight or candidate.volume <= 0:
        return None
    obj = solid(candidate)
    if not obj.num_tri():
        return None
    return obj.simplify(.007)


def clearance(src, distance):
    m = to_mesh(src)
    out = prepare(mesh(m.vertices + m.vertex_normals * distance, m.faces))
    return out if out is not None else src


def clean(m):
    """Check float32 coordinates, not just the higher-precision boolean result."""
    t = self_count(m)
    if not t:
        return m
    s = solid(unified(m.copy()))
    if s.num_tri():
        for tol in (.008, .016, .003, .022, .0001):
            other = to_mesh(s.simplify(tol))
            n = self_count(other)
            if n < t and abs(other.volume - m.volume) < .001 * abs(m.volume):
                m, t = other, n
            if not n:
                break
    return m


def prisms(obj, faces, radius):
    vertices = obj.vertices[obj.faces[np.unique(faces)]]
    eye = np.vstack((np.eye(3), -np.eye(3))) * radius
    return [md.Manifold.hull_points((t[:, None, :] + eye[None, :, :]).reshape(-1, 3))
            for t in vertices]


def assign(parts, raw, checks):
    todo = defaultdict(list)
    for _, group in checks[:3]:
        for (a, b), (i, j) in group.items():
            # Spare bones, tubes and the smaller of two muscles. Stable FMA
            # order breaks ties. Never project one subject onto another.
            if parts[b]["layer"] == "muscle" and raw[a].volume < raw[b].volume:
                a, b, i, j = b, a, j, i
            todo[a].append((b, j))
    return todo


def metrics(m):
    s = solid(m)
    components = s.decompose() if s.num_tri() else []
    if not components:
        pieces = m.split(only_watertight=False)
        return len(pieces), max([0.] + [x.volume for x in pieces]) / max(.000001, abs(m.volume))
    largest = max([0.] + [x.volume() for x in components])
    return len(components), largest / max(.000001, abs(m.volume))


def guard(raw, out, initial_self):
    if not out.is_watertight or not out.is_winding_consistent:
        return "非闭合或绕序不一致"
    if not .76 < out.volume / max(.000001, raw.volume) < 1.005:
        return "体积变化过大"
    if self_count(out) > initial_self:
        return "自交增加"
    old, main = metrics(raw)
    new, remaining = metrics(out)
    if old and new > old and remaining < main - .005:
        return "主要连通分量受损"
    return ""


def solve(parts, original, before):
    """Display only. A rejected operation always restores the pinned surface."""
    models = dict(original)
    initial = {k: self_count(m) for k, m in original.items() if parts[k]["layer"] == "muscle"}
    todo = assign(parts, original, before)
    active = set(todo) | {b for pairs in todo.values() for b, _ in pairs}
    prepared, cutters, rejected = {}, {}, {}
    for k in sorted(active):
        src = prepare(original[k])
        if src is not None:
            prepared[k] = src
            cutters[k] = clearance(src, .065)
    print("Prepared", len(prepared), "/", len(active), flush=True)
    for step in range(6):
        for k, neighbors in sorted(todo.items()):
            if k not in prepared:
                rejected[k] = "源网格无法构造可靠闭合体"
                continue
            if step == 0:
                src = prepared[k]
                tools = [cutters[b] for b, _ in neighbors if b in cutters]
            else:
                src = solid(models[k])
                tools = []
                for target, indices in neighbors:
                    if len(np.unique(indices)) <= 500:
                        tools += prisms(models[target], indices, .033 + .005*step)
            if not tools:
                continue
            result = md.Manifold.batch_boolean([src, *tools], md.OpType.Subtract)
            if not result.num_tri():
                rejected[k] = "空结果或无效拓扑"
                continue
            q = clean(to_mesh(result.simplify(.006 if not step else .002)))
            reason = guard(original[k], q, initial[k])
            if reason:
                rejected[k] = reason
            else:
                models[k] = q
                rejected.pop(k, None)
        current = scan(parts, models, include_tubes=False)
        print("Display", step + 1, sizes(current), "deferred", rejected, flush=True)
        todo = assign(parts, original, current)
        if not todo or all(k in rejected for k in todo):
            break
    return models, rejected

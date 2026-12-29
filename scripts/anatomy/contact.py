"""Evaluate teaching surfaces in the same coordinates and order as the viewer."""

import gzip
import itertools
import io
import json
import hashlib
import struct
from scipy.optimize import minimize
from scipy.sparse import diags
from scipy.spatial.transform import Rotation
from trimesh.ray.ray_pyembree import RayMeshIntersector
from igl.copyleft import cgal
import time
from pathlib import Path

import igl
import fcl
from scipy.spatial import cKDTree
from scipy.ndimage import gaussian_filter1d
from scipy.sparse import csr_matrix
import numpy as np
import trimesh

ROOT = Path(__file__).resolve().parents[2] / "content/anatomy/context"
P = {}
M = {}
for f in ("manifest", "leg", "limb", "skin"):
    record = json.loads((ROOT / (f + ".json")).read_text())
    for part in record["parts"]:
        P[part["id"]] = part
    for meta in record["models"].values() if f == "limb" else [record["model"]]:
        raw = gzip.decompress((ROOT / meta["file"]).read_bytes())
        scene = trimesh.load(io.BytesIO(raw), file_type="glb", process=False)
        for k in scene.graph.nodes_geometry:
            t, g = scene.graph[k]
            assert np.allclose(t, np.eye(4))
            if k == "UM41":
                continue
            obj = scene.geometry[g]
            M[k] = trimesh.Trimesh(obj.vertices * 1000, obj.faces, process=False)


def subset(*kinds):
    return [k for k in sorted(M) if P[k]["layer"] in kinds]


muscles = subset("muscle")
bones = subset("bone")
paths = subset("vessel", "nerve")
tendons = subset("tendon")


def pairs():
    return itertools.chain(
        itertools.combinations(muscles, 2), itertools.product(muscles, bones + paths)
    )


def tree(k):
    x = M[k]
    m = fcl.BVHModel()
    m.beginModel(len(x.faces), len(x.vertices))
    m.addSubModel(x.vertices, x.faces)
    m.endModel()
    return fcl.CollisionObject(m)


def detect(pairs):
    objects = {}
    for a, b in pairs:
        x, y = M[a], M[b]
        if np.any(x.bounds[1] < y.bounds[0]) or np.any(y.bounds[1] < x.bounds[0]):
            continue
        for k in (a, b):
            if k not in objects:
                objects[k] = tree(k)
        result = fcl.CollisionResult()
        if fcl.collide(
            objects[a],
            objects[b],
            fcl.CollisionRequest(num_max_contacts=100000, enable_contact=True),
            result,
        ):
            yield a, b, np.unique(np.array([(c.b1, c.b2) for c in result.contacts]), axis=0)


def listing(pairs):
    t = time.time()
    v = {a + " " + b: len(c) for a, b, c in detect(pairs)}
    print(round(time.time() - t, 2), len(v), sum(v.values()), flush=True)
    return v


sources = {k: m.vertices.copy() for k, m in M.items()}
normals = {k: m.vertex_normals.copy() for k, m in M.items()}


# Keep displacement coherent across the local one-ring. Do not smooth the source geometry.
def averaging(m):
    edges = m.edges_unique
    a = csr_matrix((np.ones(len(edges)), edges.T), shape=(len(m.vertices),) * 2)
    a = a + a.T
    return diags(1 / np.maximum(1, a.sum(axis=1).A1)) @ a


def length(p):
    return np.linalg.norm(p, axis=-1)


def unit(v):
    return v / np.maximum(length(v)[..., None], 1e-12)


av = {k: averaging(M[k]) for k in muscles + ["UM67", "UM14", "UM13"]}


def fit_interfaces():
    # Pull back the two mobile sheets independently, or just the muscle
    # where its neighbour is a fixed bone.
    move = muscles + ["UM67", "UM14", "UM13"]
    contact = list(itertools.combinations(muscles, 2)) + list(itertools.product(move, bones))
    for rnd in range(14):
        t = time.time()
        delta = {k: np.zeros(len(M[k].vertices)) for k in move}
        count = 0
        remaining = []
        for a, b, c in detect(contact):
            count += len(c)
            remaining.append((a, b, len(c)))
            for k, j, ids in ((a, b, c[:, 0]), (b, a, c[:, 1])):
                if k not in delta:
                    continue
                x = M[k]
                verts = np.unique(x.faces[ids])
                dist = 0.135 if j in bones else 0.09
                delta[k][verts] = np.maximum(delta[k][verts], dist * max(0.4, 1 - rnd * 0.12))
        print(
            "interfaces",
            rnd,
            round(time.time() - t, 1),
            len(remaining),
            count,
            sorted(remaining, key=lambda p: -p[-1])[:5],
            flush=True,
        )
        if not count:
            break
        for k in move:
            if not delta[k].any():
                continue
            d = delta[k]
            d = np.maximum(0.86 * d, av[k] @ d)
            d = np.maximum(0.9 * d, 0.62 * (av[k] @ d) + 0.38 * d)
            M[k].vertices -= np.round(d * 100)[:, None] * 0.01 * normals[k]
    print(remaining, flush=True)


def rings(k):
    offset = 0
    for r in P[k]["runs"]:
        end = offset + 12 * r["stations"]
        yield r, sources[k][offset:end].reshape(-1, 12, 3)
        offset = end
    assert offset == len(sources[k])


def cache(k):
    m = M[k]
    accel = igl.AABB()
    a = np.asarray(m.vertices)
    f = np.asarray(m.faces)
    accel.init(a, f)
    return (accel, a, f, np.asarray(m.face_normals), np.asarray(m.vertex_normals))


def project(index, p):
    accel, v, f, n, nv = index
    ds, i, q = accel.squared_distance(v, f, np.ascontiguousarray(p))
    # Resolve signs near shared edges using barycentric pseudo-normals.
    tri = f[i]
    weight = trimesh.triangles.points_to_barycentric(v[tri], q)
    normal = unit(np.sum(nv[tri] * weight[..., None], axis=1))
    delta = p - q
    dist = np.sqrt(ds)
    direction = np.where(np.sum(delta * normal, axis=1)[:, None] < 0, -1.0, 1.0)
    sign = dist * direction[:, 0]
    direction = np.where(dist[:, None] > 1.0e-6, unit(delta) * direction, normal)
    return sign, direction, q


def layout():
    rec = []
    offset = 0
    for k in paths:
        if M[k].bounds[1, 1] < -665:
            continue
        for meta, r in rings(k):
            rec.append((k, r, slice(offset, offset + len(r))))
            offset += len(r)
    return rec


def constraints():
    # Keep the five existing distal motor contacts fixed.
    return [k for k in muscles + bones + ["UM67", "UM13", "UM14"] if M[k].bounds[1, 1] > -660]


def smooth(rows, X, s):
    return np.concatenate(
        [gaussian_filter1d(X[section], s, axis=0, mode="nearest") for k, r, section in rows]
    )


def fit_routes():
    rows = layout()
    p0 = np.vstack([r.mean(1) for k, r, span in rows])
    p = p0.copy()
    v = np.concatenate([r for k, r, span in rows]) - p[:, None]
    radius = length(v).max(1)
    taper = np.clip((p[:, 1] + 665) / 26, 0, 1)
    taper = taper * taper * (3 - 2 * taper)
    klist = np.array([k for k, r, s in rows for i in range(len(r))])
    # Reduce the drawn radii in confined spaces. Do not measure diameters from teaching tubes.
    scale = np.select(
        [np.char.startswith(klist, "NR"), np.char.startswith(klist, "VE")], [0.79, 0.81], default=0.87
    )
    radius = radius * (1 + (scale - 1) * taper)
    # Coincident trunk/branch rings share one displacement.
    shared = np.array(list(cKDTree(p).query_pairs(0.01)))
    t = time.time()
    obs = {}
    for k in constraints() + subset("skin"):
        x = M[k]
        lo, hi = x.bounds
        mask = np.flatnonzero(((p0 >= lo - 23) & (p0 <= hi + 23)).all(axis=1) & (taper > 0))
        if len(mask):
            obs[k] = cache(k), mask
    print("init", round(time.time() - t, 2), len(obs), len(p), len(shared), flush=True)
    # nearest inter-muscular gap while retaining the course along the limb
    for i in range(49):
        total = np.zeros_like(p)
        count = np.zeros(len(p))
        peak = np.zeros(len(p))
        for k, (index, ids) in obs.items():
            if i >= 37 and k in muscles:
                continue
            dist, normal, _ = project(index, p[ids])
            if k.startswith("SK"):
                # Ignore panel seams
                y = p[ids, 1]
                m = M[k]
                ok = (y < m.bounds[1, 1] - 0.25) & (y > m.bounds[0, 1] + 0.25)
                dist = np.where(ok, -dist, 99)
                normal = -normal
            # Guard against a signed-distance artefact at isolated open edges.
            dist = np.where(dist < -16, 99, dist)
            if k in muscles and not M[k].is_watertight:
                dist = np.where(dist < -11, 99, dist)
            depth = radius[ids] + (0.32 if k in muscles else 0.45) - dist
            hit = depth > 0
            ii = ids[hit]
            strength = 1 if k in muscles else 3
            total[ii] += strength * normal[hit] * np.minimum(6, depth[hit, None])
            count[ii] += strength
            peak[ii] = np.maximum(peak[ii], depth[hit])
        # favour slow changes of direction and avoid isolated sharp bends
        d = total / np.maximum(count, 1)[:, None]
        d = smooth(rows, d, 1.0 if i < 14 else 0.54) if i < 41 else d
        change = (p - p0) * (0.994 if i < 37 else 1) + d * 0.78
        if i < 37:
            change = 0.72 * change + 0.28 * smooth(rows, change, 1.2 if i < 16 else 0.77)
        # Bound local strain. Joined branches receive a common offset.
        for unused in range(3):
            for a, b in shared:
                change[a] = change[b] = (change[a] + change[b]) * 0.5
            for k, r, s in rows:
                e = np.diff(change[s], axis=0)
                limit = 0.82 * length(np.diff(p0[s], axis=0))
                force = e * (0.48 * np.maximum(0, 1 - limit / np.maximum(0.001, length(e))))[:, None]
                change[s][:-1] += force
                change[s][1:] -= force
        change *= np.minimum(1, 16 / np.maximum(0.01, length(change)))[:, None]
        change *= np.where(taper > 0, taper if i < 20 else 1, 0)[:, None]
        if len(shared):
            for a, b in shared:
                change[a] = change[b] = (change[a] + change[b]) * 0.5
        p = p0 + change
        if i % 4 == 3:
            print(
                "relax",
                i,
                round(time.time() - t, 2),
                np.round(np.percentile(peak, [50, 75, 90, 99, 100]), 2),
                flush=True,
            )
    # Mount the fitted centres without reindexing.
    parts = {}
    for k, r, s in layout():
        x = p[s, None] + (r - p0[s, None]) * (1 + (scale[s] - 1) * taper[s])[:, None, None]
        parts.setdefault(k, []).append(x.reshape(-1, 3))
    for k, arr in parts.items():
        M[k].vertices = np.vstack(arr)


def centres():
    for k in paths:
        if M[k].bounds[1, 1] < -665:
            continue
        p = M[k].vertices.reshape(-1, 12, 3)
        yield k, p.mean(1), length(p - p.mean(1)[:, None]).max(1)


def cloud():
    pieces = list(centres())
    coords = np.vstack([x for k, x, r in pieces])
    labels = np.repeat([k for k, x, r in pieces], [len(x) for k, x, r in pieces])
    rad = np.concatenate([r for k, x, r in pieces])
    return coords, labels, rad


def channel(k, p, r):
    m = M[k]
    if k not in av:
        return
    lo, hi = m.bounds
    ids = ((p >= lo - r[:, None] - 1) & (p <= hi + r[:, None] + 1)).all(axis=1)
    if not ids.any():
        return
    p, r = p[ids], r[ids]
    d, n, q = project(cache(k), p)
    use = (r + 0.36 > d) & (d > -9.0)
    if not use.any():
        return
    p, r, d, n, q = [a[use] for a in (p, r, d, n, q)]
    v = np.asarray(m.vertices)
    # Reserve a rounded channel around the closest surface, without
    # cutting a tunnel through the interior of the muscle.
    radius = np.maximum(r + 2.2, np.sqrt(5 * np.maximum(0.01, r - d)))
    gaps = cKDTree(q).sparse_distance_matrix(
        cKDTree(v), radius.max() * 1.55, output_type="coo_matrix"
    )
    i, j = gaps.row, gaps.col
    x = v[j] - q[i]
    along = np.sum(x * n[i], axis=1)
    across = length(x - along[:, None] * n[i])
    facing = (normals[k][j] * n[i]).sum(axis=1)
    w = np.clip(1 - (across / (radius[i] * 1.33)) ** 2, 0, 1) ** 2
    depth = (r[i] + 0.46 - d[i] + np.clip(along, -1, 1)) * w
    depth = np.where((facing > 0.05) & (along > -radius[i] * 0.65), np.clip(depth, 0, 6.4), 0)
    # Apply the largest local constraint; low-pass the displacement only.
    shift = np.zeros_like(v)
    order = np.argsort(depth)
    shift[j[order]] = -n[i[order]] * depth[order, None]
    for _ in range(3):
        avg = av[k] @ shift
        rate = np.where(length(avg) > length(shift), 0.71, 0.13)[:, None]
        shift += (avg - shift) * rate
    # Limit strain near thin and folded sheets.
    m.vertices += safe(k, shift)


def safe(k, shift):
    m = M[k]
    v = m.vertices
    f = m.faces
    ref = sources[k][f]
    n = np.cross(ref[:, 1] - ref[:, 0], ref[:, 2] - ref[:, 0])
    area = (n * n).sum(1)
    for _ in range(18):
        x = (v + shift)[f]
        z = np.cross(x[:, 1] - x[:, 0], x[:, 2] - x[:, 0])
        bad = (z * n).sum(1) < area * 0.11
        if not bad.any():
            break
        nodes = np.unique(f[bad])
        shift[nodes] *= 0.65
    return shift


def anchor_patella():
    # UM13 has a 0.65 mm gap at the tibial tuberosity.
    m = M["UM13"]
    d, n, q = project(cache("UM2"), m.vertices)
    shift = -n * np.maximum(0, 1.12 - d[:, None] * 0.25) * np.clip((2.5 - d[:, None]) / 1.2, 0, 1)
    off = np.minimum(length(shift), np.maximum(d - 0.03, 0))
    m.vertices += safe("UM13", -n * off[:, None])


def tighten():
    for step in range(15):
        pool = list(itertools.combinations(muscles, 2)) + list(
            itertools.product(muscles + ["UM13", "UM67", "UM14"], bones)
        )
        batch = list(detect(pool))
        print("tight", step, [(a, b, len(c)) for a, b, c in batch][:7], flush=True)
        if not batch:
            break
        for a, b, c in batch:
            for k, w, idx in ((a, b, c[:, 0]), (b, a, c[:, 1])):
                if k in bones:
                    continue
                m = M[k]
                j = np.unique(m.faces[idx])
                shift = np.zeros_like(m.vertices)
                if w in bones:
                    d, n, q = project(cache(w), m.vertices[j])
                    shift[j] = n * np.maximum(0.028, 0.05 - d)[:, None]
                else:
                    shift[j] = -0.083 * normals[k][j]
                for _ in range(3):
                    mid = av[k] @ shift
                    shift += (mid - shift) * np.where(length(mid) > length(shift), 0.74, 0.18)[
                        :, None
                    ]
                m.vertices += safe(k, shift)


def resolve(rounds=17):
    initial = list(itertools.product(muscles, [k for k in paths if M[k].bounds[1, 1] > -665]))
    pool = initial
    for it in range(rounds):
        batch = list(detect(pool))
        if not batch:
            return
        pool = [(a, b) for a, b, c in batch]
        print(
            "pressure",
            it,
            len(batch),
            sum(len(c) for a, b, c in batch),
            [a + " " + b + ":" + str(len(c)) for a, b, c in batch][:5],
            flush=True,
        )
        for k in sorted(set(a for a, b, t in batch)):
            m = M[k]
            shift = np.zeros_like(m.vertices)
            for a, b, t in batch:
                if a != k:
                    continue
                ids = np.unique(m.faces[t[:, 0]])
                # relax the active patch towards the interior of the muscle
                n = normals[k][ids]
                direction = unit(0.4 * n + 0.6 * m.vertex_normals[ids])
                shift[ids] -= 0.39 * direction
            # distribute contact at creases without flipping the triangles.
            for _ in range(4):
                mid = av[k] @ shift
                shift += (mid - shift) * np.where(length(mid) > length(shift), 0.63, 0.25)[:, None]
            # Project area constraints, propagating pressure to neighbours.
            f = m.faces
            x = m.vertices
            v = sources[k][f]
            n = np.cross(v[:, 1] - v[:, 0], v[:, 2] - v[:, 0])
            a0 = length(n)
            n = unit(n)
            for _ in range(90):
                p = (x + shift)[f]
                s = np.cross(p[:, 1] - p[:, 0], p[:, 2] - p[:, 0])
                area = (s * n).sum(1)
                ids = np.flatnonzero(area < a0 * 0.12)
                if not len(ids):
                    break
                p = p[ids]
                grad = np.cross(p[:, [1, 2, 0]] - p[:, [2, 0, 1]], n[ids, None])
                mag = (a0[ids] * 0.134 - area[ids]) / np.maximum(0.0001, (grad**2).sum((1, 2)))
                np.add.at(shift, f[ids], grad * mag[:, None, None] * 0.64)
            m.vertices += safe(k, shift)


def self_pairs(k, x):
    return cgal.remesh_self_intersections(x, M[k].faces, detect_only=True)[2]


def unroll():
    for k in muscles:
        m = M[k]
        before = self_pairs(k, sources[k])
        bad = self_pairs(k, m.vertices)
        if len(bad) <= len(before):
            continue
        print("relax self contacts", k, len(bad), flush=True)
        offset = m.vertices.copy() - sources[k]
        alpha = np.ones(len(offset))
        for _ in range(40):
            if not len(bad):
                break
            section = np.unique(m.faces[bad])
            alpha[section] -= 0.054
            alpha = np.maximum(0, alpha)
            for j in range(6):
                alpha = np.minimum(alpha, av[k] @ alpha)
            m.vertices = sources[k] + offset * alpha[:, None]
            bad = self_pairs(k, m.vertices)
        print("residual", len(bad), alpha.min(), flush=True)


def bind():
    # Named endpoints from the control pins in limb_paths.py. No nearest-bone guessing.
    digits = range(2, 6)
    m = {
        "TA": ["UM38", "MT1"],
        "TP": ["UM36"],
        "PL": ["MT1"],
        "PB": ["MT5"],
        "FT": ["MT5"],
        "EH": ["PH13"],
        "FH": ["PH13"],
        "ED": [None] + [f"PH{i}{j}" for i in digits for j in [2, 3, 3]],
        "FD": [None] + [f"PH{i}3" for i in digits],
        "FB": [k for i in digits for k in [None, f"PH{i}2", f"PH{i}2"]],
        "HB": ["PH11"],
        "HF": ["SE1", "SE2"],
        "AH": ["PH11"],
        "AM": ["PH51"],
        "BF": ["UM3"] * 2,
        "SM": ["UM2"],
        "PO": ["UM1"],
        "SA": ["UM2"],
        "GR": ["UM2"],
        "ST": ["UM2"],
        "TC": ["UM38"],
    }
    for key, ends in m.items():
        k = "TN" + key
        offset = 0
        for i, ((meta, r), b) in enumerate(zip(rings(k), ends, strict=True)):
            stop = offset + len(r) * 12
            if b:
                yield k, i, b, np.arange(offset, stop).reshape(-1, 12)
            offset = stop


def faces_crossing(tri, other):
    a = fcl.BVHModel()
    a.beginModel(len(tri), 3 * len(tri))
    a.addSubModel(tri.reshape(-1, 3), np.arange(tri.size // 3).reshape(-1, 3))
    a.endModel()
    return fcl.collide(fcl.CollisionObject(a), other, fcl.CollisionRequest(), fcl.CollisionResult())


def land():
    sites = []
    trees = {}
    for k, i, b, idx in bind():
        m = M[k]
        if b not in trees:
            trees[b] = cache(b), tree(b)
        index, other = trees[b]
        r = m.vertices[idx]
        rim, prior = r[-1], r[-2]
        d0 = project(index, rim)[0]
        centre = rim.mean(0)
        _, axis, pin = project(index, centre[None])
        axis = axis[0]
        normal = unit(np.cross(rim[1] - rim[0], rim[3] - rim[0]))
        if normal @ (centre - prior.mean(0)) < 0:
            normal = -normal
        rot = Rotation.align_vectors(-axis, normal)[0]
        faces = m.faces
        select = (faces.min(1) >= idx[-2, 0]) & (faces.max(1) <= idx[-1, -1])
        f = faces[select] - idx[-2, 0]

        # Move the terminal rim over its designated footprint. Always
        # approach from the free side. Test the cap as well as its edge.
        def tri(end):
            return np.vstack([prior, end])[f]

        def area(t):
            return np.cross(t[:, 1] - t[:, 0], t[:, 2] - t[:, 0])

        source = area(tri(rim))
        for t in (1, 0.86, 0.65, 0.44, 0.23, 0):
            turn = Rotation.from_rotvec(rot.as_rotvec() * t)
            proposed = pin[0] + turn.apply(rim - centre)
            if t > 0.95:
                for _ in range(2):
                    dist, dirn, q = project(index, proposed)
                    proposed -= axis * (dist / np.maximum(0.52, dirn @ axis))[:, None]
            # Bracket first contact with the entire bone, retaining a tiny
            # positive numerical clearance after conversion to float32.
            left, right = -0.04, 1.8
            if not faces_crossing(tri(proposed + axis * left), other):
                continue
            if faces_crossing(tri(proposed + axis * right), other):
                continue
            for _ in range(14):
                mid = (left + right) * 0.5
                if faces_crossing(tri(proposed + axis * mid), other):
                    left = mid
                else:
                    right = mid
            goal = proposed + axis * (right + 0.002)
            if (np.sum(area(tri(goal)) * source, axis=1) > length(source) ** 2 * 0.04).all():
                break
        else:
            raise ValueError((k, i, b, "no valid attachment"))
        m.vertices[idx[-1]] = goal
        d = project(index, goal)[0]
        sites.append([k, i, b, float(d0.min()), float(d.min()), float(d.max()), t])
    return sites


def taper_roots():
    # Two intramuscular rings precede the surface ring in limb.with_root.
    # Keep all centre lines, the pinned ring and the distal footprints.
    # Shorten the abrupt radius jump in the inset and spread the change in
    # cross section over five stations through the aponeurotic shoulder.
    for k in tendons:
        if not k.startswith("TN"):
            continue
        off = 0
        for run, r in rings(k):
            stop = off + len(r) * 12
            if run.get("muscle"):
                root = M[k].vertices[off:stop].reshape(-1, 12, 3)
                assert run["contactRing"] == 2
                scale = np.array([1.0, 0.73, 0.91, 0.947, 0.98])
                centre = root[:5].mean(1)
                root[:5] = centre[:, None] + (root[:5] - centre[:, None]) * scale[:, None, None]
            off = stop


def buff():
    # Margin for 5 micron quantisation at two initially flush interfaces.
    for k, l in [("UM46", "UM55"), ("UM51", "UM56")]:
        a = M[k]
        b = M[l]
        for i, j in [(k, l), (l, k)]:
            m = M[i]
            d, n, q = project(cache(j), m.vertices)
            offset = np.clip(0.018 - np.abs(d), 0, 0.016)
            offset = np.maximum(offset, av[i] @ offset)
            m.vertices -= np.round(offset * 200)[:, None] * 0.005 * normals[i]


turns = {
    "NRSC": (14, 49),
    "NRSU": (0, 17),
    "VESS": (90, 112),
    "NRTI": (36, 69),
    "NRDF": (0, 15),
    "ARCF": (30, 57),
}


def rotate():
    for k, (first, last) in turns.items():
        m = M[k]
        rings0 = m.vertices.reshape(-1, 12, 3)
        row = rings0[first:last]
        c = row.mean(1)
        v = row - c[:, None]
        normal = unit(np.cross(v[:, 0], v[:, 3]))
        tangent = unit(np.gradient(c, axis=0))
        w = np.clip(np.arange(len(c))[::-1] / 3, 0, 1)
        if first and k != "ARCF":
            w *= np.clip(np.arange(len(c)) / 3, 0, 1)
        side = unit(v[0, 0] - tangent[0] * (v[0, 0] @ tangent[0]))
        new = []
        for j, t in enumerate(tangent):
            side = unit(side - t * (side @ t))
            start = unit(v[j, 0])
            end = np.cross(normal[j], start)
            rot = np.stack((side, np.cross(t, side), t), axis=1) @ np.stack((start, end, normal[j]))
            new.append(rot)
        # Distribute residual twist, keeping the downstream opening aligned.
        twist = Rotation.from_matrix(new[-1]).as_rotvec() @ normal[-1]
        r = Rotation.from_rotvec(
            -twist * np.linspace(0, 1, len(c))[:, None] * tangent
        ) * Rotation.from_matrix(new)
        rots = Rotation.from_rotvec(r.as_rotvec() * w[:, None]).as_matrix()
        row[:] = c[:, None] + np.einsum("ijk,ilk->ilj", rots, v)


def bake():
    # Cosine-weighted hemisphere in local coordinates. Darken only short
    # occlusions. Exclude teaching skin and vessels that can be hidden.
    group = bones + muscles + tendons + ["UM13"]
    merged = trimesh.util.concatenate([M[k] for k in group])
    ray = RayMeshIntersector(merged)
    result = {}
    for k in group:
        m = M[k]
        n = m.vertex_normals
        p = m.vertices + 0.065 * n
        tangent = unit(np.cross(n, np.where((abs(n[:, 1]) > 0.75)[:, None], [1, 0, 0], [0, 1, 0])))
        side = np.cross(n, tangent)
        occ = np.zeros(len(n))
        for i in range(12):
            u = (i + 0.5) / 12
            theta = 2.399963229728653 * i
            d = np.sqrt(1 - u) * n + np.sqrt(u) * (tangent * np.cos(theta) + side * np.sin(theta))
            f, ix, q = ray.intersects_id(p, d, multiple_hits=False, return_locations=True)
            occ[ix] += np.clip(1 - length(q - p[ix]) / 12, 0, 1) / 12
        if k in av:
            occ = 0.43 * occ + 0.57 * (av[k] @ occ)
        result[k] = np.rint(occ * 7).astype("u1")
    return result


def pack(ao, step=0.005):
    parts = {}
    data = bytearray()
    for k in sorted(M):
        v = sources[k]
        diff = M[k].vertices - v
        entry = {"count": len(v)}
        if np.any(abs(diff) > 1.0e-6):
            turned = k in ("NRSC", "NRSU", "VESS", "NRTI", "NRDF", "ARCF")
            ring = k in paths and not turned
            precision = 0.00025 if k.startswith("TN") else 0.002 if turned else step
            if ring:
                orig = v.reshape(-1, 12, 3)
                cur = M[k].vertices.reshape(-1, 12, 3)
                center = orig.mean(1)
                dp = cur.mean(1) - center
                scale = length(cur - cur.mean(1)[:, None]).max(1) / length(
                    orig - center[:, None]
                ).max(1)
                diff = np.c_[dp, scale]
                entry["ring"] = True
                precision = 0.001
            q = np.rint(diff / precision)
            assert np.max(abs(q)) < 32767, (k, q.max(), q.min())
            q = q.astype("<i2")
            code = ((q << 1) ^ (q >> 15)).astype("<u2").ravel()
            entry.update(offset=len(data), step=precision)
            data.extend((code & 255).astype("u1").tobytes())
            data.extend((code >> 8).astype("u1").tobytes())
            raw = q.astype(float) * precision
            if ring:
                restored = orig + raw[:, None, :3] + (raw[:, None, 3:] - 1) * (orig - center[:, None])
                out = restored.reshape(-1, 3)
            else:
                out = v + raw
            M[k].vertices = (out * 0.001).astype("<f4").astype(float) * 1000
        if k in ao:
            entry["ao"] = len(data)
            data.extend(ao[k].tobytes())
        if len(entry) > 1:
            parts[k] = entry
    hashes = {
        k: hashlib.sha256(gzip.decompress((ROOT / (k + ".glb.gz")).read_bytes())).hexdigest()
        for k in ("context", "leg", "routes", "support", "skin")
    }
    header = json.dumps(
        {"format": 1, "review": "pending", "sources": hashes, "parts": parts}, separators=(",", ":")
    ).encode()
    return gzip.compress(struct.pack("<I", len(header)) + header + data, compresslevel=9, mtime=0)


def bundle():
    near = [k for k in paths if M[k].bounds[1, 1] > -665]
    segments = []
    keys = []
    indices = {}
    m = 0
    for k in near:
        start = m
        for r, v in rings(k):
            segments.append(np.arange(m, m + len(v)))
            m += len(v)
            keys.extend([k] * len(v))
        indices[k] = np.arange(start, m)
    rings0 = np.concatenate([M[k].vertices for k in near]).reshape(-1, 12, 3)
    p0 = rings0.mean(1)
    off = rings0 - p0[:, None]
    r0 = length(off).max(1)
    refs = np.c_[p0, r0]
    ids = np.concatenate([j[:-1] for j in segments])
    a = np.repeat(ids, 5)
    t = np.tile(np.arange(5) / 5, len(ids))[:, None]
    w = 1.0 - t

    def interp(x):
        return x[a] * w + x[a + 1] * t

    def back(g):
        out = np.zeros_like(refs)
        np.add.at(out, a, g * w)
        np.add.at(out, a + 1, g * t)
        return out

    p = interp(refs)
    i, j = cKDTree(p[:, :3]).query_pairs(9.0, output_type="ndarray").T
    # Avoid crowding independent tubes but keep branch points.
    group = np.array([k[:2] for k in keys])[a]
    ok = (group[i] != group[j]) & (p[i, 1] > -655) & (p[j, 1] > -655)
    i = i[ok]
    j = j[ok]
    close = p[i, 3] + p[j, 3] + 2.8 > length(p[i, :3] - p[j, :3])
    i = i[close]
    j = j[close]
    print("bundle", len(i), len(a), len(p0), flush=True)
    active = np.zeros(m, bool)
    active[a[i]] = True
    active[a[j]] = True
    for z in range(2):
        active[ids] |= active[ids + 1]
        active[ids + 1] |= active[ids]
    # Keep proximal sural origin and short saphenous inlet on their
    # registered parent trunks. The original layer has finite radii.
    links = [(indices["NRSU"][0], indices["NRTI"][28]), (indices["VESS"][-1], indices["VEPV"][31])]
    for u, v in links:
        active[u] = True
    bend = np.concatenate([j[1:-1] for j in segments])
    locked = set(np.concatenate([j[[0, -1]] for j in segments])) - {l[0] for l in links}
    active[list(locked)] = False
    samples = active[a] | active[a + 1]
    terms = []
    for k in constraints() + subset("skin"):
        lo, hi = M[k].bounds
        q = np.flatnonzero(samples & ((p[:, :3] >= lo - 9) & (p[:, :3] <= hi + 9)).all(1))
        if not len(q):
            continue
        d, n, _ = project(cache(k), p[q, :3])
        if k.startswith("SK"):
            d = -d
            n = -n
        pick = (d > -1) & (d < p[q, 3] + 5.0)
        if pick.any():
            terms.append((q[pick], n[pick], np.maximum(0, d[pick] - p[q[pick], 3] - 0.14)))
    ix, n, slack = [np.concatenate(col) for col in zip(*terms)]
    print(len(ix), len(i), flush=True)

    def loss(x):
        delta = np.zeros_like(refs)
        delta[active] = x.reshape(-1, 4)
        q = interp(delta)
        pos = p + q
        diff = pos[i, :3] - pos[j, :3]
        dist = length(diff)
        bad = np.maximum(0.0, pos[i, 3] + pos[j, 3] + 0.09 - dist)
        obj = 0.5 * bad @ bad
        g = np.zeros_like(pos)
        D = unit(diff) * bad[:, None]
        np.add.at(g[:, :3], i, -D)
        np.add.at(g[:, :3], j, D)
        np.add.at(g[:, 3], i, bad)
        np.add.at(g[:, 3], j, bad)
        depth = np.maximum(0, q[ix, 3] - (q[ix, :3] * n).sum(1) - slack)
        obj += 95 * (depth @ depth)
        np.add.at(g, ix, np.c_[-n * depth[:, None], depth] * 190)
        grad = back(g)
        b = delta[bend - 1] + delta[bend + 1] - 2 * delta[bend]
        obj += 1.2 * (b * b).sum()
        grad[bend - 1] += 2.4 * b
        grad[bend + 1] += 2.4 * b
        grad[bend] -= 4.8 * b
        weight = np.array([0.18, 0.18, 0.18, 1.05])
        obj += (delta**2 * weight).sum()
        grad += 2 * delta * weight
        for u, v in links:
            e = refs[u, :3] + delta[u, :3] - refs[v, :3] - delta[v, :3]
            sep = length(e) - 0.68 * (r0[u] + delta[u, 3] + r0[v] + delta[v, 3])
            obj += 350 * sep**2
            grad[u, :3] += 700 * sep * unit(e)
            grad[v, :3] -= 700 * sep * unit(e)
            grad[[u, v], 3] -= 700 * sep * 0.68
        return obj, grad[active].ravel()

    bounds = [
        (-0.38 * r0[i], 0.0) if k == 3 else (-5.0, 5.0) if i in [u for u, v in links] else (-2.2, 2.2)
        for i in np.flatnonzero(active)
        for k in range(4)
    ]
    res = minimize(
        loss,
        np.zeros(len(bounds)),
        method="L-BFGS-B",
        jac=True,
        bounds=bounds,
        options=dict(maxiter=85),
    )
    print(res.fun, res.nit, flush=True)
    change = np.zeros_like(refs)
    change[active] = res.x.reshape(-1, 4)
    # Preserve swept frames, allowing smaller calibre at tight passes.
    adjusted = rings0 + change[:, None, :3] + (change[:, 3] / r0)[:, None, None] * off
    # Preserve two tight passes next to tibialis anterior and the origin
    # of the descending genicular artery rather than pulling the branch away.
    for key, span in [("ARAT", slice(54, 61)), ("ARFA", slice(73, 76))]:
        pin = indices[key][span]
        adjusted[pin] = rings0[pin]
    for k in near:
        M[k].vertices = adjusted[indices[k]].reshape(-1, 3)


def apply_guides():
    # Measured from the trial display surfaces, not anatomical measurements.
    # Each station carries a centre offset (mm) and a radius multiplier.
    guides = json.loads(Path(__file__).with_name("contact-guides.json").read_text())
    for k, rows in guides.items():
        s = M[k].vertices.reshape(-1, 12, 3)
        for i, x, y, z, scale in rows:
            center = s[i].mean(0)
            s[i] = center + np.array([x, y, z]) + (s[i] - center) * scale


def author():
    fit_interfaces()
    fit_routes()
    p, _, r = cloud()
    mask = p[:, 1] > -665
    for k in muscles:
        for _ in range(3):
            channel(k, p[mask], r[mask])
    anchor_patella()
    tighten()
    resolve(2)
    tighten()
    unroll()
    tighten()
    land()
    buff()
    taper_roots()
    apply_guides()
    rotate()
    resolve(3)
    bundle()
    return pack(bake())


if __name__ == "__main__":
    out = author()
    print("Fitted bytes", len(out))
    expected = {
        ("UM62", "NRBX"),
        ("UM63", "NRAH"),
        ("UM64", "NRMB"),
        ("UM65", "NRFB"),
        ("UM66", "NRQP"),
    }
    actual = {(a, b) for a, b, _ in detect(pairs())}
    assert actual == expected, actual.symmetric_difference(expected)
    assert not list(detect(itertools.product(tendons + ["UM13"] + paths, bones)))
    assert not list(detect(itertools.product(subset("skin"), muscles + paths)))
    (ROOT / "contact.bin.gz").write_bytes(out)

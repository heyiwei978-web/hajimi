"""Conservative retreat of overlapping, similarly oriented muscle surfaces.

A partial reduction remains a contact. Preserve the entire mesh connectivity,
every non-target triangle contact, close bone surfaces and damaged pieces.
The aggregate Boolean volume is a screening estimate if either input has
source self-intersections. No reference or clinical geometry is inferred.
"""
from dataclasses import dataclass

import igl
import numpy as np
from igl.copyleft import cgal
from scipy.spatial import cKDTree

from atlas_component_cut import screen, source_measure
from atlas_geometry import mesh
from atlas_relax import Sheet, self_count, solid, stored
from atlas_segments import components
from atlas_tubes import contacts


@dataclass(frozen=True)
class Retreat:
    subject: str
    peer: str
    expected: int
    probes: tuple
    radius: float
    width: float
    step: float


def ramp(vertices, fixed, start, width):
    if not len(fixed):
        return np.ones(len(vertices))
    d = cKDTree(fixed).query(vertices, distance_upper_bound=start + width)[0]
    t = np.clip((d - start) / width, 0., 1.)
    return t*t*(3.-2.*t)


def lock_bone(base, other, fixed):
    lo, hi = other.bounds
    ids = np.flatnonzero(((base.vertices >= lo-.35) & (base.vertices <= hi+.35)).all(1))
    if len(ids):
        d, _, _ = igl.point_mesh_squared_distance(base.vertices[ids], other.vertices, other.faces)
        fixed[ids[d <= .35**2]] = True


def controls(rule, parts, scene, base, original):
    shells, baseline = {}, {}
    fixed = np.zeros(len(base.vertices), dtype=bool)
    lo, hi = base.bounds
    for key, other in scene.items():
        if key in (rule.subject, rule.peer):
            continue
        u, v = other.bounds
        if (u > hi+.4).any() or (v < lo-.4).any():
            continue
        shell = Sheet(other)
        before = contacts(original, shell)
        if before:
            indices = np.fromiter((i for i, _ in before), dtype=int)
            fixed[base.faces[indices].ravel()] = True
        if parts[key]["layer"] == "bone":
            lock_bone(base, other, fixed)
        shells[key] = shell
        baseline[key] = before
    # Freeze complete suspect fragments, including duplicate coincident vertices.
    small = [p.vertices for p in components(base) if p.volume < 10. or self_count(p)]
    if small:
        fixed |= cKDTree(np.vstack(small)).query(base.vertices, distance_upper_bound=1.e-5)[0] < 1.e-5
    return shells, baseline, fixed


def displacement(m, peer, rule, fixed):
    v = np.array(m.vertices)
    d, ix, _ = igl.point_mesh_squared_distance(v, peer.vertices, peer.faces)
    normals = peer.face_normals[ix]
    ok = (d < rule.radius**2) & ((m.vertex_normals*normals).sum(1) > .6)
    if not ok.any():
        raise ValueError("No aligned contact")
    strength = np.clip(1.-np.sqrt(d[ok])/rule.radius, 0., 1.)
    kernel = cKDTree(v[ok]).sparse_distance_matrix(cKDTree(v), 2.65*rule.width, output_type="coo_matrix").T
    x = kernel.data/rule.width
    kernel.data = np.exp(-.5*x*x)*(1.-x/2.65)**2
    kernel = kernel.tocsr()
    field = kernel @ (normals[ok]*strength[:, None]) / (kernel @ np.ones(len(strength))+.15)[:, None]
    moves = -rule.step*field*ramp(v, v[fixed], .04, .87)[:, None]
    runs = moves[m.faces]
    signs = np.einsum("ijk,ik->ij", runs, m.face_normals)
    frozen = np.unique(m.faces[signs > -.03*np.linalg.norm(runs, axis=2)])
    return moves*ramp(v, v[frozen], .02, .35)[:, None]


def self_pairs(m):
    hits = cgal.remesh_self_intersections(m.vertices, m.faces, detect_only=True)[2]
    return {tuple(sorted(map(int, pair))) for pair in hits}


def damp(m, moves, original):
    # Bound the changes of individual edges and oriented area vectors *after*
    # float32 export, so small triangles cannot fold in the saved result.
    old, f = np.asarray(m.vertices), m.faces
    left = np.ones(len(old))
    edges = np.asarray(m.edges_unique)
    i, j = edges.T
    lengths = np.linalg.norm(old[i]-old[j], axis=1)
    def oriented(v):
        tri = v[f]
        return np.cross(tri[:, 1]-tri[:, 0], tri[:, 2]-tri[:, 0])
    before = oriented(old)
    areas = np.maximum(1.e-12, np.linalg.norm(before, axis=1))
    radius = .25
    for step in range(30):
        v = stored(old + left[:, None]*moves)
        diff = v-old
        faces = np.linalg.norm(oriented(v)-before, axis=1) > .24*areas+1.e-12
        stretch = np.linalg.norm(diff[i]-diff[j], axis=1) > .14*lengths+1.e-10
        bad = np.unique(np.r_[f[faces].ravel(), edges[stretch].ravel()])
        if not len(bad):
            q = mesh(v, f)
            changed = original ^ self_pairs(q)
            if not changed:
                return q
            bad = np.unique(f[np.array(sorted(changed))].ravel())
        left = np.minimum(ramp(old, old[bad], radius*.1, radius*2.9), left)
        if step > 8:
            left[cKDTree(old[bad]).query(old, distance_upper_bound=radius)[0] < radius] = 0.
            radius *= 1.2
    raise ValueError("Could not preserve local mesh")


def preserve(m, forces, shells, baseline, self_hits):
    locked = set()
    for _ in range(9):
        scale = ramp(m.vertices, m.vertices[sorted(locked)], .03, .98) if locked else np.ones(len(forces))
        q = damp(m, forces*scale[:, None], self_hits)
        changed = Sheet(q)
        extra = set()
        for key, shell in shells.items():
            delta = contacts(changed, shell) ^ baseline[key]
            if delta:
                ids = np.fromiter((i for i, _ in delta), dtype=int)
                extra.update(m.faces[ids].ravel().tolist())
        if not extra:
            return q
        if not extra-locked:
            break
        locked.update(extra)
    raise ValueError("Different non-target triangle contacts")


def retreat(rule, parts, raw, scene):
    k, j = rule.subject, rule.peer
    base, peer = scene[k], scene[j]
    if (k == j or rule.expected < 2 or k.startswith("BP3-") != j.startswith("BP3-")
            or any(parts[h]["layer"] != "muscle" for h in (k, j))
            or any(not m.is_volume for m in (base, peer))
            or not np.array_equal(base.vertices, stored(base.vertices))
            or len(set(rule.probes)) != len(rule.probes)
            or any(parts[h]["layer"] not in {"nerve", "vessel"} for h in rule.probes)
            or not .005 <= rule.radius <= .2 or not .25 <= rule.width <= 1.25
            or not .001 <= rule.step <= .1):
        raise ValueError("Unsupported local retreat")
    estimate = source_measure(raw[k])
    source, ref = Sheet(base), Sheet(peer)
    if len(contacts(source, ref)) != rule.expected:
        raise ValueError("Changed starting contact")
    shells, before, fixed = controls(rule, parts, scene, base, source)
    tube_keys = {h for h, pairs in before.items() if pairs and parts[h]["layer"] in {"nerve", "vessel"}}
    if not tube_keys.issubset(rule.probes):
        raise ValueError("Incomplete vessel or nerve checks")
    self_hits = self_pairs(base)
    moves = displacement(base, peer, rule, fixed)
    q = preserve(base, moves, shells, before, self_hits)
    shift = np.linalg.norm(q.vertices-base.vertices, axis=1)
    hits = len(contacts(Sheet(q), ref))
    if (not q.is_volume or not np.array_equal(q.faces, base.faces) or np.any(shift[fixed])
            or not 0 < shift.max() <= rule.step+.0002 or not .90 <= q.volume/raw[k].volume <= 1.
            or not .90 <= q.volume/estimate["estimateMm3"] <= 1.
            or not .995 <= q.volume/base.volume < 1. or not 0 < hits < rule.expected
            or any(not np.array_equal(q.triangles[i], base.triangles[i]) for pair in self_hits for i in pair)):
        raise ValueError("Unverified partial contact reduction")
    a, b, ref_body = solid(base), solid(q), solid(peer)
    if not all(x.num_tri() for x in (a, b, ref_body)):
        raise ValueError("Invalid overlap inputs")
    added = float((b-a).volume())
    old, new = (float((body ^ ref_body).volume()) for body in (a, b))
    if not (0. < new < old and -.0001 <= added <= .001):
        raise ValueError("No volume reduction or excess outside source")
    probes = {h: screen(base, q, scene[h]) for h in rule.probes}
    return q, dict(peer=j, residual=True, affectedVertices=int((shift > 0).sum()),
                   fixedVertices=int(fixed.sum()), maxShiftMm=round(float(shift.max()), 6),
                   contacts=[rule.expected, hits], estimateMm3=[round(old, 6), round(new, 6)],
                   outsideMm3=round(added, 8), selfIntersections=[len(self_hits), self_count(peer)],
                   tested=len(shells), preserved={t: len(v) for t, v in before.items() if v},
                   tubes=probes, sourceMeasure=estimate)

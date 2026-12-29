"""Build reviewable right-leg teaching geometry, separately from the UM archive.

python scripts/anatomy/limb.py /path/to/official/20110915
The UM inputs are the two audited surfaces in content/anatomy/context.
The atlas is a private visual reference only and is never read by this script.
"""
import csv
import gzip
import hashlib
import io
import json
import sys
import zipfile
from pathlib import Path

import numpy as np
import trimesh
from scipy.spatial import cKDTree
from scipy.interpolate import CubicSpline
from scipy.ndimage import gaussian_filter1d
from trimesh.ray.ray_pyembree import RayMeshIntersector
from convert import HERE, check, encode_glb, sha

ROOT = HERE.parents[1] / 'content' / 'anatomy'
OUT = ROOT / 'context'
BP = 'BodyParts3D_3.0_obj_95'
BP_URL = 'https://dbarchive.biosciencedbc.jp/data/bodyparts3d/20110915/'
NOTICE = ('BodyParts3D, Copyright© The Database Center for Life Science, licensed under CC BY 4.0. '
          + BP_URL + 'README_e.html. Right phalanges and sesamoids adapted as teaching templates. '
          'Independent of the original right lower limb scan. ')
FMA = [[43253, 32650], [32634, 32642, 32652], [32636, 32644, 32654],
       [32638, 32646, 32656], [32640, 230986, 32658]]
BONES = [1, 2, 3, 4, 33, 34, 35, 36, 37, 38, 39, 40]
TOES = ['拇趾', '第2趾', '第3趾', '第4趾', '第5趾']


def unit(v):
    return v / np.linalg.norm(v, axis=-1, keepdims=True)


# Orthonormal construction frame. Use the oblique metatarsal row, not the
# scanner axes, to distinguish dorsal from plantar when routing the tendons.
A = np.array([[1, 0, 0], [0, -.7234, .6904], [0, .6904, .7234]])
A[1:] = unit(A[1:])
U = unit(np.array([.76, 0, .65]))
W = unit(np.cross(U, [-.015, 1, -.27]))
D = unit(np.cross(W, U))
B = np.stack([U, D, W]) @ A
C = np.array([-60, -775, -22])


def ft(p):
    return (p-C) @ B.T


def world(p):
    return np.asarray(p) @ B + C


def transformed(p, f):
    return trimesh.Trimesh(p, f, process=False)


def surface(m, p):
    # Nearest point on a triangle, not a nearest-vertex attachment.
    near, _, _ = trimesh.proximity.closest_point_naive(m, np.atleast_2d(p))
    return near[0]


def source():
    result = {}
    for name in ['manifest', 'leg']:
        info = json.loads((OUT / (name+'.json')).read_text('utf8'))
        data = gzip.decompress((OUT / info['model']['file']).read_bytes())
        check(sha(data) == info['model']['glbSha256'], name)
        scene = trimesh.load(io.BytesIO(data), file_type='glb', process=False)
        for node in scene.graph.nodes_geometry:
            m = scene.geometry[scene.graph[node][1]]
            result[int(node[2:])] = transformed(m.vertices*1000, m.faces)
    return result, info['notice']


def edge(p, high, width=4):
    a = p[:, 1]
    return p[(a > a.max()-width) if high else (a < a.min()+width)].mean(0)


def basis(direction):
    y = unit(np.array(direction, dtype=float))
    z = unit(np.cross([1., 0, 0], y))
    return np.stack([np.cross(y, z), y, z])


def bone(model, item, name, zh, en, m, **fields):
    check(m.is_winding_consistent and m.volume > 0, name)
    model[name] = m
    item.append(dict(id=name, zh=zh, en=en, layer='bone', zone='foot', angle='dorsal',
                     plates=[511, 512], **fields))


def forefoot(um, folder, item, model, pins):
    # The archive groups five metatarsals and nine partial toe surfaces.
    # Retain only the five full-length metatarsal components in the teaching
    # view. No smoothing, resampling or change of pose on these surfaces.
    pieces = um[41].split(only_watertight=False, repair=False)
    mts = sorted([m for m in pieces if np.ptp(ft(m.vertices)[:, 1]) > 50],
                 key=lambda m: -ft(m.vertices)[:, 0].mean())
    check(len(pieces) == 14 and len(mts) == 5, 'UM41 components')
    hashes = json.loads((ROOT / 'detail/manifest.json').read_text('utf8'))['inputs']
    for filename, digest in hashes.items():
        with (folder/filename).open('rb') as stream:
            check(hashlib.file_digest(stream, 'sha256').hexdigest() == digest, filename)
    with (folder/'parts_list_e.txt').open(encoding='utf-8-sig') as stream:
        names = dict(csv.reader(stream, delimiter='\t'))
    with (folder/'composite_parts.txt').open(encoding='utf-8-sig') as stream:
        skeleton = {r[2] for r in csv.reader(stream, delimiter='\t') if r[0] == 'FMA23881'}
    archive = zipfile.ZipFile(folder/(BP+'.zip'))

    def template(n):
        key = 'FMA'+str(n)
        member = BP+'/'+key+'.obj'
        check(key in skeleton and 'right' in names[key], key)
        data = archive.read(member)
        mesh = trimesh.load(io.BytesIO(data), file_type='obj', process=False, skip_materials=True)
        mesh.merge_vertices(merge_tex=True, merge_norm=True)
        return mesh, dict(fma=key, file=member, sha256=sha(data), sourceTriangles=len(mesh.faces))

    # Axial directions follow the observed proximal remnants at each UM head.
    # Fit each template by a proper rotation and a single uniform scale. Use
    # support planes for interphalangeal clearance. This is not a measurement.
    drift = [(-.11, .18), (-.04, .35), (0, .39), (-.004, .40), (-.065, .37)]
    scales = [.86, .82, .81, .78, .76]
    for i, (mt, ids) in enumerate(zip(mts, FMA)):
        k = str(i+1)
        bone(model, item, 'MT'+k, '第'+k+'跖骨', 'Metatarsal '+k, mt,
             kind='component', parentSource='UM41', componentCentre=mt.centroid.round(4).tolist())
        previous = ft(mt.vertices)
        dx, dz = drift[i]
        for j, number in enumerate(ids):
            orig, fields = template(number)
            # FMA32658 also contains an isolated <0.5 mm fleck disconnected
            # from the distal phalanx. Keep the principal component only.
            mesh = max(orig.split(only_watertight=False, repair=False), key=lambda m: len(m.faces))
            verts = mesh.vertices * [1, -1, 1]  # BP LPS → medial, distal, dorsal
            axis = basis(edge(verts, True, 3) - edge(verts, False, 3))
            dest = basis([dx, 1, dz * [1, .58, .12][j]])
            local = (verts-edge(verts, False, 3)) @ axis.T @ dest * scales[i]
            centre = edge(previous, True, 5 if j == 0 else 3)
            d = dest[1]
            centre += d * (np.max((previous-centre) @ d) - np.min(local @ d) + .42)
            p = local + centre
            matrix = np.diag([1., -1., 1.]) @ axis.T @ dest @ B * scales[i]
            check(np.linalg.det(matrix) > 0, 'No reflections')
            suffix = 2 if j == len(ids)-1 else j
            key = 'PH'+k+str(suffix+1)
            bone(model, item, key, TOES[i]+['近节', '中节', '远节'][suffix]+'趾骨', names[fields['fma']],
                 transformed(world(p), mesh.faces), kind='template', scale=scales[i],
                 reference='MT'+k if j == 0 else 'PH'+k+str(j), **fields)
            previous = p
        pins.append([ft(model['MT'+k].vertices)] + [
            ft(model['PH'+k+str(j)].vertices) for j in ([1, 3] if i == 0 else [1, 2, 3])])
    ses, fields = template(45097)
    halves = sorted(ses.split(only_watertight=False, repair=False), key=lambda m: -m.centroid[0])
    check(len(halves) == 2, 'Sesamoid pair')
    for j, part in enumerate(halves):
        name = ['内侧', '外侧'][j]
        p = (part.vertices-part.centroid)*[.91, -.91, .91]
        p += [35.9 if not j else 22.5, 57, -4]
        base = pins[0][0]
        near = base[(abs(base[:, 0]-p[:, 0].mean()) < 4) & (abs(base[:, 1]-57) < 6)]
        p[:, 2] += near[:, 2].min()-p[:, 2].max()-.6
        bone(model, item, 'SE'+str(j+1), '第1跖骨'+name+'籽骨', ['Medial', 'Lateral'][j]+' hallucal sesamoid',
             transformed(world(p), part.faces), kind='template', reference='MT1', scale=.91, **fields)
    archive.close()

class Guard:
    """Constrain the illustrative paths outside the actual osseous envelope."""

    def __init__(self, bones):
        mesh = trimesh.util.concatenate(bones)
        self.tri = mesh.triangles
        self.n = mesh.face_normals
        self.tree = cKDTree(mesh.triangles_center)
        self.ray = RayMeshIntersector(mesh)

    def closest(self, x, k=24):
        ids = self.tree.query(x, k=k)[1]
        p = trimesh.triangles.closest_point(
            self.tri[ids.ravel()], np.repeat(x, k, 0)).reshape(len(x), k, 3)
        idx = np.arange(len(x)), np.argmin(np.sum((x[:, None]-p)**2, axis=2), axis=1)
        return p[idx], self.n[ids[idx]]

    def clear(self, x, radius):
        # Move stations, not anatomical surfaces. Use a local signed clearance
        # and smooth the correction, tapering to the surface at a bone pin.
        start = x.copy()
        for _ in range(6):
            near, normals = self.closest(x)
            delta = x-near
            d = np.einsum('ij,ij->i', normals, delta)
            amount = np.maximum(0., radius-d)
            if amount.max() < .015:
                break
            correction = normals * amount[:, None]
            x += .6*correction+.4*gaussian_filter1d(correction, 1, axis=0)
        return np.linalg.norm(x-start, axis=1).max()


PINS = {'TA': {0: 30}, 'TP': {0: 58}, 'PL': {0: 31}, 'EH': {0: 59},
        'FH': {0: 60}, 'ED': {0: 32}, 'FD': {0: 61}, 'HB': {0: 64},
        'FB': {j: 65 for j in (0, 3, 6, 9)}, 'EB': {j: 64 for j in range(3)},
        'AH': {0: 63}, 'AM': {0: 62}, 'BF': {0: 15, 1: 16}, 'SM': {0: 24},
        'PO': {0: 28}, 'SA': {0: 23}, 'GR': {0: 22}, 'ST': {0: 25}}


def ramp(a,b,x):
    u = np.clip((x-a)/(b-a), 0., 1.)
    return u*u*(3-2*u)


def retract(um):
    # The local axes point medial, distal and dorsal. Deep to the first
    # layer, the lateral bundle passes superficial to quadratus plantae.
    result = {}
    for i in (62, 63, 65, 66, 64):
        m = um[i]
        points = ft(m.vertices)
        x,y,z = points.T
        if i == 62:
            x -= 3.5*ramp(-9,2,x)*ramp(-59,-48,y)*ramp(-33,-44,y)
            z -= 3.6*ramp(-50,-32,y)*ramp(-11,-22,y)*ramp(-53,-19,z)
        if i == 63:
            # Bring the distal belly towards the medial margin and end it
            # before the medial sesamoid. Retain a continuous muscle surface.
            f = ramp(20,51,y)
            x += 3.55*ramp(-68,-50,y)*ramp(-27,-42,y)*ramp(-67,-18,z)+f*(9.2-.20*(x-24))
            z -= ramp(-24,-3,y)*ramp(-18,0,z)*(3.5+2.4*f)
            z -= 5.0*ramp(-51,-33,y)*ramp(-6,-22,y)*ramp(-59,-12,z)
            x += .10*ramp(4,30,y)*ramp(56,35,y)*(x-26)
            y -= 6.5*ramp(34,62,y)
        if i == 64:
            # Elevate the short extensor off the dorsal tarsal ligaments.
            # Preserve the calcaneal origin. Its tendon pins follow the belly.
            free = ramp(-52,-29,y)*ramp(18,1,y)
            x -= 3.4*free*ramp(5,-20,x)
            z += (3.6+.8*ramp(-8,-19,x))*free
        if i == 65:
            heel = 2.1*ramp(-46,-36,y)*ramp(-23,-31,y)*ramp(-59,-25,z)
            arch = 5.4*ramp(-45,-29,y)*ramp(12,-9,y)+1.4*ramp(-18,1,y)*ramp(29,15,y)
            z -= heel + arch*ramp(-67,-18,z)
        if i == 66:
            z -= 3.9*ramp(-27,-10,y)*ramp(16,5,x)*ramp(-16,-7,z)
        result[i] = transformed(world(points),m.faces)
    return result


def sweep(x, radii, ratio, foot_plane):
    # Parallel transport prevents ribbon flips at the ankle. Twelve vertices
    # per ring also provide seam-free angular coordinates to the viewer.
    tangent = unit(np.gradient(x, axis=0))
    seed = B[0] if foot_plane else np.array([1., 0, 0])
    side = []
    for a in tangent:
        if abs(np.dot(a, seed)) > .995:
            seed = np.eye(3)[np.argmin(abs(a))]
        seed = unit(seed - a * np.dot(a, seed))
        side.append(seed)
    side = np.asarray(side)
    depth = np.cross(tangent, side)
    k = 12
    theta = np.arange(k)*2*np.pi/k
    offset = side[:, None]*np.cos(theta)[:, None] + np.asarray(ratio).reshape(-1, 1, 1)*depth[:, None]*np.sin(theta)[:, None]
    pts = (x[:, None] + offset*radii[:, None, None]).reshape(-1, 3)
    return transformed(pts, sweep_faces(len(pts)))


def sweep_faces(size):
    k = 12
    j = np.arange(size-k)
    after = np.where(j % k == k-1, j-k+1, j+1)
    t = np.arange(1, k-1)
    faces = np.vstack([np.stack([j, after, j+k], 1), np.stack([after, after+k, j+k], 1),
                       np.stack([t*0, t+1, t], 1), np.stack([t*0, t, t+1], 1)+size-k])
    return faces



def with_root(mesh, x, r, muscle):
    """Blend an elliptical fan into the connected muscle, retaining the pin ring.

    The two inset rings have the same transported frame as the pin. The
    section therefore stays ordered even at a very oblique insertion.
    """
    _, normal = Guard([muscle]).closest(x[:1])
    forward = unit(x[1]-x[0])
    # Find an interior point on the muscle side of the contact, behind
    # the pin plane. The last ring is small enough to hide the flat cap.
    inward = -unit(forward + .82*normal[0])
    distances = np.linspace(min(4., 1.55*r[0]), .35, 20)
    probes = x[0] + inward*distances[:, None]
    pts = mesh.vertices.reshape(-1, 12, 3)
    frame = pts[0] - x[0]
    inner = probes[:,None] + .09*frame
    mask = RayMeshIntersector(muscle).contains_points(inner.reshape(-1,3)).reshape(-1,12).all(axis=1)
    check(mask.any(), 'Muscle anchor is facing away from the tendon')
    offset = inward*distances[np.argmax(mask)]
    collar = np.vstack([x[0]+offset+.09*frame, x[0]+.54*offset+.75*frame])
    return transformed(np.vstack([collar, mesh.vertices]), sweep_faces(len(mesh.vertices)+24))


class Builder:
    def __init__(self, um, model, item, pins):
        self.um, self.model, self.item, self.pins = um, model, item, pins
        self.guard = Guard([um[k] for k in BONES] + list(model.values()))
        self.meshes = {**{'UM'+str(i): m for i, m in um.items()}, **model}

        # Some UM muscle labels include isolated, submillimetre slivers
        # beyond the main surface. Anchor only to its connected component.
        # A teaching surface can differ from the source at the sole.
        for i in (15, 16, 22, 23, 24, 25, 28, 30, 31, 32, 58, 59, 60, 61, 62, 63, 64, 65):
            self.meshes['UM'+str(i)] = max(um[i].split(only_watertight=False, repair=False),
                                           key=lambda m: len(m.faces))

    def anchor(self, label, target, foot=True):
        p = surface(self.meshes[label], world(target) if foot else target)
        return ft(p) if foot else p

    def draw(self, key, zh, en, layer, zone, angle, plates, note, runs, foot=False, vein=False):
        check(key not in self.model, key)
        objects, audit = [], []
        branches = [tuple(point) for points, _, _ in runs for point in points]
        for j, (points, radius, flatten) in enumerate(runs):
            controls = np.asarray(points, dtype=float)
            if foot:
                controls = world(controls)
            s = np.r_[0, np.cumsum(np.linalg.norm(np.diff(controls, axis=0), axis=1))]
            check(np.min(np.diff(s)) > .05, key+' repeated station')
            step = (1.9 if foot else 3.2) if layer == 'tendon' else (2.1 if foot else (3 if zone == 'knee' else 4))
            t = np.linspace(0, s[-1], max(7, 1+round(s[-1]/step)))
            x = CubicSpline(s, controls, bc_type='natural')(t)
            profile = np.atleast_1d(radius)
            r = np.interp(t/s[-1], np.linspace(0, 1, len(profile)), profile)
            clearance = r+.43
            root = PINS.get(key[2:], {}).get(j) if layer == 'tendon' else None
            aspect = flatten
            if layer == 'tendon':
                # Rounded, tapered attachment and muscle ends. The last station
                # is pinned close to the selected site, not extended into bone.
                a = .91 if branches.count(tuple(points[0])) > 1 else .53
                b = .95 if branches.count(tuple(points[-1])) > 1 else .16
                r *= np.interp(t/s[-1], [0, .055, .91, .985, 1], [a, 1, 1, max(.8, b), b])
                if key in ('TNHF','TNPB','TNFT'):
                    # Only a distal segment is known here. Taper the cut
                    # instead of manufacturing an attachment to a neighbour.
                    r *= .17 + .83*ramp(0., min(s[-1]*.55, 13.), t)
                if root:
                    # A broader, flatter aponeurotic start flows into the cord.
                    blend = 1-ramp(0., min(.37*s[-1], 4.7*profile[0]), t)
                    r = np.maximum(r, profile[0]*(.93+.29*blend)*(1-ramp(.5,.9,t/s[-1])))
                    aspect = flatten*(1-.31*blend)
                clearance = r+.26
            correction = self.guard.clear(x, clearance)
            if root:
                # The bone guard uses the major radius as a conservative
                # sphere. Restore the true muscle pin for the flatter rim.
                # Every exported rim and inset still passes the bone test.
                x[0] = controls[0]
            mesh = sweep(x, r, aspect, foot)
            join = {}
            if root:
                muscle = 'UM'+str(root)
                mesh = with_root(mesh, x, r, self.meshes[muscle])
                join = dict(muscle=muscle, contactRing=2)
            check(mesh.is_volume and np.isfinite(mesh.vertices).all(), 'Invalid '+key)
            objects.append(mesh)
            audit.append(dict(controlsMm=controls.round(2).tolist(), stations=len(mesh.vertices)//12, **join,
                              offsetMm=round(correction, 3), radiiMm=profile.tolist(),
                              aspect=flatten, endMm=x[[0, -1]].round(3).tolist()))
        self.model[key] = trimesh.util.concatenate(objects)
        self.item.append(dict(id=key, zh=zh, en=en, layer=layer, zone=zone, angle=angle,
                              kind='tendon' if layer == 'tendon' else 'course',
                              vein=vein, plates=plates, note=note, runs=audit))


def separate(g, key, obstacles):
    """Relax a small display clearance between unrelated courses.

    Protect the endpoints (other branches meet there) and use the exported
    elliptical sections of earlier paths, not just their centre distances.
    The illustration has no measured vessel or nerve calibres.
    """
    m = g.model[key]
    part = next(p for p in g.item if p['id'] == key)
    ids = (64,) if part['angle'] == 'dorsal' or key in ('NRLD','VELM') else (62,63,65,66)
    shells = [g.um[i] for i in ids] + [g.model[k] for k in obstacles]
    guard = Guard(shells)
    pos, paths = 0, []
    for segment in part['runs']:
        n = segment['stations']
        rings = m.vertices[pos:pos+n*12].reshape(n, 12, 3)
        pos += n*12
        x = rings.mean(1)
        origin = x.copy()
        radii = np.linalg.norm(rings[:,0]-x, axis=1)
        for step in range(12):
            near, normal = guard.closest(x)
            d = x-near
            gap = np.einsum('ij,ij->i', d, normal)
            # On an oblique edge use the actual separation. The closest
            # triangle normal alone is unreliable beyond a small open fan.
            dist = np.linalg.norm(d, axis=1)
            # The deep arch and the fourth return turn tightly past the
            # short flexor. Allow for the section between sample rings.
            margin = .67 if key in ('NRLB','VED4') else .41
            size = np.where(dist < 3., np.maximum(0., radii+margin-np.where(gap < 0, -dist, dist)), 0.)
            move = np.where((dist > 1e-5)[:,None], d*np.sign(gap[:,None])/np.maximum(1e-6,dist[:,None]), normal)
            dx = move*size[:,None]
            dx[[0,-1]] = 0.
            if size[1:-1].max() < .025:
                break
            x += .28*dx+.72*gaussian_filter1d(dx,.95,axis=0)
            x[:] = origin + gaussian_filter1d(x-origin, .54, axis=0)
            g.guard.clear(x, radii+.32)
            x[[0,-1]] = origin[[0,-1]]
        peak = np.linalg.norm(x-origin, axis=1).max()
        segment['spacingMm'] = round(float(peak),3)
        check(peak < 2., 'Review course spacing for '+key)
        paths.append(sweep(x, radii, segment['aspect'], True))
    g.model[key] = trimesh.util.concatenate(paths)
    check(g.model[key].is_volume, 'Invalid separated course '+key)


def space_sole(g):
    paths = 'TNFD TNFB TNFH TNPL TNHF TNAH TNAM'.split()
    arteries = 'ARMP ARLP ARDA ARPM ARDB'.split()
    veins = 'VEMP VELP VEPD VEPM'.split()
    nerves = 'NRMP NRLP NRLB NRPD'.split()
    tips = [[prefix+str(i) for i in range(1,6)] for prefix in ('ARD','VED','NRD')]
    for network, digits in zip((arteries, veins, nerves), tips):
        for key in network + digits:
            separate(g, key, paths)
        paths += network + digits


def digital_skin(g):
    # Append only after spacing the parent. Place one illustrative skin
    # twig on each proper digital nerve, branching from an actual ring
    # near the distal end of its proximal phalanx.
    for i, ray in enumerate(g.pins):
        label = 'NRD'+str(i+1)
        record = next(p for p in g.item if p['id'] == label)
        nerve = g.model[label]
        rings = ft(nerve.vertices.reshape(-1,12,3).mean(axis=1))
        zone = ray[1][:,1].max()
        for side, index in [(1,0),(-1,3)]:
            offset = sum(r['stations'] for r in record['runs'][:index])
            stem = rings[offset:offset+record['runs'][index]['stations']]
            j = int(np.argmin(abs(stem[:,1]-zone)))
            a = stem[j]
            b = stem[min(j+4,len(stem)-1)]
            reach = np.ptp(ray[1][:,0])*.24
            bend = (a+b)*.5 + [-side*reach*.17, -.3, -3.6]
            end = b + [-side*reach, .3, -6.2]
            controls = world([a, bend, end])
            s = np.r_[0, np.cumsum(np.linalg.norm(np.diff(controls, axis=0), axis=1))]
            t = np.linspace(0, 1, 7)
            x = CubicSpline(s, controls, bc_type='natural')(t*s[-1])
            r = np.interp(t, [0,.5,1], [.37,.26,.17])
            twig = sweep(x, r, .85, True)
            check(twig.is_volume, label+' skin branch')
            record['runs'].append(dict(branchOf=index, originRing=j, controlsMm=controls.round(2).tolist(),
                                       stations=len(x), offsetMm=0, radiiMm=[.37,.26,.17],
                                       aspect=.85, endMm=x[[0,-1]].round(3).tolist()))
            g.model[label] = trimesh.util.concatenate([g.model[label], twig])


def motor_branches(g):
    """Representative branches ending on the four teaching surfaces.

    Origins snap to a ring on the already spaced parent nerve. Follow the
    deep surface of the first layer, using only the last narrow segment
    for contact. Entry sites and variants are not measured here.
    """
    data = [
        ('AH', '拇展肌支', 'Branch to abductor hallucis', 63, 'NRMP', -54,
         [[32,-49,-15.5], [33,-42,-16]], [33,-36,-12]),
        ('FB', '趾短屈肌支', 'Branch to flexor digitorum brevis', 65, 'NRMP', -17,
         [[16,-13,-15], [13,-9,-17]], [9,-6,-18]),
        ('QP', '足底方肌支', 'Branch to quadratus plantae', 66, 'NRLP', -35,
         [[15,-35,-19.2], [13,-32,-18.6]], [10,-29,-16]),
        ('BX', '跟下神经（小趾展肌支）', 'Inferior calcaneal nerve (Baxter nerve)', 62, 'NRLP', -57,
         [[30,-59,-21], [25,-58,-23], [20,-54,-26], [15,-50,-30.5], [9,-48,-31.9], [2,-45,-30.5]], [-5,-43,-28])]
    for code, zh, en, i, parent, level, path, target in data:
        stem = ft(g.model[parent].vertices.reshape(-1,12,3).mean(axis=1))
        j = np.argmin(abs(stem[:,1]-level))
        pin = g.anchor('UM'+str(i),target)
        name = 'NR'+code
        source = '足底内侧神经' if parent == 'NRMP' else '足底外侧神经'
        g.draw(name, zh, en, 'nerve', 'foot', 'plantar', [520,521,528],
               '示'+source+'至相应足底肌的代表路径。末端贴近教学牵开面，未测定实际入肌点。'
               + ('跟下神经另有感觉支，起源有变异。' if code == 'BX' else ''),
               [([stem[j], *path, pin], [.78,.59,.4,.15], .85)], foot=True)
        g.item[-1].update(proximal=parent, originRing=int(j), target='UM'+str(i),
                          references=['https://pmc.ncbi.nlm.nih.gov/articles/PMC7151198/',
                                      'https://www.ncbi.nlm.nih.gov/books/NBK537292/'])
        separate(g, name, 'TNFD TNFB TNFH TNPL ARMP ARLP VEMP VELP'.split())


def build(folder):
    from limb_paths import tendons, circulation
    from limb_ankle import ankle
    um, credit = source()
    items, model, pins = [], {}, []
    forefoot(um, folder, items, model, pins)
    opened = retract(um)
    changes = []
    for i, m in opened.items():
        ref = um[i]
        delta = np.linalg.norm(m.vertices-ref.vertices, axis=1)
        ratio = m.volume/ref.volume
        check(m.is_volume and ratio > .83 and delta.max() < 12 and
              ((m.face_normals*ref.face_normals).sum(axis=1) > 0).all(), 'Invalid teaching displacement')
        changes.append(dict(id='UM'+str(i), plates=[516,517,518] if i==64 else [520,521,522,523], review='pending',
                            peakMm=round(float(delta.max()), 3), volumeRatio=round(float(ratio), 4),
                            triangles=len(m.faces)))
    gen = Builder({**um, **opened}, model, items, pins)
    tendons(gen)
    circulation(gen, ft, world)
    space_sole(gen)
    motor_branches(gen)
    digital_skin(gen)
    ankle(gen)
    notice = NOTICE + credit
    output = {}
    for key in ['support', 'routes']:
        groups = {}
        for part in items:
            name = part['id']
            part.update(side='right', review='pending')
            if (part['layer'] in ['vessel', 'nerve']) != (key == 'routes'):
                continue
            if name in ('VEMP','VELP','VEPD','VEPM'):
                part['references'] = ['https://www.ncbi.nlm.nih.gov/books/NBK542295/',
                                      'https://doi.org/10.1002/ar.21085']
            if name == 'TNHF':
                part['references'] = ['https://pmc.ncbi.nlm.nih.gov/articles/PMC8543817/']
            m = model[name]
            if part['layer'] != 'bone':
                # Sample every surface vertex and face centre in the exported
                # display mesh. Centreline checks alone miss broad ribbons.
                points = np.vstack([m.vertices, m.triangles_center])
                count = int(gen.guard.ray.contains_points(points).sum())
                check(not count, 'Review bone clearance for '+name)
                part['insideBoneSamples'] = count
                part['samples'] = len(points)
                shift = max(run['offsetMm'] for run in part['runs'])
                if count or shift > 2:
                    print(name, 'inside', count, 'peak', shift, flush=True)
            groups[name] = transformed(m.vertices * .001, m.faces)
            part.update(triangles=len(m.faces), boundsMm=m.bounds.round(3).tolist())
        if key == 'support':
            for i, m in opened.items():
                groups['UM'+str(i)] = transformed(m.vertices*.001, m.faces)
        glb = encode_glb(groups, notice)
        data = gzip.compress(glb, compresslevel=9, mtime=0)
        file = key+'.glb.gz'
        output[key] = dict(file=file, bytes=len(data), glbBytes=len(glb), sha256=sha(data), glbSha256=sha(glb))
        (OUT/file).write_bytes(data)
        print(key, len(groups), sum(len(m.faces) for m in groups.values()), len(data), flush=True)
    record = dict(review='pending', side='right', notice=notice, license='https://creativecommons.org/licenses/by/4.0/',
                  bodyParts3D=BP_URL, inputs=json.loads((ROOT/'detail/manifest.json').read_text('utf8'))['inputs'],
                  um=[json.loads((OUT/(k+'.json')).read_text('utf8'))['model']['glbSha256'] for k in ['manifest', 'leg']],
                  atlas='Netter, Chinese edition 2015. Plate n, print n+41, PDF n+57. Private reference only.',
                  frame='Left, superior, anterior in mm. Physical coordinates only for UM surfaces. '
                        'Registration, teaching paths, widths and connections are illustrative.',
                  processing='Separate UM41 metatarsals. Replace partial phalanges in teaching view only. '
                             'Fit BP right phalanges by ray using uniform scale and rotation. Keep principal component. '
                             'Fit paired sesamoids below MT1. Sweep teaching paths with clearance at bone surfaces. '
                             'Use connected muscle anchors with a flared two-ring inset. In teaching mode '
                             'only, retract four plantar muscles and extensor digitorum brevis. '
                             'Fit ligament fans to bone, route tendons under retinacula and show opened '
                             'sheath walls. Join distal paths at parent rings. '
                             'Alternative displays retain vertex order and face indices. '
                             'Illustrative dissection, not measured displacement or proof of clearance.',
                  models=output, retractions=changes, parts=items)
    (OUT/'limb.json').write_text(json.dumps(record, ensure_ascii=False, indent=2)+'\n', encoding='utf8', newline='\n')


if __name__ == '__main__':
    build(Path(sys.argv[1]))

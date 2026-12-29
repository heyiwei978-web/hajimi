"""Display-only venous corrections with two simultaneous arterial constraints.

The correction is local to a source intersection. It cannot reconstruct a
vessel course or resolve the original passage through bone. Keep every other
intersection vertex fixed, and test bone inclusion separately from face hits.
"""
import json

import igl
import numpy as np
from scipy.optimize import minimize
from scipy.sparse import csr_matrix, diags, kron, identity
from scipy.sparse.linalg import splu
from scipy.spatial import cKDTree

from atlas_floor import hits
from atlas_geometry import mesh, write_rows
from atlas_path_audit import covered
from atlas_relax import Sheet, intersect, self_count, solid, stored
from atlas_review import edge_gap
from atlas_source import ROOT
from atlas_tubes import contacts, nested, plausible

RADIUS = 19.


def influence(obj, seed, fixed, smooth, stretch):
    """Three linear responses to a unit translation of the shared patch."""
    v, f = np.array(obj.vertices), np.array(obj.faces)
    lap = -igl.cotmatrix(v, f)
    mass = igl.massmatrix(v, f, igl.MASSMATRIX_TYPE_VORONOI).diagonal()
    if not np.isfinite(lap.data).all() or mass.min() <= 0:
        raise ValueError("Check vessel triangles")
    b = 1/smooth**2
    energy = lap @ diags(1./mass) @ lap + 2*b*lap + diags(b*b*mass)

    # Penalise the linearised change in length of each original edge.
    p,q = obj.edges_unique.T
    d = v[p]-v[q]
    n = len(v)
    axes = d/(d*d).sum(1)[:,None]
    rows = np.repeat(np.arange(len(p)),6)
    cols = np.column_stack((3*p[:,None]+np.arange(3),3*q[:,None]+np.arange(3))).ravel()
    edges = csr_matrix((np.column_stack((axes,-axes)).ravel(), (rows,cols)), shape=(len(p),3*n))
    system = kron(energy,identity(3),format="csr") + stretch*(edges.T @ edges)
    movable = cKDTree(v[seed]).query(v)[0] < RADIUS
    movable[fixed] = movable[seed] = False
    free = movable.repeat(3)
    result = np.zeros((n,3,3))
    result[seed] = np.eye(3)
    matrix = result.reshape((-1,3))
    solve = splu(system[free,:][:,free].tocsc())
    matrix[free] = solve.solve(-system[free] @ matrix)

    # Compensate most of the first variation in volume. The actual nonlinear
    # geometry, including any overlap with bone, is rechecked after rounding.
    gradient = np.zeros_like(v)
    for i in range(3):
        np.add.at(gradient,f[:,i],obj.face_normals*obj.area_faces[:,None]/3.)
    g = gradient.ravel()
    response = solve.solve(g[free])
    if g[free] @ response <= 0:
        raise ValueError("No free volume response")
    matrix[free] -= np.outer(response,(g @ matrix)*.85/(g[free] @ response))
    return result


def relax(obj, seed, fixed, initial):
    """Ease strain and surface rotation along the edge of the fixed patch."""
    p = np.array(obj.vertices)
    moving = cKDTree(p[seed]).query(p)[0] < RADIUS
    moving[fixed] = False
    moving[seed[cKDTree(p[fixed]).query(p[seed])[0] > 2.85]] = False
    vertices = np.flatnonzero(moving)
    i,j = obj.edges_unique[moving[obj.edges_unique].any(1)].T
    length = np.linalg.norm(p[i]-p[j],axis=1)
    f,g,h = obj.faces[moving[obj.faces].any(1)].T
    ref = np.cross(p[g]-p[f],p[h]-p[f])
    normal = ref/np.linalg.norm(ref,axis=1)[:,None]
    strength = np.where(np.isin(vertices,seed),12.,.55)[:,None]

    def accumulate(idx, rows):
        return np.column_stack([np.bincount(idx,weights=w,minlength=len(p)) for w in rows.T])

    def energy(z):
        delta = z.reshape((-1,3))
        offset = initial.copy()
        offset[moving] = delta
        v = p+offset
        cost = np.sum((delta-initial[moving])**2*strength)
        grad = np.zeros_like(v)
        grad[moving] = 2*strength*(delta-initial[moving])

        u = v[i]-v[j]
        size = np.linalg.norm(u,axis=1)
        strain = size/length-1.
        excess = np.sign(strain)*np.maximum(0.,np.abs(strain)-.10)
        cost += np.sum(1.5*strain**2+90.*excess**2)
        change = u*((3.*strain+180.*excess)/(np.maximum(1.e-8,size)*length))[:,None]
        grad += accumulate(i,change)-accumulate(j,change)

        x,y = v[g]-v[f],v[h]-v[f]
        cross = np.cross(x,y)
        area = np.maximum(1.e-9,np.linalg.norm(cross,axis=1))
        normals = cross/area[:,None]
        cosine = np.einsum("ij,ij->i",normals,normal)
        excess = np.maximum(0.,.97-cosine)
        cost += np.sum(.45*(1.-cosine)+270.*excess**2)
        d = (normals*cosine[:,None]-normal)*((.45+540.*excess)/area)[:,None]
        r,s = np.cross(y,d),np.cross(d,x)
        grad += accumulate(g,r)+accumulate(h,s)-accumulate(f,r+s)
        return cost,grad[vertices].ravel()

    # Bounded relaxation only. Accept or reject the result geometrically.
    trial = minimize(energy,initial[moving].ravel(),method="L-BFGS-B",jac=True,
                     options=dict(maxiter=66,ftol=1.e-10,gtol=1.e-7))
    if not np.isfinite(trial.x).all() or trial.status not in (0,1):
        raise ValueError("Failed surface relaxation")
    result = initial.copy()
    result[moving] = trial.x.reshape((-1,3))
    return result


def freeze_inclusions(a, q, others):
    # A vertex wholly inside an adjacent vein may belong to no intersecting
    # triangle. Restore even the last float32 rounding step on such a vertex.
    v = q.vertices.copy()
    for obj in others:
        if not obj.is_volume or self_count(obj):
            raise ValueError("Unreliable adjacent vessel")
        def mask(points):
            w = igl.winding_number(obj.vertices,obj.faces,np.asarray(points))
            if not np.isfinite(w).all():
                raise ValueError("Non-finite winding number")
            return np.abs(w) >= .5
        inside = mask(a.vertices)
        if not np.array_equal(inside,mask(v)):
            raise ValueError("Adjacent vessel inclusion changed")
        if np.any(np.linalg.norm(v[inside]-a.vertices[inside],axis=1) > .00001):
            raise ValueError("Unexpected internal vertex motion")
        v[inside] = a.vertices[inside]
    return mesh(v,a.faces)


def bone_check(a, q, bone):
    if not bone.is_volume or self_count(bone):
        raise ValueError("Unreliable bone surface")
    body = solid(bone)
    def screen(obj):
        samples = np.vstack((obj.vertices,obj.triangles_center))
        ids,depth = covered(samples,bone)
        overlap = solid(obj) ^ body
        if overlap.status().name != "NoError":
            raise ValueError("Failed bone comparison")
        return ids,depth,overlap.volume()
    old,pre,x = screen(a)
    now,post,y = screen(q)
    if (not np.array_equal(old,now) or not len(old) or post.max() > pre.max()+1.e-7
            or post.sum() > pre.sum()+1.e-7 or y > x+1.e-6):
        raise ValueError("Bone overlap increased or samples changed")
    return [len(old),len(now),round(float(pre.max()),6),round(float(post.max()),6),
            round(x,6),round(y,6)]


def fit_scapular(parts, raw, models, dest, path=ROOT/"scapular-fit.json"):
    if not path.exists():
        return
    rows = [["静脉ID","名称","动脉ID","动脉","原面数对","展示面数对","面间距 mm",
             "最大位移 mm","体积比","最短边长比","最长边长比","最小法向点积","审核"]]
    checks = [["静脉ID","名称","骨ID","骨","原面内样本","展示面内样本","原最大深度 mm","展示最大深度 mm",
               "原重叠 mm³","展示重叠 mm³","限制"]]
    for plan in json.loads(path.read_text(encoding="utf8")):
        k, targets = plan["vein"], set(plan["arteries"])
        a = models[k]
        vector = np.asarray(plan["vector"],dtype=float)
        if (not parts[k].get("vein") or not a.is_volume or self_count(a)
                or plan.get("review") != "pending" or len(targets) != 2
                or not np.array_equal(a.vertices,raw[k].vertices)
                or not np.array_equal(a.faces,raw[k].faces)
                or not .5 <= plan["smooth"] <= 4. or not 1. <= plan["stretch"] <= 50.
                or vector.shape != (3,) or not 0 < np.linalg.norm(vector) < .60):
            raise ValueError("Unexpected vein or constraints " + k)
        rest = set(parts)-{k}
        prior = set(hits(a,models,rest))
        saved = prior-targets
        bones = {i for i in saved if parts[i]["layer"] == "bone"}
        if not targets <= prior or not bones or bones != set(plan["bones"]) or not saved:
            raise ValueError("Source contacts changed")
        sheet = Sheet(a)
        faces = {j:intersect(sheet,Sheet(models[j]))[0] for j in prior}
        for j,count in plan["arteries"].items():
            if (len(faces[j]) != count or parts[j]["layer"] != "vessel" or parts[j].get("vein")
                    or parts[j]["side"] != parts[k]["side"]):
                raise ValueError("Unexpected arterial patch " + j)
        def points(keys):
            return np.unique(a.faces[np.concatenate([faces[j] for j in sorted(keys)])])
        seed, fixed = points(targets), points(saved)
        if len(np.intersect1d(seed,fixed)):
            raise ValueError("Shared protected vertices")
        initial = influence(a,seed,fixed,plan["smooth"],plan["stretch"]) @ vector
        q = mesh(stored(a.vertices+relax(a,seed,fixed,initial)),a.faces)
        neighbors = [models[j] for j in sorted(saved) if parts[j]["layer"] == "vessel"]
        q = freeze_inclusions(a,q,neighbors)
        for vein in neighbors:
            if not np.isclose((solid(q) ^ solid(vein)).volume(),(solid(a) ^ solid(vein)).volume(),
                              atol=1.e-7,rtol=1.e-9):
                raise ValueError("Changed overlap at a venous branch")
        shift = np.linalg.norm(q.vertices-a.vertices,axis=1)
        ratios = q.edges_unique_length/a.edges_unique_length
        cosine = float((q.face_normals*a.face_normals).sum(1).min())
        if (not plausible(a,q) or shift[fixed].any() or shift.max() > .60
                or abs(q.volume/a.volume-1.) > .002 or not np.array_equal(a.faces,q.faces)
                or cosine < .95 or ratios.min() < .89 or ratios.max() > 1.11
                or set(hits(q,models,rest)) != saved):
            raise ValueError("Existing interface or shape disturbed " + k)
        for j in sorted(saved):
            other = Sheet(models[j])
            if contacts(sheet,other) != contacts(Sheet(q),other):
                raise ValueError("Retained face pairs changed " + j)
            if j in bones:
                checks.append([k,parts[k]["zh"],j,parts[j]["zh"],*bone_check(a,q,models[j]),
                               "原始入骨疑点仍存在。深度按顶点和面心取样，待医学审核"])
        for j,count in plan["arteries"].items():
            gap = edge_gap(q,models[j])
            if nested(q,models[j]) or not .01 < gap < .1:
                raise ValueError("Unexpected target separation")
            rows.append([k,parts[k]["zh"],j,parts[j]["zh"],count,0,round(gap,6),
                         round(float(shift.max()),6),round(q.volume/a.volume,7),
                         round(float(ratios.min()),6),round(float(ratios.max()),6),
                         round(cosine,6),"仅调整静脉展示面，邻骨内仍有采样点。待医学审核"])
        models[k] = q
        parts[k].update(routeShiftMm=round(float(shift.max()),6),displayTriangles=len(q.faces))
    write_rows(dest/"scapular-paths.csv",rows)
    write_rows(dest/"scapular-bones.csv",checks)

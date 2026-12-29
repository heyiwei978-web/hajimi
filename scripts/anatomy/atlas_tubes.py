"""Try small, constrained displacements of isolated vein/artery surface crossings.

The source and topology are immutable. No centreline, branch or clinical
attachment is inferred. A display version is emitted only on a verified gain.
"""
from collections import Counter, defaultdict

import igl
import numpy as np
from scipy.sparse import csr_matrix
from scipy.sparse.csgraph import dijkstra

from atlas_geometry import mesh, write_rows
from atlas_relax import Sheet, intersect, self_count, stored

LIMIT = 1.50


def unit(v):
    return v / max(.00001, np.linalg.norm(v))


def field(obj, seed, fixed):
    # Two distance fields on the mesh graph. Freeze the entire patch at
    # every other contact including venous confluences. No cross-component
    # influence even when a single label includes both sides.
    a,b = obj.edges_unique.T
    graph = csr_matrix((obj.edges_unique_length, (a,b)), shape=(len(obj.vertices),)*2)
    def dist(ids):
        if not len(ids):
            return np.full(len(obj.vertices), np.inf)
        return dijkstra(graph, directed=False, indices=np.array(ids,dtype=np.int32), min_only=True)
    x = dist(seed)
    y = dist(fixed)
    for radius in (12., 5., 24., 2.5):
        margin = np.minimum(np.clip(1.-x/radius,0,1), np.clip(y/radius,0,1))
        margin = margin * margin * (3.-2.*margin)
        if np.min(margin[seed]) > .4:
            yield margin[:,None]


def plausible(original, obj):
    # These are technical deformation limits, not anatomical tolerances.
    if not obj.is_volume or abs(obj.volume / original.volume - 1.) > .025:
        return False
    if np.linalg.norm(obj.vertices-original.vertices,axis=1).max() > LIMIT:
        return False
    if (obj.face_normals*original.face_normals).sum(1).min() < .90:
        return False
    stretch = obj.edges_unique_length / original.edges_unique_length
    if stretch.min() < .80 or stretch.max() > 1.20:
        return False
    return not self_count(obj)


def normals(obj, ids):
    mark = np.unique(ids)
    # Do not overweight pairs on denser tessellations.
    return unit((obj.face_normals[mark]*obj.area_faces[mark,None]).sum(0))


def proposals(obj, blocker, hits, fixed):
    i, j = hits
    seed = np.unique(obj.faces[i])
    a, b = -normals(obj, i), normals(blocker,j)
    directions = [unit(a+b),a,b]
    weights = list(field(obj,seed,fixed))
    faces = obj.faces
    source = np.array(obj.vertices)
    other = Sheet(blocker)
    for amount in (.045, .09, .15, .23, .34, .48, .64, .84, 1.08, 1.31, 1.49):
        for direction in directions:
            for w in weights:
                q = mesh(stored(source + amount*direction*w), faces)
                if intersect(Sheet(q),other) is None:
                    yield q


def nested(a, b):
    # Exclude a false separation in which one disconnected surface ends
    # up enclosed entirely in the other. Screen both vertices and faces.
    for inside, outside in ((a,b),(b,a)):
        sample = np.vstack((inside.vertices,inside.triangles_center))
        w = igl.fast_winding_number(outside.vertices,outside.faces,sample)
        if not np.isfinite(w).all() or np.any(np.abs(w) >= .5):
            return True
    return False


def contacts(s1, s2):
    hits = intersect(s1, s2)
    return set() if hits is None else set(zip(hits[0].tolist(), hits[1].tolist()))


def fit_veins(parts, original, models, before, dest):
    veins = {k for k,p in parts.items() if p.get("vein")}
    tasks = defaultdict(list)
    locks = defaultdict(dict)
    report = [["静脉ID","静脉","邻近ID","邻近结构","原交叉面数对","本次尝试","累计局部最大 mm","说明"]]
    for (a,b), (i,j) in before[3][1].items():
        for x,y,idx in ((a,b,i),(b,a,j)):
            if x in veins:
                locks[x][y] = np.unique(original[x].faces[idx])
                if y not in veins and parts[y]["layer"] == "vessel":
                    tasks[x].append((len(i),y))
    # Index only the bounding boxes at first. Materialise triangle AABBs
    # lazily for small regions that could possibly be affected.
    bounds = {k:obj.bounds.copy() for k,obj in models.items()}
    sheets = {}
    def sheet(k):
        if k not in sheets:
            sheets[k] = Sheet(models[k])
        return sheets[k]

    stats = Counter()
    for k in sorted(tasks):
        source = original[k]
        if not np.array_equal(source.vertices,models[k].vertices):
            raise ValueError("Vein already moved " + k)
        clean = source.is_volume and self_count(source)==0
        for n, other in sorted(tasks[k]):
            current = models[k]
            changed = None
            note = "位移、局部形变或邻近交叉限制"
            fixed = [ids for j,ids in locks[k].items() if j != other]
            frozen = np.unique(np.concatenate(fixed)) if fixed else np.array([],dtype=int)
            hits = intersect(sheet(k), sheet(other))
            if hits is None:
                note = "前序局部调整已分离"
            elif not clean:
                note = "静脉源面未闭合或有自交"
            elif np.intersect1d(frozen,np.unique(current.faces[hits[0]])).size:
                note = "与其他管道交会共用顶点，锁定"
            else:
                previous = {}
                for q in proposals(current,models[other],hits,frozen):
                    if not plausible(source,q) or not np.array_equal(source.faces,q.faces):
                        continue
                    if not np.array_equal(q.vertices[frozen], current.vertices[frozen]):
                        continue
                    touched = np.flatnonzero((current.vertices != q.vertices).any(1))
                    near = current.faces[np.isin(current.faces,touched).any(1)]
                    span = np.vstack((current.vertices[near].reshape(-1,3),q.vertices[near].reshape(-1,3)))
                    lo, hi = span.min(0), span.max(0)
                    new = Sheet(q)
                    for j,(u,v) in bounds.items():
                        if j in (k,other) or (hi<u).any() or (lo>v).any():
                            continue
                        if j not in previous:
                            previous[j] = contacts(sheet(k),sheet(j))
                        current_hits = contacts(new,sheet(j))
                        # No new face intersections even with a structure the
                        # vein already touched. Retain existing confluences.
                        if current_hits - previous[j] or (j in veins and previous[j] != current_hits):
                            break
                    else:
                        if nested(q,models[other]):
                            continue
                        changed = q
                        models[k] = q
                        sheets[k] = new
                        bounds[k] = q.bounds.copy()
                        note = "仅静脉展示面局部让位，其他管道交界锁定"
                        break
            shift = float(np.linalg.norm(models[k].vertices-source.vertices,axis=1).max())
            result = "已分离" if changed is not None else "保持"
            stats[result]+=1
            if shift:
                parts[k]["routeShiftMm"] = round(shift,6)
                parts[k]["displayTriangles"] = len(source.faces)
            report.append([k,parts[k]["zh"],other,parts[other]["zh"],n,result,round(shift,6),note+"，待医学审核"])
            if changed is not None:
                print(k,other,round(shift,4),flush=True)
    for k, _, other, _, _, result, _, _ in report[1:]:
        if result == "已分离" and (intersect(sheet(k),sheet(other)) is not None or nested(models[k],models[other])):
            raise ValueError("Lost separation " + k)
    if tasks:
        write_rows(dest/"vein-trials.csv", report)
        print("Vein comparisons",dict(stats),flush=True)

"""Read-only spatial screen of every vessel and nerve, including enclosed pieces.

Samples cover every vertex and triangle centroid. Distances measure surfaces,
not vessel centre lines, nerve territories, perfusion or clinical accuracy.
"""
import argparse
from collections import Counter
from pathlib import Path

import igl
import numpy as np
from scipy.spatial import cKDTree
from trimesh.graph import connected_component_labels

from atlas_geometry import TUBES, write_rows
from atlas_relax import Sheet, intersect, self_count
from atlas_review import exported, DEST

EPS = .01  # Ignore sub-10-micron winding classifications next to a surface.
NOTICE = 10.  # Screen remote samples separately from the >10 mm *shift* rule.


def covered(samples, surface):
    w = igl.fast_winding_number(surface.vertices, surface.faces, samples)
    if not np.isfinite(w).all():
        raise ValueError("Invalid winding number")
    mask = np.flatnonzero(np.abs(w) > .5)
    if not len(mask):
        return mask,np.array([])
    d = np.sqrt(igl.point_mesh_squared_distance(
        samples[mask], surface.vertices, surface.faces)[0])
    return mask[d>EPS],d[d>EPS]


def nearest(points, structures):
    # A real vertex supplies a safe upper bound. Recalculate against triangles
    # and cull boxes only if even their closest point cannot improve the bound.
    upper = cKDTree(np.vstack([obj.vertices for obj in structures.values()])).query(points)[0]
    picked = np.full(len(points),-1,dtype=int)
    dist = upper + 1.e-6
    tree = cKDTree(points)
    margin = upper.max()+1.e-5
    for j,obj in enumerate(structures.values()):
        lo,hi = obj.bounds
        idx = np.asarray(tree.query_ball_point((lo+hi)*.5, np.linalg.norm(hi-lo)*.5+margin),dtype=int)
        if not len(idx):
            continue
        offsets = np.maximum(0,np.maximum(lo-points[idx],points[idx]-hi))
        idx = idx[np.sum(offsets*offsets,axis=1) < dist[idx]**2]
        if len(idx):
            d = np.sqrt(igl.point_mesh_squared_distance(points[idx],obj.vertices,obj.faces)[0])
            idx2 = d < dist[idx]
            picked[idx[idx2]] = j
            dist[idx[idx2]] = d[idx2]
    if (picked < 0).any() or not np.isfinite(dist).all():
        raise ValueError("Incomplete reference search")
    return dist,np.array(list(structures))[picked]


def sample_routes(parts, models, label, pairs):
    keys = sorted(k for k,p in parts.items() if p["layer"] in TUBES)
    sections = {}
    samples = []
    count = 0
    for k in keys:
        m = models[k]
        samples.extend((m.vertices,m.triangles_center))
        size = len(m.vertices)+len(m.faces)
        sections[k] = slice(count,count+size)
        count += size
    points = np.vstack(samples)
    tissue = {k:models[k] for k,p in sorted(parts.items()) if p["layer"] in ("muscle","bone")}
    print(label,"points",count,"references",len(tissue),flush=True)
    dist,closest = nearest(points,tissue)
    depth = {layer:np.zeros(count) for layer in ("muscle","bone")}
    index = np.empty(count,dtype=int)
    for i,k in enumerate(keys):
        index[sections[k]]=i
    tree = cKDTree(points)
    tubes = {}
    tallies = Counter()
    for k,obj in tissue.items():
        lo,hi = obj.bounds
        indices = np.array(tree.query_ball_point((lo+hi)*.5,np.linalg.norm(hi-lo)*.5+1.e-5),dtype=int)
        if not len(indices):
            continue
        ids = indices[((points[indices]>=lo)&(points[indices]<=hi)).all(axis=1)]
        if not len(ids):
            continue
        # Winding is not a reliable solid test on open or self-intersecting
        # reference meshes. Keep these as explicit, lower-confidence signals.
        subset,d = covered(points[ids],obj)
        layer = parts[k]["layer"]
        if not len(subset):
            continue
        ids = ids[subset]
        ref = Sheet(obj)
        reliable = obj.is_volume and self_count(obj)==0
        depth[layer][ids] = np.maximum(depth[layer][ids],d)
        for i in np.unique(index[ids]):
            key = keys[i]
            if key not in tubes:
                tubes[key] = Sheet(models[key])
            mask = index[ids]==i
            n = int(mask.sum())
            maximum = int(np.argmax(d[mask]))
            position = points[ids[mask][maximum]]
            hits = intersect(tubes[key],ref)
            cross = 0 if hits is None else len(hits[0])
            note = "有表面交会" if cross else "未见表面交会，核对包埋或独立分量"
            if not reliable:
                note += "，参照非可靠闭合体，内外仅供排查"
            tallies[(layer,bool(cross),reliable)]+=1
            pairs.append([label,key,parts[key]["zh"],k,parts[k]["zh"],layer,n,cross,
                          round(float(d[mask][maximum]),5),*position.round(4),note+"，待医学审核"])
    results = {}
    for k,s in sections.items():
        region = dist[s]
        far = region.argmax()
        item = [len(region),round(float(region.min()),5),round(float(np.percentile(region,95)),5),
                round(float(region.max()),5),int((region>NOTICE).sum()),closest[s][far],
                *points[s][far].round(4)]
        for values in depth.values():
            item.extend([int((values[s]>0).sum()),round(float(values[s].max()),5)])
        results[k]=item
    print(label,"enclosure candidates",dict(tallies),flush=True)
    return results


def bone_contacts(parts,raw,models,dest):
    bones = sorted(k for k,p in parts.items() if p["layer"]=="bone")
    tubes = sorted(k for k,p in parts.items() if p["layer"] in TUBES)
    candidates = {k:Sheet(raw[k]) for k in tubes}
    moved = {k:Sheet(models[k]) for k in tubes if not np.array_equal(raw[k].vertices,models[k].vertices)}
    rows = [["管道ID","名称","骨ID","骨名","原交叉面数对","展示交叉面数对","结论"]]
    for k in bones:
        bone = Sheet(raw[k])
        if not (np.array_equal(raw[k].vertices,models[k].vertices) and
                np.array_equal(raw[k].faces,models[k].faces)):
            raise ValueError("Reference bone changed "+k)
        for b,obj in candidates.items():
            before = intersect(obj,bone)
            after = intersect(moved[b],bone) if b in moved else before
            if before is None and after is None:
                continue
            n0 = len(before[0]) if before is not None else 0
            n1 = len(after[0]) if after is not None else 0
            if not n0 and n1:
                raise ValueError("Additional bone contact "+b)
            note = "骨面相交，需核对骨孔、分支及几何冲突" if n1 else "未再见骨面交叉"
            rows.append([b,parts[b]["zh"],k,parts[k]["zh"],n0,n1,note+"，待医学审核"])
    write_rows(dest,rows)
    print("Additional bone vs tube check",len(bones)*len(tubes),
          sum(bool(r[4]) for r in rows[1:]),sum(bool(r[5]) for r in rows[1:]),flush=True)


def audit(parts, raw, models, dest, legacy=False):
    fields = ["样本数","最近 mm","P95 mm","最远 mm","远于10mm样本","最远点近邻",
              "最远点X","最远点Y","最远点Z","疑在肌内样本","肌内最深 mm","疑在骨内样本","骨内最深 mm"]
    rows = [["ID","名称","类","面分量数","最大位移 mm",
             *["原"+s for s in fields],*["展示"+s for s in fields],"结论"]]
    pairs = [["版本","ID","名称","参照ID","参照","层","疑在内部样本","交叉面数对",
              "最深 mm","X","Y","Z","结论"]]
    a = sample_routes(parts,raw,"原面",pairs)
    b = sample_routes(parts,models,"展示面",pairs)
    for k in sorted(a):
        obj = models[k]
        groups = connected_component_labels(obj.face_adjacency, node_count=len(obj.faces))
        components = len(np.unique(groups))
        move = np.linalg.norm(obj.vertices-raw[k].vertices,axis=1).max()
        note = []
        if move>10:
            note.append("既有位移超过10mm" if legacy else "位移超过10mm")
        if components>1:
            note.append("多分量")
        if b[k][4]:
            note.append("存在远离当前骨肌表面的样本")
        if b[k][9]:
            note.append("核对入肌或包埋")
        if b[k][11]:
            note.append("核对入骨或包埋")
        note.append("待医学审核")
        kind = "神经" if parts[k]["layer"]=="nerve" else "静脉" if parts[k].get("vein") else "血管"
        rows.append([k,parts[k]["zh"],kind,components,round(float(move),6),*a[k],*b[k],"，".join(note)])
    prefix = "leg-" if legacy else ""
    bone_contacts(parts,raw,models,dest/(prefix+"course-bones.csv"))
    write_rows(dest/(prefix+"course-screen.csv"),rows)
    write_rows(dest/(prefix+"course-overlaps.csv"),pairs)
    for data in (a,b):
        print(prefix,"routes",len(data),"remote, muscle, bone",
              [sum(item[i]>0 for item in data.values()) for i in (4,9,11)], flush=True)


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("directory",type=Path)
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument("--legs",action="store_true")
    mode.add_argument("--comparison",action="store_true")
    args = parser.parse_args()
    if args.legs:
        from atlas_legs import sources, decoded
        parts, raw, _ = sources()
        audit(parts,raw,decoded(raw),DEST/"leg",True)
    elif args.comparison:
        from atlas_source import ROOT
        audit(*exported(args.directory,ROOT/"comparison"),DEST/"comparison")
    else:
        audit(*exported(args.directory),DEST)

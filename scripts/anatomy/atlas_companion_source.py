"""Independent 3.0 view from the exact archive used by the right toe templates."""
from hashlib import sha256, file_digest
from pathlib import Path
import csv
import io
import json
import re
import zipfile

import igl
import numpy as np
import trimesh
from trimesh.graph import connected_component_labels

from atlas_geometry import mesh, write_rows
from atlas_relax import compact, self_count, solid, stored, to_mesh
from atlas_source import ROOT, REFERENCE, digest
from convert import simplify

INDEX = json.loads((ROOT.parent / "context/limb.json").read_text(encoding="utf8"))
ARCHIVE3 = "BodyParts3D_3.0_obj_95.zip"
BASE3 = ROOT / "comparison"
ORIGIN = dict(version="1.0", dataset="BodyParts3D 3.0", tree="20110915",
              credit=REFERENCE["credit"], source=INDEX["bodyParts3D"], license=INDEX["license"],
              notice=INDEX["bodyParts3D"]+"README_e.html", review="pending", inputs=INDEX["inputs"])


def labels(m):
    return connected_component_labels(m.face_adjacency, node_count=len(m.faces))


def deviations(a,b):
    # Bidirectional screening, not an analytic Hausdorff bound.
    values = []
    for u,v in ((a,b),(b,a)):
        points = []
        for seq in (u.vertices,u.triangles_center):
            points.append(seq[np.linspace(0,len(seq)-1,min(12000,len(seq)),dtype=int)])
        values.append(np.sqrt(igl.point_mesh_squared_distance(np.vstack(points),v.vertices,v.faces)[0]))
    all_d = np.concatenate(values)
    return float(np.percentile(all_d,99)),float(all_d.max())


def reduce_components(m, group, limit):
    # Preserve small components. Avoid collapsing a disconnected segment
    # just because it contributes little to the area of a grouped label.
    pieces = []
    fraction = min(1.,limit/len(m.faces))
    for id_ in np.unique(group):
        f = m.faces[group == id_]
        piece = mesh(*compact(m.vertices,f))
        q = simplify(piece,max(1400,int(len(f)*fraction)))
        pieces.append(q)
    new = trimesh.util.concatenate(pieces)
    return mesh(stored(new.vertices),new.faces)


def web_resolution(m, fine):
    n = len(m.faces)
    group = labels(m)
    original_count = len(np.unique(group))
    old_hits = self_count(m)
    info = dict(inputComponents=original_count, inputSelf=old_hits, inputClosed=bool(m.is_watertight))
    def result(obj, method, hits, count, p99, maximum):
        info.update(method=method, sampleP99mm=round(p99,6), sampleMaxMm=round(maximum,6),
                    components=count, selfPairs=hits, closed=bool(obj.is_watertight))
        return obj,info
    if n > 23000:
        initial = min(90000,max(18000,round(n*(.48 if fine else .30))))
        for target in sorted({initial, min(137000,round(initial*1.55)), min(192000,round(initial*2.2))}):
            if target >= .96*n:
                continue
            candidate = reduce_components(m,group,target)
            if m.is_volume and not candidate.is_volume:
                continue
            count = len(np.unique(labels(candidate)))
            if count != original_count:
                continue
            if m.is_volume and abs(candidate.volume/m.volume-1.)>.008:
                continue
            if abs(candidate.area/m.area-1.)>.035:
                continue
            hits = self_count(candidate)
            if hits > old_hits:
                continue
            a,b = deviations(m,candidate)
            if a <= (.16 if fine else .30) and b <= (.85 if fine else 1.25):
                return result(candidate,"quadric-components",hits,count,a,b)
        if m.is_volume and n>70000 and not old_hits:
            s = solid(m)
            if s.num_tri():
                for tolerance in (.23,.11,.06):
                    candidate = to_mesh(s.simplify(tolerance))
                    if len(candidate.faces) >= .96*n or not candidate.is_volume or self_count(candidate):
                        continue
                    if abs(candidate.volume/m.volume-1.)>.008 or abs(candidate.area/m.area-1.)>.035:
                        continue
                    if len(np.unique(labels(candidate)))!=original_count:
                        continue
                    a,b = deviations(m,candidate)
                    if a <= .16 and b <= (.85 if fine else 1.25):
                        return result(candidate,"manifold",0,original_count,a,b)
    return result(m,"merged",old_hits,original_count,0.,0.)


def materialize(data, fine, cache):
    stamp = sha256(Path(__file__).read_bytes()+bytes([int(fine)])+data).hexdigest()
    path = cache/(stamp+".npz")
    if path.exists():
        with np.load(path,allow_pickle=False) as d:
            return mesh(d["v"],d["f"]),json.loads(str(d["info"]))
    m = trimesh.load(io.BytesIO(data),file_type="obj",force="mesh",process=False,skip_materials=True)
    faces = len(m.faces)
    m.merge_vertices(merge_norm=True,merge_tex=True)
    m.update_faces(m.nondegenerate_faces() & m.unique_faces())
    m.remove_unreferenced_vertices()
    if not len(m.faces) or not np.isfinite(m.vertices).all():
        raise ValueError("Empty companion geometry")
    bounds = m.bounds.tolist()
    ref = mesh(stored(m.vertices[:,[0,2,1]] * [1,1,-1]),m.faces)
    view,info = web_resolution(ref,fine)
    info.update(triangles=faces, cleanedTriangles=len(ref.faces), bounds=bounds)
    np.savez(path,v=view.vertices,f=view.faces,info=json.dumps(info))
    return view,info


def load_companion(source, table, cache, dest):
    cache.mkdir(exist_ok=True,parents=True)
    for file,expected in INDEX["inputs"].items():
        with (source/file).open("rb") as handle:
            if file_digest(handle,"sha256").hexdigest() != expected:
                raise ValueError("Different 3.0 release "+file)
    with (source/"parts_list_e.txt").open(encoding="utf8") as handle:
        names = dict(list(csv.reader(handle,delimiter="\t"))[1:])
    parts, models = {},{}
    rows = [["ID","中文","源三角形","合并清理后","网页基准面","方法","分量前","分量后","原自交面数对",
             "基准自交面数对","源面闭合","基准面闭合","双向抽样 P99 mm","双向抽样最大 mm","说明"]]
    with table.open(encoding="utf8",newline="") as data, zipfile.ZipFile(source/ARCHIVE3) as z:
        for src in csv.DictReader(data,delimiter="\t"):
            item = {k:v for k,v in src.items() if v and k!="elements"}
            k, origin = item["id"],src["elements"]
            if (not re.fullmatch(r"FMA\d+",origin) or item["representation"]!=origin or k!="BP3-"+origin
                    or k in parts or not item["zh"] or names.get(origin)!=item["en"]):
                raise ValueError("Incorrect companion term "+k)
            if any(x in item["en"].split() and x!=item["side"] for x in ("left","right")):
                raise ValueError("Contradictory side "+k)
            file = ARCHIVE3[:-4]+"/"+origin+".obj"
            raw = z.read(file)
            fine = item["region"] in ("face3","jaw3","skull3")
            m,info = materialize(raw,fine,cache)
            x = np.array(info["bounds"])[:,0]
            if (item["side"]=="left" and x[1]<0) or (item["side"]=="right" and x[0]>0):
                raise ValueError("Check 3.0 side "+k)
            note = ["待医学审核"]
            if not info["closed"]:
                note.insert(0,"非闭合")
            if info["selfPairs"]:
                note.insert(0,"有自交")
            rows.append([k,item["zh"],info["triangles"],info["cleanedTriangles"],len(m.faces),info["method"],
                         info["inputComponents"],info["components"],info["inputSelf"],info["selfPairs"],
                         info["inputClosed"],info["closed"],info["sampleP99mm"],info["sampleMaxMm"],"，".join(note)])
            item.update(sources=[dict(element=origin,concept=origin,file=file,sha256=digest(raw),**info)],
                        stage="comparison",triangles=len(m.faces),review="pending")
            models[k], parts[k] = m,item
            if len(m.faces)>160000 or len(parts)%10==0:
                print("Comparison",len(parts),k,len(m.faces),info["method"],flush=True)
    if len({p["zh"] for p in parts.values()})!=len(parts):
        raise ValueError("Repeated 3.0 names")
    write_rows(dest/"sampling.csv",rows)
    print("3.0 base",len(parts),sum(len(v.faces) for v in models.values()),flush=True)
    return parts,models

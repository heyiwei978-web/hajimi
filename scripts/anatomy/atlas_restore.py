"""Recover original surface near a registered reference after an excessive trim."""
import json

import igl
import manifold3d as md
import numpy as np

from atlas_geometry import write_rows
from atlas_refine import near_preserved, references
from atlas_relax import (Sheet, clean, clearance, difference, guard, intersect, metrics,
                         prepare, self_count, solid, to_mesh)
from atlas_review import distance
from atlas_source import ROOT


def collision_free(changes, models):
    for k, q in changes.items():
        old, new = Sheet(models[k]),Sheet(q)
        for other, m in models.items():
            if other == k:
                continue
            check = changes.get(other, m)
            if (check.bounds[0]>new.hi).any() or (check.bounds[1]<new.lo).any():
                continue
            if intersect(new,Sheet(check)) is not None and intersect(old,Sheet(m)) is None:
                return False
    return True


def recover(parts, raw, models, dest):
    file = ROOT/"recoveries.json"
    if not file.exists():
        return
    refs = references(parts)
    log = [["ID","结构","邻居ID","邻居","参照ID","参照","源面 mm","初次修整 mm","恢复后 mm",
            "局部选择半径 mm","恢复体积 mm³","邻居减少体积 mm³","两面分量数","说明"]]
    for rule in json.loads(file.read_text(encoding="utf-8")):
        k,b,t = (rule[name] for name in ("id","neighbor","reference"))
        if not all(id_ in parts for id_ in [k,b,t]):
            continue
        radius = rule["radiusMm"]
        if (rule["review"]!="pending" or not 0<radius<=5 or t not in refs[k] or
                any(parts[id_]["layer"]!="muscle" for id_ in (k,b)) or parts[t]["layer"]!="bone"):
            raise ValueError("Unregistered recovery")
        a,neighbor,target = models[k],models[b],raw[t]
        d0,d1 = distance(raw[k],target),distance(a,target)
        if not d0 <= 2. < d1:
            continue
        gap = igl.point_mesh_squared_distance(raw[k].vertices,target.vertices,target.faces)[0]
        point = raw[k].vertices[gap.argmin()]
        if abs(np.sqrt(gap.min())-d0)>.001:
            raise ValueError("No pinned source vertex for recovery")
        if abs(igl.fast_winding_number(neighbor.vertices,neighbor.faces,point[None,:])[0])<.5:
            raise ValueError("Neighbour does not explain the source overlap")
        # The sphere only selects existing source tissue. It is never unioned
        # to the mesh. No extruded endpoint and no change to the reference bone.
        window = md.Manifold.sphere(radius,28).translate(point)
        patch = prepare(raw[k]) ^ window
        recovered = clean(to_mesh((solid(a)+patch).simplify(.003)))
        relieved = difference(solid(neighbor),[clearance(patch,.035)],.003)
        if relieved is None:
            raise ValueError("Incomplete recovery")
        changes = {k:recovered,b:relieved}
        for key,q in changes.items():
            old = models[key]
            if (guard(raw[key],q,self_count(old)) or metrics(q)[0]!=metrics(old)[0] or
                    q.volume/raw[key].volume < .9 or abs(q.volume-old.volume) > .005*old.volume or
                    not near_preserved(old,q,[models[ref] for ref in sorted(refs[key])])):
                raise ValueError("Shape or proximity regression "+key)
        d2 = distance(recovered,target)
        if (abs(d0-d2)>.001 or intersect(Sheet(recovered),Sheet(relieved)) is not None
                or not collision_free(changes,models)):
            raise ValueError("Do not admit a recovery with additional contacts")
        models.update(changes)
        log.append([k,parts[k]["zh"],b,parts[b]["zh"],t,parts[t]["zh"],round(d0,6),
                    round(d1,6),round(d2,6),radius,round(recovered.volume-a.volume,6),
                    round(neighbor.volume-relieved.volume,6),f"{metrics(a)[0]}/{metrics(neighbor)[0]}",
                    "恢复源面最近距离，未识别逐束止点，待医学审核"])
        print("Source recovery",k,t,d1,d2,flush=True)
    if len(log)>1:
        write_rows(dest/"recovered-areas.csv",log)

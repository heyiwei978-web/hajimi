"""Conservative, optional display-only clearance around selected ribs."""
import json

from atlas_geometry import mesh, write_rows
from atlas_refine import LocalStudy
from atlas_relax import (clearance, difference, guard, metrics, prepare, scan,
                         self_count, solid)
from atlas_source import ROOT


def fit_ribs(parts,raw,models,rejected,dest,current=None):
    path = ROOT/"thorax-fit.json"
    if not path.exists() or not any(p["stage"]=="organs" for p in parts.values()):
        return
    if current is None:
        current = scan(parts,models,include_tubes=False)
    study = LocalStudy(parts,models,current)
    rows = [["肌肉ID","名称","肋骨ID","肋骨","原交叉面数对","本轮后","本轮前体积比例",
             "本轮后体积比例","本轮前分量","本轮后分量","本轮前自交","本轮后自交","说明"]]
    for spec in json.loads(path.read_text(encoding="utf8")):
        k,ribs = spec["id"],spec["ribs"]
        if (spec["review"]!="pending" or parts[k]["layer"]!="muscle" or
                parts[k]["region"]!="thorax" or len(set(ribs))!=len(ribs) or
                not all(parts[b]["layer"]=="bone" and parts[b]["joint"]=="ribs" for b in ribs)):
            raise ValueError("Unconfirmed thoracic reference")
        if not set(ribs)<=study.relations[k]:
            raise ValueError("Source intersections changed. Review registered cuts first.")
        m = models[k]
        limit = self_count(m)
        src = solid(m) if not limit else prepare(m)
        cutters = []
        for b in ribs:
            o = models[b]
            # Do not simplify the reference rib. Offset only the disposable
            # cutting surface, leaving all visible bones and routes untouched.
            s = solid(mesh(o.vertices+o.vertex_normals*.02,o.faces))
            if not s.num_tri():
                s = clearance(prepare(o),.03)
            cutters.append(s)
        q = difference(src,cutters,.003)
        if q is None or q.volume<.90*raw[k].volume or q.volume>m.volume:
            raise ValueError("Excessive rib clearance")
        problem = guard(raw[k],q,limit)
        parts0,parts1 = metrics(m)[0],metrics(q)[0]
        if problem or parts1>parts0:
            raise ValueError(problem or "New components")
        improved,why = study.validate(k,q)
        if not set(ribs)<=improved:
            raise ValueError(why or "Incomplete separation")
        study.apply(k,q,improved)
        rejected.pop(k,None)
        count = self_count(q)
        for b in ribs:
            n = len(current[1][1][k,b][0])
            rows.append([k,parts[k]["zh"],b,parts[b]["zh"],n,0,round(m.volume/raw[k].volume,6),
                         round(q.volume/raw[k].volume,6),parts0,parts1,limit,count,
                         "仅修整展示面，避开会拉大远端间距的肋骨，待医学审核"])
        print("Intercostal",k,len(ribs),"remaining",len(study.relations[k]),flush=True)
    write_rows(dest/"rib-interfaces.csv",rows)

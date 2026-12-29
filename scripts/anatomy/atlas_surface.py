"""Separate anatomy-surface review, outside the four #248 pair types."""
import argparse
from collections import Counter
from pathlib import Path

import numpy as np
from trimesh.graph import connected_component_labels

from atlas_geometry import write_rows, write_json
from atlas_relax import Sheet, intersect, self_count
from atlas_review import exported, DEST


def envelope(parts,raw,models,dest):
    shell = "FMA7163"
    if shell not in parts:
        return
    skin = raw[shell]
    if not (np.array_equal(skin.vertices,models[shell].vertices) and
            np.array_equal(skin.faces,models[shell].faces)):
        raise ValueError("Modified body surface")
    labels = connected_component_labels(skin.face_adjacency,node_count=len(skin.faces))
    count = int(len(np.unique(labels)))
    if not skin.is_volume or self_count(skin) or count!=1:
        raise ValueError("Body surface is not a single closed mesh")
    surface = Sheet(skin)
    rows = [["ID","名称","层","分区","源面交叉面数对","展示交叉面数对","限制"]]
    totals = Counter()
    for k,p in parts.items():
        if k==shell:
            continue
        before = intersect(Sheet(raw[k]),surface)
        if (np.array_equal(raw[k].vertices,models[k].vertices) and
            np.array_equal(raw[k].faces,models[k].faces)):
            after = before
        else:
            after = intersect(Sheet(models[k]),surface)
        if before is None and after is None:
            continue
        n0 = len(before[0]) if before is not None else 0
        n1 = len(after[0]) if after is not None else 0
        if n1:
            totals[p["layer"]]+=1
        rows.append([k,p["zh"],p["layer"],p["region"],n0,n1,
                     "需区分表浅组织、开口边缘与穿插，待医学审核" if n1 else
                     "展示面未再交叉，待医学审核"])
    write_rows(dest/"skin-contacts.csv",rows)
    summary = dict(id=shell,components=count,triangles=len(skin.faces),isVolume=bool(skin.is_volume),
                   selfIntersections=0,sourceEqualsDisplay=True,screened=len(parts)-1,
                   before=sum(bool(r[4]) for r in rows[1:]),after=sum(bool(r[5]) for r in rows[1:]),
                   layers=dict(totals),review="pending")
    write_json(dest/"skin-checks.json",summary)
    print(summary,flush=True)


if __name__=="__main__":
    parser=argparse.ArgumentParser()
    parser.add_argument("directory",type=Path)
    args=parser.parse_args()
    envelope(*exported(args.directory),DEST)

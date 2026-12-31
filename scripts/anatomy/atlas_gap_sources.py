"""Check each long measurement against both its pinned OBJ and nearby surfaces.

No vertex is edited or returned as an inferred attachment or anatomical path.
"""
import argparse
import csv
import hashlib
import io
from pathlib import Path
import zipfile

import numpy as np
import trimesh

from atlas_companion_source import ARCHIVE3, INDEX
from atlas_geometry import BASE, mesh, write_json, write_rows
from atlas_landmarks import witness
from atlas_measurement_line import obstacles
from atlas_recheck import RELEASES, load_trial, read
from atlas_relax import stored
from atlas_review import DEST, exported
from atlas_source import ARCHIVE, REFERENCE, ROOT, digest


def recover(arc, part, source, name):
    """Rebuild these exact non-decimated inputs, retaining original precision."""
    pieces, records = [], []
    for item in part["sources"]:
        path = item["file"]
        if (item.get("held") or item.get("isolatedFaces") or
                path != name[:-4]+"/"+item["element"]+".obj"):
            raise ValueError("Requires separate treatment of isolated or held elements")
        data = arc.read(path)
        if digest(data) != item["sha256"]:
            raise ValueError("Unrecognised OBJ")
        p = trimesh.load(io.BytesIO(data), file_type="obj", force="mesh",
                         process=False, skip_materials=True)
        before = len(p.faces)
        if before != item["triangles"] or not np.isfinite(p.vertices).all():
            raise ValueError("Unexpected OBJ contents")
        p.merge_vertices(merge_tex=True, merge_norm=True)
        valid = p.nondegenerate_faces()
        unique = p.unique_faces()
        p.update_faces(valid & unique)
        p.remove_unreferenced_vertices()
        records.append(dict(element=item["element"], sha256=item["sha256"], triangles=before,
                            degenerate=int((~valid).sum()), duplicate=int((valid & ~unique).sum())))
        pieces.append(p)
    q = trimesh.util.concatenate(pieces)
    model = mesh(q.vertices[:, [0, 2, 1]] * [1, 1, -1], q.faces)
    if (not np.array_equal(stored(model.vertices), source.vertices)
            or not np.array_equal(model.faces, source.faces)):
        raise ValueError("Source not exactly reproduced by the specified OBJ")
    return model, records


def selections(tag, checks):
    path = DEST / RELEASES[tag].relative_to(ROOT) / "target-distances.csv"
    with path.open(encoding="utf-8-sig", newline="") as f:
        baseline = list(csv.reader(f))[1:]
    result = []
    seen = set()
    for row, rec in zip(baseline, checks, strict=True):
        key = (rec["a"], rec["b"])
        if (key != (row[0], row[2]) or key in seen or rec["source"] != float(row[5])
                or rec["baseline"] != float(row[6]) or rec["review"] != "pending"
                or not np.isfinite(rec["distance"]) or rec["distance"] < 0):
            raise ValueError("Inconsistent or stale target measurement")
        seen.add(key)
        if rec["distance"] > 2.:
            result.append(rec)
    return result


def geometry(scene, a, b, expected, points=None):
    w = witness(scene[a], scene[b])
    if w["distance"] != expected or w["hits"] or (points is not None and w["points"] != points):
        raise ValueError("Recheck measurement "+a+" "+b)
    return w


def audit(tag, archive, selection, models, candidates, evidence):
    name, expected = ((ARCHIVE, REFERENCE["inputs"][ARCHIVE]) if tag == "4.0"
                      else (ARCHIVE3, INDEX["inputs"][ARCHIVE3]))
    with archive.open("rb") as handle:
        if hashlib.file_digest(handle, "sha256").hexdigest() != expected:
            raise ValueError("Wrong source release")
    spec = read(selection/"candidates.json")
    parts, raw, display = exported(models, RELEASES[tag])
    trial, _ = load_trial(candidates, display, tag, spec)
    file = evidence/("anchors-"+tag+".json")
    cases = selections(tag, read(file)["targets"])
    keys = sorted({k for r in cases for k in (r["a"], r["b"])})
    obj, inputs = {}, {}
    with zipfile.ZipFile(archive) as arc:
        for k in keys:
            obj[k], inputs[k] = recover(arc, parts[k], raw[k], name)
    print(tag, len(cases), "measurements,", len(keys), "parts matched", flush=True)
    rows = []
    for r in cases:
        a, b = r["a"], r["b"]
        w = witness(obj[a], obj[b])
        if w["hits"] or w["distance"] <= 2.:
            raise ValueError("Reassess change of measurement threshold after OBJ conversion")
        rows.append(dict(a=a, b=b, obj=w, review="pending"))
    for field, prop, scene in (("raw", "source", raw), ("display", "baseline", display),
                               ("trial", "distance", trial)):
        visible = {k: m for k, m in scene.items() if parts[k]["layer"] != "skin"}
        valid = {}
        for r, output in zip(cases, rows, strict=True):
            a, b = r["a"], r["b"]
            item = geometry(scene, a, b, r[prop], r["points"] if field == "trial" else None)
            item["others"] = obstacles(a, b, item["points"], visible, valid)
            output[field] = item
        print(tag, field, "other structures", sum(len(x[field]["others"]) for x in rows), flush=True)
    data = dict(edition=tag, manifest=spec["manifests"][tag], archive=expected, anchors=digest(file.read_bytes()),
                candidates=digest((candidates/("candidates-"+tag+".json")).read_bytes()),
                excludedLayers=["skin"], inputs=inputs, rows=rows, review="pending")
    return parts, data

def tables(parts, report, path):
    cases = [["版本", "结构 A", "名称 A", "结构 B", "名称 B", "OBJ mm", "原始 GLB mm",
              "原展示 mm", "候选 mm", "候选测线横交其他结构", "其中有内部区间的结构",
              "候选测线其他结构 ID", "候选测线其他结构名称", "限制"]]
    cross = [["版本", "结构 A", "名称 A", "结构 B", "名称 B", "阶段", "线长 mm", "其他结构", "名称",
              "层", "横交位置距 A 端 mm", "闭合体区间距 A 端 mm", "共面候选面", "限制"]]
    tag = report["edition"]
    for row in report["rows"]:
        a, b = row["a"], row["b"]
        pair = [tag, a, parts[a]["zh"], b, parts[b]["zh"]]
        stages = {"raw": "原始", "display": "原展示", "trial": "候选"}
        others = row["trial"]["others"]
        crossed = [x["id"] for x in others if x["cuts"]]
        occupied = [x["id"] for x in others if x["intervals"]]
        cases.append([*pair, *(row[k]["distance"] for k in ("obj", *stages)),
                      len(crossed), len(occupied), " ".join(x["id"] for x in others),
                      "、".join(parts[x["id"]]["zh"] for x in others), "两面最短测线，待医学审核"])
        for k, label in stages.items():
            for other in row[k]["others"]:
                key = other["id"]
                ranges = " ".join(str(i)+" 至 "+str(j) for i, j in other["intervals"])
                cross.append([*pair, label, row[k]["distance"], key, parts[key]["zh"], parts[key]["layer"],
                              " ".join(map(str, other["cuts"])), ranges, other["coplanarCandidates"],
                              "几何测量，待医学审核" if other["solid"] else "仅表面筛查，待医学审核"])
    write_rows(path/("gaps-"+tag+".csv"), cases)
    write_rows(path/("intersections-"+tag+".csv"), cross)
    write_json(path/("gaps-"+tag+".json"), report)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    for field in ("archive4", "archive3", "selection", "models", "candidates", "evidence", "destination"):
        parser.add_argument(field, type=Path)
    args = parser.parse_args()
    if args.destination.resolve().is_relative_to(BASE):
        raise ValueError("Keep evidence outside the site tree")
    args.destination.mkdir(parents=True)
    for version, src in [("4.0", args.archive4), ("3.0", args.archive3)]:
        tables(*audit(version, src, args.selection, args.models, args.candidates, args.evidence), args.destination)

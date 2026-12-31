"""Cross-check element names without importing a 4.3 label into 4.0."""
import argparse
from collections import defaultdict
from hashlib import file_digest
from pathlib import Path
import re
import zipfile

import numpy as np

from atlas_geometry import BASE, mesh, write_json, write_rows
from atlas_identity import same_surface
from atlas_recheck import read
from atlas_relax import stored
from atlas_segments import INDEX, parse_obj, validate_index
from atlas_source import ARCHIVE, REFERENCE, ROOT, digest
from convert import rows


def orient_source(data):
    # Compare both the indexed OBJ positions and the stored float32 coordinates.
    # Face order and cyclic rotations can differ. Do not reverse winding,
    # interpolate, mirror or register one mesh onto another.
    lines = data.decode("utf-8").splitlines()
    pts = np.array([r.split()[1:] for r in lines if r.startswith("v ")], dtype=float)
    ids = np.array([[int(j.split("/")[0])-1 for j in f.split()[1:]]
                    for f in lines if f.startswith("f ")], dtype=np.int64)
    if (pts.ndim != 2 or pts.shape[1] != 3 or not np.isfinite(pts).all() or ids.ndim != 2
            or ids.shape[1] != 3 or ids.min() < 0 or ids.max() >= len(pts)):
        raise ValueError("Invalid comparison surface")
    vertices, inv = np.unique(pts[:, [0, 2, 1]] * [1, 1, -1], axis=0, return_inverse=True)
    triangles = inv.reshape(-1)[ids]
    keep = (np.diff(np.sort(triangles, axis=1), axis=1) != 0).all(axis=1)
    return mesh(vertices, triangles[keep]), int((~keep).sum())


def verify_disposition(item, by_id, header, mapping, body):
    k, index = item["id"], item["element"]
    paired = by_id.get(k)
    same = (index in mapping[item["fma"], "is_a"])
    parent = (index in mapping[item["fma"], "part_of"])
    if not (same or parent):
        raise ValueError("No source association " + index)
    side = re.search(r"\b(left|right)\b", item["en"], re.I)
    if not same:
        if not parent or header != "FMA 3.0 part_of":
            raise ValueError("Unsupported collective header")
        required = "group-conflict"
    elif not side:
        required = "unsided"
    else:
        x = body.vertices[:, 0] * (1 if side.group().lower() == "left" else -1)
        required = "reference" if x.min() >= 0 else "side-conflict"
    if (item["review"] != "pending" or not item["zh"].strip() or required != item["status"]
            or k != "BP43-" + index or bool(paired) != (required == "reference")):
        raise ValueError("Incorrect inclusion " + index)
    if paired and (paired["mode"] != "primary" or paired["region"] != "leg" or any(
            paired[field] != item[field] for field in
            ("zh", "en", "id", "rep", "fma", "element", "bytes", "file", "sha256", "review"))):
        raise ValueError("Incorrect reference association " + k)
    return dict(isA=same, partOf=parent)


def check_archive(source, archive):
    for name in ("isa_parts_list_e.txt", "isa_element_parts.txt", ARCHIVE):
        with (archive if name == ARCHIVE else source / name).open("rb") as stream:
            if file_digest(stream, "sha256").hexdigest() != REFERENCE["inputs"][name]:
                raise ValueError("Changed 4.0 input " + name)
    labels = {k: (bp, label) for k, bp, label in rows(source / "isa_parts_list_e.txt")}
    members = {(k, element) for k, _, element in rows(source / "isa_element_parts.txt")}
    return labels, members


def match_older(item, data, labels, members):
    x, old = item["element"], item["older"]
    fields = dict(re.findall(r"^# ([^:\n]+?)[ \t]*:[ \t]*([^\n]*)", data[:1200].decode("utf8"), re.M))
    rep = fields.get("Representation ID")
    if (fields.get("Compatibility version") != "4.0" or fields.get("File ID") != x
            or fields.get("Build-up logic") != "FMA 3.0 is_a" or fields.get("Concept ID") != old
            or fields.get("English name") != item["olderName"] or (old, x) not in members
            or old not in labels or labels[old][0] != rep
            or labels[old][1].casefold() != item["olderName"].casefold()):
        raise ValueError("Changed 4.0 name or grouping " + x)
    return rep


def build(selection, reference, source, archive, destination):
    if any(destination.resolve().is_relative_to(p.resolve()) for p in [BASE, selection, reference, source]):
        raise ValueError("Separate output directory required")
    src, spec = selection / "lower-sources.json", selection / "segments.json"
    study, series = read(src), read(spec)
    data = (reference / "FMA2Obj.txt").read_bytes()
    validate_index(series, data)
    mapping = defaultdict(set)
    for line in data.decode("utf-8").splitlines():
        if line and not line.startswith("#"):
            key, group, fjs = line.split("\t")
            mapping[key, group].update(fjs.split("+"))
    view = {p["id"]: p for p in series["models"] if p["region"] == "leg" and p["layer"] != "bone"}
    elements = {r["element"] for r in study["models"]}
    if (study["review"] != "pending" or len(elements) != len(study["models"])
            or not all(re.fullmatch(r"FJ\d+", k) for k in elements)
            or {x["id"] for x in study["models"] if x["status"] == "reference"} != set(view)):
        raise ValueError("Repeated or missing elements")
    labels, members = check_archive(source, archive)
    main = read(ROOT / "manifest.json")
    used = {p["element"]: (row["id"], bool(p.get("held"))) for row in main["parts"] for p in row["sources"]}
    results = []
    with zipfile.ZipFile(archive) as z:
        for r in study["models"]:
            k = r["element"]
            legacy = z.read(ARCHIVE[:-4]+"/"+k+".obj")
            rep = match_older(r, legacy, labels, members)
            content = (reference / "obj" / (k + ".obj")).read_bytes()
            body, skipped, header = parse_obj(r, content)
            links = verify_disposition(r, view, header, mapping, body)
            old, omitted = orient_source(legacy)
            current, n = orient_source(content)
            identical = same_surface(old, current)
            encoded = same_surface(mesh(stored(old.vertices), old.faces), body)
            if not encoded or n != skipped:
                raise ValueError("Sources do not match " + k)
            before, held = used.get(k, ("", False))
            if before and r["older"] != before:
                raise ValueError("Contradictory manifest element " + k)
            results.append(dict(**r, **links, oldRep=rep, oldSha256=digest(legacy),
                                sourceTriangles=len(current.faces), vertices=len(current.vertices),
                                skipped=[omitted, skipped], sameIndexed=identical, sameStored=encoded,
                                conceptChanged=r["older"] != r["fma"], basePart=before, held=held))
    metadata = dict(review="pending", definition=digest(src.read_bytes()), segments=digest(spec.read_bytes()),
                    archive=REFERENCE["inputs"][ARCHIVE], tree=INDEX, rows=results)
    status = {"reference": "4.3 独立参照", "side-conflict": "侧别冲突，隔离",
              "group-conflict": "文件头与组合层级不同，隔离", "unsided": "未注明侧别，不归侧"}
    table = [["来源号", "4.0 编号", "4.0 英文名", "4.0 表示号", "主版使用", "主版隔离",
              "4.3 编号", "4.3 英文名", "4.3 表示号", "中文对照", "4.3 is_a 包含",
              "4.3 part_of 包含", "版本间编号变化", "原始索引面一致", "存储精度一致",
              "4.0 重复索引面", "4.3 重复索引面", "对照范围", "状态"]]
    for x in results:
        table.append([x["element"], x["older"], x["olderName"], x["oldRep"], x["basePart"], x["held"],
                      x["fma"], x["en"], x["rep"], x["zh"], x["isA"], x["partOf"], x["conceptChanged"],
                      x["sameIndexed"], x["sameStored"], *x["skipped"], status[x["status"]], "待医学审核"])
    write_json(destination / "matches.json", metadata)
    write_rows(destination / "matches.csv", table)
    print("Files, same original positions and oriented faces, same stored, concept changes",
          len(results), sum(x["sameIndexed"] for x in results), sum(x["sameStored"] for x in results),
          sum(x["conceptChanged"] for x in results))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    for key in ("selection", "reference", "source", "archive", "destination"):
        parser.add_argument(key, type=Path)
    build(*vars(parser.parse_args()).values())

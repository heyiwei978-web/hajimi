"""Export a separate neural comparison with its source components intact."""
import argparse
import gzip
from pathlib import Path

import numpy as np
import trimesh

from atlas_geometry import BASE, mesh, write_json, write_rows
from atlas_recheck import read
from atlas_segments import CREDIT, TERMS, INDEX, digest, parse_obj, read_glb, validate_index
from atlas_spine_geometry import confirm, describe_fragments, geometry, repair, surface_parts
from convert import encode_glb


NOTICE = ("Independent 4.3 review. Coordinates converted to metres, axes X/Z/-Y, equal positions indexed, "
          "repeated-index faces omitted. Comparisons separate the main source component and fragments. "
          "Cleaned versions resolve self-intersections by union, retaining separate coincident vertices. "
          "No paths interpolated.")


def verify_rules(spec, reference, records):
    validate_index(spec, records, organ_context=True)
    ids = {m["id"] for m in spec["models"]}
    repairs = set(spec["repairs"])
    active = {m["id"] for m in reference["models"]}
    if (spec["review"] != "pending" or reference["mapSHA256"] != INDEX or ids & active or not repairs
            or not ids or not repairs <= ids
            or any(spec[k] != reference[k] for k in ("dataset", "credit", "license", "commit", "source"))
            or any(p["layer"] not in ("bone", "nerve", "organ") or p["region"] != "spine"
                   or p["isolateFaces"] or p["mode"] not in ("primary", "comparison")
                   or (p["id"] in repairs) != (p["layer"] == "nerve")
                   or p["id"] in repairs and p["mode"] != "primary" for p in spec["models"])):
        raise ValueError("Spinal comparisons require independent, registered sources")


def store_model(folder, m, item, mode):
    k = item["id"]
    title = CREDIT + " " + TERMS + " " + NOTICE + " View: " + mode
    if mode == "adjusted":
        title += ". The principal sheet was subdivided and locally translated by axial section for bone clearance."
    glb = encode_glb({k: mesh(m.vertices / 1000., m.faces)}, title)
    data = gzip.compress(glb, compresslevel=9, mtime=0)
    dest = folder / (digest(data) + ".glb.gz")
    with dest.open("xb") as stream:
        stream.write(data)
    stored = dest.read_bytes()
    if data != stored or gzip.decompress(stored) != glb:
        raise ValueError("Spine pack round trip failed")
    actual = read_glb(gzip.decompress(stored), {k: m})[k]
    metadata = dict(node=k, asset=dest.name, layer=item["layer"], view=mode, review="pending",
                    glbBytes=len(glb), glbSha256=digest(glb), gzipBytes=len(stored), gzipSha256=digest(data),
                    bounds=np.round(actual.bounds / 1000., 9).tolist(), faces=len(actual.faces))
    return metadata, actual


def result_hash(m):
    return digest(m.vertices.astype("<f8").tobytes() + m.faces.astype("<i8").tobytes())


def one_model(item, rule, blob, out):
    m, omitted, scheme = parse_obj(item, blob)
    views, loaded = {}, {}

    def put(name, body):
        views[name], loaded[name] = store_model(out, body, item, name)
        return loaded[name]

    raw = put("original", m)
    report = dict(**item, repeatedIndexFaces=omitted, scheme=scheme, views=views)
    if not rule:
        stats = geometry(raw)
        if not stats["closed"] or stats["selfIntersections"] or stats["components"] != 1:
            raise ValueError("Invalid fixed context")
        report["geometry"] = stats
        return report, loaded, []
    body, others = surface_parts(raw)
    main = put("principal", body) if others else body
    if others:
        put("fragments", trimesh.util.concatenate(others))
    result = repair(main, rule["tolerance"])
    fixed = put("cleaned", result)
    if result_hash(fixed) != rule["resultSHA256"]:
        raise ValueError("Different repaired coordinates, faces or winding")
    proof = confirm(raw, main, others, fixed, rule)
    rows, fragments = describe_fragments(others, fixed)
    if fragments and geometry(loaded["fragments"]) != {k: v for k, v in fragments.items() if k != "deviation"}:
        raise ValueError("Unmatched source fragments")
    for row in rows:
        row["owner"] = item["id"]
    report.update(geometry=proof, fragments=fragments, repair=rule)
    return report, loaded, rows


def build(selection, source, reference, destination):
    if destination.exists() or any(destination.resolve().is_relative_to(d.resolve())
                                   for d in (BASE, selection, source, reference)):
        raise ValueError("Use a new separate destination")
    path = selection / "spine.json"
    existing = reference / "segments.json"
    spec = read(path)
    verify_rules(spec, read(existing), (source / "FMA2Obj.txt").read_bytes())
    folder = destination / "objects"
    folder.mkdir(parents=True)
    objects, rows = [], []
    for item in spec["models"]:
        blob = (source / "obj" / (item["element"] + ".obj")).read_bytes()
        report, _, fragments = one_model(item, spec["repairs"].get(item["id"]), blob, folder)
        objects.append(report)
        rows.extend(fragments)
        print(item["id"], item["zh"], len(report["views"]), flush=True)
    index = dict(**{k: spec[k] for k in ("dataset", "source", "commit", "license", "licenseUrl", "credit",
                                         "review", "sources", "mapSHA256")},
                 models=objects, changes=NOTICE, fragments=rows,
                 definition=digest(path.read_bytes()), reference=digest(existing.read_bytes()))
    write_json(destination / "spine.json", index)
    write_rows(destination / "fragments.csv", [
        ["源标识", "原分量", "三角面", "表面积 mm²", "自交", "几何闭合体", "至修整主片最远样点 mm", "复核"]] +
        [[r["owner"], r["component"], r["faces"], r["areaMm2"], r["selfIntersections"],
          r["closed"], r["maximum"], "单列，待医学审核"] for r in rows])
    files = [b for m in objects for b in m["views"].values()]
    print("Independent files, packs, bytes", len(objects), len(files), sum(v["gzipBytes"] for v in files))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    for name in ("selection", "source", "reference", "destination"):
        parser.add_argument(name, type=Path)
    build(**vars(parser.parse_args()))

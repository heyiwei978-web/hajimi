"""Supplementary 4.0 vessel elements for a separate local inspection layer."""
import gzip
import json
import re

import numpy as np
import trimesh

from atlas_geometry import BASE, mesh
from atlas_relax import self_count
from atlas_segments import components, read_glb
from atlas_source import ARCHIVE, REFERENCE, ROOT, digest, load
from convert import encode_glb


def source_set(source, archive, folder):
    """Only unused 4.0 element IDs, including checks against held elements."""
    content = (ROOT / "manifest.json").read_bytes()
    base = json.loads(content)
    rules = json.loads((folder / "branch-controls.json").read_text(encoding="utf-8"))
    if (rules["manifest"] != digest(content) or rules["archive"] != REFERENCE["inputs"][ARCHIVE]
            or rules["review"] != "pending"):
        raise ValueError("Unexpected 4.0 release")
    by_element = {}
    parts, meshes = load(source, archive, ["branches"], selection_root=folder,
                         component_sources=by_element)
    validate(parts, base["parts"])
    for key, item in parts.items():
        rebuilt = trimesh.util.concatenate([by_element[s["element"]] for s in item["sources"]])
        if (not np.array_equal(rebuilt.vertices, meshes[key].vertices)
                or not np.array_equal(rebuilt.faces, meshes[key].faces)):
            raise ValueError("Element membership mismatch " + key)
    return base, rules, parts, by_element


def validate(parts, existing):
    used = {s["element"] for p in existing for s in p["sources"]}
    taken = {x["id"] for x in existing}
    names = {x["zh"] for x in existing}
    for k, item in parts.items():
        if (k in taken or not re.fullmatch(r"FMA\d+", k)
                or item["id"] != k or item["review"] != "pending"
                or item["layer"] != "vessel" or type(item["vein"]) is not bool
                or item["side"] not in ("left", "right", "both", "midline")
                or item["zh"] in names or not item["zh"].strip() or not item["en"].strip()
                or not item["sources"]):
            raise ValueError("Unverified vessel label " + k)
        for side, label in (("left", "左"), ("right", "右")):
            if ((side == item["side"]) != item["zh"].startswith(label)
                    or (side == item["side"]) != (side in item["en"].split())):
                raise ValueError("Inconsistent side " + k)
        for source in item["sources"]:
            fid = source["element"]
            if (fid in used or source.get("held") or source.get("isolatedFaces")
                    or source["headerVersion"] != "4.0" or source["concept"] != k
                    or source["representation"] != item["representation"]):
                raise ValueError("Reused or unmatched element " + fid)
            used.add(fid)
        names.add(item["zh"])


def split_element(item, element, body, isolated):
    """Keep all fragments. An explicit face-count inventory gates exclusions."""
    meshes, objects = {}, []
    pieces = components(body)
    held = sorted(isolated)
    # IDs retain both the concept and source element. The ordinal is
    # local to the pinned file, independent of the other selected files.
    pieces.sort(key=lambda x: (-len(x.faces), *x.bounds.ravel()))
    for i, sub in enumerate(pieces, 1):
        fid = item["id"] + "-" + element + "-" + str(i)
        count = len(sub.faces)
        lo, hi = sub.bounds[:, 0]
        side = "right" if hi < 0 else "left" if lo > 0 else "crossing"
        if item["side"] in {"right", "left"} and side not in {"crossing", item["side"]}:
            raise ValueError("Opposite component " + fid)
        issues = self_count(sub)
        isolate = count in held
        if isolate:
            held.remove(count)
            if count > 32 or sub.area > .001 * body.area:
                raise ValueError("Substantial hidden component " + fid)
        elif not sub.is_volume or issues or count <= 32:
            raise ValueError("Unreviewed fragment " + fid)
        objects.append(dict(id=fid, element=element, isolated=isolate, faces=count, side=side,
                            volume=bool(sub.is_volume), selfIntersections=issues,
                            bounds=np.round(sub.bounds, 6).tolist()))
        meshes[fid] = sub
    if (held or sum(p["faces"] for p in objects) != len(body.faces)
            or not any(not p["isolated"] for p in objects)):
        raise ValueError("Unresolved fragment inventory " + element)
    return objects, meshes


def export_one(path, item, by_element, holds, credit):
    objects, nodes = [], {}
    for source in item["sources"]:
        fid = source["element"]
        entries, subset = split_element(item, fid, by_element[fid], holds.pop(fid, []))
        nodes.update(subset)
        objects.extend(entries)
    meters = {k: mesh(m.vertices / 1000, m.faces) for k, m in nodes.items()}
    glb = encode_glb(meters, credit)
    compressed = gzip.compress(glb, compresslevel=9, mtime=0)
    file = digest(compressed) + ".glb.gz"
    target = path / file
    if not target.exists():
        with target.open("xb") as stream:
            stream.write(compressed)
    saved = target.read_bytes()
    if compressed != saved or gzip.decompress(saved) != glb:
        raise ValueError("Conflicting supplemental object " + item["id"])
    values = read_glb(gzip.decompress(saved), nodes)
    main = trimesh.util.concatenate([values[o["id"]] for o in objects if not o["isolated"]])
    result = dict(**item, objects=objects, asset=file, glbSha256=digest(glb), glbBytes=len(glb),
                  gzipSha256=digest(compressed), gzipBytes=len(saved),
                  elements=[p["element"] for p in item["sources"]],
                  bounds=np.round(main.bounds/1000, 9).tolist(), groupIntersections=self_count(main))
    return result, main, values


def build_surfaces(source, archive, selection, dest):
    if any(dest.resolve().is_relative_to(p.resolve()) for p in (BASE, source, selection)):
        raise ValueError("Write supplemental surfaces outside the site and source")
    base, rules, parts, elements = source_set(source, archive, selection)
    files = dest / "objects"
    files.mkdir(exist_ok=True, parents=True)
    credit = base["credit"] + " " + base["license"] + " " + (
        "Supplementary 4.0 source surfaces. Converted axes and units, merged repeated vertices, "
        "omitted duplicate or degenerate faces and separated disconnected components for review.")
    holds = rules["isolated"].copy()
    assets, groups, values = [], {}, {}
    for k, item in parts.items():
        model, groups[k], slices = export_one(files, item, elements, holds, credit)
        assets.append(model)
        values.update(slices)
    if holds:
        raise ValueError("Unused fragment rules")
    result = dict(review="pending", manifest=rules["manifest"], archive=rules["archive"],
                  dataset=base["dataset"], license=base["license"], credit=credit, models=assets)
    return result, groups, values

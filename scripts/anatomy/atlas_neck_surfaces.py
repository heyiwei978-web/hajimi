"""Separate, unwarped 3.0 hyoid-region controls for tendon review."""
import csv
import gzip
from hashlib import file_digest
import io
import re
import zipfile

import numpy as np
import trimesh

from atlas_companion_source import ARCHIVE3, INDEX, ORIGIN
from atlas_geometry import mesh
from atlas_relax import self_count, stored
from atlas_segments import components, read_glb
from atlas_source import digest
from convert import encode_glb

CREDIT = (ORIGIN["credit"] + " " + ORIGIN["license"] + " BodyParts3D 3.0. "
          "Axes converted to X/Z/-Y, millimetres to metres, repeated positions merged, "
          "duplicate or degenerate faces omitted and disconnected groups separated. "
          "No inferred attachments or mirrored parts.")


def validate(items, labels, catalog):
    ids, names = set(), set()
    for p in items:
        k, fid = p["id"], p["element"]
        if (not re.fullmatch(r"FMA\d+", fid) or k != "BP3-" + fid
                or p["review"] != "pending" or not p["zh"].strip()
                or k in ids or p["zh"] in names or not p["en"].strip()
                or labels.get(fid) != p["en"] or p["side"] not in ("left", "right", "midline")
                or p["layer"] not in ("bone", "muscle", "tendon", "cartilage")
                or p["reuse"] is not (k in catalog)):
            raise ValueError("Unverified 3.0 label " + k)
        for side, prefix in (("left", "左"), ("right", "右")):
            if ((side == p["side"]) != p["zh"].startswith(prefix)
                    or (side == p["side"]) != (side in p["en"].split())):
                raise ValueError("Laterality mismatch " + k)
        if p["reuse"] and any(p[x] != catalog[k][x] for x in ("zh", "en", "layer", "side")):
            raise ValueError("Conflicting existing part " + k)
        if p["layer"] == "tendon" and (p["en"] != p["side"] + " intermediate tendon"
                                      or p["zh"] not in ("右中间腱（原名未注明所属肌）", "左中间腱（原名未注明所属肌）")):
            raise ValueError("Unverified muscle association " + k)
        names.add(p["zh"])
        ids.add(k)


def read_surface(data):
    obj = trimesh.load(io.BytesIO(data), file_type="obj", force="mesh", process=False, skip_materials=True)
    total = len(obj.faces)
    obj.merge_vertices(merge_norm=True, merge_tex=True)
    obj.update_faces(obj.nondegenerate_faces() & obj.unique_faces())
    obj.remove_unreferenced_vertices()
    if not len(obj.faces) or not np.isfinite(obj.vertices).all():
        raise ValueError("Empty or invalid 3.0 surface")
    return mesh(stored(obj.vertices[:, [0, 2, 1]] * [1, 1, -1]), obj.faces), total


def split_nodes(k, body):
    # Vertex-connected pieces, largest by face count. Only that piece is
    # used for regional measurements. All others remain in the same GLB.
    pieces = sorted(components(body), key=lambda x: (-len(x.faces), *x.bounds.ravel()))
    if not pieces or any(len(o.faces) > 32 for o in pieces[1:]) or len(pieces[0].faces) <= 32:
        raise ValueError("Inspect major components " + k)
    nodes = {}
    for i, part in enumerate(pieces):
        key = k if not i else k + "-piece-" + str(i + 1)
        nodes[key] = part
    if sum(len(x.faces) for x in nodes.values()) != len(body.faces):
        raise ValueError("Incomplete component inventory " + k)
    return nodes


def write_pack(folder, k, body):
    nodes = split_nodes(k, body)
    meters = {key: mesh(m.vertices / 1000, m.faces) for key, m in nodes.items()}
    glb = encode_glb(meters, CREDIT)
    compressed = gzip.compress(glb, compresslevel=9, mtime=0)
    target = folder / (digest(compressed) + ".glb.gz")
    if not target.exists():
        with target.open("xb") as f:
            f.write(compressed)
    saved = target.read_bytes()
    if compressed != saved or gzip.decompress(saved) != glb:
        raise ValueError("Conflicting 3.0 control " + k)
    readback = read_glb(gzip.decompress(saved), nodes)
    pieces = [dict(id=key, isolated=key != k, faces=len(m.faces),
                   selfPairs=self_count(m), closed=bool(m.is_watertight),
                   bounds=np.round(m.bounds / 1000, 9).tolist()) for key, m in readback.items()]
    info = dict(asset=target.name, glbSha256=digest(glb), glbBytes=len(glb),
                gzipSha256=digest(saved), gzipBytes=len(saved), objects=pieces,
                bounds=pieces[0]["bounds"])
    return info, readback


def surfaces(source, folder, items, catalog, originals, display):
    for filename, expected in INDEX["inputs"].items():
        with (source / filename).open("rb") as f:
            if file_digest(f, "sha256").hexdigest() != expected:
                raise ValueError("Changed 3.0 source " + filename)
    with (source / "parts_list_e.txt").open(encoding="utf-8") as f:
        validate(items, dict(list(csv.reader(f, delimiter="\t"))[1:]), catalog)
    folder.mkdir(parents=True, exist_ok=True)
    records, whole, principal = [], {}, {}
    with zipfile.ZipFile(source / ARCHIVE3) as archive:
        for p in items:
            k = p["id"]
            member = ARCHIVE3[:-4] + "/" + p["element"] + ".obj"
            raw = archive.read(member)
            body, n = read_surface(raw)
            lo, hi = body.bounds[:, 0]
            if ((p["side"] == "left" and hi < 0) or (p["side"] == "right" and lo > 0)
                    or (p["side"] == "midline" and not lo <= 0 <= hi)):
                raise ValueError("Opposite side " + k)
            rec = dict(**p, file=member, sourceSha256=digest(raw), originalFaces=n,
                       faces=len(body.faces), selfPairs=self_count(body), closed=bool(body.is_watertight))
            if p["reuse"]:
                if (catalog[k]["sources"][0]["sha256"] != digest(raw) or len(components(body)) != 1
                        or any(not np.array_equal(body.faces, m.faces)
                               or not np.array_equal(body.vertices, m.vertices)
                               for m in (originals[k], display[k]))):
                    raise ValueError("Unverified reused geometry " + k)
                whole[k] = principal[k] = display[k]
            else:
                info, values = write_pack(folder, k, body)
                rec.update(info)
                whole[k] = trimesh.util.concatenate(list(values.values()))
                principal[k] = values[k]
            records.append(rec)
    return records, whole, principal

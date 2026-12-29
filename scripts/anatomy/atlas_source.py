"""Read only the pinned IS-A release used by the existing BodyParts3D 4.0 view."""
import csv
import hashlib
import io
import json
import re
import zipfile
from collections import defaultdict

import numpy as np
import trimesh

from atlas_geometry import BASE, mesh
from convert import rows

ROOT = BASE / "content/anatomy/body"
REFERENCE = json.loads((ROOT.parent / "manifest.json").read_text(encoding="utf-8"))
ARCHIVE = "isa_BP3D_4.0_obj_99.zip"
HOLD = json.loads((ROOT / "hold.json").read_text(encoding="utf-8"))


def digest(blob):
    return hashlib.sha256(blob).hexdigest()


def table(region):
    with (ROOT / (region + ".tsv")).open(encoding="utf-8", newline="") as src:
        return list(csv.DictReader(src, delimiter="\t"))


def load(source, archive, regions):
    inputs = {name: archive if name == ARCHIVE else source/name for name in REFERENCE["inputs"]}
    for name, path in inputs.items():
        with path.open("rb") as handle:
            if hashlib.file_digest(handle, "sha256").hexdigest() != REFERENCE["inputs"][name]:
                raise ValueError("Different source release: " + name)
    idx = {k: (bp, title) for k, bp, title in rows(inputs["isa_parts_list_e.txt"])}
    elements = defaultdict(list)
    for k, _, fj in rows(inputs["isa_element_parts.txt"]):
        elements[k].append(fj)
    meshes, parts, used = {}, {}, set()
    deferred = defaultdict(set)
    with zipfile.ZipFile(archive) as z:
        for region in regions:
            for record in table(region):
                k = record["id"]
                if not record["zh"] or k in parts or idx[k] != (record["representation"], record["en"]):
                    raise ValueError("Duplicate, unnamed or changed concept " + k)
                chosen = record["elements"].split(",")
                if not elements[k] or chosen != [fj for fj in elements[k] if fj in chosen]:
                    raise ValueError("Invalid FJ mapping " + k)
                # Some generic FMA entries include a separately indexed set of
                # children and a residual element without a finer segment name.
                # The omitted files must all resolve under more specific concepts.
                deferred[k].update(set(elements[k]) - set(chosen))
                if any(side in record["en"].split() and side != record["side"] for side in ("left", "right")):
                    raise ValueError("Side mismatch " + k)
                sources, pieces = [], []
                for fj in chosen:
                    if fj in used:
                        raise ValueError("Duplicate element " + fj)
                    used.add(fj)
                    filename = ARCHIVE[:-4] + "/" + fj + ".obj"
                    data = z.read(filename)
                    fields = dict(re.findall(r"^# ([^:\n]+?)[ \t]*:[ \t]*([^\n]*)",
                                             data[:1200].decode("utf-8"), re.M))
                    version = fields.get("Compatibility version")
                    if fields.get("File ID") != fj or version not in ("4.0", ""):
                        raise ValueError("Invalid source file " + fj)
                    if not version and (fields.get("Concept ID") or fields.get("Representation ID") or
                                        len(chosen) < 2 or record["side"] != "both"):
                        raise ValueError("Unconfirmed aggregate " + fj)
                    if fields.get("Concept ID") and fields["Concept ID"] != k:
                        raise ValueError("Unresolved OBJ concept " + fj)
                    if fields.get("Representation ID") and fields["Representation ID"] != record["representation"]:
                        raise ValueError("Unresolved representation " + fj)
                    obj = trimesh.load(io.BytesIO(data), file_type="obj", force="mesh",
                                       skip_materials=True, process=False)
                    n = len(obj.faces)
                    obj.merge_vertices(merge_tex=True, merge_norm=True)
                    obj.update_faces(obj.nondegenerate_faces() & obj.unique_faces())
                    obj.remove_unreferenced_vertices()
                    if not len(obj.faces) or not np.isfinite(obj.vertices).all():
                        raise ValueError("Invalid mesh " + fj)
                    bounds = np.asarray([float(x) for x in re.findall(r"-?\d+(?:\.\d+)?", fields["Bounds(mm)"])])
                    if not np.allclose(bounds, obj.bounds.ravel(), atol=1.5):
                        raise ValueError("Incorrect mm bounds " + fj)
                    sources.append(dict(element=fj, file=filename, sha256=digest(data),
                                        headerVersion=version or None,
                                        concept=fields.get("Concept ID") or None,
                                        representation=fields.get("Representation ID") or None,
                                        triangles=n, bounds=obj.bounds.tolist()))
                    if fj in HOLD:
                        if HOLD[fj]["id"] != k:
                            raise ValueError("Hold changed: " + fj)
                        sources[-1]["held"] = HOLD[fj]["reason"]
                        continue
                    x = obj.bounds[:, 0]
                    if (record["side"] == "right" and x[0] > 0) or (record["side"] == "left" and x[1] < 0):
                        raise ValueError("Contralateral element: " + fj)
                    pieces.append(obj)
                if not pieces or not any(s["concept"] == k and s["headerVersion"] == "4.0" for s in sources):
                    raise ValueError("No verified elements in " + k)
                obj = trimesh.util.concatenate(pieces)
                v = obj.vertices[:, [0, 2, 1]] * [1, 1, -1]
                meshes[k] = mesh((v/1000).astype("<f4").astype(float)*1000, obj.faces)
                parts[k] = {key: value for key, value in record.items() if value and key != "elements"}
                parts[k].update(sources=sources, review="pending", triangles=len(obj.faces), stage=region)
                if record["layer"] == "vessel":
                    parts[k]["vein"] = bool(re.search(r"\b(vein|veins|venous|vena|sinus|venae)\b", record["en"]))
    for k, missing in deferred.items():
        if missing:
            resolved = {s["element"] for p in parts.values() for s in p["sources"]
                        if s["concept"] == p["id"] and p["id"] != k}
            if not missing.issubset(resolved):
                raise ValueError("Incomplete aggregate mapping " + k)
            parts[k]["separateElements"] = sorted(missing)
    return parts, meshes

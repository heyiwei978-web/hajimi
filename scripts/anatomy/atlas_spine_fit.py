"""Generate and recheck one separately selectable display-only spinal patch."""
import gzip
import io
import re

import numpy as np
import trimesh

from atlas_bone_fit import tips
from atlas_geometry import mesh
from atlas_relax import stored
from atlas_section_shift import layers, displacement, verify_shift, sections
from atlas_segments import CREDIT, TERMS, components, digest, parse_obj, read_glb
from atlas_spine import NOTICE, result_hash, store_model
from atlas_spine_geometry import surface_parts
from convert import encode_glb


def unpack(folder, record):
    sha = record["gzipSha256"]
    if (not re.fullmatch("[0-9a-f]{64}", sha) or record["asset"] != sha + ".glb.gz"
            or record["review"] != "pending"):
        raise ValueError("Unrecognized source pack")
    data = (folder / "objects" / record["asset"]).read_bytes()
    if digest(data) != sha or len(data) != record["gzipBytes"]:
        raise ValueError("Changed compressed pack")
    payload = gzip.decompress(data)
    if digest(payload) != record["glbSha256"] or len(payload) != record["glbBytes"]:
        raise ValueError("Changed uncompressed pack")
    return payload


def load_component(m, folder, item):
    """Use all and only non-isolated components of one registered reference."""
    pieces = components(m)
    expected = {}
    active = []
    pending = list(item["isolateFaces"])
    for i, (piece, obj) in enumerate(zip(pieces, item["objects"], strict=True), 1):
        node = item["id"] + "-" + str(i)
        held = len(piece.faces) in pending
        if (node != obj["id"] or held != obj["isolated"] or len(piece.faces) != obj["faces"]
                or len(piece.vertices) != obj["vertices"]):
            raise ValueError("Changed reference components")
        expected[node] = piece
        if held:
            pending.remove(len(piece.faces))
        else:
            active.append(node)
    loaded = read_glb(unpack(folder, item), expected)
    if pending or not active:
        raise ValueError("Missing or unexpected isolated component")
    return trimesh.util.concatenate([loaded[k] for k in active])


def view(folder, record, item, mode, expected=None):
    data = unpack(folder, record)
    k = item["id"]
    if record["node"] != k or record["view"] != mode or record["layer"] != item["layer"]:
        raise ValueError("Wrong model or display state")
    if expected is not None:
        m = read_glb(data, {k: expected})[k]
    else:
        scene = trimesh.load(io.BytesIO(data), file_type="glb", process=False)
        transform, key = scene.graph[k]
        if set(scene.graph.nodes_geometry) != {k} or not np.array_equal(transform, np.eye(4)):
            raise ValueError("Unexpected model nodes")
        obj = scene.geometry[key]
        m = mesh(np.array(obj.vertices, dtype=float)*1000., obj.faces)
    if (len(m.faces) != record["faces"] or np.round(m.bounds/1000., 9).tolist() != record["bounds"]
            or not np.isfinite(m.vertices).all()):
        raise ValueError("Unexpected spinal surface")
    return m


def read_spine(folder, item, blob, repair):
    m, _, _ = parse_obj(item, blob)
    states = item["views"]
    raw = view(folder, states["original"], item, "original", m)
    if not repair:
        if set(states) != {"original"}:
            raise ValueError("Unexpected comparison on fixed structure")
        return dict(original=raw)
    main, other = surface_parts(raw)
    wanted = {"original", "cleaned"} | ({"principal", "fragments"} if other else set())
    if set(states) != wanted or repair != item["repair"]:
        raise ValueError("Unexpected neural views")
    values = dict(original=raw, principal=main)
    if other:
        values["principal"] = view(folder, states["principal"], item, "principal", main)
        values["fragments"] = view(folder, states["fragments"], item, "fragments", trimesh.util.concatenate(other))
    q = view(folder, states["cleaned"], item, "cleaned")
    if result_hash(q) != repair["resultSHA256"]:
        raise ValueError("Changed principal repair")
    values["cleaned"] = q
    return values


def sheet_normals(collection):
    """Opposite copies of one triangle have zero area-weighted vertex normals.

    Keep the source vertex order and both faces. Use the first face as a
    lighting reference only. These sheets have no anatomical outward side.
    """
    values = {}
    for k, obj in collection.items():
        if len(obj.faces) != 2 or len(obj.vertices) != 3:
            continue
        triangles = obj.triangles
        ab, ac = triangles[:, 1] - triangles[:, 0], triangles[:, 2] - triangles[:, 0]
        normals = np.cross(ab, ac)
        norm = np.linalg.norm(normals[0])
        if not norm or not np.allclose(normals[0], -normals[1], rtol=1e-10, atol=norm * 1e-10):
            raise ValueError("Invalid two-sided fragment " + k)
        values[k] = np.tile(normals[0] / norm, (3, 1))
    return values


def fragment_pack(destination, item, raw, rows):
    """Expose every retained component in one pack without touching the grouped GLB."""
    k = item["id"]
    _, pieces = surface_parts(raw["original"])
    if not pieces:
        raise ValueError("Expected comparison fragments")
    collection, table = {}, []
    for order, (part, row) in enumerate(zip(pieces, rows, strict=True), 2):
        name = k + "-small-" + str(order)
        if (row["component"] != order or row["owner"] != k or row["review"] != "pending"
                or row["faces"] != len(part.faces) or row["bounds"] != np.round(part.bounds, 6).tolist()):
            raise ValueError("Unmatched fragment " + name)
        table.append(dict(id=name, **row))
        collection[name] = part
    scaled = {name: mesh(m.vertices / 1000., m.faces) for name, m in collection.items()}
    normals = sheet_normals(scaled)
    credit = CREDIT + " " + TERMS + " " + NOTICE + " Unassigned fragments indexed separately."
    glb = encode_glb(scaled, credit + " First-face normals on two-sided sheets.", normals=normals)
    payload = gzip.compress(glb, compresslevel=9, mtime=0)
    filename = digest(payload) + ".glb.gz"
    record = dict(id=k, layer=item["layer"], objects=table, sheets=list(normals), review="pending", asset=filename,
                  glbBytes=len(glb), glbSha256=digest(glb), gzipBytes=len(payload), gzipSha256=digest(payload))
    with (destination / "objects" / filename).open("xb") as f:
        f.write(payload)
    decoded = read_glb(unpack(destination, record), collection)
    aggregate = trimesh.util.concatenate(list(decoded.values()))
    if (not np.array_equal(aggregate.vertices, raw["fragments"].vertices)
            or not np.array_equal(aggregate.faces, raw["fragments"].faces)):
        raise ValueError("Per-fragment view differs from grouped source")
    return record


def validate(rule, index):
    k, targets = rule["subject"], rule["targets"]
    if (k not in index or index[k]["layer"] != "nerve" or index[k]["mode"] != "primary"
            or rule["view"] != "cleaned" or not targets or len(set(targets)) != len(targets)
            or any(t not in index or index[t]["layer"] != "bone" or index[t]["mode"] != "primary"
                   for t in targets)
            or rule["review"] != "pending" or not rule["note"].strip()
            or any(not re.fullmatch("[a-f0-9]{64}", rule[j]) for j in ("baseline", "resultSHA256"))):
        raise ValueError("Unexpected neural target")


def fit(rule, index, shapes, destination):
    validate(rule, index)
    k = rule["subject"]
    q = shapes[k]["cleaned"]
    if result_hash(q) != rule["baseline"]:
        raise ValueError("Unexpected base coordinates or winding")
    exact, parents, h, t = layers(q, rule["heightsMm"], rule["travelMm"])
    expected = mesh(stored(exact.vertices+displacement(exact, h, t)), exact.faces)
    if result_hash(expected) != rule["resultSHA256"]:
        raise ValueError("Unexpected shifted surface")
    info, _ = store_model(destination / "objects", expected, index[k], "adjusted")
    m = view(destination, info, index[k], "adjusted", expected)
    proof = verify_shift(q, exact, m, parents, h, t)
    guards = tips(q)
    if not len(guards) or not np.array_equal(q.vertices[guards], m.vertices[guards]):
        raise ValueError("Terminal guard moved")
    slices = sections(q, m, h, t)
    proof.update(lockedTips=len(guards), sections=len(slices), contours=sum(r["contours"] for r in slices),
                 differenceMm2=max(r["differenceMm2"] for r in slices),
                 areaRatioRange=np.round(np.percentile([r["afterMm2"]/r["beforeMm2"] for r in slices],
                                                       [0., 100.]), 9).tolist())
    return m, parents, info, proof, slices

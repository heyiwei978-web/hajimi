"""Pinned, separate anatomic reference surfaces for the offline viewer only."""
import csv
import gzip
import hashlib
import io
import json
import re
from pathlib import Path

import numpy as np
import trimesh
from scipy.sparse import coo_matrix
from scipy.sparse.csgraph import connected_components

from atlas_geometry import mesh, write_json, write_rows
from atlas_relax import Sheet, intersect, self_count, stored
from atlas_identity import compare
from atlas_landmarks import witness
from atlas_network import census, export_intervals, export_sides
from atlas_neighbours import export_neighbours
from atlas_review import edge_gap
from convert import encode_glb

SOURCE = "https://github.com/olivercase/body_parts_3d_api"
COMMIT = "fd527e6f4daf732fd814314d9257df5877b844bc"
INDEX = "a199eb9cb258266768b7690f4ac2591f67d4b146c95e14046c46091c35c09385"
CREDIT = "BodyParts3D, © The Database Center for Life Science (DBCLS). CC BY-SA 2.1 Japan."
TERMS = "https://creativecommons.org/licenses/by-sa/2.1/jp/"
MODIFICATIONS = ("Coordinates converted from millimetres to glTF metres, axes X/Z/-Y. "
                 "Indexed by equal positions, duplicate-index triangles omitted. "
                 "Disconnected components separated. No inferred paths or mirroring.")


def digest(b):
    return hashlib.sha256(b).hexdigest()


def validate_index(spec, data, *, organ_context=False):
    layers = {"bone", "artery", "vein", "nerve"}
    if organ_context:
        layers.add("organ")
    if (spec["source"] != SOURCE or spec["commit"] != COMMIT or spec["credit"] != CREDIT
            or spec["dataset"] != "BodyParts3D 4.3" or spec["relations"] != "FMA 3.0"
            or spec["license"] != "CC BY-SA 2.1 JP" or spec["licenseUrl"] != TERMS
            or spec["mapSHA256"] != INDEX or digest(data) != INDEX):
        raise ValueError("Unexpected source, terms or mapping version")
    by_concept, parts_of, standalone = {}, {}, {}
    for line in data.decode("utf-8").splitlines():
        if line and not line.startswith("#"):
            code, scheme, elements = line.split("\t")
            if scheme == "is_a":
                by_concept.setdefault(code, set()).update(elements.split("+"))
                if "+" not in elements:
                    standalone.setdefault(elements, set()).add(code)
            elif scheme == "part_of":
                parts_of.setdefault(code, set()).update(elements.split("+"))
    ids, names = set(), set()
    for item in spec["models"]:
        fid, fma = item["element"], item["fma"]
        if "memberFMA" in item:
            # A collective part_of header may name a parent. Require the
            # original header AND a unique is_a singleton AND an exact
            # comparison with the separately indexed 4.0 source geometry.
            if (fid not in parts_of.get(fma, set()) or not item.get("compareWith")
                    or standalone.get(fid) != {item["memberFMA"]} or not item.get("note")
                    or item["memberFMA"] == fma or item["layer"] != "artery"):
                raise ValueError("Unsupported part_of cross-reference " + fid)
            fma = item["memberFMA"]
        if (not re.fullmatch("FJ[0-9]+M?", fid) or item["id"] != "BP43-" + fid
                or item["id"] in ids or item["zh"] in names or not item["zh"].strip()
                or item["review"] != "pending" or not re.fullmatch("BP[0-9]+", item["rep"])
                or item["layer"] not in layers
                or item["mode"] not in {"primary", "comparison", "uncertain"}
                or fid not in by_concept.get(fma, set()) or not item["en"].strip()
                or not re.fullmatch("[a-f0-9]{64}", item["sha256"])
                or not item["file"].startswith("meshes/" + fid + "_" + item["rep"] + "_" + item["fma"] + "_")
                or ".." in item["file"] or item["file"].count("/") != 1):
            raise ValueError("Invalid, repeated or unlinked entry " + fid)
        for side, initial in (("left", "左"), ("right", "右")):
            if re.search(r"\b" + side + r"\b", item["en"], re.I) and not item["zh"].startswith(initial):
                raise ValueError("Contradictory side " + fid)
        ids.add(item["id"])
        names.add(item["zh"])


def parse_obj(item, data):
    """Read only the pinned vertex and index streams. Never resolve external files."""
    if len(data) != item["bytes"] or digest(data) != item["sha256"]:
        raise ValueError("Unexpected OBJ length or digest")
    lines = data.decode("utf-8").splitlines()
    expected = {"Compatibility version": "4.3", "File ID": item["element"],
                "Representation ID": item["rep"], "Concept ID": item["fma"],
                "English name": item["en"]}
    header = dict(line[2:].split(" : ", 1) for line in lines[:10]
                  if line.startswith("# ") and " : " in line)
    if any(header.get(k) != v for k, v in expected.items()):
        raise ValueError("Header differs from source selection " + item["id"])
    if header.get("Build-up logic") not in {"FMA 3.0 is_a", "FMA 3.0 part_of"}:
        raise ValueError("Unsupported representation logic")
    coords = np.array([r.split()[1:] for r in lines if r.startswith("v ")], dtype=float)
    faces = np.array([[int(x.split("/")[0]) - 1 for x in r.split()[1:]]
                      for r in lines if r.startswith("f ")], dtype=np.int64)
    if (not np.isfinite(coords).all() or coords.ndim != 2 or coords.shape[1] != 3
            or faces.ndim != 2 or faces.shape[1] != 3 or faces.min() < 0 or faces.max() >= len(coords)):
        raise ValueError("Non-triangle or invalid OBJ")
    vertices = np.column_stack((coords[:, 0], coords[:, 2], -coords[:, 1]))
    vertices, inverse = np.unique(vertices, axis=0, return_inverse=True)
    mapped = inverse.reshape(-1)[faces]
    keep = (np.diff(np.sort(mapped, axis=1), axis=1) != 0).all(axis=1)
    return mesh(stored(vertices), mapped[keep]), int((~keep).sum()), header["Build-up logic"]


def components(m):
    f = m.faces
    graph = coo_matrix((np.ones(f.size), (f.ravel(), np.roll(f, -1, axis=1).ravel())),
                       shape=(len(m.vertices), len(m.vertices)))
    count, labels = connected_components(graph, directed=False)
    out = []
    for index in range(count):
        chosen = f[labels[f[:, 0]] == index]
        if not len(chosen):
            continue
        ids, inverse = np.unique(chosen.ravel(), return_inverse=True)
        out.append(mesh(m.vertices[ids], inverse.reshape(-1, 3)))
    return sorted(out, key=lambda p: (-p.volume, -len(p.faces)))


def read_glb(data, inputs):
    scene = trimesh.load(io.BytesIO(data), file_type="glb", process=False)
    if set(scene.graph.nodes_geometry) != set(inputs):
        raise ValueError("Unrecognized segment set")
    result = {}
    for k, src in inputs.items():
        transform, key = scene.graph[k]
        o = scene.geometry[key]
        got = mesh(np.array(o.vertices, dtype=float) * 1000, o.faces)
        if (not np.array_equal(transform, np.eye(4)) or not np.array_equal(got.faces, src.faces)
                or not np.array_equal(got.vertices, src.vertices)):
            raise ValueError("Geometry changed in round trip " + k)
        result[k] = got
    return result


def segment_file(item, data, dest, baseline=None):
    m, skipped, scheme = parse_obj(item, data)
    if "memberFMA" in item and scheme != "FMA 3.0 part_of":
        raise ValueError("Expected collective source header")
    agreement = compare(item, m, baseline) if "compareWith" in item else None
    pieces = components(m)
    isolated = list(item["isolateFaces"])
    rows, nodes = [], {}
    if not pieces or len(isolated) >= len(pieces):
        raise ValueError("No reference surface")
    for i, obj in enumerate(pieces):
        k = item["id"] + "-" + str(i + 1)
        held = len(obj.faces) in isolated
        if held:
            isolated.remove(len(obj.faces))
        issues = self_count(obj)
        if not held and (not obj.is_volume or issues):
            raise ValueError("Inspect non-solid component " + k)
        nodes[k] = obj
        rows.append(dict(id=k, isolated=held, faces=len(obj.faces), vertices=len(obj.vertices),
                         volume=bool(obj.is_volume), selfIntersections=issues,
                         bounds=np.round(obj.bounds, 6).tolist()))
    if isolated or sum(r["faces"] for r in rows) != len(m.faces):
        raise ValueError("Changed component layout")
    meters = {k: mesh(q.vertices / 1000, q.faces) for k, q in nodes.items()}
    glb = encode_glb(meters, CREDIT + " " + TERMS + " " + MODIFICATIONS)
    encoded = gzip.compress(glb, compresslevel=9, mtime=0)
    file = digest(encoded) + ".glb.gz"
    path = dest / file
    if not path.exists():
        with path.open("xb") as stream:
            stream.write(encoded)
    if path.read_bytes() != encoded or gzip.decompress(encoded) != glb:
        raise ValueError("Conflicting output or failed gzip")
    values = read_glb(glb, nodes)
    approved = [values[r["id"]] for r in rows if not r["isolated"]]
    info = dict(**item, objects=rows, scheme=scheme, repeatedIndexFaces=skipped,
                glbSha256=digest(glb), glbBytes=len(glb), gzipSha256=digest(encoded),
                gzipBytes=len(encoded), asset=file)
    if agreement is not None:
        info["sameGeometry"] = agreement
    return info, trimesh.util.concatenate(approved), values


def pair_measure(a, b):
    result = intersect(Sheet(a), Sheet(b))
    if result is not None:
        return 0., len(result[0])
    return round(float(edge_gap(a, b)), 6), 0


def measure_edges(links, info, scene):
    checks, seen = [], set()
    for row in links:
        a, b = row["a"], row["b"]
        key = frozenset([a, b])
        if a == b or key in seen or row["review"] != "pending" or not row["note"]:
            raise ValueError("Invalid review edge " + a)
        if {info[a]["mode"], info[b]["mode"]} & {"uncertain"}:
            raise ValueError("Do not attribute a side to unassigned files")
        seen.add(key)
        checks.append(dict(**row, **witness(scene[a], scene[b])))
    return checks


def study(spec_dir, src, dest, baseline=None):
    spec = json.loads((spec_dir / "segments.json").read_text(encoding="utf-8"))
    validate_index(spec, (src / "FMA2Obj.txt").read_bytes())
    out = dest / "objects"
    out.mkdir(parents=True, exist_ok=True)
    index, scene, fragments = {}, {}, {}
    for item in spec["models"]:
        data = (src / "obj" / (item["element"] + ".obj")).read_bytes()
        profile, visible, nodes = segment_file(item, data, out, baseline)
        k = item["id"]
        index[k], scene[k] = profile, visible
        fragments.update(nodes)
    print("Verified files", len(index), "components", len(fragments), flush=True)
    links = json.loads((spec_dir / "edges.json").read_text(encoding="utf-8"))
    edges = measure_edges(links, index, scene)
    table = [["ID A", "名称 A", "ID B", "名称 B", "源面距离 mm", "相交面数对", "分区", "说明", "审核"]]
    for r in edges:
        a, b = r["a"], r["b"]
        table.append([a, index[a]["zh"], b, index[b]["zh"], r["distance"], r["hits"],
                      r["group"], r["note"], "待医学审核"])
    write_rows(dest / "edges.csv", table)
    segments = [["源文件", "部件", "名称", "英文原名", "来源标识", "三角面", "几何闭合体",
                 "自交面数对", "单列孤片", "说明", "审核"]]
    for m in index.values():
        for part in m["objects"]:
            segments.append([m["element"], part["id"], m["zh"], m["en"], m["fma"], part["faces"],
                             int(part["volume"]), part["selfIntersections"], int(part["isolated"]),
                             m["note"], "待医学审核"])
    write_rows(dest / "components.csv", segments)
    network = census(index, scene, fragments, edges, dest)
    network["neighbours"] = export_neighbours(index, fragments, edges, network, dest)
    network["intervals"] = export_intervals(index, fragments, network, dest)
    network["sides"] = export_sides(index, fragments, network, dest)
    print("Surface census", network["totals"], flush=True)
    result = {**spec, "changes": MODIFICATIONS, "models": list(index.values()), "edges": edges,
              "network": network}
    write_json(dest / "segments.json", result)
    return result, scene, fragments


if __name__ == "__main__":
    import argparse
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("selection", type=Path)
    parser.add_argument("folder", type=Path)
    parser.add_argument("destination", type=Path)
    parser.add_argument("--baseline", type=Path)
    args = parser.parse_args()
    if args.destination.resolve().is_relative_to(Path(__file__).resolve().parents[2]):
        parser.error("Export outside the site checkout")
    study(args.selection, args.folder, args.destination, args.baseline)

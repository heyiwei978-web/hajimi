"""Offline-only muscle variants when inspecting additional 4.0 vessels."""
import gzip
from pathlib import Path

from atlas_branch_surfaces import build_surfaces
from atlas_candidates import export_one
from atlas_clearance import safeguards, validated_solid
from atlas_cut_sections import assess
from atlas_geometry import BASE, mesh
from atlas_recheck import load_trial, read
from atlas_relax import Sheet, difference, intersect
from atlas_review import exported
from atlas_segments import read_glb
from atlas_source import ROOT, digest
from atlas_tubes import nested


def plan(rules, parts, vessels, protected):
    """These variants cannot stack with any primary candidate or edit a tube."""
    todo = {}
    for row in rules:
        k = row["subject"]
        if (k not in parts or k in protected or k in todo or parts[k]["layer"] != "muscle"
                or not row["targets"] or k.startswith("BP3-")):
            raise ValueError("Unapproved supplemental adjustment " + k)
        ids = set()
        for target in row["targets"]:
            j, offset = target["id"], target["margin"]
            if (j in parts or j not in vessels or j in ids or type(target["triangles"]) != int
                    or target["triangles"] <= 0 or not .001 <= offset <= .06
                    or not .00001 <= row["tolerance"] <= min(.003, offset / 8)):
                raise ValueError("Invalid supplemental cutter " + j)
            ids.add(j)
        todo[k] = row
    return todo


def clearance(rule, raw, before, vessels, cache):
    """One difference from the original display for all approved obstacles."""
    tools = []
    for target in rule["targets"]:
        j, offset = target["id"], target["margin"]
        v = vessels[j]
        hits = intersect(Sheet(before), Sheet(v))
        if hits is None or len(hits[0]) != target["triangles"]:
            raise ValueError("Unexpected baseline crossing " + j)
        if (j, offset) not in cache:
            validated_solid(v)
            expanded = mesh(v.vertices + offset * v.vertex_normals, v.faces)
            cache[j, offset] = validated_solid(expanded)
        tools.append(cache[j, offset])
    body = difference(validated_solid(before), tools, rule["tolerance"])
    if body is None:
        raise ValueError("Empty difference " + rule["subject"])
    check(rule, raw, before, body, vessels)
    return body


def check(rule, raw, before, body, vessels):
    safeguards(raw, before, body)
    if body.euler_number != before.euler_number:
        raise ValueError("Changed topology " + rule["subject"])
    for target in rule["targets"]:
        v = vessels[target["id"]]
        if intersect(Sheet(body), Sheet(v)) is not None or nested(body, v):
            raise ValueError("Remaining or enclosed crossing " + target["id"])


def restore(folder, row, expected):
    """Check the encoded vertices and faces as well as both byte digests."""
    name = row["asset"]
    if (Path(name).name != name or name != row["gzipSha256"] + ".glb.gz"
            or row["node"] != "TRY-" + row["id"] or row["review"] != "pending"):
        raise ValueError("Unapproved branch candidate")
    packed = (folder / name).read_bytes()
    if (digest(packed) != row["gzipSha256"] or len(packed) != row["gzipBytes"]):
        raise ValueError("Invalid branch candidate gzip")
    glb = gzip.decompress(packed)
    if digest(glb) != row["glbSha256"] or len(glb) != row["glbBytes"]:
        raise ValueError("Invalid branch candidate GLB")
    return read_glb(glb, {row["node"]: expected})[row["node"]]


def prepare(selection, source, archive, models, trial, dest):
    if any(dest.resolve().is_relative_to(p.resolve())
           for p in [BASE, source, selection, models, trial]):
        raise ValueError("Use a separate inspection directory")
    if dest.exists() and any(dest.iterdir()):
        raise ValueError("Use a new inspection directory")
    index, vessels, nodes = build_surfaces(source, archive, selection, dest)
    catalog = read(ROOT / "manifest.json")
    parts, raw, scene = exported(models)
    spec = read(selection / "candidates.json")
    primary, protected = load_trial(trial, scene, "4.0", spec)
    tasks = plan(read(selection / "branch-cuts.json"), parts, vessels, protected)
    modified, cache, output = {}, {}, dest / "objects"
    index["primary"] = digest((trial / "candidates-4.0.json").read_bytes())
    index["variants"] = []
    for k, rule in tasks.items():
        candidate = clearance(rule, raw[k], primary[k], vessels, cache)
        item = export_one(output, catalog, k, parts[k], raw[k], primary[k], candidate)
        modified[k] = restore(output, item, candidate)
        check(rule, raw[k], primary[k], modified[k], vessels)
        item["sections"] = {
            t["id"]: assess(primary[k], modified[k], vessels[t["id"]], parts[k]["direction"], minimum=.80)
            for t in rule["targets"]
        }
        index["variants"].append(item)
    print("Supplemental vessels, variants, bytes", len(vessels), len(modified),
          sum(r["gzipBytes"] for r in index["models"] + index["variants"]), flush=True)
    return index, parts, raw, scene, primary, vessels, nodes, tasks, modified

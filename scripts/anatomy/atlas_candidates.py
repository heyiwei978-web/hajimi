"""Compile optional, content-addressed review meshes. Never rewrite a site pack."""
import argparse
import gzip
import json
from pathlib import Path

import numpy as np

from atlas_clearance import Clearance, fit
from atlas_coincident import CoincidentEdge, collapse
from atlas_component_cut import ComponentCut, clip
from atlas_coplanar import Retreat, retreat
from atlas_geometry import BASE, mesh, write_json
from atlas_grazing import Grazing, PairedGrazing, paired_shave, shave
from atlas_margin import departures
from atlas_local_clearance import LocalClearance, apply_local
from atlas_local_retreat import Partial, apply_partial
from atlas_refined import Refined, displacement, refine, setup
from atlas_regain import Recovery, restore
from atlas_relax import self_count
from atlas_review import exported
from atlas_segments import components, read_glb
from atlas_source import ROOT, digest
from atlas_vascular_fit import Offset, adjust
from convert import encode_glb


RELEASES = {"4.0": ROOT, "3.0": ROOT / "comparison"}
METHODS = {"clearance": Clearance, "recovery": Recovery, "grazing": Grazing,
           "offset": Offset, "component": ComponentCut, "paired": PairedGrazing,
           "retreat": Retreat, "refined": Refined, "partial": Partial, "local": LocalClearance,
           "coincident": CoincidentEdge}


def selection(spec, version):
    folder = RELEASES[version]
    data = (folder / "manifest.json").read_bytes()
    if spec["review"] != "pending" or digest(data) != spec["manifests"][version]:
        raise ValueError("Unexpected selection or baseline")
    catalog = json.loads(data)
    ids = {p["id"] for p in catalog["parts"]}
    rules = []
    for row in spec["rules"]:
        kind = row["kind"]
        if kind not in METHODS:
            raise ValueError("Unknown candidate method")
        if row["subject"].startswith("BP3-") != (version == "3.0"):
            continue
        keys = [row.get(k) for k in ("subject", "obstacle", "neighbor", "bone", "peer", "protect", "envelope")]
        for field in ("targets", "probes", "fixed"):
            keys.extend(row.get(field, []))
        if not all(k in ids for k in keys if k):
            raise ValueError("Do not mix releases")
        rules.append(METHODS[kind](**{k: v for k, v in row.items() if k != "kind"}))
    return catalog, rules


def process(rules, parts, raw, models):
    scene = models.copy()
    changed = set()
    actions = []
    for task in rules:
        k = task.subject
        details = {}
        if isinstance(task, Clearance):
            update = {k: fit(task, parts, raw, scene)}
        elif isinstance(task, Recovery):
            update = restore(task, parts, raw, scene)
        elif isinstance(task, PairedGrazing):
            update = paired_shave(task, parts, scene)
        elif isinstance(task, Grazing):
            update = {k: shave(task, parts, scene)}
        elif isinstance(task, Offset):
            update = {k: adjust(task, parts, raw, scene)}
        elif isinstance(task, Refined):
            obj, details = refine(task, parts, raw, scene)
            update = {k: obj}
        elif isinstance(task, Partial):
            update, details = apply_partial(task, parts, raw, scene)
        elif isinstance(task, Retreat):
            obj, details = retreat(task, parts, raw, scene)
            update = {k: obj}
        elif isinstance(task, LocalClearance):
            obj, details = apply_local(task, parts, scene)
            update = {k: obj}
        elif isinstance(task, CoincidentEdge):
            if parts[k]["layer"] != "muscle":
                raise ValueError("Protected layer " + k)
            obj, details = collapse(scene[k], task.faces)
            update = {k: obj}
        elif isinstance(task, ComponentCut):
            obj, details = clip(task, parts, raw, scene)
            update = {k: obj}
        else:
            raise ValueError("Unsupported rule")
        scene.update(update)
        changed.update(update)
        result = dict(kind=type(task).__name__, subject=k, changed=sorted(update), **details)
        actions.append(result)
        print("Candidate", result["kind"], k, sorted(update), flush=True)
    return {k: scene[k] for k in sorted(changed)}, actions


def export_one(directory, catalog, k, item, original, before, result, *, refinement=None):
    if (not result.is_volume or self_count(result) > self_count(before)
            or result.euler_number < before.euler_number
            or len(components(result)) != len(components(before))):
        raise ValueError("New opening, fragment or self-intersection " + k)
    node = "TRY-" + k
    note = "Offline surface review only. Local geometry adjustments. Original data retained."
    credit = " ".join([catalog["dataset"], catalog["credit"], catalog["license"], note])
    glb = encode_glb({node: mesh(result.vertices / 1000, result.faces)}, credit)
    data = gzip.compress(glb, compresslevel=9, mtime=0)
    asset = digest(data) + ".glb.gz"
    target = directory / asset
    if not target.exists():
        with target.open("xb") as f:
            f.write(data)
    old = target.read_bytes()
    if old != data or gzip.decompress(old) != glb:
        raise ValueError("Candidate byte mismatch")
    verified = read_glb(gzip.decompress(old), {node: result})[node]
    change = {}
    if item["layer"] == "vessel":
        if (not np.array_equal(original.faces, before.faces)
                or not np.array_equal(original.vertices, before.vertices)):
            raise ValueError("No stacked vessel edits")
        if refinement is None:
            if not np.array_equal(verified.faces, original.faces):
                raise ValueError("Unexpected vessel remesh")
            delta = np.linalg.norm(verified.vertices - original.vertices, axis=1)
            change = dict(routeShiftMm=round(float(delta.max()), 6), movedVertices=int((delta > 0).sum()))
        else:
            task, obstacle = refinement
            if not isinstance(task, Refined) or task.subject != k:
                raise ValueError("Unexpected refinement")
            base, _, _, _ = setup(task, original, obstacle)
            change = displacement(task, original, base, verified)
    elif item["layer"] != "muscle":
        raise ValueError("Protected layer " + k)
    return dict(id=k, node=node, zh=item["zh"], en=item["en"], asset=asset, layer=item["layer"],
                review="pending", region=item["region"], bounds=np.round(verified.bounds, 6).tolist(),
                glbSha256=digest(glb), glbBytes=len(glb), gzipSha256=digest(data), gzipBytes=len(data),
                triangles=[len(before.faces), len(verified.faces)],
                components=len(components(verified)), euler=[int(before.euler_number), int(verified.euler_number)],
                volumeMm3=[round(float(m.volume), 6) for m in (original, before, verified)],
                selfIntersections=[self_count(before), self_count(verified)],
                samples=[departures(before, verified), departures(verified, before)], **change)


def compile_candidates(spec, source, dest, versions):
    if dest.resolve().is_relative_to(BASE) or dest.resolve().is_relative_to(source.resolve()):
        raise ValueError("Use a separate directory outside the site and source")
    out = dest / "objects"
    out.mkdir(parents=True, exist_ok=True)
    for version in versions:
        root = RELEASES[version]
        catalog, rules = selection(spec, version)
        parts, raw, models = exported(source, root)
        candidates, log = process(rules, parts, raw, models)
        refined = {r.subject: (r, models[r.obstacle]) for r in rules if isinstance(r, Refined)}
        results = [export_one(out, catalog, k, parts[k], raw[k], models[k], q, refinement=refined.get(k))
                   for k, q in candidates.items()]
        summary = dict(dataset=catalog["dataset"], credit=catalog["credit"], license=catalog["license"],
                       review="pending", manifest=spec["manifests"][version], models=results, actions=log)
        print("Verified", version, len(results), sum(r["gzipBytes"] for r in results), flush=True)
        write_json(dest / ("candidates-" + version + ".json"), summary)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("selection", type=Path)
    parser.add_argument("models", type=Path)
    parser.add_argument("destination", type=Path)
    parser.add_argument("--version", choices=list(RELEASES))
    args = parser.parse_args()
    compile_candidates(json.loads(args.selection.read_text(encoding="utf-8")), args.models, args.destination,
                       [args.version] if args.version else list(RELEASES))

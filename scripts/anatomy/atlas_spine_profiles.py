"""Measure a matched plane at each verified spinal clearance.

The original full anatomical source may self-intersect. The measured
comparison starts with the cleaned principal surface and does not include
other fragments. Both plots use the same 12 mm square clipping window.
"""
import argparse
from pathlib import Path

from atlas_bone_profiles import profile
from atlas_geometry import BASE, write_json
from atlas_recheck import read
from atlas_segments import digest
from atlas_spine import result_hash
from atlas_spine_fit import validate, view
from atlas_spine_pairs import sample


def paired_plane(a, q, bone, pair):
    if pair["alternative"] or not pair["target"] or pair["review"] != "pending":
        raise ValueError("Unexpected comparison")
    before, after = sample(a, bone, True)[0], sample(q, bone, True)[0]
    series = pair["measurements"]
    if (series["cleaned"] != before or series["adjusted"] != after or not before["hits"]
            or not before["overlapMm3"] or after["hits"] or after["overlapMm3"] != 0.
            or after["embedded"] != 0 or not .02 <= after["distance"] <= .25):
        raise ValueError("Changed spinal measurements")
    return dict(bone=pair["b"], **profile(a, q, bone, after["distance"]))


def build(spine, audit, destination):
    if destination.exists() or any(destination.resolve().is_relative_to(d.resolve())
                                   for d in (BASE, spine, audit)):
        raise ValueError("Use a fresh output folder")
    manifest = spine / "spine.json"
    report = audit / "spine-audit.json"
    info, data = read(manifest), read(report)
    if (info["review"] != "pending" or data["review"] != "pending"
            or data["spine"] != digest(manifest.read_bytes()) or data["source"] != info["definition"]
            or data["reference"] != info["reference"]):
        raise ValueError("Unrelated spinal source")
    rule = data["rule"]
    models = {m["id"]: m for m in info["models"]}
    validate(rule, models)
    k = rule["subject"]
    item = models[k]
    a = view(spine, item["views"]["cleaned"], item, "cleaned")
    q = view(audit, data["pack"], item, "adjusted")
    if (result_hash(q) != rule["resultSHA256"] or result_hash(a) != rule["baseline"]
            or len(models) != len(info["models"])):
        raise ValueError("Changed neural surfaces")
    items = {}
    for pair in data["comparisons"]:
        if not pair["target"]:
            continue
        j = pair["b"]
        if pair["a"] != k or j in items or j not in rule["targets"]:
            raise ValueError("Unexpected target")
        model = models[j]
        bone = view(spine, model["views"]["original"], model, "original")
        items[j] = paired_plane(a, q, bone, pair)
        print(k, j, items[j]["gap"], items[j]["overlapMm2"], flush=True)
    if set(items) != set(rule["targets"]):
        raise ValueError("Missing profiles")
    result = dict(index=digest(report.read_bytes()), subject=k, review="pending", items=items)
    destination.mkdir(parents=True)
    write_json(destination / "spine-profiles.json", result)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    for name in ("spine", "audit", "destination"):
        parser.add_argument(name, type=Path)
    build(**vars(parser.parse_args()))

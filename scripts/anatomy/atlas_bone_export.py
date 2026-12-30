"""Build an optional vessel-only overlay from frozen 4.0 vessel/bone pairs."""
import argparse
from dataclasses import fields
from pathlib import Path
import re

from atlas_bone_component import sources as read_pieces, validate_origin
from atlas_bone_context import measure, scenes
from atlas_bone_fit import Course, assess, fit_all, validate
from atlas_branch_fit import restore
from atlas_candidates import export_one
from atlas_geometry import BASE, write_json
from atlas_landmarks import witness
from atlas_recheck import read
from atlas_source import ROOT, digest


def plan(rows, survey, parts):
    targets = {(r["a"], r["b"]): r for r in survey["contacts"]}
    names = {f.name for f in fields(Course)}
    rules = []
    subjects = {row["subject"] for row in rows}
    if len(subjects) != len(rows) or not subjects:
        raise ValueError("Missing or repeated tube")
    for row in rows:
        task = Course(**{k: v for k, v in row.items() if k in names})
        validate(task, parts)
        target = targets.get((task.subject, task.bone))
        if (row["review"] != "pending" or not row["note"].strip() or not row["region"].strip()
                or not re.fullmatch(r"https://(?:www\.ncbi\.nlm\.nih\.gov/books/NBK|pubmed\.ncbi\.nlm\.nih\.gov/)\d+/", row["url"])
                or not target or target["hits"] != task.hits or not all(target["closed"])
                or target["shifted"] or target["insideFixed"] or target["blocked"]
                or task.guide in subjects or target["review"] != "pending" or not target["overlapMm3"]):
            raise ValueError("Unverified source or contact " + task.subject)
        validate_origin(row, parts[task.subject], target["supplemental"])
        rules.append(task)
    return rules


def baseline(selection, models, trial, branches, survey):
    data = read(survey / "bone-contacts.json")
    sources, parts, raw, primary, combined = scenes(selection, models, trial, branches)
    if any(data[k] != v for k, v in sources.items()):
        raise ValueError("Different baseline")
    sources.update(screen=digest((survey / "bone-contacts.json").read_bytes()),
                   definition=digest((selection / "bone-routes.json").read_bytes()))
    rows = read(selection / "bone-routes.json")
    rules = plan(rows, data, parts)
    routes = {}
    if any("routeGuard" in row for row in rows):
        path = selection / "branch-routes.json"
        routes = read(path)
        sources["branchRoutes"] = digest(path.read_bytes())
    pieces = read_pieces(branches, parts, rows, combined, routes)
    raw.update({k: piece.original for k, piece in pieces.items()})
    return sources, parts, raw, primary, combined, rows, rules, data, pieces


def run(selection, models, trial, branches, survey, dest):
    if dest.exists() or any(dest.resolve().is_relative_to(d.resolve())
                            for d in [BASE, selection, models, trial, branches, survey]):
        raise ValueError("Use a new separate candidate directory")
    sources, parts, raw, _, combined, rows, rules, data, pieces = baseline(selection, models, trial, branches, survey)
    folder = dest / "objects"
    folder.mkdir(parents=True)
    catalog = read(ROOT / "manifest.json")
    exported = []
    for row, (rule, q, proof, guards) in zip(rows, fit_all(rules, parts, raw, combined, pieces), strict=True):
        a, b = rule.subject, rule.bone
        m, bone = combined[a], combined[b]
        if a in pieces:
            piece = pieces[a]
            candidate = piece.isolate(q)
            item = export_one(folder, catalog, piece.node, parts[a], piece.part, piece.part, candidate)
            out = piece.combine(restore(folder, item, candidate))
            proof["component"] = piece.metrics(out, bone)
            item.update(id=a, sourceNode=piece.node, originalAsset=parts[a]["asset"])
        else:
            item = export_one(folder, catalog, a, parts[a], raw[a], m, q)
            out = restore(folder, item, q)
        metrics = assess(m, bone, out, guards)
        if any(proof[key] != value for key, value in metrics.items()):
            raise ValueError("Changed triangle metrics in compressed model")
        source = next(t for t in data["contacts"] if t["a"] == a and t["b"] == b)
        before, after = witness(m, bone), witness(out, bone)
        if (before["hits"] != rule.hits or after["hits"] or item["routeShiftMm"] > 1.5
                or measure(out, bone, True)["overlapMm3"] != 0):
            raise ValueError("Could not verify separation " + a)
        item.update(proof=proof, rule=row, before=before, after=after, initialOverlapMm3=source["overlapMm3"])
        exported.append(item)
        print(a, b, item["routeShiftMm"], after["distance"], metrics["principalStretch"], flush=True)
    index = dict(**sources, credit=catalog["credit"], license=catalog["license"], dataset=catalog["dataset"],
                 variants=exported)
    write_json(dest / "adjustments.json", index)
    print("Compressed vessel objects, bytes", len(exported), sum(m["gzipBytes"] for m in exported))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    for name in ("selection", "models", "trial", "branches", "survey", "destination"):
        parser.add_argument(name, type=Path)
    run(*vars(parser.parse_args()).values())

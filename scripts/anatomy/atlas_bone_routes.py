"""Repeat the branch-level contact screen with the bone overlay active."""
import argparse
from collections import Counter
from pathlib import Path

from atlas_bone_audit import changed
from atlas_bone_export import baseline
from atlas_branch_routes import check_pairs, read_nodes
from atlas_geometry import BASE, write_json, write_rows
from atlas_recheck import read
from atlas_source import digest


def compare(prior, active):
    """All routes must retain their classification, identities and hit counts."""
    diffs = []
    for i, (p, q) in enumerate(zip(prior, active, strict=True)):
        for key in ("a", "b", "side", "counts", "status", "hits", "common"):
            if p[key] != q[key]:
                raise ValueError(f"Branch relation changed at row {i+1} ({key})")
        for a, b in zip([p]+p["pieces"], [q]+q["pieces"], strict=True):
            if any(a.get(k) != b.get(k) for k in ("owner", "id", "faces", "hits")):
                raise ValueError("Component identity or contact changed")
            if a["distance"] is None and b["distance"] is None and p["status"] == "absent":
                continue
            if a["distance"] == b["distance"] and a["points"] == b["points"]:
                continue
            delta = round(b["distance"]-a["distance"], 6)
            if min(a["distance"], b["distance"]) <= 2. and abs(delta) > .00015:
                raise ValueError("A short-range gap changed")
            diffs.append(dict(row=i+1, a=p["a"], b=p["b"], side=p["side"],
                              site=a.get("id", "group"), prior=a["distance"], after=b["distance"],
                              delta=delta, beforePoints=a["points"], points=b["points"]))
    return diffs


def unchanged(prior, active):
    """Report moved witnesses but fail the release check on changed distances."""
    diffs = compare(prior, active)
    if any(d["delta"] != 0 for d in diffs):
        raise ValueError("A registered branch distance changed")
    return diffs


def run(selection, models, trial, branches, survey, folder, routes, destination):
    if destination.exists() or any(destination.resolve().is_relative_to(d.resolve())
                                   for d in [BASE, models, selection, trial, branches, survey, folder, routes]):
        raise ValueError("Use a new comparison directory")
    refs, parts, raw, primary, prior, definitions, _, _, pieces = baseline(selection, models, trial, branches, survey)
    index = read(folder / "adjustments.json")
    stated = read(routes / "routes.json")
    if (any(index[k] != v for k, v in refs.items())
            or any(stated[k] != refs[k] for k in ("primary", "manifest", "branches", "review"))):
        raise ValueError("Wrong bone or branch inventory")
    updates = changed(index["variants"], folder, definitions, parts, raw, prior, pieces)
    nodes = {}
    for item in read(branches / "index.json")["models"]:
        nodes.update(read_nodes(branches, item))
    spec = read(selection / "branch-routes.json")
    old = check_pairs(spec, parts, primary, nodes)
    if old != stated["rows"] or spec["sources"] != stated["sources"]:
        raise ValueError("Reference route measurements did not replay")
    for k, m in updates.items():
        if k in pieces:
            nodes[pieces[k].node] = pieces[k].isolate(m)
        else:
            primary[k] = m
    new = check_pairs(spec, parts, primary, nodes)
    diffs = unchanged(old, new)
    result = dict(**refs, index=digest((folder / "adjustments.json").read_bytes()),
                  previous=digest((routes / "routes.json").read_bytes()), rows=len(new),
                  pieceRows=sum(len(r["pieces"]) for r in new), status=dict(Counter(r["status"] for r in new)),
                  shared=sum(len(r["common"]) for r in new), changes=diffs)
    write_json(destination / "bone-routes.json", result)
    write_rows(destination / "bone-routes.csv",
               [["序号", "侧别", "A", "B", "对象", "原距离 mm", "现距离 mm", "变化 mm", "状态"]] +
               [[r["row"], r["side"], r["a"], r["b"], r["site"], r["prior"], r["after"],
                 r["delta"], "待医学审核"] for r in diffs])
    print(result["rows"], result["pieceRows"], result["status"], result["shared"], len(diffs), flush=True)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    for name in ("selection", "models", "trial", "branches", "survey", "folder", "routes", "destination"):
        parser.add_argument(name, type=Path)
    run(**vars(parser.parse_args()))

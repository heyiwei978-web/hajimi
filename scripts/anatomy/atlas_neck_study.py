"""Report same-release hyoid-region observations, never inferred insertions."""
import argparse
from pathlib import Path

import numpy as np

from atlas_companion_source import ORIGIN
from atlas_geometry import BASE, KINDS, tests, write_json, write_rows
from atlas_landmarks import witness
from atlas_neck_surfaces import CREDIT, split_nodes, surfaces
from atlas_recheck import RELEASES, read
from atlas_relax import Sheet, intersect
from atlas_review import exported
from atlas_source import digest


def check_group(spec, catalog):
    a, items, controls = spec["subject"], spec["neighbors"], spec["controls"]
    side, release = spec["side"], spec["release"]
    if (side not in ("right", "left") or release not in RELEASES or spec["review"] != "pending"
            or a not in catalog or catalog[a]["layer"] != "tendon" or catalog[a]["side"] != side
            or not items or a in items or len(items) != len(set(items))
            or not controls or len(set(map(tuple, controls))) != len(controls)):
        raise ValueError("Invalid tendon series")
    for k in [a, *items]:
        if (k not in catalog or k.startswith("BP3-") != (release == "3.0")
                or catalog[k]["side"] not in (side, "midline")
                or catalog[k]["review"] != "pending"):
            raise ValueError("Cross-side or cross-version control " + k)
    for c, d in controls:
        if c == d or not {c, d} <= set(items) or catalog[c]["layer"] != "muscle":
            raise ValueError("Invalid reference pair")


def windows(principal):
    """Use anterior/posterior face-center quintiles of the coordinate span.

    These slabs sample a consistent atlas axis. They are not endpoints
    along a reconstructed centerline or equal-count face quantiles.
    """
    z = principal.triangles_center[:, 2]
    if not np.ptp(z) > 0.:
        raise ValueError("No anterior-posterior span")
    ratio = (z - z.min()) / np.ptp(z)
    out = {}
    for label, mask in (("anterior", ratio > .80), ("posterior", ratio < .20)):
        ids = np.flatnonzero(mask)
        part = principal.submesh([ids], append=True, repair=False)
        if not np.array_equal(part.triangles, principal.triangles[ids]):
            raise ValueError("Subsurface changed")
        out[label] = part
    return out


def series(spec, catalog, main, whole):
    check_group(spec, catalog)
    a = spec["subject"]
    bands = windows(main[a])
    rows = []
    for b in spec["neighbors"]:
        hits = {"principal": witness(main[a], main[b]), "whole": witness(whole[a], whole[b])}
        for k, subset in bands.items():
            hits[k] = witness(subset, main[b])
        if (hits["principal"]["hits"] > hits["whole"]["hits"]
                or hits["anterior"]["hits"] + hits["posterior"]["hits"] > hits["principal"]["hits"]
                or hits["principal"]["distance"] < hits["whole"]["distance"] - .000002
                or any(hits["principal"]["distance"] > hits[t]["distance"] + .000002 for t in bands)):
            raise ValueError("Inconsistent subsets")
        rows.append(dict(a=a, b=b, review="pending", **hits))
    controls = [dict(a=c, b=d, review="pending", **witness(main[c], main[d])) for c, d in spec["controls"]]
    return dict(**spec, rows=rows, comparisons=controls, windowFaces={k: len(m.faces) for k, m in bands.items()},
                principalFaces=len(main[a].faces), totalFaces=len(whole[a].faces))


def extra_pairs(catalog, body, new):
    """Every potential pair involving a supplemental part. Keep all hits pending."""
    summary, pairs, cache = {}, [], {}
    for name, group in zip(KINDS, tests(catalog, body), strict=True):
        checked = total = 0
        for a, b in group:
            if a not in new and b not in new:
                continue
            checked += 1
            for key in (a, b):
                if key not in cache:
                    cache[key] = Sheet(body[key])
            hits = intersect(cache[a], cache[b])
            if hits is None:
                continue
            total += 1
            pairs.append(dict(a=a, b=b, category=name, review="pending",
                              **witness(body[a], body[b], hits=hits)))
        summary[name] = dict(tested=checked, contacts=total)
    return dict(metrics=summary, pairs=pairs)


def report(destination, groups, catalog, audit):
    header = ["版本", "源侧别", "结构 A", "名称 A", "结构 B", "名称 B", "范围", "相交面数对",
              "距离 mm", "点 A 或交点 mm", "点 B mm", "限制"]
    rows = [header]
    labels = {"principal": "主片", "whole": "含小片", "anterior": "主片前段",
              "posterior": "主片后段", "control": "邻域对照"}
    for g in groups:
        for event in g["rows"] + g["comparisons"]:
            a, b = event["a"], event["b"]
            for key, label in labels.items():
                if key == "control":
                    if "principal" in event:
                        continue
                    x = event
                elif key in event:
                    x = event[key]
                else:
                    continue
                p, *q = x["points"]
                rows.append([g["release"], g["side"], a, catalog[a]["zh"], b, catalog[b]["zh"],
                             label, x["hits"], x["distance"], p, q[0] if q else "",
                             "表面位置，非腱束起止点，待医学审核"])
    write_rows(destination / "neck.csv", rows)
    data = [["类别", "结构 A", "名称 A", "结构 B", "名称 B", "不计小片面数对", "含小片面数对", "限制"]]
    by_key = {k: {(p["a"], p["b"]): p for p in val["pairs"]} for k, val in audit.items()}
    for key in sorted(set(by_key["principal"]) | set(by_key["whole"])):
        x = by_key["principal"].get(key)
        y = by_key["whole"].get(key)
        a, b = key
        if not y or (x and y["hits"] < x["hits"]):
            raise ValueError("Non-additive component inventory")
        data.append([y["category"], a, catalog[a]["zh"], b, catalog[b]["zh"], x["hits"] if x else 0,
                     y["hits"], "独立原面复核，未分离，待医学审核"])
    write_rows(destination / "neck-contacts.csv", data)


def run(selection, source, models, destination):
    if any(destination.resolve().is_relative_to(p.resolve()) for p in (BASE, selection, models, source)):
        raise ValueError("Use a separate review directory")
    study, named = [selection / f for f in ("neck-series.json", "neck-surfaces.json")]
    visits, spec = read(study), read(named)
    tags = {(g["release"], g["side"]) for g in visits["groups"]}
    if (spec["review"] != "pending" or visits["review"] != "pending" or len(visits["groups"]) != 3
            or tags != {("3.0", "left"), ("3.0", "right"), ("4.0", "right")}
            or any(spec["manifests"][tag] != digest((root / "manifest.json").read_bytes())
                   for tag, root in RELEASES.items())):
        raise ValueError("Unexpected releases or measurements")
    parts, raw, display = exported(models, RELEASES["3.0"])
    records, whole, main = surfaces(source, destination / "objects", spec["models"], parts, raw, display)
    new = {p["id"]: p for p in records if not p["reuse"]}
    if set(main) != {k for g in visits["groups"] if g["release"] == "3.0"
                     for k in [g["subject"], *g["neighbors"]]}:
        raise ValueError("Unreferenced or missing neck surface")
    catalog = {**parts, **new}
    # Use the existing display of the three reused bones and all other
    # 3.0 companions. Only the 20 controls are supplied by this study.
    audit = {label: extra_pairs(catalog, {**display, **measures}, new)
             for label, measures in (("whole", whole), ("principal", main))}
    print("Supplemental 3.0 contacts", {k: [q["contacts"] for q in entry["metrics"].values()]
                                       for k, entry in audit.items()}, flush=True)
    p4, _, current = exported(models, RELEASES["4.0"])
    catalog.update(p4)
    results = []
    for spec_group in visits["groups"]:
        if spec_group["release"] == "3.0":
            result = series(spec_group, catalog, main, whole)
        else:
            a = spec_group["subject"]
            ref = {k: current[k] for k in [a, *spec_group["neighbors"]]}
            primary = {**ref, a: split_nodes(a, current[a])[a]}
            result = series(spec_group, catalog, primary, ref)
        results.append(result)
        print(spec_group["subject"], len(result["rows"]), "neighbors", result["windowFaces"], flush=True)
    report(destination, results, catalog, audit)
    write_json(destination / "neck.json", dict(review="pending", manifests=spec["manifests"],
               study=digest(study.read_bytes()), labels=digest(named.read_bytes()), credit=CREDIT, origin=ORIGIN,
               links=spec["links"], models=records, groups=results, contacts=audit))
    print("Neck supplemental objects", len(new), sum(x["gzipBytes"] for x in new.values()))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    for option in ("selection", "source", "models", "destination"):
        parser.add_argument(option, type=Path)
    run(*vars(parser.parse_args()).values())

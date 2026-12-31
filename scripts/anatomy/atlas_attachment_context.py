"""Audit the source of above-threshold surface distances and compare head pairs.

Never merge parts, suppress an over-threshold row, extrapolate an insertion
or use nearest neighbours to assign a muscle to a bone.
"""
import argparse
from pathlib import Path

import igl
import numpy as np

from atlas_geometry import BASE, write_json, write_rows
from atlas_landmarks import witness
from atlas_recheck import RELEASES, load_trial, read
from atlas_review import exported
from atlas_segments import components


def support(points, splits):
    """Find all connected pieces containing a measured location, in mm."""
    indices = []
    for pos, piece in enumerate(splits, 1):
        squared = igl.point_mesh_squared_distance(np.array([points]), piece.vertices, piece.faces)[0][0]
        if not np.isfinite(squared):
            raise ValueError("Non-finite distance to a measured point")
        if squared < .000003**2:
            indices.append(dict(index=pos, faces=len(piece.faces), closed=bool(piece.is_volume)))
    if not indices:
        raise ValueError("Distance witness is not on this object")
    return indices


def by_area(obj):
    # A surface may be open. A signed volume is not an ordering criterion.
    return sorted(components(obj), key=lambda m: -m.area)


def trace_gaps(targets, raw, trial):
    """Compare each distant candidate with the source, including tiny islands."""
    cache = {}
    def pieces(key, source):
        if (key, source) not in cache:
            cache[key, source] = by_area(raw[key] if source else trial[key])
        return cache[key, source]
    rows = []
    for target in targets:
        if target["distance"] <= 2.:
            continue
        a, b = target["a"], target["b"]
        if target["review"] != "pending" or target["source"] <= 0.:
            raise ValueError("Unexpected source measurement")
        event = witness(raw[a], raw[b])
        if abs(target["source"]-event["distance"]) > .00001:
            raise ValueError("Source distance mismatch " + a + " " + b)
        def locate(data, orig):
            return [support(p, pieces(key, orig)) for key, p in zip([a, b], data["points"], strict=True)]
        then = locate(event, True)
        now = locate(target, False)
        point = {}
        if any(all(r["faces"] == 1 for r in s) for s in then):
            # This comparison is not suitable for muscles represented as
            # whole sets. It diagnoses single triangles in the raw export.
            simple = witness(pieces(a, True)[0], pieces(b, True)[0])
            point["largestSource"] = dict(a=a, b=b, **simple, review="pending")
        rows.append(dict(a=a, b=b, raw=dict(a=a, b=b, **event, review="pending"),
                         rawSupport=then, trialSupport=now, distance=target["distance"],
                         **point, review="pending"))
    return rows


def compare_heads(spec, parts, trial, targets, edits):
    pairs = {(x["a"], x["b"]): x for x in targets}
    seen, output = set(), []
    for r in spec:
        a, h, b = r["subject"], r["companion"], r["bone"]
        keys = [a, h, b]
        if (len(set(keys)) != 3 or (a, b) in seen or any(k in edits or k.startswith("BP3-") for k in keys)
                or [parts[k]["layer"] for k in keys] != ["muscle", "muscle", "bone"]
                or len({parts[k]["side"] for k in keys}) != 1 or parts[a]["side"] not in ("left", "right")
                or r["review"] != "pending" or not r["note"] or not r["group"]
                or not r["url"].startswith("https://")
                or (a, b) not in pairs or (h, b) not in pairs):
            raise ValueError("Invalid common region or target selection")
        seen.add((a, b))
        largest = {k: by_area(trial[k])[0] for k in keys}
        records = []
        for x, y in ((a, b), (a, h), (h, b)):
            result = witness(trial[x], trial[y])
            # Do not suggest adjacency on the basis of a tiny isolated part.
            principal = witness(largest[x], largest[y])
            if (result["distance"] != principal["distance"] or result["hits"]
                    or (y == b and result["distance"] != pairs[x, y]["distance"])):
                raise ValueError("Missing main surface evidence")
            records.append(dict(a=x, b=y, **result, review="pending"))
        if records[0]["distance"] <= 2. or max(t["distance"] for t in records[1:]) > 2.:
            raise ValueError("Reassess separated head models")
        output.append(dict(**r, measures=records))
    return output


def screen_islands(targets, trial, limit=32):
    """Sensitivity check only. No components are removed from any model.

    Every positive distance has two saved witnesses. If both remain on
    retained pieces there is no smaller minimum to find after exclusion.
    A zero-distance row uses a single, less precise crossing sample. Recheck
    all such rows whenever the mesh includes a small piece.
    """
    import trimesh

    split, large, results = {}, {}, []
    for row in targets:
        a, b = row["a"], row["b"]
        for k in (a, b):
            if k not in split:
                split[k] = by_area(trial[k])
                keep = [p for p in split[k] if len(p.faces) > limit]
                if len(keep) == len(split[k]):
                    large[k] = trial[k]
                else:
                    large[k] = trimesh.util.concatenate(keep) if keep else None
        small = [[len(t.faces) for t in split[k] if len(t.faces) <= limit] for k in (a, b)]
        if not any(small):
            continue
        data = dict(a=a, b=b, distance=row["distance"], small=small, review="pending")
        if large[a] is None or large[b] is None:
            results.append(dict(**data, status="noLargePart"))
            continue
        if row["distance"] > 0:
            support_sets = [support(point, split[key]) for key, point in
                            zip([a, b], row["points"], strict=True)]
            if all(any(p["faces"] > limit for p in group) for group in support_sets):
                results.append(dict(**data, status="retainedWitness"))
                continue
        check = witness(large[a], large[b])
        if check["distance"] < row["distance"]-.000003:
            raise ValueError("Invalid small-piece exclusion")
        results.append(dict(**data, status="measured", filtered=dict(a=a, b=b, **check, review="pending")))
    return dict(limit=limit, tested=len(targets), rows=results)


def save_islands(path, parts, check):
    table = [["结构 A", "结构 B", "名称 A", "名称 B", "整面 mm", "小分量面数 A", "小分量面数 B",
              "去除小分量试算 mm", "状态", "说明"]]
    for r in check["rows"]:
        a, b = r["a"], r["b"]
        faces = [" ".join(map(str, values)) for values in r["small"]]
        gap = r.get("filtered", {}).get("distance", r["distance"] if r["status"] == "retainedWitness" else "")
        table.append([a, b, parts[a]["zh"], parts[b]["zh"], r["distance"], *faces, gap, r["status"],
                      "仅数值排除不超过 %d 面的分量，未改模型。待医学审核" % check["limit"]])
    write_rows(path, table)


def explain(selection, models, candidates, evidence, destination, release):
    if destination.resolve().is_relative_to(BASE):
        raise ValueError("Keep review outputs outside site")
    spec = read(selection / "candidates.json")
    parts, raw, display = exported(models, RELEASES[release])
    trial, changed = load_trial(candidates, display, release, spec)
    targets = read(evidence / ("anchors-" + release + ".json"))["targets"]
    comparisons = []
    if release == "4.0":
        comparisons = compare_heads(read(selection / "attachment-groups.json"), parts, trial, targets, changed)
    islands = screen_islands(targets, trial)
    save_islands(destination / ("islands-" + release + ".csv"), parts, islands)
    print(release, "small pieces in", len(islands["rows"]), "of", len(targets), "pairs", flush=True)
    provenance = trace_gaps(targets, raw, trial)
    rows = [["结构 A", "名称 A", "结构 B", "名称 B", "原最近距离 mm", "候选距离 mm", "原 A 最近分量面数",
             "原 B 最近分量面数", "候选 A 最近分量面数", "候选 B 最近分量面数", "原单面孤片另核主分量距离 mm", "限制"]]
    for item in provenance:
        a, b = item["a"], item["b"]
        faces = [" ".join(str(t["faces"]) for t in group)
                 for key in ("rawSupport", "trialSupport") for group in item[key]]
        rows.append([a, parts[a]["zh"], b, parts[b]["zh"], item["raw"]["distance"], item["distance"],
                     *faces, item.get("largestSource", {}).get("distance", ""),
                     "不合并分量，不推断肌腱连续，待医学审核"])
    write_rows(destination / ("support-" + release + ".csv"), rows)
    write_json(destination / ("context-" + release + ".json"),
               dict(comparisons=comparisons, islands=islands, provenance=provenance, review="pending"))
    print(release, "groups", len(comparisons), "remote", len(provenance),
          "single-face sources", sum("largestSource" in t for t in provenance), flush=True)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("selection", type=Path)
    parser.add_argument("models", type=Path)
    parser.add_argument("candidates", type=Path)
    parser.add_argument("evidence", type=Path)
    parser.add_argument("destination", type=Path)
    parser.add_argument("--version", choices=list(RELEASES))
    args = parser.parse_args()
    for version in ([args.version] if args.version else list(RELEASES)):
        explain(args.selection, args.models, args.candidates, args.evidence, args.destination, version)

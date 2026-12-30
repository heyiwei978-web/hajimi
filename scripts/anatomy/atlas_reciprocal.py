"""Bidirectional verification alongside the unchanged #248 counting order."""
import argparse
from pathlib import Path

import numpy as np

from atlas_coincident import flat_mask
from atlas_geometry import BASE, KINDS, tests, write_json, write_rows
from atlas_recheck import RELEASES, load_trial, read
from atlas_relax import Sheet, intersect
from atlas_review import exported
from atlas_source import digest


def classify(first, reverse, flat_a, flat_b):
    """Use original face indices so equal counts cannot mask changed contacts."""
    def classify_hits(pair, swap):
        if pair is None:
            return set(), set()
        i, j = pair[::-1] if swap else pair
        flat = flat_a[i] | flat_b[j]
        return tuple(set(zip(i[t].tolist(), j[t].tolist())) for t in (~flat, flat))
    main, skipped = classify_hits(first, False)
    second, reverse_skipped = classify_hits(reverse, True)
    return dict(forward=len(main)+len(skipped), reverse=len(second)+len(reverse_skipped),
                regular=len(main), reverseRegular=len(second), disagreement=len(main ^ second),
                flat=len(skipped), reverseFlat=len(reverse_skipped),
                flatDisagreement=len(skipped ^ reverse_skipped))


def census(parts, meshes):
    surfaces, summaries, records = {}, {}, {}
    degenerate = {k: flat_mask(m) for k, m in meshes.items()}
    for name, pairs in zip(KINDS, tests(parts, meshes), strict=True):
        tested = front = back = regular = forward_faces = reverse_faces = 0
        for a, b in pairs:
            tested += 1
            for k in (a, b):
                if k not in surfaces:
                    surfaces[k] = Sheet(meshes[k])
            x, y = surfaces[a], surfaces[b]
            if (x.hi < y.lo).any() or (x.lo > y.hi).any():
                continue
            original, inverse = intersect(x, y), intersect(y, x)
            if original is None and inverse is None:
                continue
            item = classify(original, inverse, degenerate[a], degenerate[b])
            if item["disagreement"]:
                raise ValueError("Different nonzero-area face pairs " + a + " " + b)
            front += int(item["forward"] > 0)
            back += int(item["reverse"] > 0)
            regular += int(item["regular"] > 0)
            forward_faces += item["forward"]
            reverse_faces += item["reverse"]
            records[(a, b)] = dict(category=name, a=a, b=b, review="pending", **item)
        summaries[name] = dict(tested=tested, forward=front, reverse=back, regular=regular,
                               forwardFaces=forward_faces, reverseFaces=reverse_faces)
    flat = {k: np.flatnonzero(mask).tolist() for k, mask in sorted(degenerate.items()) if mask.any()}
    return summaries, records, flat


def compare(snapshots, report):
    fixed = {(r["a"], r["b"]) for r in report["repairs"]}
    output = {}
    for tag, (metrics, pairs, degenerates) in snapshots.items():
        for category, data in metrics.items():
            expected = report["metrics"][category]
            if (expected["tested"] != data["tested"] or data["forward"] != expected[tag]
                    or data["forwardFaces"] != expected[tag+"Faces"]):
                raise ValueError("Different #248 baseline " + tag + " " + category)
        output[tag] = dict(metrics=metrics, zeroAreaIndices=degenerates, exceptions=[
            p for p in pairs.values() if p["flat"] or p["reverseFlat"]])
    before = snapshots["baseline"][1]
    current = snapshots["candidate"][1]
    # A reverse-only contact caused solely by an exact degenerate pair
    # can vanish with that edge. It must never be counted as a repair.
    removed = set(before) - set(current)
    artifacts = {k for k in removed if before[k]["forward"] == 0 and not before[k]["regular"]
                 and before[k]["reverse"] == before[k]["reverseFlat"] > 0}
    if removed - artifacts != fixed or set(current) - set(before):
        raise ValueError("Unverified reverse-direction change")
    for item in report["pairs"]:
        key = (item["a"], item["b"])
        if (key not in before or before[key]["forward"] != item["baseline"]
                or current.get(key, {}).get("forward", 0) != item["hits"]):
            raise ValueError("Different recorded face count")
        if key in fixed and not before[key]["regular"]:
            raise ValueError("Degenerate faces alone cannot demonstrate a repair")
    for key, entry in current.items():
        if bool(before[key]["regular"]) != bool(entry["regular"]):
            raise ValueError("Change hidden by a degenerate triangle")
    return output


def run(spec, models, directory, reports, destination, edition):
    if any(destination.resolve().is_relative_to(p.resolve()) for p in [BASE, models, directory, reports]):
        raise ValueError("Separate audit folder required")
    parts, raw, display = exported(models, RELEASES[edition])
    trial, _ = load_trial(directory, display, edition, read(spec))
    report = reports / ("report-" + edition + ".json")
    snapshots = {}
    for name, meshes in [("source", raw), ("baseline", display), ("candidate", trial)]:
        snapshots[name] = census(parts, meshes)
        metrics, rows, flat = snapshots[name]
        print(edition, name, "exact zero-area faces", sum(map(len, flat.values())),
              "pairs with zero-area hits", sum(bool(p["flat"] or p["reverseFlat"]) for p in rows.values()),
              "all pairs by order", [[d["forward"], d["reverse"]] for d in metrics.values()], flush=True)
    status = compare(snapshots, read(report))
    result = dict(edition=edition, review="pending", report=digest(report.read_bytes()), checks=status)
    table = [["版本", "表面", "类别", "结构 A", "结构 B", "正向面数对", "反向面数对",
              "两向一致的非零面积面数对", "正向退化面数对", "反向退化面数对", "状态"]]
    for tag, section in status.items():
        for p in section["exceptions"]:
            table.append([edition, tag, p["category"], p["a"], p["b"], p["forward"], p["reverse"],
                          p["regular"], p["flat"], p["reverseFlat"], "退化面单列，待医学审核"])
    write_json(destination / ("directions-"+edition+".json"), result)
    write_rows(destination / ("directions-"+edition+".csv"), table)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    for name in ("selection", "models", "candidates", "reports", "destination"):
        parser.add_argument(name, type=Path)
    parser.add_argument("--version", choices=list(RELEASES))
    args = parser.parse_args()
    for label in [args.version] if args.version else list(RELEASES):
        run(args.selection, args.models, args.candidates, args.reports, args.destination, label)

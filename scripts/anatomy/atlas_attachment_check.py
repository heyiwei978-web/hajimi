"""Report whole-surface proximity, tendon bands and route gaps separately."""
import argparse
import csv
from pathlib import Path

import numpy as np

from atlas_enclosures import winding
from atlas_geometry import BASE, write_json, write_rows
from atlas_landmarks import witness
from atlas_recheck import RELEASES, load_trial, read
from atlas_relax import Sheet
from atlas_review import DEST, distance, exported
from atlas_segments import components
from atlas_source import ROOT


def rows(path):
    with path.open("r", encoding="utf-8-sig", newline="") as f:
        return list(csv.reader(f))[1:]


def occlusion(a, b, obstacle, old, new):
    """Explain distant screening points hidden inside a different bone."""
    if not 2. < old < new <= old + 3.:
        raise ValueError("Insufficient evidence for distant screening exception")
    if not obstacle.is_volume:
        raise ValueError("Unverified obstacle")
    nearest = witness(a, b)
    p = nearest["points"][0]
    w = float(winding(Sheet(obstacle), [p])[0])
    if abs(nearest["distance"] - old) > .00001 or not .999 < w < 1.001:
        raise ValueError("Original nearest point not inside the corrected bone")
    return dict(beforePoint=p, winding=round(w, 6))


def check_targets(tag, root, parts, current, trial, edits, spec):
    changes = {(r["subject"], r["bone"]): r["obstacle"] for r in spec["screenOnly"]
               if r["subject"] in parts}
    eligible = {(r["subject"], t) for r in spec["rules"] if r["kind"] == "component"
                for t in r["targets"]}
    result = []
    visited = set()
    for i, row in enumerate(rows(root / "target-distances.csv")):
        a, b, d0, d1 = row[0], row[2], float(row[5]), float(row[6])
        if (a, b) in visited or parts[a]["layer"] != "muscle":
            raise ValueError("Unexpected target")
        visited.add((a, b))
        event = witness(trial[a], trial[b])
        d2 = event["distance"]
        if (d1 <= 2 < d2 or (a not in edits and b not in edits and abs(d2 - d1) > .00001)):
            raise ValueError("New loss of proximity " + a + " " + b)
        entry = dict(a=a, b=b, label=row[4], url=row[-1], source=d0, baseline=d1,
                     review="pending", **event)
        if d2 > 2 and d2 - d1 > .0002:
            obstacle = changes.pop((a, b), None)
            if ((a, obstacle) not in eligible or d0 <= 2 or not obstacle
                    or distance(trial[a], trial[obstacle]) > 2.):
                raise ValueError("Unexplained change " + a + " " + b)
            entry.update(occlusion(current[a], current[b], current[obstacle], d1, d2))
            entry["obstacle"] = obstacle
        if a in edits and abs(d2 - d1) > .00001:
            old = witness(current[a], current[b])
            if abs(old["distance"] - d1) > .00001:
                raise ValueError("Baseline distance mismatch")
            entry["beforePoints"] = old["points"]
        result.append(entry)
        if (i+1) % 100 == 0:
            print(tag, "targets", i+1, flush=True)
    if changes:
        raise ValueError("Obsolete distance exception")
    return result


def bone_screen(root, parts, current, trial, edits, spec):
    """Check every previously close bone for each edited muscle."""
    reviewed = {r[0]: r[10].split() for r in rows(root / "bone-neighborhoods.csv")}
    protected = []
    for a in sorted(edits):
        if parts[a]["layer"] != "muscle":
            continue
        for b in reviewed[a]:
            d = distance(trial[a], trial[b])
            if d > 2.:
                raise ValueError("Previously close bone lost " + a + " " + b)
            protected.append(dict(a=a, b=b, distance=round(d, 6)))
    pairs = {(r[0], r[4]) for r in rows(root / "bone-changes.csv") if r[8] == "失去近接"}
    pairs.update((r["subject"], r["bone"]) for r in spec["rules"]
                 if r["kind"] == "recovery" and r["subject"] in parts)
    extra = []
    for a, b in sorted(pairs):
        x, y = witness(current[a], current[b]), witness(trial[a], trial[b])
        if y["distance"] > x["distance"] + .0002:
            raise ValueError("Nearby region moved further from bone")
        extra.append(dict(a=a, b=b, beforePoints=x["points"], baseline=x["distance"],
                          label="整面邻近筛查，不代表起止点", review="pending", **y))
    return protected, extra


def tendons(parts, trial, labels):
    source = read(ROOT / "attachments.json")
    result = []
    for a, references in source.items():
        t = trial[a]
        y = t.triangles_center[:, 1]
        f = (y - y.min()) / max(1.e-8, y.max()-y.min())
        for item in references:
            b = item["target"]
            mask = f < .25 if item["end"] == "low" else f > .75
            band = t.submesh([np.flatnonzero(mask)], append=True, repair=False)
            event = witness(band, trial[b])
            result.append(dict(a=a, b=b, label=item["label"], url=item["ref"],
                               type="原专项端部 25% 取样", review="pending", **event))
    unknown = {k for k, p in parts.items() if p["layer"] == "tendon"} - set(source)
    if {row["subject"] for row in labels} != unknown:
        raise ValueError("Untracked tendon")
    for row in labels:
        a = row["subject"]
        pieces = components(trial[a])
        for b in row["targets"]:
            if row["review"] != "pending" or {parts[a]["side"], parts[b]["side"]} == {"left", "right"}:
                raise ValueError("Incorrect reference side or status")
            event = witness(pieces[0], trial[b])
            result.append(dict(a=a, b=b, type="主分量几何邻居", label=row["label"], url=row["url"],
                               otherFaces=[len(m.faces) for m in pieces[1:]], review="pending", **event))
    return result


def route_screen(root, trial):
    data = []
    for row in rows(root / "connections.csv"):
        a, b = row[1], row[3]
        event = witness(trial[a], trial[b])
        if abs(event["distance"] - float(row[6])) > .00001 or event["hits"] != int(row[8]):
            raise ValueError("Existing route contact changed " + a + " " + b)
        data.append(dict(a=a, b=b, label=row[0], url=row[-1], review="pending", **event))
    return data


def inspect(spec_dir, models, folder, dest, versions):
    if dest.resolve().is_relative_to(BASE):
        raise ValueError("Use a separate review directory")
    spec = read(spec_dir / "candidates.json")
    for tag in versions:
        root = RELEASES[tag]
        path = DEST / root.relative_to(ROOT)
        parts, _, current = exported(models, root)
        trial, edits = load_trial(folder, current, tag, spec)
        checks = {}
        if tag == "4.0":
            checks["tendons"] = tendons(parts, trial, read(spec_dir / "tendon-neighbours.json"))
            checks["routes"] = route_screen(path, trial)
        print(tag, "anchors", {k: len(v) for k, v in checks.items()}, flush=True)
        protected, checks["nearby"] = bone_screen(path, parts, current, trial, edits, spec)
        print(tag, "bone pairs retained", len(protected), flush=True)
        checks["targets"] = check_targets(tag, path, parts, current, trial, edits, spec)
        table = [["组别", "结构 A", "名称 A", "结构 B", "名称 B", "范围", "原始面 mm", "原展示面 mm",
                  "候选面 mm", "原最近点位于骨内", "来源", "限制"]]
        for key, entries in checks.items():
            for r in entries:
                a, b = r["a"], r["b"]
                table.append([r.get("type", key), a, parts[a]["zh"], b, parts[b]["zh"], r["label"],
                              r.get("source", ""), r.get("baseline", ""), r["distance"],
                              r.get("obstacle", ""), r.get("url", ""), "几何距离，待医学审核"])
        write_rows(dest / ("anchors-" + tag + ".csv"), table)
        write_json(dest / ("anchors-" + tag + ".json"), dict(**checks, protected=protected))
        print(tag, "above 2 mm", sum(r["distance"] > 2 for r in checks["targets"]),
              "of", len(checks["targets"]), flush=True)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("selection", type=Path)
    parser.add_argument("models", type=Path)
    parser.add_argument("candidates", type=Path)
    parser.add_argument("destination", type=Path)
    parser.add_argument("--version", choices=list(RELEASES))
    args = parser.parse_args()
    inspect(args.selection, args.models, args.candidates, args.destination,
            [args.version] if args.version else list(RELEASES))

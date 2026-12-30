"""Independently re-read all GLBs and recheck the four #248 interaction groups."""
import argparse
import csv
import gzip
import io
import json
from pathlib import Path

import numpy as np
import trimesh

from atlas_candidates import RELEASES, selection
from atlas_grazing import PairedGrazing
from atlas_geometry import BASE, KINDS, mesh, write_json, write_rows
from atlas_landmarks import witness
from atlas_relax import Sheet, counts, intersect, scan, self_count, solid
from atlas_review import DEST, exported
from atlas_segments import components
from atlas_source import digest
from atlas_tubes import nested


def read(file):
    return json.loads(file.read_text(encoding="utf-8"))


def load_trial(directory, current, tag, spec):
    summary = read(directory / ("candidates-" + tag + ".json"))
    _, tasks = selection(spec, tag)
    expected = {r.subject for r in tasks} | {r.neighbor for r in tasks if getattr(r, "neighbor", "")}
    expected.update(r.targets[0] for r in tasks if isinstance(r, PairedGrazing))
    if (summary["manifest"] != spec["manifests"][tag] or summary["review"] != "pending"
            or len(summary["models"]) != len(expected)
            or {v["id"] for v in summary["models"]} != expected):
        raise ValueError("Unexpected candidate release or structure list")
    result = current.copy()
    for v in summary["models"]:
        key = v["id"]
        if (v["node"] != "TRY-" + key or v["review"] != "pending"
                or v["asset"] != v["gzipSha256"] + ".glb.gz"
                or not (len(v["gzipSha256"]) == 64 and all(c in "0123456789abcdef" for c in v["gzipSha256"]))):
            raise ValueError("Unrecognised candidate")
        data = (directory / "objects" / v["asset"]).read_bytes()
        if len(data) != v["gzipBytes"] or digest(data) != v["gzipSha256"]:
            raise ValueError("Gzip mismatch")
        glb = gzip.decompress(data)
        if len(glb) != v["glbBytes"] or digest(glb) != v["glbSha256"]:
            raise ValueError("GLB mismatch")
        scene = trimesh.load(io.BytesIO(glb), file_type="glb", process=False)
        transform, node = scene.graph[v["node"]]
        if set(scene.graph.nodes_geometry) != {v["node"]} or not np.array_equal(transform, np.eye(4)):
            raise ValueError("Unexpected transform or structure")
        m = scene.geometry[node]
        a = current[key]
        q = mesh(np.array(m.vertices, dtype=float) * 1000, m.faces)
        if (not q.is_volume or q.euler_number < a.euler_number
                or self_count(q) > self_count(a) or len(components(q)) != len(components(a))
                or len(q.faces) != v["triangles"][1]):
            raise ValueError("Invalid exported geometry " + key)
        result[key] = q
    return result, expected


def baselines(path, parts, raw, models):
    with (path / "interfaces.csv").open(encoding="utf-8", newline="") as f:
        records = list(csv.reader(f))[1:]
    records_by_layer = [[r for r in records if r[0] == kind] for kind in KINDS]
    checks = []
    for j, objects in enumerate((raw, models)):
        now = counts(scan(parts, objects))
        for kind, (_, hits), group in zip(KINDS, now, records_by_layer):
            expected = {(r[1], r[3]): int(r[5+j]) for r in group if int(r[5+j])}
            if hits != expected:
                raise ValueError("Prior export changed " + kind)
        checks.append(now)
        print("Source" if not j else "Display", [len(hits) for _, hits in now], flush=True)
    return checks, {(r[1], r[3]): r[7] for r in records}


def corrections(tasks):
    out = {}
    for rule in tasks:
        for j in getattr(rule, "targets", []) or [getattr(rule, "obstacle", "")]:
            if j:
                key = frozenset((rule.subject, j))
                if key in out:
                    raise ValueError("Repeated target")
                out[key] = (rule.subject, j, type(rule).__name__)
    return out


def volume(m, n):
    if not m.is_volume or not n.is_volume:
        raise ValueError("Open volume")
    x, y = solid(m), solid(n)
    if not x.num_tri() or not y.num_tri():
        raise ValueError("Invalid solid")
    return round(float((x ^ y).volume()), 6)


def score(parts, raw, current, trial, tasks, path, report, version):
    (src, old), notes = baselines(path, parts, raw, current)
    pending = corrections(tasks)
    trials = scan(parts, trial)
    print("Candidate", [len(h) for _, h in trials], flush=True)
    rows = [["类别", "结构 A", "名称 A", "结构 B", "名称 B", "原始面数对", "既有展示面数对",
             "候选面数对", "处理", "候选间距 mm", "限制"]]
    evidence, stats, fixes = [], {}, []
    for kind, (n0, origin), (n1, prior), (n2, hits) in zip(KINDS, src, old, trials):
        if n0 != n1 or n1 != n2 or set(hits) - set(prior):
            raise ValueError("New structural pair or changed population " + kind)
        stats[kind] = dict(tested=n0, source=len(origin), baseline=len(prior), candidate=len(hits),
                           sourceFaces=sum(origin.values()), baselineFaces=sum(prior.values()),
                           candidateFaces=sum(len(z[0]) for z in hits.values()))
        for a, b in sorted(prior):
            base = dict(a=a, b=b, category=kind, source=origin.get((a, b), 0),
                        baseline=prior[a, b], review="pending")
            key = frozenset((a, b))
            old_note = notes[a, b]
            if (a, b) in hits:
                event = witness(trial[a], trial[b], hits=hits[a, b])
                status = "仍相交"
                note = old_note if event["hits"] == prior[a, b] else "面数变化，保留交叉，待医学审核"
            else:
                if key not in pending:
                    raise ValueError("Unexpected loss of contact " + a + " " + b)
                k, j, method = pending.pop(key)
                if nested(trial[a], trial[b]):
                    raise ValueError("Nested surface")
                event = witness(trial[a], trial[b])
                if event["distance"] <= 0.:
                    raise ValueError("No measurable clearance")
                status = "几何分离"
                note = "仅限独立候选，待医学审核"
                detail = dict(**base, **event, subject=k, obstacle=j, method=method,
                              beforePoint=witness(current[a], current[b])["points"][0])
                if all(m.is_volume and not self_count(m) for m in (current[a], current[b])):
                    detail["overlapMm3"] = [volume(current[a], current[b]), volume(trial[a], trial[b])]
                fixes.append(detail)
            evidence.append(dict(**base, **event, note=note))
            rows.append([kind, a, parts[a]["zh"], b, parts[b]["zh"], base["source"],
                         base["baseline"], event["hits"], status, event["distance"], note])
    if pending:
        raise ValueError("Unresolved requested separations " + str(list(pending.values())))
    write_rows(report / ("pairs-" + version + ".csv"), rows)
    return dict(metrics=stats, repairs=fixes, pairs=evidence)


def run(spec, models, folder, dest, versions):
    if dest.resolve().is_relative_to(BASE):
        raise ValueError("Write review evidence outside the checkout")
    for tag in versions:
        root = RELEASES[tag]
        path = DEST / root.relative_to(RELEASES["4.0"])
        print("Reading", tag, flush=True)
        parts, raw, current = exported(models, root)
        trial, _ = load_trial(folder, current, tag, spec)
        _, tasks = selection(spec, tag)
        result = score(parts, raw, current, trial, tasks, path, dest, tag)
        write_json(dest / ("report-" + tag + ".json"), result)
        print("Verified", tag, len(result["repairs"]), flush=True)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("selection", type=Path)
    parser.add_argument("models", type=Path)
    parser.add_argument("candidates", type=Path)
    parser.add_argument("destination", type=Path)
    parser.add_argument("--version", choices=list(RELEASES))
    args = parser.parse_args()
    run(read(args.selection), args.models, args.candidates, args.destination,
        [args.version] if args.version else list(RELEASES))

"""Recheck changed vessels against every layer of the same display release."""
import argparse
from pathlib import Path

import igl
import numpy as np

from atlas_candidates import RELEASES, selection
from atlas_geometry import BASE, mesh, write_json, write_rows
from atlas_landmarks import witness
from atlas_local_retreat import Partial, inside, verify_pair
from atlas_recheck import load_trial, read
from atlas_refined import Refined, displacement, setup
from atlas_relax import Sheet, compact, intersect, self_count, stored
from atlas_review import exported
from atlas_tubes import nested, plausible
from atlas_vascular_fit import Offset


def layers(info):
    if info["layer"] == "vessel":
        return "vein" if info["vein"] else "artery"
    return info["layer"]


def nearby(a, b):
    x, y = a.bounds
    lo, hi = b.bounds
    return np.linalg.norm(np.maximum(0., np.maximum(lo - y, x - hi))) <= 2.000001


def describe(a, b, parents, x, y):
    """Return a witness and an invariant set of ancestor triangle pairs."""
    hits = intersect(Sheet(x), Sheet(y))
    mark = witness(x, y, hits=hits)
    if hits is None:
        return mark, set()
    i, j = hits
    if a in parents:
        i = parents[a][i]
    if b in parents:
        j = parents[b][j]
    return mark, set(zip(i.tolist(), j.tolist()))


def check_pair(a, b, parts, prior, trial, parents, targets, guards, roots=None):
    key = frozenset((a, b))
    before, original = describe(a, b, {}, prior[a], prior[b])
    after, candidate = describe(a, b, parents, trial[a], trial[b])
    if key not in targets and key not in guards and min(before["distance"], after["distance"]) > 2.:
        return None
    if key in targets:
        if not original or candidate or after["distance"] < .01 or nested(trial[a], trial[b]):
            raise ValueError("Invalid target separation " + a + " " + b)
        mode = "separated"
    elif original != candidate:
        raise ValueError("Changed adjacent parent faces " + a + " " + b)
    elif original:
        # Equal ancestor IDs alone would miss a slip within the same face.
        # Check every contacting vessel triangle against the corresponding
        # unshifted mesh, including the inserted edge points.
        faces = intersect(Sheet(trial[a]), Sheet(trial[b]))
        for k, mask in zip((a, b), faces, strict=True):
            if parts[k]["layer"] != "vessel":
                continue
            root = roots[k] if k in parents else prior[k]
            before_faces = stored(root.vertices[root.faces[mask]])
            after_faces = trial[k].vertices[trial[k].faces[mask]]
            if not np.array_equal(before_faces, after_faces):
                raise ValueError("Moved adjacent contact vertices " + a + " " + b)
        mode = "contact"
    elif key in guards:
        mode = "protected"
    else:
        mode = "near"
    kind = layers(parts[b])
    same = layers(parts[a]) == kind
    change = round(after["distance"] - before["distance"], 6)
    if key in guards and mode != "protected":
        raise ValueError("Guide is no longer disjoint")
    if same and mode != "contact" and (abs(change) > .00015 or after["distance"] <= 0.):
        raise ValueError("Nearby same-type vessel gap changed " + a + " " + b)
    row = dict(a=a, b=b, layer=kind, same=same, mode=mode, review="pending",
               beforePoints=before["points"], beforeHits=before["hits"], baseline=before["distance"],
               delta=change, **after)
    if mode in ("protected", "near"):
        # Distance from *the previous nearest locations* to the revised
        # surfaces. This records tangential movement hidden by the minimum.
        offsets = []
        for m, p in zip((trial[a], trial[b]), before["points"], strict=True):
            d = igl.point_mesh_squared_distance(np.array([p]), m.vertices, m.faces)[0]
            offsets.append(round(float(np.sqrt(d[0])), 6))
        row["oldSitesMm"] = offsets
        if kind in ("artery", "vein", "nerve"):
            meshes = [prior[b], trial[b]]
            if all(m.is_volume and not self_count(m) for m in meshes):
                if nested(prior[a], prior[b]) or nested(trial[a], trial[b]):
                    raise ValueError("Possible inclusion in vessel neighbourhood " + a + " " + b)
                row["enclosure"] = "screened"
            else:
                row["enclosure"] = "unverified"
    return row


def check_partial(rule, prior, trial):
    a, b = rule.subject, rule.neighbor
    data = verify_pair(prior[a], prior[b], trial[a], trial[b], rule.selected)
    first = intersect(Sheet(prior[a]), Sheet(prior[b]))
    if len(first[0]) != rule.expected:
        raise ValueError("Unexpected initial patch")
    mask = inside(prior[a].triangles_center[first[0]], rule.window)
    if int(mask.sum()) != rule.selected:
        raise ValueError("Changed partial interface")
    original = witness(prior[a], prior[b], hits=tuple(ids[mask] for ids in first))
    local = []
    for key in (a, b):
        m = trial[key]
        ids = inside(m.vertices, rule.window)[m.faces].all(1)
        if not ids.any():
            raise ValueError("No faces in review window")
        local.append(mesh(*compact(m.vertices, m.faces[ids])))
    gap = witness(*local)
    if gap["hits"] or gap["distance"] <= .001:
        raise ValueError("Selected patch is still in contact")
    return dict(a=a, b=b, layer="muscle", same=False, mode="reduced", review="pending",
                beforePoints=original["points"], beforeHits=rule.expected, baseline=0.,
                delta=0., window=rule.window, local=gap, **witness(trial[a], trial[b]), **data)


def inspect(parts, current, trial, tasks):
    selected = [r for r in tasks if isinstance(r, (Refined, Offset, Partial))]
    ids = {r.subject for r in selected}
    if len(ids) != len(selected):
        raise ValueError("Stacked edits")
    partial = {frozenset((r.subject, r.neighbor)): r for r in selected if isinstance(r, Partial)}
    guards = {frozenset((r.subject, r.protect)) for r in selected if getattr(r, "protect", "")}
    targets = {frozenset((r.subject, r.obstacle)) for r in selected if hasattr(r, "obstacle")}
    parents, roots = {}, {}
    for r in selected:
        k = r.subject
        a, q = current[k], trial[k]
        if isinstance(r, Refined):
            root, parents[k], _, _ = setup(r, a, current[r.obstacle])
            displacement(r, a, root, q)
            roots[k] = root
        elif not np.array_equal(a.faces, q.faces) or not plausible(a, q):
            raise ValueError("Invalid vessel offset")
    for k, p in parts.items():
        if p["layer"] == "vessel" and k not in ids:
            a, q = current[k], trial[k]
            if not np.array_equal(a.faces, q.faces) or not np.array_equal(a.vertices, q.vertices):
                raise ValueError("Unlisted vessel edit " + k)
    rows, seen = [], set()
    for k in sorted(ids):
        for j in sorted(parts):
            key = frozenset((k, j))
            if k == j or key in seen or k.startswith("BP3-") != j.startswith("BP3-"):
                continue
            if (key not in targets and key not in guards
                    and not nearby(current[k], current[j]) and not nearby(trial[k], trial[j])):
                continue
            pair = (check_partial(partial[key], current, trial) if key in partial else
                    check_pair(k, j, parts, current, trial, parents, targets, guards, roots))
            if pair:
                rows.append(pair)
                seen.add(key)
        print("Vessel", k, "cumulative", len(rows), flush=True)
    if not (targets | guards | set(partial)).issubset(seen):
        raise ValueError("Missing vessel control")
    return rows


def run(spec, models, folder, dest, versions):
    if dest.resolve().is_relative_to(BASE):
        raise ValueError("Write review evidence outside the checkout")
    for tag in versions:
        _, tasks = selection(spec, tag)
        records = []
        if any(isinstance(r, (Offset, Refined, Partial)) for r in tasks):
            parts, _, current = exported(models, RELEASES[tag])
            trial, _ = load_trial(folder, current, tag, spec)
            records = inspect(parts, current, trial, tasks)
        labels = {"contact": "既有接触", "protected": "间距保护", "near": "邻近", "separated": "目标分离",
                  "reduced": "局部分离，其余仍相交"}
        table = [["血管 ID", "血管", "邻近 ID", "邻近结构", "层", "几何结果", "原相交面数对", "现相交面数对",
                  "原间距 mm", "现间距 mm", "间距变化 mm", "原血管点距新面 mm", "原邻面点距新面 mm", "限制"]]
        for r in records:
            a, b = r["a"], r["b"]
            table.append([a, parts[a]["zh"], b, parts[b]["zh"], r["layer"], labels[r["mode"]],
                          r["beforeHits"], r["hits"], r["baseline"], r["distance"], r["delta"],
                          *r.get("oldSitesMm", ["", ""]), "按原三角面复核，待医学审核"])
        write_rows(dest / ("vessels-" + tag + ".csv"), table)
        write_json(dest / ("vessels-" + tag + ".json"), records)
        print("Checked", tag, len(records), flush=True)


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

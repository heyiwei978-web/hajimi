"""Scan 4.0 supplements separately and enforce the primary atlas baselines."""
import argparse
from collections import Counter
from functools import lru_cache
from pathlib import Path

import igl
import numpy as np

from atlas_branch_fit import prepare
from atlas_crossings import sample_point
from atlas_geometry import KINDS, write_json, write_rows
from atlas_landmarks import witness
from atlas_relax import Sheet, counts, intersect, scan, self_count, solid
from atlas_review import distance
from atlas_source import digest


def close_box(a, b, pad=0.):
    return (a[0] <= b[1] + pad).all() and (a[1] + pad >= b[0]).all()


def count(hits):
    return 0 if hits is None else len(hits[0])


def volumes(a, b, peer):
    """Only compare solids. Self intersections make boolean volumes ambiguous."""
    if not peer.is_volume or self_count(peer):
        return None
    region = solid(peer)
    if not region.num_tri():
        return None
    z = [float((solid(m) ^ region).volume()) for m in (a, b)]
    if not np.isfinite(z).all() or min(z) < -1.e-8 or z[1] > z[0] + 1.e-9:
        raise ValueError("Overlap increased")
    return [round(x, 10) for x in z]


def sampling(before, after, peer, first, last):
    """Measure one surface point per intersecting pair in each direction."""
    def error(m, indices, ref):
        samples = [sample_point(m.triangles[i], peer.triangles[j]) for i, j in zip(*indices)]
        if any(x is None for x in samples):
            raise ValueError("Unverified contact samples")
        points = np.array([x[0] for x in samples], dtype=float) / 1000
        d = igl.point_mesh_squared_distance(points, ref.vertices, ref.faces)[0]
        return round(float(np.sqrt(d.max())), 8)

    start, end = set(first[1]), set(last[1])
    v = volumes(before, after, peer)
    errors = [error(before, first, after), error(after, last, before)]
    if v is None and (start != end or max(errors) > .001):
        raise ValueError("Changed unresolved interface")
    return dict(peerFaces=[len(start), len(end)], gained=len(end-start), lost=len(start-end),
                maxSampleMm=errors, overlapMm3=v)


def protected(parts, primary, modified):
    """Compare both original surfaces to both variants, once per pair.

    This includes layers outside the four #248 checks and all bone surfaces
    within two millimetres. No loss of an unrelated interface is allowed.
    """
    after = primary | modified
    near, contacts = [], []
    for k in sorted(modified):
        a, b = primary[k], after[k]
        bounds = np.array([np.minimum(a.bounds[0], b.bounds[0]), np.maximum(a.bounds[1], b.bounds[1])])
        for j in sorted(primary):
            if k == j or j in modified and j < k:
                continue
            u, v = primary[j], after[j]
            layer = parts[j]["layer"]
            pad = 2.0002 if layer in {"bone", "tendon", "cartilage", "fascia"} else 0.
            if not (close_box(bounds, u.bounds, pad) or close_box(bounds, v.bounds, pad)):
                continue
            first, last = intersect(Sheet(a), Sheet(u)), intersect(Sheet(b), Sheet(v))
            if bool(first) != bool(last):
                raise ValueError("Changed primary contact " + k + " " + j)
            if first:
                check = dict(a=k, b=j, layer=layer, before=count(first), after=count(last))
                if j in modified:
                    raise ValueError("Coupled adjustment needs separate review")
                if check["after"] != check["before"]:
                    check.update(sampling(a, b, u, first, last))
                contacts.append(check)
            if pad:
                start = 0. if first else distance(a, u)
                end = 0. if last else distance(b, v)
                if min(start, end) <= 2.:
                    if (start <= 2. < end or end > start + .00015):
                        raise ValueError("Nearby surface receded " + k + " " + j)
                    near.append(dict(a=k, b=j, layer=layer, before=round(start, 6),
                                     after=round(end, 6), review="pending"))
    return contacts, near


def classify(a, b):
    if b["layer"] == "vessel":
        return "same" if a["vein"] == b["vein"] else "mixed"
    return b["layer"]


def survey(index, parts, phases, vessels, tasks):
    """Check every supplemental pair. Never compare across source releases."""
    extra = {p["id"]: p for p in index["models"]}
    subjects = parts | extra
    approved = {(t["id"], k) for k, r in tasks.items() for t in r["targets"]}
    rows = []

    @lru_cache(maxsize=64)
    def sheet(p, key):
        return Sheet(vessels[key] if key in vessels else phases[p][key])

    for k, m in sorted(vessels.items()):
        left = sheet(0, k)
        for j in sorted(subjects):
            if j in vessels and k <= j:
                continue
            hits = []
            peers = []
            for p, models in enumerate(phases):
                other = vessels[j] if j in vessels else models[j]
                peers.append(other)
                if not close_box(m.bounds, other.bounds):
                    hits.append(None)
                else:
                    reuse = next((i for i in range(p) if peers[i] is other), None)
                    hits.append(hits[reuse] if reuse is not None else intersect(left, sheet(p, j)))
            if not any(hits):
                continue
            baseline, end = hits[-2:]
            fixed = (k, j) in approved
            if fixed:
                if not baseline or end:
                    raise ValueError("Unresolved target " + k + " " + j)
                approved.remove((k, j))
            elif bool(end) != bool(baseline):
                raise ValueError("Unexpected interface change " + k + " " + j)
            kind = classify(extra[k], subjects[j])
            note = "补充视图已分离，间隙与附着仍待审核" if fixed else {
                "same": "同类管道表面相交，分支或端部关系未确认",
                "mixed": "动静脉表面相交，需核查走行",
                "muscle": "血管与肌肉相交，未判定正常入肌",
                "bone": "骨面相交，核查管孔与走行",
            }.get(kind, "与其他层表面相交，关系未确认")
            pair = dict(a=k, b=j, kind=kind, source=count(hits[0]), display=count(hits[1]),
                        baseline=count(baseline), fixed=fixed, review="pending", note=note)
            if end or fixed:
                pair.update(witness(m, peers[-1], hits=end))
                pair["originalPoints"] = (witness(m, peers[-2], hits=baseline)["points"]
                                          if baseline and peers[-1] is not peers[-2] else pair["points"])
                if fixed and pair["distance"] <= 0:
                    raise ValueError("Ambiguous gap in supplemental surface")
                if end and peers[-2] is not peers[-1]:
                    pair["changes"] = sampling(peers[-2], peers[-1], m, baseline[::-1], end[::-1])
            else:
                pair.update(hits=0, note="源版或旧展示相交，主候选已无相交")
            rows.append(pair)
    if approved:
        raise ValueError("Missing authorised targets")
    sheet.cache_clear()
    return rows


def metrics(parts, primary, modified, rows):
    fixed = primary | modified
    before = scan(parts, primary)
    after = scan(parts, fixed, previous=before, changed=set(modified))
    stats = {}
    for kind, (n, prior), (total, current) in zip(KINDS, counts(before), counts(after)):
        if total != n or prior.keys() != current.keys():
            raise ValueError("Changed primary population or contacts " + kind)
        groups = {KINDS[2]: {"muscle"}, KINDS[3]: {"same", "mixed", "nerve"}}.get(kind, set())
        subset = [r for r in rows if r["kind"] in groups]
        prior_extra = sum(bool(r["baseline"]) for r in subset)
        new_extra = sum(bool(r["hits"]) for r in subset)
        stats[kind] = dict(primary=len(prior), primaryFaces=[sum(prior.values()), sum(current.values())],
                           supplemental=[prior_extra, new_extra],
                           combined=[len(prior) + prior_extra, len(current) + new_extra])
    return stats


def run(selection, source, archive, models, trial, dest):
    index, parts, raw, scene, primary, vessels, _, tasks, modified = prepare(
        selection, source, archive, models, trial, dest)
    contacts, close = protected(parts, primary, modified)
    print("Retained contacts, close surfaces", len(contacts), len(close), flush=True)
    rows = survey(index, parts, [raw, scene, primary, primary | modified], vessels, tasks)
    tally = dict(Counter(r["kind"] for r in rows if r["hits"]))
    print("Active supplemental interfaces", tally, flush=True)
    stats = metrics(parts, primary, modified, rows)
    print("Primary and supplemental", [v["combined"] for v in stats.values()], flush=True)
    data = dict(review="pending", primary=index["primary"], manifest=index["manifest"],
                metrics=stats, other=contacts, nearby=close, pairs=rows)
    write_json(dest / "interfaces.json", data)
    index["interfaces"] = digest((dest / "interfaces.json").read_bytes())
    names = {v["id"]: v["zh"] for v in [*parts.values(), *index["models"]]}
    columns = ["补充 ID", "补充结构", "相邻 ID", "相邻结构", "类型", "源版面数对", "既有展示面数对",
               "主候选面数对", "补充候选面数对", "分离间距 mm", "记录", "状态"]
    write_rows(dest / "interfaces.csv", [columns] + [
        [r["a"], names[r["a"]], r["b"], names[r["b"]], r["kind"], r["source"], r["display"],
         r["baseline"], r["hits"], r.get("distance", "") if r["fixed"] else "", r["note"], "待医学审核"]
        for r in rows])
    write_json(dest / "index.json", index)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    for name in ("selection", "source", "archive", "models", "trial", "destination"):
        parser.add_argument(name, type=Path)
    run(*vars(parser.parse_args()).values())

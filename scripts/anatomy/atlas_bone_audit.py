"""Re-open the vessel overlay and compare combined 4.0 geometry in millimetres."""
import argparse
from functools import lru_cache
import gzip
import io
from pathlib import Path
import re

import numpy as np
import trimesh

from atlas_bone_context import inside, measure, neighbours, valid
from atlas_bone_export import baseline
from atlas_bone_fit import assess, guide_proof, tips
from atlas_geometry import BASE, KINDS, TUBES, mesh, write_json, write_rows
from atlas_landmarks import witness
from atlas_recheck import read
from atlas_relax import Sheet, counts, intersect, scan
from atlas_source import digest
from atlas_tubes import contacts
from atlas_vessel_context import check_pair, nearby
from atlas_vessel_sections import check_sections


def read_candidate(folder, item, definition, m, bone, piece=None):
    k = definition["subject"]
    node = piece.node if piece else k
    if (("routeGuard" in definition) != bool(piece and piece.guard)
            or item.get("sourceNode") != definition.get("sourceNode")
            or definition.get("sourceNode") != (piece.node if piece else None)
            or not re.fullmatch("[0-9a-f]{64}", item["gzipSha256"])
            or item["asset"] != item["gzipSha256"] + ".glb.gz" or item["rule"] != definition
            or item["id"] != k or item["layer"] != "vessel" or item["node"] != "TRY-" + node
            or item["review"] != "pending"):
        raise ValueError("Wrong adjustment")
    packed = (folder / "objects" / item["asset"]).read_bytes()
    if digest(packed) != item["gzipSha256"] or len(packed) != item["gzipBytes"]:
        raise ValueError("Changed vessel object")
    glb = gzip.decompress(packed)
    if digest(glb) != item["glbSha256"] or len(glb) != item["glbBytes"]:
        raise ValueError("Changed GLB")
    scene = trimesh.load(io.BytesIO(glb), file_type="glb", process=False)
    t, name = scene.graph[item["node"]]
    g = scene.geometry[name]
    if not np.array_equal(t, np.eye(4)) or set(scene.graph.nodes_geometry) != {item["node"]}:
        raise ValueError("Wrong scene")
    stored = mesh(g.vertices * 1000., g.faces)
    q = piece.combine(stored) if piece else stored
    stats = assess(m, bone, q, tips(m))
    if piece:
        stats["component"] = piece.metrics(q, bone)
    src = piece.part if piece else m
    volumes = [round(float(v.volume), 6) for v in (src, src, stored)]
    if volumes != item["volumeMm3"] or item["triangles"] != [len(src.faces), len(stored.faces)]:
        raise ValueError("Wrong component volume or face count")
    steps = np.linalg.norm(q.vertices - m.vertices, axis=1)
    if (int((steps > 0).sum()) != item["movedVertices"]
            or round(float(steps.max()), 6) != item["routeShiftMm"]
            or not 0 < steps.max() <= definition["step"] + .00015
            or any(item["proof"][key] != value for key, value in stats.items())
            or witness(m, bone) != item["before"] or witness(q, bone) != item["after"]
            or not np.array_equal(np.round(stored.bounds, 6), item["bounds"])):
        raise ValueError("Stored route metrics do not match")
    return q


def changed(variants, folders, rules, parts, raw, prior, pieces):
    updates = {}
    for definition, v in zip(rules, variants, strict=True):
        k, j = definition["subject"], definition["bone"]
        if (k in updates or v["zh"] != parts[k]["zh"] or v["en"] != parts[k]["en"]
                or not np.array_equal(raw[k].vertices, prior[k].vertices)
                or not np.array_equal(raw[k].faces, prior[k].faces)):
            raise ValueError("Stacked route changes")
        if k in pieces and v["originalAsset"] != parts[k]["asset"]:
            raise ValueError("Unexpected source of supplemental vessel")
        updates[k] = read_candidate(folders, v, definition, prior[k], prior[j], pieces.get(k))
        if definition.get("guide"):
            proof = guide_proof(prior[k], updates[k], prior[definition["guide"]])
            if v["proof"]["guide"] != proof:
                raise ValueError("Changed arterial guide proof")
    return updates


def all_layers(parts, before, after, variants):
    targets = {frozenset((v["id"], v["rule"]["bone"])) for v in variants}
    guards = {frozenset((v["id"], v["rule"]["guide"])) for v in variants if v["rule"].get("guide")}
    pairs, seen = [], set()
    clean = lru_cache(maxsize=None)(lambda k: valid(before[k]))
    for model in variants:
        a = model["id"]
        for b in sorted(before):
            key = frozenset((a, b))
            if (a == b or key in seen or (not nearby(before[a], before[b]) and not nearby(after[a], after[b]))):
                continue
            r = check_pair(a, b, parts, before, after, {}, targets, guards)
            if not r:
                continue
            if r["mode"] == "contact":
                # Compare raw face IDs in reverse order as well. A fixed
                # triangle boundary alone does not guarantee fixed interiors.
                old = contacts(Sheet(before[b]), Sheet(before[a]))
                new = contacts(Sheet(after[b]), Sheet(after[a]))
                if old != new:
                    raise ValueError("Changed reverse contact " + a + " " + b)
                if clean(b):
                    for x, y in ((a, b), (b, a)):
                        if before[x] is after[x]:
                            continue
                        ids, _ = inside(before[x], before[y])
                        if not np.array_equal(before[x].vertices[ids], after[x].vertices[ids]):
                            raise ValueError("Moved protected interior " + x + " " + y)
                    volumes = [measure(v[a], v[b], True)["overlapMm3"] for v in (before, after)]
                    if abs(volumes[1]-volumes[0]) > .000001:
                        raise ValueError("Changed other overlap " + a + " " + b + " " + str(volumes))
                    r["overlapMm3"] = volumes
            elif r["mode"] == "separated":
                volumes = [measure(v[a], v[b], True)["overlapMm3"] for v in (before, after)]
                if volumes != [model["initialOverlapMm3"], 0.] or r["distance"] < .01:
                    raise ValueError("Inconsistent separation")
                r["overlapMm3"] = volumes
            elif abs(r["delta"]) > .00015 or max(r["oldSitesMm"]) > .00015:
                raise ValueError("Changed nearby surface " + a + " " + b + " " + str(r["delta"]))
            seen.add(key)
            pairs.append(r)
        print("Adjacent checks", a, len(pairs), flush=True)
    protected = {frozenset((m["id"], b)) for m in variants for b in m["proof"]["protectedSites"]}
    if not (protected | guards | targets).issubset(seen):
        raise ValueError("Missed control")
    return pairs


def validate_counts(parts, before, after, subjects):
    first = scan(parts, before)
    last = scan(parts, after, previous=first, changed=subjects)
    stats = {}
    for label, (n, old), (total, new) in zip(KINDS, counts(first), counts(last), strict=True):
        if n != total or old != new:
            raise ValueError("Changed interaction " + label)
        for a, b in old:
            if not {a, b}.intersection(subjects):
                continue
            if contacts(Sheet(before[a]), Sheet(before[b])) != contacts(Sheet(after[a]), Sheet(after[b])):
                raise ValueError("Different triangle IDs")
        stats[label] = dict(checked=total, pairs=len(old), faces=sum(old.values()))
    return stats


def bone_rows(parts, data, after, variants):
    expected = {(r["a"], r["b"]): r for r in data["contacts"]}
    fixed = {(m["id"], m["rule"]["bone"]): m for m in variants}
    bounds = {k: m.bounds for k, m in after.items() if parts[k]["layer"] == "bone"}
    tubes = [k for k in after if parts[k]["layer"] in TUBES]
    if (len(expected) != len(data["contacts"]) or len(tubes)*len(bounds) != data["tested"]
            or not fixed.keys() <= expected.keys()):
        raise ValueError("Incomplete course screen")
    sheets = {k: Sheet(after[k]) for k in bounds}
    results = {}
    for a in sorted(tubes):
        left = Sheet(after[a])
        for b in sorted(neighbours(after[a], bounds)):
            h = intersect(left, sheets[b])
            if h is None:
                continue
            key = a, b
            if key not in expected or key in fixed or len(h[0]) != expected[key]["hits"]:
                raise ValueError("New or changed bone contact " + a + " " + b)
            results[key] = witness(after[a], after[b], hits=h)
    if results.keys() != expected.keys()-fixed.keys():
        raise ValueError("Unlisted bone separation")
    rows = []
    for key, r in expected.items():
        meta = dict(r, beforeHits=r["hits"], fixed=key in fixed)
        if key in fixed:
            v = fixed[key]
            if (v["before"]["hits"] != r["hits"] or v["initialOverlapMm3"] != r["overlapMm3"]
                    or v["after"]["hits"] != 0):
                raise ValueError("Unexpected bone comparison")
            meta.update(beforePoints=v["before"]["points"], step=v["routeShiftMm"], **v["after"])
        else:
            meta.update(results[key])
        rows.append(meta)
    return rows


def audit(selection, models, trial, branches, survey, folder, dest):
    if dest.exists() or any(dest.resolve().is_relative_to(d.resolve())
                            for d in [BASE, selection, models, trial, branches, survey, folder]):
        raise ValueError("Use a separate report directory")
    sources, parts, raw, _, before, definitions, _, screen, pieces = baseline(selection, models, trial, branches, survey)
    index = read(folder / "adjustments.json")
    if any(index[k] != v for k, v in sources.items()):
        raise ValueError("Unexpected input release")
    variants = index["variants"]
    updates = changed(variants, folder, definitions, parts, raw, before, pieces)
    after = before | updates
    print("Read back", len(variants), "objects", flush=True)
    sections = {}
    for k in sorted(updates):
        if k in pieces:
            sections[k] = check_sections(pieces[k].part, pieces[k].isolate(after[k]))
        else:
            sections[k] = check_sections(before[k], after[k])
    checks = all_layers(parts, before, after, variants)
    print("Rechecking bones", flush=True)
    rows = bone_rows(parts, screen, after, variants)
    print("Rechecking four interaction groups", flush=True)
    metrics = validate_counts(parts, before, after, set(updates))
    count = sum(not r["fixed"] for r in rows)
    record = dict(**sources, index=digest((folder / "adjustments.json").read_bytes()), metrics=metrics,
                  checked=screen["tested"], prior=len(rows), current=count, results=rows,
                  controls=checks, sections=sections, sourceOnly=screen["sourceOnly"])
    write_json(dest / "course.json", record)
    write_rows(dest / "course.csv", [["ID", "血管神经", "骨 ID", "骨", "补充标签", "原始面数对", "调整前", "调整后",
                                     "最小间距 mm", "最大位移 mm", "调整前交集 mm³", "调整后交集 mm³", "状态"]] + [
        [r["a"], parts[r["a"]]["zh"], r["b"], parts[r["b"]]["zh"], r["supplemental"], r["source"],
         r["beforeHits"], r["hits"], r["distance"], r.get("step", 0.), r["overlapMm3"],
         0. if r["fixed"] else r["overlapMm3"], "已分离，待医学审核" if r["fixed"] else "仍相交，待医学审核"]
        for r in rows])
    write_rows(dest / "controls.csv", [["管道", "名称", "邻居", "邻居名称", "核查", "原相交", "现相交",
                                       "原间距 mm", "现间距 mm", "原交集 mm³", "现交集 mm³", "状态"]] + [
        [r["a"], parts[r["a"]]["zh"], r["b"], parts[r["b"]]["zh"], r["mode"], r["beforeHits"], r["hits"],
         r["baseline"], r["distance"], *r.get("overlapMm3", ["", ""]), "待医学审核"] for r in checks])
    write_rows(dest / "sections.csv", [["ID", "血管", "取样轴", "轮廓数", "最小面积比", "最大面积比",
                                       "最小比对应原面积 mm²", "映射轮廓的向量面积 mm²", "状态"]] + [
        [k, parts[k]["zh"], name, rec["count"], rec["minimum"]["ratio"], rec["maximum"]["ratio"],
         rec["minimum"]["beforeMm2"], rec["minimum"]["transportedMm2"], "待医学审核"]
        for k, detail in sections.items() for name, rec in detail.items()])
    print(record["checked"], record["prior"], record["current"], metrics, flush=True)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    for name in ("selection", "models", "trial", "branches", "survey", "folder", "destination"):
        parser.add_argument(name, type=Path)
    audit(*vars(parser.parse_args()).values())

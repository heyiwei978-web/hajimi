"""Build regional BP3D assets outside dist; keep IDs, provenance and QA in Git."""
import argparse
from collections import defaultdict
import json
from pathlib import Path
import subprocess

import numpy as np

from atlas_geometry import BASE, KINDS, TUBES, gap, mesh, report, write_json, write_rows
from atlas_relax import counts, metrics, scan, self_count, sizes, solve
from atlas_tubes import fit_veins
from atlas_refine import refine_fixed
from atlas_restore import recover
from atlas_thorax import fit_ribs
from atlas_floor import fit_floor, other_contacts
from atlas_fine import fit_edges
from atlas_shoulder import fit_shoulders
from atlas_scapular import fit_scapular
from atlas_margin import fit_margins, fit_rib_margin
from atlas_proximity import restore_proximity
from atlas_mutual import refine_mutual
from atlas_source import ARCHIVE, REFERENCE, ROOT, digest, load, table
from convert import encode_glb

STAGES = ("lower", "trunk", "upper", "head", "organs", "surface", "neuro", "pelvic")
EVIDENCE = BASE / "docs/anatomy-body"


def frame(obj):
    return (obj.bounds / 1000).round(7).tolist()


def anatomical_axis(m):
    # Resample by triangle area instead of the number of vertices. The axis
    # is solely a shader hint, never an origin, insertion or measured fibre.
    x, w = m.triangles_center, m.area_faces
    c = np.average(x, axis=0, weights=w)
    values, axes = np.linalg.eigh((x-c).T @ ((x-c)*w[:, None]))
    axis = axes[:, -1]
    if axis[np.argmax(np.abs(axis))] < 0:
        axis *= -1
    return axis.round(6).tolist(), round(float(values[-1] / max(values[-2], 1.e-8)), 3)


def surface_review(parts, raw, models, rejected, dest):
    rows = [["ID", "部位", "肌肉", "原三角形", "展示三角形", "原体积估算 mm³", "展示体积估算 mm³",
             "保留比例", "原自交面数对", "展示自交面数对", "原分量", "展示分量", "展示最大分量体积占比",
             "状态"]]
    for k, p in parts.items():
        if p["layer"] != "muscle":
            continue
        a, b = raw[k], models[k]
        ratio = b.volume / a.volume if a.volume > 0 else None
        t0, t1 = self_count(a), self_count(b)
        n0, n1 = metrics(a)[0], metrics(b)
        flags = []
        if k in rejected:
            flags.append(rejected[k])
        if ratio is None or ratio < .9:
            flags.append("体积需重点复核")
        if t1:
            flags.append("仍有自交")
        if n1[0] > n0:
            flags.append("新增小分量")
        if not a.is_watertight:
            flags.append("源面未闭合，体积仅作诊断")
        if t1 > t0:
            raise ValueError("Increased self intersections " + k)
        p["direction"], p["axisRatio"] = anatomical_axis(a)
        p["shapeFlags"] = flags
        p["displayTriangles"] = len(b.faces)
        p["volumeRatio"] = round(float(ratio), 5) if ratio is not None else None
        rows.append([k, p["stage"], p["zh"], len(a.faces), len(b.faces), round(a.volume, 3),
                     round(b.volume, 3), p["volumeRatio"], t0, t1, n0, n1[0], round(n1[1], 7),
                     "，".join(flags + ["待医学审核"])])
    write_rows(dest / "muscle-surfaces.csv", rows)


def attachment_review(parts, raw, models, dest):
    # Only check explicitly mapped endpoints. Never infer targets by nearest bone.
    data = json.loads((ROOT / "attachments.json").read_text(encoding="utf-8"))
    rows = [["ID", "结构", "端", "参照ID", "参照", "原距离 mm", "展示距离 mm", "取样说明", "来源", "结论"]]
    for k, p in parts.items():
        if p["layer"] != "tendon":
            continue
        if k not in data:
            rows.append([k, p["zh"], "两端", "", "", "", "", "", "", "缺少端点，待医学审核"])
            continue
        for entry in data[k]:
            target = entry["target"]
            if parts[target]["side"] != p["side"]:
                raise ValueError("Attachment side error")
            distances = []
            for scene in (raw, models):
                t = scene[k]
                y = t.triangles_center[:, 1]
                f = (y - y.min()) / max(1.e-8, y.max()-y.min())
                mask = f < .25 if entry["end"] == "low" else f > .75
                band = t.submesh([np.flatnonzero(mask)], append=True, repair=False)
                distances.append(round(float(gap(band, scene[target])), 6))
            state = "超过 2 mm，待医学审核" if distances[-1] > 2 else "局部近接，待医学审核"
            rows.append([k, p["zh"], entry["label"], target, parts[target]["zh"], *distances,
                         "按纵轴端部 25% 三角形，交叉记 0，不代表止点正确", entry["ref"], state])
    write_rows(dest / "attachments.csv", rows)
    return dict(samples=sum(bool(row[4]) for row in rows[1:]),
                over2mm=sum(bool(row[4]) and row[6] > 2 for row in rows[1:]),
                unknown=sum(not row[4] for row in rows[1:]))


def audit_body(parts, raw, models, before, rejected, dest, origin=REFERENCE):
    after = scan(parts, models)
    print("Final surface contacts", sizes(after), flush=True)

    def reason(a, b):
        if parts[a]["layer"] in TUBES and parts[b]["layer"] in TUBES:
            if parts[a]["layer"] != parts[b]["layer"]:
                return "神经与血管交会，未判定为正常，待修及医学审核"
            if parts[a]["layer"] == "nerve":
                return "神经表面交会，分支关系待医学审核"
            if parts[a]["vein"] != parts[b]["vein"]:
                return "动静脉交会，不能仅凭伴行判为正常，待修及医学审核"
            return "同类血管，汇合或管壁交会未区分，待医学审核"
        k = a if a in rejected else b
        return rejected.get(k, "表面仍相交") + "，待修及医学审核"

    dest.mkdir(parents=True, exist_ok=True)
    by_stage = {}
    order = list(dict.fromkeys(p["stage"] for p in parts.values()))
    pair_metrics = report(counts(before), counts(after), parts, dest / "interfaces.csv", reason)
    # Assign each pair to the last introduced stage once, including seam contacts.
    for stage in order:
        by_stage[stage] = {}
        for k, (_, pre), (_, post) in zip(KINDS, before, after):
            def owned(pair):
                return max((parts[x]["stage"] for x in pair), key=order.index) == stage
            by_stage[stage][k] = dict(before=sum(map(owned, pre)), after=sum(map(owned, post)))
    surface_review(parts, raw, models, rejected, dest)
    pins = attachment_review(parts, raw, models, dest)
    names = [["ID", "中文", "原名", "侧别", "层", "分区", "关节分组", "来源", "状态"]]
    paths = [["ID", "部位", "名称", "原名", "最大局部位移 mm", "状态"]]
    for k, p in parts.items():
        names.append([k, p["zh"], p["en"], p["side"], p["layer"], p["region"],
                      p.get("joint", ""), " ".join(src["element"] for src in p["sources"]),
                      "待医学审核"])
        if p["layer"] in TUBES:
            move = np.linalg.norm(models[k].vertices - raw[k].vertices, axis=1).max()
            if round(float(move),6) != p.get("routeShiftMm",0) or (move and not p.get("vein")):
                raise ValueError("Unexpected route change " + k)
            if not np.array_equal(raw[k].faces, models[k].faces):
                raise ValueError("Route topology changed " + k)
            paths.append([k, p["stage"], p["zh"], p["en"], round(float(move), 5),
                          "超过 10 mm，待医学审核" if move > 10 else "待医学审核"])
    if len(set(row[1] for row in names[1:])) != len(parts):
        raise ValueError("Duplicate Chinese names")
    write_rows(dest / "names.csv", names)
    write_rows(dest / "paths.csv", paths)
    write_json(dest / "checks.json", dict(
        review="pending", source=origin["inputs"], units="mm",
        method="AABB + libigl/CGAL triangle intersections on float32 GLB coordinates",
        pairs=pair_metrics, byIntroduction=by_stage, attachments=pins, names=len(parts),
        vesselsAndNerves=len(paths)-1, over10mm=[r[0] for r in paths[1:] if r[4] > 10],
        rejected=rejected))


def split(parts, raw, models):
    packs = defaultdict(list)
    for k, p in parts.items():
        p["bounds"] = frame(raw[k])
        pair = (p["region"], p["side"], p["layer"], p.get("depth", "all"))
        if p["layer"] == "muscle" or p.get("routeShiftMm"):
            for version in ("source", "display"):
                packs[pair + (version,)].append(k)
        else:
            packs[pair + ("shared",)].append(k)
    for label in sorted(packs):
        meshset = raw if label[-1] == "source" else models
        group, total = [], 0
        for k in sorted(packs[label]):
            count = len(meshset[k].faces)
            if total + count > 115000 and group:
                yield label, group, meshset
                total, group = 0, []
            total += count
            group.append(k)
        if group:
            yield label, group, meshset


def produce(parts, raw, models, output, root=ROOT, origin=REFERENCE, *, candidate=None):
    output.mkdir(exist_ok=True, parents=True)
    plan = []
    comparison = root != ROOT
    if any(comparison != (p["stage"] == "comparison") for p in parts.values()):
        raise ValueError("Unexpected release")
    tag = "-comparison" if comparison else ""
    credit = origin["credit"] + (". Adapted for teaching. Independent 3.0 web reference and display." if comparison
                                 else ". Adapted for teaching. Display interfaces and source surfaces.")
    for label, ids, data in split(parts, raw, models):
        name = "-".join(label) + "-" + ids[0].removeprefix("BP3-")
        path = output / (name + ".glb")
        meshes = {k: mesh(data[k].vertices/1000, data[k].faces) for k in ids}
        glb = encode_glb(meshes, credit=credit)
        path.write_bytes(glb)
        plan.append(dict(id=name, region=label[0], side=label[1], layer=label[2],
                         depth=label[3], version=label[4], parts=ids,
                         maxVertices=max(len(m.vertices) for m in meshes.values()),
                         triangles=sum(len(m.faces) for m in meshes.values()),
                         glbBytes=len(glb), glbSha256=digest(glb)))
    write_json(output / ("plan"+tag+".json"), plan)
    args = ["node", str(Path(__file__).with_name("atlas_pack.mjs")), str(output)]
    if comparison:
        args.append("--comparison")
    subprocess.run(args, check=True)
    entries = json.loads((output / ("packed"+tag+".json")).read_text(encoding="utf-8"))
    manifest = {k: origin[k] for k in ("version", "dataset", "tree", "credit", "source",
                                         "license", "notice", "review", "inputs")}
    manifest.update(transform="OBJ mm (x,y,z) -> glTF metres (x,z,-y)/1000",
                    modifications="Selection, merged vertices, region grouping, bilingual labels, "
                    "optional muscle and local venous surface fitting, estimated principal-axis shading. "
                    "No change to protected source files. Review only.",
                    parts=list(parts.values()), models=entries)
    if comparison:
        manifest["modifications"] = ("Independent release, selected OBJ surfaces, merged vertices, checked "
                                     "web simplification, bilingual labels, optional display-only muscle "
                                     "interface adjustments and illustrative principal-axis shading.")
    write_json((candidate or root) / "manifest.json", manifest)
    print("Archive", len(parts), len(entries), sum(e["bytes"] for e in entries), flush=True)


def build(source, archive, stages, output):
    if output.resolve().is_relative_to(BASE.resolve()):
        raise ValueError("Keep model bytes outside the site checkout")
    titles = defaultdict(list)
    for stage in stages:
        for p in table(stage):
            titles[p["zh"]].append(p["id"])
    duplicates = {zh: ids for zh, ids in titles.items() if not zh or len(ids) != 1}
    if duplicates:
        raise ValueError(f"Missing or duplicate regional names: {duplicates}")
    parts, raw = load(source, archive, stages)
    print("Pinned sources", len(parts), sum(len(m.faces) for m in raw.values()), flush=True)
    # Reproduce the staged release. The opt-in shell was added after the
    # original vessel and muscle fits. It has a separate intersection report
    # and cannot retroactively select a different course for a finger vein.
    later = {k: p for k, p in parts.items() if p["stage"] in ("surface", "neuro", "pelvic")}
    floor = {k for k, p in later.items() if p["stage"] == "pelvic"}
    if any(p["layer"] not in ("skin", "organ", "soft") for k, p in later.items() if k not in floor):
        raise ValueError("Review the new tissue before changing the baseline")
    extra = {k: raw.pop(k) for k in later}
    for k in later:
        parts.pop(k)
    before = scan(parts, raw)
    print("Source surface contacts", sizes(before), flush=True)
    models, rejected = solve(parts, raw, before, output / "cache")
    fit_veins(parts, raw, models, before, EVIDENCE)
    refine_fixed(parts, raw, models, rejected, EVIDENCE)
    recover(parts, raw, models, EVIDENCE)
    refine_mutual(parts, raw, models, rejected, EVIDENCE)
    fit_ribs(parts, raw, models, rejected, EVIDENCE)
    parts.update(later)
    raw.update(extra)
    models.update(extra)
    if floor:
        fit_floor(parts, raw, models, EVIDENCE)
        fit_edges(parts, raw, models, EVIDENCE)
        fit_shoulders(parts, raw, models, EVIDENCE)
        fit_margins(parts, raw, models, EVIDENCE)
        fit_rib_margin(parts, raw, models, EVIDENCE)
        restore_proximity(parts, raw, models, EVIDENCE)
        fit_scapular(parts, raw, models, EVIDENCE)
        other_contacts(parts, raw, models, EVIDENCE)
        before = scan(parts, raw, previous=before, changed=set(floor))
    audit_body(parts, raw, models, before, rejected, EVIDENCE)
    produce(parts, raw, models, output)


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--source", type=Path, required=True)
    parser.add_argument("--archive", type=Path)
    parser.add_argument("--output", type=Path, required=True)
    parser.add_argument("--through", choices=STAGES, default="lower")
    args = parser.parse_args()
    build(args.source, args.archive or args.source / ARCHIVE,
          STAGES[:STAGES.index(args.through)+1], args.output)

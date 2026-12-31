"""Reopen the spinal study and all reference models. Export paired measurements."""
import argparse
from collections import Counter
from pathlib import Path

from atlas_geometry import BASE, write_json, write_rows
from atlas_recheck import read
from atlas_segments import digest, parse_obj, validate_index
from atlas_spine import verify_rules
from atlas_spine_fit import fit, fragment_pack, load_component, read_spine
from atlas_spine_pairs import pair_report, STATES


def load_scene(selection, source, reference, spine):
    ref = read(reference / "segments.json")
    report = read(spine / "spine.json")
    reference_spec = read(selection / "segments.json")
    spec = read(selection / "spine.json")
    records = (source / "FMA2Obj.txt").read_bytes()
    verify_rules(spec, ref, records)
    validate_index(reference_spec, records)
    if (report["definition"] != digest((selection / "spine.json").read_bytes())
            or report["reference"] != digest((reference / "segments.json").read_bytes())
            or report["review"] != "pending" or len(report["models"]) != len(spec["models"])):
        raise ValueError("Stale comparison pack")
    index, shapes = {}, {}
    for spec_set, manifest in ((spec, report), (reference_spec, ref)):
        for expected, item in zip(spec_set["models"], manifest["models"], strict=True):
            k = item["id"]
            if k in index or any(item[t] != value for t, value in expected.items()):
                raise ValueError("Source selection changed " + k)
            index[k] = item
            data = (source / "obj" / (item["element"] + ".obj")).read_bytes()
            if spec_set is spec:
                shapes[k] = read_spine(spine, item, data, spec["repairs"].get(k))
            else:
                original, _, _ = parse_obj(item, data)
                component = load_component(original, reference, item)
                if item["mode"] == "primary":
                    shapes[k] = dict(original=component)
    return index, shapes, spec, report


def tables(destination, index, data, slices):
    rows = [["结构 A", "名称 A", "结构 B", "名称 B", "另版对照", "目标", "阶段", "相交面片对", "最小距离 mm",
             "交集 mm³", "交集分量", "在 B 内的 A 顶点", "A 顶点取样最深 mm", "状态"]]
    titles = dict(original="原始全部", principal="原始主片", cleaned="主片修整", adjusted="局部调整")
    for item in data["comparisons"]:
        a, b = item["a"], item["b"]
        for mode in STATES:
            q = item["measurements"][mode]
            rows.append([a, index[a]["zh"], b, index[b]["zh"], int(item["alternative"]), int(item["target"]),
                         titles[mode], q["hits"], q["distance"], q["overlapMm3"], q["overlapParts"],
                         q["embedded"], q["maxDepthMm"], "待医学审核"])
    write_rows(destination / "comparisons.csv", rows)
    write_rows(destination / "other-bones.csv",
               [["管道", "原名译名", "骨", "骨名", "另版对照", "相交面片对", "状态"]] +
               [[p["a"], index[p["a"]]["zh"], p["b"], index[p["b"]]["zh"], int(p["alternative"]),
                 p["hits"], "待医学审核"] for p in data["fixedContacts"]])
    write_rows(destination / "slices.csv", [["高度 mm", "偏移 mm", "轮廓", "调整前面积 mm²",
                                           "调整后面积 mm²", "对齐后对称差面积 mm²"]] +
               [[p[k] for k in ("heightMm", "offsetMm", "contours", "beforeMm2", "afterMm2", "differenceMm2")]
                for p in slices])


def run(selection, source, reference, spine, destination):
    if destination.exists() or any(destination.resolve().is_relative_to(p.resolve())
                                   for p in (BASE, selection, source, reference, spine)):
        raise ValueError("Use an empty, separate output")
    rules = selection / "spine-shift.json"
    rule = read(rules)
    index, shapes, spec, report = load_scene(selection, source, reference, spine)
    additions = {m["id"] for m in spec["models"]}
    if rule["subject"] not in spec["repairs"] or not set(rule["targets"]) <= additions:
        raise ValueError("Shift outside selected comparisons")
    print("Loaded views", len(index), len(shapes), flush=True)
    (destination / "objects").mkdir(parents=True)
    m, parents, obj, proof, slices = fit(rule, index, shapes, destination)
    subject = rule["subject"]
    extra = fragment_pack(destination, index[subject], shapes[subject],
                          [r for r in report["fragments"] if r["owner"] == subject])
    shapes[subject]["adjusted"] = m
    print("Decoded and resliced", obj["gzipBytes"], len(slices), flush=True)
    data = pair_report(index, shapes, rule, parents, additions, spec["repairs"])
    results = dict(review="pending", reference=report["reference"], source=report["definition"],
                   spine=digest((spine / "spine.json").read_bytes()), definition=digest(rules.read_bytes()),
                   rule=rule, pack=obj, pieces=extra, proof=proof, **data)
    tables(destination, index, results, slices)
    write_json(destination / "spine-audit.json", results)
    for mode in STATES:
        print(mode, Counter(index[v["b"]]["layer"] for v in data["comparisons"]
                            if v["measurements"][mode]["hits"] and not v["alternative"]))
    print("Neural and fixed pairs", data["neuralTests"], data["fixedTests"],
          "other contacts", len(data["fixedContacts"]), flush=True)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    for name in ("selection", "source", "reference", "spine", "destination"):
        parser.add_argument(name, type=Path)
    run(**vars(parser.parse_args()))

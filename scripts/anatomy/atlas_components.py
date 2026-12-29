"""Local X check for entire disconnected components, without assigning laterality."""
import argparse
import csv
from collections import Counter
from pathlib import Path

import numpy as np
from trimesh.graph import connected_component_labels

from atlas_geometry import mesh, write_rows, write_json
from atlas_review import DEST, distance, exported
from atlas_source import ROOT


def pieces(obj, side):
    # Both packs: +X points towards the subject's left in their own coordinates.
    signed = obj.vertices[:, 0] * {"left": 1, "right": -1}[side]
    if signed.min() >= -1:
        return
    labels = connected_component_labels(obj.face_adjacency, node_count=len(obj.faces))
    counts = np.bincount(labels)
    areas = np.bincount(labels, weights=obj.area_faces, minlength=len(counts))
    major = areas.argmax()
    for num, count in enumerate(counts):
        f = obj.faces[labels == num]
        pos = signed[np.unique(f)]
        if pos.max() >= -1:
            continue
        yield (int(num), int(count), len(counts), float(pos.min()), float(pos.max()),
               float(areas[num]), float(areas[num]/areas.sum()), num == major)


def main_surface(obj):
    labels = connected_component_labels(obj.face_adjacency, node_count=len(obj.faces))
    areas = np.bincount(labels, weights=obj.area_faces)
    selected = mesh(obj.vertices.copy(), obj.faces[labels == areas.argmax()])
    selected.remove_unreferenced_vertices()
    return selected


def inspect(parts, raw, models, reports, dest):
    rows = [["ID", "名称", "部位", "层", "侧别", "版本", "分量序号从0起", "此片面数", "总分量",
             "最小同侧坐标 mm", "最大同侧坐标 mm", "面积 mm²", "面积占比", "是否最大分量", "说明"]]
    derived = [["ID", "名称", "骨ID", "骨名", "源整体 mm", "展示整体 mm", "源最大分量面数",
                "源最大分量 mm", "展示最大分量面数", "展示最大分量 mm", "近接变化是否一致", "说明"]]
    stats = Counter()
    flagged = set()
    for k in sorted(parts):
        item = parts[k]
        if item["side"] not in ("left", "right"):
            continue
        stats["sided"] += 1
        versions = [("共用", raw[k])] if raw[k] is models[k] else [("原面", raw[k]), ("展示面", models[k])]
        for tag, obj in versions:
            stats["surfaces"] += 1
            for i, n, total, low, high, area, share, largest in pieces(obj, item["side"]):
                rows.append([k, item["zh"], item["region"], item["layer"], item["side"], tag,
                             i, n, total, round(low, 5), round(high, 5), round(area, 9),
                             round(share, 11), "是" if largest else "否",
                             "局部坐标筛选，不据此更改解剖侧别。待医学审核"])
                stats["components"] += 1
                stats["largest"] += int(largest)
                stats["singleFace"] += int(n == 1)
                stats["singleComponent"] += int(total == 1)
                flagged.add(k)
    stats["structures"] = len(flagged)
    with (reports / "bone-changes.csv").open(encoding="utf8", newline="") as handle:
        changed = list(csv.reader(handle))[1:]
    for k, title, _, _, j, name, before, after, direction, *_ in changed:
        s, q = (main_surface(v[k]) for v in (raw, models))
        original = distance(s, main_surface(raw[j]))
        result = distance(q, main_surface(models[j]))
        if abs(distance(raw[k], raw[j])-float(before)) > 1e-5 or abs(
                distance(models[k], models[j])-float(after)) > 1e-5:
            raise ValueError("Stale pair " + k + "/" + j)
        same = (original <= 2 < result if direction == "失去近接" else result <= 2 < original)
        derived.append([k, title, j, name, before, after, len(s.faces), round(original, 6),
                        len(q.faces), round(result, 6), "是" if same else "否",
                        "仅比较两侧各自面积最大的分量。未识别起止点，待医学审核"])
        stats["changedPairs"] += 1
        stats["notExplainedByLargest"] += int(not same)
    write_rows(dest / "side-components.csv", rows)
    write_rows(dest / "bone-main-components.csv", derived)
    write_json(dest / "side-components.json", dict(sorted(stats.items())))
    print("Component review", dest.name, stats, flush=True)


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--models", type=Path, required=True)
    parser.add_argument("--dest", type=Path, default=DEST)
    parser.add_argument("--companion", action="store_true")
    args = parser.parse_args()
    sub = "comparison" if args.companion else ""
    inspect(*exported(args.models, ROOT / sub), DEST / sub, args.dest / sub)

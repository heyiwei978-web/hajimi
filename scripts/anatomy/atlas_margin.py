"""Resolve a small, enumerated set of display contacts with loss checks."""
import igl
import numpy as np

from atlas_floor import hits
from atlas_geometry import mesh, write_rows
from atlas_refine import references
from atlas_relax import (Sheet, difference, guard, intersect, metrics, self_count,
                         solid)
from atlas_review import distance
from atlas_source import ROOT, table
from atlas_tubes import nested


def departures(a, b):
    # These are directed samples on the two surfaces. Never interpret them
    # as material point displacements or upper bounds on Hausdorff distance.
    samples = np.vstack((a.vertices, a.triangles_center))
    d = np.sqrt(igl.point_mesh_squared_distance(samples, b.vertices, b.faces)[0])
    if not np.isfinite(d).all():
        raise ValueError("Invalid nearest point")
    return [round(float(np.percentile(d, 99)), 6), round(float(d.max()), 6),
            int((d > 2).sum()), len(samples)]


def fit_margins(parts, raw, models, dest):
    if not (ROOT / "margin-fit.tsv").exists():
        return
    targets = references(parts)
    rows = [["肌肉ID", "肌肉", "邻居ID", "邻居", "前交叉面数对", "后交叉面数对", "本步体积比",
             "相对原面体积比", "前分量", "后分量", "外包框最大变化 mm",
             "前到后 p99 mm", "前到后最大 mm", "前到后超2mm", "前采样点",
             "后到前 p99 mm", "后到前最大 mm", "后到前超2mm", "后采样点",
             "参照面数量", "状态"]]
    touched = set()
    for rule in table("margin-fit"):
        k, j = rule["source"], rule["target"]
        a, b = models[k], models[j]
        pair = intersect(Sheet(a), Sheet(b))
        if (k in touched or j in touched or parts[k]["layer"] != "muscle"
                or not (parts[j]["layer"] == "muscle" or parts[j].get("vein"))
                or rule["review"] != "pending" or not a.is_volume or not b.is_volume
                or pair is None or len(pair[0]) != int(rule["hits"])):
            raise ValueError("Recheck display interface " + k)
        tool = solid(mesh(b.vertices + .009 * b.vertex_normals, b.faces))
        q = difference(solid(a), [tool], .001)
        if (q is None or not q.is_volume or guard(a, q, self_count(a))
                or not .96 <= q.volume / a.volume <= 1.00001
                or q.volume / raw[k].volume < .90 or metrics(a)[0] != metrics(q)[0]):
            raise ValueError("Surface loss or topology change " + k)
        span_change = float(np.abs(q.bounds - a.bounds).max())
        fwd, rev = departures(a, q), departures(q, a)
        if span_change > .01 or max(fwd[1], rev[1]) > 5:
            raise ValueError("Excessive margin depth " + k)
        others = set(parts) - {k}
        old = set(hits(a, models, others))
        if set(hits(q, models, others)) != old - {j} or nested(q, b):
            raise ValueError("Changed neighboring contacts or enclosure " + k)
        for t in targets[k]:
            old_gap = distance(a, models[t])
            new_gap = distance(q, models[t])
            if new_gap > min(2., old_gap + .0002):
                raise ValueError("Changed attachment neighborhood " + k)
        rows.append([k, parts[k]["zh"], j, parts[j]["zh"], len(pair[0]), 0,
                     round(q.volume/a.volume, 7), round(q.volume/raw[k].volume, 7),
                     metrics(a)[0], metrics(q)[0], round(span_change, 7), *fwd, *rev,
                     len(targets[k]), "展示边界变化，非逐束端点，待医学审核"])
        models[k] = q
        touched.update((k, j))
        print("Margin", k, j, fwd, rev, flush=True)
    write_rows(dest / "margin-fit.csv", rows)


def fit_rib_margin(parts, raw, models, dest):
    """Hold every pre-existing rib neighborhood, including distant ones."""
    if not (ROOT / "rib-margin.tsv").exists():
        return
    targets = references(parts)
    rows = [["肌肉ID", "名称", "骨ID", "骨名", "参照ID", "参照面", "之前距离 mm", "之后距离 mm",
             "本步体积比", "相对原面体积比", "前分量", "后分量",
             "前到后 p99 mm", "前到后最大 mm", "前到后超2mm", "前采样点",
             "后到前 p99 mm", "后到前最大 mm", "后到前超2mm", "后采样点", "说明"]]
    for rule in table("rib-margin"):
        k, j = rule["source"], rule["target"]
        a, b = models[k], models[j]
        pair = intersect(Sheet(a), Sheet(b))
        if (parts[k]["layer"] != "muscle" or parts[j]["layer"] != "bone" or j not in targets[k]
                or rule["review"] != "pending" or not a.is_volume or not b.is_volume
                or pair is None or len(pair[0]) != int(rule["hits"])):
            raise ValueError("Unexpected rib overlap " + k)
        tool = solid(mesh(b.vertices + .045 * b.vertex_normals, b.faces))
        q = difference(solid(a), [tool], .003)
        if (q is None or not q.is_volume or guard(a, q, self_count(a))
                or metrics(a)[0] != metrics(q)[0] or q.volume / raw[k].volume < .90
                or not .99 <= q.volume / a.volume <= 1.00001
                or np.abs(q.bounds - a.bounds).max() > .0002):
            raise ValueError("Intercostal component or volume loss " + k)
        fwd, rev = departures(a, q), departures(q, a)
        others = set(parts) - {k}
        if (fwd[1] > 5 or rev[1] > 2 or nested(q, b)
                or set(hits(q, models, others)) != set(hits(a, models, others)) - {j}):
            raise ValueError("Changed another thoracic interface " + k)
        for ref in sorted(targets[k]):
            d1, d2 = distance(a, models[ref]), distance(q, models[ref])
            if not (0 < d2 < .05 if ref == j else abs(d1 - d2) <= .0002):
                raise ValueError("Shifted another rib neighborhood " + ref)
            rows.append([k, parts[k]["zh"], j, parts[j]["zh"], ref, parts[ref]["zh"],
                         round(d1, 6), round(d2, 6), round(q.volume / a.volume, 8),
                         round(q.volume / raw[k].volume, 8), metrics(a)[0], metrics(q)[0],
                         *fwd, *rev, "整组肌肉表面筛查，未推断逐束端点，待医学审核"])
        models[k] = q
        print("Rib boundary", k, j, fwd, rev, flush=True)
    write_rows(dest / "rib-final.csv", rows)

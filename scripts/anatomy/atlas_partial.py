"""Adjust a closed primary piece of an otherwise fragmented comparison muscle."""
from collections import defaultdict

import numpy as np
from trimesh import util
from trimesh.graph import connected_component_labels

from atlas_floor import hits
from atlas_geometry import mesh, write_rows
from atlas_margin import departures
from atlas_refine import references
from atlas_relax import (Sheet, clearance, compact, difference, intersect, metrics,
                         prepare, self_count, solid)
from atlas_review import distance
from atlas_source import ROOT, table
from atlas_tubes import nested


def separate(obj):
    # Components are edge-connected. The largest one must be unambiguous.
    labels = connected_component_labels(obj.face_adjacency, node_count=len(obj.faces))
    counts = np.bincount(labels)
    mask = labels == int(counts.argmax())
    if len(counts) < 2 or mask.mean() < .93:
        raise ValueError("Missing dominant surface")
    main = mesh(*compact(obj.vertices, obj.faces[mask]))
    if not main.is_volume or main.area < .98*obj.area:
        raise ValueError("Main surface is open or has insufficient coverage")
    rest = mesh(*compact(obj.vertices, obj.faces[~mask]))
    return main, rest, mask


def restore_pieces(main, rest):
    joined = util.concatenate([main, rest])
    if not np.array_equal(joined.triangles[len(main.faces):], rest.triangles):
        raise ValueError("Changed residual triangle")
    return joined


def fit_partial(parts, raw, models, rejected, dest):
    folder = ROOT / "comparison"
    if not (folder / "local-bones.tsv").exists():
        return
    rules = defaultdict(dict)
    refs = references(parts)
    for row in table("local-bones", folder):
        k, b = row["muscle"], row["bone"]
        if (parts[k]["stage"] != "comparison" or parts[b]["stage"] != "comparison"
                or parts[k]["layer"] != "muscle" or parts[b]["layer"] != "bone"
                or row["review"] != "pending" or b in rules[k]
                or {parts[k]["side"], parts[b]["side"]} == {"left", "right"}):
            raise ValueError("Recheck comparison interface")
        rules[k][b] = int(row["pairs"])
    rows = [["ID", "肌肉", "骨ID", "骨", "前三角面数对", "后三角面数对", "分开后 mm",
             "主片估算保留率", "主片原面数", "保持原状的面数", "前后分量数", "原自交",
             "展示自交", "主片前到后最大采样 mm", "主片后到前最大采样 mm", "说明"]]
    for k, selected in rules.items():
        orig = models[k]
        if orig is not raw[k] and (not np.array_equal(raw[k].vertices, orig.vertices)
                                   or not np.array_equal(raw[k].faces, orig.faces)):
            raise ValueError("Initial fit has changed " + k)
        main, rest, ids = separate(orig)
        source = prepare(main)
        if source is None or abs(source.volume()/main.volume - 1) > .00001:
            raise ValueError("Unstable primary surface")
        others = set(models) - {k}
        before = hits(orig, models, others)
        tools = []
        for b, count in selected.items():
            pair = intersect(Sheet(orig), Sheet(models[b]))
            if (not models[b].is_volume or self_count(models[b]) or pair is None
                    or len(pair[1]) != count or not ids[pair[0]].all()):
                raise ValueError("Intersection outside selected piece " + b)
            tool = clearance(prepare(models[b]), .018)
            if not 0 < (source ^ tool).volume() <= 10:
                raise ValueError("Check depth " + b)
            tools.append(tool)
        out = difference(source, tools, .002)
        if (out is None or not out.is_volume or self_count(out) or len(solid(out).decompose()) != 1
                or not .999 <= out.volume/main.volume <= 1.000001):
            raise ValueError("Invalid primary correction " + k)
        joined = restore_pieces(out, rest)
        fwd, rev = departures(main, out), departures(out, main)
        start, end = self_count(orig), self_count(joined)
        n = metrics(orig)[0]
        if (max(fwd[1], rev[1]) > .26 or start <= end or n != metrics(joined)[0]
                or set(hits(joined, models, others)) != before.keys() - selected.keys()):
            raise ValueError("Changed another relationship " + k)
        for t in refs[k] - selected.keys():
            if abs(distance(joined, models[t]) - distance(orig, models[t])) > .0002:
                raise ValueError("Moved another reference " + t)
        for b, count in selected.items():
            gap = distance(joined, models[b])
            if not 0 < gap <= .04 or nested(joined, models[b]):
                raise ValueError("Proximity or enclosure " + k + " " + b)
            rows.append([k, parts[k]["zh"], b, parts[b]["zh"], count, 0, round(gap, 6),
                         round(out.volume/main.volume, 7), len(main.faces), len(rest.faces),
                         n, start, end, fwd[1], rev[1], "仅修整主片，保留小片和独立基准面。待医学审核"])
        rejected[k] = "仅最大闭合分量局部修整，其余分量保留"
        models[k] = joined
        print("Comparison surface", k, len(selected), fwd[1], rev[1], flush=True)
    write_rows(dest / "local-bones.csv", rows)

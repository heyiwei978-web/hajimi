"""Restore trimmed neighborhoods using only intersected, pinned source volumes."""
import igl
import manifold3d as md
import numpy as np

from atlas_floor import hits
from atlas_geometry import write_rows
from atlas_margin import departures
from atlas_refine import references
from atlas_relax import (clean, clearance, difference, guard, metrics, prepare, solid, to_mesh)
from atlas_review import distance
from atlas_source import ROOT, table
from atlas_tubes import nested


def validate_rule(parts, row):
    k, j, h, t = [row[a] for a in ("muscle", "neighbor", "preserve", "bone")]
    radius = float(row["radiusMm"])
    if (len({k, j, h, t}) != 4 or row["review"] != "pending" or not 0 < radius <= 3.5
            or any(parts[z]["layer"] != "muscle" for z in (k, j, h))
            or parts[t]["layer"] != "bone" or parts[k]["side"] not in ("left", "right")
            or any(parts[z]["side"] != parts[k]["side"] for z in (j, h))
            or parts[t]["side"] in ({"left", "right"} - {parts[k]["side"]})):
        raise ValueError("Unreviewed surface selection")
    return k, j, h, t, radius


def restore_proximity(parts, raw, models, dest):
    if not (ROOT / "shallow.tsv").is_file():
        return
    refs = references(parts)
    rows = [["原面ID", "名称", "相邻ID", "相邻结构", "固定ID", "固定结构", "骨ID", "骨",
             "选择半径 mm", "原面 mm", "前 mm", "后 mm", "恢复量 mm³", "相邻减少量 mm³",
             "恢复后源面体积比", "相邻源面体积比", "前到后最大采样 mm", "后到前最大采样 mm",
             "相邻前到后最大采样 mm", "相邻后到前最大采样 mm", "说明"]]
    seen = set()
    for rule in table("shallow"):
        k, j, h, t, radius = validate_rule(parts, rule)
        a, neighbor, fixed, bone = (models[z] for z in (k, j, h, t))
        src = raw[k]
        d0, d1 = distance(src, bone), distance(a, bone)
        if (not 0 < d0 <= 2 < d1 or {k, j, h} & seen or t in refs[k]
                or any(not q.is_volume for q in (a, neighbor, fixed))):
            raise ValueError("Recheck the selected region " + k)
        seen.update((k, j, h))
        gap = igl.point_mesh_squared_distance(src.vertices, bone.vertices, bone.faces)[0]
        point = src.vertices[gap.argmin()]
        if (abs(igl.fast_winding_number(neighbor.vertices, neighbor.faces, point[None])[0]) < .5
                or abs(igl.fast_winding_number(fixed.vertices, fixed.faces, point[None])[0]) > .5):
            raise ValueError("Unexpected source overlap " + k)
        # The sphere only limits the original volume. Keep the other muscle fixed.
        window = md.Manifold.sphere(radius, 28).translate(point)
        patch = (prepare(src) ^ window) - clearance(solid(fixed), .035)
        if not patch.num_tri():
            raise ValueError("Missing source")
        recovered = clean(to_mesh((solid(a) + patch).simplify(.002)))
        relieved = difference(solid(neighbor), [clearance(patch, .018)], .002)
        if relieved is None or not (recovered.volume > a.volume and
                                    neighbor.volume > relieved.volume >= .90 * raw[j].volume):
            raise ValueError("Unstable restoration " + k)
        changes = {k: recovered, j: relieved}
        after = {**models, **changes}
        maxima = []
        for z, q in changes.items():
            old = models[z]
            maximum = [departures(old, q)[1], departures(q, old)[1]]
            if (guard(old, q, 0) or metrics(q)[0] != metrics(old)[0] or max(maximum) > 4
                    or abs(q.volume - old.volume) > .0011 * old.volume):
                raise ValueError("Restoration shape changed " + z)
            maxima.extend(maximum)
            other = set(parts)-{z}
            before_hits = hits(old, models, other)
            after_hits = hits(q, after, other)
            if (before_hits.keys() != after_hits.keys()
                    or any(not np.array_equal(np.sort(v), np.sort(after_hits[b]))
                           for b, v in before_hits.items())
                    or any(abs(distance(q, models[b]) - distance(old, models[b])) > .0002
                           for b in refs[z])):
                raise ValueError("Other contact or reference changed " + z)
        d2 = distance(recovered, bone)
        if (not 0 < d2 <= 2 or abs(d2 - d0) > .02 or nested(recovered, relieved)
                or nested(recovered, fixed)):
            raise ValueError("Check the boundary " + k)
        models.update(changes)
        rows.append([k, parts[k]["zh"], j, parts[j]["zh"], h, parts[h]["zh"], t, parts[t]["zh"],
                     radius, *[round(x, 6) for x in (d0, d1, d2, recovered.volume - a.volume,
                                                      neighbor.volume - relieved.volume,
                                                      recovered.volume / src.volume,
                                                      relieved.volume / raw[j].volume)],
                     *maxima, "整面近接，未判定附着。待医学审核"])
        print("Restored region", k, d1, d2, flush=True)
    write_rows(dest / "shallow-checks.csv", rows)

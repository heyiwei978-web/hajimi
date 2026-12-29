"""Add the optional pelvic floor after freezing the reviewed regional geometry."""
from atlas_geometry import TUBES, mesh, write_rows
from atlas_relax import (Sheet, clearance, difference, guard, intersect, metrics,
                         prepare, prisms, self_count, solid, to_mesh)

# Process the smaller margins first, always using the same order on both sides.
ORDER = ("FMA45856", "FMA45857", "FMA46443", "FMA46444",
         "FMA45858", "FMA45859", "FMA45854", "FMA45855")


def hits(m, models, ids):
    a = Sheet(m)
    result = {}
    for k in ids:
        bounds = models[k].bounds
        if (bounds[0] > a.hi).any() or (bounds[1] < a.lo).any():
            continue
        cross = intersect(a, Sheet(models[k]))
        if cross is not None:
            result[k] = cross[1]
    return result


def fit_floor(parts, raw, models, dest):
    new = {k for k, p in parts.items() if p["stage"] == "pelvic"}
    if (new != set(ORDER) | {"FMA46442"} or parts["FMA46442"]["layer"] != "fascia" or
            any(parts[k]["layer"] != "muscle" or not raw[k].is_volume or metrics(raw[k])[0] != 1
                for k in ORDER)):
        raise ValueError("Pelvic floor geometry changed")
    fixed = sorted(k for k, p in parts.items() if k not in new and
                   p["layer"] in TUBES | {"muscle", "bone"})
    tools = {}
    rows = [["ID", "名称", "本步固定参照", "修整前接触对数", "修整后接触对数", "原自交", "展示自交",
             "保留体积估算", "布尔后微小分量数", "微小分量体积合计 mm³", "说明"]]
    for k in ORDER:
        contacts = hits(raw[k], models, fixed)
        for j in contacts:
            if j not in tools:
                obj = models[j]
                cutter = solid(mesh(obj.vertices + obj.vertex_normals * .018, obj.faces))
                tools[j] = cutter if cutter.num_tri() else clearance(prepare(obj), .018)
        q = difference(prepare(raw[k]), [tools[j] for j in contacts], .003)
        fragments = 0
        volume = 0.
        for radius in (.018, .025, .032, .04, .05):
            if q is None:
                raise ValueError("Empty floor result " + k)
            pieces = sorted(solid(q).decompose(), key=lambda v: v.volume(), reverse=True)
            if len(pieces) > 1:
                # Hold only tiny detached *boolean by-products* on the display
                # copy. The complete accepted source remains selectable.
                fragments += len(pieces) - 1
                volume += sum(abs(piece.volume()) for piece in pieces[1:])
                if volume >= .0001 * raw[k].volume:
                    raise ValueError("Excessive floor fragments " + k)
                q = to_mesh(pieces[0])
            remaining = hits(q, models, fixed)
            if not remaining:
                break
            cutters = [c for j, faces in remaining.items() for c in prisms(models[j], faces, radius)]
            if len(cutters) > 150:
                raise ValueError("Wide residual contact " + k)
            q = difference(solid(q), cutters, .002)
        if (q is None or guard(raw[k], q, 0) or metrics(q)[0] != 1 or
                q.volume < .90 * raw[k].volume or hits(q, models, fixed)):
            raise ValueError("Unresolved floor fit " + k)
        models[k] = q
        fixed.append(k)
        rows.append([k, parts[k]["zh"], " ".join(contacts), len(contacts), 0, self_count(raw[k]), 0,
                     round(q.volume / raw[k].volume, 6), fragments, round(volume, 7),
                     "仅改本肌展示面，未设置尾骨或腱附着点，待医学审核"])
    write_rows(dest / "floor-fit.csv", rows)


def other_contacts(parts, raw, models, dest):
    """Report adjacent surfaces omitted from the four standard checks."""
    rows = [["ID", "名称", "参照ID", "参照", "层", "源面交叉面数对", "展示交叉面数对", "状态"]]
    for k in (*ORDER, "FMA46442"):
        other = sorted(j for j, part in parts.items() if j != k and
                       (part["layer"] not in TUBES | {"bone", "muscle"} or
                        (k == "FMA46442" and j not in ORDER)))
        before = hits(raw[k], raw, other)
        after = hits(models[k], models, other)
        for j in sorted(before.keys() | after.keys()):
            rows.append([k, parts[k]["zh"], j, parts[j]["zh"], parts[j]["layer"],
                         len(before.get(j, [])), len(after.get(j, [])), "交会位置和性质待医学审核"])
    write_rows(dest / "floor-neighbors.csv", rows)

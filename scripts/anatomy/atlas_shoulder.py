"""Replay bounded, two-sided shoulder display trials on the pinned surfaces."""
import json

import numpy as np
from scipy.spatial import cKDTree

from atlas_floor import hits
from atlas_geometry import mesh, write_rows
from atlas_refine import references
from atlas_relax import (Sheet, difference, guard, intersect, metrics, self_count,
                         solid, stored)
from atlas_review import distance
from atlas_source import ROOT
from atlas_tubes import contacts, nested, plausible


def influence(obj, seed, fixed, radius):
    # Use one continuous spatial field over the local patch. Mesh-path
    # distances alone miss the small disconnected source island on the right.
    positions = obj.vertices
    d = cKDTree(positions[seed]).query(positions)[0]
    border = cKDTree(positions[fixed]).query(positions)[0]
    if border[seed].min() < .001:
        raise ValueError("Shared contact vertex")
    w = np.minimum(np.clip(1. - d / radius, 0., 1.),
                   np.clip(border / min(radius, border[seed].min()), 0., 1.))
    return (w * w * (3. - 2. * w))[:, None]


def route(k, plan, parts, models):
    vein = models[k]
    if (not parts[k].get("vein") or parts[k].get("routeShiftMm")
            or plan["review"] != "pending" or not vein.is_volume or self_count(vein)):
        raise ValueError("Check venous surface " + k)
    check = Sheet(vein)
    old = set(hits(vein, models, set(parts) - {k}))
    changes = np.zeros_like(vein.vertices)
    targets = set()
    for j, count, radius, vector in plan["contacts"]:
        if (j not in old or j in targets or parts[j]["layer"] != "vessel" or parts[j].get("vein")
                or parts[k]["side"] != parts[j]["side"] or not 0. < radius <= 10.
                or not 0. < np.linalg.norm(vector) < .95):
            raise ValueError("Unexpected arterial neighbour " + j)
        first = intersect(check, Sheet(models[j]))[0]
        if len(first) != count:
            raise ValueError("Changed arterial contact " + j)
        targets.add(j)
        seed = np.unique(vein.faces[first])
        locked = [intersect(check, Sheet(models[b]))[0] for b in sorted(old - {j})]
        fixed = np.unique(vein.faces[np.concatenate(locked)])
        w = influence(vein, seed, fixed, radius)
        if w[fixed].any() or np.any((w != 0) & (changes != 0)):
            raise ValueError("Overlapping local movements")
        changes += w * vector
    q = mesh(stored(vein.vertices + changes), vein.faces)
    if not plausible(vein, q) or not np.array_equal(vein.faces, q.faces):
        raise ValueError("Unsafe display change")
    intended = {j for j, _, _ in plan["interfaces"]}
    if intended & old or set(hits(q, models, set(parts) - {k})) != (old - targets) | intended:
        raise ValueError("Unplanned interface change")
    for j in old - targets:
        neighbor = Sheet(models[j])
        if contacts(check, neighbor) != contacts(Sheet(q), neighbor):
            raise ValueError("Changed source branch or other contact " + j)
    for j in targets:
        if nested(q, models[j]):
            raise ValueError("Possible enclosed component " + j)
    return q, old - targets


def fit_shoulders(parts, raw, models, dest, path=ROOT / "shoulder-fit.json"):
    if not path.exists():
        return
    goals = references(parts)
    moves = [["静脉ID", "静脉", "动脉ID", "动脉", "原面数对", "展示面数对", "局部半径 mm",
              "局部位移上限 mm", "整项实测最大 mm", "体积比", "最短边长比", "最长边长比",
              "本步前分量", "本步后分量", "审核"]]
    fits = [["肌肉ID", "名称", "静脉ID", "本步前后体积比", "本步前分量", "本步后分量",
             "参照ID", "本步前 mm", "本步后 mm", "说明"]]
    for plan in json.loads(path.read_text(encoding="utf8")):
        k = plan["vein"]
        vein = models[k]
        q, keep = route(k, plan, parts, models)
        previous = dict(models)
        models[k] = q
        for j, clearance, tol in plan["interfaces"]:
            muscle = models[j]
            if (parts[j]["layer"] != "muscle" or parts[j]["side"] != parts[k]["side"]
                    or intersect(Sheet(raw[j]), Sheet(vein)) is None
                    or not 0 < clearance <= .025 or not 0 < tol <= .002):
                raise ValueError("Unregistered interface " + j)
            tool = solid(mesh(q.vertices + q.vertex_normals * clearance, q.faces))
            result = difference(solid(muscle), [tool], tol)
            if (result is None or guard(muscle, result, self_count(muscle))
                    or not .9995 <= result.volume / muscle.volume <= 1.00001
                    or result.volume < .9 * raw[j].volume
                    or metrics(result)[0] > metrics(muscle)[0] or nested(result, q)):
                raise ValueError("Muscle margin or topology changed " + j)
            models[j] = result
            for ref in sorted(goals[j]):
                start, end = distance(muscle, models[ref]), distance(result, models[ref])
                if end > start + .0002 or end > 2.:
                    raise ValueError("Loss of attachment proximity " + j)
                fits.append([j, parts[j]["zh"], k, round(result.volume / muscle.volume, 8),
                             metrics(muscle)[0], metrics(result)[0], ref, round(start, 6),
                             round(end, 6), "按来源肌面与静脉原交界微调，未指定逐束端点，待医学审核"])
        # Resolve the entire trial as a unit. Every other pair, including
        # tissues outside the standard four categories, is checked again.
        if set(hits(q, models, set(parts) - {k})) != keep:
            raise ValueError("Incomplete vein clearance " + k)
        for j, _, _ in plan["interfaces"]:
            others = set(parts) - {j}
            if set(hits(models[j], models, others)) - set(hits(previous[j], previous, others)):
                raise ValueError("New contact on adjusted interface " + j)
        amount = float(np.linalg.norm(q.vertices - raw[k].vertices, axis=1).max())
        if not 0. < amount < .95:
            raise ValueError("Unexpected local displacement")
        parts[k].update(routeShiftMm=round(amount, 6), displayTriangles=len(q.faces))
        ratios = q.edges_unique_length / vein.edges_unique_length
        for j, count, radius, vector in plan["contacts"]:
            moves.append([k, parts[k]["zh"], j, parts[j]["zh"], count, 0, radius,
                          round(float(np.linalg.norm(vector)), 6), round(amount, 6),
                          round(q.volume / vein.volume, 7), round(float(ratios.min()), 6),
                          round(float(ratios.max()), 6), metrics(vein)[0], metrics(q)[0],
                          "静脉展示面局部调整，保留其余交界、分量及拓扑，待医学审核"])
    write_rows(dest / "shoulder-paths.csv", moves)
    write_rows(dest / "shoulder-muscles.csv", fits)

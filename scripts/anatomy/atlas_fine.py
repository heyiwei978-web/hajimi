"""Resolve selected residual display contacts without relaxing the source checks."""
from collections import defaultdict

import numpy as np
from scipy.sparse import csr_matrix
from scipy.sparse.csgraph import dijkstra

from atlas_floor import hits
from atlas_geometry import mesh, write_rows
from atlas_refine import near_preserved, references
from atlas_relax import Sheet, difference, intersect, metrics, prisms, self_count, solid, stored
from atlas_source import ROOT, table
from atlas_tubes import nested, normals, unit


def ease(a, b, pair, mode, amount, radius):
    if not 0 < radius <= 3 or not 0 < amount <= .12:
        raise ValueError("Unbounded contact smoothing")
    i, j = pair
    inside, outside = -normals(a, i), normals(b, j)
    axis = {"bisect": unit(inside + outside), "inward": inside, "outward": outside}[mode]
    if np.linalg.norm(axis) < .99:
        raise ValueError("Unstable contact axis")
    graph = csr_matrix((a.edges_unique_length, a.edges_unique.T), shape=(len(a.vertices),) * 2)
    # Distances along the actual surface. A separate piece can never be dragged
    # across a gap by a nearby patch.
    seeds = np.unique(a.faces[i])
    distance = dijkstra(graph, indices=seeds, min_only=True, directed=False, limit=radius)
    t = np.clip(1 - distance / radius, 0., 1.)
    step = (t * t * (3. - 2. * t))[:, None] * axis * amount
    q = mesh(stored(a.vertices + step), a.faces)
    ratio = q.edges_unique_length / a.edges_unique_length
    if (ratio.min() < .9 or ratio.max() > 1.1 or
            (q.face_normals * a.face_normals).sum(1).min() < .98 or
            np.linalg.norm(q.vertices - a.vertices, axis=1).max() > amount + .0002):
        raise ValueError("Excessive local deformation")
    return q


def trim(a, b, pair, amount, tolerance):
    if not 0 < amount <= .045 or not 0 < tolerance <= .003:
        raise ValueError("Unbounded edge adjustment")
    tools = prisms(b, pair[1], amount)
    obstacle = solid(b)
    if obstacle.num_tri():
        tools.append(obstacle)
    return difference(solid(a), tools, tolerance)


def fit_edges(parts, raw, models, dest):
    if not (ROOT / "fine-interfaces.tsv").exists():
        return
    before = dict(models)
    targets = references(parts)
    touched = defaultdict(set)
    rows = [["肌肉ID", "名称", "邻近ID", "邻近结构", "之前面数对", "之后面数对", "操作",
             "偏移或刀具余量 mm", "平滑半径或简化容差 mm", "本步体积比例", "原自交", "展示自交", "说明"]]
    for rule in table("fine-interfaces"):
        k, j = rule["source"], rule["neighbor"]
        a, b = models[k], models[j]
        pair = intersect(Sheet(a), Sheet(b))
        if (parts[k]["layer"] != "muscle" or parts[j]["layer"] not in ("bone", "muscle")
                or pair is None or len(pair[0]) != int(rule["hits"]) or len(pair[0]) > 130
                or rule["review"] != "pending" or not a.is_volume):
            raise ValueError("Contact changed " + k + " " + j)
        op, amp, scale = rule["operation"], float(rule["offset"]), float(rule["scale"])
        q = trim(a, b, pair, amp, scale) if op == "trim" else ease(a, b, pair, op, amp, scale)
        if (q is None or not q.is_volume or abs(q.volume / a.volume - 1.) > .0005 or
                (op == "trim" and (q.volume < raw[k].volume * .9 or metrics(q)[0] > metrics(a)[0]))):
            raise ValueError("Change in volume or components " + k)
        n0, n1 = self_count(a), self_count(q)
        if n1 > n0 or intersect(Sheet(q), Sheet(b)) is not None:
            raise ValueError("Remaining surface contacts " + k)
        models[k] = q
        touched[k].add(j)
        rows.append([k, parts[k]["zh"], j, parts[j]["zh"], len(pair[0]), 0, op,
                     amp, scale, round(q.volume / a.volume, 10), n0, n1, "仅改展示副本，待医学审核"])
        print("Edge", k, j, len(pair[0]), op, flush=True)
    for k, cleared in touched.items():
        a, q = before[k], models[k]
        if not near_preserved(a, q, [models[t] for t in sorted(targets[k])]):
            raise ValueError("Enlarged attachment gap " + k)
        # Compare against *all* other layers at the end, including subsequent
        # changes to a reference surface in another row.
        others = sorted(set(parts) - {k})
        old = set(hits(a, before, others))
        new = set(hits(q, models, others))
        if new - old or cleared & new:
            raise ValueError("New or recurring contacts " + k + " " + str((new - old) | (cleared & new)))
        for j in sorted(cleared):
            if nested(q, models[j]):
                raise ValueError("Possible embedded component " + k + " " + j)
    write_rows(dest / "fine-interfaces.csv", rows)

"""Compare anatomical contacts after decoding every independent study pack."""
from itertools import product

import numpy as np

from atlas_bone_context import inside, measure, valid
from atlas_landmarks import witness
from atlas_network import inside as enclosed
from atlas_relax import Sheet, intersect
from atlas_segments import components
from atlas_tubes import nested


STATES = ("original", "principal", "cleaned", "adjusted")
VESSELS = {"artery", "nerve", "vein"}


def state(views, mode):
    if mode == "adjusted" and "adjusted" not in views:
        mode = "cleaned"
    return views.get(mode, views["original"])


def hits_both(a, b):
    x, y = Sheet(a), Sheet(b)
    front, back = intersect(x, y), intersect(y, x)
    if (front is None) != (back is None):
        raise ValueError("One-sided detection")
    if front is not None:
        pairs = sorted(zip(*front))
        if pairs != sorted(zip(*back[::-1])) or len(set(pairs)) != len(pairs):
            raise ValueError("Non-reciprocal intersections")
    return front


def sample(a, b, reliable):
    hits = hits_both(a, b)
    note = witness(a, b, hits=hits)
    note.update(overlapMm3=None, overlapParts=None, embedded=None, maxDepthMm=None)
    if reliable:
        if hits is None and nested(a, b):
            raise ValueError("Disjoint meshes with enclosed samples")
        if valid(a) and valid(b):
            stats = measure(a, b, True)
            if not hits and stats["overlapMm3"] != 0.:
                raise ValueError("Unexplained solid intersection")
            ids, depth = inside(a, b)
            note.update(overlapMm3=stats["overlapMm3"], overlapParts=stats["overlapParts"],
                        embedded=len(ids), maxDepthMm=round(float(depth.max(initial=0)), 6))
    return note, hits


def confirm_fixed(q, m, earlier, current, left, right, parents):
    if earlier["hits"]:
        if not current["hits"]:
            raise ValueError("Lost fixed contact")
        old, new = sorted(zip(*left)), sorted(zip(parents[right[0]], right[1]))
        if (old != new or not np.array_equal(q.triangles[parents[right[0]]], m.triangles[right[0]])
                or any(earlier[k] != current[k] for k in ("overlapMm3", "overlapParts", "maxDepthMm", "embedded"))):
            raise ValueError("Changed fixed contact patch or volume")
    elif current["hits"] or (min(earlier["distance"], current["distance"]) <= 2.
                             and earlier["distance"] != current["distance"]):
        raise ValueError("Moved protected clearance")


def examine(a, b, shapes, index, rule, parents):
    """Include source fragments only for the complete original comparison."""
    series, trace, cache = {}, {}, {}
    for mode in STATES:
        x, y = state(shapes[a], mode), state(shapes[b], mode)
        key = (id(x), id(y), mode in ("cleaned", "adjusted"))
        if key not in cache:
            cache[key] = sample(x, y, key[-1])
        series[mode], trace[mode] = cache[key]
    if len({bool(series[m]["hits"]) for m in STATES[:3]}) != 1:
        raise ValueError("Principal repair changed contact classification")
    before, after = series["cleaned"], series["adjusted"]
    target = a == rule["subject"] and b in rule["targets"]
    if target:
        if (not before["hits"] or not before["overlapMm3"] or after["hits"]
                or not .02 <= after["distance"] <= .25 or after["overlapMm3"] != 0.
                or after["embedded"] != 0):
            raise ValueError("Incomplete lumbar clearance")
    elif a == rule["subject"]:
        confirm_fixed(shapes[a]["cleaned"], shapes[a]["adjusted"], before, after,
                      trace["cleaned"], trace["adjusted"], parents)
    elif before != after:
        raise ValueError("Unrelated structure changed")
    return dict(a=a, b=b, measurements=series, target=target, review="pending",
                alternative=index[b]["mode"] == "comparison")


def relevant(x, y, margin):
    a, b = x.bounds
    c, d = y.bounds
    return bool(np.all(a <= d+margin) and np.all(c <= b+margin))


def compare_neural(index, shapes, rule, repairs):
    """Pair a neural surface with all relevant neighbours, including each other."""
    first = rule["subject"]
    processed = set()
    tests = []
    for a in [first] + sorted(set(repairs)-{first}):
        processed.add(a)
        for b in sorted(set(shapes)-processed):
            tests.append((a, b))
    return tests


def screen_existing(index, shapes, additions):
    """Cross the unchanged primary tube cohort against each new bone.

    A separated component can still be enclosed. Test one vertex per
    connected component if their bounding boxes overlap.
    """
    tubes = sorted(k for k in set(shapes)-set(additions) if index[k]["layer"] in VESSELS)
    bones = sorted(k for k in additions if index[k]["layer"] == "bone")
    contacts = []
    for a, b in product(tubes, bones):
        x, y = shapes[a]["original"], shapes[b]["original"]
        if not relevant(x, y, 0.):
            continue
        h = hits_both(x, y)
        if h is None:
            p, q = Sheet(x), Sheet(y)
            if (enclosed(p, q, [m.vertices[0] for m in components(x)])
                    or enclosed(q, p, [m.vertices[0] for m in components(y)])):
                raise ValueError("Enclosed reference component")
            continue
        contacts.append(dict(a=a, b=b, **witness(x, y, hits=h), review="pending",
                             alternative=index[b]["mode"] == "comparison"))
    return len(tubes)*len(bones), contacts


def pair_report(index, shapes, rule, parents, additions, repairs):
    tests = compare_neural(index, shapes, rule, repairs)
    near = [(a, b) for a, b in tests if any(relevant(state(shapes[a], mode), state(shapes[b], mode), 8.)
                                          for mode in STATES)]
    results = []
    for i, (a, b) in enumerate(near, 1):
        try:
            row = examine(a, b, shapes, index, rule, parents)
        except ValueError as e:
            raise ValueError(f"Neural comparison {a} / {b}: {e}") from e
        results.append(row)
        if i % 20 == 0:
            print("Neural comparisons", i, len(near), flush=True)
    if {r["b"] for r in results if r["target"]} != set(rule["targets"]):
        raise ValueError("Missing shift target")
    tested, other = screen_existing(index, shapes, additions)
    return dict(neuralTests=len(tests), boxMarginMm=8., comparisons=results,
                fixedTests=tested, fixedContacts=other)

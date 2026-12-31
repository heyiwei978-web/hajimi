"""Apply one vessel change to its identified source component only.

The group stays in the original order. Its other components, including
those held out of the active set, are never serialized into the overlay.
"""
from dataclasses import dataclass, replace

import numpy as np
import trimesh

from atlas_bone_fit import assess, tips
from atlas_branch_routes import read_nodes, select
from atlas_geometry import mesh
from atlas_review import closest_surfaces, edge_gap
from atlas_tubes import unit


def same(x, y):
    return np.array_equal(x.faces, y.faces) and np.array_equal(x.vertices, y.vertices)


def validate_origin(row, part, supplemental):
    selected = row.get("sourceNode")
    if not supplemental:
        if selected is not None or "objects" in part:
            raise ValueError("Unexpected supplemental selection")
        return
    active = [o["id"] for o in part.get("objects", []) if not o["isolated"] and o["volume"] and not o["selfIntersections"]]
    if (part.get("held") or part.get("stage") != "branches" or not selected or selected not in active
            or len(active) != len(set(active)) or part["id"] != row["subject"]
            or not selected.startswith(row["subject"]+"-FJ")):
        raise ValueError("Unrecognised, isolated or invalid vessel component")


@dataclass(frozen=True)
class Gap:
    """Steer along a nearby surface without increasing or closing a branch gap."""
    group: str
    side: str
    surface: object
    distance: float
    weight: float

    def direction(self, part, vector):
        distance, (a, b) = closest_surfaces(part, self.surface)
        if round(distance, 6) != self.distance or self.distance <= 2.:
            raise ValueError("Unexpected gap to registered branch group")
        return unit(vector - self.weight * unit(a-b))

    def proof(self, part, candidate):
        old, start = closest_surfaces(part, self.surface)
        new, end = closest_surfaces(candidate, self.surface)
        if not round(old, 6) == round(new, 6) == self.distance:
            raise ValueError("Branch-level distance changed")
        return dict(owner=self.group, side=self.side, distance=self.distance,
                    priorPoints=np.round(start, 6).tolist(), points=np.round(end, 6).tolist())


def route_guard(row, parts, specification, moving, nodes):
    k = row["subject"]
    r = row["routeGuard"]
    other, side = r["owner"], r["side"]
    if (set(r) != {"owner", "side", "distance", "weight"} or row.get("guide")
            or side not in ("left", "right") or other in moving or other == k
            or not 2. < r["distance"] < np.inf or not 0. < r["weight"] <= .8
            or any(p not in parts or parts[p].get("stage") != "branches" or parts[p].get("held")
                   or type(parts[p].get("vein")) is not bool for p in (k, other))
            or parts[other]["vein"] != parts[k]["vein"]):
        raise ValueError("Invalid reference for a branch adjustment")
    pairs = [p for p in specification["rows"] if {p["a"], p["b"]} == {k, other}
             and p["side"] == side and p["review"] == "pending"]
    if len(pairs) != 1:
        raise ValueError("Guard must reproduce exactly one registered relation")
    selected = select(k, pairs[0], parts, {}, nodes)
    reference = select(other, pairs[0], parts, {}, nodes)
    if row["sourceNode"] not in selected or not reference:
        raise ValueError("Component outside the registered pair")
    return Gap(other, side, trimesh.util.concatenate(list(reference.values())), r["distance"], r["weight"])


@dataclass(frozen=True)
class Piece:
    node: str
    original: object
    part: object
    start: int
    guard: Gap = None

    @property
    def selection(self):
        return slice(self.start, self.start+len(self.part.vertices))

    def isolate(self, full):
        if not np.array_equal(full.faces, self.original.faces):
            raise ValueError("Group topology changed")
        candidate = mesh(full.vertices[self.selection], self.part.faces)
        if not same(full, self.combine(candidate)):
            raise ValueError("More than one vessel component moved")
        return candidate

    def combine(self, piece):
        if (not np.array_equal(piece.faces, self.part.faces)
                or len(piece.vertices) != len(self.part.vertices)):
            raise ValueError("Component topology changed")
        vertices = np.array(self.original.vertices)
        vertices[self.selection] = piece.vertices
        return mesh(vertices, self.original.faces)

    def metrics(self, full, bone):
        candidate = self.isolate(full)
        stats = assess(self.part, bone, candidate, tips(self.part))
        if (abs(edge_gap(candidate, bone)-edge_gap(full, bone)) > .000001
                or abs(stats["volumeRatio"]-1.) > .025):
            raise ValueError("Component and group measurements disagree")
        if self.guard:
            stats["routeGuard"] = self.guard.proof(self.part, candidate)
        return stats


def identify(nodes, key, owner):
    if key not in nodes or not nodes:
        raise ValueError("Missing active component")
    pos = 0
    for node, model in nodes.items():
        if node == key:
            break
        pos += len(model.vertices)
    combined = trimesh.util.concatenate(list(nodes.values()))
    if owner is not None and not same(combined, owner):
        raise ValueError("Group differs from exported nodes")
    return Piece(key, combined, nodes[key], pos)


def sources(directory, parts, rows, models, specification):
    moving = {row["subject"] for row in rows}
    result = {}
    for row in rows:
        if not row.get("sourceNode"):
            if "routeGuard" in row:
                raise ValueError("A branch guard requires a single source component")
            continue
        k = row["subject"]
        if k in result:
            raise ValueError("Only one adjustment per group")
        item = parts[k]
        validate_origin(row, item, True)
        nodes = read_nodes(directory, item)
        result[k] = identify(nodes, row["sourceNode"], models.get(k))
        if "routeGuard" in row:
            other = parts.get(row["routeGuard"]["owner"], {})
            if other.get("stage") != "branches" or other.get("held"):
                raise ValueError("Reference must be an active branch group")
            nodes.update(read_nodes(directory, other))
            guard = route_guard(row, parts, specification, moving, nodes)
            result[k] = replace(result[k], guard=guard)
    return result

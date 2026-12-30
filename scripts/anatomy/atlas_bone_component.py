"""Apply one vessel change to its identified source component only.

The group stays in the original order. Its other components, including
those held out of the active set, are never serialized into the overlay.
"""
from dataclasses import dataclass

import numpy as np
import trimesh

from atlas_bone_fit import assess, tips
from atlas_branch_routes import read_nodes
from atlas_geometry import mesh
from atlas_review import edge_gap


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
class Piece:
    node: str
    original: object
    part: object
    start: int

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


def sources(directory, parts, rows, models):
    result = {}
    for row in rows:
        if not row.get("sourceNode"):
            continue
        k = row["subject"]
        if k in result:
            raise ValueError("Only one adjustment per group")
        item = parts[k]
        validate_origin(row, item, True)
        result[k] = identify(read_nodes(directory, item), row["sourceNode"], models.get(k))
    return result

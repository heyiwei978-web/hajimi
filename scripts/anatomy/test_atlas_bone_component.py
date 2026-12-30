import unittest

import numpy as np
import trimesh

from atlas_bone_component import identify, same, validate_origin
from atlas_geometry import mesh


class ActiveComponent(unittest.TestCase):
    def setUp(self):
        self.a = trimesh.creation.icosphere(1)
        self.b = self.a.copy().apply_translation([4., 0., 0.])
        self.nodes = {"L": self.a, "R": self.b}
        self.m = trimesh.util.concatenate([self.a, self.b])

    def test_source_rejects_isolated_or_relabelled_node(self):
        node = dict(id="A-FJ123-3", volume=True, isolated=False, selfIntersections=0)
        r = dict(subject="A", sourceNode=node["id"])
        p = dict(id="A", objects=[node], stage="branches")
        validate_origin(r, p, True)
        validate_origin(dict(subject="A"), dict(id="A"), False)
        for diff in [dict(isolated=True), dict(selfIntersections=1), dict(volume=False), dict(id="A-FJ123-4")]:
            with self.assertRaises(ValueError):
                validate_origin(r, p | dict(objects=[node | diff]), True)
        for part in [p | dict(held=True), p | dict(id="B"), p | dict(objects=[node, node])]:
            with self.assertRaises(ValueError):
                validate_origin(r, part, True)
        with self.assertRaises(ValueError):
            validate_origin(r, p, False)

    def test_original_component_order_is_required(self):
        with self.assertRaises(ValueError):
            identify({"R": self.b, "L": self.a}, "R", self.m)
        with self.assertRaises(ValueError):
            identify(self.nodes, "unknown", self.m)

    def test_change_and_reassembly_keep_the_other_component_intact(self):
        selected = identify(self.nodes, "R", self.m)
        moved = mesh(self.b.vertices + [.01, 0., 0.], self.b.faces)
        combined = selected.combine(moved)
        self.assertTrue(same(selected.isolate(combined), moved))
        self.assertTrue(same(identify(self.nodes, "L", self.m).isolate(self.m), self.a))
        np.testing.assert_array_equal(combined.vertices[:len(self.a.vertices)], self.a.vertices)
        with self.assertRaisesRegex(ValueError, "More than one"):
            selected.isolate(mesh(combined.vertices+[0., .01, 0.], combined.faces))

    def test_component_faces_and_group_topology_locked(self):
        selected = identify(self.nodes, "R", None)
        with self.assertRaises(ValueError):
            selected.combine(mesh(self.b.vertices, self.b.faces[:-1]))
        with self.assertRaises(ValueError):
            selected.isolate(mesh(self.m.vertices, self.m.faces[:-1]))

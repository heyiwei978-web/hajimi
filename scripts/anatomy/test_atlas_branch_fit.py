import unittest
from unittest.mock import patch

import numpy as np
import trimesh

from atlas_branch_fit import check, clearance, plan
from atlas_geometry import mesh
from atlas_relax import Sheet, intersect, stored


def ball(x):
    m = trimesh.creation.icosphere(subdivisions=2, radius=2.)
    return mesh(stored(m.vertices + [x, 0, 0]), m.faces)


class BranchFitTest(unittest.TestCase):
    def setUp(self):
        self.a = ball(0.)
        self.peers = {"b": ball(3.8), "c": ball(-3.8)}
        self.rules = [dict(subject="a", tolerance=.0002, targets=[
            dict(id=k, margin=.018, triangles=len(intersect(Sheet(self.a), Sheet(m))[0]))
            for k, m in self.peers.items()])]

    def plan(self, rules=None, layer="muscle", protected=()):
        return plan(rules or self.rules, {"a": dict(layer=layer)}, self.peers, protected)

    def test_combined_fit(self):
        task = self.plan()["a"]
        result = clearance(task, self.a, self.a, self.peers, {})
        self.assertTrue(result.is_volume)
        self.assertEqual(result.euler_number, self.a.euler_number)
        self.assertLess(result.volume, self.a.volume)
        for b in self.peers.values():
            self.assertIsNone(intersect(Sheet(result), Sheet(b)))

    def test_cannot_stack(self):
        with self.assertRaises(ValueError):
            self.plan(protected={"a"})
        with self.assertRaises(ValueError):
            self.plan(layer="nerve")
        with self.assertRaises(ValueError):
            self.plan(self.rules * 2)

    def test_wrong_cutter_or_magnitude(self):
        for field, value in (("id", "a"), ("id", "c"), ("id", "held"),
                             ("margin", -.01), ("margin", .4), ("triangles", 0)):
            with self.subTest(field=field, value=value), self.assertRaises(ValueError):
                with patch.dict(self.rules[0]["targets"][0], {field: value}):
                    self.plan()

    def test_changed_contact(self):
        self.rules[0]["targets"][0]["triangles"] += 1
        with self.assertRaisesRegex(ValueError, "baseline"):
            clearance(self.rules[0], self.a, self.a, self.peers, {})

    def test_missing_second_cut(self):
        task = self.plan()["a"]
        one = dict(task, targets=task["targets"][:1])
        q = clearance(one, self.a, self.a, self.peers, {})
        with self.assertRaisesRegex(ValueError, "Remaining"):
            check(task, self.a, self.a, q, self.peers)


if __name__ == "__main__":
    unittest.main()

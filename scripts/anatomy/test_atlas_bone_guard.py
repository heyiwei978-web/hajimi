import unittest

import numpy as np
import trimesh

from atlas_bone_component import identify, route_guard
from atlas_bone_routes import unchanged


class BranchDistance(unittest.TestCase):
    def setUp(self):
        def group(k, names):
            return dict(id=k, side="both", layer="vessel", stage="branches", vein=False,
                        objects=[dict(id=n, element=n, side=s, isolated=hold) for n, s, hold in names])

        self.parts = {
            "A": group("A", [("a", "right", False), ("left", "left", False)]),
            "B": group("B", [("b", "right", False), ("other", "left", False), ("old", "right", True)]),
        }
        self.rules = dict(rows=[dict(a="A", b="B", side="right", review="pending")])
        self.ref = dict(owner="B", side="right", weight=.5, distance=4.)
        self.row = dict(subject="A", sourceNode="a", routeGuard=self.ref)
        self.a = trimesh.creation.box([1., 1., 1.])
        self.b = self.a.copy().apply_translation([5., 0., 0.])
        self.nodes = dict(a=self.a, b=self.b, left=self.a, other=self.a, old=self.a)

    def check(self, changes=None, moving=None, rules=None):
        row = self.row | (changes or {})
        return route_guard(row, self.parts, rules or self.rules, moving or {"A"}, self.nodes)

    def test_reconstruct_same_side_group_and_direction(self):
        guard = self.check()
        self.assertEqual(len(guard.surface.faces), len(self.b.faces))
        np.testing.assert_allclose(guard.direction(self.a, np.array([-.5, .6, 0.])), [0., 1., 0.])
        self.assertEqual(guard.proof(self.a, self.a)["distance"], 4.)

    def test_guard_cannot_include_another_side_or_moving_group(self):
        for changes in [dict(owner="A"), dict(side="left"), dict(weight=.81), dict(distance=.9)]:
            with self.assertRaises(ValueError):
                self.check(dict(routeGuard=self.ref | changes))
        with self.assertRaises(ValueError):
            self.check(dict(sourceNode="left"))
        with self.assertRaises(ValueError):
            self.check(moving={"A", "B"})
        with self.assertRaises(ValueError):
            self.check(rules=dict(rows=self.rules["rows"]*2))
        with self.assertRaises(ValueError):
            self.check(rules=dict(rows=[self.rules["rows"][0] | dict(elements={"B": ["old"]})]))

    def test_measure_both_before_and_after_export(self):
        wrong = self.check(dict(routeGuard=self.ref | dict(distance=4.1)))
        with self.assertRaisesRegex(ValueError, "Unexpected gap"):
            wrong.direction(self.a, np.array([0., 1., 0.]))
        guard = self.check()
        with self.assertRaisesRegex(ValueError, "distance changed"):
            guard.proof(self.a, self.a.copy().apply_translation([.001, 0., 0.]))
        source = identify({"a": self.a}, "a", None)
        self.assertIsNone(source.guard)

    def test_release_does_not_allow_distant_subcomponent_drift(self):
        y = dict(owner="b", id="Y", faces=17, hits=0, distance=19.715707, points=[[0., 0., 0.]])
        r = dict(side="right", a="A", b="B", counts=[1, 2], hits=5, status="partial",
                 distance=0., points=[[0., 0., 0.]], pieces=[y], common=[])
        same = r | dict(pieces=[dict(y, points=[[0., .02, 0.]])])
        self.assertEqual(unchanged([r], [same])[0]["delta"], 0.)
        with self.assertRaisesRegex(ValueError, "distance changed"):
            unchanged([r], [r | dict(pieces=[dict(y, distance=19.832381)])])

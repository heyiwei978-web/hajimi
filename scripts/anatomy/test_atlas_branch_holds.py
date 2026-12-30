import unittest

import numpy as np

from atlas_branch_holds import against, comparison
from test_atlas_branch_fit import ball


class HeldComparisonTests(unittest.TestCase):
    def setUp(self):
        self.rule = dict(id="HOLD-FJ9", element="FJ9", review="pending", counts=1,
                         leftControl="L", rightControl="R")
        self.items = {key: dict(layer="vessel", vein=True, side=side)
                      for key, side in (("L", "left"), ("R", "right"))}
        self.models = {"L": ball(7.), "R": ball(-7.)}

    def compare(self):
        return against(self.rule, self.items, {"held": ball(5.)}, {"right": ball(-5.)}, self.models)

    def test_reflection_is_measurement_only(self):
        x, y = ball(5.), ball(-5.)
        vertices = y.vertices.copy()
        r = comparison(x, y)
        self.assertLess(r["largestMm"], .001)
        self.assertGreater(min(r["counts"]), len(y.vertices))
        np.testing.assert_array_equal(vertices, y.vertices)
        row, = self.compare()
        self.assertGreater(row["left"]["points"][0][0], 0)
        self.assertLess(row["right"]["points"][0][0], 0)
        self.assertEqual(row["review"], "pending")

    def test_side_and_surface_guards(self):
        for x, y in ((5, 5), (-5, 5), (0, -5), (5, 1)):
            with self.subTest(x=x, y=y), self.assertRaises(ValueError):
                comparison(ball(x), ball(y))
        self.items["R"]["vein"] = False
        with self.assertRaises(ValueError):
            self.compare()

    def test_no_silent_relabelling(self):
        for key, value in (("review", "confirmed"), ("counts", 2), ("id", "FJ9")):
            backup = self.rule[key]
            self.rule[key] = value
            with self.subTest(key=key, value=value), self.assertRaises(ValueError):
                self.compare()
            self.rule[key] = backup


if __name__ == "__main__":
    unittest.main()

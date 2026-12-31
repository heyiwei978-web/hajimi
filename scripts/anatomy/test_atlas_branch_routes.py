import unittest

from atlas_branch_routes import common, measure, select
from test_atlas_branch_fit import ball


class BranchRouteTests(unittest.TestCase):
    def test_contact_of_one_piece_does_not_close_group(self):
        row = measure({"u": ball(-3.7), "v": ball(8.)}, {"w": ball(0.)})
        self.assertEqual(row["status"], "partial")
        self.assertEqual(row["distance"], 0.)
        self.assertAlmostEqual(row["pieces"][1]["distance"], 4., places=5)

    def test_absence_does_not_produce_a_zero_distance(self):
        row = measure({"x": ball(0.)}, {})
        self.assertEqual(row["status"], "absent")
        self.assertIsNone(row["distance"])
        self.assertEqual(row["pieces"], [])

    def test_side_and_source_filter(self):
        flags = dict(layer="vessel", side="both", objects=[
            dict(id="L", element="one", side="left", isolated=False),
            dict(id="R", element="two", side="right", isolated=False),
            dict(id="micro", element="two", side="right", isolated=True)])
        def selected(side, ids):
            return select("v", dict(side=side, elements={"v": ids}), {"v": flags},
                          {}, {"L": 1, "R": 2})
        self.assertEqual(selected("right", ["two"]), {"R": 2})
        with self.assertRaises(ValueError):
            selected("left", ["two"])
        self.assertEqual(selected("left", []), {})

    def test_different_components_are_not_a_shared_surface(self):
        meta = {k: dict(side="both", layer="vessel", vein=True) for k in "abc"}
        def find(units):
            return common("a", "b", "all", [{"u": ball(-3.)}, {"v": ball(3.)}], meta,
                          lambda k: units)
        self.assertFalse(find({"u": ball(-5.), "v": ball(5.)}))
        rows = find({"shared": ball(0.)})
        self.assertEqual(len(rows), 1)
        self.assertTrue(rows[0]["withA"]["hits"] and rows[0]["withB"]["hits"])
        meta["c"]["vein"] = False
        self.assertFalse(find({"shared": ball(0.)}))


if __name__ == "__main__":
    unittest.main()

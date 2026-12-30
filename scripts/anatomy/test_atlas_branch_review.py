import unittest

from atlas_branch_review import metrics, protected, sampling, survey
from atlas_relax import Sheet, intersect
from test_atlas_branch_fit import ball


class BranchReviewTest(unittest.TestCase):
    def setUp(self):
        self.first = {"m": ball(0.), "n": ball(5.)}
        self.parts = {k: dict(layer="muscle") for k in self.first}
        self.index = dict(models=[dict(id="b", vein=False, layer="vessel")])

    def test_both_muscles_change(self):
        self.assertFalse(intersect(Sheet(self.first["m"]), Sheet(ball(4.2))))
        self.assertFalse(intersect(Sheet(ball(.8)), Sheet(self.first["n"])))
        with self.assertRaisesRegex(ValueError, "primary contact"):
            protected(self.parts, self.first, {"m": ball(.8), "n": ball(4.2)})

    def test_original_bone_distance(self):
        self.parts["n"]["layer"] = "bone"
        with self.assertRaisesRegex(ValueError, "receded"):
            protected(self.parts, self.first, {"m": ball(-.01)})
        keep, close = protected(self.parts, self.first, {"m": ball(.01)})
        self.assertFalse(keep)
        self.assertEqual(len(close), 1)
        self.assertGreater(close[0]["before"], close[0]["after"])

    def test_secondary_population(self):
        variants = {"m": ball(.4)}
        phases = [self.first] * 3 + [self.first | variants]
        vessels = {"b": ball(-3.8)}
        with self.assertRaisesRegex(ValueError, "Unexpected"):
            survey(self.index, self.parts, phases, vessels, {})
        rows = survey(self.index, self.parts, phases, vessels,
                      {"m": dict(targets=[dict(id="b")])})
        self.assertEqual(len(rows), 1)
        self.assertGreater(rows[0]["baseline"], 0)
        self.assertEqual(rows[0]["hits"], 0)
        self.assertAlmostEqual(rows[0]["distance"], .2, places=5)
        result = metrics(self.parts, self.first, variants, rows)
        self.assertEqual(result["肌肉-血管神经"]["combined"], [1, 0])
        self.assertEqual(result["肌肉-血管神经"]["primary"], 0)

    def test_increased_overlap(self):
        a, q, b = ball(0.), ball(.1), ball(3.5)
        first = intersect(Sheet(a), Sheet(b))
        last = intersect(Sheet(q), Sheet(b))
        with self.assertRaisesRegex(ValueError, "increased"):
            sampling(a, q, b, first, last)
        record = sampling(q, a, b, last, first)
        self.assertGreater(*record["overlapMm3"])


if __name__ == "__main__":
    unittest.main()

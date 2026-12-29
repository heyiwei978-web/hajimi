import unittest

from atlas_proximity import validate_rule


class RecoveryBoundsTests(unittest.TestCase):
    def setUp(self):
        self.parts = {z: {"layer": "muscle", "side": "left"} for z in ("a", "b", "c")}
        self.parts["d"] = {"layer": "bone", "side": "midline"}
        self.rule = dict(muscle="a", neighbor="b", preserve="c", bone="d",
                         radiusMm="3.5", review="pending")

    def test_accepts_only_isolated_muscles_and_matching_bone(self):
        self.assertEqual(validate_rule(self.parts, self.rule), ("a", "b", "c", "d", 3.5))
        for z in self.parts:
            self.parts[z]["side"] = "right"
            with self.assertRaises(ValueError):
                validate_rule(self.parts, self.rule)
            self.parts[z]["side"] = "left"
        for z in self.parts:
            with self.assertRaises(ValueError):
                validate_rule({**self.parts, z: {"side": "left", "layer": "nerve"}}, self.rule)

    def test_rejects_ambiguous_or_oversized_regions(self):
        for patch in [dict(preserve="b"), dict(neighbor="a"), dict(review="approved"),
                      dict(radiusMm="3.50001"), dict(radiusMm="0"), dict(radiusMm="nan")]:
            with self.assertRaises(ValueError):
                validate_rule(self.parts, {**self.rule, **patch})


if __name__ == "__main__":
    unittest.main()

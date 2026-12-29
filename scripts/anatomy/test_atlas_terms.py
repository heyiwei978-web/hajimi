"""Synthetic name checks independent of the medical data and OBJ archives."""
import unittest

from atlas_terms import pairs


def part(side, code, zh, en, **fields):
    return dict(side=side, id=code, zh=zh, en=en, region="sample", layer="test", **fields)


class LateralNames(unittest.TestCase):
    def setUp(self):
        self.a = part("left", "A", "左一", "segment of left sample")
        self.b = part("right", "B", "右一", "segment of right sample")

    def test_match_and_unpaired(self):
        lone = part("right", "C", "右二", "right other")
        mid = part("midline", "D", "中间", "central")
        self.assertEqual(pairs([self.b, lone, mid, self.a]), ([(self.a, self.b)], [lone]))

    def test_empty_and_duplicate(self):
        for field in ("id", "en", "zh"):
            for invalid in (" ", self.a[field]):
                with self.subTest(field=field, value=invalid), self.assertRaises(ValueError):
                    pairs([self.a, dict(self.b, **{field: invalid})])

    def test_unexpected_side(self):
        for update in (dict(zh="左二"), dict(side="left"), dict(en="second left sample")):
            with self.subTest(update=update), self.assertRaises(ValueError):
                pairs([self.a, {**self.b, **update}])

    def test_unmatched_structure(self):
        for update in (dict(zh="右二"), dict(en="right other"), dict(layer="other"),
                       dict(depth="deep"), dict(region="next")):
            with self.subTest(update=update), self.assertRaises(ValueError):
                pairs([self.a, {**self.b, **update}])


if __name__ == "__main__":
    unittest.main()

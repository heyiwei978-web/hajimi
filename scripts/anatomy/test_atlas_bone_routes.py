import unittest

from atlas_bone_routes import compare


class LaterBranches(unittest.TestCase):
    def setUp(self):
        self.unit = dict(owner="a", id="V-1", faces=84, hits=0, points=[[0., 0., 0.], [5., 0., 0.]], distance=5.)
        self.row = dict(a="V", b="L", side="left", counts=[1, 1], status="gap", hits=0, common=[],
                        pieces=[self.unit], points=self.unit["points"], distance=5.)

    def test_log_all_moved_measurements(self):
        self.assertEqual(compare([self.row], [self.row]), [])
        out = dict(self.row, pieces=[dict(self.unit, distance=5.1)])
        diffs = compare([self.row], [out])
        self.assertEqual(diffs[0]["site"], "V-1")
        self.assertEqual(diffs[0]["delta"], .1)

    def test_preserve_short_gaps_and_common_components(self):
        for change in [dict(side="right"), dict(status="contact"), dict(common=[{}]), dict(hits=4),
                       dict(pieces=[]), dict(pieces=[dict(self.unit, id="V-2")]),
                       dict(pieces=[dict(self.unit, distance=1.9)])]:
            with self.assertRaises(ValueError):
                compare([self.row], [self.row | change])

    def test_missing_segment_stays_absent(self):
        none = dict(self.row, status="absent", distance=None, pieces=[], points=[], hits=None)
        self.assertEqual(compare([none], [none]), [])
        with self.assertRaises(ValueError):
            compare([none], [self.row])

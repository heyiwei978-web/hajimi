import unittest

import numpy as np

from atlas_geometry import mesh
from atlas_reciprocal import census, classify, compare, flat_mask
from test_atlas_branch_fit import ball


class ReciprocalTests(unittest.TestCase):
    def test_exact_zero_only(self):
        p = mesh(np.array([[0., 0., 0.], [0., 0., 0.], [1., 0., 0.], [0., 1.e-12, 0.]]),
                 np.array([[0, 1, 2], [0, 2, 3]]))
        self.assertEqual(flat_mask(p).tolist(), [True, False])

    def test_disagreement_from_zero_area_faces_is_explicit(self):
        a, b = np.array([False, True]), np.array([False, False])
        x = np.array([0, 1]), np.array([1, 1])
        y = np.array([1]), np.array([0])
        q = classify(x, y, a, b)
        self.assertEqual((q["forward"], q["reverse"], q["regular"]), (2, 1, 1))
        self.assertEqual(q["disagreement"], 0)
        self.assertEqual(q["flatDisagreement"], 1)
        other = np.array([0]), np.array([0])
        self.assertEqual(classify(x, other, a, b)["disagreement"], 2)
        self.assertEqual(classify(None, y, a, b)["reverseRegular"], 1)

    def test_vanished_reverse_only_degeneracy_never_counts_as_separation(self):
        flat = dict(forward=0, reverse=3, regular=0, flat=0, reverseFlat=3)
        snapshots = {"baseline": ({}, {("a", "b"): flat}, {"a": [1, 2]}), "candidate": ({}, {}, {})}
        report = dict(metrics={}, repairs=[], pairs=[])
        self.assertEqual(len(compare(snapshots, report)["baseline"]["exceptions"]), 1)
        with self.assertRaises(ValueError):
            compare(snapshots, dict(report, repairs=[dict(a="a", b="b")]))
        flat["reverseFlat"] = 2
        with self.assertRaises(ValueError):
            compare(snapshots, report)

    def test_separation_requires_two_directions_and_a_real_baseline(self):
        meta = {k: dict(layer="muscle") for k in "ab"}
        before = census(meta, {"a":ball(0.), "b":ball(3.8)})
        after = census(meta, {"a":ball(0.), "b":ball(4.1)})
        summary, rows, _ = before
        p = rows[("a","b")]
        self.assertEqual(p["forward"], p["reverse"])
        snapshots = {"baseline":before, "candidate":after}
        metrics = {k:dict(tested=d["tested"], baseline=d["forward"], baselineFaces=d["forwardFaces"],
                          candidate=0, candidateFaces=0) for k,d in summary.items()}
        report = dict(metrics=metrics, repairs=[dict(a="a", b="b")],
                      pairs=[dict(a="a", b="b", baseline=p["forward"], hits=0)])
        compare(snapshots, report)
        after[1][("a", "b")] = dict(p, reverse=1, forward=0)
        with self.assertRaises(ValueError):
            compare(snapshots, report)
        after[1].clear()
        p["regular"] = 0
        with self.assertRaises(ValueError):
            compare(snapshots, report)


if __name__ == "__main__":
    unittest.main()

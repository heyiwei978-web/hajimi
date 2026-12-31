import unittest
from dataclasses import replace

import manifold3d as md
import numpy as np

from atlas_local_clearance import LocalClearance, apply_local, choose_margins, isolated_cut
from atlas_relax import Sheet, intersect
from test_atlas_branch_fit import ball


def box(size, low):
    return md.Manifold.cube(size).translate(low)


class SmallOverlapTests(unittest.TestCase):
    def setUp(self):
        self.base = box((2., 2., 2.), (0., 0., 0.))

    def test_individual_patch(self):
        self.assertTrue(isolated_cut(self.base, box((.4,.4,.4), (-.2,.8,.8))))
        self.assertFalse(isolated_cut(self.base, box((2.5,.4,.4), (-.2,.8,.8))))
        self.assertFalse(isolated_cut(self.base, box((2.5,.4,2.5), (-.2,.8,-.2))))
        self.assertFalse(isolated_cut(self.base, box((1.,1.,1.), (.4,.4,.4))))

    def test_shrink_only_unsafe_patch(self):
        base = box((3., 3., .03), (0., 0., 0.))
        regions = [np.array([[x,y,z]]) for x,y,z in [(2.,2.,0.),(0.,1.,.015)]]
        _, widths, n = choose_margins(base, regions, [.032,.008])
        self.assertEqual(n, 2)
        self.assertEqual(widths, [.008,.032])
        with self.assertRaises(ValueError):
            choose_margins(base, regions, [.032])

    def test_annotations_limits_and_small_valid_overlap(self):
        data = {"u":ball(0.), "v":ball(3.999)}
        meta = {k:dict(layer="muscle") for k in data}
        hits = intersect(Sheet(data["u"]), Sheet(data["v"]))
        rule = LocalClearance("u", "v", len(hits[0]), 1, [.002], .00005)
        q, log = apply_local(rule, meta, data)
        self.assertIsNone(intersect(Sheet(q), Sheet(data["v"])))
        self.assertEqual(q.euler_number, data["u"].euler_number)
        self.assertEqual(log["patches"], 1)
        self.assertEqual(log["overlaps"], 1)
        for item in [dict(triangles=0), dict(triangles=1), dict(regions=2), dict(tolerance=.01),
                     dict(offsets=[]), dict(offsets=[.001,.002]), dict(offsets=[.002,.002])]:
            with self.subTest(item=item), self.assertRaises(ValueError):
                apply_local(replace(rule, **item), meta, data)
        meta["v"]["layer"] = "bone"
        with self.assertRaises(ValueError):
            apply_local(rule, meta, data)


if __name__ == "__main__":
    unittest.main()

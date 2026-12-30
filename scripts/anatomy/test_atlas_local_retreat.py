import unittest

import numpy as np
import trimesh

from atlas_local_retreat import Partial, inside, verify_pair
from atlas_relax import Sheet, intersect
from atlas_surface_limits import bounded_travel
from atlas_vessel_context import check_partial
from test_atlas_branch_fit import ball


def two(x, y):
    return trimesh.util.concatenate((ball(x), ball(y)))


class LocalRetreatTest(unittest.TestCase):
    def setUp(self):
        self.a = two(0., 12.)
        self.b = two(3.7, 15.7)
        self.q = two(-1., 12.)
        self.n = len(intersect(Sheet(ball(0.)), Sheet(ball(3.7)))[0])

    def test_one_contact_is_still_present(self):
        data = verify_pair(self.a, self.b, self.q, self.b, self.n)
        self.assertEqual(data["overlapComponents"], [2, 1])
        self.assertGreater(*data["overlapMm3"])
        rule = Partial("a", "b", "skin", 2*self.n, self.n, [[-4., -3., -3.], [6., 3., 3.]],
                       [1., 0., 0.], 1., 4., .24, .018, .0002)
        row = check_partial(rule, {"a": self.a, "b": self.b}, {"a": self.q, "b": self.b})
        self.assertEqual(row["hits"], self.n)
        self.assertEqual(row["mode"], "reduced")
        self.assertEqual(row["distance"], 0.)
        self.assertAlmostEqual(row["local"]["distance"], .7, places=5)

    def test_moved_residue(self):
        with self.assertRaises(ValueError):
            verify_pair(self.a, self.b, two(-1., 12.1), self.b, self.n)
        with self.assertRaises(ValueError):
            verify_pair(self.a, self.b, self.a, self.b, self.n)

    def test_overlarge_window_or_travel(self):
        with self.assertRaises(ValueError):
            inside(self.a.vertices, [[0., 0., 0.], [1., 21., 1.]])
        cap = np.full(len(self.a.vertices), 1.51)
        with self.assertRaisesRegex(ValueError, "Invalid travel caps"):
            bounded_travel(self.a.vertices, self.a.faces, cap, np.array([0., 0., 1.]), .4)


if __name__ == "__main__":
    unittest.main()

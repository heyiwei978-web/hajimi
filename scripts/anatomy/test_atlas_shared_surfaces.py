import unittest

import numpy as np

from atlas_geometry import mesh
from atlas_shared_surfaces import matches


def sheet(faces, dx=0.):
    p = np.array([[0., 0., 0.], [2., 0., 0.], [0., 1., 0.], [0., 0., 0.], [1., 0., 0.]])
    p[:, 0] += dx
    return mesh(p, np.array(faces))


class Shared(unittest.TestCase):
    def test_exact_only_and_no_self_match(self):
        a = sheet([[0, 1, 2]])
        self.assertEqual(matches({"a": a}), [])
        self.assertEqual(matches({"a": a, "b": sheet([[1, 2, 0]], .000001)}), [])

    def test_distinct_sides_and_duplicate_positions(self):
        a = sheet([[0, 1, 2], [3, 1, 2]])
        b = sheet([[2, 0, 1]])
        c = sheet([[1, 0, 2]])
        rows = matches({"b": b, "c": c, "a": a})
        self.assertEqual([(r["a"], r["b"], r["same"], r["opposite"]) for r in rows],
                         [("a", "b", 1, 0), ("a", "c", 0, 1), ("b", "c", 0, 1)])
        self.assertEqual([(r["vertices"], r["faces"], r["areaMm2"]) for r in rows], [(4, 1, 1.)]*3)
        self.assertEqual(rows[0]["point"], [.666667, .333333, 0.])

    def test_reversal_in_same_object_is_ambiguous(self):
        a, b = sheet([[0, 1, 2], [1, 0, 2]]), sheet([[1, 2, 3]])
        r, = matches({"a": a, "b": b})
        self.assertEqual((r["ambiguous"], r["same"], r["opposite"]), (1, 0, 0))

    def test_positions_alone_and_collapsed_triangles(self):
        a = sheet([[0, 1, 2], [0, 1, 4], [0, 1, 3]])
        b = sheet([[1, 2, 4], [0, 1, 4], [0, 1, 3]])
        r, = matches({"a": a, "b": b})
        self.assertEqual(r, dict(a="a", b="b", vertices=4, faces=0, review="pending"))

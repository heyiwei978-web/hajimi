"""Verify conservative and deterministic navigation bounds."""
import unittest

import numpy as np
from trimesh import util

from atlas_crossings import patches
from atlas_geometry import mesh
from atlas_relax import Sheet, intersect


class PatchTests(unittest.TestCase):
    def test_shared_vertices_join_only_within_their_own_mesh(self):
        # Two triangles sharing a vertex on A. B's local vertex numbers are
        # intentionally reversed and must never merge the separate patches.
        a = mesh(np.array([[0, 0, 0], [1, 0, 0], [0, 1, 0], [-1, 0, 0], [0, -1, 0.]]),
                 np.array([[0, 1, 2], [0, 3, 4]]))
        b = mesh(np.array([[.235, 0, -1], [.235, 0, 1], [.235, .22, 0],
                           [-.2, 0, -1], [-.2, 0, 1], [-.2, -.2, 0.]]),
                 np.array([[0, 1, 2], [3, 4, 5]]))
        x, y = Sheet(a), Sheet(b)
        group = patches(x, y, intersect(x, y))
        self.assertEqual(group, [[2, -2, -2, 0, 3, 3, 0]])
        move = [10., 0., 0.]
        x = Sheet(util.concatenate([a, a.copy().apply_translation(move)]))
        y = Sheet(util.concatenate([b.copy().apply_translation(move), b]))
        pair = intersect(x, y)
        groups = patches(x, y, pair)
        self.assertEqual(groups, [*group, [2, 98, -2, 0, 103, 3, 0]])
        self.assertEqual(groups, patches(y, x, pair[::-1]))
        self.assertEqual(groups, patches(x, y, (pair[0][::-1], pair[1][::-1])))

    def test_reject_empty_and_disjoint_face_pairs(self):
        a = mesh(np.array([[0., 0., 0.], [1., 0., 0.], [0., 1., 0.]]), np.array([[0, 1, 2]]))
        b = a.copy().apply_translation([0., 0., 2.])
        for ids in ([], [0]):
            with self.assertRaises(ValueError):
                patches(Sheet(a), Sheet(b), (ids, ids))


if __name__ == "__main__":
    unittest.main()

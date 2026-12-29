"""Verify conservative and deterministic navigation bounds."""
import unittest

import numpy as np
from trimesh import util

from atlas_crossings import patches, sample_point, point_errors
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

    def test_sample_is_a_verified_projection_of_both_faces(self):
        flat = np.array([[-2., -1., 0.], [2., -1., 0.], [0., 2., 0.]])
        vertical = np.array([[.237, .15, -2.], [.237, .15, 2.], [.234, 1., 0.]])
        for other in [vertical, -flat, flat + [4., 0., 0.]]:
            position, residual = sample_point(flat, other)
            self.assertLessEqual(residual, .00087)
            point = np.array(position)/1000
            self.assertLessEqual(point_errors([point], flat, other)[0], .00087)
        self.assertIsNone(sample_point(flat, flat + [0., 0., .001]))

    def test_degenerate_face_cannot_generate_a_marker(self):
        a = mesh(np.array([[-1., 0., 0.], [1., 0., 0.], [1., 0., 0.]]), np.array([[0, 1, 2]]))
        b = mesh(np.array([[0., 1., 0.], [1., -1., 0.], [0., 0., 1.]]), a.faces)
        samples = []
        ids = np.array([0], dtype=int)
        result = patches(Sheet(a), Sheet(b), (ids, ids), samples=samples)
        self.assertEqual(result[0][7:], [0])
        self.assertEqual(samples, [([], None, 0, 0, 1)])

    def test_reject_empty_and_disjoint_face_pairs(self):
        a = mesh(np.array([[0., 0., 0.], [1., 0., 0.], [0., 1., 0.]]), np.array([[0, 1, 2]]))
        b = a.copy().apply_translation([0., 0., 2.])
        for ids in ([], [0]):
            with self.assertRaises(ValueError):
                patches(Sheet(a), Sheet(b), (ids, ids))


if __name__ == "__main__":
    unittest.main()

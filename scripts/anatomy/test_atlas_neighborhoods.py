import unittest

import numpy as np
import trimesh
from scipy.spatial import cKDTree

from atlas_geometry import mesh
from atlas_neighborhoods import Sheet, distance, within


def face(vertices):
    return mesh(np.asarray(vertices, dtype=float), np.array([[0, 1, 2]]))


class AllBoneTests(unittest.TestCase):
    def check_pair(self, first, second, expected):
        for m, n in ((first, second), (second, first)):
            a, b = Sheet(m), Sheet(n)
            self.assertEqual(within(a, b), expected)
            self.assertEqual(within(a, b, cKDTree(b.v)), expected)
            self.assertEqual(within(a, b, cKDTree(b.v), distance(m, n) == 0), expected)

    def test_strict_limit_and_interior_of_skew_edges(self):
        a = face([[-8, 0, 0], [8, 0, 0], [0, -8, -8]])
        for h in (1.999999, 2., 2.000001):
            b = face([[0, -7, h], [0, 7, h], [7, 0, h+9]])
            self.assertGreater(cKDTree(b.vertices).query(a.vertices)[0].min(), 2)
            self.assertAlmostEqual(distance(a, b), h)
            self.check_pair(a, b, h <= 2)

    def test_piercing_face_and_vertex_over_large_face(self):
        a = face([[-60, -30, 0], [60, -30, 0], [0, 60, 0]])
        for h in (-10, 1.5, 2., 2.0001):
            b = face([[0, 0, h], [-2, -1, 15], [2, -1, 15]])
            self.check_pair(a, b, h <= 2)

    def test_pruning_matches_all_faces_for_transformed_solids(self):
        rng = np.random.default_rng(1703)
        a = trimesh.creation.box([2, 2.5, 5])
        results = set()
        for _ in range(24):
            b = trimesh.creation.box([1.5, 3, .5])
            transform = trimesh.transformations.rotation_matrix(
                rng.uniform(-3, 3), rng.normal(size=3))
            b.apply_transform(transform).apply_translation(rng.uniform(-4, 4, 3))
            expected = distance(a, b) <= 2.
            results.add(expected)
            self.check_pair(a, b, expected)
        self.assertEqual(results, {True, False})


if __name__ == "__main__":
    unittest.main()

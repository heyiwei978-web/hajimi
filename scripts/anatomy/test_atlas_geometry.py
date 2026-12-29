"""Offline numerical regression checks for the regional review tools."""
import unittest

import numpy as np
import trimesh

from atlas_geometry import contacts, gap, mesh
from atlas_relax import Sheet, intersect, stored
from atlas_review import distance


def planar(points):
    return mesh(np.asarray(points, dtype=float), np.array([[0, 1, 2]]))


class SurfaceTests(unittest.TestCase):
    def check(self, a, b):
        exhaustive = contacts(a, b)
        hits = intersect(Sheet(a), Sheet(b))
        expected = {tuple(pair) for pair in exhaustive}
        restricted = set() if hits is None else set(zip(*hits))
        self.assertEqual(expected, restricted)
        self.assertAlmostEqual(distance(a, b), gap(a, b), places=7)
        self.assertAlmostEqual(distance(a, b), distance(b, a), places=7)

    def test_skew_edges_and_point_face(self):
        a = planar([[-50, 0, 0], [50, 0, 0], [0, 10, -10]])
        b = planar([[0, -12, 1], [0, 12, 1], [10, 0, 4]])
        self.check(a, b)
        self.assertAlmostEqual(distance(a, b), 1.)
        self.check(a, planar([[0, 1, -1], [0, 2, 4], [1, 2, 4]]))

    def test_contacts_include_tangency_and_crossing(self):
        a = planar([[-2, 0, 0], [2, 0, 0], [0, 10, 0]])
        for z in (0., -1., .0002):
            b = planar([[0, 0, z], [1, 1, 2], [-1, 1, 2]])
            self.check(a, b)
            self.assertAlmostEqual(distance(a, b), max(0., z))

    def test_random_rigid_transforms(self):
        rng = np.random.default_rng(248)
        for i in range(18):
            a = trimesh.creation.icosphere(subdivisions=1, radius=2.5)
            b = trimesh.creation.box(extents=[2.5, 1., 4.])
            b.apply_transform(trimesh.transformations.rotation_matrix(
                rng.uniform(-np.pi, np.pi), rng.normal(size=3)))
            b.apply_translation(rng.normal(size=3) * (1 if i < 9 else 8))
            self.check(mesh(stored(a.vertices), a.faces), mesh(stored(b.vertices), b.faces))


if __name__ == "__main__":
    unittest.main()

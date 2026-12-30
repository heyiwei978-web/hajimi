import unittest

import numpy as np
import trimesh

from atlas_geometry import mesh
from atlas_landmarks import check, witness
from atlas_review import closest_surfaces, edge_gap


class LandmarksTests(unittest.TestCase):
    def test_crossed_edge_interior_and_input_order(self):
        a = mesh([[-2, 0, 0], [2, 0, 0], [0, 0, -2]], [[0, 1, 2]])
        b = mesh([[0, -2, 1], [0, 2, 1], [0, 0, 5]], [[0, 1, 2]])
        c = trimesh.util.concatenate([a, a.copy().apply_translation([.5, 0., -.3])])
        for m, n, start in ((a, b, 0), (c, b, 0), (b, c, 1)):
            row = witness(m, n)
            self.assertEqual(row["hits"], 0)
            self.assertAlmostEqual(edge_gap(m, n), 1.)
            self.assertEqual(row["points"], [[0, 0, start], [0, 0, 1 - start]])

    def test_vertex_projection_and_face_witness(self):
        a = trimesh.creation.box()
        b = trimesh.creation.icosphere(subdivisions=2, radius=.3)
        b.apply_translation([0., 0., 1.])
        gap, points = closest_surfaces(a, b)
        self.assertAlmostEqual(gap, .2)
        np.testing.assert_allclose(points, [[0, 0, .5], [0, 0, .7]], atol=1e-10)
        b.apply_translation([.05, .03, -.25])
        row = witness(a, b)
        self.assertGreater(row["hits"], 0)
        self.assertEqual(row["distance"], 0.)
        self.assertEqual(len(row["points"]), 1)
        for body in (a, b):
            check(body, row["points"][0])
        with self.assertRaises(ValueError):
            check(a, [0, 0, 0])


if __name__ == "__main__":
    unittest.main()

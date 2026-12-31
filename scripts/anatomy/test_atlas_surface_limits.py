import unittest

import numpy as np
import trimesh

from atlas_surface_limits import EDGE_STRAIN, MAX_STEP, differences, gradients, limited


class SurfaceLimitsTests(unittest.TestCase):
    def setUp(self):
        self.m = trimesh.creation.icosphere(subdivisions=1, radius=.35)
        self.v = self.m.vertices
        self.f = self.m.faces
        self.u = np.array([1., 0., 0.])
        self.w = (self.v[:, 0] < 0.).astype(float)

    def test_both_signs_and_locked_endpoints_of_short_edges(self):
        f = limited(self.v, self.f, self.w, self.u, .38)
        self.assertFalse(f[self.w == 0].any())
        self.assertTrue(np.any(f > 0))
        self.assertTrue(np.any(f < self.w))
        self.assertTrue(np.all((0. <= f) & (f <= self.w)))
        q = self.m.copy()
        q.vertices = self.v + MAX_STEP * f[:, None] * self.u
        ratios = q.edges_unique_length / self.m.edges_unique_length
        self.assertLessEqual(abs(ratios - 1.).max(), EDGE_STRAIN + 1.e-6)
        self.assertLessEqual(np.max(gradients(self.v, self.f) @ (MAX_STEP*f)), .380001)
        np.testing.assert_allclose(f, limited(self.v, self.f, self.w, self.u, .38))

    def test_constant_translation_and_linear_field(self):
        f = limited(self.v, self.f, np.ones(len(self.v)), self.u, .1)
        np.testing.assert_allclose(f, 1.)
        grad = gradients(np.array([[0., 0., 0.], [3., 0., 0.], [4., .5, 0.]]), np.array([[0, 1, 2]]))
        actual = grad @ np.array([.5, 3.5, 5.5])
        np.testing.assert_allclose(actual[::2], [1., 2., -1., -2.])

    def test_invalid_direction_bad_edge_unusable_triangle_and_out_of_range(self):
        for field, direction, slope in ((self.w, self.u, .5), (self.w, self.u * .5, .3),
                                        (self.w * 0., self.u, .35), (self.w * np.nan, self.u, .2)):
            with self.assertRaises(ValueError):
                limited(self.v, self.f, field, direction, slope)
        triangle = np.array([[0, 1, 2]])
        with self.assertRaisesRegex(ValueError, "edge"):
            differences(np.zeros((3, 3)), triangle, self.u)
        with self.assertRaisesRegex(ValueError, "face"):
            gradients(np.arange(9.).reshape(3, 3), triangle)


if __name__ == "__main__":
    unittest.main()

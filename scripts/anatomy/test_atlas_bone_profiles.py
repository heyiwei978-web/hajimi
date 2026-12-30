import unittest

import numpy as np
import trimesh

from atlas_bone_profiles import centre_of_mass, frame, profile, trace_gap
from atlas_relax import solid


class MatchedPlanes(unittest.TestCase):
    def test_centre_of_rotated_mesh_and_fallback_axis(self):
        m = trimesh.creation.icosphere(1)
        m.apply_translation([3., 2., 1555.])
        np.testing.assert_allclose(centre_of_mass(solid(m)), [3., 2., 1555.], atol=1.e-9)
        centre, axes = frame(np.array([0., 0., 0.]), np.array([2., 0., 0.]), np.array([-1., 0., 0.]))
        np.testing.assert_allclose(centre, [1., 0., 0.])
        np.testing.assert_allclose(axes@axes.T, np.eye(3))
        self.assertAlmostEqual(np.linalg.det(axes), 1.)

    def test_projection_uses_closed_segments_and_holes(self):
        paths = [[[0., 0.], [2., 0.], [2., 2.], [0., 2.]], [[1., 1.], [1., 1.2], [1.1, 1.2]]]
        self.assertAlmostEqual(trace_gap(paths, np.array([-.3, .4])), .3)
        self.assertAlmostEqual(trace_gap(paths, np.array([.93, 1.1])), .07)
        self.assertAlmostEqual(trace_gap(paths, np.array([-3., -4.])), 5.)
        with self.assertRaises(ValueError):
            trace_gap([], np.zeros(2))

    def test_matched_slices_use_oblique_local_frame_and_mm(self):
        b = trimesh.creation.icosphere(2, radius=1.)
        a = b.copy().apply_translation([-1.8, 0., 0.])
        q = b.copy().apply_translation([-2.02, 0., 0.])
        for m in (a, q, b):
            m.apply_transform(trimesh.transformations.rotation_matrix(.5, [.1, .7, .2]))
            m.apply_translation([-40., 78., 1322.])
        rec = profile(a, q, b, .02)
        self.assertEqual(rec["gap"], .02)
        self.assertLess(max(rec["errorMm"]), 1.e-6)
        self.assertGreater(rec["overlapMm2"], 0.)
        self.assertLess(rec["overlapMm2"], 1.)
        with self.assertRaisesRegex(ValueError, "gap"):
            profile(a, q, b, .03)
        with self.assertRaisesRegex(ValueError, "overlap"):
            profile(q, q, b, .02)

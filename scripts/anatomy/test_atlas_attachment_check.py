import unittest

import trimesh

from atlas_attachment_check import occlusion


class AttachmentCheckTests(unittest.TestCase):
    def test_far_screen_explanation_requires_the_original_closest_point_in_bone(self):
        m = trimesh.creation.box()
        n = trimesh.creation.box().apply_translation([5., 0., 0.])
        t = trimesh.creation.box([1., 3., 3.]).apply_translation([.5, 0., 0.])
        obs = occlusion(m, n, t, 4., 4.1)
        self.assertAlmostEqual(obs["winding"], 1.)
        t.apply_translation([-2., 0., 0.])
        with self.assertRaisesRegex(ValueError, "inside"):
            occlusion(m, n, t, 4., 4.1)

    def test_never_accept_new_gap_or_excessive_drift(self):
        for before, after in ((1.9, 2.1), (2., 2.1), (2.5, 5.51)):
            with self.assertRaisesRegex(ValueError, "Insufficient"):
                occlusion(None, None, None, before, after)


if __name__ == "__main__":
    unittest.main()

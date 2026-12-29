"""Synthetic cases for small disconnected pieces and confluence locks."""
import unittest

import numpy as np
import trimesh

from atlas_shoulder import influence


class ShoulderPatchTests(unittest.TestCase):
    def setUp(self):
        body = trimesh.creation.box(extents=[4., 4., 4.])
        island = trimesh.creation.box(extents=[.1, .1, .1])
        island.apply_translation([2.25, 2., 2.])
        self.surface = trimesh.util.concatenate([body, island])
        self.seed = np.flatnonzero(body.vertices[:, 0] > 0)
        self.fixed = np.flatnonzero(body.vertices[:, 0] < 0)

    def test_source_island_follows_patch_without_moving_other_contacts(self):
        w = influence(self.surface, self.seed, self.fixed, 3.)
        np.testing.assert_array_equal(w[self.fixed], 0.)
        np.testing.assert_array_equal(w[self.seed], 1.)
        self.assertTrue(np.all((w[8:] < 1.) & (w[8:] > .95)))

    def test_shared_contact_is_held(self):
        with self.assertRaisesRegex(ValueError, "Shared contact vertex"):
            influence(self.surface, self.seed, np.r_[self.fixed, self.seed[0]], 3.)


if __name__ == "__main__":
    unittest.main()

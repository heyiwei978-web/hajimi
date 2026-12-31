import unittest

import numpy as np
import trimesh

from atlas_regain import Recovery, closest_patch, patch_of, restore, verify_change
from atlas_review import distance


def block(width, center):
    obj = trimesh.creation.box((width, 6., 6.))
    obj.apply_translation((center, 0., 0.))
    return obj


class RecoveryTests(unittest.TestCase):
    def test_selection_is_a_subset_and_cannot_reach_an_arbitrary_bone(self):
        source, bone = block(10., 0.), block(2., 8.)
        point = closest_patch(source, bone)
        self.assertAlmostEqual(point[0], 5.)
        self.assertEqual(distance(source, bone), 2.)
        selected = patch_of(source, point, .7)
        self.assertGreater(selected.volume(), .01)
        self.assertLessEqual(selected.bounding_box()[3], 5.000001)
        self.assertEqual(patch_of(source, np.array([9., 0., 0.]), .7).num_tri(), 0)
        for r in (0, 5., np.nan):
            with self.assertRaises(ValueError):
                patch_of(source, point, r)

    def test_forbid_trimmed_target_and_no_hidden_large_losses(self):
        a, b = block(10., 0.), block(10.5, 0.)
        with self.assertRaisesRegex(ValueError, "Net volume"):
            verify_change(a, b, False)
        with self.assertRaisesRegex(ValueError, "Net volume"):
            verify_change(a, b, True)

    def test_no_gain_when_the_current_distance_is_intact(self):
        scene = {"x": block(4., 0.), "y": block(4., 8.)}
        parts = {"x": {"layer": "muscle"}, "y": {"layer": "bone"}}
        with self.assertRaisesRegex(ValueError, "No measurable loss"):
            restore(Recovery("x", "y", "", (), .5, .001), parts, scene, scene)

    def test_prevent_cross_release_and_reusing_bone_as_neighbor(self):
        invalid = [Recovery("x", "BP3-y", "", (), .5, .001),
                   Recovery("x", "y", "y", (), .5, .001)]
        for spec in invalid:
            with self.assertRaisesRegex(ValueError, "Unapproved"):
                restore(spec, {}, {}, {})


if __name__ == "__main__":
    unittest.main()

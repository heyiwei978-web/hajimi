import unittest

import numpy as np
import trimesh

from atlas_components import pieces, main_surface
from atlas_geometry import mesh


class SignedRegionTests(unittest.TestCase):
    def test_crossing_zero_or_touching_the_margin_does_not_trigger(self):
        box = trimesh.creation.box([8, 8, 8])
        for side in ("left", "right"):
            self.assertFalse(list(pieces(box, side)))
        box.apply_translation([-5, 0, 0])
        self.assertFalse(list(pieces(box, "left")))
        box.apply_translation([-.01, 0, 0])
        info, = pieces(box, "left")
        self.assertEqual(info[:3], (0, 12, 1))
        self.assertTrue(info[7])
        self.assertFalse(list(pieces(box, "right")))

    def test_largest_component_is_chosen_by_area_and_does_not_modify_source(self):
        single = mesh(np.array([[-9., 0., 0.], [-9., 5., 0.], [-9., 0., 5.]]),
                      np.array([[0, 1, 2]]))
        box = trimesh.creation.box().apply_translation([15, 0, 0])
        obj = trimesh.util.concatenate([box, single])
        before = obj.vertices.copy()
        right, = pieces(obj, "right")
        left, = pieces(obj, "left")
        self.assertEqual(right[1], 12)
        self.assertFalse(right[7])
        self.assertEqual(left[1], 1)
        self.assertTrue(left[7])
        self.assertAlmostEqual(main_surface(obj).area, 12.5)
        np.testing.assert_array_equal(obj.vertices, before)


if __name__ == "__main__":
    unittest.main()

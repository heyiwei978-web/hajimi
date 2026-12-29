import unittest
import numpy as np
import trimesh

from atlas_geometry import mesh
from atlas_partial import separate, restore_pieces


class PartialSurfaceTests(unittest.TestCase):
    def setUp(self):
        self.main = trimesh.creation.icosphere(subdivisions=2, radius=2.)
        self.fragment = mesh(np.array([[7., 0., 0.], [7., .1, 0.], [7., 0., .1]]),
                             np.array([[0, 1, 2]]))

    def test_open_fragment_unchanged_when_primary_piece_is_replaced(self):
        original = trimesh.util.concatenate([self.fragment, self.main])
        self.assertFalse(original.is_watertight)
        closed, rest, mask = separate(original)
        self.assertTrue(closed.is_volume)
        self.assertFalse(mask[0])
        self.assertTrue(mask[1:].all())
        np.testing.assert_array_equal(rest.triangles, self.fragment.triangles)
        joined = restore_pieces(closed.apply_scale(.99999), rest)
        np.testing.assert_array_equal(joined.triangles[-1], original.triangles[0])
        self.assertFalse(joined.is_watertight)

    def test_ambiguous_missing_and_open_primary_components_rejected(self):
        second = self.main.copy().apply_translation([10, 0, 0])
        broken = mesh(self.main.vertices, self.main.faces[1:])
        for shape in [self.main, trimesh.util.concatenate([self.main, second]),
                      trimesh.util.concatenate([broken, self.fragment])]:
            with self.assertRaises(ValueError):
                separate(shape)


if __name__ == "__main__":
    unittest.main()

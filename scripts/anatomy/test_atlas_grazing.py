import unittest

import manifold3d as md
import trimesh

from atlas_grazing import Grazing, match_components, shave


class GrazingTests(unittest.TestCase):
    def test_match_by_position_and_reject_missing_or_relocated_fragments(self):
        a = md.Manifold.cube([1., 1., 1.])
        b = a.translate([3., 0., 0.])
        match_components(a + b, b + a)
        with self.assertRaisesRegex(ValueError, "Component mismatch"):
            match_components(a + b, a + b.translate([0., 0., .4]))
        with self.assertRaisesRegex(ValueError, "Component loss"):
            match_components(a + b, a)

    def test_silent_increase_in_allowed_change_is_rejected(self):
        q = trimesh.creation.box()
        data = {"x": q, "y": q}
        parts = {"x": {"layer": "muscle"}, "y": {"layer": "bone"}}
        with self.assertRaisesRegex(ValueError, "Invalid grazing"):
            shave(Grazing("x", ("y",), (4,), .3, .0001), parts, data)
        with self.assertRaisesRegex(ValueError, "Re-measure"):
            shave(Grazing("x", ("y",), (999,), .1, .0001), parts, data)


if __name__ == "__main__":
    unittest.main()

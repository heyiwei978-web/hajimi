import unittest

import numpy as np
import trimesh

from atlas_clearance import Clearance, fit, safeguards, subtract_margin
from atlas_relax import Sheet, intersect, self_count


def block(x=0., dim=(10., 10., 10.)):
    box = trimesh.creation.box(dim)
    box.apply_translation([x, 0., 0.])
    return box


class ClearanceTests(unittest.TestCase):
    def test_float_contact_and_immutable_original(self):
        a, b = block(), block(8., (7., 2., 2.))
        original = a.vertices.copy(), b.vertices.copy()
        self.assertIsNotNone(intersect(Sheet(a), Sheet(b)))
        q = subtract_margin(a, b, .025, .0002)
        self.assertIsNone(intersect(Sheet(q), Sheet(b)))
        self.assertEqual(self_count(q), 0)
        self.assertLess(q.volume, a.volume)
        safeguards(a, a, q)
        for old, kept in zip(original, (a, b)):
            np.testing.assert_array_equal(old, kept.vertices)

    def test_refuse_unbounded_offset_and_nested_sacrifice(self):
        for offset in (0., -.01, .5, np.nan):
            with self.assertRaises(ValueError):
                subtract_margin(block(), block(9.9), offset, .001)
        with self.assertRaises(ValueError):
            subtract_margin(block(dim=(1., 1., 1.)), block(), .02, .0002)

    def test_reject_detached_fragment_even_if_volume_nearly_matches(self):
        a = block()
        other = trimesh.util.concatenate([block(dim=(9.99, 10., 10.)),
                                          block(5.05, (.02, .02, .02))])
        with self.assertRaisesRegex(ValueError, "components"):
            safeguards(a, a, other)

    def test_compact_hull_is_subtractive_and_bounded(self):
        m = {"a": block(), "b": block(5., (1., 2., 2.))}
        parts = {k: {"layer": "muscle"} for k in m}
        n = len(intersect(Sheet(m["a"]), Sheet(m["b"]))[0])
        q = fit(Clearance("a", "b", n, .05, .0002, "overlap"), parts, m, m)
        self.assertIsNone(intersect(Sheet(q), Sheet(m["b"])))
        self.assertEqual(q.euler_number, m["a"].euler_number)
        self.assertLess(q.volume, m["a"].volume)
        with self.assertRaises(ValueError):
            fit(Clearance("a", "b", n, .35, .001, "overlap"), parts, m, m)

    def test_reject_perforation_even_without_component_loss(self):
        from atlas_relax import solid, to_mesh
        a = block()
        hole = block(0., (12., .5, .5))
        drilled = to_mesh(solid(a) - solid(hole))
        with self.assertRaisesRegex(ValueError, "perforation"):
            safeguards(a, a, drilled)

    def test_no_automatic_processing_on_unexpected_release_or_layer(self):
        models = {"a": block(), "b": block(9.9)}
        spec = Clearance("a", "b", 987, .025, .0002)
        parts = {"a": {"layer": "muscle"}, "b": {"layer": "muscle"}}
        with self.assertRaisesRegex(ValueError, "Baseline"):
            fit(spec, parts, models, models)
        parts["b"]["layer"] = "nerve"
        with self.assertRaisesRegex(ValueError, "Unapproved"):
            fit(spec, parts, models, models)


if __name__ == "__main__":
    unittest.main()

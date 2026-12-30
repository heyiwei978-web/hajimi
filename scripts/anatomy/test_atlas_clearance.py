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

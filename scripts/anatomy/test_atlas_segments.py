import unittest

import numpy as np
import trimesh

from atlas_segments import components, digest, measure_edges, pair_measure, parse_obj


class SegmentTests(unittest.TestCase):
    def setUp(self):
        self.data = b"""#
# Compatibility version : 4.3
# File ID : FJ15
# Representation ID : BP200
# Build-up logic : FMA 3.0 is_a
# Concept ID : FMA121
# English name : Source label
#
v 1 2 3
v 2 2 3
v 0 0 0
f 1//1 2//2 3//3
f 1//1 2//2 1//1
"""
        self.spec = dict(id="BP43-FJ15", bytes=len(self.data), sha256=digest(self.data),
                         element="FJ15", fma="FMA121", rep="BP200", en="Source label")

    def test_reference_frame_no_synthetic_mirror_or_bridge(self):
        q, skipped, scheme = parse_obj(self.spec, self.data)
        self.assertEqual(scheme, "FMA 3.0 is_a")
        self.assertEqual(skipped, 1)
        np.testing.assert_allclose(q.triangles[0], [[1., 3., -2.], [2., 3., -2.], [0., 0., 0.]])

    def test_do_not_trust_an_alias_or_changed_binary(self):
        for field, other in (("en", "Alias"), ("element", "FJ16"), ("rep", "BP201"),
                             ("fma", "FMA122"), ("bytes", 1), ("sha256", "f" * 64)):
            with self.subTest(field=field), self.assertRaises(ValueError):
                parse_obj({**self.spec, field: other}, self.data)

    def test_separate_components_and_small_separations(self):
        a = trimesh.creation.box()
        b = a.copy().apply_translation([1.001, 0., 0.])
        self.assertEqual(pair_measure(a, b), (.001, 0))
        split = components(trimesh.util.concatenate([a, b]))
        self.assertEqual(len(split), 2)
        self.assertEqual(sum(len(x.faces) for x in split), 24)
        b.apply_translation([-.04, 0., 0.])
        self.assertGreater(pair_measure(a, b)[1], 0)

    def test_no_inferred_side_and_no_duplicate_edges(self):
        pair = dict(a="one", b="two", review="pending", note="source only")
        info = {"one": dict(mode="primary"), "two": dict(mode="uncertain")}
        with self.assertRaisesRegex(ValueError, "side"):
            measure_edges([pair], info, {})
        info["two"]["mode"] = "primary"
        scene = {k: trimesh.creation.box() for k in info}
        with self.assertRaisesRegex(ValueError, "edge"):
            measure_edges([pair, {**pair, "a": "two", "b": "one"}], info, scene)


if __name__ == "__main__":
    unittest.main()

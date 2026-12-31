import tempfile
import unittest
from pathlib import Path

import trimesh

from atlas_network import census, cohorts


class NetworkTests(unittest.TestCase):
    def test_separate_cohorts_with_explicit_shared_anchors(self):
        models = {k: dict(mode=v) for k, v in [("aa", "primary"), ("bb", "comparison"),
                                                ("cc", "primary"), ("dd", "uncertain")]}
        groups = cohorts(models, [dict(a="bb", b="cc")])
        self.assertEqual(groups, {"primary": ["aa", "cc"], "comparison": ["bb", "cc"]})

    def test_contact_and_containment_are_distinct(self):
        scene = {"a": trimesh.creation.box(extents=[3.] * 3),
                 "b": trimesh.creation.box(extents=[1.] * 3),
                 "c": trimesh.creation.box().apply_translation([1.9, 0., 0.])}
        index = {k: dict(mode="primary", zh=k, layer="bone" if k == "c" else "nerve",
                         objects=[dict(id=k, isolated=False)]) for k in scene}
        with tempfile.TemporaryDirectory() as tmp:
            result = census(index, scene, scene, [], Path(tmp))
            self.assertEqual(result["totals"]["primary"]["管-管"]["separateEnclosures"], 1)
            self.assertEqual(result["totals"]["primary"]["管-管"]["intersecting"], 0)
            self.assertEqual(result["totals"]["primary"]["管-骨"]["intersecting"], 1)
            self.assertEqual(len(result["pairs"]), 2)
            self.assertEqual(result["pairs"][0]["insideB"], [[-.5, -.5, -.5]])
            with self.assertRaisesRegex(ValueError, "Missing expected"):
                census(index, scene, scene, [dict(a="a", b="b", hits=1)], Path(tmp))


if __name__ == "__main__":
    unittest.main()

import tempfile
import unittest
from pathlib import Path

import numpy as np
import trimesh

from atlas_branch_surfaces import export_one, split_element, validate
from atlas_geometry import mesh
from atlas_relax import stored


def model():
    source = dict(element="FJ99", headerVersion="4.0", concept="FMA80", representation="BP9")
    return dict(id="FMA80", en="right test vein", zh="右侧测试", vein=True, layer="vessel",
                side="right", sources=[source], review="pending", representation="BP9")


def fragment():
    m = trimesh.creation.icosphere(subdivisions=1)
    m.vertices = stored(m.vertices + [-3., 0., 0.])
    triangle = mesh(stored(np.array([[-8., 0., 0.], [-8., .01, 0.], [-8.01, .01, 0.]])), [[0, 1, 2]])
    return trimesh.util.concatenate([m, triangle])


class BranchSurfaceTests(unittest.TestCase):
    def test_source_claim_cannot_replace_a_previously_held_element(self):
        item = model()
        parts = {item["id"]: item}
        validate(parts, [])
        prior = dict(id="FMA101", zh="已登记", sources=[dict(element="FJ99", held="pending")])
        with self.assertRaisesRegex(ValueError, "Reused"):
            validate(parts, [prior])
        for patch in ({"review": "approved"}, {"side": "left"}, {"zh": "左侧测试"}, {"vein": "1"},
                      {"layer": "nerve"}, {"id": "BP3-FMA80"}):
            with self.assertRaises(ValueError):
                validate({"FMA80": {**item, **patch}}, [])
        for prop in ({"headerVersion": "4.3"}, {"held": True}, {"concept": "FMA111"}):
            other = {**item, "sources": [{**item["sources"][0], **prop}]}
            with self.assertRaises(ValueError):
                validate({"FMA80": other}, [])

    def test_held_fragments_are_present_and_release_stable_after_round_trip(self):
        item, source = model(), fragment()
        with tempfile.TemporaryDirectory() as root:
            holds = {"FJ99": [1]}
            record, body, nodes = export_one(Path(root), item, {"FJ99": source}, holds, "test")
            self.assertEqual(holds, {})
            self.assertEqual(len(record["objects"]), 2)
            self.assertEqual(len(body.faces), 80)
            self.assertEqual(list(nodes), ["FMA80-FJ99-1", "FMA80-FJ99-2"])
            self.assertTrue(record["objects"][-1]["isolated"])
            self.assertEqual(len(nodes["FMA80-FJ99-2"].faces), 1)
            (Path(root) / record["asset"]).write_bytes(b"incorrect")
            with self.assertRaisesRegex(ValueError, "Conflicting"):
                export_one(Path(root), item, {"FJ99": source}, {"FJ99": [1]}, "test")

    def test_cannot_hide_an_unexpected_or_opposite_fragment(self):
        item, source = model(), fragment()
        for rules in ([], [2], [1, 1], [1, 80]):
            with self.assertRaises(ValueError):
                split_element(item, "FJ99", source, rules)
        source.vertices[-3:, 0] += 16.
        with self.assertRaisesRegex(ValueError, "Opposite"):
            split_element(item, "FJ99", source, [1])


if __name__ == "__main__":
    unittest.main()

import unittest

import trimesh

from atlas_neighbours import common_surfaces, locate


class NeighbourTests(unittest.TestCase):
    def setUp(self):
        self.fragments = {
            "x": trimesh.creation.box().apply_translation([-1., 0., 0.]),
            "y": trimesh.creation.box().apply_translation([1., 0., 0.]),
            "split1": trimesh.creation.box().apply_translation([-.65, .3, 0.]),
            "split2": trimesh.creation.box().apply_translation([.65, .3, 0.]),
            "one": trimesh.creation.box(extents=[1.5, .45, .35])}
        self.models = {k: dict(layer="nerve", mode="primary", objects=[dict(id=j, isolated=False) for j in ids])
                       for k, ids in {"a": ["x"], "b": ["y"], "c": ["split1", "split2"]}.items()}
        self.edges = [dict(a="a", b="b", hits=0, distance=1., points=[[-.5, 0., 0.], [.5, 0., 0.]])]
        self.census = dict(groups={"primary": ["a", "b", "c"]}, pairs=[
            dict(a=k, b="c", cohort="primary", hits=1, category="管-管") for k in ("a", "b")])

    def run_case(self):
        return common_surfaces(self.models, self.fragments, self.edges, self.census)[0]

    def test_disjoint_and_isolated_pieces_do_not_bridge(self):
        self.assertEqual(self.run_case()["candidates"], ["c"])
        self.assertEqual(self.run_case()["shared"], [])
        self.models["c"]["objects"].append(dict(id="one", isolated=True))
        self.assertEqual(self.run_case()["shared"], [])
        self.models["c"]["objects"][-1]["isolated"] = False
        result = self.run_case()["shared"]
        self.assertEqual([r["node"] for r in result], ["one"])
        self.assertEqual([r["node"] for r in result[0]["contacts"]], ["x", "y"])
        self.models["c"]["layer"] = "vein"
        self.assertEqual(self.run_case()["candidates"], [])

    def test_component_and_comparison_must_match(self):
        with self.assertRaisesRegex(ValueError, "ambiguous"):
            locate([0., 0., 0.], self.models["a"], self.fragments)
        self.census["groups"]["primary"].remove("c")
        with self.assertRaisesRegex(ValueError, "outside cohort"):
            self.run_case()


if __name__ == "__main__":
    unittest.main()

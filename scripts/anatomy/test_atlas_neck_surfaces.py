"""Regression checks for the independent hyoid comparison."""
import tempfile
from pathlib import Path
import unittest

import numpy as np
import trimesh

from atlas_geometry import mesh
from atlas_neck_surfaces import split_nodes, validate, write_pack
from atlas_relax import stored


def surface(shift=0):
    shape = trimesh.creation.icosphere(subdivisions=1)
    return mesh(stored(shape.vertices + [shift, 0, 0]), shape.faces)


class StudySurfaces(unittest.TestCase):
    def setUp(self):
        self.part = dict(id="BP3-FMA258850", zh="右中间腱（原名未注明所属肌）", en="right intermediate tendon",
                         element="FMA258850", side="right", layer="tendon", reuse=False, review="pending")
        self.labels = {"FMA258850": "right intermediate tendon"}

    def test_names_are_source_bound_and_neutral(self):
        p = self.part
        validate([p], self.labels, {})
        for delta in (dict(zh="右二腹肌中间腱"), dict(side="left"), dict(en="intermediate tendon"),
                      dict(reuse=True), dict(review="approved"), dict(id="FMA258850")):
            with self.subTest(delta=delta), self.assertRaises(ValueError):
                validate([{**p, **delta}], self.labels, {})
        with self.assertRaises(ValueError):
            validate([p, p], self.labels, {})
        with self.assertRaises(ValueError):
            validate([p], self.labels, {p["id"]: p})
        validate([dict(p, reuse=True)], self.labels, {p["id"]: p})

    def test_require_explicit_review_for_second_large_region(self):
        pair = trimesh.util.concatenate([surface(1), surface(-5)])
        with self.assertRaises(ValueError):
            split_nodes("part", pair)

    def test_single_triangle_remains_addressable_and_byte_checked(self):
        tiny = mesh(stored(np.array([[2, 2, 3], [3, 1, 2], [5, 3, 2]], float)), [[0, 1, 2]])
        pair = trimesh.util.concatenate([tiny, surface()])
        with tempfile.TemporaryDirectory() as temp:
            path = Path(temp)
            info, nodes = write_pack(path, "body", pair)
            self.assertEqual(list(nodes), ["body", "body-piece-2"])
            self.assertEqual([r["isolated"] for r in info["objects"]], [False, True])
            self.assertEqual(sum(r["faces"] for r in info["objects"]), len(pair.faces))
            np.testing.assert_array_equal(nodes["body-piece-2"].vertices, tiny.vertices)
            self.assertEqual(write_pack(path, "body", pair)[0], info)
            bad = Path(temp) / info["asset"]
            bad.write_bytes(b"wrong")
            with self.assertRaises(ValueError):
                write_pack(path, "body", pair)
            self.assertEqual(bad.read_bytes(), b"wrong")

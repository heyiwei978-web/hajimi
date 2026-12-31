import unittest

import numpy as np
import trimesh

from atlas_neck_study import check_group, extra_pairs, series, windows


def box(z):
    return trimesh.creation.box().apply_translation([0., 0., z])


class TendonSeries(unittest.TestCase):
    def setUp(self):
        self.study = dict(subject="t", neighbors=["a", "b"], side="right", release="4.0",
                          controls=[["a", "b"]], review="pending")
        self.catalog = {k: dict(side="right", layer=layer, review="pending") for k, layer in (
            ("t", "tendon"), ("a", "muscle"), ("b", "bone"))}

    def test_reject_mixed_sides_and_editions(self):
        g, catalog = self.study, self.catalog
        check_group(g, catalog)
        for delta in (dict(release="3.0"), dict(review="approved"), dict(neighbors=["a", "a"]),
                      dict(controls=[["a", "t"]]), dict(controls=[["b", "a"]])):
            with self.assertRaises(ValueError):
                check_group({**g, **delta}, catalog)
        catalog["a"]["side"] = "left"
        with self.assertRaises(ValueError):
            check_group(g, catalog)

    def test_direction_slab_uses_the_stored_anterior_axis(self):
        q = box(0)
        slices = windows(q)
        self.assertEqual(list(slices), ["anterior", "posterior"])
        self.assertTrue(np.all(slices["anterior"].triangles_center[:, 2] == .5))
        self.assertTrue(np.all(slices["posterior"].triangles_center[:, 2] == -.5))
        q.vertices[:, 2] = 1.
        with self.assertRaises(ValueError):
            windows(q)

    def test_isolated_piece_cannot_close_a_principal_gap(self):
        models = {"t": box(0), "a": box(3), "b": box(-2)}
        stray = trimesh.creation.icosphere(subdivisions=1, radius=.1).apply_translation([0., 0., 2.5])
        whole = {**models, "t": trimesh.util.concatenate([models["t"], stray])}
        before, behind = series(self.study, self.catalog, models, whole)["rows"]
        self.assertEqual(before["principal"]["distance"], 2.)
        self.assertGreater(before["whole"]["hits"], 0)
        self.assertLess(before["anterior"]["distance"], before["posterior"]["distance"])
        self.assertLess(behind["posterior"]["distance"], behind["anterior"]["distance"])

    def test_only_pairs_involving_a_supplement_are_counted(self):
        models = {"t": box(0), "a": box(3), "b": box(-2), "c": box(3.7).apply_translation([.2, .3, 0])}
        catalog = {**self.catalog, "c": dict(layer="muscle")}
        result = extra_pairs(catalog, models, {"c"})
        self.assertEqual([item["tested"] for item in result["metrics"].values()], [1, 1, 0, 0])
        self.assertEqual(len(result["pairs"]), 1)
        self.assertEqual(result["pairs"][0]["review"], "pending")

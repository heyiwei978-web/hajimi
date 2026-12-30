import unittest
from pathlib import Path
from tempfile import TemporaryDirectory

import numpy as np
import trimesh

from atlas_geometry import mesh
from atlas_relax import stored
from atlas_spine import store_model
from atlas_spine_geometry import surface_parts, describe_fragments
from atlas_spine_fit import fragment_pack, view, validate, unpack
from atlas_spine_pairs import compare_neural, examine, sample, screen_existing, state


class NeuralComparisons(unittest.TestCase):
    def setUp(self):
        solids = [trimesh.creation.box([2., 2., 2.]).apply_translation(p) for p in
                  ([0., 0., 0.], [1.85, .1, .1], [-.2, 0., 0.], [3., .1, .1])]
        self.x, self.y, self.m, self.control = [mesh(stored(s.vertices), s.faces) for s in solids]
        self.index = {k: dict(id=k, mode="primary", layer="nerve" if k == "X" else "bone") for k in ("X", "Y")}
        self.rule = dict(subject="X", targets=["Y"], view="cleaned", review="pending", note="user review",
                         baseline="f"*64, resultSHA256="1"*64)
        self.parents = np.arange(len(self.x.faces))
        self.shapes = dict(X=dict(original=self.x, principal=self.x, cleaned=self.x,
                                  adjusted=self.m), Y=dict(original=self.y))

    def test_wrong_target_state_and_review(self):
        validate(self.rule, self.index)
        for patch in [dict(view="original"), dict(review="approved"), dict(targets=["X"]),
                      dict(targets=["Y", "Y"]), dict(baseline="x"*64), dict(note="")]:
            with self.assertRaises(ValueError):
                validate({**self.rule, **patch}, self.index)
        self.index["Y"]["mode"] = "comparison"
        with self.assertRaises(ValueError):
            validate(self.rule, self.index)

    def test_exact_masks_and_pair_counts(self):
        rows = compare_neural(self.index, {"X": {}, "Y": {}, "Z": {}, "A": {}}, self.rule, ["X", "Z"])
        self.assertEqual(len(rows), 5)
        self.assertIn(("X", "Z"), rows)
        self.assertNotIn(("Z", "X"), rows)
        self.assertIs(state(self.shapes["Y"], "adjusted"), self.y)
        self.assertIs(state(dict(original=self.x, cleaned=self.m), "adjusted"), self.m)
        count, contacts = screen_existing(self.index, self.shapes, {"Y"})
        self.assertEqual((count, len(contacts)), (1, 1))

    def test_matched_planes_only_accept_recomputed_spinal_geometry(self):
        from atlas_spine_profiles import paired_plane
        row = examine("X", "Y", self.shapes, self.index, self.rule, self.parents)
        result = paired_plane(self.x, self.m, self.y, row)
        self.assertEqual(result["bone"], "Y")
        self.assertEqual(result["span"], 12.)
        self.assertLessEqual(max(result["errorMm"]), .00001)
        self.assertAlmostEqual(result["gap"], .05, places=6)
        for patch in [dict(alternative=True), dict(target=False), dict(review="approved")]:
            with self.assertRaises(ValueError):
                paired_plane(self.x, self.m, self.y, dict(row, **patch))
        for label in ("cleaned", "adjusted"):
            altered = {**row["measurements"][label], "distance": .03}
            series = {**row["measurements"], label: altered}
            with self.assertRaisesRegex(ValueError, "measurements"):
                paired_plane(self.x, self.m, self.y, dict(row, measurements=series))

    def test_no_overwrite_of_spinal_sources_or_measured_directories(self):
        from atlas_spine_profiles import build
        with TemporaryDirectory() as d:
            folder = Path(d)
            for path in [folder, folder / "source" / "other", folder / "records" / "sub"]:
                with self.assertRaisesRegex(ValueError, "fresh"):
                    build(folder / "source", folder / "records", path)

    def test_no_volume_claim_for_unrepaired_sources(self):
        row = examine("X", "Y", self.shapes, self.index, self.rule, self.parents)
        data = row["measurements"]
        self.assertTrue(row["target"])
        self.assertIsNone(data["original"]["overlapMm3"])
        self.assertAlmostEqual(data["cleaned"]["overlapMm3"], .15*1.9*1.9, places=5)
        self.assertEqual(data["adjusted"]["overlapMm3"], 0.)
        self.assertAlmostEqual(data["adjusted"]["distance"], .05, places=5)

    def test_forbid_marking_lost_contact_as_unchanged(self):
        with self.assertRaisesRegex(ValueError, "Lost fixed"):
            examine("X", "Y", self.shapes, self.index, dict(self.rule, targets=[]), self.parents)
        self.shapes["X"]["adjusted"] = self.x
        with self.assertRaisesRegex(ValueError, "Incomplete"):
            examine("X", "Y", self.shapes, self.index, self.rule, self.parents)
        self.shapes["X"]["principal"] = self.m
        with self.assertRaisesRegex(ValueError, "classification"):
            examine("X", "Y", self.shapes, self.index, self.rule, self.parents)

    def test_inner_surface_and_shifted_short_clearance_blocked(self):
        with self.assertRaisesRegex(ValueError, "enclosed"):
            sample(self.x, trimesh.creation.box([4., 4., 4.]), True)
        self.shapes["Y"]["original"] = self.control
        with self.assertRaisesRegex(ValueError, "clearance"):
            examine("X", "Y", self.shapes, self.index, dict(self.rule, targets=[]), self.parents)

    def test_opposing_coincident_triangles_keep_geometry_and_a_nonzero_normal(self):
        from convert import encode_glb
        from atlas_spine_fit import sheet_normals
        import io

        vertices = np.array([[0., 0., 0.], [.012, .01, 0.], [0., .01, -.026]])
        sheet = mesh(vertices, [[0, 2, 1], [2, 0, 1]])
        group = {"sheet": sheet, "box": self.x}
        normals = sheet_normals(group)
        self.assertEqual(set(normals), {"sheet"})
        payload = encode_glb(group, normals=normals)
        scene = trimesh.load(io.BytesIO(payload), file_type="glb", process=False)
        obj = scene.geometry[scene.graph["sheet"][1]]
        np.testing.assert_array_equal(obj.faces, sheet.faces)
        np.testing.assert_array_equal(obj.vertices, vertices.astype(np.float32))
        np.testing.assert_allclose(obj.vertex_normals, sheet.face_normals[[0, 0, 0]], atol=1e-7)
        self.assertEqual(encode_glb(group), encode_glb(group, normals={}))
        with self.assertRaises(ValueError):
            encode_glb(group, normals={"sheet": np.zeros((3, 3))})
        with self.assertRaises(ValueError):
            encode_glb(group, normals={"sheet": np.eye(3)[:2]})
        with self.assertRaises(ValueError):
            sheet_normals({"bad": mesh(vertices, [[0, 1, 2], [2, 0, 1]])})

    def test_preserve_all_raw_fragments_as_named_nodes(self):
        small = [trimesh.creation.box([.01]*3).apply_translation([i, 0., 0.]) for i in (3., 5.)]
        parts = [mesh(stored(m.vertices), m.faces) for m in small]
        item = self.index["X"]
        group = trimesh.util.concatenate([self.x, *parts])
        main, pieces = surface_parts(group)
        rows, _ = describe_fragments(pieces, main)
        for r in rows:
            r["owner"] = item["id"]
        data = dict(original=group, fragments=trimesh.util.concatenate(pieces))
        with TemporaryDirectory() as d:
            folder = Path(d)
            (folder / "objects").mkdir()
            meta = fragment_pack(folder, item, data, rows)
            self.assertEqual([r["id"] for r in meta["objects"]], ["X-small-2", "X-small-3"])
            with self.assertRaises(ValueError):
                fragment_pack(folder, item, data, rows[::-1])
            with self.assertRaises(ValueError):
                fragment_pack(folder, item, data, rows[1:])
            with self.assertRaises(FileExistsError):
                fragment_pack(folder, item, data, rows)

    def test_reread_pack_by_representation_and_digest(self):
        item = self.index["X"]
        with TemporaryDirectory() as d:
            folder = Path(d)
            (folder / "objects").mkdir()
            meta, _ = store_model(folder / "objects", self.x, item, "adjusted")
            result = view(folder, meta, item, "adjusted", self.x)
            np.testing.assert_array_equal(result.vertices, self.x.vertices)
            with self.assertRaises(ValueError):
                view(folder, meta, item, "cleaned")
            with self.assertRaises(ValueError):
                view(folder, meta, item, "adjusted", self.m)
            for patch in [dict(asset="../" + meta["asset"]), dict(glbSha256="0"*64), dict(gzipBytes=1),
                          dict(review="approved")]:
                with self.assertRaises(ValueError):
                    unpack(folder, dict(meta, **patch))

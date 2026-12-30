import unittest
from pathlib import Path
from tempfile import TemporaryDirectory

import numpy as np
import trimesh

from atlas_geometry import mesh
from atlas_relax import self_count, stored
from atlas_spine import result_hash, store_model
from atlas_spine_geometry import canonical, describe_fragments, deviations, repair, surface_parts


class NeuralGeometry(unittest.TestCase):
    def setUp(self):
        box = trimesh.creation.box([2., 2., 2.])
        self.box = mesh(stored(box.vertices), box.faces)
        self.b = self.box.copy().apply_translation([2., 2., 2.])

    def test_canonical_retains_distinct_vertex_stars_and_winding(self):
        # A coincident pair at the corner is still two distinct topological vertices.
        b = self.b.copy().apply_translation([2.*self.box.vertices.max()-2.]*3)
        a = canonical(trimesh.util.concatenate([self.box, b]))
        shuffled = trimesh.util.concatenate([b, self.box])
        q = canonical(mesh(shuffled.vertices, np.roll(shuffled.faces[::-1], 1, axis=1)))
        self.assertEqual(result_hash(a), result_hash(q))
        self.assertNotEqual(result_hash(a), result_hash(canonical(mesh(a.vertices, a.faces[:, ::-1]))))
        self.assertEqual(len(a.vertices) - len(np.unique(a.vertices, axis=0)), 1)
        self.assertEqual(len(a.faces), 24)
        with self.assertRaisesRegex(ValueError, "Ambiguous"):
            canonical(trimesh.util.concatenate([self.box, self.box]))

    def test_never_discard_comparable_components(self):
        with self.assertRaisesRegex(ValueError, "secondary"):
            surface_parts(trimesh.util.concatenate([self.box, self.b]))

    def test_description_uses_all_remaining_fragments(self):
        others = [trimesh.creation.box([.01]*3).apply_translation([i, 0., 0.]) for i in (3., 4.)]
        whole = trimesh.util.concatenate([self.box] + others)
        main, small = surface_parts(whole)
        rows, stats = describe_fragments(small, main)
        self.assertEqual(len(rows), 2)
        self.assertEqual(stats["faces"] + len(main.faces), len(whole.faces))
        self.assertEqual([r["component"] for r in rows], [2, 3])
        self.assertGreater(stats["deviation"]["maximum"], 3.)
        self.assertEqual(describe_fragments([], main), ([], None))

    def test_check_deviations_both_ways(self):
        a = deviations(self.box, self.box)
        self.assertLess(a["maximum"], 1.e-8)
        self.assertEqual(a["count"], 8+12+18)
        self.assertAlmostEqual(deviations(self.box, self.b)["maximum"], np.sqrt(12), places=6)

    def test_reject_clean_or_excessive_repairs(self):
        self.assertEqual(self_count(self.box), 0)
        with self.assertRaises(ValueError):
            repair(self.box, .001)
        crossed = trimesh.util.concatenate([self.box, self.box.copy().apply_translation([.8, .3, 1.])])
        self.assertGreater(self_count(crossed), 0)
        with self.assertRaises(ValueError):
            repair(crossed, .005)
        with self.assertRaisesRegex(ValueError, "connected"):
            repair(crossed, 0.)

    def test_stored_mesh_and_prohibit_overwrite(self):
        item = dict(id="BP43-TEST", layer="nerve")
        with TemporaryDirectory() as d:
            folder = Path(d)
            meta, loaded = store_model(folder, self.box, item, "original")
            self.assertEqual(meta["node"], item["id"])
            self.assertEqual(result_hash(self.box), result_hash(loaded))
            self.assertTrue((folder / meta["asset"]).exists())
            with self.assertRaises(FileExistsError):
                store_model(folder, self.box, item, "original")

import unittest
from dataclasses import replace

import numpy as np
import trimesh

from atlas_geometry import mesh
from atlas_refined import Refined, displacement, graded, project, refine, setup, split
from atlas_relax import Sheet, intersect, stored
from atlas_review import edge_gap
from atlas_vascular_fit import neighbours


def sphere(x):
    m = trimesh.creation.icosphere(subdivisions=2, radius=3.)
    m.vertices = stored(m.vertices + [x, 0., 0.])
    return m


class RefinedTests(unittest.TestCase):
    def setUp(self):
        self.parts = {"a": {"layer": "vessel", "vein": False},
                      "b": {"layer": "vessel", "vein": True}, "c": {"layer": "bone"}}
        self.a, self.b = sphere(0.), sphere(5.97)
        self.scene = {"a": self.a, "b": self.b, "c": sphere(-5.2)}
        n = len(intersect(Sheet(self.a), Sheet(self.b))[0])
        self.task = Refined("a", "b", n, 1.55, .32, 1.5, .45, .066, fixed_original=False)

    def test_every_transition_including_two_split_edges_keeps_face_provenance(self):
        body = trimesh.creation.icosphere(subdivisions=0, radius=1.)
        adjacent = body.face_adjacency
        around = adjacent[(adjacent == 0).any(1)]
        neighbours_of_first = around[around != 0]
        for mask in range(8):
            selected = [i for k, i in enumerate(neighbours_of_first) if mask & (1 << k)]
            v, f, parent = split(body.vertices, body.faces, np.arange(len(body.faces)), selected)
            result = mesh(v, f)
            self.assertEqual(int((parent == 0).sum()), 1 + len(selected))
            self.assertTrue(result.is_volume)
            self.assertAlmostEqual(result.volume, body.volume)
            np.testing.assert_allclose(result.face_normals, body.face_normals[parent], atol=1.e-8)
            np.testing.assert_allclose(np.bincount(parent, result.area_faces), body.area_faces)

    def test_maximum_displacement_includes_new_vertices(self):
        base, _ = graded(self.a, np.array([3., 0., 0.]), 1.5, .42)
        vertices = base.vertices.copy()
        vertices[-1] += np.array([.4, 0., 0.])
        with self.assertRaises(ValueError):
            displacement(self.task, self.a, base, mesh(vertices, base.faces))
        with self.assertRaisesRegex(ValueError, "Unsafe"):
            displacement(self.task, self.a, base, self.a)

    def test_retreated_surface_preserves_other_contacts_and_source(self):
        old = self.a.vertices.copy()
        q, details = refine(self.task, self.parts, self.scene, self.scene)
        np.testing.assert_array_equal(self.a.vertices, old)
        self.assertIsNone(intersect(Sheet(q), Sheet(self.b)))
        self.assertGreaterEqual(edge_gap(q, self.b), .01)
        base, ids, _, _ = setup(self.task, self.a, self.b)
        self.assertGreater(len(q.faces), len(self.a.faces))
        self.assertGreater(details["lockedVertices"], 0)
        self.assertEqual(project(neighbours("a", "b", q, self.scene), ids),
                         neighbours("a", "b", self.a, self.scene))
        changes = displacement(self.task, self.a, base, q)
        self.assertGreater(changes["insertedVertices"], 0)
        self.assertLessEqual(changes["routeShiftMm"], .0662)
        with self.assertRaisesRegex(ValueError, "Unsafe"):
            displacement(replace(self.task, fixed_original=True), self.a, base, q)

    def test_limited_travel_is_separate_after_float_storage(self):
        q, info = refine(replace(self.task, slope=.4), self.parts, self.scene, self.scene)
        self.assertLess(max(abs(x - 1.) for x in info["stretch"]), .17)
        self.assertGreater(edge_gap(q, self.b), .01)
        self.assertIsNone(intersect(Sheet(q), Sheet(self.b)))
        np.testing.assert_array_equal(q.vertices, stored(q.vertices))

    def test_do_not_edit_a_second_fragment_in_the_same_label(self):
        other = trimesh.util.concatenate([self.a, sphere(50.)])
        with self.assertRaisesRegex(ValueError, "Invalid"):
            setup(self.task, other, self.b)

    def test_reject_unverified_adjustments(self):
        for change in ({"triangles": 0}, {"step": .2}, {"margin": np.nan},
                       {"step": .001}, {"protect": "c"}, {"protect": "b"}, {"gap": .1},
                       {"precision": .05}, {"obstacle": "BP3-c"}, {"plateau": 2.},
                       {"fixed_original": True}):
            with self.subTest(change=change), self.assertRaises(ValueError):
                refine(replace(self.task, **change), self.parts, self.scene, self.scene)
        with self.assertRaisesRegex(ValueError, "stack"):
            refine(self.task, self.parts, {"a": sphere(.1)}, self.scene)
        self.parts["b"]["vein"] = False
        with self.assertRaisesRegex(ValueError, "artery and vein"):
            refine(self.task, self.parts, self.scene, self.scene)


if __name__ == "__main__":
    unittest.main()

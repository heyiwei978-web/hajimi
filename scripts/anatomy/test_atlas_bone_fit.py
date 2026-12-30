from dataclasses import replace
import unittest

import numpy as np
import trimesh

from atlas_bone_fit import Course, assess, compact_weight, fit, guide_proof, stretches, tips, validate
from atlas_geometry import mesh


def vessel():
    return trimesh.creation.icosphere(2, radius=8.)


class VesselBoneFit(unittest.TestCase):
    def test_contact_plan_is_same_release_and_single_layer(self):
        p = dict(v=dict(layer="vessel"), b=dict(layer="bone"), m=dict(layer="muscle"))
        p["BP3-v"] = p["v"]
        r = Course("v", "b", 1, "graph", 4., 2, .12, .1)
        validate(r, p)
        for change in [dict(direction=True), dict(step=1.51), dict(step=-1), dict(hits=0),
                       dict(subject="BP3-v"), dict(bone="m"), dict(radius=31.), dict(slope=.19)]:
            with self.assertRaises(ValueError):
                validate(replace(r, **change), p)

    def test_cannot_move_an_already_shifted_vessel(self):
        a, b = vessel(), vessel()
        p = dict(v=dict(layer="vessel"), b=dict(layer="bone"))
        r = Course("v", "b", 1, "graph", 4., 2, .12, .1)
        prior = mesh(a.vertices + [.01, 0., 0.], a.faces)
        with self.assertRaisesRegex(ValueError, "cumulative"):
            fit(r, p, {"v": prior}, {"v": a, "b": b}, lambda _: True)

    def test_long_thin_triangle_has_large_strain_with_small_edge_changes(self):
        face = np.array([[0, 1, 2]])
        a = mesh([[0, 0, 0], [1, 0, 0], [.5, .001, 0]], face)
        b = mesh([[0, 0, 0], [1, 0, 0], [.5, .0005, 0]], face)
        self.assertLess(np.abs(a.edges_unique_length-b.edges_unique_length).max(), .00001)
        np.testing.assert_allclose(stretches(a, b), [.5, 1.])
        np.testing.assert_allclose(stretches(a, mesh(a.vertices+[2, 1, 0], face)), [1., 1.])

    def test_disconnected_patches_and_locked_sites_cannot_move(self):
        a, b = vessel(), vessel().apply_translation([0., 0., .001])
        model = trimesh.util.concatenate([a, b])
        n = len(a.vertices)
        fixed = tips(model)
        self.assertGreaterEqual((fixed < n).sum(), 2)
        self.assertGreaterEqual((fixed >= n).sum(), 2)
        seed = np.setdiff1d(np.arange(n), fixed)[:1]
        field = compact_weight(model, seed, fixed, 30.)
        self.assertEqual(field[seed[0]], 1.)
        self.assertFalse(field[n:].any())
        self.assertFalse(field[fixed].any())
        with self.assertRaises(ValueError):
            compact_weight(model, fixed[:1], fixed, 30.)

    def test_guide_may_include_separate_closed_solids_crossing_each_other(self):
        a = trimesh.creation.box()
        b = trimesh.creation.box().apply_translation([2., 0., 0.])
        c = trimesh.creation.box().apply_translation([2.2, .2, .1])
        guide = trimesh.util.concatenate([b, c])
        q = mesh(a.vertices + [0, .2, 0], a.faces)
        proof = guide_proof(a, q, guide)
        self.assertGreater(proof["sourceIntersections"], 0)
        self.assertEqual(len(proof["parts"]), 2)
        self.assertAlmostEqual(min(r["lowerBound"] for r in proof["parts"]), .8, places=5)
        with self.assertRaisesRegex(ValueError, "component"):
            guide_proof(a, q, mesh(guide.vertices, guide.faces[:-1]))

    def test_equal_endpoint_distances_alone_cannot_pass_sweep(self):
        a = trimesh.creation.box()
        b = trimesh.creation.box().apply_translation([1.5, 0, 0])
        other_side = mesh(a.vertices+[3., 0, 0], a.faces)
        with self.assertRaisesRegex(ValueError, "sweep"):
            guide_proof(a, other_side, b)
        with self.assertRaisesRegex(ValueError, "gap changed"):
            guide_proof(a, mesh(a.vertices+[.01, 0, 0], a.faces), b)

    def test_postcondition_protects_positions_and_excludes_enclosure(self):
        a, b = vessel(), trimesh.creation.icosphere(2, radius=15.)
        with self.assertRaisesRegex(ValueError, "clear of bone"):
            assess(a, b, a, [0])
        moved = mesh(a.vertices + [.01, 0., 0.], a.faces)
        with self.assertRaisesRegex(ValueError, "protected"):
            assess(a, b, moved, [0])

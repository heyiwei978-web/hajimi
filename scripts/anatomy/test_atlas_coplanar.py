"""A residual contact must never be recorded as a separated pair."""
from dataclasses import replace
from unittest import TestCase

import numpy as np
import trimesh

from atlas_component_cut import source_measure
from atlas_coplanar import Retreat, controls, displacement, lock_bone, retreat
from atlas_geometry import mesh
from atlas_recheck import corrections
from atlas_relax import Sheet, stored
from atlas_tubes import contacts


def ball(center, radius=3.):
    m = trimesh.creation.icosphere(subdivisions=2, radius=radius)
    return mesh(stored(m.vertices + np.array(center)), m.faces)


class TestRetreat(TestCase):
    def setUp(self):
        self.a = ball((0., 0., 0.))
        self.b = ball((.13, .015, .008))
        self.models = dict(a=self.a, b=self.b)
        self.parts = {k: dict(layer="muscle") for k in self.models}
        n = len(contacts(Sheet(self.a), Sheet(self.b)))
        self.rule = Retreat("a", "b", n, (), .13, .65, .01)

    def test_decrease_is_partial(self):
        orig = self.a.vertices.copy()
        q, result = retreat(self.rule, self.parts, self.models, self.models)
        self.assertTrue(result["residual"])
        self.assertEqual(corrections([self.rule]), {})
        self.assertGreater(result["contacts"][1], 0)
        self.assertLess(result["contacts"][1], self.rule.expected)
        self.assertLess(result["estimateMm3"][1], result["estimateMm3"][0])
        self.assertTrue(np.array_equal(orig, self.a.vertices))
        self.assertTrue(np.array_equal(q.faces, self.a.faces))
        self.assertTrue(np.array_equal(q.vertices, stored(q.vertices)))

    def test_reject_changed_inputs(self):
        for rule in (replace(self.rule, expected=2), replace(self.rule, step=.11),
                     replace(self.rule, width=0.), replace(self.rule, peer="a"),
                     replace(self.rule, probes=("b",))):
            with self.assertRaises(ValueError):
                retreat(rule, self.parts, self.models, self.models)
        for layer in ("vessel", "nerve", "bone", "skin"):
            with self.assertRaises(ValueError):
                retreat(self.rule, {**self.parts, "b": dict(layer=layer)}, self.models, self.models)

    def test_lock_close_bone_even_when_disjoint(self):
        fixed = np.zeros(len(self.a.vertices), dtype=bool)
        other = ball((6.1, 0., 0.))
        self.assertFalse(contacts(Sheet(self.a), Sheet(other)))
        lock_bone(self.a, other, fixed)
        self.assertTrue(fixed[np.argmax(self.a.vertices[:, 0])])
        self.assertFalse(fixed[np.argmin(self.a.vertices[:, 0])])
        moves = displacement(self.a, self.b, self.rule, fixed)
        self.assertFalse(moves[fixed].any())
        self.assertTrue(moves[~fixed].any())

    def test_tube_faces_frozen_and_must_be_probed(self):
        scene = {**self.models, "x": ball((3., 0., 0.), .5)}
        parts = {**self.parts, "x": dict(layer="nerve")}
        _, before, fixed = controls(self.rule, parts, scene, self.a, Sheet(self.a))
        self.assertTrue(before["x"])
        for i, _ in before["x"]:
            self.assertTrue(fixed[self.a.faces[i]].all())
        with self.assertRaisesRegex(ValueError, "Incomplete"):
            retreat(self.rule, parts, scene, scene)

    def test_volume_estimate_leaves_small_opening_untouched(self):
        box = trimesh.creation.box([.1, .1, .1])
        index = np.flatnonzero(box.face_normals[:, 2] == 1)[0]
        m = mesh(box.vertices, np.delete(box.faces, index, axis=0))
        self.assertFalse(m.is_watertight)
        report = source_measure(m)
        self.assertEqual(report["loops"], 1)
        self.assertAlmostEqual(report["estimateMm3"], box.volume)
        self.assertFalse(m.is_watertight)
        self.assertEqual(len(m.faces), len(box.faces)-1)
        with self.assertRaises(ValueError):
            source_measure(mesh(10*m.vertices, m.faces))

    def test_reject_unverified_open_boundary(self):
        box = trimesh.creation.box([.1, .1, .1])
        missing = box.face_normals[:, 2] == 1
        with self.assertRaises(ValueError):
            source_measure(mesh(box.vertices, box.faces[~missing]))
        with self.assertRaises(ValueError):
            source_measure(mesh(box.vertices, np.delete(box.faces, 0, axis=0)))

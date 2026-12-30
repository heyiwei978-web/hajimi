"""Volume checks exercise the optimizer independently of any patient geometry."""
from dataclasses import replace
import unittest

import numpy as np
import trimesh

from atlas_bone_fit import Course, validate
from atlas_geometry import mesh
from atlas_vessel_balance import coefficients, redistribute


def setup():
    a = trimesh.creation.cylinder(2., 9., sections=24)
    d = np.array([1., 0., 0.])
    ids = np.flatnonzero(a.vertices[:, 0] < -1.99)
    fixed = np.flatnonzero(np.abs(a.vertices[:, 0]) < .01)
    step = np.zeros(len(a.vertices))
    step[ids] = .04
    rule = Course("v", "b", 1, "compact", 5., 1, .04, .14, recover=1.)
    return a, d, step, fixed, ids, np.zeros(len(step)), rule


class VesselBalance(unittest.TestCase):
    def test_coefficients_include_both_sides_of_asymmetric_faces(self):
        a = trimesh.creation.box(extents=[2., 3., 5.])
        a.apply_transform(trimesh.transformations.rotation_matrix(.812, [2., -1., .3]))
        a.apply_translation([100., 22., 1300.])
        d = np.array([.36, .48, .8])
        step = np.linspace(.003, .052, len(a.vertices))**.7
        flux = coefficients(a, d, np.arange(len(a.faces)), a.faces, len(step))
        self.assertAlmostEqual(float(flux.sum()), 0., places=9)
        q = mesh(a.vertices + step[:, None]*d, a.faces)
        self.assertAlmostEqual(float(step @ flux), q.volume-a.volume, places=9)

    def test_support_only_contains_incident_faces(self):
        a, d, step, _, seed, _, _ = setup()
        faces = np.flatnonzero(np.isin(a.faces, seed).any(1))
        ids, inv = np.unique(a.faces[faces], return_inverse=True)
        flux = coefficients(a, d, faces, inv.reshape(-1, 3), len(ids))
        self.assertLess(len(ids), len(a.vertices))
        q = mesh(a.vertices+step[:, None]*d, a.faces)
        self.assertAlmostEqual(float(flux @ step[ids]), q.volume-a.volume, places=9)

    def test_tube_keeps_both_fixed_sites_and_requested_motion(self):
        a, d, step, fixed, seed, dist, rule = setup()
        for ratio in [.6, 1.]:
            out, proof = redistribute(a, d, step, fixed, seed, dist, replace(rule, recover=ratio))
            np.testing.assert_equal(out[fixed], 0.)
            np.testing.assert_equal(out[seed], step[seed])
            self.assertLess(proof["initialChangeMm3"], 0.)
            self.assertGreaterEqual(proof["solvedChangeMm3"], proof["initialChangeMm3"]*(1.-ratio)-1.e-7)
            self.assertAlmostEqual(mesh(a.vertices+out[:, None]*d, a.faces).volume-a.volume,
                                   proof["solvedChangeMm3"], places=7)

    def test_no_compensation_outside_radius(self):
        a, d, step, fixed, seed, dist, rule = setup()
        dist[a.vertices[:, 0] > 0.] = rule.radius
        with self.assertRaisesRegex(ValueError, "No bounded"):
            redistribute(a, d, step, fixed, seed, dist, rule)
        redistribute(a, d, step, fixed, seed, dist, replace(rule, padding=1.))

    def test_reject_inverted_direction_or_motion_at_locks(self):
        a, d, step, fixed, seed, dist, rule = setup()
        for vector in [-d, 1.5*d]:
            with self.assertRaises(ValueError):
                redistribute(a, vector, step, fixed, seed, dist, rule)
        with self.assertRaisesRegex(ValueError, "Expected fixed"):
            redistribute(a, d, step, fixed, seed, dist, replace(rule, guard_band=True))
        with self.assertRaises(ValueError):
            redistribute(a, d, step, seed, seed, dist, rule)

    def test_invalid_requests(self):
        rule = setup()[-1]
        parts = dict(v=dict(layer="vessel"), b=dict(layer="bone"))
        for change in [dict(recover=-.1), dict(recover=1.01), dict(recover=float("nan")),
                       dict(guard_band=True), dict(guard_band=1), dict(padding=6.5), dict(recover=0., padding=1.)]:
            with self.assertRaises(ValueError):
                validate(replace(rule, **change), parts)

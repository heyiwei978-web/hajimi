import unittest

import numpy as np
import trimesh

from atlas_geometry import mesh
from atlas_relax import stored
from atlas_spine_geometry import deviations, geometry
from atlas_section_shift import split_at, layers, displacement, verify_shift, sections


class SectionShift(unittest.TestCase):
    def setUp(self):
        x = trimesh.creation.box([3., 12., 4.])
        self.raw = mesh(stored(x.vertices), x.faces)
        self.heights = [-4., -1., 1., 4.]
        self.steps = [0., .5, .45, 0.]

    def test_exact_subdivision_with_parent_faces(self):
        p, ix = split_at(self.raw, 0., np.arange(len(self.raw.faces)))
        self.assertAlmostEqual(self.raw.volume, p.volume, places=10)
        self.assertTrue(p.is_volume)
        self.assertEqual(len(p.vertices), 16)
        self.assertEqual(len(ix), len(p.faces))
        area = np.bincount(ix, weights=p.area_faces)
        np.testing.assert_allclose(area, self.raw.area_faces)
        y = p.triangles[:, :, 1]
        self.assertFalse(np.any((y.min(1) < 0.) & (y.max(1) > 0.)))
        self.assertEqual(deviations(p, self.raw)["maximum"], 0.)

    def test_local_and_reversible(self):
        p, ix, heights, steps = layers(self.raw, self.heights, self.steps)
        d = displacement(p, heights, steps)
        m = mesh(stored(p.vertices+d), p.faces)
        self.assertEqual(geometry(m)["selfIntersections"], 0)
        np.testing.assert_array_equal(self.raw.vertices, m.vertices[:len(self.raw.vertices)])
        self.assertLess(np.max(np.abs(m.vertices-displacement(m, heights, steps)-p.vertices)), .00001)
        expected = verify_shift(self.raw, p, m, ix, heights, steps)
        self.assertEqual(expected["maximumMm"], .5)
        self.assertGreater(expected["moved"], 0)
        self.assertEqual(expected["oldVerticesMoved"], 0)
        rows = sections(self.raw, m, heights, steps)
        self.assertGreaterEqual(len(rows), 32)
        self.assertTrue(all(x["differenceMm2"] < .00001 for x in rows))

    def test_reject_empty_ambiguous_or_excessive_support(self):
        for heights, steps in [([], []), (self.heights, [0.]*4), ([1., 0., 4.], [0., .5, 0.]),
                               ([0., 0., 0.], [0., .5, 0.]), ([-7., 0., 4.], [0., .5, 0.]),
                               ([-4., 0., 6.], [0., .5, 0.]), ([-4., 0., 4.], [0., 4.5, 0.]),
                               (self.heights, [0., 2., .2, 0.]), (self.heights, [0., np.nan, .4, 0.]),
                               (self.heights, [0., .2, .4, .01]), (self.heights, [0., .2, .4])]:
            with self.subTest(heights=heights, steps=steps), self.assertRaises(ValueError):
                layers(self.raw, heights, steps)

    def test_verify_geometry_and_parent_map_after_serialization(self):
        p, ix, heights, steps = layers(self.raw, self.heights, self.steps)
        m = mesh(stored(p.vertices+displacement(p, heights, steps)), p.faces)
        with self.assertRaises(ValueError):
            verify_shift(self.raw, p, m, np.roll(ix, 1), heights, steps)
        m.vertices[1, 0] += .02
        with self.assertRaises(ValueError):
            verify_shift(self.raw, p, m, ix, heights, steps)

    def test_slice_does_not_accept_spatially_shifted_match_by_area(self):
        p, _, h, t = layers(self.raw, self.heights, self.steps)
        m = mesh(stored(p.vertices+displacement(p, h, t)), p.faces)
        m.vertices[:, 0] += .001
        with self.assertRaisesRegex(ValueError, "section"):
            sections(self.raw, m, h, t)

    def test_invalid_sections_rejected(self):
        p, _, h, t = layers(self.raw, self.heights, self.steps)
        invalid = p.copy()
        invalid.invert()
        with self.assertRaises(ValueError):
            sections(self.raw, invalid, h, t)

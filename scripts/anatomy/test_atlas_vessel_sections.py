import unittest

import numpy as np
import trimesh

from atlas_geometry import mesh
from atlas_vessel_sections import check_sections, loop_edges, sample


class MaterialLoops(unittest.TestCase):
    def test_uniform_contraction_uses_squared_length_ratio(self):
        a = trimesh.creation.box(extents=[2., 3., 4.])
        b = mesh(a.vertices*.9, a.faces)
        rows = sample(a, b, [0, 1, 0])
        self.assertEqual(len(rows), 15)
        for r in rows:
            self.assertAlmostEqual(r["beforeMm2"], 8.)
            self.assertAlmostEqual(r["ratio"], .81)
        self.assertEqual(set(check_sections(a, b)), {"whole", "patch"})
        with self.assertRaisesRegex(ValueError, "Section deformation"):
            check_sections(a, mesh(a.vertices*.8, a.faces))

    def test_translation_and_rotation_do_not_shrink_loops(self):
        a = trimesh.creation.box()
        q = mesh(a.vertices[:, [2, 0, 1]] + [12., 4., 2.], a.faces)
        for r in sample(a, q, [0, 0, 1]):
            self.assertAlmostEqual(r["ratio"], 1.)

    def test_simultaneous_tubes_are_not_averaged(self):
        a = trimesh.creation.box()
        b = trimesh.creation.box().apply_translation([5., 0., 0.])
        m = trimesh.util.concatenate([a, b])
        q = mesh(np.vstack([a.vertices*.9, b.vertices]), m.faces)
        self.assertEqual(len(list(loop_edges(m, m.vertices[:, 1], 0.))), 2)
        rows = sample(m, q, [0, 1, 0])
        self.assertEqual(len(rows), 12)
        for r in rows:
            self.assertAlmostEqual(r["ratio"], .81)

    def test_unmatched_or_open_surface_and_ambiguous_plane(self):
        m = trimesh.creation.box()
        with self.assertRaises(ValueError):
            sample(m, mesh(m.vertices, m.faces[:-1]), [0, 1, 0])
        with self.assertRaises(ValueError):
            list(loop_edges(m, m.vertices[:, 1], .5))
        with self.assertRaises(ValueError):
            sample(m, m, [0, 1, 0])

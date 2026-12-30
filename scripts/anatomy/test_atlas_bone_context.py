import unittest

import numpy as np
import trimesh

from atlas_bone_context import detail, inside, measure, survey, valid
from atlas_geometry import mesh
from atlas_relax import Sheet, intersect


def box(x):
    m = trimesh.creation.box(extents=[1., 1., 1.])
    return mesh(m.vertices + [x, 0., 0.], m.faces)


class BoneSurvey(unittest.TestCase):
    def test_no_volume_for_open_surface(self):
        a = box(0)
        b = mesh(a.vertices, a.faces[:-1])
        self.assertTrue(valid(a))
        self.assertFalse(valid(b))
        self.assertIsNone(measure(a, b, False)["overlapMm3"])

    def test_vertex_samples_do_not_substitute_for_solid_overlap(self):
        a = box(0)
        b = trimesh.creation.box(extents=[.25, 2., 2.])
        h = intersect(Sheet(a), Sheet(b))
        r = detail(a, b, h, np.array([], dtype=int), True)
        self.assertEqual(r["inside"], 0)
        self.assertEqual((r["overlapMm3"], r["percent"], r["overlapParts"]), (.25, 25., 1))

    def test_protected_vertices_and_old_separations(self):
        tube, other = box(0), box(.25)
        data = {"k": tube, "b": other, "j": box(10), "u": box(.30),
                "n": box(10.5)}
        parts = {k: dict(layer=layer) for k, layer in zip(data, ["vessel", "bone", "bone", "muscle", "nerve"])}
        h = intersect(Sheet(tube), Sheet(other))
        legacy = [["k", "A", "b", "B", 2, len(h[0])], ["k", "A", "j", "J", 10, 0]]
        main = {k: m for k, m in data.items() if k != "n"}
        r = survey(parts, main, main, data, legacy)
        self.assertEqual((r["tested"], r["mainTubes"], r["tubes"]), (4, 1, 2))
        first, second = r["contacts"]
        self.assertGreater(first["blocked"], 0)
        self.assertTrue(second["supplemental"])
        self.assertEqual(r["sourceOnly"][0]["b"], "j")
        with self.assertRaises(ValueError):
            survey(parts, main, main, data, legacy[1:])
        with self.assertRaises(ValueError):
            survey(parts, main, main, data, legacy + legacy)

    def test_depth_respects_fixed_vertices(self):
        a, b = box(0), box(.4)
        b.vertices[:, 1:] *= 2.
        h = intersect(Sheet(a), Sheet(b))
        ids, values = inside(a, b)
        self.assertEqual(len(ids), 4)
        np.testing.assert_allclose(values, .4)
        r = detail(a, b, h, ids, True)
        self.assertEqual((r["insideFixed"], r["lockedDepth"], r["freeDepth"]), (4, .4, 0.))

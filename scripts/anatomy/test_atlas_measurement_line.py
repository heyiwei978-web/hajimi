import unittest

import numpy as np
import trimesh

from atlas_measurement_line import obstacles, passages, span, transverse


class MeasurementLineTests(unittest.TestCase):
    def test_one_edge_is_one_hit_and_extended_ray_is_excluded(self):
        box = trimesh.creation.box()
        points = [[-2., 0., 0.], [2., 0., 0.]]
        self.assertEqual(transverse(points, box), ([1.5, 2.5], 0))
        self.assertIsNone(passages([[-2., 0., 0.], [-.55, 0., 0.]], box, lambda: True))
        self.assertIsNone(passages([[-2., 0., 0.], [-.5, 0., 0.]], box, lambda: True))

    def test_direction_and_origin_inside(self):
        box = trimesh.creation.box()
        a, b = [.25, .1, 0.], [2., .1, 0.]
        self.assertEqual(passages([a, b], box, lambda: True)["intervals"], [[0., .25]])
        self.assertEqual(passages([b, a], box, lambda: True)["intervals"], [[1.5, 1.75]])
        inside = passages([[0., .1, 0.], a], box, lambda: True)
        self.assertEqual((inside["cuts"], inside["intervals"]), ([], [[0., .25]]))

    def test_multiple_passes_in_one_object(self):
        a = trimesh.creation.box()
        b = a.copy().apply_translation([2., 0., 0.])
        both = trimesh.util.concatenate([a, b])
        r = passages([[-2., .1, .1], [3., .1, .1]], both, lambda: True)
        self.assertEqual(r["intervals"], [[1.5, 2.5], [3.5, 4.5]])

    def test_open_sheets_only_prove_intersections(self):
        body = trimesh.creation.box()
        body.update_faces(body.face_normals[:, 0] > .5)
        segment = [[-2., .1, .1], [3., .1, .1]]
        r = obstacles("a", "b", segment, {"a": body, "b": body, "x": body}, {})
        self.assertEqual(len(r), 1)
        self.assertEqual((r[0]["cuts"], r[0]["intervals"], r[0]["solid"]), ([2.5], [], False))

    def test_coplanar_contact_not_counted_as_passage(self):
        r = passages([[-1., .5, 0.], [1., .5, 0.]], trimesh.creation.box(), lambda: True)
        self.assertGreater(r["coplanarCandidates"], 0)
        self.assertEqual(r["intervals"], [])
        self.assertFalse(r["solid"])

    def test_invalid_inputs(self):
        for bad in [[], [[0.]*3]*2, [[0.]*3, [np.nan]*3], [[1., 2.]]]:
            with self.assertRaises(ValueError):
                span(bad)

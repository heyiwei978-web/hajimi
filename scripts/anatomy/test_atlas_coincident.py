import unittest

import numpy as np
import trimesh

from atlas_coincident import collapse, flat_mask
from atlas_geometry import mesh


def split_edge():
    original = trimesh.creation.icosphere(subdivisions=1)
    x, y = original.faces[0, :2]
    faces = []
    duplicate = len(original.vertices)
    for face in original.faces:
        if {x, y} <= set(face):
            i = next(i for i in range(3) if {face[i], face[(i+1) % 3]} == {x, y})
            a, b, c = np.roll(face, -i)
            faces.extend(([a, duplicate, c], [duplicate, b, c]))
        else:
            faces.append(face)
    return mesh(np.vstack((original.vertices, original.vertices[x])), faces)


class CoincidentTests(unittest.TestCase):
    def test_only_one_link_is_collapsed(self):
        body = split_edge()
        faces = np.flatnonzero(flat_mask(body))
        self.assertEqual(len(faces), 2)
        changed, log = collapse(body, faces.tolist())
        self.assertEqual(log["zeroAreaFaces"], faces.tolist())
        np.testing.assert_array_equal(changed.triangles, body.triangles[~flat_mask(body)])
        self.assertTrue(changed.is_volume)
        self.assertEqual(changed.euler_number, body.euler_number)
        self.assertFalse(flat_mask(changed).any())

    def test_no_tolerance_or_global_weld(self):
        body = split_edge()
        faces = np.flatnonzero(flat_mask(body)).tolist()
        with self.assertRaises(ValueError):
            collapse(body, faces[::-1])
        body.vertices[-1, 0] += .000000001
        with self.assertRaises(ValueError):
            collapse(body, faces)
        other = split_edge()
        with self.assertRaises(ValueError):
            collapse(trimesh.util.concatenate([other, other.copy().apply_translation([5., 0., 0.])]), faces)

import unittest
from dataclasses import replace

import numpy as np
import trimesh

from atlas_relax import Sheet, intersect, stored
from atlas_vascular_fit import Offset, adjust, blend


def sphere(x):
    obj = trimesh.creation.icosphere(subdivisions=2, radius=4.)
    obj.vertices = stored(obj.vertices + [x, 0., 0.])
    return obj


class VascularFitTests(unittest.TestCase):
    def setUp(self):
        self.parts = {"a": {"layer": "vessel", "vein": False},
                      "b": {"layer": "nerve"}, "c": {"layer": "bone"}}
        self.scene = {"a": sphere(0.), "b": sphere(7.98), "c": sphere(-7.3)}
        self.a = self.scene["a"]
        n = len(intersect(Sheet(self.a), Sheet(self.scene["b"]))[0])
        self.rule = Offset("a", "b", n, 4., 0, .055)

    def test_preserve_opposing_junction_and_geometry(self):
        before = self.a.vertices.copy()
        locked = intersect(Sheet(self.a), Sheet(self.scene["c"]))[0]
        q = adjust(self.rule, self.parts, self.scene, self.scene)
        np.testing.assert_array_equal(self.a.vertices, before)
        np.testing.assert_array_equal(q.faces, self.a.faces)
        np.testing.assert_array_equal(q.vertices[q.faces[locked]], before[self.a.faces[locked]])
        self.assertIsNone(intersect(Sheet(q), Sheet(self.scene["b"])))

    def test_freeze_all_layers_and_reject_insufficient_displacement(self):
        with self.assertRaisesRegex(ValueError, "separation"):
            adjust(replace(self.rule, step=.001), self.parts, self.scene, self.scene)
        self.scene["c"] = sphere(7.98)
        with self.assertRaisesRegex(ValueError, "separation"):
            adjust(self.rule, self.parts, self.scene, self.scene)

    def test_disconnected_components_do_not_move_together(self):
        m = trimesh.util.concatenate([self.a, sphere(.01)])
        w = blend(m, [0], [1], 5.)
        self.assertEqual(w[1], 0.)
        self.assertGreater(w[0], 0.)
        self.assertFalse(w[len(self.a.vertices):].any())

    def test_reject_stacking_cross_release_and_invalid_ranges(self):
        for change in ({"direction": -1}, {"radius": np.nan}, {"step": 1.6},
                       {"obstacle": "BP3-b"}, {"triangles": -1}):
            with self.assertRaises(ValueError):
                adjust(replace(self.rule, **change), self.parts, self.scene, self.scene)
        with self.assertRaisesRegex(ValueError, "stack"):
            adjust(self.rule, self.parts, {"a": sphere(.1)}, self.scene)
        self.parts["a"]["vein"] = True
        with self.assertRaisesRegex(ValueError, "Unsupported"):
            adjust(self.rule, self.parts, self.scene, self.scene)


if __name__ == "__main__":
    unittest.main()

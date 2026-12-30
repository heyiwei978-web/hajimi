import unittest
from dataclasses import replace

import numpy as np
import trimesh

from atlas_component_cut import ComponentCut, clip, cut_piece, screen
from atlas_relax import Sheet, intersect, solid, stored
from atlas_segments import components


def box(extents, x):
    m = trimesh.creation.box(extents=extents)
    m.vertices = stored(m.vertices + [x, 0., 0.])
    return m


class ComponentCutTests(unittest.TestCase):
    def test_preserve_distant_island(self):
        base, island = box([10.] * 3, 0.), box([2.] * 3, -20.)
        a = trimesh.util.concatenate([base, island])
        b = box([1., 2., 2.], 5.)
        scene = dict(m=a, t=b)
        parts = {"m": {"layer": "muscle"}, "t": {"layer": "bone"}}
        count = len(intersect(Sheet(a), Sheet(b))[0])
        task = ComponentCut("m", ("t",), (count,), (), .02, .0005)
        q, details = clip(task, parts, scene, scene)
        self.assertIsNone(intersect(Sheet(q), Sheet(b)))
        self.assertEqual(len(details["components"]), 1)
        np.testing.assert_array_equal(components(q)[1].vertices, island.vertices)
        self.assertEqual(len(components(q)), 2)
        with self.assertRaisesRegex(ValueError, "contact"):
            clip(replace(task, baseline=(count+1,)), parts, scene, scene)

    def test_split_and_new_encroachment_rejected(self):
        a = box([6.] * 3, 0.)
        with self.assertRaisesRegex(ValueError, "Split"):
            cut_piece(a, [solid(box([.01, 8., 8.], 0.))], .0001)
        with self.assertRaisesRegex(ValueError, "samples"):
            screen(a, box([8.] * 3, 0.), box([.3] * 3, 3.5))


if __name__ == "__main__":
    unittest.main()

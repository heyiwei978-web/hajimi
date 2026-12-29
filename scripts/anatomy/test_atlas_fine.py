"""Surface-local movement must never pull a detached component along."""
import unittest

import numpy as np
import trimesh

from atlas_fine import ease, trim
from atlas_geometry import mesh
from atlas_relax import stored


class LocalPatchTests(unittest.TestCase):
    def setUp(self):
        a = trimesh.creation.box(extents=[3., 3., 3.])
        b = a.copy().apply_translation([3.01, 0., 0.])
        together = trimesh.util.concatenate([a, b])
        self.a = mesh(stored(together.vertices), together.faces)
        self.b = b
        self.pair = (np.where(a.face_normals[:, 0] == 1)[0],
                     np.where(b.face_normals[:, 0] == -1)[0])

    def test_geodesic_neighborhood_stops_at_gap(self):
        for mode in ("inward", "outward", "bisect"):
            q = ease(self.a, self.b, self.pair, mode, .01, 1.)
            np.testing.assert_array_equal(q.faces, self.a.faces)
            np.testing.assert_array_equal(q.vertices[8:], self.a.vertices[8:])
            delta = q.vertices[:8] - self.a.vertices[:8]
            self.assertAlmostEqual(float(delta[:, 0].min()), -.01, places=5)
            self.assertEqual(np.count_nonzero(delta), 4)

    def test_rejects_oversize_or_invalid_displacements(self):
        for amp, size in ((.121, 1.), (0., 2.), (.1, 3.01), (np.nan, 1.)):
            with self.assertRaises(ValueError):
                ease(self.a, self.b, self.pair, "outward", amp, size)
        for amp, tol in ((.046, .001), (.01, .004), (.01, 0.)):
            with self.assertRaises(ValueError):
                trim(self.a, self.b, self.pair, amp, tol)


if __name__ == "__main__":
    unittest.main()

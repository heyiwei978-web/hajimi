import unittest

import numpy as np

from atlas_geometry import mesh
from atlas_margin import departures


class MarginSampleTests(unittest.TestCase):
    def test_parallel_triangles_report_both_directions_and_strict_threshold(self):
        a = mesh(np.array([[0., 0., 0.], [2., 0., 0.], [0., 2., 0.]]),
                 np.array([[0, 1, 2]]))
        for offset in [0., 2., 2.01]:
            b = mesh(a.vertices + [0., 0., offset], a.faces)
            for u, v in ((a, b), (b, a)):
                self.assertEqual(departures(u, v), [offset, offset, 4 if offset > 2 else 0, 4])


if __name__ == "__main__":
    unittest.main()

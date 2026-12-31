import unittest

import numpy as np
import trimesh

from atlas_cut_sections import assess, axes, summarize


def block(width, offset):
    m = trimesh.creation.box([width, 2., 8.])
    m.apply_translation([offset, 0., 0.])
    return m


class SectionTests(unittest.TestCase):
    def test_known_section_retained(self):
        whole = block(2., 0.)
        shortened = block(1.8, -.1)
        obstacle = block(.5, 1.05)
        data = assess(whole, shortened, obstacle, [0., 0., 1.], minimum=.8)
        for value in data.values():
            self.assertEqual(value["minimum"]["fraction"], .9)
            self.assertEqual(value["aboveOne"]["beforeMm2"], 4.)
            self.assertGreater(value["count"], 7)
            self.assertEqual(value["lost"] + value["split"], 0)

    def test_reject_excessive_local_loss(self):
        whole = block(2., 0.)
        thin = block(.4, -.8)
        obstacle = block(.5, 1.05)
        with self.assertRaisesRegex(ValueError, "inspection floor"):
            assess(whole, thin, obstacle, [0., 0., 1.], minimum=.8)

    def test_no_overlap_or_direction(self):
        a, b = block(2., 0.), block(.5, 4.)
        with self.assertRaisesRegex(ValueError, "No usable"):
            assess(a, a, b, [0., 0., 1.])
        with self.assertRaisesRegex(ValueError, "direction"):
            axes(a, [np.nan, 0., 0.])
        with self.assertRaisesRegex(ValueError, "direction"):
            axes(a, [0., 0., 0.])

    def test_small_and_split_contours_stay_visible(self):
        row = summarize([(0., .03, 0., 0, 2.), (.95, 2., 1.9, 2, 9.)], [0., 0., 1.])
        self.assertEqual(row["split"], 1)
        self.assertEqual(row["lost"], 1)
        self.assertEqual(row["minimum"]["fraction"], 0.)
        self.assertEqual(row["aboveOne"]["fraction"], .95)


if __name__ == "__main__":
    unittest.main()

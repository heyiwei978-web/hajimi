import unittest

from atlas_relax import stored
from atlas_vessel_context import check_pair, inspect, nearby
from atlas_vascular_fit import Offset
from test_atlas_vascular_fit import sphere


class VesselContextTests(unittest.TestCase):
    def setUp(self):
        self.parts = {"a": {"layer": "vessel", "vein": False},
                      "b": {"layer": "vessel", "vein": True},
                      "c": {"layer": "vessel", "vein": False},
                      "d": {"layer": "muscle"}}
        self.before = {"a": sphere(0.), "b": sphere(7.98),
                       "c": sphere(-8.15), "d": sphere(9.)}
        self.pair = frozenset(("a", "b"))

    def compare(self, b, m, targets=(), guards=()):
        return check_pair("a", b, self.parts, self.before, {**self.before, b: m},
                          {}, set(targets), set(guards))

    def test_target_and_disjoint_distances_have_different_evidence(self):
        row = self.compare("b", sphere(8.2), [self.pair])
        self.assertEqual(row["mode"], "separated")
        self.assertGreater(row["beforeHits"], 0)
        self.assertEqual(len(row["beforePoints"]), 1)
        self.assertEqual(len(row["points"]), 2)
        with self.assertRaisesRegex(ValueError, "target"):
            self.compare("b", sphere(8.001), [self.pair])
        row = self.compare("c", sphere(-8.15), guards=[frozenset(("a", "c"))])
        self.assertEqual(row["mode"], "protected")
        self.assertEqual(row["enclosure"], "screened")
        self.assertEqual(row["oldSitesMm"], [0., 0.])

    def test_reject_contact_change_and_unlisted_vessels(self):
        for key, x in [("b", 7.7), ("b", 8.2), ("d", 7.)]:
            with self.assertRaisesRegex(ValueError, "adjacent"):
                self.compare(key, sphere(x))
        with self.assertRaisesRegex(ValueError, "same-type"):
            self.compare("c", sphere(-8.17))
        with self.assertRaisesRegex(ValueError, "Unlisted"):
            inspect(self.parts, self.before, {**self.before, "c": sphere(-8.)}, [])
        with self.assertRaisesRegex(ValueError, "Stacked"):
            inspect(self.parts, self.before, self.before, [Offset("a", "b", 1, 1., 1, .05)] * 2)

    def test_full_neighbourhood_includes_both_sides_of_two_mm_threshold(self):
        self.assertTrue(nearby(self.before["a"], sphere(10.)))
        self.assertFalse(nearby(self.before["a"], sphere(10.1)))
        row = self.compare("d", sphere(10.3))
        self.assertEqual(row["mode"], "near")
        self.assertGreater(row["distance"], 2.)
        self.assertGreater(row["oldSitesMm"][1], 1.2)
        self.before["d"] = sphere(10.3)
        self.assertIsNone(self.compare("d", sphere(10.2)))
        self.assertEqual(self.compare("d", sphere(9.9))["mode"], "near")

    def test_old_sites_may_move_even_when_the_minimum_is_stable(self):
        m = sphere(0.)
        m.vertices = stored(m.vertices + [0., 8.15, 0.])
        row = self.compare("c", m)
        self.assertEqual(row["delta"], 0.)
        self.assertGreater(row["oldSitesMm"][1], 4.)
        self.assertTrue(row["same"])

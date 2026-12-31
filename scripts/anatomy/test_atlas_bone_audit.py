import unittest

import trimesh

from atlas_bone_audit import all_layers, bone_rows, validate_counts
from atlas_bone_context import measure
from atlas_landmarks import witness


def box(x, y=0.):
    return trimesh.creation.box().apply_translation([x, y, 0.])


class BoneAudit(unittest.TestCase):
    def setUp(self):
        self.a, self.b, self.q = box(0), box(.8, .2), box(-.3)
        self.parts = {"v": dict(layer="vessel", vein=False), "b": dict(layer="bone")}
        self.before = dict(v=self.a, b=self.b)
        self.after = dict(v=self.q, b=self.b)
        self.volume = measure(self.a, self.b, True)["overlapMm3"]
        self.model = dict(id="v", rule=dict(bone="b"), proof=dict(protectedSites=[]),
                          initialOverlapMm3=self.volume, before=witness(self.a, self.b),
                          after=witness(self.q, self.b), routeShiftMm=.3)
        self.data = dict(tested=1, contacts=[dict(a="v", b="b", hits=self.model["before"]["hits"],
                                                overlapMm3=self.volume)])

    def test_vessel_vs_bone_has_its_own_denominator(self):
        r, = all_layers(self.parts, self.before, self.after, [self.model])
        self.assertEqual(r["overlapMm3"], [self.volume, 0.])
        self.assertEqual(r["mode"], "separated")
        s, = bone_rows(self.parts, self.data, self.after, [self.model])
        self.assertTrue(s["fixed"])
        self.assertEqual(s["hits"], 0)
        self.assertAlmostEqual(s["distance"], .1)
        tally = validate_counts(self.parts, self.before, self.after, {"v"})
        self.assertEqual(sum(r["checked"] for r in tally.values()), 0)

    def test_gains_cannot_hide_missing_or_extra_pairs(self):
        with self.assertRaises(ValueError):
            bone_rows(self.parts, self.data, self.after, [])
        with self.assertRaises(ValueError):
            bone_rows(self.parts, self.data, self.before, [self.model])
        with self.assertRaises(ValueError):
            bone_rows(self.parts, dict(tested=1, contacts=[]), self.before, [])

    def test_cannot_create_contact_or_lose_witness_in_another_layer(self):
        self.parts["m"] = dict(layer="muscle")
        for distance in [-1.1, -1.8]:
            g = box(distance)
            with self.assertRaises(ValueError):
                all_layers(self.parts, dict(self.before, m=g), dict(self.after, m=g), [self.model])
        with self.assertRaises(ValueError):
            validate_counts(self.parts, dict(self.before, m=box(-1.1)), dict(self.after, m=box(-1.1)), {"v"})

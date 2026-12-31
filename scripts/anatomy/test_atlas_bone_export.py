import unittest
from dataclasses import replace

from atlas_bone_export import plan
from atlas_bone_fit import Course, validate


class BonePlans(unittest.TestCase):
    def setUp(self):
        self.parts = {"tube": dict(layer="vessel", vein=True), "other": dict(layer="vessel", vein=False),
                      "bone": dict(layer="bone")}
        self.r = Course("tube", "bone", 9, "compact", 4., 0, .15, .1)
        self.guided = replace(self.r, guide="other", initial=.12, weight=.2)
        self.row = dict(**vars(self.guided), review="pending", url="https://pubmed.ncbi.nlm.nih.gov/123/",
                        note="Pending review", region="local")
        self.proof = dict(a="tube", b="bone", hits=9, closed=[True, True], insideFixed=0, blocked=0,
                          shifted=False, supplemental=False, review="pending", overlapMm3=.02)

    def test_guide_cannot_be_implicit_or_cross_layers(self):
        validate(self.guided, self.parts)
        for diff in [dict(guide=""), dict(weight=-.2), dict(weight=.81), dict(initial=.16),
                     dict(guide="bone"), dict(guide="tube"), dict(guide="other", initial=0.)]:
            with self.assertRaises(ValueError):
                validate(replace(self.guided, **diff), self.parts)

    def test_must_account_for_crossings_affected_by_other_layers(self):
        data = dict(contacts=[self.proof])
        self.assertEqual(plan([self.row], data, self.parts), [self.guided])
        for change in [dict(closed=[False, True]), dict(insideFixed=1), dict(blocked=1), dict(hits=8),
                       dict(shifted=True), dict(supplemental=True), dict(review="approved"), dict(overlapMm3=None)]:
            with self.assertRaises(ValueError):
                plan([self.row], dict(contacts=[self.proof | change]), self.parts)

    def test_cannot_stack_or_omit_review(self):
        data = dict(contacts=[self.proof])
        for bad in [[], [self.row, self.row], [self.row | dict(review="approved")], [self.row | dict(note="")],
                    [self.row | dict(url="data:text/html,other")],
                    [self.row, self.row | dict(subject="other", guide="")]]:
            with self.assertRaises(ValueError):
                plan(bad, data, self.parts)

import unittest
from collections import defaultdict

from atlas_identity import same_surface
from atlas_release_match import match_older, orient_source, verify_disposition


class ReleaseEvidence(unittest.TestCase):
    def setUp(self):
        self.s = b"v 1.0 0 0\nv 1 1 0\nv 2 0 0\nv 1.0 0 0\n"
        self.m, _ = orient_source(self.s + b"f 1 2 3\n")
        self.item = dict(id="BP43-FJ6", element="FJ6", fma="FMA2", en="Left vessel", zh="左侧",
                         older="FMA1", olderName="Old vessel", status="reference",
                         bytes=20, file="mesh", sha256="verified", rep="BP4", review="pending")
        self.view = {"BP43-FJ6":dict(self.item, mode="primary", region="leg")}
        self.links = defaultdict(set, {("FMA2", "is_a"): {"FJ6"}})

    def test_same_positions_dont_imply_same_orientation(self):
        x, count = orient_source(self.s + b"f 2 3 4\nf 4 3 1\n")
        y, _ = orient_source(self.s + b"f 1 3 2\n")
        self.assertTrue(same_surface(self.m, x))
        self.assertEqual(count, 1)
        self.assertFalse(same_surface(self.m, y))
        with self.assertRaises(ValueError):
            orient_source(self.s + b"f 0 2 3\n")

    def test_no_unsided_or_opposite_inclusions(self):
        data = verify_disposition(self.item, self.view, "FMA 3.0 is_a", self.links, self.m)
        self.assertEqual(data, dict(isA=True, partOf=False))
        for name, flag in [("Right vessel", "side-conflict"), ("Vessel", "unsided")]:
            with self.assertRaises(ValueError):
                verify_disposition(dict(self.item, en=name), self.view, "FMA 3.0 is_a", self.links, self.m)
            verify_disposition(dict(self.item, en=name, status=flag), {}, "FMA 3.0 is_a", self.links, self.m)

    def test_parent_alone_does_not_identify_member(self):
        parent = defaultdict(set, {("FMA2", "part_of"): {"FJ6"}})
        with self.assertRaises(ValueError):
            verify_disposition(self.item, self.view, "FMA 3.0 part_of", parent, self.m)
        r = dict(self.item, status="group-conflict")
        verify_disposition(r, {}, "FMA 3.0 part_of", parent, self.m)
        with self.assertRaises(ValueError):
            verify_disposition(r, {}, "FMA 3.0 is_a", parent, self.m)

    def test_require_older_header_and_older_group(self):
        data = (b"# Compatibility version : 4.0\n# File ID : FJ6\n# Representation ID : BP2\n"
                b"# Build-up logic : FMA 3.0 is_a\n# Concept ID : FMA1\n# English name : Old vessel\n")
        terms = {"FMA1": ("BP2", "old vessel")}
        members = {("FMA1", "FJ6")}
        self.assertEqual(match_older(self.item, data, terms, members), "BP2")
        for q, allowed in [(data, set()), (data.replace(b"BP2", b"BP3"), members),
                           (data.replace(b"FMA1", b"FMA2"), members)]:
            with self.assertRaises(ValueError):
                match_older(self.item, q, terms, allowed)

"""Surface evidence must remain independent of attachment claims."""
import unittest

import trimesh

from atlas_attachment_context import compare_heads, screen_islands, support, trace_gaps
from atlas_geometry import mesh
from atlas_landmarks import witness


def ball(x):
    return trimesh.creation.icosphere(subdivisions=2, radius=1.).apply_translation([x, 0., 0.])


def measure(a, b, objects, source=None):
    result = witness(objects[a], objects[b])
    raw = witness(source[a], source[b]) if source else result
    return dict(a=a, b=b, source=raw["distance"], review="pending", **result)


class OriginTests(unittest.TestCase):
    def test_single_triangle_changes_minimum(self):
        shell = ball(0.)
        face = mesh([[1.5, 0., 0.], [1.5, .5, 0.], [1.5, 0., .5]], [[0, 1, 2]])
        raw = dict(a=trimesh.util.concatenate([shell, face]), b=ball(6.))
        trial = dict(a=shell, b=raw["b"])
        row = measure("a", "b", trial, raw)
        event, = trace_gaps([row], raw, trial)
        self.assertEqual(event["rawSupport"][0][0]["faces"], 1)
        self.assertEqual(event["raw"]["distance"], 3.5)
        self.assertEqual(event["largestSource"]["distance"], 4.)
        self.assertEqual(event["distance"], 4.)
        with self.assertRaises(ValueError):
            trace_gaps([{**row, "source": 4.}], raw, trial)

    def test_missing_witness(self):
        with self.assertRaises(ValueError):
            support([0., 0., 1.5], [ball(0.)])

    def test_sensitivity_does_not_suppress_an_unfavorable_result(self):
        tiny = trimesh.creation.box([.1, .1, .1]).apply_translation([3., 0., 0.])
        m = dict(a=trimesh.util.concatenate([ball(0.), tiny]), b=ball(5.), c=ball(-3.))
        t = [measure("a", j, m) for j in ("b", "c")]
        before = m["a"].vertices.copy()
        a, b = screen_islands(t, m)["rows"]
        self.assertLess(a["distance"], 2.)
        self.assertGreater(a["filtered"]["distance"], 2.)
        self.assertEqual(b["status"], "retainedWitness")
        self.assertTrue((before == m["a"].vertices).all())

    def test_no_large_part(self):
        m = dict(a=trimesh.creation.box(), b=ball(3.))
        row, = screen_islands([measure("a", "b", m)], m)["rows"]
        self.assertEqual(row["status"], "noLargePart")
        self.assertNotIn("filtered", row)

    def test_same_side_group_preserves_remote_measurement(self):
        m = dict(a=ball(0.), h=ball(3.), b=ball(6.))
        rows = [measure(k, "b", m) for k in ("a", "h")]
        index = {k: dict(side="left", layer="bone" if k == "b" else "muscle") for k in m}
        g = dict(subject="a", bone="b", companion="h", group="Pair", review="pending",
                 url="https://example.org/", note="Check separately")
        check, = compare_heads([g], index, m, rows, set())
        self.assertEqual([p["distance"] for p in check["measures"]], [4., 1., 1.])
        with self.assertRaises(ValueError):
            compare_heads([g], index, m, rows, {"h"})
        with self.assertRaises(ValueError):
            compare_heads([g], index, m, rows[:1], set())
        with self.assertRaises(ValueError):
            compare_heads([g, g], index, m, rows, set())
        index["h"]["side"] = "right"
        with self.assertRaises(ValueError):
            compare_heads([g], index, m, rows, set())

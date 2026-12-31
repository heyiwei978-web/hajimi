"""Check topology and filtering of disconnected pieces in a single export."""
from unittest import TestCase

import trimesh

from atlas_network import side_audit, within_files


def box(x, length=1.):
    m = trimesh.creation.box([length, 1., 1.])
    return m.apply_translation([x, 0., 0.])


def item(ids, name="Nerve", mode="primary"):
    return dict(layer="nerve", mode=mode, en=name,
                objects=[dict(id=k, isolated=k.startswith("held")) for k in ids])


class TestWithinFiles(TestCase):
    def test_distances_and_origins(self):
        profiles = {"x": item(["a", "b", "c", "held"]), "y": item(["d", "held2"])}
        pieces = {"a": box(0), "b": box(4), "c": box(10), "held": box(2), "d": box(.95)}
        pair = dict(cohort="primary", a="x", b="y", hits=1)
        rows = within_files(profiles, pieces, {"pairs": [pair]})
        self.assertEqual([r["distance"] for r in rows], [3., 9., 5.])
        self.assertEqual([len(r["adjacent"]) for r in rows], [1, 1, 0])
        mark = rows[0]["adjacent"][0]
        self.assertEqual((mark["owner"], mark["node"], mark["endpoint"]), ("y", "d", "a"))
        self.assertTrue(all(not r["collection"] and r["review"] == "pending" for r in rows))

    def test_group_and_unknown(self):
        index = {"x": item(["a", "b"], "Set of vessels"), "y": item(["c", "d"], mode="uncertain")}
        m = {"a": box(0), "b": box(6), "c": box(2), "d": box(0)}
        result, = within_files(index, m, {"pairs": []})
        self.assertTrue(result["collection"])
        self.assertEqual(result["distance"], 5.)
        self.assertEqual(result["adjacent"], [])

    def test_reject_nested_surface(self):
        little = trimesh.creation.box([.2, .2, .2])
        with self.assertRaisesRegex(ValueError, "Nested"):
            within_files({"x": item(["a", "b"])}, {"a": box(0.), "b": little}, {"pairs": []})

    def test_side_requires_hold_and_keeps_opposite_contact_separate(self):
        index = {"x": item(["a", "b"], "Left nerve"), "y": item(["c"], "Right nerve")}
        models = {"a": box(3.), "b": box(-2.), "c": box(-1.5)}
        group = {"groups": {"primary": ["x", "y"]}, "pairs": []}
        with self.assertRaisesRegex(ValueError, "Quarantine"):
            side_audit(index, models, group)
        index["x"]["objects"][1]["isolated"] = True
        index["x"]["note"] = "Opposite component, retained separately"
        findings = side_audit(index, models, group)
        self.assertEqual([r["projection"] for r in findings], ["consistent", "opposite", "consistent"])
        self.assertEqual(findings[1]["sameFile"][0]["distance"], 4.)
        self.assertEqual(findings[1]["otherFiles"][0]["b"], "c")
        self.assertFalse(within_files(index, models, group))

    def test_crossing_midline_is_not_a_label_assignment(self):
        result, = side_audit({"x": item(["a"], "Left nerve")}, {"a": box(.1)}, {})
        self.assertEqual(result["projection"], "crossing")
        self.assertFalse(result["isolated"])
        self.assertEqual(result["review"], "pending")

import json
import tempfile
import unittest
from pathlib import Path

import numpy as np
import trimesh

from atlas_candidates import RELEASES, export_one, selection
from atlas_grazing import Grazing, cavity_cut
from atlas_recheck import load_trial
from atlas_relax import Sheet, intersect, stored
from atlas_segments import components
from atlas_source import digest


def block(side, x=0.):
    m = trimesh.creation.box(extents=[side, side, side])
    m.vertices = stored(m.vertices + [x, 0., 0.])
    return m


class CandidateTests(unittest.TestCase):
    def test_void_is_not_filled(self):
        void, outer = block(80.), block(120.)
        void.invert()
        other = trimesh.util.concatenate([void, outer])
        body = block(24., 28.0005)
        spec = Grazing("a", ("b",), (1,), .07, .0001, .001)
        saved = other.vertices.copy()
        self.assertIsNotNone(intersect(Sheet(body), Sheet(other)))
        q = cavity_cut(body, other, spec)
        np.testing.assert_array_equal(saved, other.vertices)
        self.assertEqual(len(components(q)), 1)
        self.assertIsNone(intersect(Sheet(q), Sheet(other)))
        with self.assertRaisesRegex(ValueError, "grazing cavity"):
            cavity_cut(block(24., 30.), other, spec)

    def test_release_and_bytes_are_pinned(self):
        data = (RELEASES["4.0"] / "manifest.json").read_bytes()
        catalog = json.loads(data)
        k, j = [x["id"] for x in catalog["parts"] if x["layer"] == "muscle"][:2]
        rule = dict(kind="clearance", subject=k, obstacle=j, triangles=1, offset=.01, tolerance=.001)
        spec = dict(manifests={"4.0": digest(data)}, review="pending", rules=[rule])
        a, b = block(3.), block(2.999)
        part = dict(zh="测试", en="test", layer="muscle", region="test")
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp)
            dst = root / "objects"
            dst.mkdir()
            row = export_one(dst, catalog, k, part, a, a, b)
            table = dict(manifest=digest(data), models=[row], review="pending")
            (root / "candidates-4.0.json").write_text(json.dumps(table), encoding="utf-8")
            restored, edited = load_trial(root, {k: a}, "4.0", spec)
            self.assertEqual(edited, {k})
            np.testing.assert_array_equal(restored[k].vertices, b.vertices)
            (dst / row["asset"]).write_bytes(b"invalid")
            with self.assertRaisesRegex(ValueError, "Gzip"):
                load_trial(root, {k: a}, "4.0", spec)
        with self.assertRaisesRegex(ValueError, "baseline"):
            selection({**spec, "manifests": {"4.0": ""}}, "4.0")
        with self.assertRaisesRegex(ValueError, "mix releases"):
            selection({**spec, "rules": [{**rule, "obstacle": "BP3-" + j}]}, "4.0")


if __name__ == "__main__":
    unittest.main()

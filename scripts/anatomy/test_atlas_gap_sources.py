import io
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch
import zipfile

import numpy as np
import trimesh

import atlas_gap_sources as source
from atlas_geometry import mesh
from atlas_landmarks import witness
from atlas_relax import stored
from atlas_source import digest


class GapArchiveTests(unittest.TestCase):
    def test_exact_axes_indices_and_source_identity(self):
        blob = b"v 2 3 4\nv 7 2 1\nv 0 6 3\nf 1 2 3\nf 1 2 3\n"
        obj = mesh(stored(np.array([[2., 4., -3.], [7., 1., -2.], [0., 3., -6.]])),
                   [[0, 1, 2]])
        item = dict(file="v/id.obj", element="id", triangles=2, sha256=digest(blob))
        with zipfile.ZipFile(io.BytesIO(), "w") as arc:
            arc.writestr(item["file"], blob)
            def read(**extra):
                return source.recover(arc, dict(sources=[{**item, **extra}]), obj, "v.zip")
            unrounded, records = read()
            self.assertEqual(records[0]["duplicate"], 1)
            self.assertEqual(unrounded.vertices[1].tolist(), [7., 1., -2.])
            for change in [dict(held=True), dict(isolatedFaces=3), dict(file="v/other.obj"),
                           dict(triangles=1), dict(sha256="changed")]:
                with self.assertRaises(ValueError):
                    read(**change)
            obj.vertices[1, 1] += .01
            with self.assertRaisesRegex(ValueError, "not exactly"):
                read()

    def test_measurement_requires_ordered_points(self):
        a = trimesh.creation.box()
        b = a.copy().apply_translation([4., .2, .2])
        pts = witness(a, b)["points"]
        def proof(dist, points):
            return source.geometry({"a": a, "b": b}, "a", "b", dist, points)
        self.assertEqual(proof(3., pts)["distance"], 3.)
        for distance, p in [(3., pts[::-1]), (2.99, pts)]:
            with self.assertRaises(ValueError):
                proof(distance, p)

    def test_selection_checks_the_entire_registry(self):
        row = dict(a="a", b="b", review="pending", source=3., baseline=3., distance=2.1)
        with TemporaryDirectory() as d, patch.object(source, "DEST", Path(d)):
            dest = Path(d, "target-distances.csv")
            line = "a,x,b,y,s,3,3\n"
            dest.write_text("header\n"+line, encoding="utf8")
            self.assertEqual(source.selections("4.0", [row]), [row])
            self.assertEqual(source.selections("4.0", [dict(row, distance=2.)]), [])
            for change in [dict(review="approved"), dict(distance=float("nan")),
                           dict(source=3.1), dict(a="x")]:
                with self.assertRaises(ValueError):
                    source.selections("4.0", [{**row, **change}])
            with self.assertRaises(ValueError):
                source.selections("4.0", [])
            dest.write_text("header\n"+line*2, encoding="utf8")
            with self.assertRaises(ValueError):
                source.selections("4.0", [row, row])

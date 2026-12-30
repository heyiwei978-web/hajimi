import unittest
from unittest.mock import patch

import numpy as np
import trimesh

from atlas_geometry import mesh
from atlas_identity import same_surface
from atlas_segments import COMMIT, CREDIT, SOURCE, TERMS, digest, validate_index


class IdentityTests(unittest.TestCase):
    def test_oriented_equality_ignores_index_order_only(self):
        a = trimesh.creation.box()
        f = len(a.vertices) - 1 - a.faces[::-1, :]
        b = mesh(a.vertices[::-1], np.roll(f, -1, axis=1))
        self.assertTrue(same_surface(a, b))
        self.assertFalse(same_surface(a, mesh(a.vertices, a.faces[:, ::-1])))
        self.assertFalse(same_surface(a, mesh(a.vertices, a.faces[:-1])))
        b.vertices[2, 1] += .00001
        self.assertFalse(same_surface(a, b))
        with self.assertRaises(ValueError):
            same_surface(a, mesh(np.vstack([a.vertices, a.vertices[0]]), a.faces))

    def test_collective_name_requires_both_relations_and_comparison(self):
        model = dict(id="BP43-FJ7", element="FJ7", fma="FMA100", rep="BP77",
                     memberFMA="FMA9", compareWith="FMA32", layer="artery", mode="primary",
                     note="Compare only", en="Parent", zh="原分类", review="pending",
                     sha256="d" * 64, file="meshes/FJ7_BP77_FMA100_Parent.obj")
        base = dict(dataset="BodyParts3D 4.3", relations="FMA 3.0", source=SOURCE,
                    commit=COMMIT, credit=CREDIT, license="CC BY-SA 2.1 JP", licenseUrl=TERMS)
        def check(data, obj):
            with patch("atlas_segments.INDEX", digest(data)):
                validate_index(dict(**base, mapSHA256=digest(data), models=[obj]), data)
        good = b"FMA100\tpart_of\tFJ7+FJ8\nFMA9\tis_a\tFJ7\n"
        check(good, model)
        for data in (good.replace(b"FMA100", b"FMA200"), good.replace(b"FMA9", b"FMA8"),
                     good + b"FMA11\tis_a\tFJ7\n"):
            with self.assertRaises(ValueError):
                check(data, model)
        with self.assertRaises(ValueError):
            check(good, {**model, "compareWith": ""})


if __name__ == "__main__":
    unittest.main()

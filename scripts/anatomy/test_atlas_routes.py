"""Synthetic checks for path screening and shared venous contact locks."""
import unittest

import igl
import numpy as np
import trimesh

from atlas_confluences import Veins, shifted
from atlas_geometry import mesh
from atlas_path_audit import covered, nearest
from atlas_relax import scan
from atlas_tubes import contacts, Sheet, nested


def cube(x, scale=1.):
    obj = trimesh.creation.box(extents=[scale]*3)
    return mesh(obj.vertices+[x,0,0],obj.faces)


class Screening(unittest.TestCase):
    def test_nested_and_border(self):
        a = cube(0.,3.)
        b = cube(.1)
        self.assertTrue(nested(b,a))
        self.assertFalse(nested(cube(4.),a))
        self.assertFalse(contacts(Sheet(a),Sheet(b)))
        idx,d = covered(np.array([[.5,0.,0.],[1.499,0.,0.],[2.,1.,0.]]),a)
        np.testing.assert_array_equal(idx,[0])
        np.testing.assert_allclose(d,[1.])

    def test_nearest_matches_exhaustive(self):
        points = np.random.default_rng(248).uniform(-4,4,(1000,3))
        models = {"left":cube(-2,2),"right":cube(1.5,1.),"third":cube(.25,.15)}
        d,ids = nearest(points,models)
        allvalues = np.stack([np.sqrt(igl.point_mesh_squared_distance(points,m.vertices,m.faces)[0])
                              for m in models.values()])
        np.testing.assert_allclose(d,allvalues.min(0))
        np.testing.assert_array_equal(ids,np.array(list(models))[allvalues.argmin(0)])

    def test_vein_triangle_lock(self):
        models = {"a":cube(-.35,1.2),"b":cube(.4),"c":cube(1.2)}
        parts = {k:dict(layer="vessel",vein=k!="c") for k in models}
        pairs = scan(parts,models)[3][1]
        graph = Veins(parts,models,pairs)
        self.assertEqual(len(graph.targets),1)
        x,y = pairs["a","b"]
        self.assertTrue(np.all(graph.offsets["a"][models["a"].faces[x]]==
                               graph.offsets["b"][models["b"].faces[y]]))
        seeds = np.unique(models["b"].faces[pairs["b","c"][0]])
        _,w = next(graph.fields("b",seeds,models))
        offset = np.array([.02,0.,0.])
        before = contacts(Sheet(models["a"]),Sheet(models["b"]))
        after = contacts(*(Sheet(shifted(models[k],w[k],offset)) for k in ("a","b")))
        self.assertEqual(before,after)
        self.assertNotIn("c",w)


if __name__=="__main__":
    unittest.main()

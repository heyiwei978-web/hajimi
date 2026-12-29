"""Independent probes for winding, crossing exclusions and disconnected patches."""
import unittest

import igl
import numpy as np
import trimesh

from atlas_enclosures import Components, winding
from atlas_relax import intersect


def box(size,x=0.):
    return trimesh.creation.box(extents=[size]*3).apply_translation([x,0.,0.])


class MuscleTests(unittest.TestCase):
    def test_open_reversed_and_closed_match_libigl(self):
        closed = box(2)
        opened = closed.copy()
        opened.update_faces(list(range(9)))
        inverted = closed.copy()
        inverted.invert()
        samples = np.array([[.2,.35,.1],[.7,.1,.2],[2.,.5,.1],[-1.2,-.9,-1.1]])
        for obj in (closed,opened,inverted):
            sheet = Components(obj)
            np.testing.assert_allclose(winding(sheet,samples),
                                       igl.winding_number(sheet.v,sheet.f,samples),atol=1.e-12)

    def test_one_patch_crosses_and_another_is_enclosed(self):
        a = Components(trimesh.util.concatenate([box(.1),box(1,1.25),box(.2,3)]))
        b = Components(box(2))
        i,j = intersect(a,b)
        self.assertGreater(len(i),0)
        found = list(a.examine(b,i))
        self.assertEqual(len(found),1)
        self.assertEqual(found[0][:2],[0,12])
        self.assertEqual(found[0][2],found[0][3])
        self.assertEqual(found[0][-1],"是")
        self.assertEqual(list(b.examine(a,j)),[])

    def test_no_crossing_and_negative_orientation(self):
        a = Components(box(.25,.1))
        m = box(2)
        m.invert()
        b = Components(m)
        self.assertIsNone(intersect(a,b))
        results = list(a.examine(b,np.empty(0,dtype=int)))
        self.assertEqual(len(results),1)
        self.assertEqual(results[0][4:6],[1.,1.])
        self.assertEqual(results[0][-1],"否")

    def test_open_boundary_is_flagged(self):
        m = box(2)
        m.update_faces(np.arange(len(m.faces)-1))
        a = Components(box(.2))
        found = list(a.examine(Components(m),np.empty(0,dtype=int)))
        self.assertEqual(len(found),1)
        self.assertEqual(found[0][-1],"否")

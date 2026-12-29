"""Synthetic meshes exercise crossings, containment and open reference cases."""
import unittest

import trimesh

from atlas_tube_pairs import Tube, measure


def box(width=2, x=0):
    return trimesh.creation.box(extents=[width]*3).apply_translation([x,0,0])


class TubeTests(unittest.TestCase):
    def test_both_orders_and_expected_volume(self):
        a,b = Tube(box()), Tube(box(1,1.25))
        for x,y in ((a,b),(b,a)):
            count,i,j,volume = measure(x,y)
            self.assertGreater(count,0)
            self.assertEqual((i,j),([],[]))
            self.assertAlmostEqual(volume,.25)

    def test_one_inside_while_another_crosses(self):
        a = Tube(trimesh.util.concatenate([box(.2),box(1,1.25)]))
        b = Tube(box())
        count,i,j,volume = measure(a,b)
        self.assertGreater(count,0)
        self.assertEqual((i,j),([0],[]))
        self.assertAlmostEqual(volume,.258)
        self.assertEqual(measure(b,a)[1:3],([], [0]))

    def test_no_intersection_cannot_rule_out_inclusion(self):
        a = Tube(box())
        count,i,j,volume = measure(a,Tube(box(.5,.1)))
        self.assertEqual((count,i,j),(0,[],[0]))
        self.assertAlmostEqual(volume,.125)
        self.assertEqual(measure(a,Tube(box(.25,2))),(0,[],[],0.))

    def test_no_volume_estimate_with_open_faces(self):
        a = box()
        a.update_faces(list(range(len(a.faces)-1)))
        self.assertIsNone(measure(Tube(a),Tube(box(.3)))[-1])
        self.assertIsNone(measure(Tube(box(.3)),Tube(a))[-1])

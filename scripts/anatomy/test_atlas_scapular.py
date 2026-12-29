"""Bounds on local display-only deformation of an artificial vessel."""
import unittest

import numpy as np
import trimesh

from atlas_scapular import bone_check, freeze_inclusions, influence, relax


class ScapularTests(unittest.TestCase):
    def test_support_and_fixed_vertices(self):
        original = trimesh.creation.icosphere(subdivisions=2,radius=12.)
        patch = np.flatnonzero(original.vertices[:,2] > 11.3)
        fixed = np.flatnonzero(original.vertices[:,0] < -8.)
        field = influence(original,patch,fixed,2.,4.)
        np.testing.assert_array_equal(field[fixed],0.)
        np.testing.assert_array_equal(field[patch],np.repeat(np.eye(3)[None],len(patch),axis=0))
        initial = field @ np.array([.08,0.,-.04])
        move = relax(original,patch,fixed,initial)
        np.testing.assert_array_equal(move[fixed],0.)
        np.testing.assert_array_equal(move[original.vertices[:,2]<-10.],0.)
        np.testing.assert_allclose(move[patch],initial[patch])
        self.assertTrue(np.isfinite(move).all())

    def test_preserving_hit_count_alone_is_insufficient(self):
        reference = trimesh.creation.box(extents=[10.,10.,10.])
        obj = trimesh.creation.icosphere(subdivisions=1,radius=.4).apply_translation([3.,0.,0.])
        unchanged = bone_check(obj,obj,reference)
        self.assertEqual(unchanged[0::2],unchanged[1::2])
        nearer = obj.copy().apply_translation([.2,0.,0.])
        self.assertLess(bone_check(obj,nearer,reference)[3],unchanged[2])
        with self.assertRaisesRegex(ValueError, "increased"):
            bone_check(obj,obj.copy().apply_translation([-.2,0.,0.]),reference)

    def test_enclosed_vertices_are_held_even_in_the_absence_of_crossed_faces(self):
        ref = trimesh.creation.box(extents=[8.,8.,8.])
        obj = trimesh.creation.icosphere(subdivisions=1,radius=1.)
        q = obj.copy().apply_translation([0.,0.,.000004])
        np.testing.assert_array_equal(freeze_inclusions(obj,q,[ref]).vertices,obj.vertices)
        with self.assertRaisesRegex(ValueError,"motion"):
            freeze_inclusions(obj,obj.copy().apply_translation([.01,0.,0.]),[ref])
        with self.assertRaisesRegex(ValueError,"inclusion changed"):
            freeze_inclusions(obj,obj.copy().apply_translation([9.,0.,0.]),[ref])

    def test_open_reference_cannot_support_depth_claim(self):
        open_box = trimesh.creation.box()
        open_box.update_faces(list(range(11)))
        obj = trimesh.creation.icosphere(subdivisions=1,radius=.1)
        with self.assertRaisesRegex(ValueError,"Unreliable"):
            bone_check(obj,obj,open_box)

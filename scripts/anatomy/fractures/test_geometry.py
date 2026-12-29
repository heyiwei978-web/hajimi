"""In-memory fixtures. No patient data, source-asset changes, or network."""
import base64
from collections import Counter
import io
import json
from pathlib import Path
import sys
import unittest

import numpy as np
from igl.copyleft import cgal

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
from mesh_contact import Surface, intersections, overlap, prune_blocks
from dynamic import audit
from summary import compact


def matrix(x=0, y=0, z=0):
    return [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, x, y, z, 1]


FLAT = [-1, -1, 0, 1, -1, 0, 0, 1, 0]
UPRIGHT = [0, -.5, -1, 0, -.5, 1, 0, .5, 0]


def board(rules=None):
    return {
        'format': 'fx-mesh-v1',
        'meshes': {'flat': {'positions': FLAT},
                   'tip': {'positions': UPRIGHT, 'indices': [0, 1, 2]}},
        'objects': {'bone': {'mesh': 'flat', 'role': 'fragment'},
                    'tool': {'mesh': 'tip', 'role': 'instrument'}},
        'rules': rules or [],
    }


def frame(t=0, tool=None, shot=1):
    return {'t': t, 'shot': shot, 'poses': {
        'bone': matrix(), 'tool': matrix() if tool is None else tool,
    }}


def run(header, *frames):
    return audit(io.BytesIO(('\n'.join(map(json.dumps, [header, *frames])) + '\n').encode()))


def rule(kind='expected', **kw):
    return dict(a='tool', b='bone', start=0, end=1, kind=kind, reason='synthetic', **kw)


class GeometryTest(unittest.TestCase):
    def test_hierarchy_matches_exhaustive_boxes_for_sparse_original_ids(self):
        rng = np.random.default_rng(646)
        def make(n):
            pts = rng.normal(size=(n, 1, 3)) + rng.normal(size=(n, 3, 3)) * .06
            pts[0] = np.asarray(FLAT).reshape(3, 3)
            return Surface(pts.reshape(-1, 3), np.arange(n * 3).reshape(-1, 3))
        a, b = make(713), make(382)
        ia, ib = np.arange(0, len(a.faces), 2), np.arange(0, len(b.faces), 3)
        hits = overlap(a.low[ia, None, :], a.high[ia, None, :], b.low[ib], b.high[ib])
        u, v = prune_blocks(a, b, ia, ib)
        self.assertIn(0, u)
        np.testing.assert_array_equal(u, ia[hits.any(1)])
        np.testing.assert_array_equal(v, ib[hits.any(0)])

    def test_large_meshes_keep_an_isolated_pair_after_hierarchical_culling(self):
        n = 12064
        offsets = np.zeros((n, 1, 3))
        offsets[:, 0, 0] = 5 * np.arange(n)
        x = offsets + np.asarray(FLAT).reshape(3, 3)
        y = offsets + np.asarray(UPRIGHT).reshape(3, 3) + [2.5, 0, 0]
        y[221] -= [52.5, 0, 0]
        faces = np.arange(3 * n).reshape(-1, 3)
        a, b = Surface(x.reshape(-1, 3), faces), Surface(y.reshape(-1, 3), faces)
        stats = Counter()
        self.assertEqual(intersections(a, b, stats).tolist(), [[211, 221]])
        self.assertGreater(stats['blockExcludedFaces'], 24000)

    def test_collision_and_separation(self):
        vertices = np.asarray(UPRIGHT).reshape(3, 3)
        a = Surface(np.asarray(FLAT).reshape(3, 3), [[0, 1, 2]])
        b = Surface(vertices, [[0, 1, 2]])
        self.assertEqual(intersections(a, b).tolist(), [[0, 0]])
        self.assertEqual(len(intersections(a, Surface(vertices + [5, 0, 0], b.faces))), 0)

    def test_touch_counts_and_aabb_is_not_final(self):
        a = Surface(np.asarray(FLAT).reshape(3, 3), [[0, 1, 2]])
        b = Surface([[-1, -1, 0], [1, -1, 0], [0, -2, 0]], [[0, 1, 2]])
        c = Surface([[.8, .8, 0], [1, .8, 0], [.8, 1, 0]], [[0, 1, 2]])
        self.assertEqual(intersections(a, b).tolist(), [[0, 0]])
        self.assertEqual(len(intersections(a, c)), 0)

    def test_culling_preserves_face_ids_and_full_cgal(self):
        rng = np.random.default_rng(241)
        f = np.arange(900).reshape(-1, 3)
        # Many distant faces and several local face pairs with nonzero indices.
        def fixture(direction):
            x = rng.normal(size=(300, 3, 3)) * .4
            x[:281, :, 0] += 20 * direction
            x[123, :, :] = np.asarray(FLAT if direction < 0 else UPRIGHT).reshape(3, 3)
            return Surface(x.reshape(-1, 3), f)
        a, b = fixture(-1), fixture(1)
        raw = cgal.intersect_other(a.vertices, f, b.vertices, f, detect_only=True,
                                   first_only=False, cutoff=100000)[0]
        self.assertIn([123, 123], raw.tolist())
        np.testing.assert_array_equal(intersections(a, b), np.unique(raw, axis=0))

    def test_degenerate_faces_counted_not_renumbered(self):
        a = Surface(np.asarray(FLAT).reshape(3, 3), [[0, 0, 1], [0, 1, 2]])
        b = Surface(np.asarray(UPRIGHT).reshape(3, 3), [[0, 1, 2]])
        self.assertEqual(a.degenerate, 1)
        self.assertEqual(intersections(a, b).tolist(), [[1, 0]])

    def test_ndjson_matrix_and_same_geometry_different_instances(self):
        h = board()
        h['objects']['other'] = {'mesh': 'tip', 'role': 'implant'}
        f = frame(0, matrix(x=3))
        f['poses']['other'] = matrix()
        r = run(h, f)
        self.assertEqual(r['sampleCount'], 1)
        self.assertEqual(r['pairSamples'], 3)
        self.assertEqual(len(r['events']), 1)
        hit = r['events'][0]
        self.assertEqual((hit['a'], hit['b'], hit['category']), ('bone', 'other', 'implant-bone'))
        self.assertEqual(hit['classification'], 'unclassified')
        self.assertFalse(r['contactCheckPassed'])

    def test_transform_applies_column_major_rotation_then_translation(self):
        # Rotating the normal about Y by 90 degrees makes this tool lie in z=0.
        r = [0, 0, -1, 0, 0, 1, 0, 0, 1, 0, 0, 0, 0, 0, 0, 1]
        r2 = list(r)
        r2[14] = .1
        events = run(board(), frame(0, r), frame(.5, r2))['events']
        self.assertEqual([e['t'] for e in events], [0])

    def test_timing_reclassifies_cached_contacts(self):
        r = run(board([rule()]), frame(), frame(.5), frame(1), frame(1.5, shot=2))
        self.assertEqual([e['classification'] for e in r['events']],
                         ['expected', 'expected', 'expected', 'abnormal'])
        self.assertEqual(r['events'][-1]['shot'], 2)
        self.assertEqual(r['events'][-1]['category'], 'fragment-instrument')
        self.assertEqual(r['events'][-1]['trianglePairs'], 1)
        self.assertGreaterEqual(r['reusedPairSamples'], 3)
        self.assertFalse(r['contactCheckPassed'])

    def test_rules_not_wildcards(self):
        for kind in ('forbidden', 'expected'):
            result = run(board([rule(kind)]), frame())
            self.assertEqual(result['contactCheckPassed'], kind == 'expected')
        self.assertFalse(run(board([rule(maxPairs=0)]), frame())['contactCheckPassed'])
        with self.assertRaises(ValueError):
            run(board([rule(), rule('forbidden')]), frame())
        with self.assertRaises(ValueError):
            run(board([{**rule(), 'a': '*'}]), frame())
        with self.assertRaises(ValueError):
            run(board([rule('baseline')]), frame())

    def test_baseline_requires_exact_original_triangle_ids_and_rule_order(self):
        h = board([rule('baseline', trianglePairs=[[0, 1]])])
        h['meshes']['flat']['positions'] = [v + 10 for v in FLAT] + FLAT
        r = run(h, frame())
        self.assertEqual(r['events'][0]['classification'], 'baseline')
        self.assertTrue(r['contactCheckPassed'])
        h['meshes']['flat']['positions'] = FLAT + FLAT
        r = run(h, frame())
        self.assertEqual(sorted((e['classification'], e['trianglePairs']) for e in r['events']),
                         [('abnormal', 1), ('baseline', 1)])
        self.assertFalse(r['contactCheckPassed'])

    def test_summary_distinguishes_persistent_and_intermittent_reference_faces(self):
        h = board([rule('baseline', trianglePairs=[[0, 0]])])
        whole = compact(run(h, frame(), frame(.5)))
        partial = compact(run(h, frame(), frame(.5, matrix(x=3))))
        self.assertTrue(whole['byRule'][0]['sameReferenceAtEverySample'])
        self.assertFalse(partial['byRule'][0]['sameReferenceAtEverySample'])
        self.assertEqual(whole['byShotAndPair'][0]['events'], 2)

    def test_local_deformation_float32_and_default_restore(self):
        data = np.asarray(UPRIGHT, '<f4').reshape(-1, 3)
        data[:, 0] += 3
        payload = {'f32': base64.b64encode(data.tobytes()).decode()}
        r = run(board(), frame(), frame(.1, {'matrix': matrix(), 'positions': payload}),
                frame(.2, {'matrix': matrix(x=-3), 'positions': data.tolist()}), frame(.3))
        self.assertEqual([e['t'] for e in r['events']], [0, .2, .3])

    def test_missing_required_contact_and_visibility(self):
        h = board([rule(required=True)])
        inactive = frame(.5)
        del inactive['poses']['tool']
        self.assertFalse(run(h, frame(0, matrix(z=3)), inactive)['contactCheckPassed'])
        self.assertTrue(run(h, frame(), inactive)['contactCheckPassed'])

    def test_components_do_not_change_face_numbers_when_siblings_hide(self):
        h = board([rule('baseline', trianglePairs=[[0, 1]])])
        h['objects'] = {
            'outer': {'mesh': 'flat', 'role': 'fragment', 'partOf': 'bone'},
            'inner': {'mesh': 'flat', 'role': 'fragment', 'partOf': 'bone'},
            'tip': {'mesh': 'tip', 'role': 'instrument', 'partOf': 'tool', 'axisIndex': 2}}
        first = {'t': 0, 'shot': 1, 'poses': {'outer': matrix(y=3), 'inner': matrix(), 'tip': matrix()}}
        later = {'t': .2, 'shot': 1, 'poses': {'inner': matrix(), 'tip': matrix()}}
        result = run(h, first, later)
        self.assertEqual(result['pairSamples'], 2)
        self.assertEqual(result['assemblies']['tool']['axisIndex'], 2)
        self.assertEqual(result['assemblies']['bone']['members']['inner']['start'], 1)
        self.assertEqual([e['sampleFaceIds'] for e in result['events']], [[[1, 0]], [[1, 0]]])
        self.assertTrue(result['contactCheckPassed'])

    def test_partial_draw_range_and_repeat_deformation(self):
        h = board()
        h['meshes']['tip']['positions'] = UPRIGHT + UPRIGHT
        h['meshes']['tip']['indices'] = [0, 1, 2, 3, 4, 5]
        one = frame(0, {'matrix': matrix(), 'faceRange': [1, 1]})
        two = frame(.2, {'matrix': matrix(), 'positions': [v + 6 for v in UPRIGHT * 2]})
        three = frame(.4, {'matrix': matrix(), 'positions': {'reuse': True}})
        four = frame(.6)
        r = run(h, one, two, three, four)
        self.assertEqual([e['t'] for e in r['events']], [0, .6])
        self.assertEqual(r['events'][0]['sampleFaceIds'], [[0, 1]])
        self.assertEqual(r['events'][1]['sampleFaceIds'], [[0, 0], [0, 1]])
        self.assertEqual(r['reusedPairSamples'], 1)
        with self.assertRaises(ValueError):
            run(h, three)
        with self.assertRaises(ValueError):
            run(h, frame(0, {'matrix': matrix(), 'faceRange': [1, 2]}))

    def test_different_instruments_cannot_be_merged_across_axes(self):
        h = board()
        h['objects']['tool'].update({'partOf': 'drill', 'axisIndex': 0})
        h['objects']['tool2'] = dict(h['objects']['tool'], axisIndex=1)
        with self.assertRaises(ValueError):
            run(h, frame())

    def test_component_restriction_uses_rule_direction_and_actual_local_face_id(self):
        h = board([rule(regionsA={'tip': [[1, 1]]}, regionsB={'bone': 'all'}, axisIndex=1)])
        h['meshes']['tip']['positions'] = UPRIGHT + UPRIGHT
        h['meshes']['tip']['indices'] = [0, 1, 2, 3, 4, 5]
        h['objects'].pop('tool')
        h['objects']['handle'] = {'mesh': 'tip', 'role': 'instrument', 'partOf': 'tool', 'axisIndex': 1}
        h['objects']['tip'] = dict(h['objects']['handle'])
        row = {'t': 0, 'shot': 1, 'poses': {'bone': matrix(), 'handle': matrix(), 'tip': matrix()}}
        result = run(h, row)
        by_type = {r['classification']: r['sampleFaceIds'] for r in result['events']}
        self.assertEqual(by_type['expected'], [[0, 3]])
        self.assertEqual(by_type['abnormal'], [[0, 0], [0, 1], [0, 2]])
        self.assertFalse(result['contactCheckPassed'])
        h['rules'][0]['regionsA'] = {'tip': [[1, 2]]}
        with self.assertRaises(ValueError):
            run(h, row)
        h['rules'][0]['regionsA'] = {'tip': 'all'}
        h['rules'][0]['axisIndex'] = 0
        with self.assertRaises(ValueError):
            run(h, row)

    def test_coverage_and_missing_shot_fail_even_without_hits(self):
        h = board()
        h.update(duration=1, hz=2, shots=2)
        r = run(h, frame(0, matrix(x=2)), frame(.8, matrix(x=2)))
        self.assertFalse(r['contactCheckPassed'])
        self.assertEqual(len(r['coverageFailures']), 3)

    def test_attachment_distances_include_skew_and_parallel_edges(self):
        from attachments import gap
        a = Surface([[-2, 0, 0], [2, 0, 0], [1, -1, -1]], [[0, 1, 2]])
        b = Surface([[0, -2, 1], [0, 2, 1], [1, 1, 2]], [[0, 1, 2]])
        c = Surface([[-1, 0, 2], [1, 0, 2], [0, 1, 2]], [[0, 1, 2]])
        self.assertAlmostEqual(gap(a, b), 1, places=10)
        self.assertAlmostEqual(gap(a, c), 2, places=10)

    def test_corrupt_and_ambiguous_inputs_fail(self):
        h = board()
        for bad in [frame(0, matrix()[:-1]), frame(0, matrix(z=float('nan'))),
                    frame(0, {'matrix': matrix(), 'positions': [1, 2, 3]}),
                    frame(0, matrix()[0:3] + [1] + matrix()[4:]),
                    {'t': 1, 'shot': 1, 'poses': {'missing': matrix()}}]:
            with self.assertRaises(ValueError):
                run(h, bad)
        with self.assertRaises(ValueError):
            run(h, frame(1), frame(.5))
        with self.assertRaises(ValueError):
            run(h)
        with self.assertRaises(ValueError):
            audit(io.BytesIO(b'{"format":"bad","format":"fx-mesh-v1"}\n'))
        h['meshes']['tip']['indices'] = [0, 1, 5]
        with self.assertRaises(ValueError):
            run(h, frame())


if __name__ == '__main__':
    unittest.main(verbosity=2)

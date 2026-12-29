'''Compare each distributed iliotibial tract to its own official ZIP member.'''
import argparse
import gzip
import hashlib
import io
import json
import zipfile
from pathlib import Path

import numpy as np
import pymeshlab as ml
import trimesh

from convert import check, sha

ROOT = Path(__file__).resolve().parents[2] / 'content' / 'anatomy'


def distances(source, result):
    ms = ml.MeshSet()
    for mesh in (source, result):
        ms.add_mesh(ml.Mesh(np.asarray(mesh.vertices), np.asarray(mesh.faces, dtype=np.int32)))
    for i in (0, 1):
        ms.compute_scalar_by_distance_from_another_mesh_per_vertex(
            measuremesh=i, refmesh=1-i, signeddist=False)
        d = ms[i].vertex_scalar_array()
        check(np.isfinite(d).all() and d.max() < .5, 'Review vertex-to-surface deviation')
        print('source -> export' if i == 0 else 'export -> source', len(d),
              'P50 / P95 / max (mm)', np.percentile(d, [50, 95, 100]))


def verify(folder, bundle, fine):
    root = ROOT / 'detail' if fine else ROOT
    manifest = json.loads((root / 'manifest.json').read_text(encoding='utf8'))
    with (folder / bundle).open('rb') as stream:
        check(hashlib.file_digest(stream, 'sha256').hexdigest() == manifest['inputs'][bundle], bundle)
    with zipfile.ZipFile(folder / bundle) as archive:
        entries = [p for p in manifest['parts'] if p['layer'] == 'fascia']
        check({p['id'] for p in entries} == {'FMA58776', 'FMA58777'}, 'Review selection')
        for p in entries:
            ref = p if fine else p['sources'][0]
            original = archive.read(ref['file'])
            check(sha(original) == ref['sha256'], ref['file'])
            obj = trimesh.load(io.BytesIO(original), file_type='obj', force='mesh',
                               process=False, skip_materials=True)
            obj.merge_vertices(merge_tex=True, merge_norm=True)
            obj.remove_unreferenced_vertices()
            name = p['side'] + '-fascia.glb' + ('.gz' if fine else '')
            blob = (root / name).read_bytes()
            check(sha(blob) == manifest['models'][p['side']]['fascia']['sha256'], name)
            if fine:
                blob = gzip.decompress(blob)
            result = trimesh.load(io.BytesIO(blob), file_type='glb', force='mesh', process=False)
            result.vertices = result.vertices[:, [0, 2, 1]] * [1000, -1000, 1000]
            print(manifest['dataset'], p['id'], ref['file'], len(obj.faces), len(result.faces))
            for mesh in (obj, result):
                check(mesh.is_watertight and mesh.is_winding_consistent, name)
            check(obj.euler_number == result.euler_number, 'Review topology')
            check(abs(result.volume / obj.volume - 1) < .01, 'Review volume')
            if not fine:
                check(np.array_equal(obj.faces, result.faces), 'Changed 4.0 faces')
                check(np.allclose(obj.vertices, result.vertices, rtol=0, atol=.00005), 'Changed 4.0 positions')
            distances(obj, result)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('v3', type=Path)
    parser.add_argument('v4', type=Path)
    args = parser.parse_args()
    verify(args.v3, 'BodyParts3D_3.0_obj_95.zip', True)
    verify(args.v4, 'isa_BP3D_4.0_obj_99.zip', False)

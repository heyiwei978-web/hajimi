'''Build independently viewable source surfaces, one file per selected structure.'''
import argparse
import csv
import gzip
import io
import json
import re
import zipfile
from pathlib import Path

import numpy as np
import pymeshlab as ml
import trimesh

from convert import HERE, check, encode_glb, sha
from detail import CREDIT, STEM, ambient_visibility, check_mesh, selection

ATLAS = HERE.parent.parent / 'content' / 'anatomy'
BAND = 75  # mm above/below the same 3.0 articular level as the main viewer
ARCHIVE = 'BodyParts3D-vtk-0.1'
V09 = 'https://dbarchive.biosciencedbc.jp/data/bodyparts3d/20090209/'
CREDIT09 = 'BodyParts3D, Copyright© 2008 The Database Center for Life Science licensed by CC Attribution-Share Alike 2.1 Japan'
LICENSE09 = 'https://creativecommons.org/licenses/by-sa/2.1/jp/'
# These additional terms accompany the archived 2009 VTK derivatives.
TERMS = [
    '1. You must display this Additional License along with the Standard License when distributing any derivative work based on part of whole of the data from this database.',
    '2. When you conduct research by using this database, and describe the research results in an article or paper, you always need to cite this database, and specify the name and URL of this database in the article or paper.',
    '3.You need to contact the Licensor shown below to request a license for use of this database or any part thereof not licensed under the Standard License and the above Additional License.',
    'Research Organization of Information and Systems, Database Center for Life Science, info [at] dbcls [dot] rois [dot] ac [dot] jp'
]


def read_vtk(data):
    # The published members are ASCII VTK POLYDATA. Reject any other encoding.
    check(b'ASCII' in data[:100] and b'DATASET POLYDATA' in data[:100], 'Unexpected VTK')
    points = re.search(rb'POINTS (\d+) float\s+', data)
    cells = re.search(rb'POLYGONS (\d+) (\d+)\s+', data)
    xyz = np.fromstring(data[points.end():cells.start()], sep=' ').reshape(-1, 3)
    faces = np.fromstring(data[cells.end():], sep=' ', dtype=np.int64, count=int(cells[2])).reshape(-1, 4)
    check(len(xyz) == int(points[1]) and len(faces) == int(cells[1]) and
          np.all(faces[:, 0] == 3) and faces[:, 1:].min() >= 0 and faces[:, 1:].max() < len(xyz), 'VTK data')
    return trimesh.Trimesh(xyz, faces[:, 1:], process=False)


def load_mesh(binary, fma):
    model = trimesh.load(io.BytesIO(binary), file_type='glb', force='scene', process=False)
    check(fma in model.graph.nodes_geometry, f'Missing node {fma}')
    mesh = model.geometry[model.graph[fma][1]]
    mesh.vertices = mesh.vertices[:, [0, 2, 1]] * [1000, -1000, 1000]
    return mesh


def crop(mesh, level):
    # Keep complete original triangles intersecting the viewing slab. No
    # interpolated border vertices, caps, remeshing, alignment or smoothing.
    z = mesh.vertices[mesh.faces][:, :, 2] - level
    mask = (z.max(axis=1) >= -BAND) & (z.min(axis=1) <= BAND)
    return mesh.submesh([mask], append=True, repair=False)


def deviation(vertices, reference):
    ms = ml.MeshSet()
    ms.add_mesh(ml.Mesh(np.asarray(vertices)))
    ms.add_mesh(ml.Mesh(np.asarray(reference.vertices), np.asarray(reference.faces, dtype=np.int32)))
    ms.compute_scalar_by_distance_from_another_mesh_per_vertex(measuremesh=0, refmesh=1, signeddist=False)
    d = ms[0].vertex_scalar_array()
    check(np.isfinite(d).all(), 'Invalid distances')
    return dict(count=len(d), p95=float(np.percentile(d, 95)), maximum=float(d.max()))


def export(old, current, out):
    out.mkdir(exist_ok=True, parents=True)
    detailed = json.loads((ATLAS / 'detail' / 'manifest.json').read_text(encoding='utf8'))
    terms = (old / 'README_e.html').read_text(encoding='utf8')
    check('Attribution-Share Alike 2.1 Japan' in terms and 'Additional License' in terms, 'Check terms')
    with (old / 'partsList.txt').open(encoding='utf8') as fp:
        names = list(csv.DictReader(fp, delimiter='\t'))
    index = selection(current)
    records = {}
    with zipfile.ZipFile(current / (STEM + '.zip')) as archive:
        for ref in detailed['parts']:
            fma, side, layer = ref['id'], ref['side'], ref['layer']
            item = records[fma] = index[fma]
            bone = layer == 'bone'
            if bone:
                rows = [r for r in names if r['id'] == fma]
                check(len(rows) == 1 and rows[0]['en'] == ref['en'] and rows[0]['organ_system'] == 'skeletal system', fma)
                member = f'{ARCHIVE}/{fma}.vtk'
                data = (old / (fma + '.vtk')).read_bytes()
                mesh = read_vtk(data)
                item.update(source='20090209', phase=rows[0]['phase_number'])
            else:
                member = ref['file']
                data = archive.read(member)
                check(sha(data) == ref['sha256'], member)
                mesh = trimesh.load(io.BytesIO(data), file_type='obj', force='mesh', process=False, skip_materials=True)
                item.update(source='20110915')
            mesh.merge_vertices(merge_tex=True, merge_norm=True)
            mesh.remove_unreferenced_vertices()
            check_mesh(mesh, ref)
            item.update(file=member, sha256=sha(data), sourceTriangles=len(mesh.faces),
                        bounds=mesh.bounds.tolist(), review='pending')
            model = detailed['models'][side]
            filename = f'{side}-{layer}.glb' + ('' if bone else '.gz')
            baseline = (ATLAS / 'detail' / filename).read_bytes()
            check(sha(baseline) == model[layer]['sha256'], filename)
            standard = load_mesh(baseline if bone else gzip.decompress(baseline), fma)
            if bone:
                components = mesh.split(only_watertight=False)
                shells = sorted([(len(c.faces), float(c.volume)) for c in components], key=lambda c: -c[1])
                check(len(shells) == (2 if ref['key'] == 'femur' else 1) and shells[0][1] > 0, fma)
                if len(shells) == 2:
                    check(shells[1][1] < 0, fma)
                item['outerTriangles'] = shells[0][0]
                item['baselineTriangles'] = len(standard.faces)
                # Compare the outer surface only as a density metric. Both
                # original shells of each archived femur are retained in GLB.
                item['outerAreaMm2'] = float(max(components, key=lambda c: c.volume).area)
                item['baselineAreaMm2'] = float(standard.area)
                ambient = {fma: ambient_visibility(mesh)}
            else:
                level = model['center'][1] * 1000
                check(len(mesh.faces) == ref['triangles'], fma)
                mesh = crop(mesh, level)
                item['baselineTriangles'] = len(crop(standard, level).faces)
                samples = mesh.vertices[np.abs(mesh.vertices[:, 2] - level) <= BAND]
                item['baselineErrorMm'] = deviation(samples, standard)
                ambient = {}
            xyz = mesh.vertices[:, [0, 2, 1]] * [.001, .001, -.001]
            converted = trimesh.Trimesh(xyz, mesh.faces, process=False)
            notice = '\n'.join([CREDIT09, LICENSE09, V09 + 'README_e.html#Sec3',
                                'Converted to glTF. Additional License:', *TERMS])
            glb = encode_glb({fma: converted}, notice if bone else CREDIT, ambient)
            restored = load_mesh(glb, fma)
            check(np.array_equal(mesh.faces, restored.faces) and
                  np.allclose(mesh.vertices, restored.vertices, rtol=0, atol=.00005), fma + ' changed')
            if not bone:
                item['errorMm'] = deviation(samples, restored)
                check(item['errorMm']['maximum'] < .00005, 'Surface deviation')
            packed = gzip.compress(glb, compresslevel=9, mtime=0)
            check(len(packed) <= 600000, 'Recheck size')
            item.update(bytes=len(packed), digest=sha(packed), glbBytes=len(glb), glbSha256=sha(glb),
                        triangles=len(mesh.faces), vertices=len(mesh.vertices))
            (out / (fma + '.glb.gz')).write_bytes(packed)
            print(fma, item['baselineTriangles'], len(mesh.faces), len(packed), flush=True)
    manifest = dict(version='1.0', review='pending', bandMm=BAND,
                    transform='XYZ to (X,Z,-Y)/1000. Merge coincident points, float32, gzip. No mirroring.',
                    bone=dict(archive=V09 + ARCHIVE + '.zip', terms=V09 + 'README_e.html#Sec3',
                              inputs={f: sha((old / f).read_bytes()) for f in ['partsList.txt', 'README_e.html']},
                              credit=CREDIT09, license=LICENSE09, additional=TERMS,
                              use='Isolated VTK bones only. All faces, per-bone ambient visibility. No registration.'),
                    soft=dict(archive=detailed['source'] + STEM + '.zip', inputs=detailed['inputs'],
                              terms=detailed['notice'], credit=CREDIT, license=detailed['license'],
                              use='Entire source faces intersecting +/-75 mm from knee level. Open boundaries.'),
                    parts=records)
    (out / 'manifest.json').write_text(json.dumps(manifest, ensure_ascii=False, indent=2) + '\n',
                                       encoding='utf8', newline='\n')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('vtk', type=Path)
    parser.add_argument('v3', type=Path)
    parser.add_argument('--out', type=Path, required=True)
    args = parser.parse_args()
    export(args.vtk, args.v3, args.out)

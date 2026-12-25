'''Build an independent BodyParts3D 3.0 knee scene from the 20110915 archive.'''
import argparse
import csv
import gzip
import hashlib
import io
import json
import zipfile
from pathlib import Path

import numpy as np
import pymeshlab as ml
import trimesh
from trimesh.ray.ray_pyembree import RayMeshIntersector

from convert import HERE, camera_for, check, encode_glb, projection, sha

CREDIT = 'BodyParts3D, Copyright© The Database Center for Life Science, licensed under CC BY 4.0'
SOURCE = 'https://dbarchive.biosciencedbc.jp/data/bodyparts3d/20110915/'
STEM = 'BodyParts3D_3.0_obj_95'
FILES = ['README_e.html', 'parts_list_e.txt', 'composite_parts.txt', STEM + '.zip']


def read_rows(path, expected):
    with path.open(encoding='utf-8-sig', newline='') as fp:
        rows = csv.reader(fp, delimiter='\t')
        check(next(rows) == expected, f'Unknown columns in {path.name}')
        return [row for row in rows if row]


def selection(source):
    # 3.0 has atomic FMA file names. Reuse only the terminology of the
    # directory. No BP / FJ identifiers or coordinates from the 4.0 tree.
    names = read_rows(source / FILES[1], ['id', 'en'])
    lookup = dict(names)
    check(len(lookup) == len(names), 'Duplicate 3.0 structure')
    rows = read_rows(source / FILES[2], ['composite id', 'composite name', 'primitive id', 'primitive name'])
    compounds = {row[0] for row in rows}
    human = [(child, label) for parent, name, child, label in rows
             if parent == 'FMA20394' and name == 'human body']
    items = json.loads((HERE / 'selection.json').read_text(encoding='utf8'))
    selected = {}
    for part in items:
        if part['region'] != '膝关节':
            continue
        fma, en = part['id'], part['en']
        check(fma not in selected and fma not in compounds and human.count((fma, en)) == 1,
              f'Not a unique atomic organ in 3.0: {fma}')
        check(lookup[fma] == en and part['side'] in en.split(), f'Term or side changed: {fma}')
        selected[fma] = {k: part[k] for k in ('id', 'key', 'en', 'zh', 'region', 'side', 'layer')}
    check(len(selected) == 32, 'Recheck knee selection')
    return selected


def reduce_muscle(mesh):
    # Keep the topology of thin sheets. The default fast decimator can create
    # non-manifold edges here even when its output looks smooth.
    ms = ml.MeshSet()
    ms.add_mesh(ml.Mesh(np.asarray(mesh.vertices), np.asarray(mesh.faces, dtype=np.int32)))
    ms.meshing_decimation_quadric_edge_collapse(
        targetfacenum=round(len(mesh.faces) * .26), preservetopology=True,
        preservenormal=True, optimalplacement=True, qualitythr=.4)
    result = ms.current_mesh()
    return trimesh.Trimesh(result.vertex_matrix(), result.face_matrix(), process=False)


def check_mesh(mesh, item):
    fma = item['id']
    check(len(mesh.faces) and np.isfinite(mesh.vertices).all(), f'Empty or non-finite: {fma}')
    check(mesh.is_watertight and mesh.is_winding_consistent and mesh.volume > 0, f'Check topology: {fma}')
    check(len(mesh.vertices) < 65535, f'Index width: {fma}')
    # Right is negative X. These 32 atomic structures stay on their own side.
    check((mesh.bounds[1, 0] < 0 if item['side'] == 'right' else mesh.bounds[0, 0] > 0),
          f'Check side: {fma}')


def ambient_visibility(mesh):
    # Self-occlusion only, so hiding the patella cannot leave a shadow on the
    # femur. The grayscale factor affects lighting and never moves a vertex.
    normals = mesh.vertex_normals
    origins = mesh.vertices + normals * .05  # mm
    hits = np.zeros(len(origins))
    weights = np.zeros(len(origins))
    intersector = RayMeshIntersector(mesh)
    samples = 128
    for i in range(samples):
        z = (i + .5) * 2 / samples - 1
        r, a = np.sqrt(1 - z*z), i * np.pi * (3 - np.sqrt(5))
        direction = np.array([r*np.cos(a), r*np.sin(a), z])
        w = normals @ direction
        front = w > 0
        rays = np.tile(direction, (front.sum(), 1))
        hits[front] += w[front] * intersector.intersects_any(origins[front], rays)
        weights[front] += w[front]
    return np.rint(255 * (1 - .75 * hits / weights)).astype(np.uint8)


def prepare(item, data):
    mesh = trimesh.load(io.BytesIO(data), file_type='obj', force='mesh', process=False, skip_materials=True)
    item.update(sha256=sha(data), bytes=len(data), vertices=data.count(b'\nv '),
                triangles=len(mesh.faces), review='pending')
    mesh.merge_vertices(merge_tex=True, merge_norm=True)
    mesh.remove_unreferenced_vertices()
    check_mesh(mesh, item)
    item.update(bounds=mesh.bounds.tolist(), uniquePositions=len(mesh.vertices))
    if item['layer'] == 'muscle':
        reduced = reduce_muscle(mesh)
        check_mesh(reduced, item)
        delta = np.abs(reduced.bounds - mesh.bounds).max()
        error = abs(reduced.volume / mesh.volume - 1)
        check(delta < 1 and error < .01, f'Check reduction: {item["id"]}')
        item.update(maxBoundsChangeMm=float(delta), relativeVolumeChange=float(error))
        mesh = reduced
    item.update(outputTriangles=len(mesh.faces), outputVertices=len(mesh.vertices))
    return mesh


def export(source, read_member, output, hashes):
    output.mkdir(exist_ok=True, parents=True)
    index = selection(source)
    models = {}
    for view in ('right', 'left'):
        model = models[view] = {}
        for layer in ('bone', 'muscle'):
            meshes, ambient = {}, {}
            for fma, item in index.items():
                if item['side'] != view or item['layer'] != layer:
                    continue
                item['file'] = f'{STEM}/{fma}.obj'
                mesh = prepare(item, read_member(item['file']))
                if layer == 'bone':
                    if item['key'] == 'femur':
                        check(380 < mesh.extents[2] < 500, 'Check source scale')
                    ambient[fma] = ambient_visibility(mesh)
                mesh.vertices = mesh.vertices[:, [0, 2, 1]] * [.001, .001, -.001]
                meshes[fma] = mesh
            check(len(meshes) == (4 if layer == 'bone' else 12), 'Unexpected layer coverage')
            if layer == 'bone':
                model.update(camera_for(view, meshes, index))
                poster = projection(meshes, model)
                (output / f'{view}-poster.webp').write_bytes(poster)
                model['poster'] = dict(bytes=len(poster), sha256=sha(poster))
            glb = encode_glb(meshes, CREDIT, ambient)
            encoded = gzip.compress(glb, compresslevel=9, mtime=0) if layer == 'muscle' else glb
            extension = '.glb.gz' if layer == 'muscle' else '.glb'
            (output / (view + '-' + layer + extension)).write_bytes(encoded)
            model[layer] = dict(bytes=len(encoded), sha256=sha(encoded), glbBytes=len(glb),
                                glbSha256=sha(glb), triangles={f: len(m.faces) for f, m in meshes.items()})
            print(view, layer, sum(model[layer]['triangles'].values()), len(glb), len(encoded), flush=True)
        check(sum(model[k]['bytes'] for k in ('bone', 'muscle', 'poster')) <= 5_000_000, 'Size limit')
    manifest = dict(version='1.0', dataset='BodyParts3D 3.0', archive='20110915', reductionPercent=95,
                    source=SOURCE, credit=CREDIT, license='https://creativecommons.org/licenses/by/4.0/',
                    notice=SOURCE + 'README_e.html#Sec3', inputs=hashes, review='pending',
                    transform='XYZ to (X,Z,-Y) / 1000. Millimetre scale inferred from bounds. No mirroring.',
                    processing='Merge coincident vertices. Retain all bone faces. Per-bone ambient visibility '
                               '(128 rays). Muscle QEM target 26% with topology and normal preservation, gzip.',
                    models=models, parts=list(index.values()))
    (output / 'manifest.json').write_text(json.dumps(manifest, ensure_ascii=False, indent=2) + '\n',
                                          encoding='utf8', newline='\n')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('source', type=Path)
    parser.add_argument('--out', type=Path, required=True)
    args = parser.parse_args()
    check('CC BY 4.0' in (args.source / FILES[0]).read_text(encoding='utf8'), 'Check official license')
    hashes = {}
    for name in FILES:
        with (args.source / name).open('rb') as stream:
            hashes[name] = hashlib.file_digest(stream, 'sha256').hexdigest()
    with zipfile.ZipFile(args.source / FILES[-1]) as archive:
        check(len(set(archive.namelist())) == len(archive.namelist()), 'Duplicate ZIP members')
        export(args.source, archive.read, args.out, hashes)

"""Verify the published SPL VTKs against the paired segmentation and export a left knee.

Usage: python scripts/anatomy/spl.py /outside/repo/atlas.zip /outside/repo/License.txt
Neither the scans nor the book are part of the site or the source tree.
"""
import argparse
import gzip
import io
import json
import re
import zipfile
from pathlib import Path

import numpy as np
import pymeshlab as ml
import trimesh

from convert import HERE, check, encode_glb, projection, sha

REV = 'b8cb94143b88775671737e5bcad7783120ea5066'
ORIGIN = 'https://github.com/mhalle/spl-knee-atlas'
HASH = '77bf29363f0659068ad72b9604adbc4030b1b8ba9a2c5f0ed28c4e9b626fa0a3'
TERMS = '03fc5cd907e5c2004ce199d66318d32a08fa2de2b5b28bee184edda6307d0b86'
SOURCE = 'https://www.openanatomy.org/atlas-pages/atlas-spl-knee.html'
CREDIT = ('SPL Knee Atlas, September 2015. Jen Richolt, Marianna Jakab, Ron Kikinis. '
          'Surgical Planning Laboratory, Brigham and Women’s Hospital. '
          'Modified educational visualization: VTK to indexed glTF, rigid axis/unit '
          'conversion, optional reduced display mesh. Research only. No clinical use.')
PREFACE = ('All or portions of this licensed product (such portions are the "Software") '
           'have been obtained under license from The Brigham and Women\'s Hospital, Inc. '
           'and are subject to the following terms and conditions:')
# Netter plate numbers are cross-references, never geometry sources.
INDEX = {
    'bone': {95: ('股骨', 497), 96: ('胫骨', 497), 97: ('腓骨', 497), 98: ('髌骨', 494)},
    'cartilage': {83: ('股骨关节软骨', 498), 84: ('胫骨外侧关节软骨', 495),
                  85: ('胫骨内侧关节软骨', 495), 86: ('髌骨关节软骨', 498)},
    'meniscus': {81: ('外侧半月板', 495), 82: ('内侧半月板', 495)},
    'ligament': {31: ('前交叉韧带', 496, 'ACL 前十字韧带'), 32: ('后交叉韧带', 496, 'PCL 后十字韧带'),
                 33: ('腓侧副韧带', 496, 'LCL FCL 外侧副韧带'), 34: ('胫侧副韧带', 496, 'MCL 内侧副韧带'),
                 35: ('髌韧带', 494, '髌腱 patellar tendon')},
    'pad': {9: ('髌下脂肪体', 498, '髌下脂肪垫 Hoffa')},
    'tendon': {41: ('大收肌腱', 498), 42: ('股二头肌腱', 493), 43: ('髂胫束', 493, 'ITB'),
               44: ('腘肌腱', 496), 46: ('比目鱼肌腱', None), 47: ('半腱肌腱', 493), 48: ('股薄肌腱', 493)},
    'muscle': {12: ('股外侧肌', 493), 13: ('股内侧肌', 493), 15: ('股二头肌', 497),
               16: ('半膜肌', 497), 17: ('半腱肌', 497), 18: ('股薄肌', 497),
               19: ('缝匠肌', 497), 20: ('腓肠肌内侧头', 497), 21: ('腓肠肌外侧头', 497),
               22: ('腘肌', 497), 23: ('比目鱼肌', 493), 24: ('胫骨前肌', 493),
               25: ('趾长伸肌', 494), 26: ('腓骨长肌', 493, 'fibularis longus')},
    'vessel': {71: ('腘动脉', 499), 72: ('腘静脉', 492), 73: ('膝上内侧动脉', 499),
               74: ('膝上外侧动脉', 499), 75: ('膝中动脉', 499), 77: ('大隐静脉', 492), 78: ('小隐静脉', 471)},
    'nerve': {61: ('腓总神经', 493, 'common fibular nerve'), 62: ('胫神经', 528, 'tibial nerve'),
              63: ('胫神经肌支', 505), 64: ('腓肠内侧皮神经', 528)},
}


def vtk(data):
    """Read binary VTK 4 strips. Winding parity restarts at each strip."""
    header = re.search(rb'BINARY\nDATASET POLYDATA\nPOINTS (\d+) float\n', data)
    check(header and header.start() < 90, 'Unexpected VTK')
    xyz = np.frombuffer(data, '>f4', int(header[1])*3, header.end()).reshape(-1, 3)
    offset = header.end() + xyz.nbytes
    cell = re.compile(rb'\nTRIANGLE_STRIPS (\d+) (\d+)\n').match(data, offset)
    check(cell, 'Not a strip model')
    records = np.frombuffer(data, '>i4', int(cell[2]), cell.end())
    starts, pos = [], 0
    while pos < len(records):
        size = int(records[pos])
        check(size >= 3, 'Empty strip')
        starts.append(pos)
        pos += size + 1
    check(pos == len(records) and len(starts) == int(cell[1]), 'Broken VTK')
    offsets = np.arange(pos) - np.repeat(starts, records[starts]+1)
    last = np.flatnonzero(offsets >= 3)
    odd = (offsets[last] % 2 == 0).astype(int)
    triangles = np.column_stack([records[last-2+odd], records[last-1-odd], records[last]])
    check(triangles.min() >= 0 and triangles.max() < len(xyz) and np.isfinite(xyz).all(), 'Invalid VTK indices')
    mesh = trimesh.Trimesh(xyz, triangles, process=False)
    valid = (mesh.area_faces > 0) & mesh.unique_faces()
    mesh.update_faces(valid)
    mesh.remove_unreferenced_vertices()
    # The finite scan has open vessels and cut muscle ends. Their signed
    # volume is meaningless. Compare triangle direction to published normals.
    header = re.search(rb'NORMALS Normals float\n', data)
    normals = np.frombuffer(data, '>f4', xyz.size, header.end()).reshape(-1, 3)
    dot = np.sum(normals[triangles[valid]].mean(axis=1) * mesh.face_normals, axis=1)
    agreement = float((dot > 0).mean())
    check(agreement > .99, 'Unexpected strip winding')
    return mesh, len(triangles) - len(mesh.faces), agreement


def verify_grid(raw):
    header, compressed = raw.split(b'\n\n', 1)
    check(b'space: left-posterior-superior' in header and b'sizes: 512 512 119' in header and
          b'endian: little' in header and b'encoding: gzip' in header, 'New segmentation')
    return np.frombuffer(gzip.decompress(compressed), '<i2').reshape(119, 512, 512)


def coverage(xyz, image, number):
    # RAS (VTK) -> LPS (NRRD) -> voxel grid. The segmentation has its own spacing.
    voxels = np.rint(xyz * [-1., 1., 1.] / [.27734019657873127, .27734019657873127, 1.]
                     + [255.5, 255.5, 59]).astype(int)
    check((voxels >= 0).all() and (voxels < [512, 512, 119]).all(), 'Outside segmentation')
    hit = np.zeros(len(xyz), bool)
    for offset in np.ndindex(3, 3, 3):
        x, y, z = np.clip(voxels + offset - 1, 0, [511, 511, 118]).T
        hit |= image[z, y, x] == number
    check(hit.mean() > .99, f'Label/position mismatch: {number}')
    return round(float(hit.mean()), 6)


def mobile(mesh, ratio=.15):
    ms = ml.MeshSet()
    ms.add_mesh(ml.Mesh(np.asarray(mesh.vertices), np.asarray(mesh.faces, dtype=np.int32)))
    ms.apply_filter('meshing_decimation_quadric_edge_collapse',
        targetfacenum=max(1300, round(len(mesh.faces)*ratio)), preservetopology=True,
        preservenormal=True, autoclean=False, optimalplacement=True, qualitythr=.4)
    result = ms.current_mesh()
    small = trimesh.Trimesh(result.vertex_matrix(), result.face_matrix(), process=False)
    check(len(small.faces) and np.isfinite(small.vertices).all(), 'Bad display mesh')
    ms.add_mesh(ml.Mesh(np.asarray(mesh.vertices)))
    ms.apply_filter('compute_scalar_by_distance_from_another_mesh_per_vertex', measuremesh=1, refmesh=0, signeddist=False)
    errors = ms[1].vertex_scalar_array()
    check(np.isfinite(errors).all(), 'Mesh distance')
    return small, [round(float(v), 6) for v in np.percentile(errors, [95, 100])]


def gltf(mesh):
    # Proper rotation (det +1): RAS millimetres -> right-handed Y-up, front +Z.
    xyz = mesh.vertices[:, [0, 2, 1]] * [-.001, .001, .001]
    return trimesh.Trimesh(xyz, mesh.faces, process=False)


def publish(out, layer, meshes, notice, quality):
    raw = encode_glb(meshes, notice)
    loaded = trimesh.load(io.BytesIO(raw), file_type='glb', force='scene', process=False)
    errors = {}
    for key, source in meshes.items():
        obj = loaded.geometry[loaded.graph[key][1]]
        check(np.array_equal(obj.faces, source.faces), 'Index change')
        error = float(np.linalg.norm(obj.vertices - source.vertices, axis=1).max()*1000)
        check(error < .00001, 'Conversion error')
        errors[key] = error
    data = gzip.compress(raw, compresslevel=9, mtime=0)
    name = f'{quality}-{layer}.glb.gz'
    (out/name).write_bytes(data)
    return dict(file=name, bytes=len(data), sha256=sha(data), glbBytes=len(raw), glbSha256=sha(raw),
                triangles={k: len(v.faces) for k, v in meshes.items()}, maxFloatErrorMm=max(errors.values()))


def sections(grid, out, notice):
    # Exact label runs, no MRI intensities. Slicer LPS volume: increasing X
    # towards the left, increasing row towards the front, bottom row inferior.
    # A camera looking from the left sees anterior on the left of the image.
    columns = list(range(84, 429, 4))
    allowed = [number for ids in INDEX.values() for number in ids]
    planes = []
    for column in columns:
        labels = grid[:, ::-1, column].ravel()
        labels = np.where(np.isin(labels, allowed), labels, 0)
        start = np.r_[0, np.flatnonzero(np.diff(labels)) + 1]
        runs = start * 128 + labels[start]
        check(np.array_equal(labels, np.repeat(runs % 128, np.diff(np.r_[start, labels.size]))), 'RLE')
        planes.append(runs.tolist())
    payload = dict(notice=notice, width=512, height=119, spacingMm=.27734019657873127,
                   columns=columns, encoding='start pixel * 128 + SPL label. Column order: medial to lateral.',
                   planes=planes)
    name = 'sagittal.json'
    data = (json.dumps(payload, separators=(',', ':')) + '\n').encode()
    (out/name).write_bytes(data)
    return dict(file=name, sha256=sha(data), bytes=len(data), columns=columns)


def build(args):
    out = args.out
    out.mkdir(exist_ok=True, parents=True)
    check(sha(args.archive.read_bytes()) == HASH and sha(args.license.read_bytes()) == TERMS, 'Check upstream change')
    license_text = args.license.read_text(encoding='utf8')
    notice = '\n\n'.join([CREDIT, SOURCE, ORIGIN+'/tree/'+REV, PREFACE, license_text[license_text.index('PART B.'):]])
    (out/'NOTICE.txt').write_text(notice, encoding='utf8', newline='\n')
    source = zipfile.ZipFile(args.archive)

    def read(path):
        return source.read('spl-knee-atlas-' + REV + '/' + path)

    table = {int(r.split()[0]): r.split()[1] for r in read('Data/knee.ctbl').decode().splitlines() if r[0].isdigit()}
    hierarchy = {r.get('source') for r in json.loads(read('atlasStructure.json'))}
    scan = read('Data/I.nrrd').split(b'\n\n', 1)[0]
    check(b'512 512 120' in scan and b'0.27344000000000002' in scan, 'New MRI')
    grid = verify_grid(read('Data/seg.nrrd'))
    check(len(table) == 48 and '3D Slicer License' in read('LICENSE.md').decode(), 'Check license or names')
    parts, centers = [], {}
    camera = dict(center=[0., 0., -.005], width=.145, height=.1536)
    manifest = dict(version='1.0', review='pending', dataset='SPL Knee Atlas 2015-09', side='left',
                    source=SOURCE, repository=ORIGIN, commit=REV, archiveSha256=HASH,
                    terms='https://github.com/Slicer/Slicer/blob/main/License.txt', termsSha256=TERMS,
                    notice=notice, noticeSha256=sha(notice.encode()), scanSpacingMm=[.27344, .27344, 1],
                    labelSpacingMm=[.27734019657873127, .27734019657873127, 1],
                    transform='Slicer RAS mm -> glTF (-R,S,A) / 1000. No registration or mirroring.',
                    processing='VTK strips to indexed triangles. Remove exact degenerate/duplicate faces. '
                               'Native keeps all other faces. Mobile QEM 15%, minimum 1300 faces. '
                               'segMatch: fraction of vertices within 1 voxel per axis of matching label after rounding. '
                               'mobileErrorMm: source vertex to mobile triangle, P95 and max.',
                    inputs={p: sha(read(p)) for p in ['LICENSE.md', 'atlasStructure.json', 'Data/knee.ctbl', 'Data/seg.nrrd']},
                    sagittal=sections(grid, out, notice), parts=parts, mobile=dict(camera), native=dict(camera))
    for layer, entries in INDEX.items():
        full, preview = {}, {}
        for number, (zh, plate, *aliases) in entries.items():
            name = table[number]
            key = 'SPL' + str(number)
            path = f'Data/Model_{number}_{name}.vtk'
            check(path in hierarchy, path)
            raw = read(path)
            mesh, omitted, agreement = vtk(raw)
            match = coverage(mesh.vertices, grid, number)
            centers[number] = mesh.vertices.mean(0)
            small, error = mobile(mesh)
            full[key], preview[key] = gltf(mesh), gltf(small)
            parts.append(dict(id=key, label=number, key=name, en=name.replace('_', ' '), zh=zh, plate=plate,
                              aliases=' '.join(aliases), side='left', layer=layer, region='膝关节',
                              file=path, sha256=sha(raw), review='pending', segMatch=match, normalMatch=agreement,
                              vertices=len(mesh.vertices), triangles=len(mesh.faces), removed=omitted,
                              surfaceMm2=round(mesh.area, 4), boundsRAS=mesh.bounds.tolist(),
                              consistent=bool(mesh.is_winding_consistent), mobileConsistent=bool(small.is_winding_consistent),
                              nonManifoldEdges=int((np.bincount(mesh.edges_unique_inverse) > 2).sum()),
                              mobileNonManifoldEdges=int((np.bincount(small.edges_unique_inverse) > 2).sum()),
                              openEdges=int((np.bincount(mesh.edges_unique_inverse) == 1).sum()),
                              mobileTriangles=len(small.faces), mobileErrorMm=error))
        manifest['native'][layer] = publish(out, layer, full, notice, 'native')
        manifest['mobile'][layer] = publish(out, layer, preview, notice, 'mobile')
        if layer == 'bone':
            poster = projection(preview, camera)
            (out/'poster.webp').write_bytes(poster)
            manifest['poster'] = dict(file='poster.webp', bytes=len(poster), sha256=sha(poster))
        print(layer, sum(len(m.faces) for m in full.values()), manifest['mobile'][layer]['bytes'], flush=True)
    check(set(table) == {p['label'] for p in parts} and len(parts) == 48, 'Missing structure')
    check(all(centers[a][0] < centers[b][0] for a, b in [(97, 96), (81, 82), (33, 34), (84, 85), (12, 13)])
          and centers[98][1] > centers[95][1] > centers[71][1] and centers[95][2] > centers[96][2],
          'Not a left knee in RAS')
    (out/'manifest.json').write_text(json.dumps(manifest, ensure_ascii=False, indent=2) + '\n', encoding='utf8', newline='\n')


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('archive', type=Path)
    parser.add_argument('license', type=Path)
    parser.add_argument('--out', type=Path, default=HERE.parents[1]/'content'/'anatomy'/'spl')
    build(parser.parse_args())

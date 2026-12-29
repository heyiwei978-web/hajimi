"""Build only the missing UM right lower limb surfaces. Run after context.py
using the same source ZIP, Python and MeshLab versions. Never combine with SPL.
"""
import gzip
import io
import json
import sys
import zipfile
from pathlib import Path

import numpy as np
import trimesh

from context import CREDIT, DOI, HASH, LICENSE, OUT
from convert import check, encode_glb, sha
from spl import mobile

# Archive spellings (including typos) identify actual STL members, not UI labels.
# IDs 1–32 already live in context.glb. Do not re-export or mirror those surfaces.
INDEX = {
    'Bone': [('Pelvis', '骨盆（右侧）'), ('Talus', '距骨'), ('Calcaneus', '跟骨'),
             ('Navicular', '足舟骨'), ('Cuboid', '骰骨'), ('Medial Cuneiform', '内侧楔骨'),
             ('Intermediate Cuneiform', '中间楔骨'), ('Lateral Cuneiform', '外侧楔骨'),
             ('Phalanges', '前足骨群（合并标签）')],
    'Cartilage': [('Femur Head', '股骨头软骨')],
    'Muscle': [('Gluteus Maximus', '臀大肌'), ('Gluteus Medius', '臀中肌'),
               ('Gluteus Minimus', '臀小肌'), ('Illiacus', '髂肌'), ('Psoas Major', '腰大肌'),
               ('Tensor Fasciae Latae', '阔筋膜张肌'), ('Piriformis', '梨状肌'),
               ('Obturator Internus', '闭孔内肌'), ('Obturator Externus', '闭孔外肌'),
               ('Superior Gemellus', '上孖肌'), ('Inferior Gemellus', '下孖肌'),
               ('Quadratis Femoris', '股方肌'), ('Pectineus', '耻骨肌'), ('Adductor Brevis', '短收肌'),
               ('Adductor Longus', '长收肌'), ('Tibialis Posterior', '胫骨后肌'),
               ('Extensor Hallucis Longus', '拇长伸肌'), ('Flexor Hallucis Longus', '拇长屈肌'),
               ('Flexor Digitorum Longus', '趾长屈肌'), ('Abductor Digiti Minimi', '小趾展肌'),
               ('Abductor Hallucis', '拇展肌'), ('Extensor Digitorum Brevis', '趾短伸肌'),
               ('Flexor Digitorum Brevis', '趾短屈肌'), ('Quadratus Plantae', '足底方肌')],
    'Tendon': [('Archilles', '跟腱')]
}
NAMES = {'Archilles': 'Achilles tendon', 'Illiacus': 'Iliacus',
         'Quadratis Femoris': 'Quadratus femoris', 'Femur Head': 'Femoral head cartilage',
         'Phalanges': 'Forefoot (Phalanges, grouped)', 'Pelvis': 'Right hemipelvis'}


def clean(mesh):
    keep = mesh.area_faces > 0
    mesh.update_faces(keep)
    mesh.remove_unreferenced_vertices()
    return int((~keep).sum())


def build(archive):
    base = json.loads((OUT / 'manifest.json').read_text('utf8'))
    check(sha(archive.read_bytes()) == HASH == base['archiveSha256'], 'Unexpected UM dataset')
    check(len(base['parts']) == 32 and sha((OUT / base['model']['file']).read_bytes()) == base['model']['sha256'], 'Rebuild context first')
    parts, meshes = [], {}
    with zipfile.ZipFile(archive) as z:
        paths = {p.split('/')[-1].replace(' .stl', '.stl'): p for p in z.namelist() if p.endswith('.stl')}
        check(len(paths) == 67, 'UM source surface count')
        for layer, entries in INDEX.items():
            for en, zh in entries:
                path = paths[f'Segmentation_{layer}_{en}.stl']
                raw = z.read(path)
                check(b'SPACE=LPS' in raw[:80], path)
                mesh = trimesh.load(io.BytesIO(raw), file_type='stl', process=False)
                mesh.merge_vertices(merge_norm=True)
                faces = len(mesh.faces)
                removed = clean(mesh)
                check(mesh.is_winding_consistent and mesh.volume > 0, path)
                ratio = .30 if layer == 'Bone' else .16
                small, error = mobile(mesh, ratio) if faces > 4000 and layer != 'Cartilage' else (mesh, [0, 0])
                # Keep more of thin, branching surfaces when the vertex check warrants it.
                if error[1] >= .3:
                    small, error = mobile(mesh, .30)
                out = trimesh.Trimesh(small.vertices[:, [0, 2, 1]] * [.001, .001, -.001], small.faces, process=False)
                removed += clean(out)
                key = 'UM' + str(len(parts)+33)
                print(key, zh, faces, len(out.faces), error, flush=True)
                check(error[1] < .5 and out.is_winding_consistent, path)
                check(mesh.body_count == out.body_count, f'Component loss in {path}')
                meshes[key] = out
                parts.append(dict(id=key, zh=zh, en=NAMES.get(en, en), layer=layer.lower(), side='right',
                                  file=path, sha256=sha(raw), review='pending', boundsLPS=mesh.bounds.tolist(),
                                  sourceTriangles=faces, triangles=len(out.faces), components=out.body_count,
                                  removedZeroArea=removed, vertexErrorMm=error))
    check({p['file'] for p in base['parts'] + parts} == set(paths.values()), 'Missing/duplicate source')
    check(meshes['UM38'].centroid[0] > meshes['UM40'].centroid[0], 'Right cuneiforms expected')
    check(meshes['UM35'].centroid[2] < meshes['UM41'].centroid[2], 'Posterior heel expected')
    glb = encode_glb(meshes, CREDIT)
    data = gzip.compress(glb, compresslevel=9, mtime=0)
    total = len(data) + base['model']['bytes']
    print(len(data), 'bytes,', total, 'with shared geometry')
    check(total <= 5000000, 'Combined leg over budget')
    record = dict(review='pending', side='right', license=LICENSE, source=DOI, notice=CREDIT,
                  file=base['file'], archiveSha256=HASH, transform=base['transform'],
                  shared=dict(manifest='manifest.json', sha256=base['model']['sha256']),
                  processing='Zero-area triangles removed. Above 4000 triangles except cartilage: QEM target '
                             '30% bone, 16% other, minimum 1300, retry 30% at 0.3 mm. Preserve topology and normals. '
                             '95th percentile and maximum distance of source vertices to output surface in mm. '
                             'No reconstruction of missing tissue. Phalanges is one source label.',
                  model=dict(file='leg.glb.gz', bytes=len(data), glbBytes=len(glb), sha256=sha(data),
                             glbSha256=sha(glb)), parts=parts)
    (OUT / 'leg.glb.gz').write_bytes(data)
    (OUT / 'leg.json').write_text(json.dumps(record, ensure_ascii=False, indent=2)+'\n', encoding='utf8', newline='\n')


if __name__ == '__main__':
    build(Path(sys.argv[1]))

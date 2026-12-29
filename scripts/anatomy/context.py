"""Export the UM right-knee context independently. No registration to SPL.

python scripts/anatomy/context.py /outside/Final-Model-STL-files.zip
Use the SPL converter environment. Raw images and segmentations are not read.
"""
import gzip
import io
import json
import sys
import zipfile
from pathlib import Path

import numpy as np
import trimesh

from convert import check, encode_glb, sha, HERE
from spl import mobile

OUT = HERE.parents[1] / 'content' / 'anatomy' / 'context'
HASH = '0c6c7fa81329dba949e00c7d99de37afef0352368eb5b386eb8034ec0b66ec86'
DOI = 'https://doi.org/10.22452/RD/5T6TZ7'
LICENSE = 'https://creativecommons.org/licenses/by/4.0/'
CREDIT = ('Jeevaraaj N Vivekanandan and Juliana Binti Usman, 2026. A Three-Dimensional '
          'Lower Extremity Musculoskeletal Geometry Model of An Asian Male. '
          'Universiti Malaya, ' + DOI + '. CC BY 4.0 ' + LICENSE + '. '
          'Selected right lower limb STL surfaces, reoriented and reduced for teaching. '
          'No registration to another subject.')
INDEX = {
    'Bone': [('Femur', '股骨'), ('Tibia', '胫骨'), ('Fibula', '腓骨'), ('Patella', '髌骨')],
    'Cartilage': [('Femur Distal', '股骨远端软骨'), ('Patella', '髌骨软骨'), ('Tibia', '胫骨软骨')],
    'Meniscus': [('Knee', '半月板（合并标签）')],
    'Ligament': [('ACL', '前交叉韧带'), ('PCL', '后交叉韧带'), ('LCL', '腓侧副韧带'),
                 ('MCL', '胫侧副韧带'), ('Patella', '髌韧带')],
    'Tendon': [('Quadriceps', '股四头肌腱')],
    'Muscle': [('Bicep Femoris Longhead', '股二头肌长头'), ('Bicep Femoris Shorthead', '股二头肌短头'),
               ('Rectus Femoris', '股直肌'), ('Vastus Intermedius', '股中间肌'),
               ('Vastus Lateralis', '股外侧肌'), ('Vastus Medialis', '股内侧肌'),
               ('Adductor Magnus', '大收肌'), ('Gracilis', '股薄肌'), ('Sartorius', '缝匠肌'),
               ('Semimembranosus', '半膜肌'), ('Semitendinosus', '半腱肌'),
               ('Gastrocnemius Lateral', '腓肠肌外侧头'), ('Gastrocnemius Medial', '腓肠肌内侧头'),
               ('Popliteus', '腘肌'), ('Soleus', '比目鱼肌'), ('Tibialis Anterior', '胫骨前肌'),
               ('Peroneus Longus', '腓骨长肌'), ('Extensor Digitorum Longus', '趾长伸肌')]
}


def build(archive):
    check(sha(archive.read_bytes()) == HASH, 'Unexpected UM dataset')
    OUT.mkdir(exist_ok=True)
    parts, meshes = [], {}
    with zipfile.ZipFile(archive) as z:
        paths = {p.split('/')[-1].replace(' .stl', '.stl'): p for p in z.namelist()}
        for layer, entries in INDEX.items():
            for en, zh in entries:
                path = paths[f'Segmentation_{layer}_{en}.stl']
                raw = z.read(path)
                check(b'SPACE=LPS' in raw[:80], path)
                mesh = trimesh.load(io.BytesIO(raw), file_type='stl', process=False)
                mesh.merge_vertices(merge_norm=True)
                check(mesh.is_winding_consistent and mesh.volume > 0, path)
                # LPS mm -> left/up/anterior in metres. det +1, no mirror.
                small, error = mobile(mesh) if layer in ('Bone', 'Muscle') and len(mesh.faces) > 16000 else (mesh, [0, 0])
                out = trimesh.Trimesh(small.vertices[:, [0, 2, 1]]*[.001, .001, -.001],
                                      small.faces, process=False)
                # Exact zero-area faces from repeated STL vertices do not
                # contribute a surface. Do not smooth or fill any holes.
                keep = out.area_faces > 0
                removed = int((~keep).sum())
                out.update_faces(keep)
                out.remove_unreferenced_vertices()
                key = 'UM' + str(len(parts)+1)
                print(key, zh, len(out.faces), error)
                check(error[1] < .5 and out.is_winding_consistent, path)
                meshes[key] = out
                parts.append(dict(id=key, zh=zh, en=en + ' ' + layer.lower() if layer not in ('Bone', 'Muscle') else en,
                                  side='right', review='pending', layer=layer.lower(), file=path, sha256=sha(raw),
                                  boundsLPS=mesh.bounds.tolist(), sourceTriangles=len(mesh.faces),
                                  triangles=len(out.faces), removedZeroArea=removed, vertexErrorMm=error))
    check(meshes['UM3'].centroid[0] < meshes['UM2'].centroid[0], 'Right fibula expected')
    check(meshes['UM4'].centroid[2] > meshes['UM1'].centroid[2], 'Anterior patella expected')
    raw = encode_glb(meshes, CREDIT)
    data = gzip.compress(raw, compresslevel=9, mtime=0)
    check(len(data) < 5000000, 'Over budget')
    record = dict(review='pending', side='right', license=LICENSE, source=DOI, notice=CREDIT,
                  file='https://researchdata.um.edu.my/api/access/datafile/596', archiveSha256=HASH,
                  transform='3D Slicer STL LPS mm to (L,S,-P)/1000 metres. No registration.',
                  processing='Identical vertices merged. Zero-area triangles removed. Bone/muscle over 16000 faces: QEM 15%, topology and normal preservation. '
                             'Error is 95th percentile and maximum distance, reduced vertices to source, in mm.',
                  model=dict(file='context.glb.gz', bytes=len(data), glbBytes=len(raw),
                             sha256=sha(data), glbSha256=sha(raw)), parts=parts)
    (OUT / 'context.glb.gz').write_bytes(data)
    (OUT / 'manifest.json').write_text(json.dumps(record, ensure_ascii=False, indent=2)+'\n',
                                       encoding='utf8', newline='\n')
    print(len(data), 'bytes')


if __name__ == '__main__':
    build(Path(sys.argv[1]))

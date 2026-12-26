"""Report face density in homologous left knee slabs, plus visible surfaces.

python scripts/anatomy/compare.py /path/to/BodyParts3D_3.0_obj_95.zip
Requires the conversion environment. Sources are never registered to each other.
"""
import gzip
import io
import json
import sys
import zipfile

import numpy as np
import trimesh
from trimesh.ray.ray_pyembree import RayMeshIntersector

from convert import HERE, check, sha

ROOT = HERE.parents[1] / 'content' / 'anatomy'
# Same anatomical labels only. Exclude the biceps: two heads vs one combined mesh.
PAIRS = {
    'bone': [(24475, 95), (24478, 96), (24481, 97), (24487, 98)],
    'muscle': [(38931, 12), (38933, 13), (22355, 19), (22449, 16),
               (22592, 22), (45958, 20), (45961, 21)],
    'tract': [(58777, 43)], 'semitendinosus': [(22359, 17)]
}


def load(paths):
    result = {}
    for path in paths:
        raw = path.read_bytes()
        if path.suffix == '.gz':
            raw = gzip.decompress(raw)
        scene = trimesh.load(io.BytesIO(raw), file_type='glb', force='scene', process=False)
        for key in scene.graph.nodes_geometry:
            transform, geom = scene.graph[key]
            check(key not in result and np.allclose(transform, np.eye(4)), key)
            result[key] = scene.geometry[geom].apply_scale(1000.)
    return result


def visible(meshes, center, direction):
    # Fixed orthographic window in mm. Count only frontmost triangles hit by
    # a pixel-centre ray. No shadows, overlays or back-face culling.
    whole = trimesh.util.concatenate(list(meshes.values()))
    boundaries = np.cumsum([len(m.faces) for m in meshes.values()])
    rays = RayMeshIntersector(whole)
    pixels = (np.arange(1024) + .5 - 512) * .15
    x, y = np.meshgrid(pixels, pixels)
    origins = np.column_stack([x.ravel(), y.ravel(), np.full(x.size, 500 * direction)]) + center
    first = rays.intersects_first(origins, np.tile([0., 0., -direction], (x.size, 1)))
    faces = np.unique(first[first >= 0])
    return dict(triangles=len(faces), structures=len(np.unique(np.searchsorted(boundaries, faces, side='right'))))


def report(meshes, prefix, view=False):
    def mesh(pair):
        return meshes[prefix + str(pair[int(prefix == 'SPL')])]

    femur, tibia, _, _ = map(mesh, PAIRS['bone'])
    level = float((femur.bounds[0, 1] + tibia.bounds[1, 1])/2)
    totals = {}
    for name, pairs in PAIRS.items():
        n, area = 0, 0.
        for pair in pairs:
            surface = mesh(pair)
            inside = np.abs(surface.triangles_center[:, 1] - level) <= 42
            n += int(inside.sum())
            area += float(surface.area_faces[inside].sum())
        totals[name] = [n, round(area, 3), round(n / area, 5) if area else None]
    print('joint level', round(level, 3), 'centroid +/-42 mm [faces, area, faces/mm²]', totals, flush=True)
    if view:
        center = tibia.bounds.mean(axis=0)
        center[1] = level
        print('front and back', [visible(meshes, center, s) for s in [1, -1]], flush=True)


if __name__ == '__main__':
    detail = json.loads((ROOT/'detail/manifest.json').read_text(encoding='utf8'))
    source = {}
    with zipfile.ZipFile(sys.argv[1]) as archive:
        for item in detail['parts']:
            if item['side'] != 'left':
                continue
            data = archive.read(item['file'])
            check(sha(data) == item['sha256'], item['file'])
            raw = trimesh.load(io.BytesIO(data), file_type='obj', force='mesh', process=False, skip_materials=True)
            raw.vertices = raw.vertices[:, [0, 2, 1]]*[1., 1., -1.]
            source[item['id']] = raw
    print('3.0 OBJ')
    report(source, 'FMA')
    print('3.0 published')
    report(load((ROOT/'detail').glob('left-*.glb*')), 'FMA', True)
    for kind in ('mobile', 'native'):
        print('SPL', kind)
        report(load((ROOT/'spl').glob(kind+'-*.glb.gz')), 'SPL', True)

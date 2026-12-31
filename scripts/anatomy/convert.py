"""Prepare an unreviewed teaching subset of a local, unmodified BodyParts3D 4.0 archive."""
import argparse
import csv
import hashlib
import io
import json
import re
import struct
import zipfile
from pathlib import Path

import fast_simplification
import numpy as np
import trimesh
from PIL import Image

HERE = Path(__file__).resolve().parent
CREDIT = 'BodyParts3D, © The Database Center for Life Science licensed under CC Attribution 4.0 International'
SOURCE = 'https://dbarchive.biosciencedbc.jp/data/bodyparts3d/LATEST/'


def sha(data):
    return hashlib.sha256(data).hexdigest()


def check(condition, message):
    if not condition:
        raise ValueError(message)


def rows(file):
    with file.open(encoding='utf-8-sig', newline='') as stream:
        reader = csv.reader(stream, delimiter='\t')
        header = next(reader)
        check(len(header) == 3, f'Unexpected columns in {file}: {header}')
        for row in reader:
            if row:
                yield [value.strip() for value in row]


def resolve(source, selection):
    # IS-A includes the thigh and calf muscles. BP identifiers from PART-OF
    # are not interchangeable, even where both trees point to the same FJ.
    tree = 'isa'
    files = [source / f'{tree}_{suffix}' for suffix in
             ('parts_list_e.txt', 'element_parts.txt', 'BP3D_4.0_obj_99.zip')]
    concepts = {}
    for fma, bp, en in rows(files[0]):
        check(fma not in concepts, f'Ambiguous concept {fma}')
        concepts[fma] = (bp, en)
    elements = {}
    for fma, name, element in rows(files[1]):
        elements.setdefault(fma, []).append(element)
    used = set()
    resolved = []
    with zipfile.ZipFile(files[2]) as archive:
        names = {}
        for name in archive.namelist():
            if name.lower().endswith('.obj'):
                key = Path(name).stem
                check(key not in names, f'Ambiguous OBJ {key}')
                names[key] = name
        for item in selection:
            fma = item['id']
            bp, en = concepts[fma]
            check(bp == item['representation'] and en == item['en'], f'Index changed: {fma}')
            ids = elements.get(fma, [])
            check(ids, f'No ELEMENT mapping: {fma}')
            if 'expectedElement' in item:
                check(ids == [item['expectedElement']], f'Unexpected ELEMENT: {fma} {ids}')
            meshes, sources = [], []
            for element in sorted(ids):
                check(element not in used, f'Duplicate ELEMENT {element}')
                used.add(element)
                path = names[element]
                data = archive.read(path)
                header = data[:1500].decode('utf-8', errors='replace')
                fields = dict(re.findall(r'^# ([^:\n]+?)\s*:\s*([^\n]*)', header, re.M))
                check(fields.get('File ID') == element and 'Bounds(mm)' in fields, f'Unexpected metadata in {path}')
                if item.get('expectedElement'):
                    check(fields.get('Concept ID') == fma and fields.get('Representation ID') == bp,
                          f'Knee OBJ header mismatch: {path}')
                mesh = trimesh.load(io.BytesIO(data), file_type='obj', force='mesh',
                                    skip_materials=True, process=False)
                mesh.merge_vertices(merge_tex=True, merge_norm=True)
                mesh.remove_unreferenced_vertices()
                check(len(mesh.faces) and np.isfinite(mesh.vertices).all(), f'Invalid OBJ: {path}')
                reported = np.array([float(x) for x in re.findall(r'-?\d+\.\d+', fields['Bounds(mm)'])])
                check(reported.size == 6 and np.allclose(reported, mesh.bounds.ravel(), atol=1.5),
                      f'Unexpected millimeter bounds in {path}')
                meshes.append(mesh)
                sources.append(dict(element=element, file=path, sha256=sha(data),
                                    concept=fields.get('Concept ID'), representation=fields.get('Representation ID'),
                                    triangles=len(mesh.faces), bounds=mesh.bounds.tolist()))
            source_mesh = trimesh.util.concatenate(meshes)
            print(fma, bp, en, len(ids), len(source_mesh.faces), source_mesh.bounds.round(1).tolist())
            resolved.append((dict(item, sources=sources, review='pending'), meshes))
    bones = {src['element'] for item, _ in resolved if item['layer'] == 'bone' for src in item['sources']}
    check(set(elements['FMA5018']) <= bones, 'Overview missing a bone-organ element')
    return resolved, {p.name: sha(p.read_bytes()) for p in files}


def simplify(mesh, limit):
    if len(mesh.faces) > limit:
        vertices, faces = fast_simplification.simplify(
            np.asarray(mesh.vertices).copy(), np.asarray(mesh.faces).copy(), target_count=limit)
        check(len(faces), 'Decimation removed an entire element')
        mesh = trimesh.Trimesh(vertices, faces, process=False)
    return mesh


def pad(data, byte=b'\x00'):
    return data + byte * (-len(data) % 4)


def encode_glb(meshes, credit=CREDIT, ambient=None, *, normals=None):
    # One named node and primitive per structure. The viewer normally computes
    # normals from the indexed triangles. Allow an explicit lighting normal
    # for zero-thickness review sheets with cancelling face normals.
    if normals:
        check(set(normals) <= set(meshes), 'Unknown normal source')
    data = bytearray()
    views, accessors, nodes, objects = [], [], [], []

    def append(values, position):
        chunk = values.tobytes()
        views.append(dict(buffer=0, byteOffset=len(data), byteLength=len(chunk),
                          target=34962 if position else 34963))
        data.extend(pad(chunk))
        accessor = dict(bufferView=len(views) - 1, count=len(values),
                        componentType=5126 if position else (5125 if values.itemsize == 4 else 5123),
                        type='VEC3' if position else 'SCALAR')
        if position:
            accessor.update(min=values.min(axis=0).tolist(), max=values.max(axis=0).tolist())
        accessors.append(accessor)
        return len(accessors) - 1

    for fma, mesh in meshes.items():
        check(len(mesh.vertices) and len(mesh.faces), f'Invalid primitive: {fma}')
        position = append(np.asarray(mesh.vertices, dtype='<f4'), True)
        indices = append(np.asarray(mesh.faces, dtype='<u2' if len(mesh.vertices) < 65535 else '<u4').reshape(-1), False)
        attributes = {'POSITION': position}
        if normals and fma in normals:
            values = np.asarray(normals[fma], dtype='<f4')
            check(values.shape == (len(mesh.vertices), 3)
                  and np.allclose(np.linalg.norm(values, axis=1), 1., rtol=1e-6), 'Invalid vertex normals')
            attributes['NORMAL'] = append(values, True)
        if ambient and fma in ambient:
            shade = ambient[fma]
            check(len(shade) == len(mesh.vertices), 'Ambient attribute size')
            rgba = np.column_stack((shade, shade, shade, np.full_like(shade, 255)))
            views.append(dict(buffer=0, byteOffset=len(data), byteLength=rgba.nbytes, target=34962))
            data.extend(rgba.tobytes())
            attributes['COLOR_0'] = len(accessors)
            accessors.append(dict(bufferView=len(views) - 1, count=len(shade), componentType=5121,
                                  type='VEC4', normalized=True))
        nodes.append(dict(mesh=len(objects), name=fma))
        objects.append(dict(primitives=[dict(attributes=attributes, indices=indices)]))
    doc = dict(asset=dict(version='2.0', copyright=credit), scene=0,
               scenes=[dict(nodes=list(range(len(nodes))))], nodes=nodes, meshes=objects,
               buffers=[dict(byteLength=len(data))], bufferViews=views, accessors=accessors)
    info = pad(json.dumps(doc, separators=(',', ':')).encode(), b' ')
    return (struct.pack('<4sIII4s', b'glTF', 2, 28 + len(info) + len(data), len(info), b'JSON')
            + info + struct.pack('<I4s', len(data), b'BIN\x00') + data)


def projection(meshes, camera):
    """Orthographic, depth-tested bone projection from the published vertices."""
    height = 1200
    scale = height / camera['height']
    width = round(scale * camera['width'])
    depth = np.full((height, width), -np.inf)
    image = np.zeros((height, width, 4), dtype=np.uint8)
    for mesh in meshes.values():
        points = (mesh.vertices - camera['center']) * [scale, -scale, scale] + [width/2, height/2, 0]
        shade = np.clip(.55 + .43 * mesh.vertex_normals.dot([-.45, .55, .7]), .35, 1.)
        for face in mesh.faces:
            tri = points[face]
            a, b, c = tri
            u, v = b - a, c - a
            det = u[0] * v[1] - u[1] * v[0]
            if det >= -1e-8:
                continue
            x0, y0 = np.maximum(0, np.ceil(tri[:, :2].min(axis=0)).astype(int))
            x1, y1 = np.minimum([width, height], np.floor(tri[:, :2].max(axis=0)).astype(int) + 1)
            if x0 >= x1 or y0 >= y1:
                continue
            y, x = np.ogrid[y0:y1, x0:x1]
            s = ((x - a[0]) * v[1] - (y - a[1]) * v[0]) / det
            t = ((y - a[1]) * u[0] - (x - a[0]) * u[1]) / det
            z = a[2] + u[2]*s + v[2]*t
            region = depth[y0:y1, x0:x1]
            mask = (s >= 0) & (t >= 0) & (s + t <= 1) & (z > region)
            region[mask] = z[mask]
            first, second, third = shade[face]
            intensity = first + (second-first)*s[mask] + (third-first)*t[mask]
            pixels = image[y0:y1, x0:x1]
            pixels[mask, :3] = intensity[:, None] * [255, 243, 223]
            pixels[mask, 3] = 255
    check(np.isfinite(depth).any(), 'Empty projection')
    result = Image.fromarray(image).resize((width // 2, height // 2), Image.Resampling.LANCZOS)
    output = io.BytesIO()
    result.save(output, format='WEBP', quality=88)
    return output.getvalue()


def camera_for(view, meshes, index):
    envelope = trimesh.util.concatenate(list(meshes.values())).bounds
    low, high = envelope
    if view == 'body':
        return dict(center=envelope.mean(axis=0).tolist(), width=(high[0]-low[0])*1.22,
                    height=(high[1]-low[1])*1.11)
    bounds = {index[k]['key']: mesh.bounds for k, mesh in meshes.items()}
    tibia, femur, patella = (bounds[k] for k in ('tibia', 'femur', 'patella'))
    # Articular level from the adjacent bone extrema. No geometry is cut.
    origin = [(tibia[0, 0] + tibia[1, 0])/2, (tibia[1, 1] + femur[0, 1])/2,
              (tibia[0, 2] + tibia[1, 2])/2]
    check(abs(origin[1] - patella[:, 1].mean()) < .08, f'Patella position: {view}')
    return dict(center=origin, width=.18, height=.24)


def export(resolved, inputs, output):
    output.mkdir(exist_ok=True, parents=True)
    index = {item['id']: item for item, meshes in resolved}
    check(len(index) == len(resolved), 'Repeated FMA')
    models = {}
    for view in ['body', 'right', 'left']:
        model = models[view] = {}

        def save(layer, data, **stats):
            name = view + '-' + layer + ('.webp' if layer == 'poster' else '.glb')
            (output / name).write_bytes(data)
            model[layer] = dict(sha256=sha(data), bytes=len(data), **stats)
            print(name, len(data), 'bytes')

        for layer in ['bone'] if view == 'body' else ['bone', 'muscle', 'fascia']:
            meshes = {}
            for item, source_meshes in resolved:
                if layer != item['layer']:
                    continue
                if view != 'body' and (item['region'] != '膝关节' or item['side'] != view):
                    continue
                # Simplify each ELEMENT independently, retaining separate small bones.
                total = sum(len(m.faces) for m in source_meshes)
                target = total if layer == 'fascia' else (1600 if view == 'body' else 15000)
                simplified = [simplify(m, max(72, round(target*len(m.faces)/total))) for m in source_meshes]
                mesh = trimesh.util.concatenate(simplified)
                mesh.vertices = mesh.vertices[:, [0, 2, 1]] * [.001, .001, -.001]
                if item['side'] in ['right', 'left']:
                    sign = -1 if item['side'] == 'right' else 1
                    check(sign * mesh.bounds[:, 0].mean() > 0, 'Side mismatch: ' + item['id'])
                meshes[item['id']] = mesh
            check(meshes, f'Empty {view}/{layer}')
            if layer == 'bone':
                model.update(camera_for(view, meshes, index))
                if view == 'body':
                    check(1.45 < model['height']/1.11 < 2.1, 'Check source units and coverage')
                save('poster', projection(meshes, model))
            save(layer, encode_glb(meshes), triangles={f: len(m.faces) for f, m in meshes.items()})
        check(sum(a['bytes'] for a in model.values() if isinstance(a, dict)) <= 5_000_000, 'Size limit')
    manifest = dict(version='1.0', dataset='BodyParts3D 4.0', tree='IS-A', credit=CREDIT, source=SOURCE,
                    license='https://creativecommons.org/licenses/by/4.0/',
                    notice='https://dbarchive.biosciencedbc.jp/update_histories/180',
                    review='pending', inputs=inputs, models=models,
                    transform='OBJ millimeters (x,y,z) to glTF meters (x,z,-y) / 1000. No viewer-generated mirrors.',
                    reduction='Per ELEMENT allocation by triangle count, minimum target 72. Body 1600, knee 15000 per concept. Fascia retains all faces.',
                    parts=list(index.values()))
    (output / 'manifest.json').write_text(json.dumps(manifest, ensure_ascii=False, indent=2) + '\n',
                                         encoding='utf-8', newline='\n')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('source', type=Path)
    parser.add_argument('--inspect', action='store_true')
    parser.add_argument('--out', type=Path, default=HERE.parents[1] / 'content/anatomy')
    args = parser.parse_args()
    records = json.loads((HERE / 'selection.json').read_text(encoding='utf-8'))
    items, hashes = resolve(args.source, records)
    if not args.inspect:
        export(items, hashes, args.out)

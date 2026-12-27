"""Check the published right-foot meshes rather than spline inputs.

Run with the conversion requirements. All distances are scene coordinates.
Sampling checks find some collisions. They cannot prove non-intersection,
individual anatomy, or the accuracy of an illustrative course.
"""
import gzip
import io
import json

import numpy as np
import trimesh

from limb import BONES, OUT, RayMeshIntersector, check, ft, sha, source, surface, transformed


def main():
    um, _ = source()
    record = json.loads((OUT/'limb.json').read_text(encoding='utf8'))
    parts = {p['id']: p for p in record['parts']}
    meshes = {}
    for file in record['models'].values():
        raw = gzip.decompress((OUT/file['file']).read_bytes())
        check(sha(raw) == file['glbSha256'], file['file'])
        glb = trimesh.load(io.BytesIO(raw), file_type='glb', process=False)
        for node in glb.graph.nodes_geometry:
            matrix, key = glb.graph[node]
            check(np.allclose(matrix, np.eye(4)) and node not in meshes, node)
            mesh = glb.geometry[key]
            meshes[node] = transformed(mesh.vertices*1000, mesh.faces)
    check(set(meshes) == set(parts), 'GLB nodes')
    bones = {f'UM{i}': um[i] for i in BONES}
    bones.update({k: m for k, m in meshes.items() if parts[k]['layer'] == 'bone'})
    paths = {k: m for k, m in meshes.items() if k not in bones}

    def samples(m):
        return np.vstack([m.vertices, m.triangles_center])

    def contacts(m, labels):
        low, high = m.bounds
        chunks = [samples(meshes[k]) for k in labels]
        pts = np.vstack(chunks)
        nearby = ((pts >= low) & (pts <= high)).all(axis=1)
        inside = np.zeros(len(pts), dtype=bool)
        if nearby.any():
            inside[nearby] = RayMeshIntersector(m).contains_points(pts[nearby])
        groups = np.split(inside, np.cumsum([len(c) for c in chunks])[:-1])
        return {k: int(a.sum()) for k, a in zip(labels, groups) if a.any()}

    # Check each bone separately. Include both directions for the new
    # distal templates. An empty result does not exclude edge crossings.
    distal = [k for k in bones if k.startswith(('SE','PH'))]
    for k, m in bones.items():
        labels = list(paths) + [n for n in distal if k != n]
        if k in distal:
            labels += [n for n in meshes if n.startswith('MT')]
        collisions = contacts(m, labels)
        check(not collisions, f'{k}: {collisions}')
    print(len(paths), 'paths,', sum(len(samples(m)) for m in paths.values()), 'samples against', len(bones), 'bones')

    # Measure primary terminal contacts. Never use the stray slivers of a
    # muscle as anchors. A low distance here is not a measured attachment.
    def centreline(label):
        n = parts[label]['runs'][0]['stations']
        return meshes[label].vertices[:12*n].reshape(-1, 12, 3).mean(axis=1)

    gap = {}
    for name, i in [('TA',30),('TP',58),('EH',59),('ED',32),('FH',60),('FD',61),('PL',31),
                    ('BF',15),('PO',28),('SM',24),('SA',23),('GR',22),('ST',25)]:
        core = max(um[i].split(only_watertight=False, repair=False), key=lambda q: len(q.faces))
        start = centreline('TN'+name)[0]
        gap[name] = round(float(np.linalg.norm(start-surface(core, start))), 4)
    print('Muscle anchor gaps (mm)', gap)
    check(max(gap.values()) < .1, 'Separated proximal pin')

    def station(path, axis, y):
        a = path[:, axis] - y
        crossing = np.where(a[:-1]*a[1:] <= 0)[0]
        check(len(crossing) > 0, 'Missing station')
        i = crossing[0]
        return path[i] + (path[i+1]-path[i]) * (a[i]/(a[i]-a[i+1]))

    # Sample 1 mm distal to the posterior tibial branch point. Include
    # the downstream segments in order to use one common transverse plane.
    order = []
    for key, onward in [('TNTP',None),('TNFD',None),('ARPT','ARMP'),('VETP','VEMP'),
                        ('NRTI','NRMP'),('TNFH',None)]:
        line = centreline(key)
        if onward:
            other = centreline(onward)
            if key == 'VETP':
                other = other[::-1]
            line = np.vstack([line, other[1:]])
        order.append(round(float(station(line, 1, -691)[2]), 2))
    print('Medial ankle, scene anterior coordinates', order)
    # The paired vessels and nerve occupy a bundle. Do not impose a
    # universal ordering on the veins relative to the nerve.
    a, b, c, d, e, f = order
    check(a > b > max(c, d, e) and min(c, d, e) > f, 'Medial tunnel')
    toe_x = station(ft(centreline('TNFH')), 1, 57)[0]
    check(ft(meshes['SE1'].centroid)[0] > toe_x > ft(meshes['SE2'].centroid)[0], 'Sesamoids')
    check(station(ft(centreline('TNEH')), 1, 12)[0] > station(ft(centreline('ARDP')), 1, 12)[0],
          'Dorsalis pedis vs EHL')
    check(not contacts(um[64], ['TNED','TNFT','TNEH']), 'Extensor over short extensor')
    for i in (63,65,66):
        print('Plantar soft-tissue overlaps, including contacts at insertions', i, contacts(um[i], list(paths)))


if __name__ == '__main__':
    main()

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
from scipy.spatial import cKDTree

from limb import BONES, OUT, RayMeshIntersector, check, ft, sha, source, surface, transformed



def soup(mesh):
    vertices = mesh.triangles
    low, high = vertices.min(1), vertices.max(1)
    centres = (low+high)*.5
    extent = np.linalg.norm(high-low,axis=1)*.5
    return vertices, low, high, cKDTree(centres), extent.max()


def shared_faces(u, v):
    # Broad-phase bounding spheres and boxes. Reject a triangle pair
    # whenever it separates on a face normal or an edge cross product.
    a, lo, hi, ind, ra = u
    b, ll, hh, other, rb = v
    if (hi.max(0) < ll.min(0)).any() or (hh.max(0) < lo.min(0)).any():
        return 0
    ids = ind.sparse_distance_matrix(other, ra+rb, output_type='coo_matrix')
    i, j = ids.row, ids.col
    close = ((hi[i] >= ll[j]) & (hh[j] >= lo[i])).all(axis=1)
    if not close.any():
        return 0
    x, y = a[i[close]], b[j[close]]
    e, f = (np.roll(p, -1, axis=1)-p for p in (x,y))
    n, m = (np.cross(p[:,0],p[:,1]) for p in (e,f))
    axes = np.concatenate([n[:,None],m[:,None],
                           np.cross(e[:,:,None,:],f[:,None,:,:]).reshape(-1,9,3),
                           np.cross(e,n[:,None]),np.cross(f,m[:,None])],axis=1)
    s, t = (p@axes.transpose(0,2,1) for p in (x,y))
    return int(((s.max(1) >= t.min(1)) & (t.max(1) >= s.min(1))).all(axis=1).sum())


def ankle_clearance(meshes, um, parts):
    """Test the distal corridors on the decoded, displayed surfaces.

    A triangle is included if any corner lies below scene Y = -665 mm.
    This is a regression window, not an anatomical cut plane. Same-network
    bifurcations, labelled roots and intended tendon unions may touch.
    """
    labels = ('TNTA TNTP TNPL TNPB TNFT TNED TNEH TNHB TNEB TNFD TNFH '
              'ARAT ARPT ARFI ARMA ARDP ARLT ARMT ARAC ARDM ARDB ARMC ARLC ARFP ARMP ARLP '
              'VETA VETP VEFI VEMP VELP VEGS VESS VEDG VEDA VELM VEMM '
              'NRTI NRMP NRLP NRDF NRSF NRSU NRSN NRLD NRDC NRDL NRDD NRLA NRMC '
              'UM64 UM30 UM31 UM32 UM58 UM59 UM60 UM61 UM67').split()
    labels += [k for k in parts if k.startswith(('LG','SH','RT','BU','ARX','VEX','NRX'))
               or k in ('VEDP','NRCW','NRMB','ARPC','ARPD','ARPN','TNTC')]
    # Check new and rerouted foot structures against the sole as well.
    sole = ['UM62','UM63','UM65','UM66'] + [k for k,p in parts.items() if p['layer'] != 'bone'
            and k not in labels and meshes[k].bounds[0,1] < -665]
    models = {**{'UM'+str(i): m for i,m in um.items()}, **meshes}
    bones = ['UM'+str(i) for i in (2,3,34,35,36,37,38,39,40)]
    bones += [k for k in parts if k.startswith(('PH','MT','SE'))]

    def clipped(k):
        m = models[k]
        faces = m.faces[m.triangles[:,:,1].min(1) < -665]
        check(len(faces) > 0, k+' outside ankle/foot window')
        return soup(transformed(m.vertices, faces))

    local = {k: clipped(k) for k in labels + bones + sole}
    attached = [set(pair) for pair in [('TNED','TNEB'),('TNTC','TNTP'),('LGBN','LGBC'),('NRMB','UM64')]]
    attached += [{k,r['muscle']} for k in labels if k.startswith('TN')
                 for r in parts[k]['runs'] if r.get('muscle')]
    pairs = bone_pairs = 0
    for i,k in enumerate(labels):
        if not k.startswith('UM'):
            for b in bones:
                check(not shared_faces(local[k],local[b]), k+' intersects '+b)
                bone_pairs += 1
        for other in labels[i+1:]:
            if k[:2] == other[:2] and k[:2] in ('AR','VE','NR','UM'):
                continue
            if {k,other} in attached:
                continue
            check(not shared_faces(local[k],local[other]), k+' intersects '+other)
            pairs += 1
    paired = 0
    for k in labels:
        if not (k.startswith(('LG','RT','SH','BU','AR','VE','NR')) or
                k in ('UM64','TNED','TNTA','TNEB','TNFT','TNTC')):
            continue
        for other in sole:
            if k[:2] == other[:2] and k[:2] in ('AR','VE','NR'):
                continue
            check(not shared_faces(local[k],local[other]), k+' intersects '+other)
            paired += 1
    print(paired, 'additional pairs against sole clear')
    print(len(labels), 'ankle/foot groups,', pairs, 'soft pairs and', bone_pairs, 'bone pairs clear')


def ankle_joins(meshes, parts, bones, lines):
    gaps, rims = [], []
    for k,part in parts.items():
        offset = 0
        for i,run in enumerate(part.get('runs',[])):
            if run.get('host'):
                # Open crescent, ten outer and ten inner samples per station.
                lo, hi = run['rings']
                centres = lines(run['host'])[0][lo:hi+1]
                wall = meshes[k].vertices.reshape(-1,20,3)
                check(len(wall) == len(centres) == run['stations'], k+' host span')
                delta = np.linalg.norm(wall[:,:10] - wall[:,19:9:-1],axis=2)
                check(np.max(abs(delta-run['wallMm'])) < .001, k+' wall thickness')
                check(np.linalg.norm(centres[[0,-1]]-run['controlsMm'],axis=1).max() < .001, k+' host')
                continue
            for join in run.get('joins',[]):
                parent = lines(join['parent'])[join['run']][join['ring']]
                gap = np.linalg.norm(lines(k)[i][join['at']]-parent)
                check(gap < .001, k+' detached from '+join['parent']+' by '+str(gap))
                gaps.append(gap)
            if 'attachments' in run:
                end = offset + run['stations']*12
                rings = meshes[k].vertices[offset:end].reshape(-1,12,3)
                for j,b in enumerate(run['attachments']):
                    if b:
                        rim = rings[0 if j == 0 else -1]
                        gap = trimesh.proximity.closest_point_naive(bones[b],rim)[1].min()
                        check(abs(gap-run['rimGapMm'][j]) < .001 and gap < .40, k+' attachment at '+b)
                        rims.append(gap)
                offset = end
    muscle = meshes['UM64']
    target = lines('NRMB')[0][-1]
    check(np.linalg.norm(target-surface(muscle,target)) < .001, 'EDB motor target')
    for prefix in ('ARX','VEX','NRX'):
        for n in range(1,6):
            k = prefix+str(n)
            medial,lateral = lines(k)
            tip = 0 if prefix == 'VEX' else -1
            check(ft(medial[tip])[0] > ft(lateral[tip])[0], k+' medial/lateral order')
    print(len(gaps), 'ankle and dorsal junctions, peak (mm)', round(float(max(gaps)),6))
    print(len(rims), 'named attachment rims, largest nearest gap (mm)', round(float(max(rims)),4))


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
    displayed = {p['id']: p for p in record['retractions']}
    check(set(meshes) == set(parts) | set(displayed), 'GLB nodes')
    for key, item in displayed.items():
        i = int(key[2:])
        ref, new = um[i], meshes[key]
        error = np.linalg.norm(ref.vertices-new.vertices, axis=1)
        check(np.array_equal(ref.faces, new.faces) and new.is_volume, key+' topology')
        check(abs(error.max()-item['peakMm']) < .001, key+' displacement')
        check(((ref.face_normals*new.face_normals).sum(1) > 0).all(), key+' inverted face')
        check(abs(new.volume/ref.volume-item['volumeRatio']) < .0001, key+' volume ratio')
        print(key, 'peak (mm)', item['peakMm'], 'teaching/source volume', item['volumeRatio'])
        um[i] = new
    bones = {f'UM{i}': um[i] for i in BONES}
    bones.update({k: m for k, m in meshes.items() if k in parts and parts[k]['layer'] == 'bone'})
    paths = {k: m for k, m in meshes.items() if k not in bones and k in parts}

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
    def lines(label):
        rings = meshes[label].vertices.reshape(-1,12,3).mean(1)
        n = np.cumsum([r['stations'] for r in parts[label]['runs']])
        check(n[-1] == len(rings), label+' stations')
        return np.split(rings, n[:-1])

    def centreline(label):
        return lines(label)[0]

    ankle_joins(meshes, parts, bones, lines)
    ankle_clearance(meshes, um, parts)
    gaps = []
    for k in paths:
        if not k.startswith('TN'):
            continue
        for line, run in zip(lines(k), parts[k]['runs']):
            if 'muscle' not in run:
                continue
            muscle = um[int(run['muscle'][2:])]
            core = max(muscle.split(only_watertight=False, repair=False), key=lambda q: len(q.faces))
            start = line[run['contactRing']]
            gaps.append(np.linalg.norm(start-surface(core,start)))
            check(RayMeshIntersector(core).contains_points(line[:1])[0], k+' open muscle end')
    print(len(gaps), 'muscle roots, maximum pin gap (mm)', round(float(max(gaps)),5))
    check(len(gaps) == 24 and max(gaps) < .1, 'Separated proximal pin')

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
    # Count non-target contacts both ways. Only the explicitly paired
    # tendon and the last skin-side contact of a motor twig are exempt.
    for i, pair in [(62,'TNAM'),(63,'TNAH'),(65,'TNFB'),(66,None)]:
        muscle = 'UM'+str(i)
        others = [k for k in paths if k != pair and parts[k].get('target') != muscle]
        check(not contacts(um[i],others), muscle+' path intrusion')
        for k in others + [name for name in displayed if name != muscle]:
            check(not contacts(meshes[k],[muscle]), k+' intrusion by '+muscle)

    def coincident(p,q):
        check(np.linalg.norm(p-q) < .001, 'Detached branch')

    for k in ('NRAH','NRBX','NRFB','NRQP'):
        data = parts[k]
        p = centreline(k)
        coincident(p[0], centreline(data['proximal'])[data['originRing']])
        muscle = meshes[data['target']]
        coincident(p[-1], surface(muscle,p[-1]))
        inside = RayMeshIntersector(muscle).contains_points(meshes[k].vertices[:-12])
        check(not inside.any(), k+' enters muscle before the target')

    # Common stems terminate at the web. The free borders take a different
    # supply, and return towards the closest interdigital channel.
    for i in range(5):
        digit = str(i+1)
        key = 'NRD'+digit
        a,v,n = [lines(pre+digit) for pre in ('ARD','VED','NRD')]
        for side, web in enumerate([i-1,i]):
            if 0 <= web < 4:
                artery, nerve = lines('ARPM')[web][-1], lines('NRPD')[web][-1]
            else:
                edge = 'MP' if web < 0 else 'LP'
                artery, nerve = centreline('AR'+edge)[-1], centreline('NR'+edge)[-1]
            trunk = n[side*3]
            coincident(artery, a[side][0])
            coincident(nerve, trunk[0])
            coincident(lines('VEPM')[min(3,max(0,web))][0], v[side][-1])
            coincident(trunk[-1], n[side*3+1][0])
            coincident(trunk[-1], n[side*3+2][0])
            twig = parts[key]['runs'][6+side]
            coincident(trunk[twig['originRing']], n[6+side][0])
            pad, nail = ft(n[side*3+1][-1]), ft(n[side*3+2][-1])
            bone = ft(meshes['PH'+digit+'3'].vertices)
            check(pad[2] < bone[:,2].min() and nail[2] > bone[:,2].max(), key+' orientation')
            sign = 1 if side == 0 else -1
            check((ft(trunk[-1])[0]-bone[:,0].mean())*sign > 0, key+' margin')
    print('10 digital margins, 60 centreline connections, 4 motor branches')

    # Separate the deep and short flexors, and the distinct systems.
    # Do not reject true same-network junctions at e.g. a bifurcation.
    plantar = 'TNFD TNFB TNFH TNPL TNHF TNAH TNAM ARLP ARDA VELP VEPD NRLP NRLB NRMP ARPM NRPD VEPM ARMP VEMP'.split()
    plantar += [k for k,v in parts.items() if v.get('digit') or v.get('target')]
    dorsal = 'TNEH TNED TNEB TNHB NRDC NRDD NRLD NRDL ARDM ARDP ARAC VEDA VEDG VELM VEMM TNTA TNFT'.split()
    for title, labels in [('plantar',plantar),('dorsal',dorsal)]:
        for k in labels:
            others = [j for j in labels if j != k and (k[:2] != j[:2] or (title == 'plantar' and k.startswith('TN')))]
            overlap = contacts(meshes[k],others)
            check(not overlap, k+' '+str(overlap))
        print(title, len(labels), 'groups,', sum(len(samples(meshes[k])) for k in labels), 'surface samples clear')

    # Resolve thin edge crossings that a vertex / face-centre test misses.
    # Contacts inside the same branching network, muscle root rings and
    # corresponding intramuscular targets are deliberately not negatives.
    targets = {'TNAM':'UM62', 'TNAH':'UM63', 'TNFB':'UM65'}
    targets.update({k:p['target'] for k,p in parts.items() if p.get('target')})
    soups = {k:soup(meshes[k]) for k in plantar + [k for k in displayed if k != 'UM64']}
    tested = 0
    for a in soups:
        for b in soups:
            if a >= b or targets.get(a) == b or targets.get(b) == a:
                continue
            if a[:2] == b[:2] and a[:2] in ('AR','VE','NR'):
                continue
            check(not shared_faces(soups[a],soups[b]), a+' intersects '+b)
            tested += 1
    print(tested, 'plantar mesh pairs with no intersecting triangles')


if __name__ == '__main__':
    main()

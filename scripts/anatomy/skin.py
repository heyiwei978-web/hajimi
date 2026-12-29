"""Build a peelable teaching envelope from the right-leg scene, in its mm frame."""
import gzip
import io
import json

import fast_simplification
import numpy as np
import pymeshlab
import trimesh
from trimesh.ray.ray_pyembree import RayMeshIntersector
from scipy.spatial import cKDTree
from scipy import ndimage as ndi
from limb import OUT, check, encode_glb, sha, source, transformed, ft, B, C


def inputs():
    base, _ = source()
    meshes = {'UM'+str(i): m for i, m in base.items() if i != 41}
    data = json.loads((OUT/'limb.json').read_text('utf8'))
    files = [json.loads((OUT/(n+'.json')).read_text('utf8'))['model'] for n in ['manifest', 'leg']]
    for file in data['models'].values():
        raw = gzip.decompress((OUT/file['file']).read_bytes())
        check(sha(raw) == file['glbSha256'], file['file'])
        scene = trimesh.load(io.BytesIO(raw), file_type='glb', process=False)
        for name in scene.graph.nodes_geometry:
            mat, key = scene.graph[name]
            check(np.allclose(mat, np.eye(4)), name)
            mesh = scene.geometry[key]
            meshes[name] = transformed(mesh.vertices*1000, mesh.faces)
        files.append(file)
    check(len(meshes) == 256, 'Teaching limb composition changed')
    return meshes, data['notice'], {f['file']: f['glbSha256'] for f in files}


# Rendering clearances, not subject-specific measurements of skin or fat.
STEP = 1.1
ORIGIN = np.array([-165., -906., -164.])
SHAPE = (249, 998, 259)
# An open oblique teaching cut below the pelvic rim, not an inguinal landmark.
CUT, TILT = 55., .58


def toe_relief(meshes, field, u, d, w, distance):
    # Approximate the soft pad around each distal ray using the local span of
    # its phalanges and accompanying digital paths. Several paths nearly
    # touch on adjoining toes. Indicate the fold, never separate or move them.
    bounds = []
    for digit in '12345':
        samples = np.vstack([ft(m.vertices) for k, m in meshes.items()
                             if k.startswith('PH'+digit) or
                             (k[-1] == digit and k[:-1] in ('ARD','VED','NRD','ARX','VEX','NRX'))])
        tip = samples[:, 1].max()
        distal = samples[samples[:, 1] > tip-24]
        lo, hi = distal.min(0), distal.max(0)
        bounds.append((lo, hi))
        centre = .5*(hi+lo)
        radius = .5*(hi-lo)+[2.4, 3.2, 2.6]
        # Sweep an elliptical section and round off both ends.
        along = np.maximum(0, np.abs(d-centre[1]+2)-7)/10
        value = 8*(1 - np.sqrt(((u-centre[0])/radius[0])**2 + along**2 +
                              ((w-centre[2])/radius[2])**2))
        field = np.maximum(field, value)
    field = ndi.gaussian_filter(field, 1.25)
    for (lo, hi), (outer, inner) in zip(bounds, bounds[1:]):
        mid = (lo[0]+inner[0])*.5
        margin = np.abs(u-mid)
        # Stop at the shallower tip. The interdigital recess is only an
        # external contour, not a reconstruction of the web space.
        end = np.minimum(hi[1], inner[1])
        fold = np.maximum(margin-1.65, (end-d-23)*.52)
        middle = (lo[2]+hi[2]+outer[2]+inner[2])*.25
        fold = np.maximum(fold, 7-np.abs(w-middle) - np.maximum(0, d-end+6))
        field = np.minimum(field, np.maximum(fold, 2.1-distance))
    return ndi.gaussian_filter(np.maximum(field, 2.4-distance), .75)


def volume(meshes):
    grid = np.zeros(SHAPE, bool)
    for mesh in meshes.values():
        if mesh.bounds[0, 1] > 154:
            continue
        # Sample long triangle edges too. Never deform the input meshes.
        points, _ = trimesh.remesh.subdivide_to_size(mesh.vertices, mesh.faces, STEP*1.7)
        points = points[points[:, 1] < 154]
        indices = np.rint((points-ORIGIN)/STEP).astype(int)
        check((indices >= 0).all() and (indices < SHAPE).all(), 'Raster bounds')
        grid[tuple(indices.T)] = True
    print('sampled', int(grid.sum()), flush=True)
    distance = ndi.distance_transform_edt(~grid).astype('f')*STEP
    x, y, z = np.ogrid[tuple(slice(0, i) for i in SHAPE)]
    x, y, z = [v.astype('f')*STEP+o for v, o in zip([x, y, z], ORIGIN)]
    d = (x-C[0])*B[1, 0]+(y-C[1])*B[1, 1]+(z-C[2])*B[1, 2]
    u = (x-C[0])*B[0, 0]+(y-C[1])*B[0, 1]+(z-C[2])*B[0, 2]
    # Reduce the closing kernel at the toe fan, starting earlier on the fifth ray.
    toes = np.clip((d - 38 - .32*u)/39, 0, 1).astype('f')
    del d, u
    radius = np.interp(y, [-770, -675, -460, -315, -180, -30, 135], [9, 8, 14, 12, 19, 25, 22]).astype('f')
    radius = radius*(1-toes)+2*toes
    gap = np.interp(y, [-785, -720, -665, -490, -320, -200, -25], [5, 4, 3.8, 5, 4.8, 7, 9]).astype('f')
    grid = distance < (radius+gap*(1-toes)+2.4*toes)
    distal = np.s_[:, :173, :]
    clearance = distance[distal].copy()
    del distance
    print('closing', flush=True)
    field = ndi.distance_transform_edt(grid).astype('f')*STEP-radius-STEP*.5
    del radius, grid
    # Exterior only. The shape is open proximally, never a model of the pelvis.
    filled = ndi.binary_fill_holes(field > 0)
    field[filled & (field < 0)] = 1
    del filled
    high = ndi.gaussian_filter(field, 1.4)
    low = ndi.gaussian_filter(field, (4, 5, 4))
    mix = np.clip((y+760)/120, .16, 1)*(1-toes)
    field = high*(1-mix) + low*mix
    del high, low, mix, toes
    axes = [np.arange(n)*STEP+o-c for n, o, c in zip(clearance.shape, ORIGIN, C)]
    frame = [a.astype('f') for a in np.meshgrid(*axes, indexing='ij', sparse=True)]
    u, d, w = [sum(float(q)*a for q, a in zip(row, frame)) for row in B]
    toe = toe_relief(meshes, field[distal], u, d, w, clearance)
    blend = np.clip((d - 30)/20, 0, 1)
    field[distal] += blend*(toe-field[distal])
    return field


def clean(field):
    # Small square grid saddles produce non-manifold edges in a surface net.
    # Resolve them outwards, and keep only the exterior contour.
    crop = field[:, :180, :]
    small = ndi.distance_transform_edt(crop < 0) < 3
    fill = ndi.distance_transform_edt(small) > 2.9
    crop[fill] = np.maximum(.25, crop[fill])
    field = ndi.gaussian_filter(np.where(ndi.binary_fill_holes(field > 0), np.maximum(.1,field), field), .7)
    for _ in range(8):
        signs = field > 0
        changed = False
        for i in range(3):
            s = np.moveaxis(signs, i, 0)
            sub = np.moveaxis(field, i, 0)
            a,b,c,d = s[:,1:,1:],s[:,1:,:-1],s[:,:-1,:-1],s[:,:-1,1:]
            bad = (a==c) & (b==d) & (a!=b)
            if bad.any():
                changed = True
                for x in [sub[:,1:,1:],sub[:,1:,:-1],sub[:,:-1,:-1],sub[:,:-1,1:]]:
                    x[bad] = np.maximum(x[bad], .1)
        if not changed:
            return field
    raise ValueError('Ambiguous surface cell')


def surface_net(field):
    """Place one vertex at the mean edge crossing in each active cell."""
    inside = field > 0
    lo = ndi.minimum_filter(inside, 2)
    hi = ndi.maximum_filter(inside, 2)
    cells = np.column_stack(np.where(lo != hi)) - 1
    check(np.all(cells >= 0) and np.all(cells+1 < SHAPE), 'Increase raster margin')
    index = np.zeros(SHAPE, dtype=np.int32)
    index[tuple(cells.T)] = np.arange(len(cells)) + 1
    position = np.zeros(cells.shape)
    count = np.zeros((len(cells), 1))
    triangles = []
    for axis in range(3):
        a, b, c = np.roll(np.eye(3, dtype=int), -axis, axis=0)
        for offset in [0, b, b+c, c]:
            start = cells+offset
            s, t = field[tuple(start.T)], field[tuple((start+a).T)]
            hit = (s > 0) != (t > 0)
            position[hit] += start[hit] + (s[hit]/(s[hit]-t[hit]))[:, None]*a
            count[hit] += 1
        # One quad across each crossed grid edge, with outward winding.
        pos = np.column_stack(np.where(np.diff(inside, axis=axis)))
        quad = np.stack([index[tuple((pos-delta).T)] for delta in [0, b, b+c, c]], axis=1)-1
        flip = ~inside[tuple(pos.T)]
        quad[flip] = quad[flip, ::-1]
        check(np.min(quad) >= 0, 'Unpaired face')
        triangles.extend([quad[:, [0, 1, 2]], quad[:, [0, 2, 3]]])
    return transformed(ORIGIN+position/count*STEP, np.vstack(triangles))


def smooth(mesh):
    # Constrain broad smoothing to the thigh and calf, keeping fine distal relief.
    mesh = max(mesh.split(only_watertight=False, repair=False), key=lambda m: len(m.faces))
    v = mesh.vertices.copy()
    op = trimesh.smoothing.laplacian_calculation(mesh)
    weight = np.interp(v[:, 1], [-820, -700, -590, -305, -140], [.038, .13, .50, .53, 1])[:, None]
    for i in range(83):
        v += (.54 if i < 7 else .64*weight)*(op@v-v)
    check(np.allclose(np.asarray(op.sum(1)), 1), 'Laplacian weights')
    mesh.vertices = v
    return mesh

# These are interaction windows, not anatomical or sensory boundaries.
WINDOWS = [
    ('SKTH', '大腿皮肤', 'Skin of thigh', 'thigh', CUT, -247.),
    ('SKKN', '膝部皮肤', 'Skin of knee', 'knee', -247., -387.),
    ('SKCA', '小腿皮肤', 'Skin of leg below knee', 'calf', -387., -661.),
    ('SKFT', '踝足皮肤', 'Skin of ankle and foot', 'foot', -661., -900.)
]


def refine(m, meshes):
    check(m.is_volume and m.euler_number == 2, 'Open contour')
    v = m.vertices.copy()
    # At the superficial saphenous course retain a little more of the
    # presmoothing margin so that it stays below the teaching envelope.
    calf = np.interp(v[:, 1], [-690, -640, -540, -460], [0, 1, 1, 0])
    v += m.vertex_normals * (.18+calf*.93)[:, None]
    uvw = ft(v)
    u, d, w = uvw.T
    toes = d > 50
    sample = np.vstack([np.vstack((q.vertices, q.triangles_center)) for q in meshes.values()
                        if q.bounds[0, 1] < -760])
    room = cKDTree(sample).query(v[toes])[0]
    folds = np.zeros_like(d)
    for i in range(1, 5):
        # Move only the envelope. End relief where the rays meet.
        a, b = [ft(meshes['PH'+str(k)+'3'].vertices) for k in [i, i+1]]
        centre = (a[:,0].min()+b[:,0].max())*.5
        near = min(a[:,1].max(), b[:,1].max())
        folds += np.exp(-((u-centre)/1.7)**2) * np.clip((d-near+22)/18,0,1)
    visible = np.maximum(0, m.vertex_normals[toes]@B[2])
    delta = np.minimum(np.maximum(0, room-1.35), folds[toes]*(1.4+1.8*visible))
    v[toes] -= delta[:,None]*m.vertex_normals[toes]
    op = trimesh.smoothing.laplacian_calculation(m)
    for _ in range(2):
        v[toes] = .55*v[toes]+.45*(op@v)[toes]
    vertices, faces = fast_simplification.simplify(v, np.asarray(m.faces,dtype='int32').copy(),
                                                   target_count=21100, agg=6)
    result = transformed(vertices.astype('f').astype(float), faces)
    check(result.is_volume and result.euler_number == 2, 'Invalid reduction')
    return result


def panels(mesh):
    result, parts = {}, []
    for name, zh, en, zone, upper, lower in WINDOWS:
        vertices, faces = mesh.vertices, mesh.faces
        for limit, direction in ((upper, -1), (lower, 1)):
            vertices, faces, _ = trimesh.intersections.slice_faces_plane(
                vertices, faces, np.array([TILT*direction if limit == CUT else 0.,direction,0]), np.array([0,limit,0]))
        segment = transformed(vertices, faces)
        segment.merge_vertices(digits_vertex=5)
        segment.remove_unreferenced_vertices()
        v = np.asarray(segment.vertices*.001, dtype='<f4')
        panel = transformed(v, segment.faces)
        check(panel.is_winding_consistent and panel.euler_number == int(zone == 'foot') and
              panel.area_faces.min() > 1e-14, name+' seam')
        result[name] = panel
        parts.append(dict(id=name, zh=zh, en=en, zone=zone, layer='skin', side='right',
                          angle='front' if zone != 'foot' else 'dorsal', review='pending',
                          triangles=len(panel.faces), boundsMm=(panel.bounds*1000).round(3).tolist()))
    return result, parts


def validate(mesh, panels, meshes):
    # Reassemble the actual f32 triangles and test the common window edges.
    surface = trimesh.util.concatenate(list(panels.values()))
    surface.merge_vertices(digits_vertex=8)
    boundary = surface.edges_unique[np.bincount(surface.edges_unique_inverse) == 1]
    check(surface.euler_number == 1 and surface.is_winding_consistent and len(boundary) and
          np.allclose(surface.vertices[boundary] @ [TILT, 1., 0.] * 1000, CUT), 'Unmatched skin seam')
    test = pymeshlab.MeshSet()
    test.add_mesh(pymeshlab.Mesh(np.array(surface.vertices), np.asarray(surface.faces, dtype='i')))
    test.compute_selection_by_self_intersections_per_face()
    check(test.current_mesh().selected_face_number() == 0, 'Skin self-intersection')
    ray = RayMeshIntersector(mesh)
    samples = 0
    for name, obj in meshes.items():
        points = np.vstack([obj.vertices, obj.triangles_center])
        points = points[points[:,1] + TILT*points[:,0] <= CUT]
        if not len(points):
            continue
        # Test winding along three independent rays. The closed pre-cut
        # envelope is necessary here since the actual panels are open.
        votes = np.zeros(len(points), int)
        for v in ([.036,.01,1], [.01,1,.28], [-1,.3,-.4]):
            idx = ray.intersects_first(points, np.tile(v,(len(points),1)))
            votes += (idx>=0) & ((mesh.face_normals[idx]@v)>0)
        check((votes >= 2).all(), name+' outside envelope '+str((votes<2).sum()))
        samples += len(points)
    print('Enclosed samples:', samples, 'open edge count:', len(boundary))
    return dict(vertexAndFaceCentres=samples, outside=0, proximalBoundaryEdges=len(boundary),
                seamOpenEdges=0)


def main():
    meshes, attribution, inputs_sha = inputs()
    closed = smooth(surface_net(clean(volume(meshes))))
    mesh = refine(closed, meshes)
    result, parts = panels(mesh)
    audit = validate(mesh, result, meshes)
    notice = ('Right leg surface envelope for teaching only. Derived external contour, '
              'not measured skin, thickness or dermatomes. Inputs: '+attribution)
    data = encode_glb(result, notice)
    packed = gzip.compress(data, compresslevel=9, mtime=0)
    model = dict(file='skin.glb.gz', bytes=len(packed), glbBytes=len(data),
                 sha256=sha(packed), glbSha256=sha(data))
    info = dict(review='pending', side='right', license='https://creativecommons.org/licenses/by/4.0/',
                notice=notice, inputs=inputs_sha, source='context/manifest.json, leg.json and limb.json',
                processing='Exterior surface net enclosing the displayed teaching limb. Adaptive closing, '
                           'low pass smoothing, toe relief, decimation, open transverse display windows. '
                           'See scripts/anatomy/skin.py. Coordinates L,S,-P in m. No source edits.',
                cellMm=STEP, audit=audit, model=model, parts=parts)
    (OUT/model['file']).write_bytes(packed)
    (OUT/'skin.json').write_text(json.dumps(info, ensure_ascii=False, indent=2)+'\n', 'utf8', newline='\n')
    print(model, [p['triangles'] for p in parts])


if __name__ == '__main__':
    main()

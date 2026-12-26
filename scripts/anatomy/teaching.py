"""Original left-knee teaching surfaces, in SPL coordinates. No image tracing.

python scripts/anatomy/teaching.py path/to/atlas.zip
Requires the SPL converter environment and scipy. Rerun after changing a guide.
Guides below are hand-authored *illustrative* control points, in mm, +X lateral,
+Y proximal, +Z anterior. Neither thickness nor insertion areas are measurements.
"""
import gzip
import json
import sys
import zipfile
from functools import lru_cache
from pathlib import Path

import numpy as np
import trimesh
from scipy import ndimage as nd
from scipy.interpolate import CubicSpline
from scipy.spatial import cKDTree

from guides import REFERENCES as GUIDE_REFS, build_guides
from compare import load, ROOT
from convert import check, encode_glb, sha
HASH = '77bf29363f0659068ad72b9604adbc4030b1b8ba9a2c5f0ed28c4e9b626fa0a3'


def verify_grid(raw):
    header, compressed = raw.split(b'\n\n', 1)
    check(b'space: left-posterior-superior' in header and b'sizes: 512 512 119' in header and
          b'endian: little' in header and b'encoding: gzip' in header, 'New segmentation')
    return np.frombuffer(gzip.decompress(compressed), '<i2').reshape(119, 512, 512)




OUT = ROOT / 'spl'
SPL = json.loads((OUT / 'manifest.json').read_text(encoding='utf8'))
REFERENCES = {
    **GUIDE_REFS,
    'extensor': 'https://pmc.ncbi.nlm.nih.gov/articles/PMC2772911/',
    'retinacula': 'https://pmc.ncbi.nlm.nih.gov/articles/PMC8834464/',
    'lateral': 'https://pmc.ncbi.nlm.nih.gov/articles/PMC2764350/',
    'genus': 'https://pmc.ncbi.nlm.nih.gov/articles/PMC6133144/',
    'fat': 'https://pmc.ncbi.nlm.nih.gov/articles/PMC4545008/',
    'bursae': 'https://pmc.ncbi.nlm.nih.gov/articles/PMC3354353/',
    'recess': 'https://pmc.ncbi.nlm.nih.gov/articles/PMC3675245/',
    'mri': 'https://pmc.ncbi.nlm.nih.gov/articles/PMC7571514/',
    'plica': 'https://pmc.ncbi.nlm.nih.gov/articles/PMC6036933/',
    'posterior': 'https://pubmed.ncbi.nlm.nih.gov/17403797/',
    'oblique': 'https://pmc.ncbi.nlm.nih.gov/articles/PMC5311875/',
    'arcuate': 'https://pmc.ncbi.nlm.nih.gov/articles/PMC10857999/',
    'popliteus': 'https://pmc.ncbi.nlm.nih.gov/articles/PMC8173307/',
    'wrisberg': 'https://pmc.ncbi.nlm.nih.gov/articles/PMC7903841/',
    'medial': 'https://pmc.ncbi.nlm.nih.gov/articles/PMC9702019/',
    'vessels': 'https://www.ncbi.nlm.nih.gov/books/NBK544319/',
    'saphenous': 'https://pmc.ncbi.nlm.nih.gov/articles/PMC11671740/',
    'posteromedial': 'https://pmc.ncbi.nlm.nih.gov/articles/PMC8447233/',
    'root': 'https://pmc.ncbi.nlm.nih.gov/articles/PMC9194705/',
    'variation': 'https://pmc.ncbi.nlm.nih.gov/articles/PMC4188287/',
}
PARTS, MESHES = [], {}
POS = {}
SP = SPL['labelSpacingMm'][0]


def unit(v):
    return v / np.maximum(np.linalg.norm(v, axis=-1, keepdims=True), 1e-8)


def sample(a, t):
    return CubicSpline(np.linspace(0, 1, len(a)), a, bc_type='natural')(t)


@lru_cache(None)
def index(label):
    return cKDTree(POS[label])


def snap(label, xyz):
    return POS[label][index(label).query(xyz)[1]]


def xyz_at(grid, v):
    x, y, z = v.T
    return nd.map_coordinates(grid, (59 + y, (255.5 + z/SP)/2, (255.5 + x/SP)/2),
                              order=1, mode='nearest')


def distance_field(grid):
    # Half resolution in plane. Compute a collision guard against the hard
    # scaffold, not an estimate of the true boundary of any missing tissue.
    solid = np.isin(grid[:, ::2, ::2], [95, 96, 97, 98, 83, 84, 85, 86])
    spacing = (1, SP*2, SP*2)
    field = nd.distance_transform_edt(~solid, spacing) - nd.distance_transform_edt(solid, spacing)
    field = nd.gaussian_filter(field.astype('f'), .85)
    gy, gz, gx = np.gradient(field, *spacing)
    return field, [gx, gy, gz]


def guide(v, axes, labels, gap):
    # Keep a retinaculum, bursa or ligament on its own side of the source
    # envelope. Orthographic support along a named anatomical direction.
    ray = unit(np.array(axes, float))
    u = np.cross([0, 1, 0], ray)
    frame = np.array([u, [0, 1, 0], ray]).T
    xyz = np.concatenate([POS[k] for k in labels]) @ frame
    ht = np.full((321, 321), -100.)
    np.maximum.at(ht, tuple(np.rint(160 + 2*xyz[:, :2]).astype(int).T), xyz[:, 2])
    ht = nd.gaussian_filter(nd.maximum_filter(ht, size=5), 2.3)
    p = v @ frame
    front = nd.map_coordinates(ht, (160 + 2*p[:, :2]).T, order=1)
    p[:, 2] = np.maximum(p[:, 2], front + gap)
    return p @ frame.T


def sheet(rows, thickness, drape=None, *, taper=.2, n=32, w=16):
    # A rounded lenticular cross-section around an individually contoured
    # mid-surface. Sample longer curved sheets more densely than short folds.
    t = np.linspace(0, 1, n + 1)
    a = np.arange(w*2) * np.pi / w
    coord = (1-np.cos(a)) / 2
    by_row = sample(np.asarray(rows, float).transpose(1, 0, 2), coord)
    mid = sample(by_row.transpose(1, 0, 2), t)
    if drape:
        mid = guide(mid.reshape(-1, 3), *drape).reshape(mid.shape)
        mid = nd.gaussian_filter(mid, (.86, .68, 0), mode=('nearest', 'wrap', 'nearest'))
    tang = np.gradient(mid, axis=0)
    across = np.gradient(mid[:, :w+1], axis=1)
    norm = unit(np.cross(tang[:, :w+1], across))
    norm = np.concatenate([norm, norm[:, -2:0:-1]], axis=1)
    depth = np.sin(a) * thickness / 2
    edge = np.sin(np.pi*t).clip(0)**.45
    vertices = mid + norm * depth[None, :, None] * (taper + (1-taper)*edge[:, None, None])
    faces = []
    for j in range(n):
        for i in range(2*w):
            a0, b = 2*w*j+i, 2*w*j+(i+1) % (2*w)
            faces.extend([(a0, b, b+2*w), (a0, b+2*w, a0+2*w)])
    for i in range(w):
        for f in [(i, (-i) % (2*w), i+1), (i+1, (-i) % (2*w), (-i-1) % (2*w))]:
            if len(set(f)) == 3:
                faces.extend([f, tuple(2*w*n+k for k in reversed(f))])
    return trimesh.Trimesh(vertices.reshape(-1, 3), faces, process=False)


def band(points, width, axis, depth, drape=None, **opts):
    pts = np.array(points, float)
    tangent = unit(np.gradient(pts, axis=0))
    across = unit(axis - tangent * (tangent @ axis)[:, None])
    extent = across * np.broadcast_to(width, len(pts))[:, None] / 2
    return sheet(np.stack([pts-extent, pts, pts+extent], axis=1), depth, drape, **opts)


def add(name, zh, en, layer, plate, ref, relation, view, labels, mesh, *,
        guide_type=None, locator=None, refs=()):
    key = ('GD' if guide_type else 'ED') + name
    v = mesh.vertices.copy()
    if not mesh.is_winding_consistent:
        mesh.fix_normals()
    check(mesh.is_watertight and mesh.is_winding_consistent, key)
    before = v.copy()
    for _ in range(9):
        target = .65 if layer in ('synovium', 'membrane') or key == 'EDMD' else .27
        if guide_type and layer == 'vessel':
            target = .78
        gap = target - xyz_at(FIELD, v)
        # A drawn joint-line contour lies on the surface by construction.
        # Outside the volume there is no field: never extrapolate end slices.
        if key == 'GDJC':
            break
        hit = (gap > .005) & (abs(v[:, 1]) <= 59)
        if not hit.any():
            break
        out = np.stack([xyz_at(g, v[hit]) for g in GRAD], axis=1)
        v[hit] += unit(out) * np.minimum(gap[hit], 1.8)[:, None]
    mesh.vertices = v
    if mesh.volume < 0:
        mesh.invert()
    check(mesh.volume > .1 and mesh.area_faces.min() > 1e-9, key)
    distances = np.linalg.norm(v-before, axis=1)
    anchors = []
    for i in labels:
        d, ix = index(i).query(v)
        j = d.argmin()
        anchors.append(dict(label='SPL'+str(i) if isinstance(i, int) else i, sourceMm=POS[i][ix[j]].round(4).tolist(),
                            vertex=int(j), gapMm=round(float(d[j]), 4)))
    points = np.vstack([v, mesh.triangles_center])
    scope = abs(points[:, 1]) <= 59
    if key == 'GDJC':
        scope[:] = False
    p = xyz_at(FIELD, points[scope])
    clearance = round(float(p.min()), 4) if len(p) else None
    annotation = {}
    if guide_type:
        check(all(r in REFERENCES for r in refs), key)
        annotation = dict(guideType=guide_type, evidence=locator, citations=refs,
                          ordinateMm=[round(float(y), 3) for y in (v[:, 1].min(), v[:, 1].max())],
                          checkedSamples=int(scope.sum()), totalSamples=len(points),
                          outsideSamples=int((abs(points[:, 1]) > 59).sum()))
    elif key in ('EDMR', 'EDLR', 'EDOP'):
        annotation['citations'] = [ref, 'bands' if key == 'EDOP' else 'retinacular' if key == 'EDMR' else 'retinacula']
    print(key, 'move/max', round(float(distances.max()), 2), 'min', clearance,
          'near', [a['gapMm'] for a in anchors])
    if len(p) and p.min() < 0:
        print('Check', points[scope][np.argmin(p)])
    check((not len(p) or p.min() >= 0) and key not in MESHES and ref in REFERENCES, key)
    PARTS.append(dict(id=key, zh=zh, en=en, layer=layer, plate=plate, reference=ref,
                      note=relation, view=view, anchors=anchors, side='left', review='pending',
                      method=('Orientation guide, not a measured tissue or boundary.' if guide_type else
                              'Original guided loft in SPL coordinates. Not a segmentation.'),
                      **annotation, triangles=len(mesh.faces), minGuardMm=clearance,
                      maxCorrectionMm=round(float(distances.max()), 4)))
    MESHES[key] = mesh
    POS[key] = v


def anterior():
    add('QT', '股四头肌腱', 'Quadriceps tendon', 'tendon', 494, 'extensor',
        '上接股四头肌，下接髌底。展示扫描范围内共同腱段，未分辨四块肌的腱层。', 'whole', [98, 13],
        sheet([[[-4, 35, 40], [6, 38, 41], [17, 39, 39], [29, 35, 35]],
               [[-4, 42, 41], [7, 43, 41], [18, 44, 39], [29, 41, 35]],
               [[-3, 51, 40], [8, 51, 39], [19, 51, 37], [30, 51, 32]],
               [[0, 59, 38], [10, 59, 39], [20, 59, 35], [29, 59, 28]]],
              6.2, taper=.76))
    add('VI', '股中间肌下段', 'Vastus intermedius, distal portion', 'muscle', 494, 'genus',
        '股骨前方，股四头肌腱深面。仅示远端肌腱移行区域。', 'extensor', [95, 12, 'EDQT'],
        sheet([[[0, 52, 26], [13, 51, 29], [28, 49, 24], [34, 45, 13]],
               [[-2, 55, 26], [14, 54, 29], [27, 54, 24], [34, 54, 11]],
               [[-5, 59, 26], [14, 59, 27], [27, 59, 22], [34, 59, 11]]], 9, taper=.61, n=16))
    add('AG', '膝关节肌', 'Articularis genus', 'muscle', 494, 'genus',
        '股中间肌深面，沿股骨前方至髌上囊近端，示意囊壁牵拉部。', 'recess', [95, 'EDVI'],
        band([[6, 59, 18], [8, 55, 21], [9, 51, 22], [10, 48, 23]],
             [13, 15, 16, 13], [1, 0, 0], 3.2, n=16))
    add('IT', '髂胫束膝段延续', 'Iliotibial tract to Gerdy tubercle', 'tendon', 494, 'lateral',
        '从 SPL43 下缘向前下走行，止于胫骨前外侧 Gerdy 结节区。上段与补段合计为一条束。', 'lateral', [43, 96],
        sheet([[[39, 34, -15], [42, 33, -3], [40, 32, 9]],
               [[42, 16, -14], [43, 16, 0], [41, 16, 13]],
               [[43, 1, -12], [44, 1, 3], [41, 1, 13]],
               [[46, -13, -10], [47, -13, 1], [44, -13, 12]],
               [[47, -24, -8], [48, -24, 1], [43, -24, 10]],
               [[46, -30, -6], [46, -31, 1], [41, -30, 9]]],
              2.4, ([1, 0, .2], [95, 96, 83, 81, 9], .42), taper=.56))
    add('MR', '髌内侧支持带', 'Medial patellar retinaculum', 'retinaculum', 493, 'retinacula',
        '由股内侧肌腱膜沿髌骨内缘向内侧关节囊展开，远端延向胫骨前内侧。', 'whole', [98, 13, 96],
        # Thin anterior confluence and a broad transverse extension. The
        # medial gutter and the fat pad remain visible through the apron.
        sheet([[[-5, 34, 40], [-10, 33, 40], [-14, 31, 38], [-18, 28, 36]],
               [[-8, 28, 44], [-14, 25, 41], [-23, 22, 35], [-31, 16, 23]],
               [[-8, 21, 43], [-17, 17, 40], [-29, 13, 29], [-40, 6, 6]],
               [[-6, 13, 40], [-15, 9, 37], [-29, 4, 26], [-41, 0, 4]],
               [[-1, 4, 38], [-13, -2, 33], [-25, -6, 24], [-37, -9, 5]],
               [[5, -10, 33], [-5, -14, 28], [-14, -18, 23], [-24, -22, 10]],
               [[9, -25, 24], [3, -26, 22], [-4, -29, 19], [-11, -31, 14]],
               [[12, -34, 19], [8, -35, 18], [4, -35, 17], [1, -34, 16]]],
              .73, ([-.6, 0, 1], [95, 96, 83, 9, 82], .5), n=44, w=26, taper=.09))
    add('LR', '髌外侧支持带', 'Lateral patellar retinaculum', 'retinaculum', 493, 'lateral',
        '股外侧肌下方，连于髌外缘、髂胫束和外侧囊壁。与内侧分开显示。', 'whole', [98, 12, 'EDIT'],
        sheet([[[26, 37, 34], [29, 38, 30], [31, 39, 27], [33, 40, 22]],
               [[32, 32, 32], [33, 33, 29], [37, 31, 22], [40, 28, 8]],
               [[33, 24, 32], [36, 23, 28], [39, 20, 21], [43, 16, 5]],
               [[31, 14, 33], [36, 13, 28], [40, 10, 22], [44, 4, 5]],
               [[30, 3, 34], [36, 1, 31], [42, -1, 22], [46, -9, 6]],
               [[32, -8, 32], [39, -11, 26], [44, -14, 17], [48, -18, 5]],
               [[35, -25, 22], [39, -27, 17], [44, -28, 11], [46, -29, 4]],
               [[32, -37, 15], [34, -37, 14], [36, -36, 13], [38, -35, 12]]],
              .68, ([1, 0, .85], [95, 96, 83, 9, 81], .46), n=40, w=20, taper=.09))
    add('SF', '髌上脂肪体', 'Suprapatellar fat pad', 'pad', 498, 'fat',
        '在股四头肌腱深面、髌上隐窝前方，沿髌底上缘呈楔形。', 'recess', [98, 'EDQT'],
        band([[13, 44, 33], [14, 46, 33], [14, 49, 32], [14, 53, 32]],
             [20, 26, 23, 12], [1, 0, -.1], 5.8, n=20))

def posterior():
    add('ST', '缝匠肌腱', 'Sartorius tendon at pes anserinus', 'tendon', 493, 'medial',
        '缝匠肌远端由内后方向胫骨前内侧转折，覆盖股薄肌腱与半腱肌腱，示鹅足浅部。', 'medial', [19, 96, 48],
        band([[-32, -32, -1], [-27, -39, 2], [-21, -44, 4], [-16, -48, 6], [-7, -51, 7]],
             [6, 8, 10, 12, 14], [0, 0, 1], 2, ([-1, 0, 1], [96, 34], .2)))
    add('SM', '半膜肌腱', 'Semimembranosus tendon, direct arm', 'tendon', 497, 'posterior',
        '沿半膜肌远端后内缘下行，直臂达胫骨后内侧，向外上与腘斜韧带相续。', 'posterior', [16, 96],
        band([[-29, 3, -38], [-29, -9, -37], [-27, -19, -33], [-26, -26, -30], [-24, -31, -26]],
             [5, 7, 8, 9, 10], [1, 0, 0], 3.8))
    add('OP', '腘斜韧带', 'Oblique popliteal ligament', 'ligament', 497, 'oblique',
        '由半膜肌腱扩展向外上斜跨囊后壁，至股骨外侧髁后方。又名斜腘韧带。', 'posterior', ['EDSM', 95],
        # Variable upper expansion, tapering centrally between insertions.
        sheet([[[-27, -26, -30], [-26, -22, -32], [-25, -18, -33]],
               [[-17, -23, -30], [-17, -19, -32], [-17, -16, -31]],
               [[-4, -17, -31], [-5, -14, -31], [-6, -11, -30]],
               [[9, -11, -34], [7, -8, -36], [5, -5, -35]],
               [[18, -6, -38], [15, -1, -39], [12, 2, -37]],
               [[24, -2, -36], [21, 5, -39], [18, 9, -38]],
               [[27, 2, -35], [25, 8, -36], [22, 13, -35]]], 1.02,
              ([0, 0, -1], [95, 96, 83, 81, 82, 32], .55), n=42, taper=.1))
    add('AR', '腘弓状韧带', 'Arcuate popliteal ligament', 'ligament', 498, 'arcuate',
        '从腓骨头后方弓跨腘肌腱，向内汇入关节囊后壁。示典型内侧弓束，分支有变异。', 'posterior', [97, 44, 'EDOP'],
        band([[43, -31, -46], [40, -24, -44], [35, -17, -42], [29, -9, -39],
              [23, -9, -39], [18, -15, -41], [13, -18, -40]],
             [3.8, 3.2, 3.5, 4.7, 4.5, 3.3, 2.7], [1, 1, 0], .94,
             ([0, 0, -1], [95, 96, 44, 81], .58)))
    add('FH', '腓骨头后韧带', 'Posterior superior tibiofibular ligament', 'ligament', 498, 'arcuate',
        '横过近侧胫腓关节后方，连接腓骨头后面和胫骨外侧髁后缘。', 'posterior', [97, 96],
        band([[39, -30, -43], [36, -29, -42], [32, -27, -40], [29, -25, -37]],
             [4.8, 5.8, 4.8, 4.2], [0, 1, 0], .91, n=16))
    add('PL', '跖肌近段', 'Plantaris, proximal belly', 'muscle', 497, 'posterior',
        '股骨外侧髁上区起，向内下经腓肠肌外侧头深面。仅示近段，细腱不作延长。', 'posterior', [95, 21],
        band([[27, 24, -16], [28, 20, -28], [29, 15, -36], [30, 8, -39],
              [29, 1, -40], [26, -8, -40], [22, -18, -42], [18, -28, -43]],
             [4, 7, 9, 10, 9, 8, 6, 3], [1, 0, 0], 3.1,
             ([0, 0, -1], [95, 83], .6), n=42))
    add('IM', '小腿骨间膜近段', 'Proximal interosseous membrane of leg', 'membrane', 497, 'mri',
        '展示近侧胫腓骨间隙下缘的膜片，胫前血管穿行区域留空。', 'posterior', [96, 97],
        sheet([[[30, -53, -17], [32, -53, -21], [34, -52, -26]],
               [[29, -56, -16], [32, -56, -20], [35, -56, -25]],
               [[28, -59, -15], [32, -59, -20], [35, -59, -25]]], .75, n=10, w=8))
    add('TR', '膝横韧带', 'Anterior transverse intermeniscal ligament', 'ligament', 496, 'mri',
        '沿胫骨平台前缘连两半月板前角区，位于前交叉韧带前方。仅示常见连接型。', 'plateau', [82, 81],
        band([[5, -18, 14], [9, -16, 13], [13, -15, 10], [17, -14, 6], [20, -13, 0]],
             [2.9, 2.4, 2.1, 2.2, 3], [0, 1, 0], 1.85, w=10))
    add('WR', '板股后韧带', 'Posterior meniscofemoral ligament of Wrisberg', 'ligament', 496, 'wrisberg',
        '外侧半月板后角至股骨内侧髁外面，经后交叉韧带后方。即后半月板股骨韧带，个体有变异。', 'cross', [81, 32, 95],
        band([[8, -10, -26], [5, -9, -25], [0, -7, -23], [-5, -5, -21],
              [-9, -3, -19], [-14, -1, -17]], [3, 3, 3.4, 3.8, 4.4, 5], [0, 1, 0], 1.65, w=12))


def bursae():
    # Flattened potential spaces. Thickness shown for legibility. These
    # surfaces don't assert effusion, volumes or communications in the scan.
    def sac(name, zh, en, plate, note, view, labels, pts, sizes, axis, depth, drape=None):
        add(name, zh, en, 'bursa', plate, 'bursae' if plate != 495 else 'recess',
            note + ' 示潜在间隙，厚度仅为辨认。', view, labels,
            band(pts, [sizes[0]*.28, *sizes[1:-1], sizes[-1]*.26], axis, depth*.39,
                 drape, n=28, w=16, taper=.04))

    sac('SP', '髌上囊', 'Suprapatellar recess', 494, '股四头肌腱与股骨之间，自髌底后方向上延伸。',
        'recess', [95, 'EDSF', 'EDAG'], [[12, 34, 24], [11, 40, 25], [11, 45, 26], [10, 49, 26], [10, 52, 25]],
        [18, 31, 34, 29, 12], [1, 0, -.08], 2.5, ([0, 0, 1], [95, 83], .45))
    sac('PP', '髌前皮下囊', 'Subcutaneous prepatellar bursa', 498, '在髌骨前方、皮下，贴近髌前面。',
        'bursae', [98], [[13, 9, 43], [12, 13, 44], [11, 20, 45], [11, 25, 46],
                        [10, 31, 45], [7, 35, 44], [5, 37, 42]],
        [6, 14, 24, 27, 22, 11, 6], [1, 0, -.16], 1.8, ([0, 0, 1], [98, 35], .51))
    sac('IP', '髌下皮下囊', 'Superficial infrapatellar bursa', 498, '在胫骨粗隆和髌韧带远端的浅面。',
        'bursae', [35, 96], [[25, -52, 19], [25, -48, 19], [25, -43, 21], [24, -39, 22],
                   [22, -35, 23], [20, -32, 23]],
        [4, 11, 15, 14, 9, 4], [1, 0, -.18], 1.5, ([0, 0, 1], [96, 35], .9))
    sac('DI', '髌下深囊', 'Deep infrapatellar bursa', 498, '在髌韧带远端与胫骨前面之间，位于髌下脂肪体下方。',
        'deepBursa', [35, 96], [[23, -37, 18], [23, -34, 18], [22, -30, 18.3], [21, -27, 18.5]],
        [5, 15, 19, 8], [1, 0, -.12], 1.35, ([0, 0, 1], [96], .7))
    sac('AN', '鹅足囊', 'Pes anserine bursa', 493, '在鹅足诸腱深面，邻近胫侧副韧带胫骨端。',
        'medBursa', [96, 34, 48, 'EDST'], [[-27, -34, -3], [-24, -38, -2], [-20, -43, -1], [-16, -48, 0], [-12, -51, 0]],
        [4, 12, 14, 11, 5], [0, 0, 1], 1.5, ([-1, 0, .2], [96, 34], .45))
    sac('SB', '半膜肌腱下囊', 'Semimembranosus bursa', 493, '在半膜肌直腱与胫骨内侧髁后缘之间。与腓肠肌腱下囊分示。',
        'medBursa', [96, 'EDSM'], [[-25, -31, -28], [-26, -28, -29], [-26, -24, -29], [-25, -20, -28]],
        [3, 9, 9, 3], [1, 0, -.45], 1.4, ([-.5, 0, -1], [96], .4))
    sac('IB', '髂胫束下囊', 'Iliotibial bursa', 493, '在股骨外上髁与髂胫束深面之间。',
        'latBursa', [95, 'EDIT'], [[41, 1, -5], [41, 6, -5], [41, 12, -5], [40, 16, -5]],
        [5, 12, 15, 5], [0, 0, 1], 1.6, ([1, 0, 0], [95], .4))
    sac('FB', '腓侧副韧带下囊', 'Bursa deep to fibular collateral ligament', 495, '在腓侧副韧带深面，邻腘肌腱。',
        'latBursa', [33, 44], [[40, 7, -21], [41, 2, -23], [42, -4, -25], [42, -9, -27]],
        [3, 7, 8, 3], [0, 0, 1], 1.4, ([1, 0, 0], [95, 44], .2))
    sac('BB', '股二头肌腱下囊', 'Biceps femoris subtendinous bursa', 498, '股二头肌腱深面，邻腓侧副韧带远端和腓骨头。',
        'latBursa', [97, 33, 42], [[54, -36, -36], [53, -31, -36], [51, -27, -36], [49, -22, -35]],
        [3, 8, 9, 3], [0, 0, 1], 1.2, ([1, 0, 0], [97, 33], .1))
    sac('GM', '腓肠肌内侧头腱下囊', 'Medial gastrocnemius subtendinous bursa', 497, '股骨内侧髁后面与腓肠肌内侧头之间。',
        'postBursa', [95, 20], [[-15, -3, -30], [-15, 1, -30], [-15, 8, -28], [-16, 13, -26]],
        [4, 12, 15, 6], [1, 0, .3], 1.7, ([0, 0, -1], [95, 83], .6))
    sac('GL', '腓肠肌外侧头腱下囊', 'Lateral gastrocnemius subtendinous bursa', 497, '股骨外侧髁后面与腓肠肌外侧头之间。',
        'postBursa', [95, 21], [[22, -1, -38], [22, 5, -39], [22, 10, -38], [22, 15, -36]],
        [4, 13, 12, 4], [1, 0, .05], 1.7, ([0, 0, -1], [95, 83], .5))
    sac('PR', '腘肌下隐窝', 'Subpopliteal recess', 495, '沿腘肌腱深面自外侧半月板后外缘向下延伸。',
        'latBursa', [44, 81, 96], [[39, -5, -24], [38, -10, -28], [34, -15, -33], [29, -20, -37], [25, -25, -38]],
        [3, 6, 8, 6, 2], [0, 1, 0], 1.5)

def capsule():
    # Cuff, open anteriorly at the extensor mechanism. The joint line is
    # oblique in this particular volume. Left and right sides are not mirrored.
    rows = np.array([
        [[-9, 30, 18], [-24, 25, 15], [-36, 20, 2], [-36, 18, -15], [-25, 22, -23],
         [-12, 23, -21], [1, 26, -17], [14, 26, -23], [26, 23, -27], [33, 21, -18],
         [35, 24, -3], [32, 26, 15], [27, 32, 21]],
        [[-14, 11, 27], [-29, 9, 21], [-42, 8, 1], [-42, 8, -18], [-30, 9, -31],
         [-16, 10, -30], [1, 11, -26], [17, 13, -36], [30, 12, -35], [38, 11, -22],
         [40, 11, -3], [38, 10, 19], [32, 11, 28]],
        [[-14, -3, 29], [-30, -4, 18], [-41, -6, 2], [-40, -6, -18], [-30, -6, -31],
         [-16, -5, -31], [1, -3, -30], [18, 0, -37], [31, 0, -36], [40, 0, -23],
         [42, 0, -6], [40, -1, 16], [34, 1, 26]],
        [[-11, -19, 21], [-26, -21, 13], [-34, -21, 0], [-34, -21, -16], [-27, -21, -26],
         [-14, -21, -29], [2, -19, -33], [18, -14, -36], [32, -12, -36], [43, -11, -26],
         [46, -11, -11], [43, -12, 3], [32, -14, 9]],
        [[-7, -29, 17], [-20, -30, 10], [-30, -30, -2], [-31, -29, -17], [-26, -30, -27],
         [-13, -30, -31], [2, -29, -33], [19, -25, -35], [33, -24, -38], [45, -23, -26],
         [48, -23, -11], [43, -23, 4], [31, -25, 11]]
    ], float)
    # Wrap only around the articular margins. Leave the posterior central
    # reflection open rather than depicting intracapsular cruciates as synovial.
    delta = unit((rows - [4, 0, -6]) * [1, 0, 1])
    add('CA', '膝关节囊纤维层', 'Fibrous capsule of knee', 'membrane', 493, 'posterior',
        '沿股骨和胫骨关节缘包绕两侧与后壁，前方在伸膝装置处开放。示意囊壁，未还原全部返折。',
        'capsule', [95, 96, 81, 82, 'EDOP'], sheet(rows + 1.79*delta, .86, n=42, w=96))
    syn = rows + .92*delta
    syn[0, :, 1] -= 3
    syn[-1, :, 1] += 3
    syn[:, 6, 2] = [-16, -13, -7, -9, -17]
    # Two separately fitted gutters under one selectable membrane. Exclude
    # the intercondylar middle strip where the reflection is not delineated.
    gutters = [sheet(a, .55, n=45, w=54) for a in (syn[:, :6], syn[:, 7:])]
    add('SY', '滑膜内外侧部', 'Synovial lining, medial and lateral gutters', 'synovium', 495, 'plica',
        '位于纤维层内面，示内外侧沟和部分后壁。髁间与交叉韧带处开放，不把整个关节封成实心囊。',
        'synovial', [95, 96, 81, 82, 'EDCA'], trimesh.util.concatenate(gutters))
    add('IF', '髌下滑膜襞', 'Infrapatellar plica', 'synovium', 494, 'plica',
        '由股骨髁间窝前部向前下方连于髌下脂肪体，位于前交叉韧带前。襞形有个体差异。',
        'plicae', [95, 9, 31], band([[3, -8, -1], [4, -10, -2.5], [5, -11.8, 0], [5, -12.4, 4],
                                    [6, -12.6, 8]], [1.4, 1.6, 1.7, 2.1, 3], [1, 0, 0], .67, w=10))
    for key, title, en, points in [
            ('AM', '内侧翼状襞', 'Medial alar fold', [[6, -12.5, 8], [1, -13, 17], [-9, -10, 22],
                                                   [-16, -4, 23], [-18, 3, 24]]),
            ('AL', '外侧翼状襞', 'Lateral alar fold', [[6, -12.5, 8], [18, -12, 16], [26, -8, 17],
                                                    [32, -4, 20], [34, 3, 24]])]:
        add(key, title, en, 'synovium', 494, 'plica', '由髌下襞延向脂肪体侧缘，示翼状返折。形态与范围有变异。',
            'plicae', [9, 'EDIF'], band(points, [3, 5, 7, 8, 4], [0, 1, 0], .86, ([0, 0, 1], [95, 83], .22), w=10))


def arteries():
    # Indicative proximal paths only. Do not close an arterial ring or
    # assert a particular anastomosis in this subject.
    for name, zh, en, labels, points in [
        ('IA', '膝下内侧动脉', 'Inferior medial genicular artery', [71, 96, 34],
         [[14, -21, -41], [5, -24, -38], [-7, -26, -36], [-19, -27, -32], [-27, -27, -27],
          [-32, -28, -18], [-31, -29, -7], [-28, -30, 3], [-19, -31, 11], [-9, -31, 18], [0, -29, 20]]),
        ('IL', '膝下外侧动脉', 'Inferior lateral genicular artery', [71, 96, 33],
         [[15, -18, -41], [23, -19, -39], [31, -20, -37], [38, -21, -32], [43, -21, -26],
          [47, -21, -18], [48, -21, -9], [46, -20, 1], [42, -19, 9], [36, -19, 14]])]:
        add(name, zh, en, 'vessel', 499, 'vessels',
            '自腘动脉向相应胫骨髁绕行，经侧副韧带深部向前。仅示近段走向，远端吻合与管径未确认。',
            'arteries', labels, band(points, 1.18, [0, 1, 0], 1.18, n=68, w=8, taper=.92))


def landmarks():
    # A point is a query of one named source surface, never a new mesh.
    # The display radius is a hit target, not a footprint measurement.
    for number, (label, zh, en, plate, side, point, note) in enumerate([
        (95, '股骨内上髁', 'Medial epicondyle of femur', 493, 'medial', [-43, 8, 1], '股骨内侧髁上方，邻胫侧副韧带起端。'),
        (95, '股骨外上髁', 'Lateral epicondyle of femur', 494, 'lateral', [40, 12, -12], '股骨外侧髁上方，邻腓侧副韧带和髂胫束。'),
        (95, '收肌结节区', 'Adductor tubercle', 496, 'medial', [-37, 20, 0], '内上髁近侧，对照大收肌腱下端。'),
        (95, '股骨内侧髁', 'Medial femoral condyle', 494, 'front', [-25, -8, 16], '髁间窝内侧，向下与胫骨内侧髁相对。'),
        (95, '股骨外侧髁', 'Lateral femoral condyle', 494, 'front', [27, -4, 19], '髁间窝外侧，对照腓骨所在侧。'),
        (95, '股骨腘面', 'Popliteal surface of femur', 498, 'back', [2, 36, -12], '股骨远端后面，位于两髁上方。'),
        (95, '股骨髁间窝', 'Intercondylar fossa', 496, 'back', [-3, 8, -14], '从后方辨认两侧髁之间的凹陷。'),
        (95, '腘肌腱股骨附着区', 'Femoral attachment of popliteus', 494, 'lateral', [38, 3, -17], '外侧髁外面，邻腘肌腱近端。'),
        (95, '关节囊股骨附着区', 'Femoral capsular attachment region', 498, 'back', [0, 25, -18], '股骨后面髁上区，示囊壁近端相对位置。'),
        (96, '胫骨内侧髁', 'Medial tibial condyle', 497, 'medial', [-30, -30, -10], '胫骨近端内侧，邻胫侧副韧带。'),
        (96, '胫骨外侧髁', 'Lateral tibial condyle', 497, 'lateral', [49, -29, -10], '邻近腓骨头，位于其前上方。'),
        (96, '胫骨粗隆', 'Tibial tuberosity', 493, 'front', [25, -47, 18], '胫骨前面，髌韧带胫骨端所在区域。'),
        (96, 'Gerdy 结节区', 'Gerdy tubercle', 494, 'front', [43, -30, 9], '胫骨外侧髁前外方，髂胫束远端附着区。'),
        (96, '髁间隆起', 'Intercondylar eminence', 495, 'top', [9, -11, -14], '胫骨两关节面之间的隆起。'),
        (96, '胫骨内侧上关节面', 'Medial tibial plateau', 495, 'top', [-16, -21, -5], '内侧半月板深面。'),
        (96, '胫骨外侧上关节面', 'Lateral tibial plateau', 495, 'top', [29, -15, -15], '外侧半月板深面。'),
        (96, '前交叉韧带胫骨附着区', 'ACL tibial insertion', 495, 'top', [2, -17, 0], '髁间前区，按前交叉韧带下端定位。'),
        (96, '后交叉韧带胫骨附着区', 'PCL tibial insertion', 495, 'back', [4, -27, -33], '髁间后区向胫骨后面延伸。'),
        (96, '关节囊胫骨附着区', 'Tibial capsular attachment region', 498, 'back', [-16, -29, -30], '后内侧胫骨平台边缘下方，示局部附着。'),
        (97, '腓骨头', 'Head of fibula', 493, 'lateral', [55, -34, -36], '胫骨近端外侧，股二头肌腱与腓侧副韧带止端。'),
        (97, '腓骨颈', 'Neck of fibula', 497, 'lateral', [52, -54, -31], '腓骨头远侧变细处，邻腓总神经。'),
        (98, '髌骨底', 'Base of patella', 494, 'front', [13, 43, 33], '髌骨上缘，对照股四头肌腱。'),
        (98, '髌骨尖', 'Apex of patella', 494, 'front', [16, 4, 31], '髌骨下端，对照髌韧带。'),
        (98, '髌骨后关节面', 'Patellar articular surface', 494, 'back', [11, 22, 25], '面向股骨滑车，定位于软骨深面的骨面。'),
        (83, '股骨内侧髁关节面', 'Medial femoral articular surface', 496, 'bottom', [-23, -21, -5], '股骨内侧髁远端关节软骨表面。'),
        (83, '股骨外侧髁关节面', 'Lateral femoral articular surface', 496, 'bottom', [24, -14, -10], '股骨外侧髁远端关节软骨表面。'),
        (96, '内侧半月板前角附着区', 'Medial meniscus anterior root region', 495, 'top', [8, -18, 14], '胫骨平台前缘附近，按内侧半月板前角邻面定位。个体间有变异。'),
        (96, '内侧半月板后角附着区', 'Medial meniscus posterior root region', 495, 'top', [-4, -18, -21], '内侧髁间结节后方、后交叉韧带胫骨端前方。'),
        (96, '外侧半月板前角附着区', 'Lateral meniscus anterior root region', 495, 'top', [11, -14, -7], '髁间前区，邻前交叉韧带胫骨端。'),
        (96, '外侧半月板后角附着区', 'Lateral meniscus posterior root region', 495, 'top', [6, -13, -20], '外侧髁间结节后内方，邻后交叉韧带。'),
        (96, '半膜肌腱止点沟区', 'Groove for semimembranosus', 500, 'back', [-26, -31, -26], '胫骨内侧髁后面，半膜肌腱直臂止端。'),
        (96, '滑膜胫骨附着区示例', 'Tibial synovial attachment region', 495, 'top', [-26, -26, 1], '示胫骨上关节面内缘附近的局部关系，完整附着线未分割。'),
        (97, '腓骨头尖', 'Apex of head of fibula', 500, 'back', [41, -27, -45], '腓骨头后上方突起，邻近弓状韧带。'),
    ], start=36):
        xyz = snap(label, point)
        relation = {36: 34, 37: 33, 38: 41, 43: 44, 47: 35, 52: 31, 53: 32,
                    62: 82, 63: 82, 64: 81, 65: 81, 66: 16}.get(number)
        evidence = {}
        if relation:
            distance = float(index(relation).query(xyz)[0])
            check(distance < 2.6, zh)
            evidence = dict(adjacent='SPL'+str(relation), distanceMm=round(distance, 4))
        PARTS.append(dict(id='LM' + str(number), **evidence, parent='SPL'+str(label), zh=zh, en=en, plate=plate,
                          positionMm=xyz.round(5).tolist(), note=note, view=side, side='left', review='pending',
                          layer='landmark', method='Surface location on SPL native mesh. Not a segmented footprint.'))


def medial():
    # Dissection alternative, never display these bands with composite SPL34.
    add('MC', '胫侧副韧带浅层', 'Superficial MCL', 'ligament', 495, 'medial',
        '从股骨内上髁区沿内侧纵行，示浅层平行纤维。远侧胫骨附着超出扫描下缘。替代合并标签展示。',
        'collateral', [95, 34, 96],
        band([[-40, 11, 0], [-43, 3, -1], [-42, -9, -1], [-37, -21, -1], [-31, -31, 0],
              [-22, -43, 2], [-16, -51, 1], [-11, -59, 0]], [7, 10, 13, 15, 14, 14, 15, 16],
             [0, 0, 1], 2, ([-1, 0, .3], [95, 96, 82, 83], .54), taper=.75))
    add('MD', '胫侧副韧带深层', 'Deep MCL, meniscofemoral and meniscotibial parts', 'ligament', 495, 'medial',
        '从内上髁下方向内侧半月板边缘及胫骨内侧关节缘延伸。示半月板股骨部与半月板胫骨部的连续关系。',
        'deepMcl', [95, 82, 96],
        band([[-42, 0, -7], [-41, -8, -8], [-37, -16, -9], [-33, -20, -9],
              [-32, -24, -9], [-31, -27, -9]], [8, 13, 17, 18, 16, 11], [0, 0, 1], 1.25,
             ([-1, 0, 0], [95, 96, 82, 83, 85], .6)))
    add('PO', '后斜韧带', 'Posterior oblique ligament', 'ligament', 493, 'posteromedial',
        '从收肌结节远后方斜向后内侧关节囊和半膜肌腱扩展。独立示后内侧斜行加强部，不能等同全部斜纤维。',
        'deepMcl', [95, 82, 'EDSM'],
        band([[-38, 13, -10], [-41, 3, -15], [-39, -7, -19], [-35, -16, -23],
              [-30, -22, -26], [-26, -26, -28]], [4, 8, 9, 10, 11, 9], [0, 0, 1], 1.5,
             ([-1, 0, -.5], [95, 96, 82, 83], .24)))
    add('SN', '隐神经膝段', 'Saphenous nerve at knee', 'nerve', 492, 'saphenous',
        '自缝匠肌深面转向膝内侧皮下，随大隐静脉向远侧。上端止于取景边界。', 'saphenous', [19, 77],
        band([[-35, 59, -6], [-39, 46, -6], [-42, 33, -8], [-45, 19, -13],
              [-50, 7, -20], [-51, -5, -19], [-46, -18, -17], [-40, -32, -17],
              [-34, -47, -15], [-27, -58, -11]], 1.65, [0, 0, 1], 1.65, n=68, w=8, taper=.9))
    add('IN', '隐神经髌下支', 'Infrapatellar branch of saphenous nerve', 'nerve', 508, 'saphenous',
        '由隐神经向膝前内侧绕行，示一种浅行类型。分支数量、跨缝匠肌路径及末梢分布有变异。',
        'saphenous', ['EDSN', 19],
        band([[-45, 19, -13], [-51, 11, -15], [-53, 4, -8], [-50, -5, 1],
              [-43, -11, 11], [-33, -16, 21], [-20, -18, 28], [-7, -19, 32],
              [4, -22, 32], [15, -26, 31]], 1.21, [0, 1, 0], 1.21, n=64, w=8, taper=.85))
    add('DG', '膝降动脉关节支', 'Articular branch of descending genicular artery', 'vessel', 499, 'saphenous',
        '在股内侧肌深面沿股骨内侧下行，向膝内上侧分布。近端股动脉与细小吻合未示。', 'saphenous', [13, 41, 95],
        band([[-27, 59, 0], [-31, 46, 0], [-35, 33, 2], [-39, 23, 4], [-40, 15, 9],
              [-37, 10, 16], [-30, 8, 23], [-23, 9, 30]], 1.24, [0, 0, 1], 1.24,
             n=55, w=8, taper=.85))
    add('DS', '膝降动脉隐支', 'Saphenous branch of descending genicular artery', 'vessel', 499, 'saphenous',
        '与隐神经相邻，经缝匠肌深面延向膝内侧。出支处位于扫描范围以外。', 'saphenous', [19, 'EDSN'],
        band([[-34, 59, -8], [-38, 45, -8], [-41, 31, -10], [-44, 15, -16],
              [-49, 5, -22], [-50, -6, -21], [-46, -18, -20], [-41, -27, -18]],
             1.19, [0, 0, 1], 1.19, n=56, w=8, taper=.85))


def check_guides(grid):
    # Separate, unsmoothed check against the original 512 x 512 x 119 label
    # lattice. These are overlay samples, not volumetric collision estimates.
    for part in PARTS:
        key = part['id']
        if not part.get('guideType'):
            continue
        m = MESHES[key]
        points = np.vstack([m.vertices, m.triangles_center])
        x, y, z = points[abs(points[:, 1]) <= 59].T
        codes, count = np.unique(nd.map_coordinates(
            grid, (59+y, 255.5+z/SP, 255.5+x/SP), order=0), return_counts=True)
        labels = {int(k): int(n) for k, n in zip(codes, count) if k}
        part['overlaySamplesByLabel'] = {f'SPL{k}': n for k, n in labels.items()}
        if key in ('GDPF', 'GDPR', 'GDCF'):
            check(not labels, key + ' overlaps ' + str(labels))
        if part['layer'] == 'vessel':
            # A drawn anterior branch may run in tibialis anterior or fat.
            check(set(labels).issubset({9, 24}), key + ' overlaps ' + str(labels))


def build(archive):
    global FIELD, GRAD
    check(sha(archive.read_bytes()) == HASH == SPL['archiveSha256'], 'SPL source mismatch')
    with zipfile.ZipFile(archive) as z:
        grid = verify_grid(z.read(next(n for n in z.namelist() if n.endswith('/Data/seg.nrrd'))))
    files = sorted(OUT.glob('native-*.glb.gz'))
    for file in files:
        layer = file.name.split('.')[0].split('-')[1]
        check(sha(file.read_bytes()) == SPL['native'][layer]['sha256'], layer)
    POS.update({int(k[3:]): np.asarray(m.vertices) for k, m in load(files).items()})
    FIELD, GRAD = distance_field(grid)
    anterior()
    posterior()
    bursae()
    capsule()
    arteries()
    medial()
    build_guides(POS, snap, sheet, band, add)
    check_guides(grid)
    landmarks()
    raw = encode_glb({k: m.copy().apply_scale(.001) for k, m in MESHES.items()}, SPL['notice'])
    data = gzip.compress(raw, compresslevel=9, mtime=0)
    target = OUT / 'teaching.glb.gz'
    target.write_bytes(data)
    record = dict(version=2, review='pending', notice=SPL['notice'], side='left',
                  source='Original educational reconstruction, not an MRI segmentation',
                  splArchiveSha256=HASH, references=REFERENCES, parts=PARTS,
                  model=dict(file=target.name, sha256=sha(data), bytes=len(data),
                             glbBytes=len(raw), glbSha256=sha(raw)))
    (OUT / 'teaching.json').write_text(json.dumps(record, ensure_ascii=False, indent=2)
                                       + '\n', encoding='utf8', newline='\n')
    print(len(MESHES), 'surfaces', len(PARTS)-len(MESHES), 'locations', len(data), 'bytes')


if __name__ == '__main__':
    build(Path(sys.argv[1]))

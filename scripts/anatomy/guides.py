"""Atlas orientation guides anchored in the SPL left-knee frame.

GD meshes are independent, pickable annotations. They are never segmentations,
additional muscle bellies, measured arterial lumina, or a filled joint space.
Coordinates are in mm, +X lateral, +Y proximal, +Z anterior.
"""
import numpy as np
import trimesh
from scipy.ndimage import gaussian_filter1d


REFERENCES = {
    'hamstrings': 'https://pmc.ncbi.nlm.nih.gov/articles/PMC5524253/',
    'junction': 'https://ijspt.scholasticahq.com/article/162271-diagnostic-musculoskeletal-ultrasound-in-the-evaluation-of-the-lateral-proximal-hamstring-biceps-femoris',
    'tibial': 'https://pmc.ncbi.nlm.nih.gov/articles/PMC2954927/',
    'quadriceps': 'https://pmc.ncbi.nlm.nih.gov/articles/PMC3390516/',
    'reflection': 'https://www.sciencedirect.com/science/article/pii/S1060187209001166',
    'recesses': 'https://pmc.ncbi.nlm.nih.gov/articles/PMC9514523/',
    'genicular': 'https://pubmed.ncbi.nlm.nih.gov/29656968/',
    'patellar': 'https://pubmed.ncbi.nlm.nih.gov/24767718/',
    'distribution': 'https://medicine.uams.edu/neuroscience/education/medical-school-courses/human-structure-module/anatomy-tables/artery-tables/arteries-of-the-lower-limb/',
    'routes': 'https://pubmed.ncbi.nlm.nih.gov/28352741/',
    'popliteal': 'https://pubmed.ncbi.nlm.nih.gov/26994952/',
    'recurrent': 'https://www.imaios.cn/en/e-anatomy/anatomical-structures/posterior-tibial-recurrent-artery-1553673892',
    'fibular': 'https://www.elsevier.com/resources/anatomy/cardiovascular-system/arteries/circumflex-fibular-branch-of-posterior-tibial-artery-right/23992',
    'anterior': 'https://www.kenhub.com/en/library/anatomy/anterior-tibial-artery',
    'retinacular': 'https://pmc.ncbi.nlm.nih.gov/articles/PMC9676305/',
    'bands': 'https://pmc.ncbi.nlm.nih.gov/articles/PMC9720660/'
}


def build_guides(pos, snap, sheet, band, add):
    def draw(key, name, english, plate, kind, layer, view, labels, refs, locator, note, mesh):
        add(key, name, english, layer, plate, refs[0], note, view, labels, mesh,
            guide_type=kind, locator=locator, refs=refs)

    def stroke(pts, width=1.25, axis=(1, 0, 0), samples=30):
        # Diameter is a display weight. A transported frame avoids collapsing
        # a stroke at right-angle bends or when the path is parallel to axis.
        a = np.asarray(pts, float)
        tangents = np.gradient(a, axis=0)
        across, direction = [], np.array(axis, float)
        for tangent in tangents:
            t = tangent / np.linalg.norm(tangent)
            direction = direction - t * np.dot(direction, t)
            if np.linalg.norm(direction) < .1:
                direction = np.cross(t, np.eye(3)[np.argmin(abs(t))])
            direction /= np.linalg.norm(direction)
            across.append(direction.copy())
        d = np.array(across) * width/2
        return sheet(np.stack([a-d, a, a+d], axis=1), width, n=samples, w=7, taper=.88)

    # The DMTJ is not a plane that can bisect SPL15. Sweep two short, open
    # orientation patches near the junction, leaving the source label intact.
    def surface_strip(rows, label, side):
        data = []
        for y, z0, z1 in rows:
            row = []
            for z in np.linspace(z0, z1, 5):
                cloud = pos[label]
                cut = cloud[(abs(cloud[:, 1]-y) < .85) & (abs(cloud[:, 2]-z) < 1.2)]
                assert len(cut)
                x = (side * cut[:, 0]).max() + .42
                row.append([side*x, y, z])
            data.append(row)
        return sheet(data, .36, n=28, w=9, taper=.15)

    for key, title, en, rows, note in [
            ('BL', '股二头肌长头', 'Long head of biceps femoris',
             [(51, -42, -39), (44, -44, -38), (36, -44, -39), (28, -44, -42), (22, -44, -43)],
             '标出远端肌腱交界偏后、浅侧的长头方向。长头肌腹多在上方，边界因人而异。'),
            ('BS', '股二头肌短头', 'Short head of biceps femoris',
             [(52, -26, -23), (40, -30, -21), (28, -31, -23), (16, -31, -24), (6, -30, -27)],
             '标出共同腱前方、偏深侧的短头方向，靠近股骨外侧髁上区。')]:
        draw(key, title, en, 493, 'region', 'muscle', 'biceps', [15, 42], ['hamstrings', 'junction'],
             'MRI Anatomy · Fig. 1, distal musculotendinous T junction',
             note + ' 橙色为相对方位，SPL15 仍为整体，不能据此划分两头。',
             surface_strip(rows, 15, 1))

    draw('OF', '胫侧副韧带斜纤维', 'Oblique fibres of superficial MCL', 493, 'region', 'ligament',
         'fibres', [34, 82], ['tibial', 'posteromedial'], 'Results · superficial MCL, middle portion',
         '标出浅层中段偏后纤维的斜行方向，近内侧半月板。后斜韧带另列，图示不能划定两束分界。',
         surface_strip([(4, -3, -1), (0, -9, -3), (-5, -14, -5), (-10, -14, -6),
                        (-14, -12, -5), (-19, -7, -4)], 34, -1))

    draw('RF', '股直肌腱浅层', 'Rectus femoris superficial lamina', 494, 'lamina', 'tendon',
         'lamina', ['EDQT', 98], ['quadriceps', 'mri'], 'Gross anatomy · Figs. 1–2',
         '沿股四头肌共同腱前面中央下行，至髌底。薄层示意常见层次，分层和融合高度存在变异。',
         sheet([[[3, 58, 38], [11, 58, 39], [20, 58, 36]],
                [[1, 52, 39], [10, 52, 40], [22, 52, 36]],
                [[0, 46, 39], [10, 46, 41], [23, 46, 38]],
                [[-1, 41, 41], [11, 41, 42], [23, 41, 39]],
                [[1, 38, 42], [10, 38, 44], [21, 38, 39]]],
               .66, ([0, 0, 1], ['EDQT', 98], .46), n=20, w=14))

    # A short reflection below the roof of the notch. Above this band,
    # ACL/PCL and bone labels touch in this volume. Never close the back,
    # or send an interpolated sheet through those contact regions.
    rows = []
    for y, front, side in [(-12.42, -.45, 9.68), (-11.88, -1.3, 9.8),
                           (-11.32, -1.8, 9.91), (-10.65, -2.12, 9.95)]:
        rows.append([[x, y, z] for x, z in [
            (-7.8, -10.37), (-6.25, -9.2), (-4.32, -7.15),
            (-2.29, -4.9), (-1.12, -3.39), (.49, front-.72),
            (2.3, front), (4.65, front-.12), (6.7, front-.92),
            (8.42, -4.48), (side, -7.48), (side+.12, -10.55)]])
    draw('PF', '交叉韧带滑膜返折', 'Synovial reflection around cruciates', 494,
         'lamina', 'synovium', 'reflection', [31, 32], ['reflection', 'mri'],
         'Native PCL · synovial reflection on anterior and lateral aspects',
         '取髁间窝下部一小段，示滑膜向交叉韧带前面和侧方返折的方向。交叉韧带在囊内、滑膜腔外。未画出完整反折界线。',
         sheet(rows, .21, n=12, w=52))

    # Recover the outside contour of each tibial articular surface. Leave
    # breaks at the roots rather than joining across the cruciate footprints.
    lines = []
    for label, start, end in [(85, .59, 5.44), (84, -2.55, 2.55)]:
        v = pos[label]
        center = np.median(v[:, [0, 2]], axis=0)
        d = v[:, [0, 2]] - center
        angle = np.arctan2(d[:, 1], d[:, 0])
        ring = []
        for a in np.linspace(start, end, 46):
            keep = abs(np.angle(np.exp(1j*(angle-a)))) < .055
            section = v[keep]
            radius = np.linalg.norm(d[keep], axis=1)
            ring.append(np.mean(section[radius > radius.max()-.6], axis=0))
        ring = gaussian_filter1d(np.asarray(ring), 1.1, axis=0, mode='nearest')
        ring[:, 1] += .65
        ring[:, [0, 2]] += .84 * (ring[:, [0, 2]]-center) / np.linalg.norm(
            ring[:, [0, 2]]-center, axis=1, keepdims=True)
        lines.append(stroke(ring, 1.32, [0, 1, 0], 80))
    draw('AS', '滑膜胫骨附着线', 'Tibial synovial attachment margins', 495, 'boundary',
         'synovium', 'rim', [84, 85, 96], ['recesses', 'recess'], 'Tibial plateau margins · plate 495 lower panel',
         '沿两侧胫骨软骨外缘标示滑膜附着的大致区域。髁间与半月板根部留缺口，未测得完整附着线。',
         trimesh.util.concatenate(lines))

    # Sagittal teaching strokes on the femoral side of the patellofemoral
    # and lateral femorotibial interfaces. Do not infer cavity volume from
    # voxel gaps or displace touching articular surfaces to make room.
    traces = []
    for x in [17, 24]:
        for line in [
                [[x, 16, 25], [x, 12, 26], [x, 8, 26], [x, 4, 26], [x, 1, 25]],
                [[x, -9, 14], [x, -13, 8], [x, -13, 3], [x, -14, -4], [x, -14, -11],
                 [x, -15, -17], [x, -15, -22], [x, -14, -26], [x, -11, -32]]]:
            edge = np.array([snap(83, p) for p in line])
            traces.append(stroke(edge, .96, samples=33))
    draw('JC', '关节腔间隙轮廓', 'Articular cavity interface traces', 498, 'boundary',
         'synovium', 'cavity', [83, 84, 86], ['recess', 'mri'], 'Plate 498 · lateral sagittal relations',
         '两组开放轮廓沿股骨软骨面提示髌股、外侧股胫间隙的位置。轮廓可穿过接触区，线宽不代表间隙。未测得腔体或完整边界。',
         trimesh.util.concatenate(traces))

    vessels(draw, stroke, snap)

def vessels(draw, stroke, snap):
    # One possible type I-A branching pattern. Medial plateau near y=-21.
    # Literature distances motivate the order of the levels, not a prediction
    # about the subject. Deliberate gaps separate the diagram from SPL71.
    def draw_artery(key, name, english, view, labels, refs, locator, note, segments, variant=False):
        draw(key, name, english, 499, 'variant' if variant else 'course', 'vessel', view, labels,
             refs, locator, note + ' 仅示走行，未确认该标本的分支或管径。',
             trimesh.util.concatenate([stroke(a, width, samples=n) for a, width, n in segments]))

    draw_artery('DG', '膝降动脉主干', 'Descending genicular artery, common stem', 'proximal',
                ['EDDG', 'EDDS', 41], ['genicular', 'distribution'], 'Results · origin from medial joint line',
                '示收肌管下端附近的共干型，向关节支与隐支分行。上方已出扫描，亦可无共干、各支分别起源。',
                [([[-17, 105, -11], [-19, 98, -10], [-23, 90, -7], [-26, 80, -5]], 1.92, 20),
                 ([[-26, 80, -5], [-26, 72, -2], [-27, 65, 0], [-27, 59, 0]], 1.25, 18),
                 ([[-26, 80, -5], [-30, 74, -6], [-32, 69, -6], [-34, 59, -8]], 1.2, 18)])
    # Open arcs at the patellar margin, anterior to the retinacula. Topology
    # is intentionally incomplete; no patient-specific anastomosis is implied.
    arcs = [
        [[-12, 12, 43], [-12, 23, 45], [-9, 32, 44], [-4, 39, 43], [5, 43, 46], [14, 44, 45]],
        [[18, 43, 44], [26, 40, 41], [33, 34, 37], [37, 25, 36], [36, 17, 37]],
        [[35, 13, 37], [33, 7, 37], [29, 3, 38], [24, 1, 39], [16, 0, 41]],
        [[12, 0, 42], [4, 1, 42], [-3, 4, 42], [-10, 9, 43]],
        [[-12, 25, 45], [-3, 26, 48], [5, 28, 49], [11, 32, 49]],
        [[36, 19, 37], [28, 19, 44], [21, 16, 47], [17, 12, 46]]]
    draw_artery('PN', '髌动脉网', 'Patellar arterial network', 'network', [98, 'EDQT', 35],
                ['patellar', 'variation'], 'Peripatellar anastomotic ring · anterior distribution',
                '以断开的髌周弧段与髌前支提示膝上、膝下等动脉供血区。吻合数量与交通方式可变，未描出实测闭环。',
                [(a, 1.14 if i < 4 else .82, 28) for i, a in enumerate(arcs)])

    # The last measured popliteal section is above the illustrative fork.
    end = snap(71, [21, -59, -33])
    assert end[1] < -57 and abs(end[0] - 21) < 4
    draw_artery('AT', '胫前动脉', 'Anterior tibial artery', 'supply', [71, 96, 97, 'EDIM'],
                ['routes', 'anterior'], 'MDCTA · distance A, common I-A branching',
                '取腘肌下缘附近的常见分支型。向前穿骨间膜近端上方，沿膜前方下行。腘动脉分叉及下段在扫描外。',
                [([[22, -68, -29], [27, -64, -27], [32, -59, -24], [34, -54, -22],
                   [36, -51, -19], [38, -53, -15], [38, -61, -14], [36, -76, -13],
                   [33, -96, -12], [31, -119, -11]], 2.3, 63)])
    draw_artery('PT', '胫后动脉', 'Posterior tibial artery', 'supply', [71, 96, 'GDAT'],
                ['routes', 'popliteal'], 'MDCTA · intervals A and B, type I-A',
                '图中近侧短段示腘动脉延续与胫腓干，在腓动脉分出后向后内侧走行的才是胫后动脉。分支型与高度可变。',
                [([[21, -62, -31], [22, -68, -29], [21, -78, -28], [20, -88, -27],
                   [19, -97, -26]], 2.85, 24),
                 ([[19, -97, -26], [16, -103, -25], [14, -110, -24], [11, -121, -23]], 2.2, 17)])
    draw_artery('FA', '腓动脉', 'Fibular artery', 'supply', [97, 'GDPT'],
                ['routes', 'distribution'], 'MDCTA · tibioperoneal trunk length B',
                '示自胫腓干分出、向外下斜行、沿腓骨内侧后方下行的近段。此段全在扫描外，未延长标本腓骨。',
                [([[19, -97, -26], [24, -102, -26], [29, -110, -27], [31, -121, -28]], 2.05, 20)])
    draw_artery('AR', '胫前返动脉', 'Anterior tibial recurrent artery', 'network', ['GDAT', 96, 24],
                ['anterior', 'distribution'], 'Anterior tibial artery · recurrent branches',
                '由骨间膜前方的胫前动脉向上，经胫骨前肌近侧绕至胫骨外侧髁前面。未封接到髌周网。',
                [([[38, -54, -15], [40, -49, -11], [43, -44, -5], [46, -38, .5],
                   [46, -32, 7], [43, -25, 13], [38, -16, 18], [34, -10, 23]], 1.43, 45)])
    draw_artery('PR', '胫后返动脉', 'Posterior tibial recurrent artery', 'deepFlow', ['GDAT', 22, 96],
                ['recurrent', 'distribution'], 'Posterior tibial recurrent · inconstant pre-interosseous branch',
                '可缺如。图示从胫前动脉穿骨间膜之前发出、沿腘肌深面上行的变异支。名称中的“后”并非指源自胫后动脉。',
                [([[29, -62, -26], [28.7, -58, -23], [27.6, -54, -21.1], [26.7, -50, -21.6],
                   [26.2, -46, -22.8], [26.2, -42, -25], [26.9, -39, -27.9],
                   [28.1, -37.71, -30.25]], 1.06, 38)], True)
    draw_artery('CF', '旋腓骨支', 'Circumflex fibular branch', 'deepFlow', [97, 'GDPT'],
                ['fibular', 'distribution'], 'Circumflex fibular branch · recurrent course',
                '示从胫腓干发出的方向及腓骨颈外侧弧段。比目鱼肌附着附近走廊不清，留空。起源可变，亦可来自胫前动脉。',
                [([[21, -76, -28], [28, -69, -35], [36, -61, -41]], 1.25, 15),
                 ([[56.75, -46.05, -35.45], [56.95, -45, -32], [55.6, -42, -27], [53, -38, -21],
                   [51, -32, -13]], 1.2, 40)], True)

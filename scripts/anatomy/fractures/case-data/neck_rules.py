"""Generate explicit contact rules from the neck storyboard and original mesh IDs."""
import argparse
import json
from pathlib import Path
import subprocess
import sys

import numpy as np
from scipy.sparse import coo_matrix
from scipy.sparse.csgraph import connected_components

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
from neck_reference import match, unpack

ID = 'fx-femoral-neck-cannulated-screw'
STAGES = ('break position skin fat fascia muscle traction reduce wire wire wire confirm '
          'drill gauge screw screw screw withdraw locked closeDeep closeSkin final').split()


def ranges(ids):
    groups = []
    for i in ids.tolist():
        if groups and sum(groups[-1]) == i:
            groups[-1][1] += 1
        else:
            groups.append([i, 1])
    if not groups:
        raise ValueError('No target faces in the selected corridor')
    return groups


def corridor(mesh, entry, direction, length, radius):
    """Conservative triangle set touching the projected channel disk and axial slab."""
    t = mesh.vertices - np.asarray(entry)
    axis = t @ direction
    v = (t - axis[:, None] * direction)[mesh.faces]
    w = np.roll(v, -1, axis=1)
    cross = np.cross(v, w) @ direction
    inside = ((cross >= -1e-12).all(1) | (cross <= 1e-12).all(1)) & (abs(cross.sum(1)) > 1e-12)
    delta = w - v
    dot = lambda x, y: np.einsum('ijk,ijk->ij', x, y)
    r = np.clip(-dot(v, delta) / np.maximum(dot(delta, delta), 1e-25), 0, 1)
    foot = v + r[:, :, None] * delta
    nearest = dot(foot, foot).min(1)
    axial = axis[mesh.faces]
    # Only the physical entry side and the two cut beds can be touched.
    # No numeric values in this engineering check are clinical specifications.
    permitted = ((axial.min(1) <= length + 1e-4) & (axial.max(1) >= -radius * 2)
                 & (inside | (nearest <= (radius + .0001) ** 2)))
    return ranges(np.flatnonzero(permitted))


def window_strips(mesh, ports):
    """Each wound has two disconnected lips with a shared material centreline."""
    edges = mesh.faces
    graph = coo_matrix((np.ones(len(edges) * 3),
                        (edges.ravel(), np.roll(edges, 1, axis=1).ravel())),
                       shape=(len(mesh.vertices),) * 2)
    n, labels = connected_components(graph, directed=False)
    if n != 2 * len(ports):
        raise ValueError('Window topology changed: review lips and contact zones')
    strips = {}
    for k in range(n):
        v = mesh.vertices[labels == k]
        lo, hi = v.min(axis=0), v.max(axis=0)
        matched = [(i, side) for i, (x, y) in enumerate(ports) if lo[1] < y < hi[1]
                   for side, edge in [('left', hi[0]), ('right', lo[0])] if abs(edge - x) < .001]
        if len(matched) != 1 or matched[0] in strips:
            raise ValueError('Cannot relate the tissue strip to exactly one port')
        strips[matched[0]] = labels[edges[:, 0]] == k
    y = mesh.vertices[mesh.faces, 1]
    def select(i, side=None, line=None):
        mask = strips[i, side].copy() if side else strips[i, 'left'] | strips[i, 'right']
        if line is not None:
            mask &= (y.min(1) <= line + .85) & (y.max(1) >= line - .85)
        return ranges(np.flatnonzero(mask))
    return select


def generate(repo, board_path):
    board = json.loads(board_path.read_bytes())
    if board['id'] != ID or [x['stage'] for x in board['shots']] != STAGES:
        raise ValueError('Review the changed storyboard before regenerating contact rules')
    if len(board['fx']['window']['ports']) != 3:
        raise ValueError('Unexpected port count')
    raw = subprocess.check_output(['node', str(HERE / 'neck-snapshot.mjs'),
                                   str(repo.resolve()), str(board_path.resolve()), '--aligned-only'])
    base, aligned, window = [json.loads(line) for line in raw.splitlines()]
    original = {k: unpack(v) for k, v in base['meshes'].items()}
    current = {k: unpack(v) for k, v in aligned['meshes'].items()}
    pieces = {x['name']: unpack(x) for key in ('shaft', 'head') for x in aligned['meshes'][key]}
    ports = board['fx']['window']['ports']
    strips = {k: window_strips(unpack(v), ports) for k, v in window['meshes'].items()}
    def wound(layer, i, side=None, line=None):
        name = 'window-' + layer
        return {name + '/' + name: strips[layer](i, side, line)}
    sequence = board['shots']
    durations = [x['seconds'] for x in sequence]
    starts = [0] + np.cumsum(durations).tolist()
    def sec(shot, f=0):
        return round(starts[shot - 1] + durations[shot - 1] * f, 9)
    end = sec(len(durations), 1)
    inherited, mechanical, tissue, prohibited = [], [], [], []
    facts = []
    for source, actor in [('UM1', 'head'), ('UM33', 'pelvis')]:
        evidence, rule = match(original, current, source, actor, end)
        if not evidence['passed']:
            raise ValueError('New cartilage contacts cannot be inherited')
        inherited.append(rule)
        facts.append(evidence)
    def forbid(a, b, reason):
        prohibited.append(dict(a=a, b=b, kind='forbidden', start=0, end=end, reason=reason))
    forbid('head', 'shaft', '骨块为分离刚体，复位过程中不应交叉。')
    for body in ('head', 'shaft'):
        forbid('clot-shaft', body, '血肿须随骨折间隙变化，不许侵入骨块表面。')
    forbid('distal-4', 'traction', '牵引支具与末端骨之间应保持净空。')
    forbid('window-spatula-left', 'window-spatula-right', '双侧分离器应分别在切口两侧。')
    forbid('window-forceps', 'window-scalpel', '镊子与刀片不得穿插。')
    channels = board['fx']['screws']
    direction = np.array(channels['direction'], dtype=float)
    direction /= np.linalg.norm(direction)
    times = [2.06, 2.82, 2.86, 4.72, sec(7, .13), sec(7, .91),
             sec(8, .46), sec(8, .75), sec(8, .91),
             sec(20, .79), sec(20, .98), 67.875, 67.916666667]
    for i, axis in enumerate(channels['axes']):
        n = i + 1
        # Catch the brief pinch at each wound even in a low-rate probe.
        times.extend(sec(5, .08 + .84 * (i + turn) / 3) for turn in (.12, .20, .30))
        wire, drill, screw = 'wire-' + str(n), 'drill-' + str(n), 'screw-' + str(n)
        for shot, keys in [(13, (0, .12, .22, .55, .64, .85)),
                           (14, (0, .38, .55, .70, .75)), (18, (0, .21, .4))]:
            times.extend(sec(shot, (i + key) / 3) for key in keys)
        times.extend(sec(9 + i, key) for key in (.12, .24, .83))
        times.extend(sec(15 + i, key) for key in (.19, .83))
        for target in ('shaft', 'head'):
            forbid('gauge-' + str(n), target, '测深尺位于骨面外侧，仅允许贴靠，不允许面交叉。')
            distal = target == 'head'
            def region(radius, depth):
                members = ['head-bed'] if distal else ['shaft-cortex', 'shaft-bed']
                return {target + '/' + k: corridor(pieces[k], axis['entry'], direction, depth, radius)
                        for k in members}
            def add(actor, first, last, member, bone, text):
                mechanical.append(dict(a=actor, b=target, kind='expected', start=first, end=last,
                    required=True, axisIndex=i, regionsA=member, regionsB=bone,
                    reason=f'通道 {n}，' + ('头侧断面' if distal else '外侧入点和干侧断面') +
                           '。' + text + ' 仅限本轴与指定面区，方向和深度待医学审核。'))
            add(wire, sec(9 + i, .34 if distal else .17), sec(18, (i + .55) / 3),
                {wire + '/' + wire + '-tri-point': 'all'}, region(.79, axis['length']),
                '导针推进、留置后回撤。')
            add(drill, sec(13, (i + (.3 if distal else .15)) / 3), sec(13, (i + .90) / 3),
                {drill + '/' + drill + '-flutes': 'all'}, region(2.2, axis['length'] - 4),
                '空心钻沿已定位的导针扩孔与退钻。刻度环和机身不在允许范围内。')
            # The local closed-section sweep has 36 sectors and 72 faces per ring.
            # Rows 0–9 and 179–185 form the head/driver recess. Keep them outside.
            first = 12 if distal else 10
            add(screw, sec(15 + i, .35 if distal else .18), end,
                {screw + '/' + screw + '-cannulated': [[72 * first, 72 * (179 - first)]]},
                region(2.65, axis['length']), '空心钉旋入和留置。排除钉帽与驱动凹槽。')
    def expected(a, b, first, last, text, parts=None, required=True, target=None):
        r = dict(a=a, b=b, start=first, end=last, kind='expected', required=required,
                 reason=text + ' 教学接触示意，待医学审核。')
        if parts:
            # Each ribbon has 40 sweeps of 16 quads (32 faces). Exclude the
            # proximal arm, grips and housing, even if a shank shares the mesh.
            count = (2 if a == 'window-forceps' else 8 if 'spatula-' in a
                     else 12 if 'hook-' in a else None)
            r['regionsA'] = {a + '/' + a + '-' + suffix: [[0, 32 * count]] if count else 'all'
                             for suffix in parts}
        if target:
            r['regionsB'] = target
        tissue.append(r)
    for i in range(3):
        label = f'第{i + 1}切口，'
        def station(shot, t):
            return sec(shot, .08 + .84 * (i + t) / 3)
        for shot in (3, 4, 5, 6):
            times.extend(station(shot, t) for t in (.10, .44, .82))
        for shot, layer, name in [(3, 'skin', '皮肤'), (5, 'fascia', '筋膜')]:
            expected('window-scalpel', 'window-' + layer, station(shot, -.02), station(shot, .95),
                     label + '仅限刀刃沿' + name + '切口推进，排除手柄。', ['blade'],
                     target=wound(layer, i))
        expected('window-forceps', 'window-fascia', station(5, -.02), station(5, .54),
                 label + '仅限两侧镊尖提起筋膜。', ['jaw-0', 'jaw-1'],
                 target=wound('fascia', i, 'left'))
        for side, title in [('left', '左'), ('right', '右')]:
            expected('window-spatula-' + side, 'window-fat', station(4, -.02), station(4, .95),
                     label + title + '侧分离器工作端分开脂肪。', ['shank'],
                     target=wound('fat', i, side))
            expected('window-hook-' + side, 'window-muscle', station(6, -.02),
                     sec(6, 1) if i == 2 else station(6, .95),
                     label + title + '侧拉钩工作端牵开肌束。', ['shank'],
                     target=wound('muscle', i))
    for side, title in [('left', '左'), ('right', '右')]:
        expected('window-hook-' + side, 'window-muscle', sec(20), sec(20, .19),
                 title + '侧拉钩从第三切口回撤。', ['shank'], target=wound('muscle', 2))
    for deep in (True, False):
        n, shot, layer = (3, 20, 'fascia') if deep else (6, 21, 'skin')
        for j in range(n):
            i = j if deep else j // 2
            actor = 'window-stitch-' + str(i) + '-' + ('fascia' if deep else str(j % 2))
            label = '第' + str(i + 1) + '切口' + ('筋膜' if deep else '皮肤第' + str(j % 2 + 1) + '针')
            def phase(turn):
                t = .08 + .84 * (j + turn) / n
                return sec(shot, .20 + .65 * t if deep else t)
            y = ports[i][1] + board['fx']['window']['length'] / 2 * (0 if deep else (.36 if j%2 == 0 else -.36))
            target = wound(layer, i, line=y)
            if deep:
                forbid(actor, 'window-fat', label + '线尾与线结应随筋膜贴回，不得穿入上方脂肪。')
            expected(actor, 'window-' + layer, phase(.09), sec(21, 1),
                     label + '缝线穿过本层并保留。', target=target)
            expected('window-holder', 'window-' + layer, phase(.08), phase(.98),
                     label + '缝针穿过本层，持针器臂、握柄和其他组织均不豁免。', ['needle'], target=target)
            expected('window-holder', actor, phase(.08), phase(.98),
                     label + '缝针与本针缝线接触，持针器手柄与其他针线均不豁免。', ['needle'])
            # Very short bites can fall between regular samples. Include
            # penetration, engagement with the thread and the pull-through.
            times.extend(phase(f) for f in (.27, .53, .565, .60))
    return {
        'source': {'poseSha256': base['poseSha256'], 'overlaySha256': base['log']['overlaySha256'],
                   **base['files']},
        'inherited': inherited, 'mechanical': mechanical, 'tissue': tissue, 'forbidden': prohibited,
        'times': sorted(set(times)), 'mapping': facts,
    }


if __name__ == '__main__':
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument('--repo', type=Path, default=HERE.parents[3])
    ap.add_argument('--board', type=Path)
    ap.add_argument('--prefix', required=True, type=Path)
    args = ap.parse_args()
    board = args.board or args.repo / 'content/anatomy/fractures' / (ID + '.json')
    data = generate(args.repo, board)
    info = {'times': data['times'], 'source': data['source']}
    known = data['inherited'] + data['forbidden']
    layers = data['mechanical'] + data['tissue']
    files = {'known': {**info, 'rules': known}, 'review': {**info, 'rules': layers},
             'combined': {**info, 'rules': known + layers}, 'map': data['mapping']}
    for label, payload in files.items():
        path = args.prefix.with_name(args.prefix.name + '-' + label + '.json')
        with path.open('x', encoding='utf-8', newline='\n') as stream:
            print(json.dumps(payload, ensure_ascii=False, allow_nan=False, separators=(',', ':')), file=stream)
    print({k: len(data[k]) for k in ['inherited', 'mechanical', 'tissue', 'forbidden', 'times']})

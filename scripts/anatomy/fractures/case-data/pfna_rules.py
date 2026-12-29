"""Build the PFNA contact policy from neutral source geometry and the animation clock."""
import argparse
from hashlib import sha256
from itertools import combinations
import json
from pathlib import Path
import subprocess
import sys

import numpy as np

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
from neck_reference import match, unpack
from neck_rules import corridor, ranges, window_strips

CASE = 'fx-intertrochanteric-pfna'
BODIES = ('head', 'shaft', 'lesser')
CAP_FIRST, CAP_END = 72 * 9, 72 * 76 + 36


class Clock:
    def __init__(self, shots):
        self.times = set()
        self.stages = {}
        self.end = 0
        for shot in shots:
            name = shot.get('key') or shot['stage']
            if name in self.stages:
                raise ValueError('Duplicate operation ' + name)
            self.stages[name] = (self.end, shot['seconds'])
            self.end = round(self.end + shot['seconds'], 9)

    def __call__(self, stage, fraction=0):
        start, seconds = self.stages[stage]
        if not 0 <= fraction <= 1:
            raise ValueError('Unexpected fraction of ' + stage)
        return round(start + fraction * seconds, 9)

    def add(self, stage, *fractions):
        self.times.update(self(stage, f) for f in fractions)

    def key(self, time):
        if isinstance(time, str):
            name, _, value = time.partition(':')
            time = self(name, float(value or 0))
        self.times.add(time)


def permitted(a, b, start, end, reason, work, region, index=None):
    rule = dict(a=a, b=b, start=start, end=end, kind='expected', required=True,
                reason=reason + ' 教学接触示意，待医学审核。')
    if work:
        rule['regionsA'] = {a + '/' + a + '-' + key: value for key, value in work.items()}
    if region:
        rule['regionsB'] = region
    if index is not None:
        rule['axisIndex'] = index
    return rule


def window_policy(spec, strips, clock):
    ports = spec['ports']
    if len(ports) != 1:
        raise ValueError('Only the proximal single-portal window is represented')
    layers = {k: window_strips(unpack(v), ports) for k, v in strips.items()}
    out = []

    def wound(layer, side=None, line=None):
        return {'window-' + layer + '/window-' + layer: layers[layer](0, side, line)}

    def contact(actor, tissue, stage, lo, hi, note, parts, side=None):
        out.append(permitted('window-' + actor, 'window-' + tissue,
                             clock(stage, lo), clock(stage, hi), note, parts, wound(tissue, side)))

    # The window instruments use 16 quads per ribbon ring. Restrict the
    # distal working end even when a proximal arm shares its component.
    for name, title in [('skin', '皮肤'), ('fascia', '筋膜')]:
        contact('scalpel', name, name, .06, .88, '近端切口仅允许刀刃接触' + title + '。', {'blade': 'all'})
    contact('forceps', 'fascia', 'fascia', .06, .54, '双侧镊尖提起近端切口筋膜。',
            {'jaw-0': [[0, 64]], 'jaw-1': [[0, 64]]}, 'left')
    for side, title in [('left', '左'), ('right', '右')]:
        contact('spatula-' + side, 'fat', 'fat', .06, .88, title + '侧分离器工作端分离同侧脂肪。',
                {'shank': [[0, 256]]}, side)
        contact('hook-' + side, 'muscle', 'muscle', .06, 1, title + '侧拉钩工作端牵开肌束。',
                {'shank': [[0, 384]]})
        contact('hook-' + side, 'muscle', 'closeDeep', 0, .19, title + '侧拉钩工作端回撤。',
                {'shank': [[0, 384]]})
    for name in ('skin', 'fat', 'fascia', 'muscle'):
        clock.add(name, *(.08 + .84 * t for t in (.10, .20, .30, .44, .70, .82)))
    clock.add('closeDeep', .19, .20, .79, .85, .91, .98)
    for deep in (True, False):
        n, stage, layer = (1, 'closeDeep', 'fascia') if deep else (2, 'closeSkin', 'skin')
        for i in range(n):
            strand = 'window-stitch-0-' + ('fascia' if deep else str(i))
            note = '筋膜' if deep else f'皮肤第{i + 1}针'
            def phase(turn):
                t = .08 + .84 * (i + turn) / n
                return clock(stage, .20 + .65 * t if deep else t)
            line = ports[0][1] + spec['length'] / 2 * (0 if deep else (.36 if i == 0 else -.36))
            tissue = 'window-' + layer
            target = wound(layer, line=line)
            needle = {'needle': 'all'}
            out.append(permitted(strand, tissue, phase(.09), clock('closeSkin', 1),
                                 note + '缝线穿过限定组织条带并保留。', None, target))
            out.append(permitted('window-holder', tissue, phase(.08), phase(.98),
                                 note + '仅允许缝针穿过本层，持针器臂须在组织外。', needle, target))
            out.append(permitted('window-holder', strand, phase(.08), phase(.98),
                                 note + '缝针接触本针缝线。', needle, None))
            clock.times.update(phase(turn) for turn in (.27, .45, .53, .565, .60))
    return out


def cap_proof(record):
    """Bound the occupied cap radius against the actual faceted bore.

    On approach the cap rotates around the main axis and its axial offset
    never exceeds its seated value. Project all nail triangles that can lie
    between the entry plane and the seated tip onto that transverse plane.
    """
    cap, nail = (unpack(record[key]) for key in ('cap', 'nail'))
    core = cap.vertices[cap.faces[CAP_FIRST:CAP_END]].reshape(-1, 3)
    shoulder = cap.vertices[cap.faces[:72 * 8]].reshape(-1, 3)
    radius = np.linalg.norm(core[:, :2], axis=1).max()
    tip = core[:, 2].max()
    tris = nail.vertices[nail.faces]
    front = (tris[:, :, 2].min(1) <= tip) & (tris[:, :, 2].max(1) >= 0)
    a = tris[front, :, :2]
    b = np.roll(a, -1, axis=1)
    cross = a[:, :, 0] * b[:, :, 1] - a[:, :, 1] * b[:, :, 0]
    if ((cross > 0).all(1) | (cross < 0).all(1)).any():
        raise ValueError('Main lumen is obstructed')
    d = b - a
    t = np.clip(-(a*d).sum(2) / np.maximum((d*d).sum(2), 1e-24), 0, 1)
    lower = np.linalg.norm(a + t[:, :, None] * d, axis=2).min()
    if (radius > 1.98001 or tip > 7.36001 or lower <= radius
            or shoulder[:, 2].max() > -.02999 or core[:, 2].min() <= 0):
        raise ValueError('Tail cap no longer fits the declared region')
    return {'firstFace': CAP_FIRST, 'lastFace': CAP_END - 1,
            'maxCoreRadius': round(float(radius), 6), 'tip': round(float(tip), 6),
            'maxShoulderZ': round(float(shoulder[:, 2].max()), 6),
            'nominalBoreRadius': 2.1, 'minProjectedBoreRadius': round(float(lower), 6),
            'minRadialGap': round(float(lower - radius), 6)}


def snapshot(repo, path):
    data = subprocess.check_output(['node', str(HERE / 'pfna-snapshot.mjs'),
                                    str(repo.resolve()), str(path.resolve())])
    source, neutral, window, implant = map(json.loads, data.splitlines())
    raw = {k: unpack(v) for k, v in source['meshes'].items()}
    posed = {k: unpack(v) for k, v in neutral['meshes'].items()}
    pieces = {name: {m['name']: unpack(m) for m in neutral['meshes'][name]} for name in BODIES}
    files = {'poseSha256': neutral['poseSha256'], 'overlaySha256': source['overlaySha256'],
             **neutral['files']}
    for path in sorted((repo / 'js').glob('anatomy-fracture-*.mjs')):
        if any(tag in path.name for tag in ('ream', 'pfna', 'nail')):
            files[path.name] = sha256(path.read_text(encoding='utf-8').encode()).hexdigest()
    return files, raw, posed, pieces, window['strips'], cap_proof(implant)


def channels(spec):
    """Origins and directions in the common, reduced teaching-model frame."""
    base = np.array(spec['origin'], dtype=float)
    axis = np.array(spec['axis'], dtype=float)
    axis /= np.linalg.norm(axis)
    out = [(base, axis)]
    for name in ('neck', 'distal'):
        branch = spec[name]
        v = np.array(branch['axis'], dtype=float)
        out.append((base + axis * branch['at'], v / np.linalg.norm(v)))
    return out


def zone(mesh, axis, bands):
    """Union of narrow axial slabs with their own swept radii.

    Near cortex, cut bed and far cortex are independent decisions. The larger
    proximal radius must never authorize a shaft breach distal to the entry.
    """
    point, direction = axis
    z = ((mesh.vertices - point) @ direction)[mesh.faces]
    selected = np.zeros(len(mesh.faces), dtype=bool)
    for lo, hi, radius in bands:
        try:
            candidates = corridor(mesh, point + lo * direction, direction, hi - lo, radius)
        except ValueError as err:
            if 'No target faces' in str(err):
                continue
            raise
        within = (z.min(1) <= hi) & (z.max(1) >= lo)
        for first, count in candidates:
            selected[first:first+count] |= within[first:first+count]
    return ranges(np.flatnonzero(selected)) if selected.any() else None


def mark_nail_times(clock):
    for name, turns in {
        'open': (.20, .58, .78), 'guide': (.18, .5, .82),
        'reamSmall': (.20, .63, .84), 'reamLarge': (.20, .63, .84),
        'nail': (.13, .41, .765, .79, .83, .91, .98),
        'neckWire': (.15, .154, .29, .80, .81),
        'neckBlade': (.18, .688, .72, .73, .842),
        'distalWire': (.14, .80, .81), 'distalDrill': (.21, .61, .63, .84),
        'distalLock': (.18, .74, .85), 'cap': (.17, .31, .80, .81),
    }.items():
        if name in clock.stages:
            clock.add(name, *turns)
    if 'nail' in clock.stages:
        for start in (.46, .53, .60, .67, .74):
            clock.add('nail', *(start + f for f in (0, .006, .012, .021)))
    for start in (.39, .48, .57, .665):
        clock.add('neckBlade', *(start + f for f in (-.061, -.032, 0, .011, .022)))


def nail_policy(spec, pieces, clock):
    axes = channels(spec)
    out = []
    def add(actor, work, target, lane, radius, start, end, note, profile='all', gate=None):
        # The shaft is closed. Only the entry, the two fracture beds and the
        # two sides of the distal locking hole can participate in these tracks.
        allowed = {}
        def band(part, *limits):
            name = target + '-' + part
            cuts = [(lo, hi, radius) for lo, hi in limits]
            ids = zone(pieces[target][name], axes[lane], cuts)
            if not ids:
                raise ValueError('No geometric candidate for ' + actor + ' at ' + name)
            allowed[target + '/' + name] = ids
        if lane == 0:
            if target == 'head':
                band('cortex', (0, 7.36 if actor == 'cap' else 11))
            if actor not in ('opener', 'cap'):
                band('bed', (18, 34))
        elif lane == 1:
            if target == 'shaft':
                band('cortex', (-22, -12))
            band('bed', (3, 12))
        else:
            if target != 'shaft':
                raise ValueError('Distal locking must not touch another fragment')
            band('cortex', (-13, -8), (8, 12))
        out.append(permitted('pfna-' + actor, target, start, end, note, {work: profile}, allowed, gate))

    add('opener', 'cut', 'head', 0, 6.6, clock('open', .20), clock('open', .78),
        '开口钻仅可经过大转子入口皮质，排除夹头、骨折断面与干侧骨块。')
    for side, part in [('head', '近端入口皮质及头侧断面'), ('shaft', '干侧断面')]:
        add('guide', 'wire', side, 0, 1.05, clock('guide', .18), clock('nail', .91),
            '髓腔导针经' + part + '推进、留置后退出。')
        for label, stage, actor, radius in [('小径', 'reamSmall', 'ream-small', 3.7),
                                            ('大径', 'reamLarge', 'ream-large', 4.3)]:
            add(actor, 'cut', side, 0, radius, clock(stage, .20), clock(stage, .84),
                label + '扩髓钻工作段沿髓腔导针经过' + part + '，不含驱动部。')
        add('nail', 'fenestrated', side, 0, 6.5, clock('nail', .13), clock.end,
            '主钉沿髓腔导针通过' + part + '，仅限近端通道，排除远端骨皮质。', gate=0)
    for side, part in [('shaft', '外侧入口与干侧断面'), ('head', '头侧断面')]:
        add('neck-wire', 'tri-point', side, 1, .79,
            clock('neckWire', .40 if side == 'head' else .225), clock('neckBlade', .95),
            '股骨颈导针穿过' + part + '，不得穿出股骨头皮质。', gate=1)
        # The vane mesh has 64 sectors. Exclude the driver socket and collar.
        add('blade', 'helical', side, 1, 5.0,
            clock('neckBlade', .18 if side == 'head' else .14), clock.end,
            '螺旋刀片工作段经过' + part + '，排除尾部与接头。', [[128 * 5, 128 * (59 - 5)]], 1)
    add('distal-wire', 'tri-point', 'shaft', 2, .62, clock('distalWire', .09), clock('distalLock', .93),
        '远端导针穿过锁定通道两侧皮质，排除夹头。', gate=2)
    add('distal-drill', 'flutes', 'shaft', 2, 1.82, clock('distalDrill', .17), clock('distalDrill', .89),
        '远端空心钻仅沿导针通过锁定通道两侧皮质，排除夹头。', gate=2)
    # Ring 6 starts at the 2.43-radius transition beneath the locking screw head.
    add('lock', 'threaded', 'shaft', 2, 2.43, clock('distalLock', .17), clock.end,
        '远端锁定钉螺纹和颈部通过两侧皮质，不含钉帽和驱动凹槽。', [[72 * 6, 72 * (158 - 6)]], 2)
    # 36 sectors. Ring 76 ends at a pole, contributing only 36 faces. The
    # shoulder is proximal to ring 9. The threaded core is inside the nail.
    add('cap', 'threaded', 'head', 0, 1.98, clock('cap', .31), clock.end,
        '尾帽内芯位于主钉纵孔内。模型内芯半径至多 1.98，纵孔半径 2.1。保留的未挖孔入口皮质与内芯相交，仅计内芯第 9 至 76 圈，排除外肩和驱动器。',
        [[CAP_FIRST, CAP_END - CAP_FIRST]], 0)
    return out


def generate(repo, path):
    board = json.loads(path.read_bytes())
    if board['id'] != CASE:
        raise ValueError('Wrong case')
    files, original, posed, pieces, strips, cap = snapshot(repo, path)
    fx = board['fx']
    clock = Clock(board['shots'])
    for motion in fx['motions']:
        for key in motion['keys']:
            clock.key(key[0])
    for cut in fx['cuts']:
        for t in cut.get('effects', {}).get('separation', []):
            clock.key(t)
    known, mapping = [], []
    for src, actor in [('UM1', 'head'), ('UM33', 'pelvis')]:
        evidence, rule = match(original, posed, src, actor, clock.end)
        if not evidence['passed']:
            raise ValueError('Unverified source cartilage contacts')
        known.append(rule)
        mapping.append(evidence)

    def forbid(a, b, reason):
        known.append(dict(a=a, b=b, start=0, end=clock.end, kind='forbidden', reason=reason))

    for a, b in combinations(BODIES, 2):
        forbid(a, b, '骨折块在移位、牵引、对位与固定后均应保持表面分离。')
    for cut in fx['cuts']:
        if cut.get('effects'):
            for body in BODIES:
                forbid('clot-' + cut['ids'][0], body, '血肿仅应位于断面间隙内。')
    forbid('window-forceps', 'window-scalpel', '提起筋膜时镊臂与刀片应分离。')
    forbid('window-spatula-left', 'window-spatula-right', '双侧分离器应各在一侧。')
    forbid('window-stitch-0-fascia', 'window-fat', '闭合时深层线尾不得穿入上方脂肪。')
    window = window_policy(fx['window'], strips, clock)
    mark_nail_times(clock)
    for part in ['guide', 'neck-wire', 'blade', 'distal-wire', 'distal-drill', 'lock', 'cap']:
        forbid('pfna-nail', 'pfna-' + part, '主钉纵孔和两条横孔按真实开口检查，不得穿过孔壁。')
    for body in BODIES:
        forbid('pfna-cap-driver', body, '尾帽驱动器不得进入骨面。')
        forbid('pfna-driver', body, '打入器不得穿过骨面。')
    forbid('pfna-driver', 'pfna-hammer', '锤面和冲击垫接近时应保留装配间隙。')
    forbid('pfna-striker', 'pfna-blade-driver', '滑锤沿打入器移动时不得穿入握柄或冲击垫。')
    forbid('head', 'periosteum-head', '头侧骨膜翻卷应保留在骨面外。')
    forbid('shaft', 'periosteum-shaft', '干侧骨膜翻卷应保留在骨面外。')
    for layer in ['skin', 'fat', 'fascia', 'muscle', 'periosteum']:
        forbid('pelvis', 'window-' + layer, '近端放大术野边缘不得与骨盆相交。')
    for tool in ['scalpel', 'spatula-left', 'spatula-right', 'forceps',
                 'hook-left', 'hook-right', 'holder']:
        forbid('pelvis', 'window-' + tool, '术野器械整个进退路径和工作段均须避开骨盆。')
    mechanical = nail_policy(fx['nail'], pieces, clock)
    info = {'times': sorted(clock.times), 'source': files}
    return {'known': {**info, 'rules': known}, 'review': {**info, 'rules': window + mechanical},
            'map': {'references': mapping, 'tailCap': cap}}


if __name__ == '__main__':
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument('--repo', type=Path, default=HERE.parents[3])
    ap.add_argument('--board', type=Path)
    ap.add_argument('--prefix', type=Path, required=True)
    args = ap.parse_args()
    data = generate(args.repo, args.board or args.repo / 'content/anatomy/fractures' / (CASE + '.json'))
    for label, value in data.items():
        dest = args.prefix.with_name(args.prefix.name + '-' + label + '.json')
        with dest.open('x', encoding='utf-8', newline='\n') as out:
            print(json.dumps(value, ensure_ascii=False, separators=(',', ':'), allow_nan=False), file=out)
    print('known', len(data['known']['rules']), 'review', len(data['review']['rules']),
          'times', len(data['known']['times']))

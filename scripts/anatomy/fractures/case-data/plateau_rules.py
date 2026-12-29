"""Compute tibial plateau contact limits from the anatomy and storyboard."""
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
from neck_reference import intersections, unpack
from neck_rules import ranges, window_strips
from pfna_rules import Clock, permitted, window_policy, zone

CASE = 'fx-tibial-plateau-plate'
BODIES = ('tibia', 'split', 'bed')
CONTEXT = '6c9aa6b90d33a76ae8c939c53bdc65121bd8012e80d7521727a26c592ea81ebb'
OVERLAY = '22125bc97796eab9c9cfc44ef777d4bb02b634ed67158ff23c6665d8cf225d03'


def baseline(source):
    """No inherited contact for the five physical UM surfaces in this scene."""
    if (source['contextSha256'], source['overlaySha256']) != (CONTEXT, OVERLAY):
        raise ValueError('Recheck #248 source assets')
    raw = {k: unpack(v) for k, v in source['meshes'].items()}
    counts, snapshots = {}, {}
    for a, b in combinations(raw, 2):
        pairs = intersections(raw[a], raw[b])
        name = a + '/' + b
        counts[name] = len(pairs)
        if len(pairs):
            snapshots[name] = sha256(pairs.astype('<u4').tobytes()).hexdigest()
    if {k: n for k, n in counts.items() if n} != {'UM2/UM7': 405, 'UM7/UM8': 729}:
        raise ValueError('Unexpected tibial contact')
    return raw, {'contextSha256': CONTEXT, 'overlaySha256': OVERLAY, 'pairs': counts,
                 'projectionOnly': ['UM7'], 'facePairsSha256': snapshots}


def plate_axes(mesh, spec):
    """Check the two actual +X cortex crossings of every authored centreline."""
    if spec['axis'] != [1, 0, 0] or len(spec['holes']) != 5:
        raise ValueError('Unknown plate layout')
    result = []
    tri = mesh.vertices[mesh.faces]
    for index, hole in enumerate(spec['holes']):
        start, y, z = hole['face']
        inside = (tri[:, :, 1].min(1) <= y) & (tri[:, :, 1].max(1) >= y)
        inside &= (tri[:, :, 2].min(1) <= z) & (tri[:, :, 2].max(1) >= z)
        p = tri[inside]
        system = np.concatenate([p[:, :, 1:] - [y, z], np.ones((len(p), 3, 1))], axis=2)
        invertible = abs(np.linalg.det(system)) > 1e-10
        weights = np.linalg.inv(system[invertible])[:, 2, :]
        hits = (p[invertible, :, 0] * weights).sum(1)
        unique = np.unique(hits[weights.min(1) >= -1e-9].round(7))
        if len(unique) != 2:
            raise ValueError('Indeterminate medial or lateral crossing')
        near, far = map(float, unique)
        if not start < near < hole['end']:
            raise ValueError('No bone purchase on the model axis')
        if index < 3 and hole['end'] + 1.5 >= far:
            raise ValueError('A proximal track would exit the medial wall')
        if index >= 3 and not 0 < hole['end'] - far < 2:
            raise ValueError('Unexpected shaft tip projection')
        result.append({'index': index, 'face': hole['face'], 'tip': hole['end'],
                       'cortex': [near, far], 'tipMinusFarX': round(hole['end'] - far, 6)})
    return result


def access(spec, strips, clock):
    """Previous single portal plus a separate capsulotomy and three closure sites."""
    out = window_policy(spec, strips, clock)
    owner, target = 'window-capsule', 'window-capsule/window-capsule'
    capsule = window_strips(unpack(strips['capsule']), spec['ports'])
    def field(side=None, line=None):
        return {target: capsule(0, side, line)}
    def phase(f):
        return clock('capsule', .08 + .84 * f)

    out.append(permitted('window-scalpel', owner, phase(.04), phase(.93),
                         '关节囊切开只允许刀刃接触切口。', {'blade': 'all'}, field()))
    # Keep each contiguous muscle traction interval as a single rule.
    for rule in out:
        if not rule['a'].startswith('window-hook-'):
            continue
        if rule['start'] == clock('closeDeep'):
            rule['start'] = clock('closeCapsule')
            rule['reason'] = '在关节囊缝合时维持牵开，随后回撤。' + rule['reason']
        else:
            rule['end'] = clock('capsule', 1)
            rule['reason'] = '牵开保持至关节囊切开完成。' + rule['reason']
    for i, (side, y, start, end) in enumerate((('left', .22, .38, .74),
                                              ('right', .066, .48, .88),
                                              ('left', -.078, .55, .965))):
        fluid = 'window-capsule-fluid-' + str(i)
        row = spec['ports'][0][1] + spec['length'] / 2 * (y - .032)
        out.append(permitted(fluid, owner, clock('capsule', start), clock('capsule', end),
                             '关节液第' + str(i + 1) + '滴沿指定侧囊壁流过。', None, field(side, row)))
        clock.add('capsule', (start + end) / 2)
    clock.add('capsule', *(.08 + .84 * f for f in (.10, .20, .30, .44, .70, .82)))
    for i, offset in enumerate((.22, 0, -.22)):
        def step(f):
            return clock('closeCapsule', .08 + .84 * (i + f) / 3)
        strand = 'window-stitch-0-capsule-' + str(i)
        tissue = field(line=spec['ports'][0][1] + spec['length'] / 2 * offset)
        label = '关节囊第' + str(i + 1) + '针'
        needle = {'needle': 'all'}
        out.append(permitted(strand, owner, step(.09), clock('closeSkin', 1),
                             label + '缝线仅穿过指定条带。', None, tissue))
        out.append(permitted('window-holder', owner, step(.08), step(.98),
                             label + '只允许针尖进入该针条带。', needle, tissue))
        out.append(permitted('window-holder', strand, step(.08), step(.98),
                             label + '缝针接触同一针缝线。', needle, None))
        clock.times.update(step(f) for f in (.10, .27, .45, .49, .55, .565, .60, .79))
    return out


def plate_policy(plate, axes, pieces, clock):
    """Use separate near and far cortex bands, and only the authored split beds."""
    out = []
    axis = np.asarray(plate['axis'])
    clock.add('plate', .48, .50, .595, .91)
    for i, record in enumerate(axes):
        stage = 'hole' + str(i)
        origin = np.array(record['face'])
        end = record['tip'] - origin[0]
        outer, medial = (x - origin[0] for x in record['cortex'])
        near = i < 3
        label = f'第{i + 1}孔'
        temporary = i == plate['temporary']
        def phase(t):
            return clock(stage, .08 + .92 * t if temporary else t)
        def mark(start, duration, *fractions):
            clock.times.update(phase(start + duration * f) for f in fractions)
        mark(0, .18, 0, .19, .82, 1)
        mark(.18, .25, .19, .61, .64, .84, 1)
        mark(.43, .18, .30, .55, .70, .71, 1)
        mark(.61, .30, .17, .81, 1)
        mark(.91, .09, .14, .5, 1)
        if temporary:
            clock.add(stage, .08 * .14, .04, .08)

        def add(name, suffix, start, finish, radius, reason, faces='all'):
            actor = 'plate-' + name + ('' if name == 'temp' else '-' + str(i + 1))
            for target in (('split', 'tibia') if near else ('tibia',)):
                ids = {}
                def permit(part, *limits):
                    component = target + '-' + part
                    regions = zone(pieces[target][component], (origin, axis),
                                   [(a, b, radius) for a, b in limits])
                    if not regions:
                        raise ValueError('Missing corridor at ' + actor + '/' + component)
                    ids[target + '/' + component] = regions
                if near:
                    if target == 'split':
                        permit('cortex', (outer - 3, outer + 3))
                    permit('bed', (outer, min(end, outer + 22)))
                    band = '劈裂块外侧皮质与劈裂面' if target == 'split' else '主干劈裂面'
                elif name == 'temp':
                    permit('cortex', (outer - 2, outer + 2))
                    band = '干段外侧皮质'
                else:
                    permit('cortex', (outer - 3, outer + 3), (medial - 4, min(end + 1.5, medial + 4)))
                    band = '干段两侧皮质'
                out.append(permitted(actor, target, start, finish,
                                     label + reason + '，仅限' + band + '。', {suffix: faces}, ids, i))

        if temporary:
            add('temp', 'tri-point', clock('plate', .595), clock(stage, .08),
                .485, '临时固定针先行定位并在该孔进针前退出')
        add('wire', 'tri-point', phase(.18 * .19), phase(1), .57, '导针进退和留置，不含夹头')
        add('drill', 'flutes', phase(.18 + .25 * .19), phase(.18 + .25 * .84),
            1.58, '空心钻沿导针进退，不含握柄')
        # The screw head and driver socket cannot enter the cortex. The long
        # inside wall of the cannulation ends on ring 35 plus the shaft rows.
        turns = int(np.ceil((end - 3.5) / 2.32))
        add('screw', 'cannulated', phase(.61 + .30 * .17), clock.end,
            1.90, '中空锁定钉的钉杆和尖端，排除钉头与驱动槽',
            [[29 * 48, (35 + 10 * turns - 29) * 48]])
    return out


def reduction(fx, pieces, clock):
    rules = []
    elevation = fx['elevation']
    port = elevation['port']
    def surface(actor, part, origin, normal, *bands):
        mesh = actor + '-' + part
        ids = zone(pieces[actor][mesh], (np.asarray(origin), np.asarray(normal)), bands)
        if not ids:
            raise ValueError('No matching face region on ' + mesh)
        return {actor + '/' + mesh: ids}
    def unit(a):
        return np.asarray(a) / np.linalg.norm(a)

    # Subtract the moving island's downward displacement. In the
    # neutral bed frame, the working tip centre then travels along Z.
    out = unit(port['out'])
    if abs(out[0]) > 1e-10 or not out[1] < 0 < out[2] or port['radius'] <= 1.32:
        raise ValueError('Unexpected elevator portal')
    depth = elevation['travel'] * out[2] / -out[1]
    floor = surface('bed', 'bed', port['at'], [0, 0, 1], (-1.32, depth + 1.32, 1.32))
    rules.append(permitted('elevator', 'bed', clock('elevate', .23), clock('elevate', .79),
                           '只允许顶棒球端接触抬升块指定底面，排除直杆、坑缘和关节面。',
                           {'tip': 'all'}, floor))
    clock.add('elevate', .23, .265, .5, .753, .79)
    clock.add('graft', .23, .24, .4, .64, .72, .86, .884, .887)

    spec = elevation['wire']
    point, axis = spec['origin'], unit(spec['axis'])
    if spec['axis'] != [1, 0, 0]:
        raise ValueError('Unexpected provisional wire direction')
    clock.add('pin', .14, .21, .33, .8, .812)
    clock.add('hole0', .91, .935, .96, .98)
    for target, parts in [('split', ('cortex', 'bed')), ('tibia', ('bed', 'to-bed-rim')),
                          ('bed', ('rim',))]:
        # The body tapers to .84 R with a 1.02 R transition. The split
        # surface may still be displaced by 0.5 transversely during entry.
        radius = 1.02 * spec['radius'] + (.6 if target == 'split' else 0)
        region = {}
        for part in parts:
            region.update(surface(target, part, point, axis, (-2, spec['depth'], radius)))
        rules.append(permitted('reduction-pin', target, clock('pin', .21), clock('hole0', 1),
                               '临时穿针经过' + {'split': '劈裂块外侧皮质和断面', 'tibia': '主干劈裂面及坑缘',
                                            'bed': '抬升骨块侧壁'}[target] +
                               '的指定条带，排除夹头。', {'wire': 'all'}, region))

    clamp = fx['clamps'][0]
    clock.add('reduce', *clamp['interval'])
    for key in clamp['displacement']:
        clock.add('reduce', key[0])
    for side, name, label, direction in [('L', 'split', '左', -1), ('R', 'tibia', '右', 1)]:
        center = direction * clamp['halfWidth']
        region = surface(name, 'cortex', clamp['center'], unit(clamp['across']),
                         (center - 1, center + 1, 1.0))
        tips = [[j * 12, 4] for j in range(24)]
        rules.append(permitted(clamp['id'], name, clock('reduce', .26), clock('reduce', .82),
                               label + '钳尖仅接触同侧局部皮质，排除钳臂。',
                               {'tip-' + side: tips}, region))
    return rules


def generate(repo, path):
    board = json.loads(path.read_bytes())
    if board['id'] != CASE:
        raise ValueError('Unexpected case')
    snapshots = subprocess.check_output(['node', str(HERE / 'plateau-snapshot.mjs'),
                                         str(repo.resolve()), str(path.resolve())])
    source, neutral, window = map(json.loads, snapshots.splitlines())
    raw, provenance = baseline(source)
    pieces = {k: {m['name']: unpack(m) for m in row} for k, row in neutral['meshes'].items()}
    fx = board['fx']
    clock = Clock(board['shots'])
    for motion in fx['motions']:
        for key in motion['keys']:
            clock.key(key[0])
    for cut in fx['cuts']:
        for t in cut.get('effects', {}).get('separation', []):
            clock.key(t)

    known = []
    def forbid(a, b, reason):
        known.append(dict(a=a, b=b, start=0, end=clock.end, kind='forbidden', reason=reason))

    for a, b in combinations(BODIES, 2):
        forbid(a, b, '三块独立骨面在移位、抬升、对合和固定后均应分离。')
    for name in BODIES:
        forbid('clot-tibia', name, '血肿须留在断面空隙中。')
        forbid('meniscus', name, '保留的半月板表面不得穿入骨片。')
        forbid('graft', name, '植骨颗粒在输送和留置时不得与骨面相穿。')
        forbid('plate-body', name, '钢板有实际轮廓间隙，不得穿入骨皮质。')
        forbid('graft-feed', name, '填充器只能经开窗进退。')
        for skin in ('periosteum-tibia', 'periosteum-split'):
            forbid(skin, name, '翻卷骨膜应保持在骨外。')
    forbid('elevator', 'tibia', '顶棒应经真实骨窗进退，不得穿过孔壁。')
    forbid('graft', 'graft-feed', '颗粒从管口前方出现，不得穿过管壁。')
    forbid('reduction-pin', 'meniscus', '临时穿针不得触及半月板。')
    forbid('reduction-pin', 'plate-body', '临时穿针应避开钢板。')
    forbid('window-scalpel', 'window-forceps', '刀片与镊臂应分离。')
    forbid('window-spatula-left', 'window-spatula-right', '分离器各在同侧。')
    forbid('window-stitch-0-fascia', 'window-fat', '深层线尾不得穿入脂肪。')
    for index in range(1, 6):
        for action in ('wire', 'drill', 'gauge', 'screw', 'driver'):
            forbid('plate-body', f'plate-{action}-{index}', '逐孔检查钢板孔壁、测深端和螺纹间隙。')
        forbid('graft', f'plate-screw-{index}', '螺钉应避开颗粒表面。')
    forbid('plate-temp', 'plate-body', '钢板临时定位针不得穿过孔壁。')

    axes = plate_axes(raw['UM2'], fx['plate'])
    review = access(fx['window'], window['strips'], clock)
    review += reduction(fx, pieces, clock)
    review += plate_policy(fx['plate'], axes, pieces, clock)
    info = {'source': neutral['source'], 'times': sorted(clock.times)}
    return {'known': {**info, 'rules': known}, 'review': {**info, 'rules': review},
            'map': {'raw': provenance, 'axes': axes}}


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

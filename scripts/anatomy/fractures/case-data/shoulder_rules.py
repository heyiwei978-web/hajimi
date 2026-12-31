"""Generate restrictions for the three humeral fragments and the right shoulder assembly."""
import argparse
from itertools import combinations
import json
from pathlib import Path
import subprocess
import sys

import igl
import numpy as np

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
from ankle_rules import body_mask, channel, crossings, unit
from neck_reference import intersections, unpack
from pfna_rules import Clock, permitted
from wrist_geometry import compare, gap
from neck_rules import ranges

CASE = 'fx-proximal-humerus-plate'
BODIES = ('shaft', 'head', 'tuberosity', 'scapula', 'clavicle')


def baseline(source, neutral):
    raw = {k: unpack(v) for k, v in source['meshes'].items()}
    counts = {k: {'faces': len(m.faces), 'zeroArea': m.degenerate} for k, m in raw.items()}
    if any(m.degenerate or (m.vertices[:, 0] >= 0).any() for m in raw.values()):
        raise ValueError('Expected intact right BP3D4 shoulder surfaces')
    for actor, name in [('scapula', 'FMA13395'), ('clavicle', 'FMA13322')]:
        actual, ref = unpack(neutral[actor]), raw[name]
        if not np.array_equal(actual.vertices[actual.faces], ref.vertices[ref.faces]):
            raise ValueError('Unexpected changes to ' + name)
    rows = compare(raw)
    cut = {k: unpack(neutral[k]) for k in BODIES}
    split = {a + '/' + b: len(intersections(cut[a], cut[b])) for a, b in combinations(cut, 2)}
    if len(rows) != 3 or any(r['count'] for r in rows) or any(split.values()):
        raise ValueError('Unexpected BP3D4 source or neutral cut intersections')
    return raw, {'bodySha256': source['sourceDigests']['body'], 'counts': counts,
                 'pairs': rows, 'neutralPairs': split}


def bed(pieces, actor, part, face, axis):
    values = crossings(pieces[actor][actor + '-' + part], face, axis)
    if len(values) != 1:
        raise ValueError('Ambiguous crossing on ' + actor + '-' + part)
    return values[0]


def fixation(spec, raw, pieces, meshes, clock):
    rules, summary = [], []
    scale = spec['unitScale']
    if spec['source'] != 'FMA23130' or len(spec['holes']) != 7 or spec['temporary'] != 6:
        raise ValueError('Unexpected humeral plate')
    clock.add('plate', .48, .50, .595, .91)
    for i, h in enumerate(spec['holes']):
        stage = 'plateHole' + str(i)
        face = np.array(h['face'])
        axis = unit(h.get('axis', spec['axis']))
        length = (h['end'] - face[0]) / axis[0]
        row = channel(raw[spec['source']], face, axis, length, length + 1.5 * scale)
        near = row['near']
        if i < 4:
            inner = bed(pieces, 'head', 'to-tuberosity-bed', face, axis)
            outer = bed(pieces, 'tuberosity', 'bed', face, axis)
            if not near < outer < inner < length:
                raise ValueError('Unexpected head crossing')
            row['beds'] = {'tuberosity': outer, 'head': inner}
        summary.append(row)

        def phase(t):
            return clock(stage, .08 + .92*t if i == 6 else t)

        def mark(a, duration, *turns):
            clock.times.update(phase(a + duration*t) for t in turns)

        mark(0, .18, 0, .19, .82, 1)
        mark(.18, .25, .19, .61, .64, .84, 1)
        mark(.43, .18, .30, .55, .70, .71, 1)
        mark(.61, .30, .17, .81, 1)
        mark(.91, .09, .14, .5, 1)
        if i == 6:
            clock.add(stage, .08*.14, .04, .08)

        def add(action, member, start, finish, radius, note, mask='all'):
            actor = 'plate-' + action + ('' if action == 'temp' else '-' + str(i + 1))
            r = radius * scale
            for body in (('tuberosity', 'head') if i < 4 else ('shaft',)):
                bands = {}
                if body != 'head':
                    bands['cortex'] = [(near - 2, near + 2, r)]
                if i < 4:
                    mid = row['beds'][body]
                    stem = 'to-tuberosity-' if body == 'head' else ''
                    # On the oblique fourth path the nearest corner of
                    # tuberosity bed face 1845 is 2.00084 before the central
                    # crossing and 1.63790 from the axis (thread radius 1.672).
                    # Keep the same radial bound and exclude both cut rims.
                    lead = 2.15 if i == 3 and body == 'tuberosity' and action == 'screw' else 2
                    bands[stem + 'bed'] = [(mid - lead, mid + 2, r)]
                region = body_mask(pieces, body, face, axis, bands)
                area = {'head': '肱骨头断面', 'tuberosity': '大结节入口和断面', 'shaft': '骨干入口皮质'}[body]
                if i == 3 and body == 'tuberosity' and action == 'screw':
                    area += '（含斜面第 1845 面，排除断缘）'
                rules.append(permitted(actor, body, start, finish, f'肱骨钢板第{i + 1}孔{note}，'
                                       f'仅限{area}。', {member: mask}, region, i))

        if i == 6:
            add('temp', 'tri-point', clock('plate', .595), clock(stage, .08), .485, '定位针')
        add('wire', 'tri-point', phase(.18*.19), phase(1), .57, '导针')
        add('drill', 'flutes', phase(.18+.25*.19), phase(.18+.25*.84), 1.58, '空心钻工作段')
        total = meshes['plate-screw-' + str(i + 1) + '-cannulated']
        if total != 48 * (241, 241, 251, 251, 161, 151, 151)[i]:
            raise ValueError('Unknown plate screw topology')
        # The first 29 and last 6 ring strips belong to the head or driver bore.
        add('screw', 'cannulated', phase(.61+.30*.17), clock.end, 1.90,
            '锁定螺钉钉杆', [[29 * 48, total - (29 + 6) * 48]])
    return rules, summary


def temporary(spec, raw, pieces, clock):
    axis, entry = unit(spec['direction']), np.array(spec['entry'])
    if spec['source'] != 'FMA23130' or spec['length'] != 34 or spec['scale'] != .67:
        raise ValueError('Unexpected temporary wire')
    proof = channel(raw[spec['source']], entry, axis, spec['length'], spec['length'])
    proof['beds'] = {k: bed(pieces, k, 'bed', entry, axis) for k in ('shaft', 'head')}
    if not 0 < proof['beds']['shaft'] < proof['beds']['head'] < spec['length']:
        raise ValueError('Unexpected temporary wire travel')
    clock.add('tempPin', .105, .20, .22, .48, .74, .75, .82)
    clock.add('tempPull', .16, .23, .25, .495, .74, .76)
    rules = []
    for actor in ('shaft', 'head'):
        mid = proof['beds'][actor]
        radius = .799 * spec['scale']
        bands = {'bed': [(mid - 1.5, mid + 1.5, radius)]}
        if actor == 'shaft':
            bands['cortex'] = [(-1.5, 1.5, radius)]
        region = body_mask(pieces, actor, entry, axis, bands)
        area = '骨干入口与断面' if actor == 'shaft' else '肱骨头下方断面'
        rules.append(permitted('temporary-wire', actor, clock('tempPin', .20), clock('tempPull', .76),
                               '临时克氏针的针体及针尖仅沿' + area + '的局部通道进出或留置。',
                               {'tri-point': 'all'}, region, 0))
    return rules, proof


def suture(spec, pieces, clock):
    if spec['anchor'] != 'tuberosity':
        raise ValueError('Unexpected suture anchor')
    center = np.array(spec['center'])
    radius = spec['radius']
    angles = np.linspace(np.pi / 2, -np.pi / 2, 513)
    arc = center + radius * np.column_stack((np.cos(angles), np.sin(angles), np.zeros(len(angles))))
    cortex = pieces['tuberosity']['tuberosity-cortex']
    # Conservative distance bound. A point of the circular path is at most
    # half a sample interval from an evaluated point. Include the maximum
    # chord sagitta of the 64-segment tunnel and Float32 rounding.
    allowance = radius * (np.pi / 1024 + 1 - np.cos(np.pi / 128)) + .0001
    low = arc.min(0) - (.26 + allowance)
    high = arc.max(0) + (.26 + allowance)
    distances = {}
    for i in cortex.indices[cortex.candidates(low, high)]:
        d2 = igl.point_mesh_squared_distance(arc, cortex.vertices, cortex.faces[i:i+1])[0]
        distances[int(i)] = float(np.sqrt(d2.min()))
    def select(size):
        return sorted(i for i, d in distances.items() if d <= size + allowance)
    needle, thread = select(.26), select(.16)
    if not needle or not thread:
        raise ValueError('Needle misses the intended cortical arc')
    key = 'tuberosity/tuberosity-cortex'
    clock.add('suturePass', .14, .22, .42, .60, .70, .90)
    clock.add('suturePull', .04, .30, .74, .99)
    clock.add('sutureTie', .22, .54, .67, .76, .83, .97, .98)
    a = permitted('suture-pass-needle', 'tuberosity', clock('suturePass', .14), clock('suturePass', .70),
                  '弧形针仅在大结节指定弧线穿过局部皮质。', None,
                  {key: ranges(np.array(needle))})
    a['regionsA'] = {'suture-pass-needle/suture-pass-needle': 'all'}
    b = permitted('suture-thread', 'tuberosity', clock('suturePass', .30), clock.end,
                  '牵引线仅限骨隧道内的半圆段经过大结节局部皮质，游离股排除。',
                  {'tunnel': 'all'}, {key: ranges(np.array(thread))})
    return [a, b], {'center': center.tolist(), 'radius': radius, 'needleRadius': .26,
                    'threadRadius': .16, 'needleFaces': needle, 'threadFaces': thread,
                    'arcSamples': len(angles), 'discretizationBound': round(allowance, 9)}


def blade(lever, pieces, clock):
    clock.add('lever', .19, .225, .34, .60, .78, .84, .87)
    record = {}
    for name in ('head-bed', 'head-rim'):
        target = pieces['head'][name]
        values = []
        for sample in lever['samples']:
            at = sample['fraction']
            clock.add('lever', at)
            tip = unpack({**lever['shape'], 'matrix': sample['matrix']})
            if len(intersections(tip, target)):
                raise ValueError('Lever intersects ' + name)
            result = gap(tip, target)
            values.append({'fraction': round(at, 8), **result})
        record[name] = {'minimum': min(values, key=lambda r: r['distance']),
                        'maximum': max(v['distance'] for v in values), 'samples': len(values)}
    return record


def generate(repo, path):
    board = json.loads(path.read_bytes())
    fx = board['fx']
    if board['id'] != CASE or fx['dataset'] != 'BP3D4' or not fx['skeletal']:
        raise ValueError('Expected a BP3D4 shoulder storyboard')
    data = subprocess.check_output(['node', str(HERE / 'shoulder-snapshot.mjs'),
                                    str(repo.resolve()), str(path.resolve())])
    source, neutral, device = map(json.loads, data.splitlines())
    pieces = {k: {m['name']: unpack(m) for m in row} for k, row in neutral['meshes'].items()}
    clock = Clock([{**shot, 'key': 'plateHole' + str(shot['index'])} if shot['stage'] == 'plateHole'
                   else shot for shot in board['shots']])
    raw, report = baseline(source, neutral['meshes'])
    for motion in fx['motions']:
        for key in motion['keys']:
            clock.key(key[0])
    effects = fx['cuts'][0]['effects']
    clock.times.update(effects['separation'])
    clock.add(effects['healingStage'], .25, effects['fadeEnd'])
    known = []

    def forbid(a, b, reason):
        known.append(dict(a=a, b=b, start=0, end=clock.end, kind='forbidden', reason=reason))

    for a, b in combinations(BODIES, 2):
        forbid(a, b, '三个骨块、肩胛骨和锁骨均应保持表面分离。')
    for name in BODIES:
        forbid('clot-shaft', name, '血肿仅在骨块间显示。')
        for side in ('shaft', 'head'):
            forbid('periosteum-' + side, name, '翻卷骨膜与骨面应保持分离。')
        forbid('shoulder-lever', name, '撬拨器接近肱骨头断面，不应穿入任何骨面。')
        forbid('plate-body', name, '贴附钢板不得穿入骨面。')
        forbid('temporary-chuck', name, '临时克氏针夹头应留在骨面之外。')
    for n in range(1, 8):
        for tool in ('wire', 'drill', 'screw', 'gauge', 'driver'):
            forbid(f'plate-{tool}-{n}', 'plate-body', '逐孔检查孔壁、钉头和器械装配间隙。')
        forbid('temporary-wire', f'plate-screw-{n}', '留置克氏针不得穿入锁定螺钉。')
        forbid('suture-thread', f'plate-screw-{n}', '经骨缝线与锁定螺钉应保持分离。')
    forbid('plate-temp', 'plate-body', '钢板定位针不得穿过孔壁。')
    forbid('temporary-wire', 'plate-body', '临时克氏针应避开钢板。')
    forbid('temporary-wire', 'temporary-chuck', '夹头仅包绕针尾，保留微小间隙。')
    forbid('suture-thread', 'plate-body', '缝线分别通过两个实际线孔，保持与孔壁及板体分离。')
    forbid('suture-thread', 'suture-pass-needle', '引线与针尾保留可测间隙。')
    report['lever'] = blade(device['lever'], pieces, clock)
    review, report['suture'] = suture(fx['suture'], pieces, clock)
    pins, report['temporary'] = temporary(fx['temporary'], raw, pieces, clock)
    active, report['plate'] = fixation(fx['plate'], raw, pieces, device['screws'], clock)
    info = {'source': neutral['source'], 'times': sorted(clock.times)}
    return {'known': {**info, 'rules': known},
            'review': {**info, 'rules': review + pins + active}, 'map': report}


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

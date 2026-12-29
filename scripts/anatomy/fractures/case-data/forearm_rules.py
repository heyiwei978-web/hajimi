"""Audit both forearm shafts, clamp tips and separate plate tracks against BP3D4."""
import argparse
from itertools import combinations
import json
from pathlib import Path
import subprocess
import sys

import numpy as np

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
from ankle_rules import body_mask, channel, crossings, unit
from clavicle_rules import endpoint_faces
from neck_reference import Surface, intersections, key, unpack
from pfna_rules import Clock, permitted
from wrist_geometry import compare, gap

CASE = 'fx-forearm-both-bone-plate'
BODIES = ('humerus', 'uProx', 'uDist', 'rProx', 'rDist', 'carpus')


def baseline(source, neutral, duration):
    raw = {k: unpack(v) for k, v in source['meshes'].items()}
    if any(m.degenerate for m in raw.values()) or set(neutral) != set(BODIES):
        raise ValueError('Check BP3D4 surfaces or active bodies')
    pair = raw['FMA23889']
    x = pair.vertices[pair.faces, 0]
    right = np.flatnonzero((x < 0).all(axis=1))
    if len(right) != 840 or len(right) + int((x > 0).all(axis=1).sum()) != len(pair.faces):
        raise ValueError('Check side selection on the paired carpal mesh')
    used, index = np.unique(pair.faces[right].reshape(-1), return_inverse=True)
    raw['FMA23889'] = Surface(pair.vertices[used], index.reshape(-1, 3), right)
    counts = {k: {'faces': len(m.faces), 'zeroArea': m.degenerate} for k, m in raw.items()}
    counts['FMA23889']['pairedFaces'] = len(pair.faces)
    cut = {k: unpack(neutral[k]) for k in BODIES}
    for actor, name in [('humerus', 'FMA23130'), ('carpus', 'FMA23889')]:
        actual, ref = cut[actor], raw[name]
        if not np.array_equal(actual.vertices[actual.faces], ref.vertices[ref.faces]):
            raise ValueError('Unexpected changes on ' + name)
    rows = compare(raw)
    split = {a + '/' + b: len(intersections(cut[a], cut[b])) for a, b in combinations(cut, 2)}
    if len(rows) != 6 or sum(r['count'] for r in rows) != 4 or sum(split.values()) != 4:
        raise ValueError('Unexpected source or neutral cut intersections')
    h, u = raw['FMA23130'], raw['FMA23467']
    expected = intersections(h, u).tolist()
    if expected != [[359, 546], [359, 547], [367, 546], [367, 547]]:
        raise ValueError('Recheck original elbow face identifiers')
    actual = intersections(cut['humerus'], cut['uProx']).tolist()
    # The cut builder may reorder triangles. Match by the three original
    # unrounded coordinate triples, not by area, angle or proximity.
    lookup = {key(u, j): j for j in (546, 547)}
    mapping = []
    for i, j in actual:
        origin = lookup.get(key(cut['uProx'], j))
        if [i, origin] not in expected:
            raise ValueError('New contact outside original humeroulnar surfaces')
        mapping.append([i, origin, i, j])
    if sorted(r[:2] for r in mapping) != expected:
        raise ValueError('Lost an original BP3D4 contact')
    rule = dict(a='humerus', b='uProx', start=0, end=duration, kind='baseline', required=True,
                reason='BP3D4 右肱骨与近端尺骨原有四对相交面，按源顶点和面号逐对核对。',
                maxPairs=4, trianglePairs=actual)
    report = {'bodySha256': source['sourceDigests']['body'], 'counts': counts, 'pairs': rows,
              'neutralPairs': split, 'columns': ['FMA23130', 'FMA23467', 'humerus', 'uProx'],
              'mapping': mapping}
    return raw, rule, report


def fixation(spec, raw, pieces, meshes, clock):
    rules, summary = [], []
    axis, scale = unit(spec['axis']), spec['unitScale']
    p = spec['prefix']
    bone = '尺骨' if p == 'u' else '桡骨'
    turns = {'u': (151, 141, 121, 151), 'r': (111, 111, 111, 111)}
    if spec['source'] != {'u': 'FMA23467', 'r': 'FMA23464'}[p] or len(spec['holes']) != 4 \
            or spec['temporary'] != 3 or spec['anchor'] != p + 'Prox':
        raise ValueError('Expected two independent four-hole plates')
    plate = p + 'Plate'
    clock.add(plate, .22, .24, .316, .568, .64)
    for i, h in enumerate(spec['holes']):
        stage = p + 'Hole' + str(i)
        if bool(h.get('eccentric')) != (i == 1):
            raise ValueError('Check eccentric plate channel')
        face = np.array(h['face'])
        length = h['end'] - float(face @ axis)
        row = channel(raw[spec['source']], face, axis, length, length + 1.5 * scale)
        target = p + ('Dist' if i in (1, 2) else 'Prox')
        near = row['near']
        row['target'] = target
        reduced = crossings(pieces[target][target + '-cortex'], face, axis)
        if len(reduced) != 2 or not reduced[0] < length < length + 1.5 * scale < reduced[1]:
            raise ValueError('Unexpected reduced cortex intersections')
        row['reduced'] = reduced
        row['reducedWireClearance'] = round(reduced[1] - length - 1.5 * scale, 7)
        summary.append(row)

        def phase(t):
            return clock(stage, .08 + .92*t if i == 3 else t)

        def mark(a, duration, *turns):
            clock.times.update(phase(a + duration*t) for t in turns)

        mark(0, .18, 0, .19, .82, 1)
        mark(.18, .25, .19, .61, .64, .84, 1)
        mark(.43, .18, .30, .55, .70, .71, 1)
        if i == 1:
            mark(.61, .30, .075, .30, .90, 1)
            clock.add(stage, .70, .73, .76, .79, .82, .85, .88)
        else:
            mark(.61, .30, .17, .81, 1)
        mark(.91, .09, .14, .5, 1)
        if i == 3:
            clock.add(stage, .08*.14, .04, .08)

        def add(action, member, start, finish, radius, note, mask='all'):
            actor = p + '-plate-' + action + ('' if action == 'temp' else '-' + str(i + 1))
            bands = {'cortex': [(near - 1.8, near + 1.8, radius * scale)]}
            region = body_mask(pieces, target, face, axis, bands)
            section = '远段' if i in (1, 2) else '近段'
            op = '偏心加压孔' if i == 1 else '普通孔'
            rules.append(permitted(actor, target, start, finish, f'{bone}钢板第{i + 1}孔（{op}）{note}，'
                                   f'仅限{bone}{section}入口皮质。', {member: mask}, region, i))

        if i == 3:
            add('temp', 'tri-point', clock(plate, .316), clock(stage, .08), .485, '定位针')
        add('wire', 'tri-point', phase(.18*.19), phase(1), .57, '导针')
        add('drill', 'flutes', phase(.18+.25*.19), phase(.18+.25*.84), 1.58, '空心钻工作段')
        total = meshes[p + '-plate-screw-' + str(i + 1) + '-cannulated']
        if total != 48 * turns[p][i]:
            raise ValueError('Unknown plate screw topology')
        # 24 sectors. Exclude the head, drive recess and last six ring strips.
        add('screw', 'cannulated', phase(.61+.30*(.075 if i == 1 else .17)), clock.end, 1.90,
            '皮质骨螺钉钉杆', [[29 * 48, total - (29 + 6) * 48]])
    return rules, summary


def generate(repo, path):
    board = json.loads(path.read_bytes())
    fx = board['fx']
    if board['id'] != CASE or fx['dataset'] != 'BP3D4' or not fx['skeletal']:
        raise ValueError('Expected the BP3D4 forearm storyboard')
    data = subprocess.check_output(['node', str(HERE / 'forearm-snapshot.mjs'),
                                    str(repo.resolve()), str(path.resolve())])
    source, neutral, device = map(json.loads, data.splitlines())
    pieces = {k: {m['name']: unpack(m) for m in row} for k, row in neutral['meshes'].items()}
    clock = Clock(board['shots'])
    raw, inherited, report = baseline(source, neutral['meshes'], clock.end)
    for motion in [*fx['motions'], fx['turn']]:
        for key in motion['keys']:
            clock.key(key[0])
    for cut in fx['cuts']:
        effects = cut['effects']
        clock.times.update(effects['separation'])
        clock.add(effects['healingStage'], .25, effects['fadeEnd'])
    known = [inherited]

    def forbid(a, b, reason):
        known.append(dict(a=a, b=b, start=0, end=clock.end, kind='forbidden', reason=reason))

    for a, b in combinations(BODIES, 2):
        if (a, b) != ('humerus', 'uProx'):
            forbid(a, b, '两组近远段、肱骨与右腕骨应保持表面分离。')
    if sorted(p['prefix'] for p in fx['plates']) != ['r', 'u'] or len(device['screws']) != 8:
        raise ValueError('Incomplete fixation surfaces')
    forbid('u-plate-body', 'r-plate-body', '尺、桡两板不可相交。')
    for p in ('u', 'r'):
        owner = p + '-plate-'
        for name in BODIES:
            forbid('clot-' + p + 'Prox', name, '血肿仅在相应骨块间显示。')
            for side in ('Prox', 'Dist'):
                forbid('periosteum-' + p + side, name, '翻卷骨膜与骨面应保持分离。')
            forbid(owner + 'body', name, '钢板应跨越骨折区域，不得穿入邻近骨面。')
        for n in range(1, 5):
            for tool in ('wire', 'drill', 'screw', 'gauge', 'driver'):
                actor = owner + tool + '-' + str(n)
                forbid(actor, owner + 'body', '逐孔检查板孔、螺钉与器械间隙，含偏心槽滑动。')
        forbid(owner + 'temp', owner + 'body', '钢板定位针不得穿过孔壁。')
    clamps = fx['clamps']
    if {c['anchor'] for c in clamps} != {'uDist', 'rDist'} or len(clamps) != 2:
        raise ValueError('Expected two independent clamps')
    forbid(clamps[0]['id'], clamps[1]['id'], '两组复位钳应分别操作。')
    for clamp in clamps:
        clock.add(clamp['stages'][0], *clamp['interval'][:3])
        clock.add(clamp['stages'][-1], *clamp['interval'][3:])
        hardware = [p + '-plate-' + part for p in ('u', 'r') for part in ('body', 'temp', 'temp-chuck')]
        for name in (*BODIES, *hardware):
            forbid(clamp['id'], name, '钳尖接近所夹骨段的皮质，钳体、钢板及定位工具均应保持分离。')
    report['zeroArea'] = endpoint_faces(device['clamps'])
    report['jaws'] = {}
    for name, spec in device['jaws'].items():
        anchor = spec['anchor']
        cortex = pieces[anchor][anchor + '-cortex']
        tip = unpack(spec)
        if len(intersections(tip, cortex)):
            raise ValueError('Clamp touches cortex at ' + name)
        active = Surface(tip.vertices, tip.faces[tip.indices])
        report['jaws'][name] = {'anchor': anchor, **gap(active, cortex)}
    review, report['plates'] = [], {}
    for spec in fx['plates']:
        entries, tracks = fixation(spec, raw, pieces, device['screws'], clock)
        review.extend(entries)
        report['plates'][spec['prefix']] = tracks
    info = {'source': neutral['source'], 'times': sorted(clock.times)}
    return {'known': {**info, 'rules': known}, 'review': {**info, 'rules': review}, 'map': report}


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

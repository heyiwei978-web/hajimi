"""Right clavicle plate contact rules and source-surface checks."""
import argparse
from itertools import combinations
import json
from pathlib import Path
import subprocess
import sys

import numpy as np

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
from ankle_rules import body_mask, channel, unit, crossings
from neck_reference import intersections, unpack
from pfna_rules import Clock, permitted
from wrist_geometry import compare, gap, Surface

CASE = 'fx-clavicle-plate'
BODIES = ('medial', 'lateral', 'wedge', 'scapula', 'humerus')


def baseline(source, neutral):
    raw = {k: unpack(v) for k, v in source['meshes'].items()}
    counts = {k: {'faces': len(m.faces), 'zeroArea': m.degenerate} for k, m in raw.items()}
    if any(m.degenerate for m in raw.values()):
        raise ValueError('Unexpected BP3D4 zero-area face')
    manubrium = raw.pop('FMA7486')
    candidates = intersections(raw['FMA13322'], manubrium)
    if len(candidates) != 83 or set(neutral) != set(BODIES):
        raise ValueError('Recheck manubrium and active source set')
    for actor, name in [('scapula', 'FMA13395'), ('humerus', 'FMA23130')]:
        actual, ref = unpack(neutral[actor]), raw[name]
        if not np.array_equal(actual.vertices[actual.faces], ref.vertices[ref.faces]):
            raise ValueError('Unexpected changes on ' + name)
    rows = compare(raw)
    cut = {k: unpack(neutral[k]) for k in BODIES}
    split = {a + '/' + b: len(intersections(cut[a], cut[b])) for a, b in combinations(cut, 2)}
    if len(rows) != 3 or any(r['count'] for r in rows) or any(split.values()):
        raise ValueError('Unexpected right clavicle source or neutral cut intersections')
    # FMA7486 is a reference only. Its original contacts cannot be inherited by
    # moving the medial fragment independently. No exception is registered.
    excluded = {'id': 'FMA7486', **counts.pop('FMA7486'), 'source': 'FMA13322',
                'sourcePairs': candidates.tolist(), 'count': len(candidates)}
    return raw, {'bodySha256': source['sourceDigests']['body'], 'counts': counts,
                 'pairs': rows, 'neutralPairs': split, 'excludedManubrium': excluded}


def fixation(spec, raw, pieces, meshes, clock):
    rules, summary = [], []
    axis, scale = unit(spec['axis']), spec['unitScale']
    if spec['source'] != 'FMA13322' or len(spec['holes']) != 6 or spec['temporary'] != 5:
        raise ValueError('Expected a six-hole superior plate')
    clock.add('plate', .48, .50, .595, .91)
    for i, h in enumerate(spec['holes']):
        stage = 'plateHole' + str(i)
        face = np.array(h['face'])
        length = h['end'] - float(face @ axis)
        row = channel(raw[spec['source']], face, axis, length, length + 1.5 * scale)
        target = 'lateral' if i < 3 else 'medial'
        near = row['near']
        row['target'] = target
        reduced = crossings(pieces[target][target + '-cortex'], face, axis)
        if len(reduced) != 2 or not reduced[0] < length < length + 1.5 * scale < reduced[1]:
            raise ValueError('Unexpected reduced cortex intersections')
        row['reduced'] = reduced
        row['reducedWireClearance'] = round(reduced[1] - length - 1.5 * scale, 7)
        summary.append(row)

        def phase(t):
            return clock(stage, .08 + .92*t if i == 5 else t)

        def mark(a, duration, *turns):
            clock.times.update(phase(a + duration*t) for t in turns)

        mark(0, .18, 0, .19, .82, 1)
        mark(.18, .25, .19, .61, .64, .84, 1)
        mark(.43, .18, .30, .55, .70, .71, 1)
        mark(.61, .30, .17, .81, 1)
        mark(.91, .09, .14, .5, 1)
        if i == 5:
            clock.add(stage, .08*.14, .04, .08)

        def add(action, member, start, finish, radius, note, mask='all'):
            actor = 'plate-' + action + ('' if action == 'temp' else '-' + str(i + 1))
            bands = {'cortex': [(near - 1.8, near + 1.8, radius * scale)]}
            region = body_mask(pieces, target, face, axis, bands)
            area = '外侧段' if i < 3 else '内侧段'
            rules.append(permitted(actor, target, start, finish, f'锁骨上方钢板第{i + 1}孔{note}，'
                                   f'仅限锁骨{area}入口皮质。', {member: mask}, region, i))

        if i == 5:
            add('temp', 'tri-point', clock('plate', .595), clock(stage, .08), .485, '定位针')
        add('wire', 'tri-point', phase(.18*.19), phase(1), .57, '导针')
        add('drill', 'flutes', phase(.18+.25*.19), phase(.18+.25*.84), 1.58, '空心钻工作段')
        total = meshes['plate-screw-' + str(i + 1) + '-cannulated']
        if total != 48 * (101, 91, 91, 101, 111, 111)[i]:
            raise ValueError('Unknown plate screw topology')
        # 24 sectors. Exclude the head, drive recess and last six ring strips.
        add('screw', 'cannulated', phase(.61+.30*.17), clock.end, 1.90,
            '锁定螺钉钉杆', [[29 * 48, total - (29 + 6) * 48]])
    return rules, summary


def endpoint_faces(clamps):
    """Inventory zero-area triangles without deleting positions or changing face numbers."""
    groups = {}
    for name, spec in clamps.items():
        mesh = unpack(spec)
        if not mesh.degenerate:
            continue
        vertices = mesh.vertices[mesh.faces]
        repeated = np.all(vertices == np.roll(vertices, 1, axis=1), axis=2).any(axis=1)
        ids = np.flatnonzero(repeated)
        if len(ids) != mesh.degenerate:
            raise ValueError('Inspect zero area not caused by coincident endpoints on ' + name)
        valid = np.unique(mesh.vertices[mesh.faces[mesh.indices].reshape(-1)], axis=0)
        if not np.array_equal(valid, np.unique(mesh.vertices, axis=0)):
            raise ValueError('Isolated degenerate vertex on ' + name)
        groups.setdefault((len(mesh.faces), tuple(ids.tolist())), []).append(name)
    return [{'totalFaces': total, 'faceIds': list(ids), 'members': names}
            for (total, ids), names in groups.items()]


def generate(repo, path):
    board = json.loads(path.read_bytes())
    fx = board['fx']
    if board['id'] != CASE or fx['dataset'] != 'BP3D4' or not fx['skeletal']:
        raise ValueError('Expected the BP3D4 clavicle storyboard')
    data = subprocess.check_output(['node', str(HERE / 'clavicle-snapshot.mjs'),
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
        forbid(a, b, '锁骨内外侧段、楔块、肩胛骨及肱骨均应保持表面分离。')
    for name in BODIES:
        forbid('clot-medial', name, '血肿仅在骨块间显示。')
        for side in ('medial', 'lateral'):
            forbid('periosteum-' + side, name, '翻卷骨膜与骨面应保持分离。')
        forbid('plate-body', name, '钢板应跨越骨折区域，不得穿入锁骨或邻近骨面。')
    for n in range(1, 7):
        for tool in ('wire', 'drill', 'screw', 'gauge', 'driver'):
            actor = f'plate-{tool}-{n}'
            forbid(actor, 'plate-body', '逐孔检查孔壁、钉头和器械装配间隙。')
            forbid(actor, 'wedge', '所有定位孔和螺钉通道都应避开楔形骨块。')
    forbid('plate-temp', 'plate-body', '钢板定位针不得穿过孔壁。')
    forbid('plate-temp', 'wedge', '定位针不得触及楔块。')
    clamps = fx['clamps']
    if {c['anchor'] for c in clamps} != {'medial', 'lateral'} or len(clamps) != 2:
        raise ValueError('Expected two independent clamps')
    forbid(clamps[0]['id'], clamps[1]['id'], '两组复位钳应始终保持分离。')
    for clamp in clamps:
        clock.add('grip', *clamp['interval'][:3])
        clock.add('release', *clamp['interval'][3:])
        for name in (*BODIES, 'plate-body', 'plate-temp', 'plate-temp-chuck'):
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
    fourth, wedge = unpack(device['fourth']), unpack(neutral['meshes']['wedge'])
    if len(intersections(fourth, wedge)):
        raise ValueError('Fourth screw hits wedge')
    report['fourthToWedge'] = gap(fourth, wedge)
    review, report['plate'] = fixation(fx['plate'], raw, pieces, device['screws'], clock)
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

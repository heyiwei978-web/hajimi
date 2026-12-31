"""Derive right wrist contact regions from the BP3D4 bone surfaces and authored clock."""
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
from neck_reference import intersections, unpack
from pfna_rules import Clock, permitted
from wrist_geometry import compare, originals

CASE = 'fx-distal-radius-plate'
SOURCES = {'ulna': 'FMA23467', 'carpus': 'FMA23889', 'metacarpals': 'FMA9612', 'digits': 'FMA23914'}


def baseline(source, neutral, end):
    raw, counts = originals(source)
    pairs = compare(raw)
    actual = {}
    for actor, label in SOURCES.items():
        original = raw[label]
        mesh = unpack(neutral[actor])
        # sideSurface renumbers vertices. Verify the three unrounded coordinates
        # for every output triangle in the retained GLB order, including winding.
        if not np.array_equal(original.vertices[original.faces], mesh.vertices[mesh.faces]):
            raise ValueError('Surface differs from the BP3D4 triangles on ' + label)
        actual[actor] = mesh
    rules, records = [], []
    for a, b, count, title in [('carpus', 'metacarpals', 32, '腕骨与掌骨'),
                               ('digits', 'metacarpals', 36, '指骨与掌骨')]:
        x, y = raw[SOURCES[a]], raw[SOURCES[b]]
        hits = intersections(actual[a], actual[b])
        source_pairs = np.column_stack((x.face_ids[hits[:, 0]], y.face_ids[hits[:, 1]]))
        if len(hits) != count or not np.array_equal(source_pairs, intersections(x, y)):
            raise ValueError('Cannot identify original contacts for ' + title)
        records.append({'columns': [SOURCES[a], SOURCES[b], a, b],
                        'mapping': np.column_stack((source_pairs, hits)).tolist()})
        rules.append(dict(a=a, b=b, start=0, end=end, kind='baseline', required=True,
                          reason=f'BP3D4 右侧{title}原有 {count} 对相交面，仅保留逐面对应的原始相交。',
                          maxPairs=count, trianglePairs=hits.tolist()))
    if sum(item['count'] for item in pairs) != 68:
        raise ValueError('Additional BP3D4 source intersections')
    for item in pairs:
        item.pop('sourcePairs', None)
    report = {'bodySha256': source['sourceDigests']['body'], 'counts': counts, 'pairs': pairs, 'records': records}
    return raw, rules, report


def fixation(spec, raw, pieces, meshes, clock):
    rules, summary = [], []
    axis, scale = unit(spec['axis']), spec['unitScale']
    if spec['source'] != 'FMA23464' or len(spec['holes']) != 6 or spec['temporary'] != 5:
        raise ValueError('Expected a six-hole volar plate')
    clock.add('plate', .48, .50, .595, .91)
    for i, h in enumerate(spec['holes']):
        stage = 'plateHole' + str(i)
        face = np.array(h['face'])
        length = h['end'] - float(face @ axis)
        row = channel(raw[spec['source']], face, axis, length, length + 1.5 * scale)
        target = 'distal' if i < 3 else 'radius'
        near = row['near']
        row['target'] = target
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
            area = '远段' if i < 3 else '近段'
            rules.append(permitted(actor, target, start, finish, f'掌侧钢板第{i + 1}孔{note}，'
                                   f'仅限桡骨{area}入口皮质。', {member: mask}, region, i))

        if i == 5:
            add('temp', 'tri-point', clock('plate', .595), clock(stage, .08), .485, '定位针')
        add('wire', 'tri-point', phase(.18*.19), phase(1), .57, '导针')
        add('drill', 'flutes', phase(.18+.25*.19), phase(.18+.25*.84), 1.58, '空心钻工作段')
        total = meshes['plate-screw-' + str(i + 1) + '-cannulated']
        if total != 48 * (131, 151, 151, 111, 101, 101)[i]:
            raise ValueError('Unknown plate screw topology')
        # 24 sectors. Exclude the head, drive recess and last six ring strips.
        add('screw', 'cannulated', phase(.61+.30*.17), clock.end, 1.90,
            '锁定螺钉钉杆', [[29 * 48, total - (29 + 6) * 48]])
    return rules, summary


def temporary(spec, raw, pieces, clock):
    axis, entry = unit(spec['direction']), np.array(spec['entry'])
    if spec['source'] != 'FMA23464' or spec['length'] != 40 or spec['scale'] != .64:
        raise ValueError('Unexpected temporary wire')
    proof = channel(raw[spec['source']], entry, axis, spec['length'], spec['length'])
    beds = {k: crossings(pieces[k][k + '-bed'], entry, axis) for k in ('distal', 'radius')}
    if not all(len(v) == 1 for v in beds.values()):
        raise ValueError('Temporary wire misses cut bed')
    proof['beds'] = {k: v[0] for k, v in beds.items()}
    if not 0 < beds['distal'][0] < beds['radius'][0] < spec['length']:
        raise ValueError('Unexpected temporary wire travel')
    clock.add('tempPin', .105, .20, .22, .48, .74, .75, .82)
    clock.add('tempPull', .16, .23, .25, .495, .74, .76)
    rules = []
    for actor in ('distal', 'radius'):
        mid = beds[actor][0]
        radius = .799 * spec['scale']
        bands = {part: [(mid - 2, mid + 2, radius)] for part in ('rim', 'bed')}
        if actor == 'distal':
            bands['cortex'] = [(-1.5, 1.5, radius)]
        region = body_mask(pieces, actor, entry, axis, bands)
        area = '远段入口和断面' if actor == 'distal' else '近段断面'
        rules.append(permitted('temporary-wire', actor, clock('tempPin', .20), clock('tempPull', .76),
                               '临时克氏针仅允许针体和尖端沿桡骨' + area + '的局部通道进出或留置。',
                               {'tri-point': 'all'}, region, 0))
    return rules, proof


def generate(repo, path):
    board = json.loads(path.read_bytes())
    fx = board['fx']
    if board['id'] != CASE or fx['dataset'] != 'BP3D4' or not fx['skeletal']:
        raise ValueError('Expected the BP3D4 wrist storyboard')
    data = subprocess.check_output(['node', str(HERE / 'wrist-snapshot.mjs'),
                                    str(repo.resolve()), str(path.resolve())])
    source, neutral, device = map(json.loads, data.splitlines())
    pieces = {k: {m['name']: unpack(m) for m in row} for k, row in neutral['meshes'].items()}
    clock = Clock([{**shot, 'key': 'plateHole' + str(shot['index'])} if shot['stage'] == 'plateHole'
                   else shot for shot in board['shots']])
    raw, known, report = baseline(source, neutral['meshes'], clock.end)
    for motion in fx['motions']:
        for key in motion['keys']:
            clock.key(key[0])
    cut, = fx['cuts']
    effects = cut['effects']
    clock.times.update(effects['separation'])
    clock.add(effects['healingStage'], .25, effects['fadeEnd'])

    def forbid(a, b, reason):
        known.append(dict(a=a, b=b, start=0, end=clock.end, kind='forbidden', reason=reason))

    main = ('radius', 'distal', *SOURCES)
    inherited = {tuple(sorted((r['a'], r['b']))) for r in known}
    for a, b in combinations(main, 2):
        if tuple(sorted((a, b))) not in inherited:
            forbid(a, b, '两骨折块、尺骨和手部各骨组之间须保持表面分离。')
    for name in main:
        forbid('clot-radius', name, '血肿仅应位于断面间。')
        for side in cut['ids']:
            forbid('periosteum-' + side, name, '翻卷骨膜与骨面不得相穿。')
        forbid('plate-body', name, '贴附钢板不得穿入骨面。')
        forbid('temporary-chuck', name, '临时克氏针夹头应留在骨面之外。')
    for n in range(1, 7):
        for tool in ('wire', 'drill', 'screw', 'gauge', 'driver'):
            forbid(f'plate-{tool}-{n}', 'plate-body', '逐孔检查孔壁、钉头和器械装配间隙。')
        forbid('temporary-wire', f'plate-screw-{n}', '留置克氏针不得穿入锁定螺钉。')
    forbid('plate-temp', 'plate-body', '钢板定位针不得穿过孔壁。')
    forbid('temporary-wire', 'plate-body', '临时克氏针应避开钢板。')
    forbid('temporary-wire', 'temporary-chuck', '夹头仅包绕针尾，保留微小间隙。')
    review, report['temporary'] = temporary(fx['temporary'], raw, pieces, clock)
    active, report['plate'] = fixation(fx['plate'], raw, pieces, device['screws'], clock)
    review += active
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

"""Derive bilateral ankle contact masks from the source surfaces and shot clock."""
import argparse
from itertools import combinations
import json
from pathlib import Path
import subprocess
import sys

import numpy as np

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
from neck_reference import intersections, unpack
from pfna_rules import Clock, permitted, window_policy, zone

CASE = 'fx-ankle-orif'
ASSETS = {
    'context': '6c9aa6b90d33a76ae8c939c53bdc65121bd8012e80d7521727a26c592ea81ebb',
    'leg': '6290b7285f66d4d19d2a8c7cf422ce67e355af216a3a9ae42546280cacbadc15',
    'support': '24701f113ed7f42bdea11ebc31ad536e9e9c12fc6492f57054045289dc335f1a',
    'routes': '87cadffeee9f83c27c2093bdf8734e005846e786568065e910638884ee454838',
}
OVERLAY = '22125bc97796eab9c9cfc44ef777d4bb02b634ed67158ff23c6665d8cf225d03'


def baseline(source):
    if (any(source['sourceDigests'][k] != v for k, v in ASSETS.items())
            or source['overlaySha256'] != OVERLAY):
        raise ValueError('Recheck #248 source assets')
    raw = {k: unpack(v) for k, v in source['meshes'].items()}
    pairs = {a + '/' + b: len(intersections(raw[a], raw[b])) for a, b in combinations(raw, 2)}
    if len(pairs) != 45 or any(pairs.values()):
        raise ValueError('Unexpected ankle source contacts')
    return raw, {'sourceDigests': ASSETS, 'overlaySha256': OVERLAY, 'pairs': pairs}


def unit(a):
    return np.asarray(a) / np.linalg.norm(a)


def crossings(mesh, origin, direction):
    """Intersect an oriented line with every triangle of the neutral model."""
    axis = unit(direction)
    radial = unit(np.cross(axis, np.eye(3)[np.argmin(np.abs(axis))]))
    basis = np.stack([radial, np.cross(axis, radial), axis], axis=1)
    tri = ((mesh.vertices - origin) @ basis)[mesh.faces]
    lo, hi = tri[:, :, :2].min(1), tri[:, :, :2].max(1)
    tri = tri[(lo <= 0).all(1) & (hi >= 0).all(1)]
    matrix = np.concatenate([tri[:, :, :2], np.ones((len(tri), 3, 1))], axis=2)
    valid = abs(np.linalg.det(matrix)) > 1e-10
    weights = np.linalg.inv(matrix[valid])[:, 2, :]
    heights = (tri[valid, :, 2] * weights).sum(1)
    return np.unique(heights[weights.min(1) >= -1e-9].round(7)).tolist()


def body_mask(pieces, body, origin, direction, parts):
    out = {}
    for part, bands in parts.items():
        name = body + '-' + part
        ids = zone(pieces[body][name], (np.asarray(origin), unit(direction)), bands)
        if not ids:
            raise ValueError('Missing channel through ' + name)
        out[body + '/' + name] = ids
    return out


def storyboard(shots):
    # The two sides have independent tissues, instruments and clocks.
    tagged = []
    for shot in shots:
        stage = shot['stage']
        if shot.get('field'):
            key = shot['field'] + '-' + stage
        elif stage in ('plateHole', 'mediaScrew'):
            key = stage + str(shot['index'])
        else:
            key = stage
        tagged.append({**shot, 'key': key})
    return Clock(tagged)


def portals(spec, data, clock):
    rules = []
    for side, title in [('outer', '外踝'), ('inner', '内踝')]:
        prefix = side + '-'
        # Mapping from the six original operations to the three authored
        # shots. Expose performs the three deep layers. Sew performs two.
        schedule = {'skin': ('skin', 0, 1), 'fat': ('expose', 0, 3),
                    'fascia': ('expose', 1, 3), 'muscle': ('expose', 2, 3),
                    'closeDeep': ('sew', 0, 2), 'closeSkin': ('sew', 1, 2)}

        class FieldClock:
            times = clock.times
            def __call__(self, operation, f=0):
                name, start, divisor = schedule[operation]
                return clock(prefix + name, (start + f) / divisor)

            def add(self, operation, *fractions):
                self.times.update(self(operation, f) for f in fractions)

        for item in window_policy(spec[side], data[side], FieldClock()):
            for entity in ('a', 'b'):
                item[entity] = prefix + item[entity]
            for table in ('regionsA', 'regionsB'):
                if table in item:
                    item[table] = {prefix + k: v for k, v in item[table].items()}
            message = item['reason']
            item['reason'] = message.replace('近端', title) if '近端' in message else title + message
            rules.append(item)
    return rules


def clamp_policy(spec, pieces, clock):
    center = spec['center']
    axis = unit(spec['across'])
    clock.add('reduceOuter', *spec['interval'])
    for t, _ in spec['displacement']:
        clock.add('reduceOuter', t)
    tips = [[j * 12, 4] for j in range(24)]
    out = []
    for tip, body, sign, label in [('L', 'outer', -1, '外踝远段'), ('R', 'fibula', 1, '腓骨近段')]:
        at = sign * spec['halfWidth']
        region = body_mask(pieces, body, center, axis, {'cortex': [(at - 1, at + 1, .85)]})
        out.append(permitted(spec['id'], body, clock('reduceOuter', .28), clock('reduceOuter', .84),
                             '复位钳仅以钳尖最前两段接触' + label + '的局部皮质，排除钳臂。',
                             {'tip-' + tip: tips}, region))
    return out


def channel(source, origin, unit_axis, length, wire):
    near, far = crossings(source, origin, unit_axis)
    if not near < length <= wire < far:
        raise ValueError('Track not confined to two original cortex crossings')
    return {'origin': list(map(float, origin)), 'axis': unit_axis.tolist(), 'length': round(length, 6),
            'near': near, 'far': far, 'tipClearance': round(far - length, 6),
            'wireClearance': round(far - wire, 6)}


def lateral(spec, raw, pieces, meshes, clock):
    rules, summary = [], []
    axis, scale = unit(spec['axis']), spec['unitScale']
    if len(spec['holes']) != 5 or spec['temporary'] != 4:
        raise ValueError('Unexpected fibula plate')
    clock.add('plate', .48, .50, .595, .91)
    for i, h in enumerate(spec['holes']):
        stage = 'plateHole' + str(i)
        face = np.array(h['face'])
        initial = float(face @ axis)
        length = h['end'] - initial
        row = channel(raw['UM3'], face, axis, length, length + 1.5 * scale)
        target = 'outer' if i % 2 == 0 else 'fibula'
        near = row['near']
        if i == 0:
            beds = {k: crossings(pieces[k][k + '-bed'], face, axis)[0] for k in ('outer', 'fibula')}
            row['threadStart'] = round(h['threadStart'] - initial, 6)
            row['beds'] = beds
            if not beds['outer'] < beds['fibula'] < row['threadStart'] < length:
                raise ValueError('The lag thread must begin on the far fragment')
        summary.append(row)
        def phase(t):
            return clock(stage, .08 + .92*t if i == 4 else t)
        def mark(a, duration, *turns):
            clock.times.update(phase(a + duration*t) for t in turns)
        mark(0, .18, 0, .19, .82, 1)
        mark(.18, .25, .19, .61, .64, .84, 1)
        mark(.43, .18, .30, .55, .70, .71, 1)
        mark(.61, .30, .17, .81, 1)
        mark(.91, .09, .14, .5, 1)
        if i == 4:
            clock.add(stage, .08*.14, .04, .08)

        def add(action, member, start, finish, radius, note, mask='all'):
            r = radius * scale
            actor = 'plate-' + action + ('' if action == 'temp' else '-' + str(i + 1))
            for bone in (('outer', 'fibula') if i == 0 else (target,)):
                selected = {}
                if bone == target:
                    selected['cortex'] = [(near - 2.8, near + 2.8, r)]
                if i == 0:
                    midpoint = beds[bone]
                    selected['bed'] = [(midpoint - 2, midpoint + 2, r)]
                parts = body_mask(pieces, bone, face, axis, selected)
                area = '外踝远段入口与断面' if i == 0 and bone == 'outer' else (
                    '腓骨近段断面' if i == 0 else ('外踝远段' if bone == 'outer' else '腓骨近段') + '入口皮质')
                rules.append(permitted(actor, bone, start, finish, f'外踝钢板第{i + 1}孔' + note +
                                       '，只允许经过' + area + '。', {member: mask}, parts, i))

        if i == 4:
            add('temp', 'tri-point', clock('plate', .595), clock(stage, .08), .485, '临时固定针')
        add('wire', 'tri-point', phase(.18*.19), phase(1), .57, '导针')
        add('drill', 'flutes', phase(.18+.25*.19), phase(.18+.25*.84), 1.58, '空心钻工作段')
        total = meshes['plate-screw-' + str(i + 1) + '-cannulated']
        if total % 48:
            raise ValueError('Unknown plate screw topology')
        # 24 sectors. Exclude head and drive recess, allow the shaft and inside wall.
        add('screw', 'cannulated', phase(.61+.30*.17), clock.end, 1.90,
            '拉力钉的光杆和远段螺纹' if i == 0 else '锁定螺钉钉杆',
            [[29 * 48, total - (29 + 6) * 48]])
    return rules, summary


def medial(spec, raw, pieces, meshes, clock):
    rules, summary = [], []
    axis, scale = unit(spec['direction']), spec['scale']
    if len(spec['axes']) != 2:
        raise ValueError('Expected two medial screws')
    for i, h in enumerate(spec['axes']):
        entry = np.array(h['entry'])
        stage = 'mediaScrew' + str(i)
        row = channel(raw['UM2'], entry, axis, h['length'], h['length'])
        row['beds'] = {k: crossings(pieces[k][k + '-bed'], entry, axis)[0] for k in ('inner', 'tibia')}
        summary.append(row)
        clock.add('mediaPin', *((i + t) / 2 for t in (0, .12, .24, .83, 1)))
        for a, span, keys in [(0, .30, (.12, .22, .55, .64, .85, 1)),
                               (.30, .17, (.38, .55, .70, .75, 1)),
                               (.47, .38, (.19, .83, 1)), (.85, .15, (.21, .4, .55))]:
            clock.add(stage, *(a + span * t for t in keys))
        for body in ('inner', 'tibia'):
            def add(action, member, lo, hi, radius, label, mask='all'):
                mid = row['beds'][body]
                r = radius * scale
                selected = {'bed': [(mid - 3, mid + 3, r)]}
                if body == 'inner':
                    selected['cortex'] = [(-2, 3, r)]
                region = body_mask(pieces, body, entry, axis, selected)
                area = '入口皮质及内踝断面' if body == 'inner' else '胫骨近段断面'
                rules.append(permitted(action + '-' + str(i + 1), body, lo, hi,
                                       f'内踝第{i + 1}通道' + label + '限于' + area + '。',
                                       {member: mask}, region, i))

            add('wire', 'tri-point', clock('mediaPin', (i + .17) / 2), clock(stage, 1), .79, '导针')
            add('drill', 'flutes', clock(stage, .30*.15), clock(stage, .30*.90), 2.2, '空心钻工作段')
            if meshes['screw-' + str(i + 1) + '-cannulated'] != 72 * 186:
                raise ValueError('Unknown medial screw topology')
            first = 10 if body == 'inner' else 12
            add('screw', 'cannulated', clock(stage, .47+.38*.18), clock.end, 2.65, '空心钉工作段',
                [[72 * first, 72 * (179 - first)]])
    return rules, summary


def generate(repo, path):
    board = json.loads(path.read_bytes())
    if board['id'] != CASE:
        raise ValueError('Unexpected ankle storyboard')
    data = subprocess.check_output(['node', str(HERE / 'ankle-snapshot.mjs'),
                                    str(repo.resolve()), str(path.resolve())])
    source, neutral, window = map(json.loads, data.splitlines())
    raw, report = baseline(source)
    pieces = {k: {m['name']: unpack(m) for m in row} for k, row in neutral['meshes'].items()}
    fx = board['fx']
    clock = storyboard(board['shots'])
    for motion in fx['motions']:
        for key in motion['keys']:
            clock.key(key[0])
    known = []
    def forbid(a, b, reason):
        known.append(dict(a=a, b=b, start=0, end=clock.end, kind='forbidden', reason=reason))

    main = ('fibula', 'outer', 'tibia', 'inner', 'talus', 'heel')
    for a, b in combinations(main, 2):
        forbid(a, b, '双踝骨折块、距骨与跟骨活动时应保持表面分离。')
    for cut in fx['cuts']:
        effects = cut['effects']
        clock.times.update(effects['separation'])
        clock.add(effects['healingStage'], .25, effects['fadeEnd'])
        for name in main:
            forbid('clot-' + cut['ids'][0], name, '血肿仅应位于断面间。')
            for side in cut['ids']:
                forbid('periosteum-' + side, name, '翻卷骨膜与骨面不得相穿。')
    for name in main:
        forbid('plate-body', name, '贴附钢板不得穿入骨面。')
        for index in (1, 2):
            forbid('gauge-' + str(index), name, '内踝测深尺应留在骨面之外。')
    for n in range(1, 6):
        for tool in ('wire', 'drill', 'screw', 'gauge', 'driver'):
            forbid(f'plate-{tool}-{n}', 'plate-body', '逐孔检查孔壁、钉头和器械装配间隙。')
    forbid('plate-temp', 'plate-body', '外踝钢板的临时定位针不得穿过孔壁。')
    for side in ('outer-window-', 'inner-window-'):
        forbid(side + 'scalpel', side + 'forceps', '术野刀具与镊臂应保持分离。')
        forbid(side + 'spatula-left', side + 'spatula-right', '分离器分侧活动。')
        forbid(side + 'stitch-0-fascia', side + 'fat', '筋膜线不得进入脂肪。')
    review = portals(fx['windows'], window['strips'], clock)
    review += clamp_policy(fx['clamps'][0], pieces, clock)
    active, report['lateral'] = lateral(fx['plate'], raw, pieces, window['screws'], clock)
    review += active
    active, report['medial'] = medial(fx['ankle'], raw, pieces, window['screws'], clock)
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

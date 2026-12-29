"""Bind hindfoot contacts to the unmodified UM source meshes, flap, tools and lanes."""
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
from ankle_rules import ASSETS, OVERLAY, channel, crossings, unit
from clavicle_rules import endpoint_faces
from neck_reference import Surface, intersections, near, unpack
from pfna_rules import Clock, permitted, zone
from neck_rules import ranges
from wrist_geometry import gap

CASE = 'fx-calcaneus-plate'
BODIES = ('body', 'tuber', 'wall', 'facet')
SOURCES = {**ASSETS, 'skin': 'ea9e44b7461ecb21489053c3f584fb96c2bb81678528bab6c9c1faa72699323e'}
BRANCHES = {'NRSU/NRLA': 38, 'NRSU/NRLD': 39, 'NRLA/NRLD': 48}


def restricted(a, b, margin):
    """Keep every face within the current upper bound on the minimum distance."""
    ids = a.candidates(b.lower - margin, b.upper + margin)
    vertices, remap = np.unique(a.faces[a.indices[ids]].reshape(-1), return_inverse=True)
    return Surface(a.vertices[vertices], remap.reshape(-1, 3))


def baseline(source):
    if source['digests'] != SOURCES or source['overlaySha256'] != OVERLAY:
        raise ValueError('Recheck #248 inputs')
    active = {k: unpack(v) for k, v in source['meshes'].items()}
    before = {k: unpack(v) for k, v in source['original'].items()}
    if any(m.degenerate for m in [*before.values(), *active.values()]):
        raise ValueError('Degenerate hindfoot source')
    rows, minimum = {}, {}
    for a, b in combinations(active, 2):
        ma, mb = active[a], active[b]
        current = intersections(ma, mb)
        raw = intersections(before.get(a, ma), before.get(b, mb)) if a in before or b in before else current
        row = {'original': len(raw), 'after248': len(current)}
        for state, pairs in [('original', raw), ('after248', current)]:
            if len(pairs):
                row[state + 'PairsSha256'] = sha256(pairs.astype('<u4').tobytes()).hexdigest()
        rows[a + '/' + b] = row
        if (a == 'UM35' and b in ('UM34', 'UM37', 'UM67', 'TNPL', 'TNPB', 'NRSU', 'NRLA', 'NRLD', 'SKFT')
                or (a, b) == ('UM67', 'NRSU')):
            d = min(near(ma, mb)[0], near(mb, ma)[0]) + 1e-6
            minimum[a + '/' + b] = gap(restricted(ma, mb, d), restricted(mb, ma, d))
    old = {key: row['original'] for key, row in rows.items() if row['original']}
    present = {key: row['after248'] for key, row in rows.items() if row['after248']}
    if (len(rows) != 595 or old != {**BRANCHES, 'UM35/UM67': 384, 'UM67/NRSU': 110}
            or present != BRANCHES or set(before) != {'UM67', 'TNPL', 'TNPB', 'NRSU'}):
        raise ValueError('Recheck original heel contacts')
    for key in BRANCHES:
        row = rows[key]
        if row['originalPairsSha256'] != row['after248PairsSha256']:
            raise ValueError('Changed neural branch reference ' + key)
    record = {'digests': source['digests'], 'overlaySha256': OVERLAY, 'packages': source['packages'],
              'triangles': {k: len(v.faces) for k, v in active.items()},
              'pairs': rows, 'gaps': minimum, 'adjusted': sorted(before)}
    return active, record


def exposure(layers, clock):
    # The 97 x 46 grid has a fixed and a raised side. Columns 20..24
    # are the vertical margin. Columns 25..30 are its superficial edge.
    if any(len(unpack(item).faces) != 2 * 96 * 45 * 2 for item in layers.values()):
        raise ValueError('Recheck flap topology')
    rules = []

    def target(layer, s=0, radius=15.56):
        actor = 'flap-' + layer
        mesh = unpack(layers[actor])
        v = mesh.vertices
        centre = ((v[:, 0] - v[:, 1]) / np.sqrt(2))[mesh.faces]
        col = np.arange(len(mesh.faces)) // 2 % 45
        use = ((col >= 20) & (col <= 30) & (centre.min(1) <= s + radius)
               & (centre.max(1) >= s - radius))
        return {actor + '/' + actor: ranges(np.flatnonzero(use))}

    for name, title in [('skin', '皮肤'), ('fat', '脂肪'), ('fascia', '筋膜')]:
        actor = 'flap-' + name
        rules.append(permitted('window-scalpel', actor, clock(name, .14), clock(name, .86),
                              '沿 L 形切口仅允许刀刃接触' + title + '切缘。', {'blade': 'all'}, target(name)))
        clock.add(name, .17, .5, .83, .96)
    clock.add('flap', .035, .52, .53, .68, .804, .964)
    clock.add('closeFlap', .012, .117, .185, .29, .31, .96)
    clock.add('closeDeep', .834, .992)
    for layer, title, stage, duration, sites in [
            ('fascia', '筋膜', 'closeDeep', .74, [7.25, -7.25]),
            ('skin', '皮肤', 'closeSkin', .88, [8.3, 0, -8.3])]:
        for index, station in enumerate(sites):
            def phase(t):
                return clock(stage, .06 + duration * (index + t) / len(sites))

            clock.times.update(phase(t) for t in (0, .12, .48, .495, .52, .745, .78, .80, 1))
            strand = 'flap-stitch-' + layer + '-' + str(index)
            site = target(layer, station, 2.72 if layer == 'skin' else 1.48)
            note = f'{title}第{index + 1}针'
            # Each stitch has 64 seven-sided ring strips. The smaller
            # fascial turn brings six terminal strips into the tip arc
            # (about 0.274 scene units during the first knot turn).
            tail = 14 * (6 if layer == 'fascia' else 5)
            tip = {'needle': [[0, 640]]}
            rules.append(permitted('window-holder', 'flap-' + layer, phase(.08), phase(.91),
                                   note + '缝针穿过对应边缘。', tip, site))
            rules.append(permitted(strand, 'flap-' + layer, phase(.12), clock('closeSkin', 1),
                                   note + '缝线穿过同侧针道并保留。', None, site))
            rules.append(permitted('window-holder', strand, phase(.08), phase(.91),
                                   note + '针体与当前线头相接。', tip, {strand + '/' + strand: [[896 - tail, tail]]}))
    return rules


def fixation(spec, raw, pieces, meshes, clock):
    if spec['source'] != 'UM35' or spec['layout'] != 'calcaneus-lateral' or len(spec['holes']) != 4:
        raise ValueError('Expected lateral plate and independent temporary wire')
    normal, scale = unit(spec['axis']), spec['unitScale']
    clock.add('platePin', .19, .82)
    clock.add('plate', .78)
    clock.add('locked', .38*.14, .19, .38)
    bridge = {'wall': ('cortex', 'bed'), 'body': ('to-wall-bed',)}
    targets = [{'body': ('cortex', 'to-facet-rim'), 'facet': ('rim',)}, bridge,
               {'tuber': ('cortex',)}, {'body': ('cortex',)}, bridge]
    rules, details = [], []
    labels = {'body': '主体', 'wall': '外侧壁', 'tuber': '后结节', 'facet': '后关节面骨块'}
    # The second hole is oblique. The depth value is a plane in the common
    # plate coordinates, so convert it to length along the actual bore.
    for i, hole in enumerate([*spec['holes'], spec['pin']]):
        face, direction = np.asarray(hole['face']), unit(hole.get('axis', normal))
        length = (hole['end'] - face @ normal) / (direction @ normal)
        wire = length + (0 if i == 4 else 1.5 * scale)
        row = channel(raw['UM35'], face, direction, length, wire)
        actual = {}
        for layers in pieces.values():
            for name, m in layers.items():
                hits = crossings(m, face, direction)
                if hits:
                    actual[name] = hits
        near = {body + '-' + k: actual[body + '-' + k][0] for body, names in targets[i].items() for k in names}
        if set(near) != {k for k, values in actual.items() if any(0 <= v <= wire for v in values)}:
            raise ValueError('Unexpected trajectory at lane ' + str(i + 1))
        far = min(v for k, values in actual.items() if k.endswith('-cortex') for v in values if v > wire)
        row.update(index=i, reduced=actual, reducedWireClearance=round(far - wire, 7))
        details.append(row)

        def add(action, member, start, finish, radius, note, mask='all'):
            actor = 'plate-' + action + ('' if i == 4 else '-' + str(i + 1))
            for target, layers in targets[i].items():
                region = {}
                for layer in layers:
                    name = target + '-' + layer
                    t = near[name]
                    w = 3.1 if layer.endswith('rim') else 1.9
                    patches = zone(pieces[target][name], (face, direction), [(t - w, t + w, radius * scale)])
                    if not patches:
                        raise ValueError('Missing working corridor ' + name)
                    region[target + '/' + name] = patches
                track = '中央镂空' if i == 4 else f'第{i + 1}孔'
                rules.append(permitted(actor, target, start, finish,
                    f'{track}{note}，只允许{labels[target]}沿该轴的指定入口或断面。', {member: mask}, region, i))

        if i == 4:
            add('temp', 'tri-point', clock('platePin', .19), clock('locked', .38), .485, '临时克氏针')
            continue

        def phase(t):
            return clock('plateHole' + str(i), t)

        def mark(a, duration, *turns):
            clock.times.update(phase(a + duration*t) for t in turns)

        mark(0, .18, 0, .19, .82, 1)
        mark(.18, .25, .19, .61, .64, .84, 1)
        mark(.43, .18, .30, .55, .70, .71, 1)
        mark(.61, .30, .17, .81, 1)
        mark(.91, .09, .14, .5, 1)
        add('wire', 'tri-point', phase(.18*.19), phase(1), .57, '导针')
        add('drill', 'flutes', phase(.18+.25*.19), phase(.18+.25*.84), 1.58, '空心钻工作段')
        total = meshes['plate-screw-' + str(i + 1) + '-cannulated']
        if total != 48 * (141, 281, 201, 191)[i]:
            raise ValueError('Unexpected screw topology')
        add('screw', 'cannulated', phase(.61+.30*.17), clock.end, 1.90,
            '锁定螺钉钉杆', [[29 * 48, total - (29 + 6) * 48]])
    return rules, details


def generate(repo, path):
    board = json.loads(path.read_bytes())
    fx = board['fx']
    if board['id'] != CASE or fx['dataset'] != 'UM' or not fx['window'].get('flap'):
        raise ValueError('Expected right heel storyboard')
    data = subprocess.check_output(['node', str(HERE / 'calcaneus-snapshot.mjs'),
                                    str(repo.resolve()), str(path.resolve())])
    source, neutral, devices = map(json.loads, data.splitlines())
    raw, report = baseline(source)
    pieces = {k: {m['name']: unpack(m) for m in row} for k, row in neutral['meshes'].items()}
    cuts = {k: unpack(v) for k, v in neutral['meshes'].items()}
    split = {a + '/' + b: len(intersections(cuts[a], cuts[b])) for a, b in combinations(BODIES, 2)}
    if any(split.values()):
        raise ValueError('Intersecting neutral cut surfaces')
    report['neutral'] = split
    clock = Clock(board['shots'])
    for motion in fx['motions']:
        for key in motion['keys']:
            clock.key(key[0])
    effects = fx['cuts'][0]['effects']
    clock.times.update(effects['separation'])
    clock.add(effects['healingStage'], .25, effects['fadeEnd'])
    clock.add('tug', *fx['clamps'][0]['interval'])
    clock.add('unroof', .001, .276, .54, .835, .999)
    clock.add('jack', .001, .265, .51, .753, .999)
    report['zeroArea'] = endpoint_faces(devices['devices'])
    report['probes'] = []
    for spec in devices['probes']:
        tool, body = unpack(spec), cuts[spec['target']]
        if len(intersections(tool, body)):
            raise ValueError('Tool meets ' + spec['target'] + ' at ' + spec['stage'])
        d = min(near(tool, body)[0], near(body, tool)[0]) + 1e-6
        row = {k: spec[k] for k in ('stage', 'fraction', 'name', 'target')}
        report['probes'].append({**row, **gap(restricted(tool, body, d), restricted(body, tool, d))})
    known = []

    def forbid(a, b, reason):
        known.append(dict(a=a, b=b, start=0, end=clock.end, kind='forbidden', reason=reason))

    attachments = {b['source']: b['id'] for b in fx['bones']}
    if set(attachments) != set(raw) - {'UM35', 'SKFT'} or set(attachments) != set(neutral['neighbours']):
        raise ValueError('Missing references')
    for name, item in neutral['neighbours'].items():
        placed = unpack(item)
        if not (np.array_equal(placed.vertices, raw[name].vertices)
                and np.array_equal(placed.faces, raw[name].faces)):
            raise ValueError('Recheck unchanged surface ' + name)
    for pair in BRANCHES:
        x, y = sorted(pair.split('/'))
        a, b = attachments[x], attachments[y]
        if a >= b:
            raise ValueError('Keep the neural reference pairs in lexical order')
        faces = intersections(raw[x], raw[y])
        known.append(dict(a=a, b=b, kind='baseline', required=True, start=clock('position'),
                          end=clock('position', 1), maxPairs=len(faces), trianglePairs=faces.tolist(),
                          reason=f'定位镜保留 {x}/{y} 的 {len(faces)} 对原始分叉接触，仅限原面号。'))
    for a, b in combinations(BODIES, 2):
        forbid(a, b, '跟骨四块独立运动和复位时保留断面间隙。')
    for part in BODIES:
        for actor in attachments.values():
            forbid(part, actor, '跟骨各块与邻近可见骨面、肌腱和神经应分离。')
        for effect in ('clot-body', 'periosteum-body', 'periosteum-tuber'):
            forbid(effect, part, '血肿、骨膜与断面保留间隙。')
        for tool in ('heel-osteotome', 'elevator', 'heel-forceps', 'plate-body'):
            forbid(tool, part, '骨刀、撬拨器、牵引钳和钢板应靠近目标而不穿入骨面。')
    for layer in ('skin', 'fat', 'fascia'):
        for pin in (1, 2):
            forbid('flap-pin-' + str(pin), 'flap-' + layer, '牵开针只示意支撑，不进入皮瓣。')
    for i in range(1, 5):
        for tool in ('drill', 'screw', 'wire', 'gauge', 'driver'):
            forbid('plate-body', f'plate-{tool}-{i}', '固定器械和螺钉不得穿入钢板孔壁。')
    forbid('plate-body', 'plate-temp', '临时针从中央镂空穿过，不穿入板体。')
    review = exposure(devices['layers'], clock)
    rigid, report['channels'] = fixation(fx['plate'], raw, pieces, devices['screwFaces'], clock)
    review.extend(rigid)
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

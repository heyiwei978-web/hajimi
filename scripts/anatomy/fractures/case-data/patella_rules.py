"""Compute exposure limits, original #248 contacts and patellar fixation tracks."""
import argparse
import base64
from hashlib import sha256
from itertools import combinations
import json
from pathlib import Path
import subprocess
import sys

import numpy as np
from scipy.spatial import cKDTree

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
from ankle_rules import crossings, unit
from clavicle_rules import endpoint_faces
from neck_reference import Surface, intersections, near, unpack
from pfna_rules import Clock, permitted, zone
from plateau_rules import access
from wrist_geometry import gap

CASE = 'fx-patella-tension-band'
BODIES = ('upper', 'lower')
CONTEXT = '6c9aa6b90d33a76ae8c939c53bdc65121bd8012e80d7521727a26c592ea81ebb'
OVERLAY = '22125bc97796eab9c9cfc44ef777d4bb02b634ed67158ff23c6665d8cf225d03'


def restricted(a, b, margin):
    """Keep every face within the current upper bound on the minimum distance."""
    ids = a.candidates(b.lower - margin, b.upper + margin)
    vertices, remap = np.unique(a.faces[a.indices[ids]].reshape(-1), return_inverse=True)
    return Surface(a.vertices[vertices], remap.reshape(-1, 3))


def baseline(source):
    if (source['digests']['context'], source['overlaySha256']) != (CONTEXT, OVERLAY):
        raise ValueError('Recheck #248 inputs')
    active = {k: unpack(v) for k, v in source['meshes'].items()}
    before = {k: unpack(v) for k, v in source['original'].items()}
    if any(m.degenerate for m in [*before.values(), *active.values()]):
        raise ValueError('Degenerate knee source')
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
        if a + '/' + b in ('UM2/UM13', 'UM4/UM13', 'UM4/UM14', 'UM1/UM4', 'UM4/SKKN'):
            d = min(near(ma, mb)[0], near(mb, ma)[0]) + 1e-6
            minimum[a + '/' + b] = gap(restricted(ma, mb, d), restricted(mb, ma, d))
    old = {key: row['original'] for key, row in rows.items() if row['original']}
    present = {key: row['after248'] for key, row in rows.items() if row['after248']}
    if len(rows) != 28 or old != {'UM4/UM6': 727, 'UM4/UM13': 176, 'UM4/UM14': 350} \
            or present != {'UM4/UM6': 727}:
        raise ValueError('Recheck original patellar contacts')
    record = {'digests': source['digests'], 'overlaySha256': OVERLAY, 'packages': source['packages'],
              'triangles': {k: len(v.faces) for k, v in active.items()},
              'pairs': rows, 'gaps': minimum, 'adjusted': sorted(before)}
    return active, record


def joint_finish(source, pieces, labels, spec):
    """Recheck the cortical attribute with an independent nearest-neighbour search."""
    if spec['source'] != 'UM6' or set(spec['parts']) != set(BODIES):
        raise ValueError('Expected the two posterior zones')
    tree = cKDTree(source['UM6'].vertices)
    axis = unit(spec['normal'])
    report = {}
    for body in BODIES:
        name = body + '-cortex'
        v = pieces[body][name].vertices
        normal = np.frombuffer(base64.b64decode(labels[name]['normals']), '<f4').reshape(-1, 3)
        mark = np.frombuffer(base64.b64decode(labels[name]['marked']), '<f4')
        distance = tree.query(v)[0]
        expected = ((distance <= spec['proximity']) & ((v - spec['at']) @ axis > spec['limit'])
                    & (normal @ axis > spec['facing']))
        if not expected.any() or not np.array_equal(mark, expected.astype(float)):
            raise ValueError('Check cartilage material region')
        report[name] = {'vertices': len(v), 'marked': int(expected.sum()),
                        'maxNearest': float(distance[expected].max())}
    return report


def pin_tracks(spec, raw, pieces, clock):
    """Limit contact to two individual axial paths and the original pin body."""
    if spec['source'] != 'UM4' or spec['direction'] != [0, -1, 0] or len(spec['axes']) != 2:
        raise ValueError('Expected two longitudinal channels')
    tracks, rules = [], []
    axis, radius = unit(spec['direction']), spec['radius']
    for i, lane in enumerate(spec['axes']):
        label, trim = 'pin' + str(i), 'trim' + str(i)
        clock.add(label, .18, .36, .45, .72, .725, .78, .79, .8, .95)
        clock.add(trim, .13, .18, .235, .26, .4, .43, .55, .565, .715, .89, .90)
        needle = 'patella-pin-' + str(i + 1)
        origin = np.asarray(lane['entry'])
        cortex = crossings(raw['UM4'], origin, axis)
        if len(cortex) != 2 or abs(cortex[0]) > 1e-5 or \
                np.linalg.norm(origin + axis * cortex[1] - lane['exit']) > 1e-5:
            raise ValueError('Check patellar entry and exit points')
        extent = float((lane['tip'] - origin) @ axis)
        if extent <= cortex[1]:
            raise ValueError('Pin did not reach the distal surface')
        row = {'origin': lane['entry'], 'direction': spec['direction'], 'cortex': cortex,
               'radius': radius, 'projection': round(extent - cortex[1], 7)}
        for j, body in enumerate(BODIES):
            region, probes = {}, {}
            for tag in ('cortex', 'bed'):
                name = body + '-' + tag
                part = pieces[body][name]
                hits = crossings(part, origin, axis)
                if len(hits) != 1 or (tag == 'cortex' and abs(hits[0] - cortex[j]) > 1e-4):
                    raise ValueError('Unexpected track crossing of ' + name)
                z, = hits
                ids = zone(part, (origin, axis), [(z - 1.8, z + 1.8, radius)])
                if not ids:
                    raise ValueError('Missing local channel surface on ' + name)
                region[body + '/' + name] = ids
                probes[tag] = z
            row[body] = probes
            end = '上' if j == 0 else '下'
            rules.append(permitted(needle, body, clock(label, .18 if j == 0 else .36), clock.end,
                                   f'第{i + 1}根克氏针仅沿原定纵向通道通过髌骨{end}段皮质及断面，'
                                   '排除近端弯钩与其余针尾。', {'wire': [[0, 396]]}, region, i))
        if row['upper']['bed'] >= row['lower']['bed']:
            raise ValueError('Unexpected fragment order')
        tracks.append(row)
    return tracks, rules


def generate(repo, path):
    board = json.loads(path.read_bytes())
    fx = board['fx']
    if board['id'] != CASE or fx['dataset'] != 'UM' or not fx['window'].get('patellar'):
        raise ValueError('Expected right knee storyboard')
    data = subprocess.check_output(['node', str(HERE / 'patella-snapshot.mjs'),
                                    str(repo.resolve()), str(path.resolve())])
    source, neutral, window = map(json.loads, data.splitlines())
    raw, report = baseline(source)
    pieces = {k: {m['name']: unpack(m) for m in row} for k, row in neutral['meshes'].items()}
    if len(intersections(*(unpack(neutral['meshes'][k]) for k in BODIES))):
        raise ValueError('Upper and lower fragments meet in the neutral cut')
    clock = Clock(board['shots'])
    for motion in fx['motions']:
        for key in motion['keys']:
            clock.key(key[0])
    effects = fx['cuts'][0]['effects']
    clock.times.update(effects['separation'])
    clock.add(effects['healingStage'], .25, effects['fadeEnd'])
    clamp, = fx['clamps']
    clock.add('reduce', *clamp['interval'][:3])
    clock.add('pin1', *clamp['interval'][3:])
    for key in clamp['displacement']:
        clock.add('reduce', key[0])
    # The second pole on CapsuleGeometry has a sub-ulp radius once placed
    # in world space. Compare both the local and transformed flute indices.
    flutes = window['worldFlutes']
    if len(flutes) != 10:
        raise ValueError('Unexpected fluted grip topology')
    report['localFlutes'] = endpoint_faces({k: window['devices'][k] for k in flutes})
    report['zeroArea'] = endpoint_faces({**window['devices'], **flutes})
    report['jaws'] = {}
    for name, spec in window['tips'].items():
        anchor = spec['anchor']
        cortex = pieces[anchor][anchor + '-cortex']
        tip = unpack(spec)
        if len(intersections(tip, cortex)):
            raise ValueError('Clamp touches cortex at ' + name)
        active = Surface(tip.vertices, tip.faces[tip.indices])
        report['jaws'][name] = {'anchor': anchor, **gap(active, cortex)}
    known = []

    def forbid(a, b, reason):
        known.append(dict(a=a, b=b, start=0, end=clock.end, kind='forbidden', reason=reason))

    attachments = {bone['id']: bone['source'] for bone in fx['bones']}
    if set(attachments.values()) != {'UM1', 'UM2', 'UM3', 'UM13', 'UM14'}:
        raise ValueError('Recheck active surfaces and joint reference')
    together = [*BODIES, *attachments]
    for a, b in combinations(together, 2):
        forbid(a, b, '髌骨两段及邻近骨与肌腱、韧带的可见表面应无新增交叉。')
    for name in together:
        forbid('clot-upper', name, '血肿应留在断端之间。')
        for side in BODIES:
            forbid('periosteum-' + side, name, '翻卷骨膜不应穿入骨面及腱、韧带。')
        forbid(clamp['id'], name, '复位钳沿两极夹拢，钳尖和钳体保留微小间隙。')
    forbid('window-scalpel', 'window-forceps', '刀片与镊臂应分离。')
    forbid('window-spatula-left', 'window-spatula-right', '分离器各在同侧。')
    forbid('window-stitch-0-fascia', 'window-fat', '深层线尾不得穿入脂肪。')

    review = access(fx['window'], window['strips'], clock)
    for entry in review:
        entry['reason'] = entry['reason'].replace('近端切口', '膝前切口').replace('肌束', '髌前纤维层')
    report['jointFinish'] = joint_finish(raw, pieces, neutral['art'], fx['exam']['art'])
    if window['pinFaces'] != [5112, 5112]:
        raise ValueError('Unexpected pin topology')
    report['tracks'], pins = pin_tracks(fx['pins'], raw, pieces, clock)
    review.extend(pins)
    clock.add('clean', .005, .245, .25, .269, .421, .443, .525, .526, .692, .696, .703, .83, .865, .883, .994)
    clock.add('check', .005, .248, .292, .505, .762, .766, .996)
    clock.add('tight', .16, .23, .38, .525, .67, .82, .88)
    for segment in ('wrap0', 'wrap1'):
        clock.add(segment, .001, .08, .16, .25, .36, .53, .65, .88, .999)
    wires = ['patella-band', 'patella-pin-1', 'patella-pin-2']
    for a, b in combinations(wires, 2):
        forbid(a, b, '两针及连续钢丝表面均应保持间隙。')
    instruments = ['patella-aspirator', 'patella-examiner', 'patella-twister']
    for i in (1, 2):
        instruments.extend(f'patella-{role}-{i}' for role in ('chuck', 'cutter', 'bender', 'offcut'))
    for tool in instruments:
        for name in [*together, *wires, clamp['id']]:
            forbid(tool, name, '探查、进针、绞紧及剪弯器械与骨面、植入物及复位钳之间不得穿插。')
    for name in [*together, clamp['id']]:
        forbid('patella-band', name, '连续钢丝绕过双针，保留钢丝与髌骨及邻近表面间隙。')
    for name in ('patella-pin-1', 'patella-pin-2'):
        for target in [*attachments, clamp['id']]:
            forbid(name, target, '双针仅经各自的髌骨通道，不得碰触其他结构或复位钳。')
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

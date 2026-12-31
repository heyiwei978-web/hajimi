"""Audit sacral seating, bilateral hip contacts and iliac crest pins against BP3D4."""
import argparse
from itertools import combinations
import json
from pathlib import Path
import subprocess
import sys

import numpy as np

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
from ankle_rules import crossings, unit
from neck_reference import Surface, intersections, key, unpack
from pfna_rules import Clock, permitted, zone
from wrist_geometry import compare, gap

CASE = 'fx-pelvis-external-fixator'
BODIES = ('leftFemur', 'leftWing', 'rami', 'rightFemur', 'rightWing', 'sacrum')


def baseline(source, neutral, duration, clearance):
    raw = {k: unpack(v) for k, v in source['meshes'].items()}
    if any(m.degenerate for m in raw.values()) or set(neutral) != set(BODIES):
        raise ValueError('Check BP3D4 surfaces or active bodies')
    counts = {k: {'faces': len(m.faces), 'zeroArea': m.degenerate} for k, m in raw.items()}
    cut = {k: unpack(neutral[k]) for k in BODIES}
    for actor, name in [('leftWing', 'FMA16587'), ('leftFemur', 'FMA24475'), ('rightFemur', 'FMA24474')]:
        actual, ref = cut[actor], raw[name]
        if not np.array_equal(actual.vertices[actual.faces], ref.vertices[ref.faces]):
            raise ValueError('Unexpected changes on ' + name)
    rows = compare(raw)
    split = {a + '/' + b: len(intersections(cut[a], cut[b])) for a, b in combinations(cut, 2)}
    if len(rows) != 10 or sum(r['count'] for r in rows) != 219 or sum(split.values()) != 102:
        raise ValueError('Unexpected initial BP3D4 or neutral cut intersections')

    # Recompute the one-sided display adjustment independently. Preserve every
    # index, both other coordinates and the entire contralateral surface.
    sacrum = raw['FMA16202']
    if clearance != [12, 38, 1.8] or len(intersections(raw['FMA16586'], sacrum)) != 117:
        raise ValueError('Unexpected sacroiliac reference or seating')
    v = sacrum.vertices.copy()
    t = np.clip((-v[:, 0]-12)/26, 0, 1)
    v[:, 0] = (v[:, 0]+1.8*t*t*(3-2*t)).astype(np.float32)
    actual = cut['sacrum']
    if not np.array_equal(v, actual.vertices) or not np.array_equal(sacrum.faces, actual.faces):
        raise ValueError('Unverified changes to sacrum')
    if len(intersections(raw['FMA16586'], actual)) or len(intersections(raw['FMA16587'], actual)):
        raise ValueError('The seated sacrum still crosses the source wings')
    seating = {'source': 'FMA16202', 'sourcePairsRight': 117, 'displayClearance': clearance,
               'originalVertexCount': len(v), 'fixed': int((t == 0).sum()), 'transition': int(((t > 0) & (t < 1)).sum()),
               'shiftedWithoutScaling': int((t == 1).sum()),
               'rightGap': gap(raw['FMA16586'], actual), 'leftGap': gap(raw['FMA16587'], actual)}
    rules, mapping = [], {}
    for side, femur, wing, count in [('left', 'FMA24475', 'FMA16587', 54), ('right', 'FMA24474', 'FMA16586', 48)]:
        f, w = side + 'Femur', side + 'Wing'
        expected = intersections(raw[femur], raw[wing]).tolist()
        actual = intersections(cut[f], cut[w]).tolist()
        if len(expected) != count or len(actual) != count:
            raise ValueError('Unexpected hip source pairs')
        # Cutting may reorder triangles. Match by all three complete XYZ triples.
        lookup = {key(raw[wing], j): j for i, j in expected}
        entries = [[i, lookup.get(key(cut[w], j)), i, j] for i, j in actual]
        if any(item[1] is None for item in entries) or sorted(r[:2] for r in entries) != expected:
            raise ValueError('New contact outside original BP3D4 hip surfaces')
        mapping[side] = {'columns': [femur, wing, f, w], 'pairs': entries}
        rules.append(dict(a=f, b=w, start=0, end=duration, kind='baseline', required=True, maxPairs=count,
                          trianglePairs=actual, reason='BP3D4 同侧股骨头与髋臼原有相交，限相对姿态不变的对应面。'))
    report = {'bodySha256': source['sourceDigests']['body'], 'counts': counts, 'pairs': rows,
              'neutralPairs': split, 'sacrum': seating, 'mapping': mapping}
    return raw, rules, report


def entrance_surface(mesh, p, direction):
    """Clip triangles against an outer 128-gon enclosing the full moving pin.

    All parts of every clipped face that the moving tip can reach must be
    on the single intended entry patch. The returned list uses cut face IDs.
    """
    u = unit(np.cross(direction, np.eye(3)[np.argmin(abs(direction))]))
    tri = ((mesh.vertices-p) @ np.stack((u, np.cross(direction, u), direction), axis=1))[mesh.faces]
    theta = np.arange(128)*(2*np.pi/128)
    normals = np.stack((np.cos(theta), np.sin(theta)), axis=1)
    d = 2.351
    lo, hi = tri.min(1), tri.max(1)
    mask = (lo[:, :2] <= d).all(1) & (hi[:, :2] >= -d).all(1)
    faces, z, beyond = [], [], []
    for i in np.flatnonzero(mask):
        polygon = tri[i]
        for n in normals:
            delta = polygon[:, :2] @ n-d
            if np.max(delta) <= 0:
                continue
            if np.min(delta) > 0:
                polygon = None
                break
            out = []
            for j, point in enumerate(polygon):
                if (delta[j] > 0) != (delta[j-1] > 0):
                    out.append(point+(polygon[j-1]-point)*(delta[j]/(delta[j]-delta[j-1])))
                if delta[j] <= 0:
                    out.append(point)
            polygon = np.asarray(out)
        if polygon is None:
            continue
        if polygon[:, 2].min() > 42:
            beyond.append(polygon[:, 2].min())
            continue
        if np.abs(polygon[:, 2]).max() > 1.5:
            raise ValueError('Additional surface inside the pin sweep')
        z.extend(polygon[:, 2])
        faces.append(int(i))
    if not faces or not beyond:
        raise ValueError('Cannot locate entrance or opposing cortex')
    return {'faces': faces, 'axialBounds': [float(min(z)), float(max(z))],
            'oppositeAxialReserve': float(min(beyond)-42)}


def fixation(raw, pieces, device, clock):
    rules, pins = [], []
    if len(device['tracks']) != 4:
        raise ValueError('Expected four independent pin tracks')
    for i, spec in enumerate(device['tracks']):
        p, axis = np.array(spec['entry']), unit(spec['direction'])
        wing, side = ('rightWing', 'FMA16586') if i < 2 else ('leftWing', 'FMA16587')
        bone = 'rightWing-cortex' if i < 2 else side
        actor = 'pelvic-pin-' + str(i+1)
        item = device['components'][actor+'/'+actor+'-threaded']
        if item['axisIndex'] != i or spec['source'] != side or spec['depth'] != 42 or spec['radius'] != 2.35:
            raise ValueError('Unexpected pin metadata')
        pin = unpack(item)
        xyz = pin.vertices[pin.faces]
        if (pin.degenerate or len(pin.faces) != 10980 or np.max(xyz[:390, :, 2]) > -44.449
                or np.max(xyz[:, :, 2]) != 0 or np.linalg.norm(xyz[390:, :, :2], axis=2).max() > 2.35001):
            raise ValueError('Check the working part of the pin')
        surface = pieces[wing][bone]
        center = crossings(raw[side], p, axis)
        entry = entrance_surface(surface, p, axis)
        if abs(center[0]) > .00001 or center[1] <= 42:
            raise ValueError('Check the iliac crest axis')
        region = zone(surface, (p, axis), [(-1.5, 1.5, 2.351)])
        if not region or sorted(start+j for start, count in region for j in range(count)) != entry['faces']:
            raise ValueError('Projected and clipped entry masks disagree')
        stage = 'pelvicPin' + str(i)
        clock.add(stage, .18, .264, .696, .78, .835)
        pins.append({'actor': actor, 'target': wing+'/'+bone, **spec, 'centerLine': center, **entry})
        rules.append(permitted(actor, wing, clock(stage, .18), clock.end,
                               '仅限第' + str(i+1) + '枚髂嵴针的工作段与对应入口。轴尾、夹头和其他皮质不得触及。',
                               {'threaded': [[390, 10590]]}, {wing+'/'+bone: region}, i))
    return rules, pins


def generate(repo, path):
    board = json.loads(path.read_bytes())
    fx = board['fx']
    if board['id'] != CASE or fx['dataset'] != 'BP3D4' or not fx['skeletal']:
        raise ValueError('Expected the BP3D4 pelvic storyboard')
    data = subprocess.check_output(['node', str(HERE / 'pelvis-snapshot.mjs'),
                                    str(repo.resolve()), str(path.resolve())])
    source, neutral, device = map(json.loads, data.splitlines())
    pieces = {k: {m['name']: unpack(m) for m in row} for k, row in neutral['meshes'].items()}
    clock = Clock([dict(s, key=s['stage']+str(s.get('index', ''))) for s in board['shots']])
    raw, known, report = baseline(source, neutral['meshes'], clock.end, fx['pelvis']['clearance'])
    for motion in fx['motions']:
        for k in motion['keys']:
            clock.key(k[0])
    effects = fx['cuts'][0]['effects']
    clock.times.update(effects['separation'])
    clock.add(effects['healingStage'], .25, effects['fadeEnd'])
    clock.add('draw', .19, .83)
    clock.add('closeRing', .15, .86)
    clock.add('alignRing', .43, .92)
    clock.add('pelvicBar1', .55, .58, .95)
    review, report['pins'] = fixation(raw, pieces, device, clock)

    def forbid(a, b, reason):
        known.append(dict(a=a, b=b, start=0, end=clock.end, kind='forbidden', reason=reason))

    for a, b in combinations(BODIES, 2):
        if (a, b) not in [('leftFemur', 'leftWing'), ('rightFemur', 'rightWing')]:
            forbid(a, b, '右耻骨支断端及相邻骨面应保持分离，双侧骶髂面不保留交叉。')
    for a in BODIES:
        for actor in ('binder', 'clot-rightWing', 'periosteum-rami', 'periosteum-rightWing'):
            forbid(actor, a, '骨盆带、血肿和骨膜不应进入骨面。')
    for i in range(4):
        clock.add('pelvicBar0', .214*i, .214*i+.35)
        clock.add('pelvicLock'+str(i), .28, .55, .82)
        pin, chuck, clamp, lid, bolt = ['pelvic-'+part+'-'+str(i+1)
                                        for part in ('pin', 'chuck', 'clamp', 'lid', 'bolt')]
        for a, b in [(pin, chuck), (pin, clamp), (pin, 'pelvic-bar'), (clamp, lid),
                     (clamp, 'pelvic-bar'), (lid, 'pelvic-bar'), (bolt, lid),
                     (bolt, clamp), (bolt, 'pelvic-wrench')]:
            forbid(a, b, '夹头、针、杆、夹座、夹盖、锁栓与扳手按模型留有装配间隙。')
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

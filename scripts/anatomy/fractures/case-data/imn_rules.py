"""Generate IMN contact masks from the neutral surfaces and curved teaching path."""
import argparse
from itertools import combinations
import json
from pathlib import Path
import subprocess
import sys

import numpy as np
from scipy.spatial import cKDTree
from trimesh.triangles import closest_point

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
from neck_reference import match, unpack, intersections
from neck_rules import ranges
from pfna_rules import CAP_FIRST, CAP_END, Clock, cap_proof, permitted, window_policy, zone

CASE = 'fx-femoral-shaft-imn'
BODIES = ('head', 'shaft')


def unit(vector):
    return np.asarray(vector, dtype=float) / np.linalg.norm(vector)


def curved_zone(mesh, path, radius):
    """Test distance to local path stations, allowing half a sampling step."""
    tri = mesh.vertices[mesh.faces]
    centers = tri.mean(1)
    r = radius + .5 * np.linalg.norm(np.diff(path, axis=0), axis=1).max()
    reach = r + np.linalg.norm(tri - centers[:, None, :], axis=2).max(1)
    nearby = cKDTree(path).query_ball_point(centers, reach)
    ids = np.repeat(np.arange(len(tri)), [len(x) for x in nearby])
    points = path[np.concatenate([x for x in nearby if x])]
    nearest = closest_point(tri[ids], points)
    return ranges(np.unique(ids[np.linalg.norm(nearest - points, axis=1) <= r]))


def clamp_policy(spec, pieces, clock):
    if spec['id'] != 'assist-clamp' or spec['anchor'] != 'shaft' or spec['stage'] != 'reduce':
        raise ValueError('Unrecognised moving clamp')
    clock.add('reduce', *spec['interval'])
    # Two distal profile segments on each jaw, in each of 24 azimuth sectors.
    tip = [[12 * j, 4] for j in range(24)]
    axis = np.array(spec['center']), unit(spec['across'])
    width = spec['halfWidth']
    bands = [(s * width - 2, s * width + 2, .9) for s in (-1, 1)]
    ids = zone(pieces['shaft']['shaft-cortex'], axis, bands)
    if not ids:
        raise ValueError('Clamp misses shaft')
    return permitted(spec['id'], 'shaft', clock('reduce', .60), clock('reduce', .88),
                     '辅助钳两侧尖部只在夹持时接触远段皮质，按钳心与半宽限制两侧接触带。',
                     {'tip-L': tip, 'tip-R': tip}, {'shaft/shaft-cortex': ids})


def mark_times(clock):
    for name, turns in {
        'open': (.20, .58, .78), 'guide': (.18, .5, .82),
        'reamSmall': (.20, .63, .84), 'reamLarge': (.20, .63, .84),
        'nail': (.13, .25, .41, .765, .79, .83, .91, .98),
        'proximalWire': (.1, .54), 'proximalLock': (.89,),
        'distalWire': (.38,), 'cap': (.21, .78, .80),
    }.items():
        clock.add(name, *turns)
    for t in (.14, .80, .81):
        clock.add('proximalWire', .10 + .44 * t)
        clock.add('distalWire', .38 + .62 * t)
    for t in (.21, .61, .63, .84):
        clock.add('proximalWire', .54 + .46 * t)
        clock.add('distalDrill', t)
    for t in (.18, .74, .85):
        clock.add('proximalLock', .89 * t)
        clock.add('distalLock', t)
    for start in (.46, .53, .60, .67, .74):
        clock.add('nail', *(start + f for f in (0, .006, .012, .021)))


def main_path(fx, pieces, implant, clock):
    path = np.asarray(implant['line'])
    stations = np.arange(len(path)) * implant['spacing']
    middle = stations[np.linalg.norm(path - fx['cuts'][0]['at'], axis=1).argmin()]
    entry = path[stations <= 12]
    fracture = path[np.abs(stations - middle) <= 16]
    rules = []
    def add(actor, member, target, start, end, reason, radius, bed_radius=None):
        zone_ids = {}
        if target == 'head':
            zone_ids['head/head-cortex'] = curved_zone(pieces['head']['head-cortex'], entry, radius)
        if bed_radius:
            key = target + '-bed'
            zone_ids[target + '/' + key] = curved_zone(pieces[target][key], fracture, bed_radius)
        rules.append(permitted('imn-' + actor, target, start, end, reason, {member: 'all'}, zone_ids,
                               0 if actor == 'nail' else None))

    add('opener', 'cut', 'head', clock('open', .20), clock('open', .78),
        '开口器仅允许工作面接触近端入口皮质。', 6.6)
    for side, part in [('head', '近端入口及近侧断面'), ('shaft', '远侧断面')]:
        add('guide', 'wire', side, clock('guide', .18), clock('nail', .98),
            '髓腔导针沿弯曲路径经过' + part + '，排除夹头。', 1.05, 1.05)
        for label, stage, actor, radius in [('小径', 'reamSmall', 'ream-small', 4.10),
                                            ('大径', 'reamLarge', 'ream-large', 4.90)]:
            add(actor, 'cut', side, clock(stage, .20), clock(stage, .84),
                label + '扩髓工作段经' + part + '，不含驱动部。', radius, radius)
        add('nail', 'fenestrated', side, clock('nail', .13), clock.end,
            '随前弓弯曲的主钉经过' + part + '，排除干侧外皮质。', 5.8, 4.5)
    spec = fx['nail']
    ids = zone(pieces['head']['head-cortex'], (path[0], unit(spec['axis'])), [(0, 7.36, 1.98)])
    if not ids:
        raise ValueError('Missing cap corridor')
    rules.append(permitted('imn-cap', 'head', clock('cap', .21), clock.end,
                           '尾帽内芯位于主钉纵孔内。模型保留未挖孔入口面，仅限半径不超过 1.98 的第 9 至 76 圈内芯表面，排除外肩和驱动器。',
                           {'threaded': [[CAP_FIRST, CAP_END - CAP_FIRST]]}, {'head/head-cortex': ids}, 0))
    return rules


def locks(spec, pieces, implant, clock):
    rules = []
    for unit_id, axis_id, body, label in [('proximal', 1, 'head', '近端'), ('distal', 2, 'shaft', '远端')]:
        near = axis_id == 1
        lane, profile = spec[unit_id], implant['locks'][unit_id]
        axis = np.array(profile['center']), unit(lane['axis'])
        def add(name, member, start, end, note, radius, faces='all'):
            limits = [(x - 3, x + 3, radius) for x in (lane['entry'], lane['end'])]
            key = body + '-cortex'
            ids = zone(pieces[body][key], axis, limits)
            if not ids:
                raise ValueError('No corresponding side channel')
            rules.append(permitted('imn-' + unit_id + '-' + name, body, start, end, label + note,
                                   {member: faces}, {body + '/' + key: ids}, axis_id))

        wire = clock('proximalWire', .1 + .44 * .09) if near else clock('distalWire', .38 + .62 * .09)
        drill = lambda t: clock('proximalWire', .54 + .46 * t) if near else clock('distalDrill', t)
        lock = lambda t: clock('proximalLock', .89 * t) if near else clock('distalLock', t)
        add('wire', 'tri-point', wire, lock(.93), '导针仅穿过锁定通道两侧皮质，排除夹头。', .62)
        add('drill', 'flutes', drill(.17), drill(.89), '空心钻工作段通过锁定通道两侧皮质。', 1.82)
        # Ring 6 begins below the shoulder. Last five rings include the socket.
        add('lock', 'threaded', lock(.17), clock.end, '锁定钉螺纹和颈部通过锁孔，排除钉帽和驱动槽。',
            2.43, [[72 * 6, profile['count'] - 72 * 11]])
    return rules


def generate(repo, path):
    board = json.loads(path.read_bytes())
    if board['id'] != CASE:
        raise ValueError('Wrong case')
    data = subprocess.check_output(['node', str(HERE / 'imn-snapshot.mjs'),
                                    str(repo.resolve()), str(path.resolve())])
    source, neutral, window, implant = map(json.loads, data.splitlines())
    original = {k: unpack(v) for k, v in source['meshes'].items()}
    posed = {k: unpack(v) for k, v in neutral['meshes'].items()}
    pieces = {name: {m['name']: unpack(m) for m in neutral['meshes'][name]} for name in BODIES}
    adjacent = {a + '/' + b: len(intersections(original[a], original[b]))
                for a, b in combinations(('UM1', 'UM2', 'UM3', 'UM4'), 2)}
    if any(adjacent.values()):
        raise ValueError('Unexpected neutral distal contact')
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
    for name in BODIES:
        forbid('periosteum-' + name, 'clot-shaft', '血肿不应穿过翻卷骨膜。')
        forbid('periosteum-' + name, name, '翻卷骨膜应位于骨外。')
        forbid('imn-driver', name, '打入器不得穿过骨面。')
        forbid('imn-cap-driver', name, '尾帽驱动器不得进入骨面。')
    for side in ('distal-0', 'distal-1', 'distal-2'):
        forbid('shaft', side, '随远段联动的邻骨应与股骨表面分离。')
        forbid('imn-nail', side, '主钉不得穿入膝部邻骨。')
    for part in ['guide', 'proximal-wire', 'proximal-drill', 'proximal-lock',
                 'distal-wire', 'distal-drill', 'distal-lock', 'cap']:
        forbid('imn-nail', 'imn-' + part, '按真实纵孔和两条横孔检查，禁止穿过孔壁。')
    forbid('imn-driver', 'imn-hammer', '冲击垫和锤头应留有装配间隙。')
    forbid('assist-clamp', 'head', '钳尖和钳体均须避开近侧骨段。')
    for layer in ['skin', 'fat', 'fascia', 'muscle', 'periosteum']:
        forbid('pelvis', 'window-' + layer, '近端放大术野边缘不得与骨盆相交。')
    for tool in ['scalpel', 'spatula-left', 'spatula-right', 'forceps',
                 'hook-left', 'hook-right', 'holder']:
        forbid('pelvis', 'window-' + tool, '术野器械整个进退路径和工作段均须避开骨盆。')
    review = window_policy(fx['window'], window['strips'], clock)
    mark_times(clock)
    review.append(clamp_policy(fx['clamps'][0], pieces, clock))
    review += main_path(fx, pieces, implant, clock)
    review += locks(fx['nail'], pieces, implant, clock)
    info = {'times': sorted(clock.times), 'source': source['source']}
    return {'known': {**info, 'rules': known}, 'review': {**info, 'rules': review},
            'map': {'references': mapping, 'tailCap': cap_proof(implant), 'distal': adjacent,
                    'locks': implant['locks'], 'deformation': implant['deformation']}}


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

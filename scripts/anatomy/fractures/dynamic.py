"""Read an fx-mesh-v1 NDJSON stream and check cross-object surface contacts."""
import argparse
import base64
from collections import Counter, defaultdict
from hashlib import sha256
from importlib.metadata import version
from itertools import combinations
import json
import math
from pathlib import Path
import platform
import sys
import time

import numpy as np

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
from mesh_contact import Surface, intersections

TISSUES = frozenset(('tissue', 'skin', 'fat', 'fascia', 'muscle', 'capsule', 'cartilage',
                     'tendon', 'ligament', 'nerve', 'vessel', 'periosteum', 'hematoma',
                     'artery', 'vein', 'vascular', 'fluid'))
ROLES = TISSUES | {'instrument', 'bone', 'fragment', 'implant', 'suture', 'other'}
CORE = ('tissue-tissue', 'fragment-instrument', 'implant-bone')
IDENTITY = np.eye(4)


def category(a, b):
    if 'implant' in (a, b) and {a, b}.intersection(('fragment', 'bone')):
        return 'implant-bone'
    return '-'.join(sorted('tissue' if role in TISSUES else role for role in (a, b)))


def unique_keys(pairs):
    obj = {}
    for key, value in pairs:
        if key in obj:
            raise ValueError(f'Duplicate JSON key {key!r}')
        obj[key] = value
    return obj


def require_keys(value, required, optional=()):
    if not isinstance(value, dict):
        raise ValueError('Object expected')
    missing = set(required) - set(value)
    unexpected = set(value) - set(required) - set(optional)
    if missing or unexpected:
        raise ValueError(f'Fields missing {sorted(missing)}, unknown {sorted(unexpected)}')


def number(x, name):
    if type(x) not in (int, float) or not math.isfinite(x):
        raise ValueError(f'{name} requires a finite number')
    return float(x)


def decode_array(value, integer=False):
    if isinstance(value, dict):
        key = 'u32' if integer else 'f32'
        require_keys(value, (key,))
        data = base64.b64decode(value[key], validate=True)
        v = np.frombuffer(data, dtype='<u4' if integer else '<f4')
    else:
        v = np.asarray(value)
    kinds = 'ui' if integer else 'uif'
    if (v.ndim not in (1, 2) or (v.ndim == 2 and v.shape[1] != 3)
            or not v.size or v.size % 3 or v.dtype.kind not in kinds or not np.isfinite(v).all()):
        raise ValueError('Invalid triangle index array' if integer else 'Invalid vertex positions')
    # GPU position attributes are Float32, evaluated with JS Float64 matrices.
    v = np.ascontiguousarray(v.reshape(-1, 3), dtype=np.int64 if integer else np.float32)
    if not np.isfinite(v).all():
        raise ValueError('Float32 position out of range')
    return v if integer else v.astype(np.float64)


def prototypes(header):
    result = {}
    for key, record in header['meshes'].items():
        require_keys(record, ('positions',), ('indices',))
        x = decode_array(record['positions'])
        if record.get('indices') is not None:
            f = decode_array(record['indices'], integer=True)
        else:
            f = np.arange(len(x), dtype=np.int64).reshape(-1, 3)
        if f.min() < 0 or f.max() >= len(x):
            raise ValueError('Out-of-range indices in ' + key)
        result[key] = (x, f)
    objects = header['objects']
    if not result or len(objects) < 2:
        raise ValueError('At least two objects are required')
    for key, obj in objects.items():
        require_keys(obj, ('mesh', 'role'), ('label', 'partOf', 'axisIndex'))
        if not key or obj['mesh'] not in result or obj['role'] not in ROLES:
            raise ValueError('Unknown mesh or role on ' + key)
        if 'partOf' in obj and (not isinstance(obj['partOf'], str) or not obj['partOf'].strip()):
            raise ValueError('Invalid assembly ID on ' + key)
        if 'axisIndex' in obj and (type(obj['axisIndex']) is not int or obj['axisIndex'] < 0):
            raise ValueError('Invalid axisIndex on ' + key)
    return result


def assignments(objects, meshes):
    """An explicitly named assembly has one permanent face range per component."""
    assemblies = {}
    for name, obj in objects.items():
        key = obj.get('partOf', name)
        group = assemblies.setdefault(key, {'role': obj['role'], 'members': {}, 'triangles': 0})
        other = group['role']
        if obj['role'] != other:
            kinds = {obj['role'], other}
            if 'fragment' in kinds and kinds <= {'bone', 'fragment', 'cartilage'}:
                group['role'] = 'fragment'
            elif kinds <= {'bone', 'cartilage'}:
                group['role'] = 'bone'
            elif kinds <= TISSUES:
                group['role'] = 'tissue'
            else:
                raise ValueError('Mixed roles in assembly ' + key)
        if 'axisIndex' in obj:
            if group.setdefault('axisIndex', obj['axisIndex']) != obj['axisIndex']:
                raise ValueError('More than one axis in assembly ' + key)
        size = len(meshes[obj['mesh']][1])
        group['members'][name] = {'start': group['triangles'], 'count': size}
        group['triangles'] += size
    return assemblies


def collect(assembly, transformed, poses, previous):
    names = [name for name in assembly['members'] if name in poses]
    if not names:
        return None
    ids = tuple(transformed[name][2] for name in names)
    if previous is not None and previous[0] == ids:
        return previous
    if len(assembly['members']) == 1:
        return ids, transformed[names[0]][3]
    vertices, faces, numbers = [], [], []
    offset = 0
    for name in names:
        s = transformed[name][3]
        count = assembly['members'][name]
        local_ids = np.arange(len(s.faces)) if s.face_ids is None else s.face_ids
        vertices.append(s.vertices)
        faces.append(s.faces + offset)
        numbers.append(local_ids + count['start'])
        offset += len(s.vertices)
    return ids, Surface(np.vstack(vertices), np.vstack(faces), np.concatenate(numbers))


def rules_for(header, objects):
    rules = defaultdict(list)
    for i, rule in enumerate(header.get('rules', [])):
        require_keys(rule, ('a', 'b', 'kind', 'start', 'end', 'reason'),
                     ('required', 'maxPairs', 'trianglePairs', 'regionsA', 'regionsB', 'axisIndex'))
        a, b, kind = rule['a'], rule['b'], rule['kind']
        if a == b or a not in objects or b not in objects:
            raise ValueError(f'Rule {i} must identify two different objects')
        if (kind not in ('expected', 'baseline', 'forbidden')
                or not isinstance(rule['reason'], str) or not rule['reason'].strip()):
            raise ValueError(f'Rule {i} needs a contact kind and a reason')
        if type(rule.get('required', False)) is not bool:
            raise ValueError(f'Rule {i} required must be Boolean')
        if 'maxPairs' in rule and (type(rule['maxPairs']) is not int or rule['maxPairs'] < 0):
            raise ValueError(f'Rule {i} maxPairs must be a non-negative integer')
        if kind == 'forbidden' and any(k in rule for k in ('maxPairs', 'trianglePairs', 'required',
                                                            'regionsA', 'regionsB', 'axisIndex')):
            raise ValueError('Forbidden rules cannot authorize contacts')
        start, end = number(rule['start'], 'start'), number(rule['end'], 'end')
        key = tuple(sorted((a, b)))
        if start < 0 or end < start or any(start <= r['end'] and end >= r['start'] for r in rules[key]):
            raise ValueError(f'Invalid or overlapping rule windows for {key}')
        if kind == 'baseline' and 'trianglePairs' not in rule:
            raise ValueError(f'Rule {i} baseline requires independent reference triangle IDs')
        allowed = None
        if 'trianglePairs' in rule:
            limits = [objects[obj]['triangles'] for obj in (a, b)]
            allowed = set()
            for pair in rule['trianglePairs']:
                if len(pair) != 2 or not all(type(k) is int and 0 <= k < m for k, m in zip(pair, limits)):
                    raise ValueError(f'Invalid reference triangle IDs for {key}')
                allowed.add(tuple(pair if a < b else pair[::-1]))
        if 'axisIndex' in rule:
            axes = [objects[o]['axisIndex'] for o in (a, b) if 'axisIndex' in objects[o]]
            if type(rule['axisIndex']) is not int or not axes or any(j != rule['axisIndex'] for j in axes):
                raise ValueError(f'Wrong channel for {key}')
        regions = {}
        for field, name in [('regionsA', a), ('regionsB', b)]:
            if field not in rule:
                continue
            if not isinstance(rule[field], dict) or not rule[field]:
                raise ValueError('Expected nonempty component mapping')
            permit = np.zeros(objects[name]['triangles'], dtype=bool)
            for member, ranges in rule[field].items():
                part = objects[name]['members'].get(member)
                if not part:
                    raise ValueError(f'Unknown member {member!r} of {name!r}')
                base, count = part['start'], part['count']
                if ranges == 'all':
                    permit[base:base+count] = True
                    continue
                if not isinstance(ranges, list) or not ranges:
                    raise ValueError('At least one local [start, count] face interval is required')
                for first, size in ranges:
                    if (type(first) is not int or type(size) is not int or first < 0
                            or size < 1 or first + size > count):
                        raise ValueError(f'Invalid face range for {member}')
                    permit[base+first:base+first+size] = True
            regions[key.index(name)] = permit
        rules[key].append(dict(rule, index=i, allowed=allowed, regions=regions))
    return rules


def classification(rows, t, windows):
    """A rule cannot excuse new faces on a retained pair or hits outside its interval."""
    active = next((r for r in windows if r['start'] <= t <= r['end']), None)
    if active is None:
        if windows:
            yield 'abnormal', rows, None, 'Contact outside its declared time window'
        else:
            yield 'unclassified', rows, None, 'No pair-specific contact rule'
        return
    if active['kind'] == 'forbidden':
        yield 'abnormal', rows, active, active['reason']
        return
    if len(rows) > active.get('maxPairs', len(rows)):
        yield 'abnormal', rows, active, 'Exceeded declared maxPairs'
        return
    if active['regions']:
        accepted = np.ones(len(rows), dtype=bool)
        for column, mask in active['regions'].items():
            accepted &= mask[rows[:, column]]
        if not accepted.all():
            yield 'abnormal', rows[~accepted], active, 'Contact outside declared component or surface region'
        rows = rows[accepted]
    if active['allowed'] is not None:
        accepted = np.fromiter((tuple(pair) in active['allowed'] for pair in rows), bool, len(rows))
        if not accepted.all():
            yield 'abnormal', rows[~accepted], active, 'Triangle IDs outside the reference set'
        rows = rows[accepted]
    if len(rows):
        yield active['kind'], rows, active, active['reason']


def posed(record, source, prior, serial):
    positions, faces = source
    span = None
    if isinstance(record, dict):
        require_keys(record, ('matrix',), ('positions', 'faceRange'))
        if 'faceRange' in record:
            first, count = record['faceRange']
            if (type(first) is not int or type(count) is not int or first < 0 or count < 1
                    or first + count > len(faces)):
                raise ValueError('Invalid faceRange')
            span = (first, count)
            faces = faces[first:first + count]
        if 'positions' in record:
            if isinstance(record['positions'], dict) and record['positions'] == {'reuse': True}:
                if prior is None:
                    raise ValueError('No previous deformation to reuse')
                deformed = prior[1]
            else:
                deformed = decode_array(record['positions'])
            if deformed.shape != positions.shape:
                raise ValueError('Deformed positions do not match the original topology')
            positions = deformed
        record = record['matrix']
    m = np.asarray(record)
    if m.shape != (16,) or m.dtype.kind not in 'iuf' or not np.isfinite(m).all():
        raise ValueError('16 finite matrixWorld.elements expected')
    m = m.astype(np.float64).reshape(4, 4).T
    if not np.array_equal(m[3], IDENTITY[3]) or np.linalg.det(m[:3, :3]) == 0:
        raise ValueError('Non-affine or singular matrix')
    if (prior is not None and span == prior[4] and np.array_equal(m, prior[0])
            and (positions is prior[1] or np.array_equal(positions, prior[1]))):
        return prior
    world = positions if np.array_equal(m, IDENTITY) else positions @ m[:3, :3].T + m[:3, 3]
    mapping = None if span is None else np.arange(span[0], sum(span))
    return m, positions, serial, Surface(world, faces, mapping), span


def audit(stream, all_faces=False):
    start = time.perf_counter()
    digest = sha256()
    def lines():
        for i, raw in enumerate(stream, 1):
            digest.update(raw)
            try:
                yield json.loads(raw.decode('utf-8-sig' if i == 1 else 'utf-8'),
                                 object_pairs_hook=unique_keys)
            except (UnicodeError, ValueError) as exc:
                raise ValueError(f'Invalid NDJSON line {i}: {exc}') from exc
    data = lines()
    header = next(data, None)
    require_keys(header, ('format', 'objects', 'meshes'),
                 ('rules', 'duration', 'hz', 'animation', 'shots', 'sourceRevision', 'metadata'))
    if header['format'] != 'fx-mesh-v1':
        raise ValueError('Expected fx-mesh-v1')
    objects = header['objects']
    meshes = prototypes(header)
    assemblies = assignments(objects, meshes)
    rules = rules_for(header, assemblies)
    aggregates = {}
    stats, cached, transformed = Counter(), {}, {}
    samples, category_samples, category_hits, status = Counter(), Counter(), Counter(), Counter()
    declared = Counter()
    required = {i for i, r in enumerate(header.get('rules', [])) if r.get('required')}
    touched, missing, events, sets = set(), [], [], {}
    seen = defaultdict(int)
    maximum_degenerate = Counter()
    previous = first = None
    maximum_step = 0.0
    n = serial = 0
    for n, frame in enumerate(data, 1):
        require_keys(frame, ('t', 'shot', 'poses'))
        t, shot, poses = number(frame['t'], 't'), frame['shot'], frame['poses']
        if (type(shot) not in (int, str) or not str(shot).strip() or not isinstance(poses, dict)
                or t < 0 or (previous is not None and t <= previous)):
            raise ValueError(f'Invalid time, shot or poses in sample {n}')
        first = t if first is None else first
        maximum_step = max(maximum_step, t - previous) if previous is not None else 0
        previous = t
        seen[str(shot)] += 1
        for key, pose in poses.items():
            if key not in objects:
                raise ValueError('No object definition for ' + key)
            samples[key] += 1
            serial += 1
            try:
                instance = posed(pose, meshes[objects[key]['mesh']], transformed.get(key), serial)
            except ValueError as exc:
                raise ValueError(f'{key} at t={t}: {exc}') from exc
            transformed[key] = instance
            maximum_degenerate[key] = max(maximum_degenerate[key], instance[3].degenerate)
        active = {}
        for name, obj in assemblies.items():
            combined = collect(obj, transformed, poses, aggregates.get(name))
            if combined is not None:
                active[name] = aggregates[name] = combined
        for a, b in combinations(sorted(active), 2):
            cat = category(assemblies[a]['role'], assemblies[b]['role'])
            category_samples[cat] += 1
            u, v = active[a], active[b]
            old = cached.get((a, b))
            if old is not None and old[0] == u[0] and old[1] == v[0]:
                ids = old[2]
                stats['reusedPairSamples'] += 1
            else:
                ids = intersections(u[1], v[1], stats)
                cached[a, b] = (u[0], v[0], ids)
            if not len(ids):
                continue
            category_hits[cat] += 1
            for cls, subset, rule, reason in classification(ids, t, rules.get((a, b), ())):
                status[cls] += 1
                if rule:
                    declared[rule['index']] += 1
                    if cls in ('baseline', 'expected'):
                        touched.add(rule['index'])
                code = sha256(subset.astype('<u4', copy=False).tobytes()).hexdigest()
                if all_faces and code not in sets:
                    sets[code] = subset.tolist()
                events.append({
                    't': t, 'shot': shot, 'a': a, 'b': b, 'category': cat, 'classification': cls,
                    'trianglePairs': len(subset), 'sampleFaceIds': subset[:8].tolist(),
                    'facePairsSha256': code, 'rule': rule['index'] if rule else None, 'reason': reason,
                })
    if not n:
        raise ValueError('No poses provided')
    for i in sorted(required - touched):
        missing.append(f'Required contact did not occur under rule {i}')
    if not category_samples:
        missing.append('No two objects were simultaneously present')
    for obj in sorted(set(objects) - set(samples)):
        missing.append(f'Object never present: {obj}')
    if 'duration' in header:
        duration = number(header['duration'], 'duration')
        if duration <= 0 or first != 0 or abs(previous - duration) > 1e-6:
            missing.append('Inconsistent start or end time')
    if 'hz' in header:
        hz = number(header['hz'], 'hz')
        if hz <= 0 or maximum_step > 1 / hz + 1e-6:
            missing.append('Sampling rate below requested frequency')
    if 'shots' in header:
        count = header['shots']
        if type(count) is not int or count < 1 or set(seen) != set(map(str, range(1, count + 1))):
            missing.append('Incomplete shot coverage')
    return {
        'format': 'fx-contact-report-v1',
        'inputSha256': digest.hexdigest(),
        'fields': {k: v for k, v in header.items() if k not in ('meshes', 'objects', 'rules')},
        'environment': {'python': platform.python_version(), 'libigl': version('libigl'),
                        'numpy': np.__version__},
        'sampleCount': n, 'firstSecond': first, 'lastSecond': previous,
        'maxStepSeconds': maximum_step, 'shotSamples': dict(seen),
        'pairSamples': sum(category_samples.values()), 'reusedPairSamples': stats['reusedPairSamples'],
        'pruning': dict(stats), 'categorySamples': dict(category_samples),
        'categoryContactSamples': dict(category_hits),
        'missingCoreCategories': [k for k in CORE if not category_samples[k]],
        'assemblies': assemblies,
        'objects': {k: dict(o, samples=samples[k], maxExcludedZeroAreaFaces=maximum_degenerate[k])
                    for k, o in objects.items()},
        'prototypes': {k: {'vertices': len(v), 'triangles': len(f)} for k, (v, f) in meshes.items()},
        'rules': [{**{k: v for k, v in r.items() if k != 'trianglePairs'}, 'events': declared[i],
                   'referencePairs': len(r.get('trianglePairs', []))}
                  for i, r in enumerate(header.get('rules', []))],
        'counts': {k: status[k] for k in ('expected', 'baseline', 'unclassified', 'abnormal')},
        'coverageFailures': missing,
        'contactCheckPassed': not (missing or status['unclassified'] or status['abnormal']),
        'events': events, **({'faceSets': sets} if all_faces else {}),
        'elapsedSeconds': round(time.perf_counter() - start, 3),
        'limits': 'Only listed objects and cross-mesh triangle contacts at sampled times. '
                  'No proof for hidden omissions, intervening poses, enclosure, self-intersection, '
                  'trajectory safety, clinical accuracy, or the correctness of allowed contacts.',
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('input', nargs='?', default='-', help='NDJSON file, or - for stdin')
    parser.add_argument('--output', type=Path, help='New report path, otherwise stdout')
    parser.add_argument('--summary', type=Path, help='New compact per-shot and object-pair report')
    parser.add_argument('--all-faces', action='store_true', help='Keep every distinct face-pair set')
    args = parser.parse_args()
    if args.input == '-':
        result = audit(sys.stdin.buffer, args.all_faces)
    else:
        with Path(args.input).open('rb') as stream:
            result = audit(stream, args.all_faces)
    if args.summary:
        from summary import compact
        with args.summary.open('x', encoding='utf-8', newline='\n') as out:
            print(json.dumps(compact(result), ensure_ascii=False, allow_nan=False, indent=2), file=out)
    text = json.dumps(result, ensure_ascii=False, allow_nan=False, indent=2)
    if args.output:
        with args.output.open('x', encoding='utf-8', newline='\n') as out:
            print(text, file=out)
        print(json.dumps({k: result[k] for k in ('sampleCount', 'pairSamples', 'counts',
              'coverageFailures', 'missingCoreCategories', 'contactCheckPassed', 'elapsedSeconds')},
              ensure_ascii=False))
    else:
        print(text)
    return 0 if result['contactCheckPassed'] else 1


if __name__ == '__main__':
    try:
        raise SystemExit(main())
    except (ValueError, TypeError, OSError, KeyError) as exc:
        print(f'Contact audit input/output error: {exc}', file=sys.stderr)
        raise SystemExit(2)

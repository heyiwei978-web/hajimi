"""Match all UM42 contacts by exact source face identity and probe the access-window edges."""
import argparse
import base64
import json
from pathlib import Path
import subprocess
import sys

import igl
import numpy as np

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent))
from mesh_contact import Surface, intersections


def unpack(items):
    if not isinstance(items, list):
        items = [items]
    vv, ff, offset = [], [], 0
    for spec in items:
        x = np.frombuffer(base64.b64decode(spec['positions']), '<f4').reshape(-1, 3).astype(float)
        if spec['indices'] is not None:
            f = np.frombuffer(base64.b64decode(spec['indices']), '<u4').astype(np.int64)
        else:
            f = np.arange(len(x))
        if 'matrix' in spec:
            m = np.array(spec['matrix']).reshape(4, 4).T
            x = x @ m[:3, :3].T + m[:3, 3]
        vv.append(x)
        ff.append(f.reshape(-1, 3) + offset)
        offset += len(x)
    return Surface(np.vstack(vv), np.vstack(ff))


def key(mesh, face):
    return tuple(sorted(map(tuple, mesh.vertices[mesh.faces[face]])))


def match(original, actual, source, actor, duration):
    a, b = original['UM42'], original[source]
    x, y = actual['cartilage'], actual[actor]
    raw = intersections(a, b)
    observed = intersections(x, y)
    # A count match alone is insufficient. Resolve every contact face by its
    # three exact, unrounded vertex coordinates. Reject any ambiguity.
    def lookup(mesh, ids):
        unique = {key(mesh, i): int(i) for i in np.unique(ids)}
        if len(unique) != len(np.unique(ids)):
            raise ValueError('Ambiguous reference face coordinates')
        return unique
    x_id = lookup(a, raw[:, 0])
    y_id = lookup(b, raw[:, 1])
    evidence, accepted, unknown = [], [], []
    expected = set(map(tuple, raw.tolist()))
    for i, j in observed.tolist():
        source_pair = (x_id.get(key(x, i)), y_id.get(key(y, j)))
        if source_pair in expected:
            accepted.append([i, j])
            evidence.append([*source_pair, i, j])
        else:
            unknown.append([i, j])
    absent = sorted(expected - {tuple(v[:2]) for v in evidence})
    valid = not unknown and not absent and len(accepted) == len(raw)
    return {
        'a': 'cartilage', 'b': actor, 'source': ['UM42', source],
        'sourceCount': len(raw), 'actualCount': len(observed), 'matched': len(accepted),
        'mappingColumns': ['UM42', source, 'cartilage', actor], 'mapping': evidence,
        'unexpected': unknown, 'missing': absent, 'passed': valid,
    }, {
        'a': 'cartilage', 'b': actor, 'kind': 'baseline', 'required': True, 'start': 0, 'end': duration,
        'reason': f'UM42/{source} 既有接触，逐面精确匹配未切割原始三角形，仅保留列明的 {len(accepted)} 对面。',
        'trianglePairs': accepted, 'maxPairs': len(accepted),
    }


def near(a, b):
    d, _, q = igl.point_mesh_squared_distance(a.vertices, b.vertices, b.faces)
    i = int(d.argmin())
    return float(np.sqrt(d[i])), a.vertices[i], q[i]


def window(meshes):
    bone = meshes.pop('shaft')
    out = {}
    for k, s in meshes.items():
        hits = intersections(s, bone)
        if len(hits):
            p = s.vertices[s.faces[hits[:, 0]]]
            q = bone.vertices[bone.faces[hits[:, 1]]]
            lo = np.maximum(p.min(1), q.min(1)).min(0)
            hi = np.minimum(p.max(1), q.max(1)).max(0)
            item = {'trianglePairs': len(hits), 'intersectionBox': [lo.tolist(), hi.tolist()]}
        else:
            d, v, w = near(s, bone)
            e, r, t = near(bone, s)
            if e < d:
                d, v, w = e, t, r
            item = {'trianglePairs': 0, 'closestSampledGap': d, 'windowPoint': v.tolist(),
                    'shaftPoint': w.tolist()}
        out[k] = item
    return out


def run(repo, board):
    result = {
        'note': 'UM mesh vertices scaled by 1000 in Three.js, exact unordered vertex triplets. '
                'Each window variant probed at the start of shot 3 in local mount coordinates. '
                'Gap uses bidirectional vertex-to-triangle sampling only, not an edge-to-edge minimum.',
        'contacts': [], 'window': {},
    }
    rules = []
    with subprocess.Popen(['node', str(HERE / 'neck-snapshot.mjs'), str(repo.resolve()), str(board.resolve())],
                          stdout=subprocess.PIPE) as proc:
        for row in proc.stdout:
            record = json.loads(row)
            meshes = {k: unpack(v) for k, v in record.pop('meshes').items()}
            if record['type'] == 'source':
                original = meshes
                result['source'] = record
            elif record['type'] == 'assembled':
                for source, actor in [('UM1', 'head'), ('UM33', 'pelvis')]:
                    evidence, rule = match(original, meshes, source, actor, result['source']['duration'])
                    result['contacts'].append(evidence)
                    rules.append(rule)
            elif record['type'] == 'window':
                result['window'][str(record['extent'])] = window(meshes)
        if proc.wait() or len(rules) != 2 or len(result['window']) != 4:
            raise ValueError('Incomplete scene samples')
    result['contactMappingPassed'] = all(x['passed'] for x in result['contacts'])
    return result, rules


if __name__ == '__main__':
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument('--repo', type=Path, default=HERE.parents[3])
    ap.add_argument('--board', required=True, type=Path)
    ap.add_argument('--output', type=Path, required=True)
    ap.add_argument('--rules', type=Path, required=True)
    args = ap.parse_args()
    report, rules = run(args.repo, args.board)
    with args.output.open('x', encoding='utf-8', newline='\n') as stream:
        print(json.dumps(report, ensure_ascii=False, allow_nan=False, indent=2), file=stream)
    for item in report['contacts']:
        print(item['source'], item['sourceCount'], item['actualCount'], item['matched'], item['passed'])
    for extent, layers in report['window'].items():
        print(extent, {k: (r['trianglePairs'], round(r.get('closestSampledGap', 0), 3))
                       for k, r in layers.items()})
    if not report['contactMappingPassed']:
        raise SystemExit(1)
    with args.rules.open('x', encoding='utf-8', newline='\n') as stream:
        print(json.dumps({'rules': rules}, ensure_ascii=False, separators=(',', ':')), file=stream)

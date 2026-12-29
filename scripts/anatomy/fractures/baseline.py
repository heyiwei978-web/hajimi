"""Recheck #248 on immutable Git blobs without running the mesh authoring pipeline."""
import argparse
from collections import Counter
import csv
import gzip
from hashlib import sha256
from importlib.metadata import version
import io
import itertools
import json
import os
from pathlib import Path
import platform
import struct
import subprocess
import sys
import time

import numpy as np
import trimesh
from igl.copyleft import cgal

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
from mesh_contact import Surface, intersections

REV = '7477880a56c0248da9be7526601611e561cae655'
ROOT = 'content/anatomy/context/'
TRANSPORT = 'js/anatomy-transport.mjs'
INTERFACES = 'docs/anatomy-contact/interfaces.csv'

# Feed exact Git objects on stdin. No temporary files, imports from a live
# checkout, mesh repair, or CSV replacement. Use the WebGL Float32 decoder.
DECODE = """
import {readFileSync,writeSync} from 'node:fs';
const b=readFileSync(0);
const start=b.readUInt32LE()+4, {parts}=JSON.parse(b.subarray(4,start));
const stop=+process.argv[1];
let index=stop;
for (const [id,n] of JSON.parse(process.argv[2])) {
  const u=b.subarray(index,index+n*12);
  const v=new Float32Array(u.buffer.slice(u.byteOffset,u.byteOffset+u.byteLength));
  index+=n*12;
  const q=parts[id]?.offset==null?v:contactPositions(v,b.subarray(start,stop),parts[id]);
  const chunk=Buffer.from(q.buffer,q.byteOffset,q.byteLength);
  let pos=0;
  while(pos<chunk.length) pos+=writeSync(1,chunk,pos,chunk.length-pos);
}
if(index!==b.length)throw Error('data length mismatch');
"""


class GitInputs:
    def __init__(self, repo):
        self.repo = Path(repo).resolve(strict=True)
        self.env = dict(os.environ, GIT_NO_LAZY_FETCH='1', GIT_OPTIONAL_LOCKS='0')
        self.hashes = {}

    def read(self, path):
        data = subprocess.check_output(
            ['git', '-C', str(self.repo), 'show', REV + ':' + path], env=self.env)
        self.hashes[path] = sha256(data).hexdigest()
        return data


def load(src):
    parts, original, faces = {}, {}, {}
    packed = src.read(ROOT + 'contact.bin.gz')
    b = gzip.decompress(packed)
    n = struct.unpack_from('<I', b)[0] + 4
    header = json.loads(b[4:n])
    if header['format'] != 1 or header['review'] != 'pending':
        raise ValueError('Unexpected teaching overlay')
    checked = {}
    for name in ('manifest', 'leg', 'limb', 'skin'):
        rec = json.loads(src.read(ROOT + name + '.json'))
        parts.update({p['id']: p for p in rec['parts']})
        for model in rec['models'].values() if name == 'limb' else [rec['model']]:
            buf = gzip.decompress(src.read(ROOT + model['file']))
            key = model['file'].split('.')[0]
            checked[key] = sha256(buf).hexdigest()
            if checked[key] != header['sources'][key]:
                raise ValueError('Model hash mismatch: ' + key)
            scene = trimesh.load(io.BytesIO(buf), file_type='glb', process=False)
            for k in sorted(scene.graph.nodes_geometry):
                matrix, geom = scene.graph[k]
                if not np.allclose(matrix, np.eye(4)):
                    raise ValueError('Expected identity glTF node: ' + k)
                if k == 'UM41':
                    continue  # #248 uses separate teaching metatarsals.
                mesh = scene.geometry[geom]
                original[k] = np.array(mesh.vertices, dtype='<f4')
                faces[k] = np.array(mesh.faces, dtype=np.int64)
    if checked != header['sources']:
        raise ValueError('Incomplete source set')
    shapes = [[k, len(v)] for k, v in original.items()]
    script = src.read(TRANSPORT).decode('utf-8') + DECODE
    out = subprocess.check_output(
        ['node', '--input-type=module', '-e', script, str(len(b)), json.dumps(shapes)],
        input=b + np.vstack(list(original.values())).tobytes(), env=src.env)
    if len(out) != 12 * sum(n for _, n in shapes):
        raise ValueError('Decoder output length mismatch')
    decoded = np.frombuffer(out, '<f4').astype('float64').reshape(-1, 3) * 1000
    fitted = dict(zip(original, np.split(decoded, np.cumsum([n for _, n in shapes])[:-1])))
    original = {k: v.astype('float64') * 1000 for k, v in original.items()}
    return parts, original, fitted, faces, {
        'overlayBytes': len(packed), 'overlayDecodedBytes': len(b),
        'verifiedGlbSha256': checked, 'objects': len(fitted),
    }


def inspect(src):
    t0 = time.perf_counter()
    p, original, fitted, faces, meta = load(src)

    def group(*layers):
        return [k for k in sorted(original) if p[k]['layer'] in layers]

    muscles = group('muscle')
    routes = group('vessel', 'nerve')
    bones = group('bone')
    tendons = group('tendon')
    skin = group('skin')
    if any(not np.array_equal(original[k], fitted[k]) for k in bones):
        raise ValueError('The overlay unexpectedly deforms a bone')
    rows = list(csv.reader(io.StringIO(src.read(INTERFACES).decode('utf-8'))))[1:]
    groups = {
        'muscle-muscle': list(itertools.combinations(muscles, 2)),
        'muscle-bone': list(itertools.product(muscles, bones)),
        'muscle-route': list(itertools.product(muscles, routes)),
    }
    extra = {
        'tendon+UM13+route-bone': list(itertools.product(tendons + ['UM13'] + routes, bones)),
        'skin-muscle+route': list(itertools.product(skin, muscles + routes)),
    }
    result = {
        'sourceRevision': REV, 'basePR': 248, 'model': meta,
        'environment': {
            'python': platform.python_version(),
            'node': subprocess.check_output(['node', '--version'], text=True).strip(),
            **{name: version(name) for name in ['numpy', 'trimesh', 'libigl']},
        },
        'algorithm': 'Float32 JS contactPositions, scene x1000, inclusive object and face AABBs, '
                     'libigl CGAL intersect_other, original triangle IDs deduplicated',
        'groups': {k: len(v) for k, v in zip(['muscle', 'bone', 'route', 'tendon', 'skin'],
                                             [muscles, bones, routes, tendons, skin])},
        'boneGeometryUnchanged': True,
        'scope': 'Cross-object triangle contacts on static source meshes. No clinical approval, '
                 'continuous-time collision, enclosure or surgical channel test.',
    }
    failures = []
    for ix, (stage, vertices) in enumerate([('original', original), ('teaching', fitted)]):
        surfaces = {k: Surface(v, faces[k]) for k, v in vertices.items()}
        expected = {(a.split(' ')[0], b.split(' ')[0]): int(r[ix])
                    for a, b, *r in rows if int(r[ix])}
        all_hits = {}
        result[stage] = {}
        for name, pairs in {**groups, **(extra if ix else {})}.items():
            start = time.perf_counter()
            stats = Counter()
            hits = {}
            for a, b in pairs:
                ids = intersections(surfaces[a], surfaces[b], stats)
                if len(ids):
                    hits[a, b] = len(ids)
            if name in groups:
                all_hits.update(hits)
            elif hits:
                failures.append(name + ': unexpected baseline contacts')
            result[stage][name] = {
                'checked': len(pairs), 'contacts': len(hits), 'trianglePairs': sum(hits.values()),
                'hits': [{'a': a, 'b': b, 'trianglePairs': n} for (a, b), n in sorted(hits.items())],
                'pruning': dict(stats), 'elapsedSeconds': round(time.perf_counter() - start, 3),
            }
            print(stage, name, len(pairs), len(hits), sum(hits.values()), file=sys.stderr, flush=True)
        if expected != all_hits:
            failures.append([stage, 'CSV discrepancy', sorted(expected.items() ^ all_hits.items())])
        result[stage]['excludedZeroAreaFaces'] = {
            k: x.degenerate for k, x in surfaces.items() if x.degenerate}
        result[stage]['matchesInterfacesCsv'] = expected == all_hits
        result[stage]['muscleSelfIntersectionCounts'] = {
            k: int(len(cgal.remesh_self_intersections(vertices[k], faces[k], detect_only=True)[2]))
            for k in muscles}
    for k in muscles:
        if result['teaching']['muscleSelfIntersectionCounts'][k] > result['original']['muscleSelfIntersectionCounts'][k]:
            failures.append(k + ': more self-intersections')
    # #254 includes this contact, outside the three #248 group combinations.
    retained = intersections(surfaces['ARFA'], surfaces['VEFV'])
    result['reference254'] = {
        'a': 'ARFA', 'b': 'VEFV', 'count': len(retained), 'trianglePairs': retained.tolist(),
        'note': 'Static teaching mesh IDs only. Recheck order and topology before reuse.',
    }
    if len(retained) != 159:
        failures.append('ARFA / VEFV contacts changed')
    result['sourceSha256'] = src.hashes
    result['failures'] = failures
    result['passed'] = not failures
    result['elapsedSeconds'] = round(time.perf_counter() - t0, 3)
    return result


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--repo', type=Path, default=HERE.parents[2])
    parser.add_argument('--output', type=Path)
    args = parser.parse_args()
    report = inspect(GitInputs(args.repo))
    text = json.dumps(report, ensure_ascii=False, indent=2, allow_nan=False)
    if args.output:
        with args.output.open('x', encoding='utf-8', newline='\n') as out:
            print(text, file=out)
    else:
        print(text)
    raise SystemExit(0 if report['passed'] else 1)

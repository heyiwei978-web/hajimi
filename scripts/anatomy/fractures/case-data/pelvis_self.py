"""Use the same sampled world surfaces to check the dynamic binder internally."""
from collections import Counter
from hashlib import sha256
import json
from pathlib import Path
import subprocess
import sys

from igl.copyleft import cgal

TOOL = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(TOOL))
from dynamic import posed, prototypes

BINDER = {'binder'}


def run(hz, rules, seen):
    cmd = ['node', str(TOOL / 'sample.mjs'), '--id', 'fx-pelvis-external-fixator', '--hz', str(hz), '--emit']
    for path in rules:
        cmd.extend(['--rules', path])
    digest = sha256()
    prior, samples, tested, shapes = {}, Counter(), Counter(), {}
    with subprocess.Popen(cmd, stdout=subprocess.PIPE) as proc:
        first = next(proc.stdout)
        digest.update(first)
        head = json.loads(first)
        library = prototypes(head)
        needed = {k: meta for k, meta in head['objects'].items() if meta.get('partOf') in BINDER}
        if len(needed) != 1 or {meta['partOf'] for meta in needed.values()} != BINDER:
            raise ValueError('Recheck the pelvic binder')
        frames = 0
        for line in proc.stdout:
            digest.update(line)
            state = json.loads(line)
            frames += 1
            for key, obj in needed.items():
                if key not in state['poses']:
                    continue
                name = obj['partOf']
                samples[name] += 1
                item = posed(state['poses'][key], library[obj['mesh']], prior.get(key), frames)
                if item is prior.get(key):
                    continue
                prior[key] = item
                mesh = item[3]
                size = 7402
                if mesh.degenerate or len(mesh.faces) != size:
                    raise ValueError('Unexpected topology on ' + name)
                shapes[name] = size
                signature = (key, sha256(mesh.vertices.tobytes()).digest(), sha256(mesh.faces.tobytes()).digest())
                if signature in seen:
                    continue
                seen.add(signature)
                pairs = cgal.remesh_self_intersections(mesh.vertices, mesh.faces, detect_only=True,
                                                      first_only=False, cutoff=1000000)[2]
                if len(pairs):
                    raise ValueError('Self-intersection ' + str((name, state['shot'], state['t'], pairs[:10].tolist())))
                tested[name] += 1
        if proc.wait() or set(samples) != BINDER:
            raise ValueError('Incomplete binder samples')
    return {'hz': hz, 'sampleStreamSha256': digest.hexdigest(), 'sampleCount': frames,
            'samples': samples, 'newShapes': tested, 'faces': shapes, 'selfIntersectionPairs': 0}


if __name__ == '__main__':
    if len(sys.argv) not in (1, 3):
        raise SystemExit('Pass the known and review rule paths in order, or neither for a preliminary scan')
    cache = set()
    for rate in ((24, 120) if len(sys.argv) > 1 else (24,)):
        print(json.dumps(run(rate, sys.argv[1:], cache)), flush=True)

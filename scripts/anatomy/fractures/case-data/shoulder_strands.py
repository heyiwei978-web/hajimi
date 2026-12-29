"""Check the free limbs of the continuous thread separately in the three moving shots."""
from collections import Counter
from hashlib import sha256
from itertools import combinations
import json
from pathlib import Path
import subprocess
import sys

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
from neck_reference import intersections, unpack


def probe(repo, path):
    cmd = ['node', str(HERE / 'shoulder-strands.mjs'), str(repo.resolve()), str(path.resolve()), '120']
    counts, observed = Counter(), Counter()
    joined = Counter()
    with subprocess.Popen(cmd, stdout=subprocess.PIPE) as process:
        header = json.loads(next(process.stdout))
        if header['names'] != ['upper', 'lower', 'tunnel'] or header['board'] != sha256(path.read_bytes()).hexdigest():
            raise ValueError('Wrong thread probe input')
        for line in process.stdout:
            row = json.loads(line)
            counts[row['stage']] += 1
            meshes = {}
            for name, indices, xyz in zip(header['names'], header['indices'], row['positions'], strict=True):
                if xyz:
                    mesh = unpack({'positions': xyz, 'indices': indices})
                    # Each section is an octagon. The two six-triangle caps
                    # are interleaved after the 16-face strips.
                    total = 16 * (64 if name == 'tunnel' else 152) + 12
                    if len(mesh.faces) != total or mesh.degenerate:
                        raise ValueError('Unexpected thread mesh ' + name)
                    meshes[name] = mesh
            for a, b in combinations(meshes, 2):
                observed[a + '/' + b] += 1
                hits = intersections(meshes[a], meshes[b])
                if not len(hits):
                    continue
                if b != 'tunnel':
                    raise ValueError('Free limbs intersect at ' + str((row['stage'], row['t'])))
                u, v = hits.T
                root = (u < 16) | ((u >= 2432) & (u % 2 == 0))
                if a == 'upper':
                    end = (v < 16) | ((v >= 1024) & (v % 2 == 0))
                else:
                    end = ((v >= 1008) & (v < 1024)) | ((v >= 1024) & (v % 2 == 1))
                if not (root & end).all():
                    raise ValueError('Unexpected overlap beyond joined end ' + str((a, row['stage'], row['t'])))
                joined[a] += 1
        if process.wait() != 0 or len(counts) != 3 or len(observed) != 3:
            raise ValueError('Incomplete probe')
    return {'hz': 120, 'samples': sum(counts.values()), 'byStage': counts, 'pairSamples': observed,
            'joinedEnds': joined, 'freeLimbIntersections': 0, 'outsideJoinedEnds': 0,
            'moduleSha256': header['module'], 'boardSha256': header['board']}


if __name__ == '__main__':
    repo = HERE.parents[3]
    print(json.dumps(probe(repo, repo / 'content/anatomy/fractures/fx-proximal-humerus-plate.json')))

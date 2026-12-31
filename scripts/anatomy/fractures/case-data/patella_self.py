"""Check self-intersections on each distinct tube of the patellar construct."""
from collections import Counter
from hashlib import sha256
import json
from pathlib import Path
import subprocess
import sys

from igl.copyleft import cgal
import numpy as np

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
from neck_reference import unpack

BAND = 'patella-band-wire'
CELLS = np.triu_indices(481, k=1)


def wire_sample(mesh, row, best):
    """A centreline diagnostic, separate from the full triangle test."""
    if len(mesh.vertices) != 4810 or len(mesh.faces) != 9616:
        raise ValueError('Check wire topology')
    rings = mesh.vertices.reshape(481, 10, 3)
    centre = rings.mean(axis=1)
    steps = np.linalg.norm(np.diff(centre, axis=0), axis=1)
    if not (steps > 0).all():
        raise ValueError('Repeated wire rings')
    arc = np.r_[0., steps.cumsum()]
    i, j = CELLS
    keep = arc[j] - arc[i] >= 2
    if not keep.any():
        return
    i, j = i[keep], j[keep]
    diff = centre[i] - centre[j]
    d2 = np.einsum('ij,ij->i', diff, diff)
    pos = int(d2.argmin())
    distance = float(np.sqrt(d2[pos]))
    if distance < best.get('distance', np.inf):
        best.update(distance=distance, shot=row['shot'], second=row['t'],
                    rings=[int(i[pos]), int(j[pos])], arc=float(arc[j[pos]] - arc[i[pos]]))


def check(mesh):
    if mesh.degenerate:
        raise ValueError('Zero-area triangles on tube')
    pairs = cgal.remesh_self_intersections(mesh.vertices, mesh.faces, detect_only=True,
                                           first_only=False, cutoff=1000000)[2]
    return pairs


def run(repo, path, selection, policies):
    command = ['node', str(HERE / 'patella-self.mjs'), str(repo.resolve()), str(path.resolve()),
               selection, *map(str, policies)]
    tested, topology, records, best = Counter(), {}, {}, {}
    with subprocess.Popen(command, stdout=subprocess.PIPE) as process:
        header = json.loads(next(process.stdout))
        if header['boardSha256'] != sha256(path.read_bytes()).hexdigest():
            raise ValueError('Different storyboard')
        footer = None
        for line in process.stdout:
            row = json.loads(line)
            if 'counts' in row:
                footer = row
                continue
            if footer is not None:
                raise ValueError('Extra tube records')
            name = row['name']
            if 'indices' in row:
                topology[row['faces']] = row['indices']
            mesh = unpack({'indices': topology[row['faces']], 'positions': row['positions']})
            if sha256(mesh.vertices.astype('<f4').tobytes()).hexdigest() != row['geometry'] or \
                    sha256(mesh.faces.astype('<u4').tobytes()).hexdigest() != row['faces']:
                raise ValueError('Corrupted geometry in stream')
            hit = check(mesh)
            if len(hit):
                raise ValueError('Tube self-intersection: ' + str((name, row['shot'], row['t'],
                                                                   (hit[:12] + row['first']).tolist())))
            if name == BAND:
                wire_sample(mesh, row, best)
            item = records.setdefault(name, {'first': row['t'], 'minFaces': len(mesh.faces), 'maxFaces': 0})
            item['minFaces'] = min(item['minFaces'], len(mesh.faces))
            item['maxFaces'] = max(item['maxFaces'], len(mesh.faces))
            tested[name] += 1
        if process.wait() or footer is None or footer['distinct'] != tested or set(tested) != set(header['names']):
            raise ValueError('Incomplete tube check')
    return {**header, **footer, 'shapes': records, 'centreline': best, 'selfIntersectionPairs': 0}


if __name__ == '__main__':
    root = HERE.parents[3]
    if len(sys.argv) < 2:
        raise SystemExit('Pass 120 Hz shot selection, followed by the two policy paths.')
    print(json.dumps(run(root, root / 'content/anatomy/fractures/fx-patella-tension-band.json',
                         sys.argv[1], sys.argv[2:]), allow_nan=False))

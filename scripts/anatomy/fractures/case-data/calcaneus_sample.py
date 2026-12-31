"""Run sample.mjs --emit with extra conservative bounds for the oblique flap."""
import argparse
import json
from pathlib import Path
import subprocess
import sys
from types import SimpleNamespace

import numpy as np

HERE = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(HERE))
import dynamic
from mesh_contact import EMPTY, Surface, intersections, prune_blocks
from summary import compact


def oriented(window):
    # These directions are used only to reject separated bounding boxes.
    # The precise test always uses unchanged world vertices and face numbers.
    n, v = (np.asarray(window[k], dtype=float) for k in ('normal', 'up'))
    axes = np.stack([np.cross(v, n), v, n])
    if not np.isfinite(axes).all() or np.abs(axes).max() > 2:
        raise ValueError('Unexpected window basis')

    def bounds(surface):
        if not hasattr(surface, 'projected_bounds'):
            x = surface.vertices
            q = np.einsum('ij,kj->ik', x, axes)
            # Each 3-term dot has absolute rounding error bounded by gamma(5)
            # times the sum of absolute products. Allow 64 eps on the larger
            # magnitude bound below, including rounding of both endpoints.
            pad = 64 * np.finfo(float).eps * (1 + np.abs(x).max() * 6)
            faces = surface.faces[surface.indices]
            a, b, c = (q[faces[:, j]] for j in range(3))
            low = np.minimum(a, np.minimum(b, c)) - pad
            high = np.maximum(a, np.maximum(b, c)) + pad
            surface.projected_bounds = SimpleNamespace(low=low, high=high,
                                                       lower=low.min(0), upper=high.max(0))
        return surface.projected_bounds

    def filtered(s, ids):
        return Surface(*s.compact(ids))

    def check(a, b, stats):
        if 17280 not in (len(a.faces), len(b.faces)):
            return intersections(a, b, stats)
        if np.any(a.lower > b.upper) or np.any(b.lower > a.upper):
            return EMPTY
        stats['obliqueChecks'] += 1
        x, y = bounds(a), bounds(b)
        low, high = np.maximum(x.lower, y.lower), np.minimum(x.upper, y.upper)
        if np.any(low > high):
            return EMPTY
        ia, ib = Surface.candidates(x, low, high), Surface.candidates(y, low, high)
        if not len(ia) or not len(ib):
            return EMPTY
        if len(ia) + len(ib) > 2500:
            ia, ib = prune_blocks(x, y, ia, ib)
        if not len(ia) or not len(ib):
            return EMPTY
        stats['obliqueRemaining'] += 1
        return intersections(filtered(a, ia), filtered(b, ib), stats)

    return check


def verify_knot_window(report, board):
    """The extra fascial ring strip is restricted to the active knot turn."""
    shots = board['shots']
    if shots[19]['stage'] != 'closeDeep':
        raise ValueError('Unexpected knot sequence')
    start, duration = round(sum(s['seconds'] for s in shots[:19]), 9), shots[19]['seconds']
    checked = []
    for row in report['events']:
        if row['b'] != 'window-holder' or not row['a'].startswith('flap-stitch-fascia-'):
            continue
        owner = row['a']
        i = int(owner.rsplit('-', 1)[-1])
        knot = ((row['t'] - start) / duration - .06) * 2 / .74 - i
        members = report['assemblies'][owner]['members']
        first = members[owner + '/' + owner]['start']
        hit = [a - first for a, _ in report['faceSets'][row['facePairsSha256']] if a - first < 826]
        if hit:
            if row['shot'] != 20 or i not in (0, 1) or not .52 <= knot <= .745 or min(hit) < 812:
                raise ValueError('Nonterminal suture contact outside the knot turn')
            checked.append({'stitch': i, 'second': row['t'], 'fraction': round(knot, 9),
                            'faces': sorted(set(hit))})
    return checked


def run():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--output', type=Path, required=True)
    parser.add_argument('--summary', type=Path)
    parser.add_argument('--board', type=Path, default=HERE.parents[2] /
                        'content/anatomy/fractures/fx-calcaneus-plate.json')
    parser.add_argument('--rules', action='append', default=[])
    parser.add_argument('--hz', type=int, default=24)
    parser.add_argument('--shots')
    args = parser.parse_args()
    board = json.loads(args.board.read_bytes())
    if board['id'] != 'fx-calcaneus-plate':
        raise ValueError('Expected calcaneus storyboard')
    cmd = ['node', str(HERE / 'sample.mjs'), '--id', board['id'],
           '--board', str(args.board), '--hz', str(args.hz), '--emit']
    if args.shots:
        cmd.extend(['--shots', args.shots])
    for rules in args.rules:
        cmd.extend(['--rules', rules])
    with subprocess.Popen(cmd, stdout=subprocess.PIPE) as proc:
        try:
            dynamic.intersections = oriented(board['fx']['window'])
            report = dynamic.audit(proc.stdout, True)
        finally:
            dynamic.intersections = intersections
        if proc.wait() != 0:
            raise ValueError('Incomplete samples')
    verify_knot_window(report, board)
    for path, data in [(args.output, report), (args.summary, compact(report))]:
        if path:
            with path.open('x', encoding='utf8', newline='\n') as stream:
                print(json.dumps(data, ensure_ascii=False, allow_nan=False, separators=(',', ':')), file=stream)
    print(report['sampleCount'], report['counts'], report['coverageFailures'], report['elapsedSeconds'])
    return 0 if report['contactCheckPassed'] else 1


if __name__ == '__main__':
    raise SystemExit(run())

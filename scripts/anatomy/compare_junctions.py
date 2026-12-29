"""Repeat the render comparisons from the committed WebGL captures.

python scripts/anatomy/compare_junctions.py
Uses NumPy and Pillow from requirements.txt. All coordinates are pixels
in the delivered JPEG screenshots, not measurements of tissue or scans.
"""
import json
from pathlib import Path

import numpy as np
from PIL import Image

ROOT = Path(__file__).resolve().parents[2] / 'docs/anatomy-visual/junctions'
# Half-open (left, top, right, bottom) rectangles. Each viewport has its
# own layout / pixel ratio. Keep each box constant between the two builds.
WINDOWS = {
    1366: {
        'lateral': (406, 64, 440, 167),
        'biceps': (393, 49, 457, 223),
        'quad': (305, 55, 422, 173),
        'patellar': (358, 154, 500, 201),
        'whole': (270, 260, 368, 352)
    },
    390: {
        'lateral': (465, 100, 510, 243),
        'biceps': (474, 107, 534, 317),
        'quad': (326, 100, 449, 213),
        'patellar': (403, 243, 542, 292),
        'whole': (242, 404, 365, 478)
    }
}


def measure(view, build):
    def data(name):
        with Image.open(ROOT / f'{build}-{view}-{name}.jpg') as image:
            box = WINDOWS[view][name]
            return np.asarray(image.crop(box), dtype=float).transpose(2, 0, 1)

    result = {}
    # Sharpest red-to-blue change along each horizontal scan line.
    for name in ('biceps', 'quad'):
        red, _, blue = data(name)
        jump = np.max(np.abs(np.diff(red-blue, axis=1)), axis=1)
        result[name] = dict(median=float(np.median(jump)), p90=round(float(np.percentile(jump, 90)), 2))

    # Subpixel first warm-to-cool transition along each column, then
    # high-frequency movement of that edge relative to adjacent columns.
    red, _, blue = data('patellar')
    edge = []
    for col in (red-blue).T:
        hits = np.flatnonzero((col[:-1] >= 0) & (col[1:] < 0))
        if not len(hits):
            raise ValueError('Patellar boundary not found in crop')
        i = hits[0]
        edge.append(i + col[i]/(col[i]-col[i+1]))
    movement = np.diff(edge, 2)
    result['patellar'] = dict(rms=round(float(np.sqrt(np.mean(movement**2))), 3),
                              peak=round(float(np.max(abs(movement))), 3))

    # After hiding muscle, follow the left edge of the isolated biceps
    # tendon against the charcoal background. Same threshold in both builds.
    outline = []
    for row in data('lateral').mean(axis=0):
        hits = np.flatnonzero((row[:-1] < 97) & (row[1:] >= 97))
        if not len(hits):
            raise ValueError('Biceps tendon boundary not found in crop')
        i = hits[0]
        outline.append(i + (97-row[i])/(row[i+1]-row[i]))
    movement = np.diff(outline, 2)
    result['lateral'] = dict(rms=round(float(np.sqrt(np.mean(movement**2))), 3),
                             peak=round(float(np.max(abs(movement))), 3))

    # Check that the narrow yellow path remains visible in each column.
    red, green, blue = data('whole')
    yellow = np.max(np.minimum(red, green) - blue, axis=0)
    result['whole'] = dict(median=float(np.median(yellow)), minimum=float(np.min(yellow)))
    return result


if __name__ == '__main__':
    print(json.dumps({view: {tag: measure(view, tag) for tag in ('before', 'after')}
                      for view in WINDOWS}, indent=2))

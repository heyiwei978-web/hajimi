"""Scalar displacements for small vessel patches with immobile junctions.

For a common travel direction, each directed edge imposes a linear limit
on the difference of endpoint travel. Face gradients are linear in the
vertex values too. These local bounds supplement, and never replace,
the exported stretch, orientation, intersection and proximity checks.
"""
import numpy as np
from scipy.optimize import linprog
from scipy.sparse import coo_matrix, vstack


MAX_STEP = .18
EDGE_STRAIN = .168


def differences(vertices, faces, direction):
    pairs = np.stack((faces, np.roll(faces, 1, axis=1)), axis=2).reshape(-1, 2)
    edges = np.unique(np.sort(pairs, axis=1), axis=0)
    both = np.vstack((edges, edges[:, ::-1]))
    vectors = vertices[both[:, 1]] - vertices[both[:, 0]]
    length = np.linalg.norm(vectors, axis=1)
    if np.any(length < 1.e-8):
        raise ValueError("Unusable edge")
    cosine = (vectors @ direction) / length
    # For displacement difference d in units of edge length, squared
    # stretch is 1 + 2*cosine*d + d*d. Keep the interval containing zero.
    positive = -cosine + np.sqrt(cosine**2 + (1. + EDGE_STRAIN)**2 - 1.)
    threshold = 1. - (1. - EDGE_STRAIN)**2
    negative = np.where(cosine < -np.sqrt(threshold),
                        -cosine - np.sqrt(np.maximum(0., cosine**2 - threshold)), np.inf)
    bounds = length * np.minimum(positive, negative)
    count = len(both)
    matrix = coo_matrix((np.tile([-1., 1.], count), (np.repeat(np.arange(count), 2), both.ravel())),
                        shape=(count, len(vertices)))
    return matrix, bounds


def gradients(vertices, faces):
    """Eight signed directional derivatives of linear travel on each face."""
    points = vertices[faces]
    x = points[:, 1] - points[:, 0]
    y = points[:, 2] - points[:, 0]
    length = np.linalg.norm(x, axis=1)
    u = x / length[:, None]
    b = (u * y).sum(1)
    h = np.linalg.norm(y - b[:, None] * u, axis=1)
    if np.any(h < 1.e-8):
        raise ValueError("Unusable face")
    n = len(faces)
    dx = np.c_[-1./length, 1./length, np.zeros(n)]
    dy = np.c_[(b/length - 1.)/h, -b/(h*length), 1./h]
    angle = np.arange(8) * np.pi / 4.
    values = dx[:, None] * np.cos(angle)[None, :, None] + dy[:, None] * np.sin(angle)[None, :, None]
    row = np.repeat(np.arange(n * 8), 3)
    col = np.repeat(faces, 8, axis=0).ravel()
    return coo_matrix((values.ravel(), (row, col)), shape=(n * 8, len(vertices)))


def limited(vertices, faces, weight, direction, slope):
    """Apply a small bounded solve on the support and its frozen boundary."""
    if (not .1 <= slope <= .4 or abs(np.linalg.norm(direction) - 1.) > 1.e-6
            or not np.isfinite(weight).all() or weight.min() < 0. or weight.max() > 1.):
        raise ValueError("Invalid travel field")
    return bounded_travel(vertices, faces, weight * MAX_STEP, direction, slope) / MAX_STEP


def bounded_travel(vertices, faces, travel_mm, direction, slope):
    """Enforce actual edge strain and face gradient over a limited patch."""
    if (not .1 <= slope <= .4 or not np.isfinite(direction).all()
            or abs(np.linalg.norm(direction) - 1.) > 1.e-6
            or travel_mm.shape != (len(vertices),) or not np.isfinite(travel_mm).all()
            or travel_mm.min() < 0. or travel_mm.max() > 1.5):
        raise ValueError("Invalid travel caps")
    patch = faces[(travel_mm[faces] > 0.).any(1)]
    if not len(patch) or len(patch) > 16000:
        raise ValueError("Unexpected travel support")
    ids, local = np.unique(patch, return_inverse=True)
    v, f = vertices[ids], local.reshape(-1, 3)
    edge, bound = differences(v, f, direction)
    grad = gradients(v, f)
    constraints = vstack((grad, edge), format="csr")
    limits = np.concatenate((np.full(grad.shape[0], slope), bound))
    cap = travel_mm[ids]
    result = linprog(-np.ones(len(v)), A_ub=constraints, b_ub=limits,
                     bounds=np.c_[np.zeros(len(v)), cap], method="highs")
    if not result.success or not np.isfinite(result.x).all():
        raise ValueError("Unresolved travel bounds")
    travel = np.clip(result.x, 0., cap)
    if np.max(constraints @ travel - limits) > .000001:
        raise ValueError("Travel bounds exceeded")
    out = np.zeros(len(vertices), dtype=float)
    out[ids] = travel
    return out

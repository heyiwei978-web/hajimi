"""Redistribute a bounded displacement without remeshing a vessel."""
import igl
import numpy as np
from scipy.optimize import linprog
from scipy.sparse import csr_matrix, eye, hstack, vstack

from atlas_geometry import mesh
from atlas_relax import stored
from atlas_review import edge_gap
from atlas_surface_limits import differences, gradients


def coefficients(m, direction, ids, mapping, n):
    """Signed volume change per unit motion along one common vector.

    Determinants with two copies of the same direction vanish. For a
    closed consistently wound surface, the coefficient at a vertex
    equals one third of its adjacent oriented area projected onto the
    direction. The support includes every incident face of moving vertices.
    """
    out = np.zeros(n)
    values = (m.face_normals[ids] @ direction) * m.area_faces[ids] / 3.
    np.add.at(out, mapping.ravel(), np.repeat(values, 3))
    return out


def redistribute(a, direction, initial, fixed, seed, distance, rule, guide=None):
    """Minimise integrated absolute face gradients plus a small movement cost."""
    ratio, pad = rule.recover, rule.padding
    if (not 0 < ratio <= 1. or not 0. <= pad <= 6. or not a.is_volume
            or not np.isfinite(direction).all() or abs(np.linalg.norm(direction)-1.) > 1.e-6
            or not np.isfinite(initial).all() or initial.min() < 0. or initial.max() > rule.step
            or initial[fixed].any() or not len(seed)):
        raise ValueError("Invalid volume preservation inputs")
    allowed = distance < rule.radius + pad
    allowed[fixed] = False
    high = np.maximum(np.where(allowed, rule.step, 0.), initial)
    low = np.zeros_like(high)
    low[seed] = initial[seed]
    if rule.guard_band:
        if guide is None:
            raise ValueError("Expected fixed guide")
        old = mesh(stored(a.vertices+initial[:, None]*direction), a.faces)
        gap = round(edge_gap(a, guide), 6)
        d = np.sqrt(igl.point_mesh_squared_distance(old.vertices, guide.vertices, guide.faces)[0])
        near = d < gap + .13
        high[near] = initial[near]
    else:
        high[seed] = initial[seed]
    chosen = np.flatnonzero((high[a.faces] > 0.).any(1))
    ids, inv = np.unique(a.faces[chosen], return_inverse=True)
    n = len(ids)
    if n == 0 or n > 1800:
        raise ValueError("Unexpected redistribution support")
    local = inv.reshape(-1, 3)
    v = a.vertices[ids]
    flux = coefficients(a, direction, chosen, local, n)
    delta = initial[ids] @ flux
    if delta >= 0.:
        raise ValueError("The proposed change does not reduce volume")

    # Eight bounds per face and two per edge as in the primary fit. Use
    # two orthogonal derivatives for the total variation objective.
    grad = gradients(v, local).tocsr()
    edge, bound = differences(v, local, direction)
    cost_grad = grad[np.isin(np.arange(grad.shape[0]) % 8, [0, 2])]
    aux = cost_grad.shape[0]
    rows = vstack((grad, edge, csr_matrix(np.stack([flux, -flux]))), format="csr")
    zeros = csr_matrix((rows.shape[0], aux))
    constraints = vstack([hstack((rows, zeros)), hstack([cost_grad, -eye(aux)]),
                          hstack([-cost_grad, -eye(aux)])], format="csr")
    limits = np.r_[np.full(grad.shape[0], rule.slope), bound, 0., -delta*(1.-ratio), np.zeros(aux*2)]
    areas = a.area_faces[chosen]
    cost = np.r_[areas.sum()/n*np.full(n, .05), np.repeat(areas, 2)]
    box = np.vstack((np.c_[low[ids], high[ids]], np.c_[np.zeros(aux), np.full(aux, .5)]))
    result = linprog(cost, A_ub=constraints, b_ub=limits, bounds=box, method="highs")
    if (not result.success or not np.isfinite(result.x).all() or np.max(constraints @ result.x-limits) > 1.e-6):
        raise ValueError("No bounded redistribution")
    final = np.zeros_like(initial)
    final[ids] = np.clip(result.x[:n], low[ids], high[ids])
    predicted = float(flux @ final[ids])
    trial = mesh(a.vertices+final[:, None]*direction, a.faces)
    if (abs((trial.volume-a.volume)-predicted) > .000001 or predicted > .000001
            or predicted < delta*(1.-ratio)-.000001):
        raise ValueError("Volume reconciliation failed")
    return final, dict(initialChangeMm3=round(float(delta), 9), solvedChangeMm3=round(predicted, 9))

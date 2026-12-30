"""Build the dancer's body and suit from simple shapes, with skinning weights."""

from load import WORK
from rig import *
from skimage.measure import marching_cubes

off = torch.load(WORK + "/d3.pt")[0].numpy()
J = np.zeros((NJ, 3))
for j in range(1, NJ):
    J[j] = J[PAR[j]] + off[j]


def cone(p, a, b, r1, r2):
    ab = b - a
    t = np.clip(((p - a) @ ab) / (ab @ ab), 0, 1)
    return np.linalg.norm(p - a - t[..., None] * ab, axis=-1) - (r1 + (r2 - r1) * t)


def ell(p, c, r):
    q = (p - c) / r
    k = np.linalg.norm(q, axis=-1)
    return (k - 1) * min(r)


def smin(a, b, k):
    h = np.clip(0.5 + 0.5 * (b - a) / k, 0, 1)
    return b + (a - b) * h - k * h * (1 - h)


def V(*a):
    return np.array(a, float)


h = 1.75
lo = J.min(0) - V(28, 8, 14)
hi = J.max(0) + V(28, 24, 16)
g = np.stack(np.meshgrid(*[np.arange(l, u, h) for l, u in zip(lo, hi)], indexing="ij"), -1)
S = g.shape[:3]
p = g.reshape(-1, 3)


def tz(p, a, b, r1, r2, f=1.36):
    s = V(1, 1, f)
    return cone(p * s, a * s, b * s, r1, r2) / 1.15  # flattened front to back


L = [(1, (1, 4, 7, 10, 13, 16, 18, 20)), (-1, (2, 5, 8, 11, 14, 17, 19, 21))]
C = J[15] + V(0, 9.5, 1.5)


def jacket(p):
    d = tz(p, J[3] + V(0, 3, 2), J[6] + V(0, 2, 1.5), 14.2, 14.8)
    d = smin(d, tz(p, J[0] + V(0, -9, 0.5), J[3] + V(0, 2, 1.5), 18.2, 14.4, 1.3), 5)  # skirt of the jacket
    d = np.maximum(d, -(p[:, 1] - (J[0, 1] - 15 + 0.03 * p[:, 2] ** 1)))  # cut the hem flat
    d = smin(d, tz(p, J[9] + V(-7, 1, 2), J[9] + V(7, 1, 2), 14.6, 14.6), 8)
    d = smin(d, tz(p, J[9] + V(-9, 13.5, -1), J[9] + V(9, 13.5, -1), 9.5, 9.5), 7)
    for s, (hip, kn, an, to, co, sh, el, wr) in L:
        a = smin(cone(p, J[co] + V(0, 1, 0), J[sh], 7.2, 8.0), cone(p, J[sh], J[el], 7.3, 5.7), 4)
        a = smin(a, cone(p, J[el], J[wr] + V(-s * 1.5, 0, 0), 5.7, 4.5), 2)
        a = np.maximum(a, s * (p[:, 0] - (J[wr, 0] - s * 2.0)))
        d = smin(d, a, 4.5)
    return np.maximum(d, -(cone(p, J[12] + V(0, -2, 1), J[12] + V(0, 14, 2.5), 6.0, 8.5)))  # collar opening


def trousers(p):
    d = tz(p, J[0] + V(-5, -5, 0), J[0] + V(5, -5, 0), 12.5, 12.5, 1.25)
    for s, (hip, kn, an, *_) in L:
        l = smin(
            cone(p, J[hip] + V(0, -3, 0.5), J[kn] + V(0, 0, 0.5), 10.6, 7.9),
            cone(p, J[kn] + V(0, 0, 0.5), J[an] + V(0, -3, -0.5), 7.9, 7.0),
            4,
        )
        d = smin(d, np.maximum(l, -(p[:, 1] - (J[an, 1] - 1.5))), 4)
    return d


def shoes(p):
    d = 1e3
    for s, (hip, kn, an, to, *_) in L:
        d = np.minimum(
            d,
            smin(
                smin(
                    cone(p, J[an] + V(0, -3.3, -3), J[to] + V(0, 0.6, 2), 4.5, 3.8),
                    cone(p, J[to] + V(0, 0.6, 0), J[to] + V(0, 0.2, 8), 3.8, 2.7),
                    3,
                ),
                cone(p, J[an] + V(0, -3, -1), J[an] + V(0, 3, -0.5), 4.4, 4.2),
                3,
            ),
        )
    return d


def skin(p):
    d = cone(p, J[12] + V(0, -5, -1), J[15] + V(0, 3, 0), 5.7, 5.3)
    hd = smin(ell(p, C, V(7.8, 10.8, 9.4)), ell(p, C + V(0, -7, 2.8), V(5.4, 5.4, 5.8)), 4)
    hd = smin(hd, ell(p, C + V(0, 2.5, -1.6), V(8.6, 9.6, 9.4)), 1.2)  # hair as a soft cap
    d = smin(d, hd, 2.5)
    for s, (*_, el, wr) in L:
        h_ = smin(
            ell(p, J[wr] + V(s * 8, -0.3, 0), V(8.5, 2.1, 4.2)),
            cone(p, J[wr] + V(s * 3, 0, 2), J[wr] + V(s * 8.5, -0.8, 6.2), 1.8, 1.3),
            2,
        )
        d = np.minimum(d, smin(h_, cone(p, J[wr] + V(-s * 5, 0, 0), J[wr] + V(s * 2, 0, 0), 3.1, 2.8), 2))
    return d


vs = []
ns = []
fs = []
ps = []
o = 0
for part, fn_ in enumerate((jacket, skin, shoes, trousers)):
    v, f, n, _ = marching_cubes(fn_(p).reshape(S), 0, spacing=(h,) * 3)
    v = v + lo
    fnm = np.cross(v[f[:, 1]] - v[f[:, 0]], v[f[:, 2]] - v[f[:, 0]])
    if (v[f[:, 0]] * np.cross(v[f[:, 1]], v[f[:, 2]])).sum() < 0:
        f = f[:, ::-1]
        fnm = -fnm
    n = np.zeros_like(v)
    for c_ in range(3):
        np.add.at(n, f[:, c_], fnm)
    n /= np.linalg.norm(n, axis=1, keepdims=True) + 1e-9
    vs.append(v)
    ns.append(n)
    fs.append(f + o)
    ps.append(np.full(len(v), part))
    o += len(v)
    print(part, len(v))
v, n, f, part = map(np.concatenate, (vs, ns, fs, ps))
print(len(v), len(f))
# weights: a bone is the segment from a joint to its child, moved by that joint
seg = {
    0: (J[0] + V(0, -6, 0), J[0] + V(0, 5, 0)),
    3: (J[3], J[6]),
    6: (J[6], J[9]),
    9: (J[9], J[9] + V(0, 14, 0)),
    12: (J[12], J[15]),
    15: (J[15] + V(0, 3, 0), C + V(0, 6, 0)),
    1: (J[1], J[4]),
    2: (J[2], J[5]),
    4: (J[4], J[7]),
    5: (J[5], J[8]),
    7: (J[7] + V(0, -3, -3), J[10]),
    8: (J[8] + V(0, -3, -3), J[11]),
    10: (J[10], J[10] + V(0, 0, 7)),
    11: (J[11], J[11] + V(0, 0, 7)),
    13: (J[13] + V(3, 2, 0), J[16] + V(-3, 0, 0)),
    14: (J[14] + V(-3, 2, 0), J[17] + V(3, 0, 0)),
    16: (J[16] + V(1, 0, 0), J[18]),
    17: (J[17] + V(-1, 0, 0), J[19]),
    18: (J[18], J[20]),
    19: (J[19], J[21]),
    20: (J[20], J[20] + V(15, 0, 0)),
    21: (J[21], J[21] + V(-15, 0, 0)),
}
Dm = np.stack([cone(v, *seg[j], 0, 0) for j in range(NJ)], 1)
side = v[:, 0]
for j in (1, 4, 7, 10, 13, 16, 18, 20):
    Dm[side < -0.5, j] += 60
for j in (2, 5, 8, 11, 14, 17, 19, 21):
    Dm[side > 0.5, j] += 60
Dm[:, [1, 2]] += np.clip(v[:, 1:2] - (J[1, 1] + 3), 0, 99) * 1.5
Dm[part == 0] += np.isin(np.arange(NJ), [1, 2]) * 14 + np.isin(np.arange(NJ), [4, 5, 7, 8]) * 60
Dm[part == 3] += np.isin(np.arange(NJ), [3, 6, 9]) * 8 + np.isin(np.arange(NJ), [7, 8, 10, 11]) * 60
Dm[part == 2] += np.isin(np.arange(NJ), [4, 5]) * 4
w = np.exp(-(Dm - Dm.min(1, keepdims=True)) / 1.9)
# diffuse over the surface for soft joints
import scipy.sparse as sp

e = np.concatenate([f[:, [0, 1]], f[:, [1, 2]], f[:, [2, 0]]])
A = sp.coo_matrix((np.ones(len(e)), (e[:, 0], e[:, 1])), shape=(len(v),) * 2).tocsr()
A = ((A + A.T) > 0).astype(float)
A = sp.diags(1 / np.asarray(A.sum(1))[:, 0]) @ A
w /= w.sum(1, keepdims=True)
for _ in range(14):
    w = 0.4 * w + 0.6 * (A @ w)
i = np.argsort(-w, 1)[:, :4]
w = np.take_along_axis(w, i, 1)
w /= w.sum(1, keepdims=True)
np.savez(WORK + "/mesh.npz", v=v, n=n, f=f, i=i, w=w, J=J, part=part)

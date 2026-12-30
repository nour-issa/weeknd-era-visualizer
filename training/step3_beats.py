"""Resample every dance to 16 frames per beat. AIST++ dances start on beat one and
the tempo is in the file name, so no audio is needed.
"""

from load import WORK
from rig import *
import torch.nn.functional as F

off, out = torch.load(WORK + "/d2.pt")
GEN = ["gPO", "gLO", "gMH", "gLH", "gHO", "gWA", "gKR", "gJS", "gJB"]
FB = 16
from rig import NJ

LR = [(1, 2), (4, 5), (7, 8), (10, 11), (13, 14), (16, 17), (18, 19), (20, 21)]
perm = list(range(NJ))
for l, r in LR:
    perm[l], perm[r] = r, l
Mx = torch.diag(torch.tensor([-1.0, 1, 1]))


def feats(R, root):
    P, _ = fk(R, root, off)
    f = R[:, 0] @ torch.tensor([0.0, 0, 1])
    hip = P[:, 1] - P[:, 2] + 0.5 * (P[:, 16] - P[:, 17])
    y = torch.atan2(-hip[:, 2], hip[:, 0])
    dy = torch.atan2(torch.sin(y[1:] - y[:-1]), torch.cos(y[1:] - y[:-1]))
    v = torch.einsum("tji,tj->ti", yawm(y[:-1]), root[1:] - root[:-1])
    n = len(v)
    R0 = yawm(y).transpose(1, 2) @ R[:, 0]
    RR = torch.cat([R0[:, None], R[:, 1:]], 1)
    vel = (P[1:] - P[:-1]).norm(dim=-1)
    con = torch.stack(
        [(vel[:, j] < 1.6) & (P[:-1, j, 1] < h) for j, h in ((7, 13), (8, 13), (10, 7), (11, 7))], -1
    ).float()
    x = torch.cat([dy[:, None], v[:, [0, 2]] / 10, root[:n, 1:2] / 50, m26(RR[:n]).flatten(1), con], 1)
    en = vel[:, [4, 5, 7, 8, 15, 18, 19, 20, 21]].mean(1).view(-1, FB).mean(1)
    return x, en


data = []
for n, (R, root) in out.items():
    b = n.split("_")
    m = b[4]
    bpm = (80 + 10 * int(m[3])) if m[1:3] != "HO" else 110 + 5 * int(m[3])
    # light smoothing then resample on the beat grid
    d = m26(R).flatten(1)
    z = torch.cat([d, root], 1).T[None]
    k = torch.tensor([0.06, 0.24, 0.4, 0.24, 0.06])
    z = F.conv1d(F.pad(z, (2, 2), mode="replicate").transpose(0, 1), k[None, None])[:, 0].T
    beats = int(len(z) / 60 * bpm / 60 + 0.05)
    t = (torch.arange(beats * FB + 1) / FB * 60 / bpm * 60).clamp(max=len(z) - 1.001)
    i = t.long()
    w = (t - i)[:, None]
    z = z[i] * (1 - w) + z[i + 1] * w
    R = d62m(z[:, :-3].view(-1, NJ, 6))
    root = z[:, -3:].clone()
    P, _ = fk(R, root, off)
    low = P[:, [10, 11], 1].min(1)[0]
    root[:, 1] -= low.quantile(0.1) - 2.5
    for mir in (0, 1):
        if mir:
            R = (Mx @ R @ Mx)[:, perm]
            root = root * torch.tensor([-1.0, 1, 1])
        x, e = feats(R, root)
        data.append(dict(n=n, mir=mir, x=x, e=e, bpm=bpm, g=GEN.index(b[0]), dn=b[3]))
# energy as a rank over everything
al = torch.cat([d["e"] for d in data]).sort()[0]
for d in data:
    d["q"] = torch.searchsorted(al, d["e"]).float() / len(al)
X = torch.cat([d["x"] for d in data])
print(X.shape, len(X) / FB, "beats")
print(
    "contact",
    X[:, -4:].mean(0),
    "abs vel",
    X[:, :4].abs().mean(0),
    X[:, 3].min(),
    X[:, 3].max(),
    torch.isnan(X).sum(),
)
torch.save((off, data, X.mean(0), X.std(0), GEN), WORK + "/d3.pt")

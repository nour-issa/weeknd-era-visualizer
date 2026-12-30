"""The public motion archive holds rotations for 411 of the 1,408 sequences. This
trains a small network on those to recover rotations from 3D keypoints, then
fills in the rest.
"""

from load import *
from rig import *
import time
import random
import torch.nn as nn
import torch.nn.functional as F

torch.manual_seed(0)
random.seed(0)
t0 = time.time()
off, D, names, have = torch.load(WORK + "/d1.pt")
KP = DATA + "/keypoints3d/"


def limb(k):
    return sum(
        (k[:, a] - k[:, b]).norm(dim=-1).median()
        for a, b in [(11, 13), (13, 15), (12, 14), (14, 16), (5, 7), (7, 9), (6, 8), (8, 10)]
    )


ref = torch.stack([limb(D[n][2]) for n in have]).median()


def norm(k):  # k in rig cm -> facing frame
    k = k * (ref / limb(k))
    h = (k[:, 11] + k[:, 12]) / 2
    v = k[:, 11] - k[:, 12] + 0.5 * (k[:, 5] - k[:, 6])
    y = torch.atan2(-v[:, 2], v[:, 0])
    q = torch.einsum("tji,tcj->tci", yawm(y), k - h[:, None]) / 50
    return k, h, y, q


val = set(random.sample(have, 37))
X = {}
Y = {}
for n in have:
    R, tr, k = D[n]
    k2, h, y, q = norm(k)
    s = ref / limb(k)
    G0 = yawm(y).transpose(1, 2) @ R[:, 0]
    root = (tr + off[0]) * s
    P, _ = fk(R, root, off)
    X[n] = q
    Y[n] = (
        torch.cat([m26(G0)[:, None], m26(R[:, 1:])], 1),
        torch.einsum("tji,tj->ti", yawm(y), root - h) / 50,
    )


class Net(nn.Module):
    def __init__(s, d=256):
        super().__init__()
        s.i = nn.Conv1d(51, d, 1)
        s.b = nn.ModuleList(
            [
                nn.Sequential(
                    nn.Conv1d(d, d, 5, padding=2 * e, dilation=e),
                    nn.GELU(),
                    nn.GroupNorm(8, d),
                    nn.Conv1d(d, d, 1),
                )
                for e in (1, 2, 3)
            ]
        )
        s.o = nn.Conv1d(d, NJ * 6 + 3, 1)

    def forward(s, x):
        x = s.i(x.flatten(2).transpose(1, 2))
        for b in s.b:
            x = x + b(x)
        x = s.o(F.gelu(x)).transpose(1, 2)
        return x[..., :-3].view(*x.shape[:2], NJ, 6), x[..., -3:]


net = Net()
opt = torch.optim.AdamW(net.parameters(), 2e-3)
tr = [n for n in have if n not in val]
N = 1400
sch = torch.optim.lr_scheduler.OneCycleLR(opt, 2e-3, total_steps=N)


def err(r, p, R, pt):
    a, b = d62m(r), d62m(R)
    P, _ = fk(a, p * 50, off)
    Q, _ = fk(b, pt * 50, off)
    return (a - b).pow(2).mean(), (P - Q).norm(dim=-1).mean()


for i in range(N):
    b = []
    for _ in range(48):
        n = random.choice(tr)
        s = random.randrange(len(X[n]) - 48)
        b.append((X[n][s : s + 48], Y[n][0][s : s + 48], Y[n][1][s : s + 48]))
    x, R, p = [torch.stack(z) for z in zip(*b)]
    x = x + torch.randn_like(x) * 0.01
    r, q = net(x)
    e1, e2 = err(r, q, R, p)
    l = e1 * 4 + e2 * 0.1 + (r - R).abs().mean()
    opt.zero_grad()
    l.backward()
    opt.step()
    sch.step()
    if i % 350 == 349:
        net.eval()
        with torch.no_grad():
            v = [torch.stack(err(*net(X[n][None]), Y[n][0][None], Y[n][1][None])) for n in val]
        net.train()
        print(i, round(time.time() - t0), "val rot mse, cm", torch.stack(v).mean(0).tolist(), flush=True)
net.eval()
out = {}
with torch.no_grad():
    for n in names:
        if n in D:
            k, h, y, q = norm(D[n][2])
            r, p = Y[n]
        else:
            k = torch.tensor(load(KP + n + ".pkl")["keypoints3d_optim"], dtype=torch.float32)
            k, h, y, q = norm(k)
            r, p = net(q[None])
            r, p = r[0], p[0]
        R = d62m(r)
        yy = yawm(y)
        R = torch.cat([(yy @ R[:, 0])[:, None], R[:, 1:]], 1)
        root = torch.einsum("tij,tj->ti", yy, p * 50) + h
        out[n] = (R, root)
torch.save((off, out), WORK + "/d2.pt")
print(time.time() - t0)

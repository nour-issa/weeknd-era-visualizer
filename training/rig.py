"""The 22-joint skeleton and rotation helpers. Units are centimetres."""

import torch
import numpy as np

PAR = [-1, 0, 0, 0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 9, 9, 12, 13, 14, 16, 17, 18, 19]  # 22 joints (no hands)
NJ = 22
C2J = {11: 1, 12: 2, 13: 4, 14: 5, 15: 7, 16: 8, 5: 16, 6: 17, 7: 18, 8: 19, 9: 20, 10: 21}
PRIOR = np.array(
    [
        [0, 0, 0],
        [7, -9, -1],
        [-7, -9, -1],
        [0, 11, -2],
        [4, -38, 0],
        [-4, -38, 0],
        [0, 13, 1],
        [-1, -41, -4],
        [1, -41, -4],
        [0, 5, 2],
        [3, -6, 12],
        [-3, -6, 12],
        [0, 21, -3],
        [8, 12, -2],
        [-8, 12, -2],
        [0, 9, 5],
        [11, 4, -1],
        [-11, 4, -1],
        [26, -1, -2],
        [-26, -1, -2],
        [25, 1, 0],
        [-25, 1, 0],
    ],
    float,
)


def aa2m(a):
    t = a.norm(dim=-1, keepdim=True).clamp_min(1e-8)
    k = a / t
    x, y, z = k.unbind(-1)
    o = torch.zeros_like(x)
    K = torch.stack([o, -z, y, z, o, -x, -y, x, o], -1).view(*a.shape[:-1], 3, 3)
    t = t[..., None]
    return torch.eye(3) + torch.sin(t) * K + (1 - torch.cos(t)) * K @ K


def m26(m):
    return m[..., :2].transpose(-1, -2).reshape(*m.shape[:-2], 6)  # first two columns


def d62m(d):
    a, b = d[..., :3], d[..., 3:]
    x = torch.nn.functional.normalize(a, dim=-1)
    y = torch.nn.functional.normalize(b - (x * b).sum(-1, keepdim=True) * x, dim=-1)
    return torch.stack([x, y, torch.cross(x, y, dim=-1)], -1)


def glob_rot(R):
    G = [R[..., 0, :, :]]
    for j in range(1, NJ):
        G.append(G[PAR[j]] @ R[..., j, :, :])
    return torch.stack(G, -3)


def fk(R, root, off):
    G = glob_rot(R)
    P = [root]
    for j in range(1, NJ):
        P.append(P[PAR[j]] + (G[..., PAR[j], :, :] @ off[j]))
    return torch.stack(P, -2), G


def yawm(y):
    c, s = torch.cos(y), torch.sin(y)
    o = torch.zeros_like(c)
    i = torch.ones_like(c)
    return torch.stack([c, o, s, o, i, o, -s, o, c], -1).view(*y.shape, 3, 3)

"""The movement vocabulary: an encoder, two 512-entry codebooks and a decoder."""

from rig import *
import torch.nn as nn
import torch.nn.functional as F
import random
import time

D = 140
PF = 4


class Res(nn.Module):
    def __init__(s, d):
        super().__init__()
        s.a = nn.Conv1d(d, d, 3, padding=1)
        s.b = nn.Conv1d(d, d, 1)

    def forward(s, x):
        return x + s.b(F.gelu(s.a(F.gelu(x)), approximate="tanh"))


class VQ(nn.Module):
    def __init__(s, K=512, d=256, c=64, L=1):
        super().__init__()
        s.K, s.L, s.c = K, L, c
        s.ei = nn.Conv1d(D * PF, d, 1)
        s.er = nn.Sequential(Res(d), Res(d), Res(d))
        s.eo = nn.Conv1d(d, c, 1)
        s.di = nn.Conv1d(c, d, 3, padding=1)
        s.dr = nn.Sequential(Res(d), Res(d))
        s.do = nn.Conv1d(d, D * PF, 1)
        s.register_buffer("cb", torch.randn(L, K, c) * 0.3)
        s.register_buffer("n", torch.ones(L, K))
        s.register_buffer("m", s.cb.clone())

    def enc(s, x):
        B, T, _ = x.shape
        return s.eo(s.er(s.ei(x.reshape(B, T // PF, -1).transpose(1, 2)))).transpose(1, 2)

    def quant(s, z, train=False):
        r = z
        q = 0
        ids = []
        com = 0
        for l in range(s.L):
            f = r.detach().reshape(-1, s.c)
            i = torch.cdist(f, s.cb[l]).argmin(1)
            if train:
                o = F.one_hot(i, s.K).float()
                s.n[l].mul_(0.98).add_(o.sum(0), alpha=0.02)
                s.m[l].mul_(0.98).add_(o.T @ f, alpha=0.02)
                s.cb[l] = s.m[l] / (s.n[l][:, None] + 1e-4)
                dead = (s.n[l] < 0.25).nonzero()[:, 0]
                if len(dead):
                    p = f[torch.randint(len(f), (len(dead),))]
                    s.cb[l, dead] = p
                    s.m[l, dead] = p
                    s.n[l, dead] = 1
            e = s.cb[l][i].view_as(z)
            com = com + F.mse_loss(r, e)
            q = q + e
            r = r - e
            ids.append(i.view(z.shape[:2]))
        return z + (q - z).detach(), torch.stack(ids, -1), com

    def dec(s, q):
        B, T, _ = q.shape
        return (
            s.do(F.gelu(s.dr(s.di(q.transpose(1, 2))), approximate="tanh"))
            .transpose(1, 2)
            .reshape(B, T * PF, D)
        )


def pos(x, off):  # local joint positions (no global travel)
    R = d62m(x[..., 4:136].reshape(*x.shape[:-1], NJ, 6))
    root = torch.zeros(*x.shape[:-1], 3)
    root = torch.stack([root[..., 0], x[..., 3] * 50, root[..., 2]], -1)
    return fk(R, root, off)[0]

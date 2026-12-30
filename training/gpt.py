"""The transformer that picks the next quarter-beat of movement."""

import torch
import torch.nn as nn
import torch.nn.functional as F

C = 64


def rope(x, p):  # x B,h,T,k
    k = x.shape[-1] // 2
    f = p[:, None].float() * (1000.0 ** (-torch.arange(k) / k))
    c, s = f.cos(), f.sin()
    a, b = x[..., :k], x[..., k:]
    return torch.cat([a * c - b * s, a * s + b * c], -1)


class Blk(nn.Module):
    def __init__(s, d, h, p):
        super().__init__()
        s.h = h
        s.n1 = nn.LayerNorm(d)
        s.n2 = nn.LayerNorm(d)
        s.qkv = nn.Linear(d, 3 * d)
        s.o = nn.Linear(d, d)
        s.f1 = nn.Linear(d, 3 * d)
        s.f2 = nn.Linear(3 * d, d)
        s.p = nn.Dropout(p)

    def forward(s, x):
        B, T, d = x.shape
        q, k, v = s.qkv(s.n1(x)).view(B, T, 3, s.h, -1).permute(2, 0, 3, 1, 4)
        pos = torch.arange(T)
        y = F.scaled_dot_product_attention(rope(q, pos), rope(k, pos), v, is_causal=True)
        x = x + s.p(s.o(y.transpose(1, 2).reshape(B, T, d)))
        return x + s.p(s.f2(F.gelu(s.f1(s.n2(x)), approximate="tanh")))


class GPT(nn.Module):
    def __init__(s, K=512, d=192, h=4, n=4, p=0.2):
        super().__init__()
        s.ta = nn.Embedding(K + 1, d)
        s.tb = nn.Embedding(K + 1, d)
        s.ps = nn.Embedding(32, d)
        s.gn = nn.Embedding(9, d)
        s.en = nn.Embedding(8, d)
        s.bp = nn.Embedding(6, d)
        s.dr = nn.Dropout(p)
        s.b = nn.ModuleList([Blk(d, h, p) for _ in range(n)])
        s.ln = nn.LayerNorm(d)
        s.ha = nn.Linear(d, K)
        s.ea = nn.Embedding(K, d)
        s.h1 = nn.Linear(2 * d, d)
        s.hb = nn.Linear(d, K)
        for m in s.modules():
            if isinstance(m, nn.Embedding):
                nn.init.normal_(m.weight, std=0.05)

    def hid(s, a, b, ps, g, e, t):
        x = s.dr(s.ta(a) + s.tb(b) + s.ps(ps) + s.gn(g) + s.en(e) + s.bp(t))
        for k in s.b:
            x = k(x)
        return s.ln(x)

    def lb(s, h, a):
        return s.hb(F.gelu(s.h1(torch.cat([h, s.ea(a)], -1)), approximate="tanh"))


def tb(bpm):
    return min(5, max(0, int((bpm - 75) // 10)))

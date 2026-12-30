"""Compare generated dances with real ones and draw a few as stick figures."""

from load import WORK
from vq import *
from gpt import *
import numpy as np

torch.manual_seed(3)
off, data, _, _, GEN = torch.load(WORK + "/d3.pt")
sdict, L, mu, sd, va = torch.load(WORK + "/vq2.pt")
vq = VQ(L=2)
vq.load_state_dict(sdict)
vq.eval()
net = GPT()
net.load_state_dict(torch.load(WORK + "/gpt.pt"))
net.eval()


def samp(l, T=0.9, p=0.92):
    q = (l / T).softmax(-1)
    s, i = q.sort(-1, descending=True)
    s[(s.cumsum(-1) - s) > p] = 0
    return i.gather(-1, torch.multinomial(s, 1))[..., 0]


@torch.no_grad()
def gen(g, e, beats, bpm=110, T=0.9):
    B = len(g)
    a = torch.full((B, 1), 512)
    b = a.clone()
    O = []
    for k in range(beats * 4):
        w = slice(max(0, k + 1 - C), k + 1)
        ps = (torch.arange(k + 1) % 32).expand(B, -1)[:, w]
        n = ps.shape[1]
        ee = e[:, : k + 1][:, w]
        h = net.hid(a[:, w], b[:, w], ps, g[:, None].expand(-1, n), ee, torch.full((B, n), tb(bpm)))[:, -1]
        x = samp(net.ha(h), T)
        y = samp(net.lb(h, x), T)
        a = torch.cat([a, x[:, None]], 1)
        b = torch.cat([b, y[:, None]], 1)
    ids = torch.stack([a[:, 1:], b[:, 1:]], -1)
    return ids, vq.dec(vq.cb[0][ids[..., 0]] + vq.cb[1][ids[..., 1]]) * sd + mu


def world(x):
    y = torch.cumsum(x[..., 0], -1) - x[..., 0]
    v = torch.einsum("btij,btj->bti", yawm(y), torch.stack([x[..., 1], 0 * y, x[..., 2]], -1) * 10)
    r = torch.cumsum(v, 1) - v
    r = r + torch.stack([0 * y, x[..., 3] * 50, 0 * y], -1)
    R = d62m(x[..., 4:136].reshape(*x.shape[:2], NJ, 6))
    R = torch.cat([(yawm(y) @ R[:, :, 0])[:, :, None], R[:, :, 1:]], 2)
    return fk(R, r, off)[0]


def met(x, nm):
    P = world(x)
    V = P[:, 1:] - P[:, :-1]
    sp = V.norm(dim=-1)
    foot = P[:, :-1, [10, 11], 1]
    fs = V[:, :, [10, 11]][..., [0, 2]].norm(dim=-1)
    sk = fs[foot < 5].mean()
    e = sp[:, :, [4, 5, 7, 8, 15, 18, 19, 20, 21]].mean(-1)
    # speed profile inside the beat (16 phases) and jerk
    n = e.shape[1] // 16 * 16
    pr = e[:, :n].reshape(-1, 16).mean(0)
    jk = (V[:, 2:] - 2 * V[:, 1:-1] + V[:, :-2]).norm(dim=-1).mean()
    print(
        nm,
        "speed",
        round(e.mean().item(), 2),
        "skate cm/fr",
        round(sk.item(), 2),
        "jerk",
        round(jk.item(), 2),
        "min foot h",
        round(P[:, :, [10, 11], 1].min(-1)[0].median().item(), 1),
        "beat depth",
        round(((pr.max() - pr.min()) / pr.mean()).item(), 2),
        "slowest phase",
        pr.argmin().item(),
    )
    return P


if __name__ == "__main__":
    real = torch.stack([d["x"][:256] for d in data if not d["mir"]][::14])
    met(real, "real")
    with torch.no_grad():
        r = vq.dec(vq.quant(vq.enc((real - mu) / sd))[0]) * sd + mu
    met(r, "recon")
    g = torch.arange(9).repeat(6)
    R = []
    for lv in (0, 3, 7):
        ids, x = gen(g, torch.full((54, 64), lv), 16)
        P = met(x, f"gen e{lv}")
        R.append((ids, x, P))
    # copying: share of generated 8-token (2 beat) runs that appear in training
    tr = set()
    with torch.no_grad():
        for d in data:
            i = vq.quant(vq.enc((d["x"][None] - mu) / sd))[1][0, :, 0].tolist()
            for n in (8, 16):
                for k in range(len(i) - n + 1):
                    tr.add(tuple(i[k : k + n]))
    for n in (8, 16):
        c = [tuple(q[k : k + n]) in tr for q in R[1][0][..., 0].tolist() for k in range(0, 64 - n + 1, 4)]
        print(n // 4, "beats copied", np.mean(c))
    torch.save(R, WORK + "/gen.pt")
    from PIL import Image, ImageDraw

    im = Image.new("RGB", (1680, 1080), "white")
    dr = ImageDraw.Draw(im)
    for r, gi in enumerate((0, 2, 5, 7, 4, 8)):
        P = R[1][2][gi + 9]
        for c in range(14):
            p = P[128 + c * 4]
            p = p - torch.tensor([p[0, 0], 0, p[0, 2]])
            X = 60 + c * 120 + p[:, 0] * 0.85
            Y = 170 + r * 178 - p[:, 1] * 0.85
            for j in range(1, NJ):
                dr.line(
                    [X[j].item(), Y[j].item(), X[PAR[j]].item(), Y[PAR[j]].item()],
                    fill="red" if j in (1, 4, 7, 10, 13, 16, 18, 20) else "black",
                    width=4,
                )
        dr.text((4, r * 178 + 4), GEN[gi], fill="blue")
    im.save(WORK + "/dances.png")

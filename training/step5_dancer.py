"""Train the transformer. Usage: step5_dancer.py 2400"""

import sys
from load import WORK
from vq import *
from gpt import *

torch.manual_seed(2)
random.seed(2)
off, data, _, _, GEN = torch.load(WORK + "/d3.pt")
sdict, L, mu, sd, va = torch.load(WORK + "/vq2.pt")
vq = VQ(L=2)
vq.load_state_dict(sdict)
S = []
with torch.no_grad():
    for d in data:
        i = vq.quant(vq.enc((d["x"][None] - mu) / sd))[1][0]
        T = len(i)
        S.append(
            dict(
                i=i,
                e=(d["q"] * 8).long().clamp(max=7).repeat_interleave(4)[:T],
                g=d["g"],
                t=tb(d["bpm"]),
                v=(d["g"], d["dn"]) in va,
            )
        )
tr = [s for s in S if not s["v"]]
ev = [s for s in S if s["v"]]
N = int(sys.argv[1])
net = GPT()
print(sum(p.numel() for p in net.parameters()) / 1e6, "M")
opt = torch.optim.AdamW(net.parameters(), 1e-3, weight_decay=0.05, betas=(0.9, 0.98))
sch = torch.optim.lr_scheduler.OneCycleLR(opt, 1.5e-3, total_steps=N, pct_start=0.1)


def batch(src, n, rand=True):
    o = []
    for s in random.choices(src, [len(s["i"]) for s in src], k=n):
        T = len(s["i"])
        st = random.randrange(-8, T - C + 1) if rand else 0
        st = max(0, st)
        i = s["i"][st : st + C]
        pv = torch.cat(
            [torch.full((1, 2), 512) if st == 0 or random.random() < 0.1 else s["i"][st - 1 : st], i[:-1]]
        )
        if rand:
            m = torch.rand(C) < 0.06
            pv = pv.clone()
            pv[m] = torch.randint(512, (int(m.sum()), 2))
        o.append(
            (
                pv[:, 0],
                pv[:, 1],
                (torch.arange(C) + st) % 32,
                torch.full((C,), s["g"]),
                s["e"][st : st + C],
                torch.full((C,), s["t"]),
                i,
            )
        )
    return [torch.stack(z) for z in zip(*o)]


def loss(b):
    h = net.hid(*b[:6])
    t = b[6]
    return F.cross_entropy(net.ha(h).flatten(0, 1), t[..., 0].flatten()), F.cross_entropy(
        net.lb(h, t[..., 0]).flatten(0, 1), t[..., 1].flatten()
    )


vb = batch(ev, 64, False)
t0 = time.time()
best = 9e9
for it in range(N):
    a, b = loss(batch(tr, 64))
    opt.zero_grad()
    (a + b).backward()
    nn.utils.clip_grad_norm_(net.parameters(), 1.0)
    opt.step()
    sch.step()
    if it % 200 == 199:
        net.eval()
        with torch.no_grad():
            c, d = loss(vb)
        net.train()
        print(
            it,
            round(time.time() - t0),
            "train",
            round(a.item(), 2),
            round(b.item(), 2),
            "val",
            round(c.item(), 2),
            round(d.item(), 2),
            flush=True,
        )
        torch.save(net.state_dict(), WORK + "/gpt.pt")

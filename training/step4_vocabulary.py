"""Train the vocabulary. Usage: step4_vocabulary.py 2 2000 4
(codebooks, steps, CPU threads)
"""

from load import WORK
import sys
from vq import *

L = int(sys.argv[1])
N = int(sys.argv[2])
torch.set_num_threads(int(sys.argv[3]))
torch.manual_seed(1)
random.seed(1)
off, data, mu, sd, GEN = torch.load(WORK + "/d3.pt")
sd = sd.clamp_min(0.02)
sd[4:136] = sd[4:136].clamp_min(0.08)
dn = sorted({(d["g"], d["dn"]) for d in data})
random.shuffle(dn)
va = set(dn[:3])
tr = [d for d in data if (d["g"], d["dn"]) not in va]
ev = [d for d in data if (d["g"], d["dn"]) in va and not d["mir"]]
print(len(tr), len(ev), va)
w = [len(d["x"]) for d in tr]
net = VQ(L=L)
opt = torch.optim.AdamW(net.parameters(), 1e-3, betas=(0.9, 0.99))
sch = torch.optim.lr_scheduler.OneCycleLR(opt, 1.2e-3, total_steps=N)
t0 = time.time()


def run(x, train):
    z = net.enc((x - mu) / sd)
    q, i, c = net.quant(z, train)
    y = net.dec(q)
    return y, i, c


for it in range(N):
    b = []
    for d in random.choices(tr, w, k=48):
        s = random.randrange((len(d["x"]) - 64) // 4 + 1) * 4
        b.append(d["x"][s : s + 64])
    x = torch.stack(b)
    y, i, c = run(x, True)
    xn = (x - mu) / sd
    yr = y * sd + mu
    P, Q = pos(x, off) / 10, pos(yr, off) / 10
    l = (
        F.smooth_l1_loss(y, xn)
        + 0.5 * F.smooth_l1_loss(y[:, 1:] - y[:, :-1], xn[:, 1:] - xn[:, :-1]) * 4
        + 0.4 * F.smooth_l1_loss(Q, P)
        + 3 * F.smooth_l1_loss(Q[:, 1:] - Q[:, :-1], P[:, 1:] - P[:, :-1])
        + 0.1 * c
    )
    opt.zero_grad()
    l.backward()
    nn.utils.clip_grad_norm_(net.parameters(), 1.0)
    opt.step()
    sch.step()
    if it % (N // 5) == N // 5 - 1:
        with torch.no_grad():
            e = []
            v = []
            for d in ev:
                x = d["x"][None]
                y, i, _ = run(x, False)
                a, b = pos(x, off), pos(y * sd + mu, off)
                e.append((a - b).norm(dim=-1).mean())
                v.append(
                    (b[:, 1:] - b[:, :-1]).norm(dim=-1).mean() / (a[:, 1:] - a[:, :-1]).norm(dim=-1).mean()
                )
        print(
            it,
            round(time.time() - t0),
            "loss",
            round(l.item(), 3),
            "val cm",
            round(torch.stack(e).mean().item(), 2),
            "speed ratio",
            round(torch.stack(v).mean().item(), 2),
            "used",
            [(net.n[k] > 1).sum().item() for k in range(L)],
            flush=True,
        )
torch.save((net.state_dict(), L, mu, sd, va), f"{WORK}/vq{L}.pt")

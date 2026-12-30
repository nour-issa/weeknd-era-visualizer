"""Fit one set of bone lengths to the sequences that have both joint rotations
and 3D keypoints.
"""

from load import *
from rig import *
import time

torch.manual_seed(0)
t0 = time.time()
KP = DATA + "/keypoints3d/"
MO = DATA + "/motions/"
ig = set(open(DATA + "/ignore_list.txt").read().split())
names = sorted(os.path.basename(f)[:-4] for f in glob.glob(KP + "*.pkl"))
names = [n for n in names if n not in ig and not n.startswith("gBR")]
have = [n for n in names if os.path.exists(MO + n + ".pkl")]
print(len(names), len(have))
# offsets by least squares
A = []
B = []
D = {}
for n in have:
    m = load(MO + n + ".pkl")
    k = torch.tensor(load(KP + n + ".pkl")["keypoints3d_optim"], dtype=torch.float32)
    s = float(m["smpl_scaling"][0])
    R = aa2m(torch.tensor(m["smpl_poses"]).view(-1, 24, 3)[:, :NJ])
    tr = torch.tensor(m["smpl_trans"]) / s * 100
    D[n] = (R, tr, k / s * 100)
rows = []
rhs = []
for n in have[::4]:
    R, tr, k = D[n]
    R = R[::30]
    tr = tr[::30]
    k = k[::30]
    G = glob_rot(R)
    for c, j in C2J.items():
        M = torch.zeros(len(R), 3, NJ, 3)
        M[:, :, 0] = torch.eye(3)
        q = j
        while q > 0:
            M[:, :, q] += G[:, PAR[q]]
            q = PAR[q]
        rows.append(M.view(-1, NJ * 3))
        rhs.append((k[:, c] - tr).reshape(-1))
M = torch.cat(rows)
b = torch.cat(rhs)
pr = torch.tensor(PRIOR, dtype=torch.float32).view(-1)
lam = len(M) * 0.002
x = torch.linalg.solve(M.T @ M + lam * torch.eye(NJ * 3), M.T @ (b - M @ pr)) + pr
off = x.view(NJ, 3)
# symmetrize
LR = [(1, 2), (4, 5), (7, 8), (10, 11), (13, 14), (16, 17), (18, 19), (20, 21)]
for l, r in LR:
    v = (off[l] + off[r] * torch.tensor([-1.0, 1, 1])) / 2
    off[l] = v
    off[r] = v * torch.tensor([-1.0, 1, 1])
for j in (0, 3, 6, 9, 12, 15):
    off[j, 0] = 0
print((M @ x - b).view(-1, 3).norm(dim=1).mean(), "cm")
print(off.numpy().round(1).tolist())
torch.save((off, D, names, have), WORK + "/d1.pt")
print(time.time() - t0)

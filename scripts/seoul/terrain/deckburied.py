# 교량·고가 HD(덮임 비트 1·2·4) 아래 땅이 노면까지 올라온 곳: e = 노면 − 0.10 − 땅 < 1.0 인데 v2 에서는 e > 3 (예전엔 다리 밑이 비었음)
#  python deckburied.py <raster.npy> [--base=..]   (오케스트레이터 관문 'v2 보다 나빠지지 않음')
import sys, os, json, numpy as np
sys.path.insert(0, 'scripts/seoul/terrain'); import stamp
from tileread import read_tile
W = 'data/seoul/ground/work'; X0, Z0, S = -32000, -30000, 5.0
G = np.load(sys.argv[1], mmap_mode='r'); BASE = next((a.split('=', 1)[1] for a in sys.argv if a.startswith('--base=')), None)
H = np.load(f'{W}/hdmap_pts.npz'); keep = H['sk'] != 1; bt = np.load(f'{W}/hd_cover_bits.npy')
m = keep & ((bt & 6) > 0)          # 교량(2)·입체교차(4)
x, z, h = H['x'][m], H['z'][m], H['h'][m] - 0.10
i = np.round((x - X0) / S).astype(int); j = np.round((z - Z0) / S).astype(int); g = np.asarray(G[j, i]) if False else G[j, i]
v2 = np.full(len(x), np.nan); tx = np.floor(x / 1000).astype(int); tz = np.floor(z / 1000).astype(int)
for a, b in set(zip(tx.tolist(), tz.tolist())):
    f = f'public/seoul-ground/{a}_{b}.bin'
    if not os.path.exists(f): continue
    arr = read_tile(f)[-1]; q = (tx == a) & (tz == b); u = np.clip(np.round((x[q] - a * 1000) / 5).astype(int), 0, 200); v = np.clip(np.round((z[q] - b * 1000) / 5).astype(int), 0, 200)
    v2[q] = arr[v, u] + 29.24
e = h - g; e2 = h - v2; bad = (e < 1.0) & (e2 > 3.0)
# NGII 가 노면 높이를 받치면 (30 m 안 NGII 가운데값 > 노면 − 3) v2 가 틀린 것 — 뺌 (예 (−8860, −17156): 등고선 50 m, 노면 50.8, v2 31 m 낮음)
from scipy.spatial import cKDTree
P = np.load(f'{W}/ngii_pts.npz'); dk = ~np.load(f'{W}/ngii_drop.npy'); PT = cKDTree(np.c_[P['x'][dk], P['z'][dk]]); PH = P['h'][dk]
q = np.flatnonzero(bad); sup = np.zeros(len(x), bool)
for k, l in zip(q, PT.query_ball_point(np.c_[x[q], z[q]], 30.0)):
    if l and np.median(PH[l]) > h[k] - 3: sup[k] = True
nsup = int(sup.sum()); bad &= ~sup
# 다리 끝(교대·접속부): 20 m 안 지상(덮임 없음) HD 가 같은 높이(±1.5 m) 면 그 땅은 노면 높이가 맞음 — 뺌
ga = keep & ((bt & 7) == 0); GT = cKDTree(np.c_[H['x'][ga], H['z'][ga]]); GH = H['h'][ga] - 0.10
q = np.flatnonzero(bad); abut = np.zeros(len(x), bool)
for k, l in zip(q, GT.query_ball_point(np.c_[x[q], z[q]], 20.0)):
    if l and np.min(np.abs(GH[l] - h[k])) < 1.5: abut[k] = True
nab = int(abut.sum()); bad &= ~abut
c = np.unique(np.c_[np.floor(x[bad] / 100), np.floor(z[bad] / 100)], axis=0)
rep = dict(ground=stamp.raster(sys.argv[1], BASE), rule='교량·입체교차 HD (sk≠1, 덮임 비트 2·4): 노면−0.10−땅 < 1.0 이고 v2 에서는 > 3.0', pts=int(m.sum()), buried=int(bad.sum()), v2WrongNgiiSupports=nsup, abutmentAtGrade=nab, cells100m=len(c),
           maxRaise=round(float(np.nanmax((g - v2)[bad])) if bad.any() else 0, 2), worst=[[round(float(a), 1), round(float(b), 1), round(float(r), 2)] for a, b, r in sorted(zip(x[bad], z[bad], (g - v2)[bad]), key=lambda t: -t[2])[:20:2]])
out = sys.argv[2] if len(sys.argv) > 2 and not sys.argv[2].startswith('--') else None
if out: json.dump(rep, open(out, 'w', encoding='utf8'), ensure_ascii=False, indent=0)
print(json.dumps({k: rep[k] for k in rep if k != 'ground'}, ensure_ascii=False))

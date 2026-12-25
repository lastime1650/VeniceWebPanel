# 보도 자리 땅 (오케스트레이터 2026-12-14): 무작위 지상 연석(HD C3 Type 4) 2,000 곳 — 바깥 2–6 m 땅 평균 − 가장자리 HD(가장 가까운 지상 차로 Z)
#  거꾸로 된 연석 = (바깥 땅 + 0.26) < (연석 안쪽 1 m 땅 + 0.10)  — 런타임 보도 윗면이 차도 윗면보다 낮음
#  python -I -X utf8 kerbcheck.py <tile dir> <out.json> [n=2000]
import sys, os, json, numpy as np
sys.path.insert(0, os.path.dirname(__file__)); from tileread import read_tile
from scipy.spatial import cKDTree
d, outp = sys.argv[1:3]; N = int(sys.argv[3]) if len(sys.argv) > 3 else 2000; T = {}
NPZ = np.load(d) if d.endswith('.npz') else None
def samp(xs, zs):
    if NPZ is not None:
        from scipy import ndimage
        h = NPZ['h']; o = ndimage.map_coordinates(h, [(zs - float(NPZ['z0'])) / 5, (xs - float(NPZ['x0'])) / 5], order=1, cval=np.nan); return o
    out = np.full(len(xs), np.nan); tx = np.floor(xs / 1000).astype(int); tz = np.floor(zs / 1000).astype(int)
    for key in set(zip(tx.tolist(), tz.tolist())):
        m = (tx == key[0]) & (tz == key[1]); p = f'{d}/{key[0]}_{key[1]}.bin'
        if p not in T: T[p] = read_tile(p) if os.path.exists(p) else None
        if T[p] is None: continue
        ox, oz, n, st, g = T[p]; fx = (xs[m] - ox) / st; fz = (zs[m] - oz) / st; i = np.clip(np.floor(fx).astype(int), 0, n - 2); j = np.clip(np.floor(fz).astype(int), 0, n - 2); u = fx - i; v = fz - j
        out[m] = (g[j, i] * (1 - u) + g[j, i + 1] * u) * (1 - v) + (g[j + 1, i] * (1 - u) + g[j + 1, i + 1] * u) * v
    return out
H = np.load('data/seoul/ground/work/hdmap_pts.npz'); g = H['sk'] != 1; t = cKDTree(np.c_[H['x'][g], H['z'][g]]); hy = H['h'][g] - 29.24
ts = cKDTree(np.c_[H['x'][~g], H['z'][~g]])
C = H['c3']; k = C[:, 2] == 4; cx, cz = C[k, 0].astype(float), C[k, 1].astype(float)
if NPZ is not None:
    bx0, bz0 = float(NPZ['x0']) + 10, float(NPZ['z0']) + 10; bx1, bz1 = bx0 + (NPZ['h'].shape[1] - 1) * 5 - 20, bz0 + (NPZ['h'].shape[0] - 1) * 5 - 20
    w = (cx > bx0) & (cx < bx1) & (cz > bz0) & (cz < bz1); cx, cz = cx[w], cz[w]
rng = np.random.default_rng(14); pick = rng.permutation(len(cx)); rows = []
for i in pick:
    if len(rows) >= N: break
    dd, j = t.query([cx[i], cz[i]]); 
    if not (0.8 < dd < 6): continue
    if ts.query([cx[i], cz[i]])[0] < 30: continue                                   # 교량·고가·터널 둘레 빼고
    lx, lz = t.data[j]; ux, uz = (cx[i] - lx) / dd, (cz[i] - lz) / dd
    e = hy[j]; gin = samp(np.array([cx[i] - ux]), np.array([cz[i] - uz]))[0]
    go = samp(cx[i] + ux * np.array([2.0, 4.0, 6.0]), cz[i] + uz * np.array([2.0, 4.0, 6.0]))
    if not np.isfinite(go).all() or not np.isfinite(gin): continue
    rows.append((cx[i], cz[i], float(go.mean() - e), float(go.mean() + 0.26 - (gin + 0.10))))
R = np.array(rows); dv = R[:, 2]; inv = R[:, 3] < 0
rep = {'dir': d, 'n': len(R), 'dOut_minus_HD': {'p5': round(float(np.percentile(dv, 5)), 3), 'p50': round(float(np.median(dv)), 3), 'p95': round(float(np.percentile(dv, 95)), 3), 'p2_5': round(float(np.percentile(dv, 2.5)), 3), 'p97_5': round(float(np.percentile(dv, 97.5)), 3)},
       'invertedKerb': int(inv.sum()), 'inverted': [[round(a, 1), round(b, 1), round(c, 2), round(e, 2)] for a, b, c, e in R[inv][np.argsort(R[inv][:, 3])][:60].tolist()],
       'rule': 'random HD C3 Type 4 kerb vertices with a ground-level lane 0.8–6 m away, ≥ 30 m from bridge/tunnel HD; dOut = mean ground at 2/4/6 m outward − nearest lane HD Z; inverted = ground_out + 0.26 < ground 1 m inside + 0.10'}
sys.path.insert(0, 'scripts/seoul/terrain'); import stamp; rep['ground'] = stamp.of(d)
json.dump(rep, open(outp, 'w', encoding='utf8'), ensure_ascii=False, indent=1); print({k: v for k, v in rep.items() if k not in ('inverted', 'rule')})

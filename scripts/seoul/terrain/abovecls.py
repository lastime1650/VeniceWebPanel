# 찻길 위 땅 분류 (오케스트레이터 2026-12-14): 지상 HD 점 중 (땅 + 0.10 − HD) 가 0.2 넘는 것 →
#   underground (> 2.5 m: 지하차도·터널), parallel (5 m 안 다른 링크 HD 와 0.3 m 넘게 다름 = 한 칸 안 나란한 차로 높이 차), single (단일 차로: 급경사·종단곡선)
#  링크 중앙 잔차 > 1 m 인 링크(램프·접속, 풀이에서 뺀 것)는 따로 셈. python -I -X utf8 abovecls.py <tile dir> <out.json>
import sys, os, json, numpy as np
sys.path.insert(0, os.path.dirname(__file__)); from tileread import read_tile
from scipy.spatial import cKDTree
import scipy.sparse as sp, scipy.sparse.csgraph as cg
d, outp = sys.argv[1:3]; T = {}
def samp(xs, zs):
    out = np.full(len(xs), np.nan); tx = np.floor(xs / 1000).astype(int); tz = np.floor(zs / 1000).astype(int)
    for key in set(zip(tx.tolist(), tz.tolist())):
        m = (tx == key[0]) & (tz == key[1]); p = f'{d}/{key[0]}_{key[1]}.bin'
        if p not in T: T[p] = read_tile(p) if os.path.exists(p) else None
        if T[p] is None: continue
        ox, oz, n, st, g = T[p]; fx = (xs[m] - ox) / st; fz = (zs[m] - oz) / st; i = np.clip(np.floor(fx).astype(int), 0, n - 2); j = np.clip(np.floor(fz).astype(int), 0, n - 2); u = fx - i; v = fz - j
        out[m] = (g[j, i] * (1 - u) + g[j, i + 1] * u) * (1 - v) + (g[j + 1, i] * (1 - u) + g[j + 1, i + 1] * u) * v
    return out
H = np.load('data/seoul/ground/work/hdmap_pts.npz'); k = H['sk'] != 1
x, z, y, l = H['x'][k].astype(float), H['z'][k].astype(float), H['h'][k] - 29.24, H['lid'][k]
r = samp(x, z) + 0.10 - y
ul, inv = np.unique(l, return_inverse=True); o = np.lexsort((r, inv)); cnt = np.bincount(inv); st = np.r_[0, np.cumsum(cnt)[:-1]]; lmed = r[o][st + (cnt - 1) // 2]
ramp = np.abs(lmed[inv]) > 1.0
t = cKDTree(np.c_[x, z])
def classify(sel):
    idx = np.flatnonzero(sel); par = np.zeros(len(idx), bool); grade = np.full(len(idx), np.nan)
    for a, i in enumerate(idx):
        nb = t.query_ball_point([x[i], z[i]], 5.0)
        nb = [j for j in nb if l[j] != l[i]]
        if nb and np.abs(y[nb] - y[i]).max() > 0.3: par[a] = True
        same = np.flatnonzero(l == l[i]) if False else None
    return idx, par
rep = {'dir': d}
for nm, lo, hi in (('0p2_0p5', 0.2, 0.5), ('0p5_2p5', 0.5, 2.5)):
    sel = np.isfinite(r) & (r > lo) & (r <= hi) & ~ramp
    idx, par = classify(sel)
    single = idx[~par]
    X = np.c_[x[single], z[single]]; nc = 0; cl = []
    if len(X):
        pr = cKDTree(X).query_pairs(10, output_type='ndarray'); A = sp.coo_matrix((np.ones(len(pr)), (pr[:, 0], pr[:, 1])) if len(pr) else ([], ([], [])), shape=(len(X), len(X)))
        nc, lab = cg.connected_components(A, directed=False)
        for c in range(nc):
            s = single[lab == c]; cl.append([int(len(s)), round(float(r[s].max()), 2), round(float(x[s].mean()), 1), round(float(z[s].mean()), 1), int(np.unique(l[s]).size)])
        cl.sort(key=lambda c: -c[0] * c[1])
    rep[nm] = {'points': int(sel.sum()), 'parallel': int(par.sum()), 'single': int(len(single)), 'singleClusters': int(nc), 'singleWorst': cl[:60]}
rep['rampLinksExcluded_pts'] = int((np.isfinite(r) & (r > 0.2) & ramp).sum())
rep['underground_gt2p5'] = int((np.isfinite(r) & (r > 2.5) & ~ramp).sum())
sys.path.insert(0, 'scripts/seoul/terrain'); import stamp; rep['ground'] = stamp.of(d)
json.dump(rep, open(outp, 'w', encoding='utf8'), ensure_ascii=False, indent=1); print(json.dumps({k: ({a: b for a, b in v.items() if a != 'singleWorst'} if isinstance(v, dict) else v) for k, v in rep.items()}))

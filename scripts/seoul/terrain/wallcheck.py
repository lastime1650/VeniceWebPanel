# 옹벽 한쪽만 자료인 선분의 턱 (오케스트레이터 2026-12-14): 턱 = |h(+3) − h(−3)| − max(|h(+9) − h(+3)|, |h(−3) − h(−9)|) — 비탈 자체는 뺌
#  python -I -X utf8 wallcheck.py <tile dir> <out.json>
import sys, os, json, math, numpy as np
sys.path.insert(0, os.path.dirname(__file__)); from tileread import read_tile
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
B = np.load('data/seoul/ground/work/breaklines.npz'); S = B['walls'].astype(float); sc = B['wallSideCounts']
res = {}
for nm, sel in (('oneSided', (sc[:, 0] > 0) ^ (sc[:, 1] > 0)), ('twoSided', (sc[:, 0] > 0) & (sc[:, 1] > 0)), ('noData', (sc[:, 0] == 0) & (sc[:, 1] == 0))):
    m = (S[sel, :2] + S[sel, 2:]) / 2; t = S[sel, 2:] - S[sel, :2]; n = np.c_[-t[:, 1], t[:, 0]] / np.maximum(np.hypot(t[:, 0], t[:, 1]), 1e-6)[:, None]
    h = lambda o: samp(m[:, 0] + o * n[:, 0], m[:, 1] + o * n[:, 1])
    a3, b3, a9, b9 = h(3), h(-3), h(9), h(-9); st = np.abs(a3 - b3) - np.maximum(np.abs(a9 - a3), np.abs(b3 - b9)); f = np.isfinite(st)
    big = f & (st > 0.5)
    res[nm] = {'segments': int(sel.sum()), 'step05': int(big.sum()), 'step10': int((f & (st > 1.0)).sum()), 'p99': round(float(np.percentile(st[f], 99)), 2),
               'worst': [[round(float(x), 1), round(float(z), 1), round(float(v), 2)] for x, z, v in sorted(zip(m[big, 0], m[big, 1], st[big]), key=lambda r: -r[2])[:50]]}
    print(nm, {k: v for k, v in res[nm].items() if k != 'worst'})
sys.path.insert(0, 'scripts/seoul/terrain'); import stamp; res['ground'] = stamp.of(d)
json.dump(res, open(outp, 'w', encoding='utf8'), ensure_ascii=False, indent=1)

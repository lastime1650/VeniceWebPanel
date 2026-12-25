# 지면 타일 vs 정밀도로지도 노면 Z 잔차 (구별 중앙값·p90). 사용: hdmap-check.py <tile dir> [by-kind]
import sys, os, json, math, numpy as np
sys.path.insert(0, os.path.dirname(__file__))
from tileread import read_tile
d = sys.argv[1]; idx = json.load(open(f'{d}/index.json', encoding='utf8')); datum = idx['datum']
P = np.load('data/seoul/ground/work/hdmap_pts.npz'); x, z, h = P['x'], P['z'], P['h'].astype(np.float64)
cache = {}
def sample(x, z):
    out = np.full(len(x), np.nan); tx = np.floor(x / 1000).astype(int); tz = np.floor(z / 1000).astype(int)
    for key in set(zip(tx.tolist(), tz.tolist())):
        m = (tx == key[0]) & (tz == key[1])
        try: ox, oz, n, st, g = read_tile(f'{d}/{key[0]}_{key[1]}.bin')
        except FileNotFoundError: continue
        fx = (x[m] - ox) / st; fz = (z[m] - oz) / st
        i = np.clip(np.floor(fx).astype(int), 0, n - 2); j = np.clip(np.floor(fz).astype(int), 0, n - 2); u = fx - i; v = fz - j
        out[m] = (g[j, i] * (1 - u) + g[j, i + 1] * u) * (1 - v) + (g[j + 1, i] * (1 - u) + g[j + 1, i + 1] * u) * v
    return out + datum
r = sample(x, z) - h   # 지면 − 노면 (양수 = 지면이 노면보다 높음)
# 교량·고가·터널·지하차도 제외: A3 Kind 1(구조물 구간, 잔차 −25..+104 m 로 확인) + 링크 중앙 잔차가 전체 중앙에서 8 m 넘게 벗어난 링크
c3 = P['c3']; ok = np.isfinite(r)
sk = P['sk']; lt = P['lt']
mode = sys.argv[2] if len(sys.argv) > 2 else 'gu'
def stats(a): a = a[np.isfinite(a)]; return (len(a), np.median(a), np.percentile(np.abs(a), 90)) if len(a) else (0, 0, 0)
if mode == 'kind':
    for k in sorted(set(sk.tolist())):
        n, md, p = stats(r[sk == k]); print(f'A3 Kind {k:3d}: n {n:7d} median {md:+6.2f} |r| p90 {p:5.2f}')
    for k in sorted(set(lt.tolist())):
        n, md, p = stats(r[lt == k]); print(f'LinkType {k:3d}: n {n:7d} median {md:+6.2f} |r| p90 {p:5.2f}')
    sys.exit()
EXCL = [int(s) for s in os.environ.get('HD_EXCL', '1').split(',') if s]
keep = ok & ~np.isin(sk, EXCL)
# 링크별: 링크 중앙 잔차가 전체에서 크게 벗어나면(고가/지하) 제외 — 10 m 넘는 단차
lid = P['lid']; med = np.full(lid.max() + 1, np.nan)
order = np.argsort(lid); ls = lid[order]; rs = r[order]; cut = np.flatnonzero(np.diff(ls)) + 1
for a, b in zip(np.r_[0, cut], np.r_[cut, len(ls)]):
    q = rs[a:b]; q = q[np.isfinite(q)]
    if len(q): med[ls[a]] = np.median(q)
m0 = np.nanmedian(med[lid[keep]]); keep &= np.abs(med[lid] - m0) < float(os.environ.get('HD_LINKCUT', '8'))  # A3 에 없는 고가·지하 링크
print(f'tiles {d} datum {datum}; kept {keep.sum()} / {ok.sum()} vertices')
gus = P['gus']; rows = []
for gi, g in enumerate(gus):
    n, md, p = stats(r[keep & (P['gu'] == gi)])
    if n: rows.append((g, n, md, p)); print(f'{g:12s} n {n:7d}  median {md:+6.2f}  |r| p90 {p:5.2f}')
n, md, p = stats(r[keep]); print(f'{"ALL":12s} n {n:7d}  median {md:+6.2f}  |r| p90 {p:5.2f}')

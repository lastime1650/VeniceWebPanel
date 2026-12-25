# 물가선 대조: NGII 한강 수면 면 경계 위 점마다 법선 ±15 m 를 항공(스마트서울맵 13단 0.5 m, 캐시) 에서 읽어 물→땅 바뀌는 자리를 찾고 거리를 잰다
#  python -I -X utf8 scripts/seoul/terrain/river_shore_check.py [n=600] → refs/terrain/river/shore-check.json (+ 표본 그림)
#  바뀌는 자리 = 단면을 둘로 나눴을 때 (밝기, 청록도) 두 쪽 평균 차가 가장 큰 곳 (물 쪽이 어두움). 대비가 약하면 (그늘·다리 밑·배) 뺌.
import sys, os, json, math, pickle
import numpy as np
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'rapid'))
from river_common import *
import shapely
import air

n = int(sys.argv[1]) if len(sys.argv) > 1 else 600
g = pickle.load(open(os.path.join(RWORK, 'han_geom.pkl'), 'rb'))
HM = g['HW'].intersection(g['HANP'].buffer(40))
seoul = [p for k, gg, a in c5k('N3A_G0010000') if a.get('NAME', '').strip() == '서울특별시' for p in [poly_from_rings(gg)] if p is not None][0]
rings = [r for p in shapely.get_parts(HM) for r in [p.exterior] + list(p.interiors) if r.length > 500]
L = sum(r.length for r in rings)
rng = np.random.default_rng(7)
BR = shapely.union_all([p for k, gg, a in c5k('N3A_A0070000') for p in [poly_from_rings(gg)] if p is not None]).buffer(30)
shapely.prepare(BR)
out = []; tiles = {}
def pix(x, z):
    E, N = air.local_to_en(x, z); s = air.tile_m(13); res = s / 256
    tx = np.floor((E - air.E0) / s).astype(int); ty = np.floor((N - air.N0) / s).astype(int)
    col = ((E - air.E0) - tx * s) / res; row = (s - ((N - air.N0) - ty * s)) / res
    v = np.full((len(x), 3), np.nan)
    for k in set(zip(tx.tolist(), ty.tolist())):
        if k not in tiles: tiles[k] = air.get_tile(13, k[0], k[1], fetch=False)
        t = tiles[k]
        if t is None: continue
        m = (tx == k[0]) & (ty == k[1])
        v[m] = t[np.clip(row[m].astype(int), 0, 255), np.clip(col[m].astype(int), 0, 255)]
    return v
tries = 0
while len(out) < n and tries < n * 6:
    tries += 1
    s = rng.uniform(0, L); acc = 0
    for r in rings:
        if acc + r.length >= s: break
        acc += r.length
    d = s - acc
    p = np.asarray(r.interpolate(d).coords[0]); q = np.asarray(r.interpolate(min(d + 2, r.length)).coords[0])
    if not shapely.contains_xy(seoul, p[0], p[1]) or BR.contains(shapely.Point(p)): continue
    t = (q - p) / (np.linalg.norm(q - p) + 1e-9); nrm = np.array([-t[1], t[0]])
    # 물 쪽 = 안쪽 (−), 법선 방향 맞추기
    if shapely.contains_xy(HM, *(p + nrm * 3)): nrm = -nrm
    ss = np.arange(-15, 15.01, 0.5)
    # 단면마다 옆으로 ±1.5 m 세 줄 → 결(질감) = 3×3 창 표준편차
    lat_ = np.array([-1.5, 0, 1.5])
    P = p[None, None, :] + ss[:, None, None] * nrm[None, None, :] + lat_[None, :, None] * t[None, None, :]
    c = pix(P[..., 0].ravel(), P[..., 1].ravel()).reshape(len(ss), 3, 3)
    if np.isnan(c).any(): continue
    g_ = c.mean(2)                                         # (단면, 옆) 밝기
    bright = g_.mean(1) / 255
    tex = np.array([g_[max(0, k - 1):k + 2].std() for k in range(len(ss))]) / 255
    best = None
    for k in range(6, len(ss) - 6):
        bw, bl = bright[:k].mean(), bright[k:].mean(); tw, tl = tex[:k].mean(), tex[k:].mean()
        if bw > bl + 0.01 or tw > tl: continue            # 물 쪽은 어둡고 매끈해야 함
        # 두 쪽 안 흩어짐 대비 차 (Fisher 비슷하게)
        sc = (bl - bw) / (bright[:k].std() + bright[k:].std() + 0.01) + (tl - tw) / (tex[:k].std() + tex[k:].std() + 0.005)
        if best is None or sc > best[0]: best = (sc, k)
    if best is None or best[0] < 2.0: continue
    off = (ss[best[1] - 1] + ss[best[1]]) / 2
    la, lo = ll(p[0], p[1])
    out.append(dict(x=round(float(p[0]), 1), z=round(float(p[1]), 1), lat=round(float(la), 6), lon=round(float(lo), 6), offset_m=round(float(off), 2), contrast=round(float(best[0]), 3)))
o = np.array([abs(q['offset_m']) for q in out])
rep = dict(samples=len(out), tries=tries, median_abs=round(float(np.median(o)), 2), p95_abs=round(float(np.percentile(o, 95)), 2), over2_5=int((o > 2.5).sum()), note='+ = 항공 물가가 NGII 선보다 땅 쪽, − = 물 쪽 (0.5 m 화소, 2020 무렵 사진, 수위 그날)', points=sorted(out, key=lambda q: -abs(q['offset_m']))[:60])
json.dump(rep, open(os.path.join(ROOT, 'refs/terrain/river/shore-check.json'), 'w', encoding='utf8'), ensure_ascii=False, indent=1)
print({k: v for k, v in rep.items() if k != 'points'})

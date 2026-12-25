# 한강 다리마다 횡단면 (다리 축을 따라 양쪽 둑마루 너머까지, 다리 하류 쪽 40 m 평행선) — base vs 새 땅
#  python -I -X utf8 scripts/seoul/terrain/river_bridge_xsec.py <grid.npz> <outPrefix>   → <outPrefix>-1.png …
import sys, os, json, math
import numpy as np
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from river_common import *
import shapely, pickle
from shapely.ops import unary_union
from river_xsec import run as xrun
gp, pre = sys.argv[1], sys.argv[2]
HAN = ['행주대교', '방화대교', '가양대교', '월드컵대교', '성산대교', '양화대교', '당산철교', '서강대교', '마포대교', '원효대교', '한강철교', '한강대교', '동작대교', '반포대교', '한남대교', '동호대교', '성수대교', '영동대교', '청담대교', '잠실대교', '잠실철교', '올림픽대교', '천호대교', '광진교', '구리암사대교', '강동대교']
g = pickle.load(open(os.path.join(RWORK, 'han_geom.pkl'), 'rb')); HM = g['HW'].intersection(g['HANP'].buffer(40))
by = {}
for k, gg, a in c5k('N3A_A0070000'):
    nm = (a.get('NAME', '') or '').strip()
    if nm not in HAN: continue
    p = poly_from_rings(gg)
    if p is not None and p.intersects(HM): by.setdefault(nm, []).append(p)
secs = []
for nm in HAN:
    if nm not in by: continue
    U = unary_union(by[nm]); r = U.minimum_rotated_rectangle; c = np.asarray(r.exterior.coords)[:4]
    e = [np.linalg.norm(c[(i + 1) % 4] - c[i]) for i in range(4)]; i = int(np.argmax(e))
    a, b = c[i], c[(i + 1) % 4]; u = (b - a) / np.linalg.norm(b - a); n = np.array([-u[1], u[0]])
    mid = (a + b) / 2 + n * (np.min(e) / 2 + 40)            # 다리 옆 40 m (상판 밖)
    L = max(e) / 2 + 250
    pa, pb = mid - u * L, mid + u * L
    if pa[1] > pb[1]: pa, pb = pb, pa                        # 북(−z) → 남
    if pa[1] < pb[1]: pa, pb = pa, pb
    secs.append(f'{pa[0]:.0f},{pa[1]:.0f},{pb[0]:.0f},{pb[1]:.0f},{nm} 옆 40 m (북→남)')
for k in range(0, len(secs), 5):
    xrun(f'{pre}-{k // 5 + 1}.png', gp, secs[k:k + 5])
print(len(secs), 'sections')

# 지천 HRFCO 수위표 (실시간 한 시점) ↔ v1 / v2 수위 (terrain-river, 2026-12-14)
#  관측소 = 이름의 다리 (NGII A0070000 면 가운데). 다리 둘레 60 m 안 물 마디 수위 가운데값과 비교.
#  python -I -X utf8 scripts/seoul/terrain/river_gauges.py <v2.npz> <v1.npz>
import sys, os, json, math
import numpy as np
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from river_common import *
import shapely
from shapely.geometry import LineString, Point
v2p, v1p = sys.argv[1], sys.argv[2]
V2 = np.load(v2p); V1 = np.load(v1p)
rt = json.load(open(os.path.join(RWORK, 'hrfco/gauge-levels.json'), encoding='utf8'))['stations']
br = json.load(open(os.path.join(RWORK, 'hrfco/gauge-bridges.json'), encoding='utf8'))
riv = [(LineString(P), (a.get('NAME', '') or '').strip()) for k, g, a in c5k('N3L_E0020000') for P in g if len(P) >= 2]
def near_level(V, x, z, r=60):
    vals = []
    for tx in range(math.floor((x - r) / 1000), math.floor((x + r) / 1000) + 1):
        for tz in range(math.floor((z - r) / 1000), math.floor((z + r) / 1000) + 1):
            k = f'{tx}_{tz}'
            if k not in V.files: continue
            A = V[k]; xs = tx * 1000 + np.arange(201) * 5.0; zs = tz * 1000 + np.arange(201) * 5.0
            X, Z = np.meshgrid(xs, zs); m = np.isfinite(A) & (np.hypot(X - x, Z - z) <= r)
            vals += list(A[m])
    return (float(np.median(vals)) + DATUM, len(vals)) if vals else (None, 0)
out = []
for nm, cs in br.items():
    x, z = cs[0]
    l2, n2 = near_level(V2, x, z); l1, n1 = near_level(V1, x, z)
    d = [(LineString.distance(l, Point(x, z)), n) for l, n in riv if n]
    rn = min(d)[1] if d else ''
    g = rt.get(nm)
    out.append(dict(gauge=nm, river=rn, gaugeEL=g, v1EL=round(l1, 2) if l1 is not None else None, v2EL=round(l2, 2) if l2 is not None else None,
                    v1minusGauge=round(l1 - g, 2) if l1 is not None and g is not None else None, v2minusGauge=round(l2 - g, 2) if l2 is not None and g is not None else None, waterNodes=n2))
json.dump(dict(src='HRFCO 실시간 한 시점 (realtime-20261214.json) — 평상시 중앙값 아님', rows=out), open(os.path.join(ROOT, 'refs/terrain/river/gauges-v2.json'), 'w', encoding='utf8'), ensure_ascii=False, indent=1)
for o in out: print(o)

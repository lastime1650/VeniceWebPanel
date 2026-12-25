# 공용 땅 높이 H(x,z) (public/seoul-ground 타일, y = 고도 − datum) — 쌍선형, 타일 캐시
import math, json, numpy as np, sys, os
sys.path.insert(0, 'C:/VeniceWeb/scripts/seoul/terrain')
from tileread import read_tile
# GROUND_DIR: 다른 지형 타일 (예: 하천 바닥 낮추기 전 data/seoul/ground/work/base-hdfit — 수면 높이는 이것에서만, 지형 세션과 약속 2026-12-12)
DIR = os.environ.get('GROUND_DIR', 'C:/VeniceWeb/public/seoul-ground')
DATUM = json.load(open('C:/VeniceWeb/public/seoul-ground/index.json', encoding='utf8'))['datum']   # datum 은 공개 index (고정 29.24)
_c = {}
def _t(tx, tz):
    k = (tx, tz)
    if k not in _c:
        try: _c[k] = read_tile(f'{DIR}/{tx}_{tz}.bin')
        except FileNotFoundError: _c[k] = None
    return _c[k]
def H(x, z):
    x = np.atleast_1d(np.asarray(x, float)); z = np.atleast_1d(np.asarray(z, float))
    out = np.full(x.shape, np.nan)
    tx = np.floor(x / 1000).astype(int); tz = np.floor(z / 1000).astype(int)
    for k in set(zip(tx.tolist(), tz.tolist())):
        t = _t(*k)
        if t is None: continue
        ox, oz, n, st, h = t
        m = (tx == k[0]) & (tz == k[1])
        u = np.clip((x[m] - ox) / st, 0, n - 1.001); v = np.clip((z[m] - oz) / st, 0, n - 1.001)
        i = u.astype(int); j = v.astype(int); fu = u - i; fv = v - j
        out[m] = (h[j, i] * (1 - fu) * (1 - fv) + h[j, i + 1] * fu * (1 - fv) + h[j + 1, i] * (1 - fu) * fv + h[j + 1, i + 1] * fu * fv)
    return out

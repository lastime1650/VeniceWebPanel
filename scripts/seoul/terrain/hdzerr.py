# HD 링크 Z 오류 목록 (오케스트레이터 2026-12-14): 지상 HD 링크(sk≠1, 덮임 비트 1·2·4 밖)의 중앙 (HD 노면 − 0.10 − r2 땅) 이 |> 10 m| 인 것 →
#  data/seoul/ground/work/hd-z-errors.json. 그중 hd-roads 가 다리·램프 판(cls 1/3)을 HD Z 로 띄워 그리는 것(판 y − 땅 > 0.85 = DECK_E) 을 셈.
import sys, json, numpy as np
sys.path.insert(0, 'scripts/seoul/terrain'); sys.path.insert(0, 'scripts/seoul/hdroads'); import stamp
from decode import read_tile
W = 'data/seoul/ground/work'; X0, Z0, S = -32000, -30000, 5.0
G = np.load(f'{W}/v3-global-r2.f32.npy', mmap_mode='r')
def gb(xx, zz):
    fx = (xx - X0) / S; fz = (zz - Z0) / S; i = np.floor(fx).astype(int); j = np.floor(fz).astype(int); a = fx - i; b = fz - j
    return (G[j, i] * (1 - a) + G[j, i + 1] * a) * (1 - b) + (G[j + 1, i] * (1 - a) + G[j + 1, i + 1] * a) * b
H = np.load(f'{W}/hdmap_pts.npz'); bt = np.load(f'{W}/hd_cover_bits.npy'); k = (H['sk'] != 1) & ((bt & 7) == 0)
x, z, h, lid = H['x'][k].astype(float), H['z'][k].astype(float), H['h'][k].astype(float), H['lid'][k]
from scipy.spatial import cKDTree
P = np.load(f'{W}/ngii_pts.npz'); dk = ~np.load(f'{W}/ngii_drop.npy'); PT = cKDTree(np.c_[P['x'][dk], P['z'][dk]]); PH = P['h'][dk]
ul, inv = np.unique(lid, return_inverse=True)
med = np.array([np.median(r[inv == q]) for q in range(len(ul))]) if len(ul) < 0 else None
o = np.argsort(inv); bounds = np.searchsorted(inv[o], np.arange(len(ul) + 1))
# 기준 땅 = 링크 둘레 30 m NGII 점 가운데값 (3 점 넘으면), 아니면 r2 땅 — r2 는 그 링크를 따라 일부 들려 있을 수 있음
cen = np.array([[np.mean(x[o[bounds[q]:bounds[q + 1]]]), np.mean(z[o[bounds[q]:bounds[q + 1]]])] for q in range(len(ul))])
# (2026-12-14 오케스트레이터) 기준 = 링크 양옆 10 m 띠 NGII: 링크 꼭짓점마다 10 m 안 NGII 점의 높이 − 그 꼭짓점 HD 의 가운데값 (가파른 비탈에서 30 m 가운데값이 비탈 위를 잡던 것)
med = np.full(len(ul), np.nan); nref = np.zeros(len(ul), int)
for q in range(len(ul)):
    m = o[bounds[q]:bounds[q + 1]]; L = PT.query_ball_point(np.c_[x[m], z[m]], 10.0); dd = []
    for v, l in zip(m, L):
        if l: dd.append(h[v] - 0.10 - np.median(PH[l]))
    if len(dd) >= 3: med[q] = np.median(dd); nref[q] = len(dd)
fb = ~np.isfinite(med); med[fb] = np.array([np.median(h[o[bounds[q]:bounds[q + 1]]]) - 0.10 for q in np.flatnonzero(fb)]) - gb(cen[fb, 0], cen[fb, 1])
bad = np.flatnonzero(np.abs(med) > 10)
idx = json.load(open('public/seoul-hdroads/index.json', encoding='utf8')); tiles = {}
def deck_lift(px, pz):   # 그 자리 hd-roads 판(cls 1/3) 꼭짓점 중 가장 가까운 것의 y − 땅 (없으면 None)
    key = f'{int(np.floor(px / 1000))}_{int(np.floor(pz / 1000))}'
    if key not in tiles:
        try: tiles[key] = read_tile(f'public/seoul-hdroads/{key}.bin', idx)
        except Exception: tiles[key] = None
    t = tiles[key]
    if not t: return None
    polys = t[1] if isinstance(t, tuple) else t.get('polys')
    best = None
    for pg in polys:
        if pg['cls'] not in (1, 3): continue
        for R, Y in zip(pg['rings'], pg['y']):
            if Y is None: continue
            d = np.hypot(R[:, 0] - px, R[:, 1] - pz); q = int(np.argmin(d))
            if d[q] < 8 and np.isfinite(Y[q]) and (best is None or d[q] < best[0]): best = (float(d[q]), float(Y[q]))
    return None if best is None else best[1] + 29.24 - float(gb(np.array([px]), np.array([pz]))[0])
out = []
for q in bad:
    m = o[bounds[q]:bounds[q + 1]]; cx, cz = float(np.mean(x[m])), float(np.mean(z[m]))
    lift = deck_lift(cx, cz)
    out.append(dict(lid=int(ul[q]), n=int(len(m)), x=round(cx, 1), z=round(cz, 1), medResidual=round(float(med[q]), 2), hdZ=round(float(np.median(h[m])), 2), deckLift=None if lift is None else round(lift, 2), floating=bool(lift is not None and lift > 0.85)))
rep = dict(ground=stamp.raster(f'{W}/v3-global-r2.f32.npy', 'data/seoul/ground/stage/base-r2'), rule='지상 HD 링크(sk≠1, 덮임 비트 1·2·4 밖): 꼭짓점마다 (HD − 0.10 − 10 m 안 NGII 가운데값) 의 링크 가운데값 |> 10 m| (10 m 띠 NGII 가 3 꼭짓점 미만이면 r2 땅); floating = 그 자리 hd-roads cls 1/3 판 꼭짓점 y − 땅 > 0.85 (DECK_E)',
           links=len(out), above=sum(1 for d in out if d['medResidual'] > 0), below=sum(1 for d in out if d['medResidual'] < 0), floating=sum(1 for d in out if d['floating']), list=sorted(out, key=lambda d: -abs(d['medResidual'])))
json.dump(rep, open(f'{W}/hd-z-errors.json', 'w', encoding='utf8'), ensure_ascii=False, indent=0)
print({kk: vv for kk, vv in rep.items() if kk not in ('list', 'ground')}); print([ (d['lid'], d['x'], d['z'], d['medResidual'], d['deckLift']) for d in rep['list'][:12]])

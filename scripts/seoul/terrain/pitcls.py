# 구덩이 덩이 분류: pits.py 와 같은 규칙으로 r 판 한 장의 구덩이 마디를 찾고 덩이마다 (자료 거리, 물 가까움, 깊이) 로 나눔
import os
import sys, json, numpy as np
sys.path.insert(0, 'scripts/seoul/terrain'); import stamp
BASE = next((a.split('=', 1)[1] for a in sys.argv if a.startswith('--base=')), None)   # 이 한 장이 든 땅 폴더 (판 표시)
from scipy import ndimage as nd
from scipy.spatial import cKDTree
W = 'data/seoul/ground/work'; X0, Z0, S = -32000, -30000, 5.0; TH = 5.0; R = 10
G = np.load(sys.argv[1], mmap_mode='r'); NZ, NX = G.shape
P = np.load(f'{W}/ngii_pts.npz'); dk = ~np.load(f'{W}/ngii_drop.npy'); H = np.load(f'{W}/hdmap_pts.npz'); kp = H['sk'] != 1
X = np.r_[P['x'][dk], H['x'][kp]]; Z = np.r_[P['z'][dk], H['z'][kp]]; Y = np.r_[P['h'][dk], H['h'][kp] - 0.1].astype(np.float32)
i = np.round((X - X0) / S).astype(int); j = np.round((Z - Z0) / S).astype(int); ok = (i >= 0) & (j >= 0) & (i < NX) & (j < NZ)
D0 = np.full((NZ, NX), np.inf, np.float32); np.minimum.at(D0, (j[ok], i[ok]), Y[ok]); HAS = np.isfinite(D0)
DM = np.full_like(D0, np.inf)
for h in range(R + 1):
    w = int(np.floor(np.sqrt(R * R - h * h))); a = nd.minimum_filter1d(D0, 2 * h + 1, axis=0); a = nd.minimum_filter1d(a, 2 * w + 1, axis=1); np.minimum(DM, a, out=DM); del a
del D0
WL = np.load(os.environ.get('DTM_WL', 'data/seoul/ground/river/water_level.npz')); WD = np.load(f'{W}/water_drop.npz')
WET = np.zeros((NZ, NX), bool); RAW = np.zeros((NZ, NX), bool)
for k in WL.files:
    if k.startswith('cls') or not k.replace('-', '').replace('_', '').isdigit(): continue
    a = WL[k]; m = ~np.isnan(a); tx, tz = map(int, k.split('_')); gi = int((tx * 1000 - X0) / S); gj = int((tz * 1000 - Z0) / S)
    if gi < 0 or gj < 0 or gi + 201 > NX or gj + 201 > NZ: continue
    RAW[gj:gj + 201, gi:gi + 201] |= m
    WET[gj:gj + 201, gi:gi + 201] |= (m & ~WD[k]) if k in WD.files else m
pit = np.zeros((NZ, NX), bool)
for j0 in range(0, NZ, 1000): pit[j0:j0 + 1000] = np.isfinite(DM[j0:j0 + 1000]) & (np.asarray(G[j0:j0 + 1000]) < DM[j0:j0 + 1000] - TH) & ~WET[j0:j0 + 1000]
lab, n = nd.label(pit, np.ones((3, 3))); objs = nd.find_objects(lab)
# 자료 거리: HAS 마디까지 거리 (마디 단위)
dist = nd.distance_transform_edt(~HAS) * S if NZ * NX < 2e8 else None
rawnear = nd.binary_dilation(RAW, iterations=6)
# 1:5,000 하천중심선 (N3L_E0020000) 격자 → 30 m 안
from river_common import c5k
import dem90
STR = np.zeros((NZ, NX), bool)
for kind, parts, _ in c5k('N3L_E0020000'):
    for q in parts:
        L = np.hypot(*np.diff(q, axis=0).T).sum() if len(q) > 1 else 0; n_ = max(2, int(L / 2.5))
        xs_ = np.interp(np.linspace(0, len(q) - 1, n_), np.arange(len(q)), q[:, 0]); zs_ = np.interp(np.linspace(0, len(q) - 1, n_), np.arange(len(q)), q[:, 1])
        ii_ = np.round((xs_ - X0) / S).astype(int); jj_ = np.round((zs_ - Z0) / S).astype(int); ok_ = (ii_ >= 0) & (jj_ >= 0) & (ii_ < NX) & (jj_ < NZ); STR[jj_[ok_], ii_[ok_]] = True
STRN = nd.binary_dilation(STR, iterations=6)
GG = np.load(f'{W}/ground.npy', mmap_mode='r'); RB = np.load(f'{W}/ngii_bias50_w.npy')
def prior_at(jj, ii):   # dtm2 glo_prior 와 같은 식 (GLO-30 10 m 격자 + 50 m 치우침)
    Xn = X0 + ii * S; Zn = Z0 + jj * S
    return nd.map_coordinates(np.asarray(GG), [(Zn - Z0) / 10, (Xn - X0) / 10], order=1, mode='nearest') + nd.map_coordinates(RB, [(Zn - Z0) / 50, (Xn - X0) / 50], order=1, mode='nearest')
rows = []
for c, sl in enumerate(objs, 1):
    m = lab[sl] == c; g = np.asarray(G[sl])[m]; dm = DM[sl][m]; dd = dist[sl][m]
    jj, ii = np.nonzero(m); pr = prior_at(jj + sl[0].start, ii + sl[1].start); glo = float(np.median(g - pr))
    d90 = dem90.sample(X0 + (ii + sl[1].start) * S, Z0 + (jj + sl[0].start) * S); gloVs90 = float(np.nanmedian(pr - d90)) if np.isfinite(d90).any() else None
    gVs90 = float(np.nanmedian(g - d90)) if np.isfinite(d90).any() else None; stream = bool(STRN[sl][m].any())
    rows.append(dict(n=int(m.sum()), depth=float(np.max(dm - g)), dataDistMed=float(np.median(dd)), dataDistMax=float(dd.max()), nearWaterRaw=bool(rawnear[sl][m].any()), minusGLO=glo, gloMinus90=gloVs90, gMinus90=gVs90, stream=stream,
                     x=X0 + (sl[1].start + sl[1].stop) / 2 * S, z=Z0 + (sl[0].start + sl[0].stop) / 2 * S))
gap = lambda r: not r['nearWaterRaw'] and r['dataDistMed'] > 30
sup = lambda r: r['stream'] or (r['gloMinus90'] is not None and abs(r['gloMinus90']) <= 5) or (r['gMinus90'] is not None and r['gMinus90'] >= -5)
cls = {'nearRawWater': [r for r in rows if r['nearWaterRaw']],
       'dataGap_supported(stream | GLO≈DEM90±5 | ground ≥ DEM90−5)': [r for r in rows if gap(r) and sup(r)],
       'dataGap_belowDEM90>5': [r for r in rows if gap(r) and not sup(r)],
       'other(data ≤30 m)': [r for r in rows if not r['nearWaterRaw'] and r['dataDistMed'] <= 30]}
out = {k: dict(clusters=len(v), nodes=sum(r['n'] for r in v), top=sorted(v, key=lambda r: -r['n'] * r['depth'])[:15]) for k, v in cls.items()}
json.dump(rows, open(sys.argv[2].replace('.json', '.rows.json'), 'w', encoding='utf8'))
out['ground'] = stamp.raster(sys.argv[1], BASE); json.dump(out, open(sys.argv[2], 'w', encoding='utf8'), indent=0)
for k, v in out.items():
    if k == 'ground': continue
    print(k, v.get('clusters'), v['nodes'], [(round(r['x']), round(r['z']), r['n'], round(r['depth'], 1), round(r['dataDistMed']), round(r['minusGLO'], 1), r['gloMinus90'] and round(r['gloMinus90'], 1), r['stream']) for r in v['top'][:5]])

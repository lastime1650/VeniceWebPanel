# 자료 없는 깊은 구덩이: 마디 높이 < (50 m 안 모든 자료의 최솟값) − 5 m 인 마디 덩이 수 (기준 0). 물 마디는 따로 (수위 − 땅 > 5 m).
# 자료 = NGII 표고점·등고선 꼭짓점(ngii_drop 뺀 것) + 지상 HD 노면 −0.10 (sk≠1). 50 m 원판 (첫 판의 ±50 m 정사각은 모서리 70 m 자료로 산비탈을 구덩이로 셌음 → 고침).
# 쓰기: python pits.py <raster.npy> <out.json>   (raster = dtm2 assemble 한 장, 정표고 5 m, X0 −32000 Z0 −30000)
import os
import sys, json, numpy as np
sys.path.insert(0, 'scripts/seoul/terrain'); import stamp
BASE = next((a.split('=', 1)[1] for a in sys.argv if a.startswith('--base=')), None)   # 이 한 장이 든 땅 폴더 (판 표시)
from scipy import ndimage as nd
W = 'data/seoul/ground/work'; X0, Z0, S = -32000, -30000, 5.0; TH = 5.0; R = 10
G = np.load(sys.argv[1], mmap_mode='r'); NZ, NX = G.shape; out = sys.argv[2]
P = np.load(f'{W}/ngii_pts.npz'); dk = ~np.load(f'{W}/ngii_drop.npy'); H = np.load(f'{W}/hdmap_pts.npz'); kp = H['sk'] != 1
X = np.r_[P['x'][dk], H['x'][kp]]; Z = np.r_[P['z'][dk], H['z'][kp]]; Y = np.r_[P['h'][dk], H['h'][kp] - 0.1].astype(np.float32)
i = np.round((X - X0) / S).astype(int); j = np.round((Z - Z0) / S).astype(int); ok = (i >= 0) & (j >= 0) & (i < NX) & (j < NZ)
DM = np.full((NZ, NX), np.inf, np.float32); np.minimum.at(DM, (j[ok], i[ok]), Y[ok])
# 50 m 원판 = 직사각형 [−w(h), w(h)] × [−h, h] (h = 0..R, w = ⌊√(R² − h²)⌋) 들의 합집합 → 각 직사각형 최솟값(분리 가능)의 최솟값
D0 = DM; DM = np.full_like(D0, np.inf)
for h in range(R + 1):
    w = int(np.floor(np.sqrt(R * R - h * h))); a = nd.minimum_filter1d(D0, 2 * h + 1, axis=0); a = nd.minimum_filter1d(a, 2 * w + 1, axis=1); np.minimum(DM, a, out=DM); del a
del D0
# 물 마디 (water_drop 뺀 뒤) — 해법과 같은 판
WL = np.load(os.environ.get('DTM_WL', 'data/seoul/ground/river/water_level.npz')); WD = np.load(f'{W}/water_drop.npz') if 'nodrop' not in sys.argv else None
WM = np.full((NZ, NX), np.nan, np.float32)
for k in WL.files:
    if k.startswith('cls') or not k.replace('-', '').replace('_', '').isdigit(): continue
    a = WL[k].copy()
    if WD is not None and k in WD.files: a[WD[k]] = np.nan
    tx, tz = map(int, k.split('_')); gi = int((tx * 1000 - X0) / S); gj = int((tz * 1000 - Z0) / S)
    if gi < 0 or gj < 0 or gi + 201 > NX or gj + 201 > NZ: continue
    sub = WM[gj:gj + 201, gi:gi + 201]; m = ~np.isnan(a); sub[m] = a[m] + 29.24
wet = ~np.isnan(WM)
res = {}
for name, mask in (('land', ~wet), ('water', wet)):
    pit = np.zeros((NZ, NX), bool)
    for j0 in range(0, NZ, 1000):
        g = np.asarray(G[j0:j0 + 1000]); dm = DM[j0:j0 + 1000]
        if name == 'land': pit[j0:j0 + 1000] = np.isfinite(dm) & (g < dm - TH) & mask[j0:j0 + 1000]
        else: pit[j0:j0 + 1000] = (g < WM[j0:j0 + 1000] - TH) & mask[j0:j0 + 1000]
    lab, n = nd.label(pit, np.ones((3, 3))); L = []
    if n:
        sz = nd.sum(pit, lab, range(1, n + 1)); cj = nd.center_of_mass(pit, lab, range(1, n + 1))
        for q in np.argsort(-sz)[:200]:
            jj, ii = cj[q]; jj, ii = int(round(jj)), int(round(ii))
            L.append(dict(n=int(sz[q]), x=X0 + ii * S, z=Z0 + jj * S, g=round(float(G[jj, ii]), 2), dataMin50=round(float(DM[jj, ii]), 2) if np.isfinite(DM[jj, ii]) else None))
    res[name] = dict(clusters=int(n), nodes=int(pit.sum()), top=L)
    print(name, 'clusters', n, 'nodes', int(pit.sum()), L[:5])
json.dump(dict(ground=stamp.raster(sys.argv[1], BASE), src=sys.argv[1], rule=f'node < min(data within {R*S:.0f} m disk) − {TH} m (land); ground < water level − {TH} m (water)', **res), open(out, 'w', encoding='utf8'), ensure_ascii=False, indent=0)

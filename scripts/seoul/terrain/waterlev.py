# 모든 물 마디: 수위 vs 25 m 안 땅 자료 10 백분위. 회랑 밖 / 안, 좁음(3×3 열림에 사라짐) / 넓음 별로 집계
import numpy as np, json
from scipy import ndimage as nd
from scipy.spatial import cKDTree
W = 'data/seoul/ground/work'
P = np.load(f'{W}/ngii_pts.npz'); dk = ~np.load(f'{W}/ngii_drop.npy'); H = np.load(f'{W}/hdmap_pts.npz'); kp = H['sk'] != 1
X = np.r_[P['x'][dk], H['x'][kp]]; Z = np.r_[P['z'][dk], H['z'][kp]]; Y = np.r_[P['h'][dk], H['h'][kp] - 0.1]; T = cKDTree(np.c_[X, Z])
CC = np.load('data/seoul/ground/river/all_corridor.npz'); CM = CC['C'].astype(bool); CX0, CZ0 = int(CC['x0']), int(CC['z0'])
WL = np.load('data/seoul/ground/river/water_level.npz'); rows = []
for k in WL.files:
    if k.startswith('cls') or not k.replace('-', '').replace('_', '').isdigit(): continue
    A = WL[k]; M = ~np.isnan(A)
    if not M.any(): continue
    tx, tz = map(int, k.split('_')); op = nd.binary_opening(M, np.ones((3, 3)))
    jj, ii = np.nonzero(M); xs = tx * 1000 + ii * 5.; zs = tz * 1000 + jj * 5.; lev = A[jj, ii] + 29.24
    sub = np.arange(len(xs))[::3]   # 1/3 표본
    nb = T.query_ball_point(np.c_[xs[sub], zs[sub]], 25)
    lo = np.array([np.percentile(Y[l], 10) if len(l) >= 3 else np.nan for l in nb])
    ci = ((xs[sub] - CX0) / 5).astype(int); cj = ((zs[sub] - CZ0) / 5).astype(int); ok = (ci >= 0) & (cj >= 0) & (ci < CM.shape[1]) & (cj < CM.shape[0])
    cor = np.zeros(len(sub), bool); cor[ok] = CM[cj[ok], ci[ok]]
    cls = WL['cls' + k][jj[sub], ii[sub]] if 'cls' + k in WL.files else np.zeros(len(sub), np.int8)
    rows.append(np.c_[xs[sub], zs[sub], lev[sub], lo, cor, op[jj[sub], ii[sub]], cls])
R = np.vstack(rows); g = R[:, 3] - R[:, 2]; has = np.isfinite(g)
print('sampled water nodes', len(R), 'with land data within 25 m', has.sum())
for cor in (0, 1):
    for wide in (0, 1):
        m = has & (R[:, 4] == cor) & (R[:, 5] == wide)
        if m.any(): print('corridor' if cor else 'outside ', 'wide' if wide else 'thin', 'n', m.sum(), 'gap>2', (g[m] > 2).sum(), 'gap>5', (g[m] > 5).sum(), 'gap>20', (g[m] > 20).sum(), 'cls', dict(zip(*[a.tolist() for a in np.unique(R[m & (g > 5), 6], return_counts=True)])))
np.save(f'{W}/waterlev-check.npy', R)

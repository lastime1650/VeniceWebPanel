# 회랑 창 hillshade 전후 + NGII 점 + 회랑 경계: python -I -X utf8 scripts/seoul/terrain/river_hill.py <grid.npz> <out.png> x0 z0 x1 z1
import sys, os
import numpy as np
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from river_common import *
import matplotlib; matplotlib.use('Agg'); import matplotlib.pyplot as plt
plt.rcParams['font.family'] = 'Malgun Gothic'; plt.rcParams['axes.unicode_minus'] = False
gp, out = sys.argv[1], sys.argv[2]; x0, z0, x1, z1 = map(float, sys.argv[3:7])
d = np.load(gp); G = Grid(float(d['x0']), float(d['z0']), float(d['x1']), float(d['z1']))
j0, i0 = G.ij(x0, z0); j1, i1 = G.ij(x1, z1)
Np = np.load(os.path.join(ROOT, 'data/seoul/ground/work/ngii_pts.npz'))
m = (Np['x'] > x0) & (Np['x'] < x1) & (Np['z'] > z0) & (Np['z'] < z1)
fig, axs = plt.subplots(1, 2, figsize=(20, 10 * (z1 - z0) / (x1 - x0) + 1))
for ax, key, tt in ((axs[0], 'B', '지금 땅 (base)'), (axs[1], 'NEW', '새 땅 (v2)')):
    A = np.nan_to_num(d[key][j0:j1, i0:i1].astype(float), nan=0)
    gz, gx = np.gradient(A, G.S)
    hs = np.clip(0.55 + 0.9 * (-gx * 0.7 + gz * 0.7) / np.sqrt(1 + gx ** 2 + gz ** 2), 0, 1)
    ax.imshow(hs, cmap='gray', extent=(x0, x1, z1, z0), vmin=0, vmax=1)
    cs = ax.contour(np.linspace(x0, x1, A.shape[1]), np.linspace(z0, z1, A.shape[0]), A + DATUM, levels=np.arange(0, 40, 0.5), linewidths=0.4, cmap='viridis')
    ax.contour(np.linspace(x0, x1, A.shape[1]), np.linspace(z0, z1, A.shape[0]), d['C'][j0:j1, i0:i1].astype(float), levels=[0.5], colors='orange', linewidths=1.2)
    ax.contour(np.linspace(x0, x1, A.shape[1]), np.linspace(z0, z1, A.shape[0]), d['W'][j0:j1, i0:i1].astype(float), levels=[0.5], colors='blue', linewidths=1.0)
    k = Np['kind'][m] == 1
    ax.plot(Np['x'][m][~k], Np['z'][m][~k], ',', color='r', ms=1)
    ax.scatter(Np['x'][m][k], Np['z'][m][k], s=8, c='yellow', edgecolors='k', linewidths=0.3)
    ax.set_title(tt + ' — 0.5 m 등고선, 노란 점 = 표고점, 빨강 = 등고선 꼭짓점, 주황 = 회랑, 파랑 = 물'); ax.set_xlim(x0, x1); ax.set_ylim(z1, z0)
plt.tight_layout(); plt.savefig(out, dpi=70); print('saved', out)

# 지천 종단면 그림: 중심선 따라 수위(water_level.npz) vs 둘레 60 m NGII 점 (등고선 ·, 표고점 ●) vs base 땅
#  python -I -X utf8 scripts/seoul/terrain/river_profile_plot.py <out.png> 이름1 이름2 …
import sys, os, json
import numpy as np
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from river_common import *
from river_levels import rivers
from scipy.spatial import cKDTree
import matplotlib; matplotlib.use('Agg'); import matplotlib.pyplot as plt
plt.rcParams['font.family'] = 'Malgun Gothic'; plt.rcParams['axes.unicode_minus'] = False
out = sys.argv[1]; names = sys.argv[2:]
Z = np.load(os.path.join(RWORK, 'water_level.npz')); RV = rivers()
Np = np.load(os.path.join(ROOT, 'data/seoul/ground/work/ngii_pts.npz'))
fig, axs = plt.subplots(len(names), 1, figsize=(18, 3.6 * len(names)), squeeze=False)
for ax, nm in zip(axs[:, 0], names):
    ln = RV[nm][0]; ss = np.arange(0, ln.length, 5.0); P = np.array([ln.interpolate(s).coords[0] for s in ss])
    lv = np.full(len(P), np.nan)
    for a, (x, z) in enumerate(P):
        k = f'{int(np.floor(x / 1000))}_{int(np.floor(z / 1000))}'
        if k not in Z.files: continue
        t = Z[k]; j = int(round((z - np.floor(z / 1000) * 1000) / 5)); i = int(round((x - np.floor(x / 1000) * 1000) / 5))
        blk = t[max(0, j - 3):j + 4, max(0, i - 3):i + 4]
        if np.isfinite(blk).any(): lv[a] = np.nanmedian(blk)
    b = (Np['x'] > P[:, 0].min() - 60) & (Np['x'] < P[:, 0].max() + 60) & (Np['z'] > P[:, 1].min() - 60) & (Np['z'] < P[:, 1].max() + 60)
    d, k = cKDTree(P).query(np.c_[Np['x'][b], Np['z'][b]], distance_upper_bound=40)
    ok = np.isfinite(d); h = Np['h'][b][ok]; kk = Np['kind'][b][ok]; sk = ss[k[ok]]
    ax.plot(sk[kk == 0], h[kk == 0], '.', color='0.6', ms=1.5, label='등고선 꼭짓점 (중심선 40 m 안)')
    ax.plot(sk[kk == 1], h[kk == 1], 'o', color='darkgreen', ms=3, label='표고점')
    ax.plot(ss, lv + DATUM, 'b-', lw=1.5, label='수위 (river_levels)')
    ax.set_title(f'{nm}  길이 {ln.length:.0f} m  [EL m]'); ax.grid(alpha=.3); ax.legend(fontsize=7)
    ax.set_ylim(np.nanmin(lv + DATUM) - 3, np.nanmax(lv + DATUM) + 15)
plt.tight_layout(); plt.savefig(out, dpi=65); print('saved', out)

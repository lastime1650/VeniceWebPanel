# 지정 지점 항공 시트 (물 외곽·NGII 점 값·수위) — python -I -X utf8 river_spot_sheet.py <levels.npz> <out.jpg> "lat,lon,title;lat,lon,title;..." [R=60]
import sys, os, math
import numpy as np
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__))); sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'rapid'))
from river_common import *
from river_view import aerial
import pickle, shapely
import matplotlib; matplotlib.use('Agg'); import matplotlib.pyplot as plt
plt.rcParams['font.family'] = 'Malgun Gothic'; plt.rcParams['axes.unicode_minus'] = False
V = np.load(sys.argv[1]); out = sys.argv[2]; pts = [q.split(',') for q in sys.argv[3].split('@')]; R = float(sys.argv[4]) if len(sys.argv) > 4 else 60
Np = np.load(os.path.join(ROOT, 'data/seoul/ground/work/ngii_pts.npz')); WP = pickle.load(open(os.path.join(RWORK, 'water_polys.pkl'), 'rb'))['W']
fig, axs = plt.subplots(1, len(pts), figsize=(5.5 * len(pts), 5.8), squeeze=False)
for ax, (la, lo, tt) in zip(axs[0], pts):
    x, z = xz(float(la), float(lo))
    try: ax.imshow(aerial(x - R, z - R, x + R, z + R, res=0.3), extent=(x - R, x + R, z + R, z - R))
    except Exception: ax.set_facecolor('0.8')
    for g in shapely.get_parts(WP.intersection(shapely.box(x - R, z - R, x + R, z + R))):
        if g.geom_type == 'Polygon': xs, zs = g.exterior.xy; ax.plot(xs, zs, 'c-', lw=0.9)
    m = (np.abs(Np['x'] - x) < R) & (np.abs(Np['z'] - z) < R); ax.scatter(Np['x'][m], Np['z'][m], s=3, c=np.where(Np['kind'][m] == 1, 'r', 'y'))
    for a in np.nonzero(m & (Np['kind'] == 1))[0][:30]: ax.text(Np['x'][a], Np['z'][a], f"{Np['h'][a]:.1f}", color='red', fontsize=6)
    vals = []
    for tx in range(math.floor((x - R) / 1000), math.floor((x + R) / 1000) + 1):
        for tz in range(math.floor((z - R) / 1000), math.floor((z + R) / 1000) + 1):
            k = f'{tx}_{tz}'
            if k not in V.files: continue
            A = V[k]; X, Z = np.meshgrid(tx * 1000 + np.arange(201) * 5.0, tz * 1000 + np.arange(201) * 5.0)
            mm = np.isfinite(A) & (np.abs(X - x) < R) & (np.abs(Z - z) < R); vals.append(np.c_[X[mm], Z[mm], A[mm] + DATUM])
    if vals:
        vv = np.vstack(vals)
        if len(vv): sc = ax.scatter(vv[:, 0], vv[:, 1], c=vv[:, 2], s=6, cmap='cool', marker='s', alpha=0.6); plt.colorbar(sc, ax=ax, fraction=0.04)
    ax.plot(x, z, 'm+', ms=14, mew=2); ax.set_xlim(x - R, x + R); ax.set_ylim(z + R, z - R); ax.set_xticks([]); ax.set_yticks([])
    ax.set_title(f'{tt} ({la}, {lo})', fontsize=8)
plt.tight_layout(); plt.savefig(out, dpi=70)

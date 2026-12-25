# 공학 단면 창 평면 그림: 항공(이 PC 캐시) + 회랑 윤곽 + 단면선 + 표고점 값 + 1:5,000 둑·법면·옹벽 선 + 새 땅 − base 색
#  python -I -X utf8 scripts/seoul/terrain/river_sect_view.py <tag> [x0 z0 x1 z1]   (sect-<tag>.npz 필요) → refs/terrain/river/sectview-<tag>.png
import sys, os
import numpy as np
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from river_common import *
from river_view import aerial, layer
import matplotlib; matplotlib.use('Agg'); import matplotlib.pyplot as plt
plt.rcParams['font.family'] = 'Malgun Gothic'; plt.rcParams['axes.unicode_minus'] = False
tag = sys.argv[1]
d = np.load(os.path.join(RWORK, f'sect-{tag}.npz')); G = Grid(float(d['x0']), float(d['z0']), float(d['x1']), float(d['z1']))
x0, z0, x1, z1 = map(float, sys.argv[2:6]) if len(sys.argv) > 5 else (G.x0, G.z0, G.x1, G.z1)
img = aerial(x0, z0, x1, z1, res=2.0)
fig, axs = plt.subplots(1, 2, figsize=(22, 11 * (z1 - z0) / (x1 - x0) + 1))
for ax, mode in zip(axs, ('air', 'diff')):
    ax.imshow(img, extent=(x0, x1, z1, z0))
    ext = (G.x0 - 2.5, G.x1 + 2.5, G.z1 + 2.5, G.z0 - 2.5)
    if mode == 'diff':
        D = np.where(d['C'], d['NEW'] - d['B'], np.nan)
        im = ax.imshow(D, extent=ext, cmap='RdBu_r', vmin=-3, vmax=3, alpha=.75); plt.colorbar(im, ax=ax, fraction=.03, label='공학 단면 − base [m]')
    ax.contour(G.xs(), G.zs(), d['C'].astype(float), [0.5], colors='yellow', linewidths=.8)
    ax.contour(G.xs(), G.zs(), d['W'].astype(float), [0.5], colors='cyan', linewidths=.6)
    for code, col in (('N3L_C0050000', 'red'), ('N3L_F0030000', 'lime'), ('N3L_F0040000', 'magenta')):
        for k, g, r in layer(code):
            for P in g:
                if len(P) < 2 or P[:, 0].max() < x0 or P[:, 0].min() > x1 or P[:, 1].max() < z0 or P[:, 1].min() > z1: continue
                ls = '-' if r.get('UDDI') in ('BKU001', 'SJU001', None, '') or code == 'N3L_F0040000' else '--'
                ax.plot(P[:, 0], P[:, 1], color=col, lw=.7, ls=ls)
    N = np.load(os.path.join(ROOT, 'data/seoul/ground/work/ngii_pts.npz'))
    m = (N['x'] > x0) & (N['x'] < x1) & (N['z'] > z0) & (N['z'] < z1) & (N['kind'] == 1)
    for x, z, h in zip(N['x'][m], N['z'][m], N['h'][m]):
        ax.plot(x, z, 'o', color='orange', ms=3); ax.text(x + 4, z, f'{h:.1f}', color='w', fontsize=6)
    ax.set_xlim(x0, x1); ax.set_ylim(z1, z0)
axs[0].set_title(f'{tag}: 항공 + 회랑(노랑) + 물(하늘) + 둑(빨강, 점선=아랫선) 법면(연두) 옹벽(자홍) + 표고점 EL'); axs[1].set_title('공학 단면 − base')
plt.tight_layout(); out = os.path.join(ROOT, f'refs/terrain/river/sectview-{tag}.png'); plt.savefig(out, dpi=60); print('saved', out)

# 도심 지천 횡단면 (terrain-river, 2026-12-14): 땅(base) · NGII 표고점/등고선 · HD · v1 / v2 수위 · F004 옹벽 · NGII 물 폭 + 항공 조각
#  python -I -X utf8 scripts/seoul/terrain/river_wall_xsec.py <v2.npz> <v1.npz> <base_dir> <out.png> 청계천,도림천,홍제천,양재천,성북천 [per=3]
import sys, os, json, math, pickle
import numpy as np
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'rapid'))
from river_common import *
from river_view import aerial
import shapely
from shapely.geometry import LineString, Point
from shapely.ops import unary_union, linemerge
import matplotlib; matplotlib.use('Agg'); import matplotlib.pyplot as plt
plt.rcParams['font.family'] = 'Malgun Gothic'; plt.rcParams['axes.unicode_minus'] = False
v2p, v1p, bdir, out, names = sys.argv[1:6]; per = int(sys.argv[6]) if len(sys.argv) > 6 else 3
V2 = np.load(v2p); V1 = np.load(v1p)
N = np.load(os.path.join(ROOT, 'data/seoul/ground/work/ngii_pts.npz')); H = np.load(os.path.join(ROOT, 'data/seoul/ground/work/hdmap_pts.npz'))
WP = pickle.load(open(os.path.join(RWORK, 'water_polys.pkl'), 'rb'))['W']; shapely.prepare(WP)
walls = [LineString(P) for k, g, a in c5k('N3L_F0040000') for P in g if len(P) >= 2]; WT = shapely.STRtree(walls)
cl = {}
for k, g, a in c5k('N3L_E0020000'):
    nm = (a.get('NAME', '') or '').strip()
    if nm in names.split(','):
        for P in g:
            if len(P) >= 2: cl.setdefault(nm, []).append(LineString(P))
def lev(V, x, z):
    tx, tz = int(math.floor(x / 1000)), int(math.floor(z / 1000)); k = f'{tx}_{tz}'
    if k not in V.files: return np.nan
    A = V[k]; j = int(round((z - tz * 1000) / 5)); i = int(round((x - tx * 1000) / 5)); b = A[max(0, j - 2):j + 3, max(0, i - 2):i + 3]
    return float(np.nanmedian(b)) + DATUM if np.isfinite(b).any() else np.nan
secs = []
for nm in names.split(','):
    if nm not in cl: continue
    m = linemerge(unary_union(cl[nm])); ln = max(shapely.get_parts(m), key=lambda q: q.length)
    for f in np.linspace(0.2, 0.8, per):
        p = ln.interpolate(f, normalized=True); q = ln.interpolate(min(1, f + 0.002), normalized=True)
        t = np.array([q.x - p.x, q.y - p.y]); t /= np.linalg.norm(t) + 1e-9; n = np.array([-t[1], t[0]])
        secs.append((nm, f, np.array([p.x, p.y]), n))
fig, axs = plt.subplots(len(secs), 2, figsize=(20, 3.6 * len(secs)), gridspec_kw=dict(width_ratios=[3, 1]), squeeze=False)
rows = []
for (ax, axa), (nm, f, c, n) in zip(axs, secs):
    L_ = 70.0; t = np.arange(-L_, L_ + 0.1, 0.5); X = c[0] + n[0] * t; Z = c[1] + n[1] * t
    G = Grid(X.min() - 20, Z.min() - 20, X.max() + 20, Z.max() + 20); Bm = mosaic(bdir, G).astype(float)
    ax.plot(t, G.sample(np.nan_to_num(Bm, nan=-50), X, Z) + DATUM, color='0.4', lw=1.2, label='땅 (base)')
    inw = shapely.contains_xy(WP, X, Z); ax.fill_between(t, -100, 1000, where=inw, color='lightblue', alpha=.35, lw=0, label='NGII 물 면')
    w_ = t[inw]; wwidth = (w_.max() - w_.min()) if len(w_) else 0
    l2 = lev(V2, c[0], c[1]); l1 = lev(V1, c[0], c[1])
    ax.axhline(l1, color='tab:orange', ls='--', lw=1, label=f'v1 수위 {l1:.2f}'); ax.axhline(l2, color='b', lw=1.2, label=f'v2 수위 {l2:.2f}')
    dv = np.array([n[0], n[1]])
    for XX, ZZ, HH, KK, st, lb in ((N['x'], N['z'], N['h'], N['kind'], None, 'NGII'), (H['x'], H['z'], H['h'] - 0.10, None, 'rx', 'HD 노면 − 0.10')):
        mm = (XX > X.min() - 10) & (XX < X.max() + 10) & (ZZ > Z.min() - 10) & (ZZ < Z.max() + 10)
        qq = np.c_[XX[mm] - c[0], ZZ[mm] - c[1]]; ss = qq @ dv; oo = qq @ np.array([-dv[1], dv[0]]); k = np.abs(oo) < 10
        if KK is None: ax.plot(ss[k], HH[mm][k], 'rx', ms=3, label=lb)
        else:
            kk = KK[mm][k]; ax.plot(ss[k][kk == 0], HH[mm][k][kk == 0], 'g.', ms=3, label='등고선'); ax.plot(ss[k][kk == 1], HH[mm][k][kk == 1], 'o', color='darkgreen', ms=5, label='표고점')
    Ls = LineString([(X[0], Z[0]), (X[-1], Z[-1])])
    for h in WT.query(Ls):
        I = walls[h].intersection(Ls)
        for pt in getattr(I, 'geoms', [I]):
            if pt.geom_type == 'Point': ax.axvline(Ls.project(pt) - L_, color='magenta', lw=1, ls='-')
    y0 = np.nanmin(G.sample(np.nan_to_num(Bm, nan=1e3), X, Z)) + DATUM
    ax.set_ylim(min(y0, l1 if np.isfinite(l1) else y0, l2 if np.isfinite(l2) else y0) - 2, max(y0 + 15, (l2 if np.isfinite(l2) else y0) + 4)); ax.grid(alpha=.3)
    la, lo = ll(c[0], c[1])
    ax.set_title(f'{nm} {f:.0%} ({la:.5f}, {lo:.5f}) — NGII 물 폭 {wwidth:.0f} m, 자홍 = F004 옹벽', fontsize=9); ax.legend(fontsize=6, ncol=3, loc='upper right')
    try:
        im = aerial(c[0] - 60, c[1] - 60, c[0] + 60, c[1] + 60, res=0.5)
        axa.imshow(im, extent=(c[0] - 60, c[0] + 60, c[1] + 60, c[1] - 60)); axa.plot(X, Z, 'y-', lw=1)
        axa.set_xlim(c[0] - 60, c[0] + 60); axa.set_ylim(c[1] + 60, c[1] - 60); axa.set_title('항공 (120 m, 노랑 = 단면)', fontsize=8)
    except Exception as e: axa.set_title(f'항공 없음 {e}', fontsize=7)
    rows.append(dict(river=nm, frac=round(f, 2), lat=round(float(la), 5), lon=round(float(lo), 5), ngiiWaterWidth=round(float(wwidth), 1), v1EL=round(l1, 2) if np.isfinite(l1) else None, v2EL=round(l2, 2) if np.isfinite(l2) else None))
plt.tight_layout(); plt.savefig(out, dpi=60); print(json.dumps(rows, ensure_ascii=False))

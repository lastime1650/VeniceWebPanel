# 수위 LP 결과에서 '묶는 점' (하류 역들을 끌어내리는 상한 역) 상위 N 과 항공 판정 시트 (terrain-river, 2026-12-14)
#  python -I -X utf8 scripts/seoul/terrain/river_binders.py <report-stations.npz> <out.json> <sheet.jpg> [N=20]
#  역 상한(U)·고정값을 간선 (하류, 상류) 따라 위에서 아래로 번져, 소프트 하한(둑 − 2.9 / 발치 − 2) 을 못 지키는 역을 끌어내리는 역을 찾는다.
import sys, os, json, collections
import numpy as np
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'rapid'))
from river_common import *
from river_view import aerial
import matplotlib; matplotlib.use('Agg'); import matplotlib.pyplot as plt
plt.rcParams['font.family'] = 'Malgun Gothic'; plt.rcParams['axes.unicode_minus'] = False
src, outj, outi = sys.argv[1:4]; NTOP = int(sys.argv[4]) if len(sys.argv) > 4 else 20
D = np.load(src); LV, U, LO, P, F, NN, part, E, names, pin, xy, SH = [D[k] for k in 'LV U LO P10 FOOT NN part edges names pinlo xy SH'.split()]
n = len(LV)
cap = np.where(np.isfinite(U), U, np.inf); cap = np.where(np.isfinite(pin), np.minimum(cap, pin), cap)
mU = cap.copy(); arg = np.arange(n); d, u = E[:, 0], E[:, 1]
for it in range(8000):
    b = mU[u] < mU[d] - 1e-9
    if not b.any(): break
    dd = d[b]; uu = u[b]; o = np.argsort(-mU[uu]); dd = dd[o]; uu = uu[o]
    mU[dd] = mU[uu]; arg[dd] = arg[uu]
bad = (SH > 0.05) & (NN > 0)
bn = collections.Counter(); bc = collections.Counter()
for k in np.nonzero(bad)[0]: j = int(arg[k]); bn[j] += int(NN[k]); bc[j] += 1
top = sorted(bn.items(), key=lambda kv: -kv[1])[:NTOP]
rows = []
for j, nn in top:
    la, lo = ll(*xy[j])
    rows.append(dict(binder=j, river=str(names[part[j]]) if part[j] >= 0 else '(지류·골짜기)', lat=round(float(la), 5), lon=round(float(lo), 5), x=round(float(xy[j][0]), 1), z=round(float(xy[j][1]), 1),
                     kind='pin' if np.isfinite(pin[j]) else 'cap', capEL=round(float(cap[j] + DATUM), 2), levelEL=round(float(LV[j] + DATUM), 2),
                     bankP10EL=round(float(P[j] + DATUM), 2) if np.isfinite(P[j]) else None, footEL=round(float(F[j] + DATUM), 2) if np.isfinite(F[j]) else None,
                     affectedStations=bc[j], affectedNodes=nn))
json.dump(dict(src=src, shortStations=int(bad.sum()), shortNodes=int(NN[bad].sum()), top=rows), open(outj, 'w', encoding='utf8'), ensure_ascii=False, indent=1)
Np = np.load(os.path.join(ROOT, 'data/seoul/ground/work/ngii_pts.npz')); Hd = np.load(os.path.join(ROOT, 'data/seoul/ground/work/hdmap_pts.npz'))
import pickle, shapely
WP = pickle.load(open(os.path.join(RWORK, 'water_polys.pkl'), 'rb'))['W']
nc = 5; nr = (len(rows) + nc - 1) // nc
fig, axs = plt.subplots(nr, nc, figsize=(4.2 * nc, 4.4 * nr), squeeze=False)
for ax, r in zip(axs.flat, rows):
    x, z = r['x'], r['z']; R = 45
    try:
        im = aerial(x - R, z - R, x + R, z + R, res=0.3); ax.imshow(im, extent=(x - R, x + R, z + R, z - R))
    except Exception as e: ax.set_facecolor('0.8')
    w = WP.intersection(shapely.box(x - R, z - R, x + R, z + R))
    for g in shapely.get_parts(w):
        if g.geom_type == 'Polygon': xs, zs = g.exterior.xy; ax.plot(xs, zs, 'c-', lw=0.8)
    for X, Z, H, c, mk in ((Np['x'], Np['z'], Np['h'], 'y', '.'), (Hd['x'], Hd['z'], Hd['h'] - 0.1, 'r', 'x')):
        m = (np.abs(X - x) < R) & (np.abs(Z - z) < R); ax.scatter(X[m], Z[m], s=4, c=c, marker=mk)
        lowm = m & (np.abs(H - r['capEL'] - 0.2) < 0.3)
        for a in np.nonzero(lowm)[0][:6]: ax.text(X[a], Z[a], f'{H[a]:.1f}', color='orange', fontsize=6)
    ax.plot(x, z, 'm+', ms=12, mew=2)
    ax.set_xlim(x - R, x + R); ax.set_ylim(z + R, z - R); ax.set_xticks([]); ax.set_yticks([])
    ax.set_title(f"{r['river']} {r['kind']} 상한 {r['capEL']} (둑 {r['bankP10EL']})\n하류 {r['affectedStations']} 역 {r['affectedNodes']} 마디", fontsize=7)
for ax in list(axs.flat)[len(rows):]: ax.axis('off')
plt.tight_layout(); plt.savefig(outi, dpi=70); print(json.dumps(rows[:5], ensure_ascii=False))

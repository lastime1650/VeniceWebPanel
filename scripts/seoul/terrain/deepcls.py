# 땅이 지상 HD 보다 2.5 m 넘게 위인 무리 분류 (오케스트레이터 2026-12-14): covered (덮인 구간) / open (열린 램프)
#  covered 근거: (a) 6 m 안 다른 링크가 1 m 넘게 높음(위로 거리가 지남), (b) NGII 터널 면 A011·교량 A007·입체교차 A009 (+3 m) 안, (c) HD 교량·터널(sk 1) 6 m 안
#  python -I -X utf8 deepcls.py <tile dir> <out.json>  — 그리고 work/hd_cover.npy (HD 점마다 b 근거) 를 만듦
import sys, os, json, math, numpy as np
sys.path.insert(0, os.path.dirname(__file__)); from tileread import read_tile; from shp import read_shp
from scipy.spatial import cKDTree
import shapely, scipy.sparse as sp, scipy.sparse.csgraph as cg
from shapely.geometry import Polygon
from pyproj import Transformer
d, outp = sys.argv[1:3]; W = 'data/seoul/ground/work'; T = {}
def samp(xs, zs):
    out = np.full(len(xs), np.nan); tx = np.floor(xs / 1000).astype(int); tz = np.floor(zs / 1000).astype(int)
    for key in set(zip(tx.tolist(), tz.tolist())):
        m = (tx == key[0]) & (tz == key[1]); p = f'{d}/{key[0]}_{key[1]}.bin'
        if p not in T: T[p] = read_tile(p) if os.path.exists(p) else None
        if T[p] is None: continue
        ox, oz, n, st, g = T[p]; fx = (xs[m] - ox) / st; fz = (zs[m] - oz) / st; i = np.clip(np.floor(fx).astype(int), 0, n - 2); j = np.clip(np.floor(fz).astype(int), 0, n - 2); u = fx - i; v = fz - j
        out[m] = (g[j, i] * (1 - u) + g[j, i + 1] * u) * (1 - v) + (g[j + 1, i] * (1 - u) + g[j + 1, i + 1] * u) * v
    return out
H = np.load(f'{W}/hdmap_pts.npz'); X, Z, Y, L, SK = H['x'].astype(float), H['z'].astype(float), H['h'] - 29.24, H['lid'], H['sk']
cf = f'{W}/hd_cover.npy'
if not os.path.exists(cf):
    tr = Transformer.from_crs('EPSG:5179', 'EPSG:4326', always_xy=True); O = (37.5025, 127.115); KX = 111320 * math.cos(math.radians(O[0])); KZ = 110574
    polys = []
    for code in ('N3A_A0110020', 'N3A_A0070000', 'N3A_A0090000'):
        _, recs = read_shp(f'{W}/c5k/{code}.shp')
        for rec in recs:
            if not rec: continue
            for P, _ in rec:
                if len(P) < 4: continue
                lon, lat = tr.transform(P[:, 0], P[:, 1]); g = Polygon(np.c_[(np.asarray(lon) - O[1]) * KX, -(np.asarray(lat) - O[0]) * KZ]).buffer(3)
                if not g.is_empty: polys.append(g)
    tree = shapely.STRtree(polys); a, _ = tree.query(shapely.points(X, Z), predicate='within'); cov = np.zeros(len(X), bool); cov[a] = True; np.save(cf, cov)
cov = np.load(cf); bits = np.load(f'{W}/hd_cover_bits.npy'); inroad = np.load(f'{W}/hd_inroad.npy'); cov = ((bits & 7) > 0) | (((bits & 8) > 0) & ~inroad)   # dtm2 와 같은 규칙
g = SK != 1; r = samp(X, Z) + 0.10 - Y
deep = g & np.isfinite(r) & (r > 2.5)
t = cKDTree(np.c_[X[g], Z[g]]); Yg, Lg = Y[g], L[g]; ts = cKDTree(np.c_[X[SK == 1], Z[SK == 1]])
idx = np.flatnonzero(deep); stack = np.zeros(len(idx), bool); nearS = np.zeros(len(idx), bool)
for a, i in enumerate(idx):
    nb = np.asarray(t.query_ball_point([X[i], Z[i]], 6.0)); nb = nb[Lg[nb] != L[i]] if len(nb) else nb
    stack[a] = len(nb) > 0 and Yg[nb].max() > Y[i] + 1.0
nearS = np.isfinite(ts.query(np.c_[X[idx], Z[idx]], distance_upper_bound=6)[0])
covered = stack | cov[idx] | nearS
P2 = np.c_[X[idx], Z[idx]]; pr = cKDTree(P2).query_pairs(10, output_type='ndarray')
nc, lab = cg.connected_components(sp.coo_matrix((np.ones(len(pr)), (pr[:, 0], pr[:, 1])), shape=(len(P2), len(P2))), directed=False)
O = (37.5025, 127.115); KX = 111320 * math.cos(math.radians(O[0])); KZ = 110574; out = []
for c in range(nc):
    m = lab == c; s = idx[m]
    out.append({'pts': int(m.sum()), 'coveredShare': round(float(covered[m].mean()), 2), 'stacked': int(stack[m].sum()), 'inTunnelBridgePoly': int(cov[s].sum()), 'nearHDstructure': int(nearS[m].sum()),
                'openPts': int((~covered[m]).sum()),
                'evidence': {'stacked': int(stack[m].sum()), 'tunnelA011': int(((bits[s] & 1) > 0).sum()), 'bridgeA007': int(((bits[s] & 2) > 0).sum()), 'overpassA009': int(((bits[s] & 4) > 0).sum()),
                             'buildingB001': int(((bits[s] & 8) > 0).sum()), 'hdStructure6m': int(nearS[m].sum())},
                'inRoadShare': round(float(inroad[s].mean()), 2), 'buildingInRoadIgnored': int((((bits[s] & 8) > 0) & inroad[s]).sum()),
                'buildingOnly': bool(covered[m].any() and not (stack[m] | nearS[m] | ((bits[s] & 7) > 0)).any()), 'maxDepth': round(float(r[s].max()), 1), 'x': round(float(X[s].mean())), 'z': round(float(Z[s].mean())),
                'lat': round(O[0] - float(Z[s].mean()) / KZ, 5), 'lon': round(O[1] + float(X[s].mean()) / KX, 5), 'links': int(np.unique(L[s]).size)})
out.sort(key=lambda o: -o['pts'])
cls = lambda o: 'covered' if o['coveredShare'] >= 0.8 else ('open' if o['coveredShare'] <= 0.2 else 'mixed')
for o in out: o['class'] = cls(o)
rep = {'dir': d, 'clusters': len(out), 'byClass': {k: sum(1 for o in out if o['class'] == k) for k in ('covered', 'open', 'mixed')}, 'openPts': int((~covered).sum()), 'deepPts': int(len(idx)), 'list': out}
sys.path.insert(0, 'scripts/seoul/terrain'); import stamp; rep['ground'] = stamp.of(d)
json.dump(rep, open(outp, 'w', encoding='utf8'), ensure_ascii=False, indent=1); print({k: v for k, v in rep.items() if k != 'list'})
for o in out[:45]: print(o['class'], o['pts'], o['coveredShare'], o['maxDepth'], o['lat'], o['lon'], 'open', o['openPts'])

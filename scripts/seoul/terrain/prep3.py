# dtm2 v3 r3 준비물 (2026-12-14, 오케스트레이터 T0·T2 지적 반영)
#  1) NGII 점(등고선 꼭짓점·표고점) 중 건물(B001)·교량(A007)·입체교차부(A009) 면 안 → 풀이 자료에서 뺌 (옥상·상판 높이가 땅으로 새지 않게)
#     + 지상 HD 차로 점 3 m 안 표고점 → 뺌 (HD 와 겹침)  → work/ngii_drop.npy (bool, ngii_pts 와 같은 순서)
#  2) 옹벽 선분마다 양쪽(선에서 1–23 m)에 자료(NGII·지상 HD)가 있는지 → work/breaklines.npz 에 wall2 (양쪽 다 있음) 추가.
#     한쪽만 자료가 있는 옹벽은 끊지 않음 (자료 없는 쪽 마당이 떠돌지 않게)
#  python -I -X utf8 scripts/seoul/terrain/prep3.py
import sys, os, math, time, numpy as np
sys.path.insert(0, os.path.dirname(__file__)); from shp import read_shp
import shapely
from shapely.geometry import Polygon
from scipy.spatial import cKDTree
from pyproj import Transformer
ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..', '..')); os.chdir(ROOT)
W = 'data/seoul/ground/work'; T0 = time.time()
def log(*a): print(f'[{time.time() - T0:6.1f}s]', *a, flush=True)
tr = Transformer.from_crs('EPSG:5179', 'EPSG:4326', always_xy=True); O = (37.5025, 127.115); KX = 111320 * math.cos(math.radians(O[0])); KZ = 110574
def loc(P):
    lon, lat = tr.transform(P[:, 0], P[:, 1]); return np.c_[(np.asarray(lon) - O[1]) * KX, -(np.asarray(lat) - O[0]) * KZ]
P = np.load(f'{W}/ngii_pts.npz'); px, pz, pk = P['x'].astype(float), P['z'].astype(float), P['kind']
drop = np.zeros(len(px), bool); why = {}; PTS = shapely.points(px, pz)
for code, nm in (('N3A_A0070000', 'bridge'), ('N3A_A0090000', 'overpass'), ('N3A_B0010000', 'building')):
    _, recs = read_shp(f'{W}/c5k/{code}.shp'); n0 = int(drop.sum()); polys = []
    for rec in recs:
        if not rec: continue
        rings = [loc(Q) for Q, _ in rec if len(Q) >= 4]
        if not rings: continue
        # 바깥 고리 = 지도 좌표(z 남쪽 +)에서 넓이 부호로 — 섞인 순서에도 안전하게 각 고리를 따로 면으로 (건물 구멍은 드묾)
        for R in rings:
            g = Polygon(R).buffer(0)
            if not g.is_empty and g.area > 1: polys.append(g)
        if len(polys) >= 120000:
            t = shapely.STRtree(polys); a, b = t.query(PTS, predicate='within')
            drop[a] = True; polys = []
    if polys:
        t = shapely.STRtree(polys); a, b = t.query(PTS, predicate='within'); drop[a] = True
    why[nm] = int(drop.sum()) - n0; log(nm, 'points inside', why[nm])
H = np.load(f'{W}/hdmap_pts.npz'); hk = H['sk'] != 1; ht = cKDTree(np.c_[H['x'][hk], H['z'][hk]])
sp = np.flatnonzero(pk == 1); d = ht.query(np.c_[px[sp], pz[sp]], distance_upper_bound=3)[0]; onhd = sp[np.isfinite(d)]
why['spotOnHD'] = int((~drop[onhd]).sum()); drop[onhd] = True; log('spots on HD lanes', why['spotOnHD'])
np.save(f'{W}/ngii_drop.npy', drop); log('ngii drop total', int(drop.sum()), 'of', len(drop), why)
# 2) 옹벽 양쪽 자료
B = dict(np.load(f'{W}/breaklines.npz')); S = B['walls'].astype(float)
keep = ~drop
D = cKDTree(np.r_[np.c_[px[keep], pz[keep]], np.c_[H['x'][hk], H['z'][hk]]])
m = (S[:, :2] + S[:, 2:]) / 2; t = S[:, 2:] - S[:, :2]; L = np.maximum(np.hypot(t[:, 0], t[:, 1]), 1e-6); nrm = np.c_[-t[:, 1], t[:, 0]] / L[:, None]
c1 = D.query_ball_point(m + 12 * nrm, 11, return_length=True); c2 = D.query_ball_point(m - 12 * nrm, 11, return_length=True)
B['wall2'] = (c1 > 0) & (c2 > 0); B['wallSideCounts'] = np.c_[c1, c2].astype(np.int32)
np.savez(f'{W}/breaklines.npz', **B); log('walls two-sided', int(B['wall2'].sum()), 'of', len(S), 'one-sided', int(((c1 > 0) ^ (c2 > 0)).sum()), 'no data', int(((c1 == 0) & (c2 == 0)).sum()))

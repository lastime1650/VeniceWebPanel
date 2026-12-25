# HD 점 덮임 근거 (2026-12-14, 열린 램프 판정용): NGII 터널 A011·교량 A007·입체교차 A009 (+3 m) 또는 건물 B001 (그대로) 안 → work/hd_cover.npy
import sys, os, math, time, numpy as np
sys.path.insert(0, os.path.dirname(__file__)); from shp import read_shp
import shapely
from shapely.geometry import Polygon
from pyproj import Transformer
ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..', '..')); os.chdir(ROOT); W = 'data/seoul/ground/work'; T0 = time.time()
tr = Transformer.from_crs('EPSG:5179', 'EPSG:4326', always_xy=True); O = (37.5025, 127.115); KX = 111320 * math.cos(math.radians(O[0])); KZ = 110574
H = np.load(f'{W}/hdmap_pts.npz'); PTS = shapely.points(H['x'].astype(float), H['z'].astype(float)); cov = np.zeros(len(H['x']), bool); bits = np.zeros(len(H['x']), np.uint8)   # 1 터널 2 교량 4 입체교차 8 건물
for bit, (code, buf) in zip((1, 2, 4, 8), (('N3A_A0110020', 3), ('N3A_A0070000', 3), ('N3A_A0090000', 3), ('N3A_B0010000', 0))):
    _, recs = read_shp(f'{W}/c5k/{code}.shp'); polys = []; BIT = [bit]
    def flush():
        global polys
        if polys:
            a, _ = shapely.STRtree(polys).query(PTS, predicate='within'); cov[a] = True; bits[a] |= BIT[0]; polys = []
    for rec in recs:
        if not rec: continue
        for P, _ in rec:
            if len(P) < 4: continue
            lon, lat = tr.transform(P[:, 0], P[:, 1]); g = Polygon(np.c_[(np.asarray(lon) - O[1]) * KX, -(np.asarray(lat) - O[0]) * KZ]).buffer(buf)
            if not g.is_empty and g.area > 1: polys.append(g)
        if len(polys) >= 120000: flush()
    flush(); print(f'[{time.time() - T0:5.0f}s]', code, 'covered so far', int(cov.sum()), flush=True)
np.save(f'{W}/hd_cover.npy', cov); np.save(f'{W}/hd_cover_bits.npy', bits)

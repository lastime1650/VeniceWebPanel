# 식생 덮개(땅) 굽기: OSM 식생 면 + NGII 1:5,000 경지계 (+ 나중에 WorldCover·임상도) → 1 km 타일 다각형
#  python -I scripts/seoul/vegetation/cover-bake.py <out dir> [x0 z0 x1 z1]
#   입력: data/seoul/veg-work/osm-veg.json (osm-veg.py), data/seoul/src/ngii/contin5000/…N3A_D0010000.zip (경지계)
#   출력: <out>/cover/<tx>_<tz>.json.gz  {v:1, cls:[이름…], p:[[cls, [x,z,…] 바깥(dm 정수), [안 고리]…], …]}  + <out>/cover-index.json
#  덮개 = 한 자리에 한 분류 (아래 PRI 앞 것이 이김). 'park' 는 덮개가 아님 (경계만: 안을 채우는 건 WorldCover·CHM 이 할 일).
#  양재 복제 핵심(public/replica/yangjae*.json 의 center·radius + dropRadius) 안은 비움 — 그 안은 복제가 이김.
import sys, os, json, gzip, math, zipfile, io, tempfile, shutil
import numpy as np
from shapely.geometry import Polygon, MultiPolygon, box, Point
from shapely.ops import unary_union
from shapely.validation import make_valid
from pyproj import Transformer
sys.path.insert(0, os.path.dirname(__file__))
from vshp import read_dbf, read_shp

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..', '..'))
OUT = sys.argv[1]
BB = [float(v) for v in sys.argv[2:6]] if len(sys.argv) >= 6 else None
KX = 111320 * math.cos(math.radians(37.5025)); KZ = 110574
T = 1000
CLS = ['farm_paddy', 'farm_field', 'orchard', 'flowerbed', 'golf', 'lawn', 'meadow', 'wetland', 'scrub', 'forest_floor', 'lawn_wc', 'none']
#  lawn_wc = ESA WorldCover 2021 풀밭(30) — OSM·NGII 가 비어 있는 곳만 (환경부 세분류 토지피복이 오면 그것으로 바꿈). 그림은 lawn 과 같음
PRI = {c: i for i, c in enumerate(CLS)}   # 같은 원천 안에서 앞이 이김
SRC_RANK = {'ngii': 0, 'me': 1, 'osm': 2, 'esa': 3}   # 원천 사이: NGII 경지 > 토지피복 > OSM > WorldCover

def polys(g):
    g = make_valid(g)
    if isinstance(g, Polygon): return [g]
    return [p for p in getattr(g, 'geoms', []) if isinstance(p, Polygon)] + [q for p in getattr(g, 'geoms', []) if isinstance(p, MultiPolygon) for q in p.geoms]

feats = []   # (cls, geom, src)
# OSM
osm = json.load(open(os.path.join(ROOT, 'data', 'seoul', 'veg-work', 'osm-veg.json'), encoding='utf8'))['features']
MAP = {'forest': 'forest_floor', 'scrub': 'scrub', 'grass': 'lawn', 'golf': 'golf', 'flowerbed': 'flowerbed', 'wetland': 'wetland', 'farm': 'farm_field'}
for f in osm:
    c = MAP.get(f['cls'])
    if not c: continue
    t = f['tags']
    if f['cls'] == 'grass' and (t.get('landuse') == 'meadow' or t.get('natural') == 'grassland'): c = 'meadow'
    if f['cls'] == 'farm' and t.get('landuse') == 'orchard': c = 'orchard'
    for P in f['polys']:
        try: g = Polygon(P[0], P[1:])
        except Exception: continue
        feats.append((c, g, 'osm:' + f['id']))
# NGII 경지계 (FLD001 논 · FLD002 밭 · FLD003 과수원 · FLD004/005 기타 → 밭) — 코드 뜻은 분포로 확인 (논 = 강서 서쪽)
tr = Transformer.from_crs(5179, 4326, always_xy=True)
zp = os.path.join(ROOT, 'data', 'seoul', 'src', 'ngii', 'contin5000', '(B021)연속수치지도(서울특별시)_N3A_D0010000.zip')
tmp = tempfile.mkdtemp()
try:
    with zipfile.ZipFile(zp) as z:
        for n in z.namelist():
            if n.endswith(('.shp', '.dbf')): open(os.path.join(tmp, os.path.basename(n)), 'wb').write(z.read(n))
    _, rows = read_dbf(os.path.join(tmp, 'N3A_D0010000.dbf')); geo = read_shp(os.path.join(tmp, 'N3A_D0010000.shp'))
finally:
    shutil.rmtree(tmp, ignore_errors=True)
NG = {'FLD001': 'farm_paddy', 'FLD002': 'farm_field', 'FLD003': 'orchard', 'FLD004': 'farm_field', 'FLD005': 'farm_field'}
ngii = []
for r, gg in zip(rows, geo):
    if not gg: continue
    rings = []
    for ring in gg:
        lon, lat = tr.transform(ring[:, 0], ring[:, 1])
        rings.append(np.stack([(np.asarray(lon) - 127.115) * KX, -(np.asarray(lat) - 37.5025) * KZ], 1))
    # SHP: 시계 방향 = 바깥, 반시계 = 구멍 (지도 z 는 북쪽이 − 라 부호가 뒤집힘 → 면적 부호로 가름)
    outs, holes = [], []
    for R in rings:
        a = 0.5 * np.sum(R[:, 0] * np.roll(R[:, 1], -1) - R[:, 1] * np.roll(R[:, 0], -1))
        (outs if a > 0 else holes).append(R)
    for o in outs:
        g = Polygon(o).buffer(0)
        for h in holes:
            hp = Polygon(h)
            if g.contains(hp.representative_point()): g = g.difference(hp)
        ngii.append((NG.get(r['DIVI'], 'farm_field'), g, 'ngii:' + r['UFID']))
# NGII 경지계가 있는 곳의 OSM farm 은 버림 (NGII 가 이김), 나머지 OSM farm 은 둠
ng_union = unary_union([g for _, g, _ in ngii]) if ngii else None
keep = []
for c, g, s in feats:
    if c.startswith('farm') or c == 'orchard':
        if ng_union is not None and g.intersection(ng_union).area > 0.3 * g.area: continue
    keep.append((c, g, s))
feats = keep + ngii

# ESA WorldCover 2021 (10 m, CC BY 4.0) 풀밭 → 2 m 로 부드럽게 한 경계 (상자가 있을 때 그 안만 — 전역은 타일마다)
def worldcover_lawn(bb):
    import tifffile
    from skimage import measure
    from functools import reduce
    path = os.path.join(ROOT, 'data', 'seoul', 'src', 'esa', 'ESA_WorldCover_10m_2021_v200_N36E126_Map.tif')
    if not os.path.exists(path): return []
    tif = tifffile.TiffFile(path); p = tif.pages[0]; tw, th = p.tilewidth, p.tilelength; ntx = (p.imagewidth + tw - 1) // tw
    cache = {}
    def tile(i, j):
        if (i, j) not in cache:
            idx = j * ntx + i; tif.filehandle.seek(p.dataoffsets[idx]); a, _, _ = p.decode(tif.filehandle.read(p.databytecounts[idx]), idx)
            cache[(i, j)] = np.asarray(a).reshape(th, tw)
        return cache[(i, j)]
    out = []
    S = 2.0
    for tx in range(math.floor(bb[0] / T), math.floor((bb[2] - 1e-6) / T) + 1):
        for tz in range(math.floor(bb[1] / T), math.floor((bb[3] - 1e-6) / T) + 1):
            ox, oz = tx * T, tz * T; n = int(T / S) + 8
            xs = ox - 8 + np.arange(n) * S; zs = oz - 8 + np.arange(n) * S; X, Z = np.meshgrid(xs, zs)
            lon = 127.115 + X / KX; lat = 37.5025 - Z / KZ
            c = np.floor((lon - 126.0) / 8.333333333333333e-05).astype(int); r = np.floor((39.0 - lat) / 8.333333333333333e-05).astype(int)
            v = np.zeros(X.shape, np.uint8)
            for (i, j) in set(zip((c // tw).ravel().tolist(), (r // th).ravel().tolist())):
                m = (c // tw == i) & (r // th == j); v[m] = tile(i, j)[r[m] - j * th, c[m] - i * tw]
            from scipy import ndimage
            g = ndimage.gaussian_filter((v == 30).astype(np.float32), 1.5)
            if g.max() < 0.5: continue
            cs = measure.find_contours(np.pad(g, 1), 0.5)
            ps = [Polygon([(ox - 8 + (q[1] - 1) * S, oz - 8 + (q[0] - 1) * S) for q in cc]).buffer(0) for cc in cs if len(cc) >= 4]
            ps = [q for q in ps if not q.is_empty]
            if not ps: continue
            geom = reduce(lambda a, b: a.symmetric_difference(b), ps)
            out.append(('lawn_wc', geom.simplify(0.5), f'esa:{tx}_{tz}'))
    return out
if BB: feats += worldcover_lawn(BB)

# 환경부 세분류 토지피복 2024 (메인 2026-12-12: 녹지·풀밭 범위는 토지피복 > OSM > WorldCover, 경지는 NGII)
#  토지피복이 닿는 곳은 토지피복이 다 정함: 식생 분류만 덮개로, 나머지(시가지·도로·나지·물)는 'none' 으로 자리를 막아 OSM·WorldCover 가 못 들어오게
ME = {311: 'forest_floor', 321: 'forest_floor', 331: 'forest_floor', 411: 'meadow', 421: 'golf', 422: 'lawn', 423: 'lawn', 511: 'wetland'}
LC = []
if BB:
    from vsrc import landcover
    for code, P in landcover(BB):
        try: g = Polygon(P[0], P[1:]).buffer(0)
        except Exception: continue
        if g.is_empty: continue
        LC.append((ME.get(code, 'none'), g, f'me:{code}'))
    print(len(LC), 'landcover polygons', flush=True)
feats += LC
# NGII 1:5,000 도로경계면 (보도 안 녹지 = walkgreen 으로 따로: hd-roads 가 보도판에서 그 자리를 뺌)
ROADS = []
if BB:
    import zipfile as _zf, tempfile as _tf, shutil as _sh
    zp = os.path.join(ROOT, 'data', 'seoul', 'src', 'ngii', 'contin5000', '(B021)연속수치지도(서울특별시)_N3A_A0010000.zip'); tmp = _tf.mkdtemp()
    try:
        with _zf.ZipFile(zp) as z:
            for n in z.namelist():
                if n.endswith('.shp'): open(os.path.join(tmp, 'a.shp'), 'wb').write(z.read(n))
        from vsrc import _rings_to_polys, from_map
        (E0, N1_), (E1, N0_) = from_map(5179, BB[0] - 20, BB[1] - 20), from_map(5179, BB[2] + 20, BB[3] + 20)
        for gg in read_shp(os.path.join(tmp, 'a.shp')):
            if not gg: continue
            r0 = gg[0]
            if r0[:, 0].max() < min(E0, E1) or r0[:, 0].min() > max(E0, E1) or r0[:, 1].max() < min(N0_, N1_) or r0[:, 1].min() > max(N0_, N1_): continue
            for P in _rings_to_polys(gg, 5179):
                try: ROADS.append(Polygon(P[0], P[1:]).buffer(0))
                except Exception: pass
    finally: _sh.rmtree(tmp, ignore_errors=True)
    print(len(ROADS), 'road areas', flush=True)

# 복제 핵심 제외
cores = []
for fn in os.listdir(os.path.join(ROOT, 'public', 'replica')):
    if fn.count('.') != 1 or not fn.endswith('.json'): continue
    try: sp = json.load(open(os.path.join(ROOT, 'public', 'replica', fn), encoding='utf8'))
    except Exception: continue
    c = sp.get('center');
    if not c: continue
    x, z = (c['lon'] - 127.115) * KX, -(c['lat'] - 37.5025) * KZ
    cores.append(Point(x, z).buffer(float(sp.get('dropRadius', sp.get('radius', 120)))))
from vsrc import replica_forest_area
_rf = replica_forest_area()
if _rf is not None: cores.append(_rf)   # 복제 자체 숲 자리
core_u = unary_union(cores) if cores else None

# 타일로 자르기 + 우선순위로 평평하게
by_tile = {}
for c, g, s in feats:
    x0, z0, x1, z1 = g.bounds
    if BB and (x1 < BB[0] or x0 > BB[2] or z1 < BB[1] or z0 > BB[3]): continue
    for tx in range(math.floor(x0 / T), math.floor(x1 / T) + 1):
        for tz in range(math.floor(z0 / T), math.floor(z1 / T) + 1):
            if BB and ((tx + 1) * T <= BB[0] or tx * T >= BB[2] or (tz + 1) * T <= BB[1] or tz * T >= BB[3]): continue
            by_tile.setdefault((tx, tz), []).append((c, g, s))
os.makedirs(os.path.join(OUT, 'cover'), exist_ok=True)
stats = {}; written = []
for (tx, tz), L in by_tile.items():
    tb = box(tx * T, tz * T, (tx + 1) * T, (tz + 1) * T)
    if core_u is not None: tb = tb.difference(core_u)
    out = []; walk = []
    rd = [r for r in ROADS if r.intersects(tb)]
    road_u = unary_union(rd).buffer(0) if rd else None
    groups = {0: [], 1: [], 2: [], 3: []}
    for e in L: groups[SRC_RANK[e[2].split(':')[0]]].append(e)
    # 원천끼리: 앞 원천이 차지한 자리를 뒤 원천에서 뺌 (같은 원천 안은 분류 순). 토지피복은 겹침 없는 분할이라 한꺼번에
    taken = None
    def emit(c, q, s):
        if c == 'none' or q.is_empty: return
        if road_u is not None:
            if s.startswith('me:') and c in ('lawn', 'forest_floor', 'meadow'):
                for p in polys(q.intersection(road_u).simplify(0.2)):
                    if p.area >= 1: walk.append([PRI[c]] + [[int(round(v * 10)) for xy in p.exterior.coords[:-1] for v in xy]] + [[int(round(v * 10)) for xy in h.coords[:-1] for v in xy] for h in p.interiors if Polygon(h).area > 1])
            q = q.difference(road_u)
        for p in polys(q.simplify(0.3)):
            if p.area < 2: continue
            R = [[int(round(v * 10)) for xy in p.exterior.coords[:-1] for v in xy]]
            for h in p.interiors:
                if Polygon(h).area > 2: R.append([int(round(v * 10)) for xy in h.coords[:-1] for v in xy])
            out.append([PRI[c]] + R); stats[c] = stats.get(c, 0) + p.area
    for rank in (0, 1, 2, 3):
        G = sorted(groups[rank], key=lambda e: PRI[e[0]])
        if not G: continue
        clipped = []
        for c, g, s in G:
            q = g.intersection(tb)
            if q.is_empty: continue
            if taken is not None: q = q.difference(taken)
            if q.is_empty or q.area < 1: continue
            clipped.append((c, q, s))
        if rank == 1:   # 분할: 서로 안 겹침
            for c, q, s in clipped: emit(c, q, s)
        else:           # 같은 원천 안 겹침: 분류 순으로 앞 것이 이김
            loc = None
            for c, q, s in clipped:
                if loc is not None: q = q.difference(loc)
                if q.is_empty: continue
                loc = q if loc is None else unary_union([loc, q]); emit(c, q, s)
        u = unary_union([q for _, q, _ in clipped]) if clipped else None
        if u is not None: taken = u if taken is None else unary_union([taken, u])
    k = f'{tx}_{tz}'
    if walk:
        os.makedirs(os.path.join(OUT, 'walkgreen'), exist_ok=True)
        open(os.path.join(OUT, 'walkgreen', k + '.json.gz'), 'wb').write(gzip.compress(json.dumps({'v': 1, 'cls': CLS, 'p': walk}, separators=(',', ':')).encode(), 9))
        stats['walkgreen'] = stats.get('walkgreen', 0) + sum(Polygon(np.array(w[1]).reshape(-1, 2) / 10).area for w in walk)
    if not out: continue
    data = json.dumps({'v': 1, 'cls': CLS, 'p': out}, separators=(',', ':')).encode()
    open(os.path.join(OUT, 'cover', k + '.json.gz'), 'wb').write(gzip.compress(data, 9))
    written.append(k)
json.dump({'v': 1, 'tile': T, 'cls': CLS, 'tiles': sorted(written),
           'source': '환경부 세분류 토지피복지도 2025 (영상 2024); OpenStreetMap contributors (ODbL); 국토지리정보원 1:5,000 연속수치지도 경지계·도로경계; ESA WorldCover 2021'},
          open(os.path.join(OUT, 'cover-index.json'), 'w', encoding='utf8'), ensure_ascii=False)
print(len(written), 'tiles'); [print(k, round(v / 1e6, 3), 'km2') for k, v in sorted(stats.items())]

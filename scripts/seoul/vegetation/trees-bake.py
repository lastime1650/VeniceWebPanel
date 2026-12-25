# 식생 나무 굽기 (식생 세션): Meta/WRI 1 m 수관 높이(CHM) → 나무 한 그루씩 + 먼 산 수관 덮개, 1 km 타일
#  python -I scripts/seoul/vegetation/trees-bake.py <out dir> x0 z0 x1 z1
#  원천 (이 PC 안): data/seoul/src/meta-chm/<quadkey>.tif (High Resolution Canopy Height Maps — WRI & Meta, CC BY 4.0, Maxar 영상 2018–20)
#    빼는 자리: NGII 1:5,000 건물(B001)·도로경계(A001) 면, 서울 가로수 점 3 m 안 (같은 나무 — 가로수 층이 이김), 복제 핵심
#    수종: 임상도 > 토지피복 2024 (311/321/331) > OSM leaf_type > inferred (숲: 활엽 60 / 침엽 30 / 낙엽송 10, 숲 밖: 공원 활엽)
#    flags: 1 채움, 2 수종 추정, 4 혼효 임분의 그루 배정 (임분은 자료)
#  규칙 (메인 2026-12-11):
#    · 나무 = CHM 꼭짓점 (부드럽게 한 CHM 의 국소 최대, 높이 ≥ 3 m) — src chm
#    · 채움 = CHM ≥ 2 m 인데 어느 꼭짓점의 수관에도 들지 않는 닫힌 수관 (꼭짓점에서 R_MAX 넘게 떨어진 수관 칸) 에만 — flags 1 (inferred)
#    · CHM < 2 m 자리에는 나무 없음 (풀·맨땅)
#  출력: <out>/trees/<tx>_<tz>.bin (8 B/그루, gzip) + <out>/canopy/<tx>_<tz>.bin (20 m 격자 51×51: 수관 높이 u8 0.25 m, 덮임 u8 0..255, gzip)
#        <out>/trees-index.json, <out>/trees-report.json (뺀 수·채운 수)
import sys, os, json, gzip, math, glob, zipfile, tempfile, shutil
import numpy as np
import tifffile
from scipy import ndimage
from skimage.segmentation import watershed
from PIL import Image, ImageDraw
from pyproj import Transformer
from shapely.geometry import Polygon, Point
sys.path.insert(0, os.path.dirname(__file__))
from vshp import read_dbf, read_shp

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..', '..'))
OUT = sys.argv[1]; BB = [float(v) for v in sys.argv[2:6]]
KX = 111320 * math.cos(math.radians(37.5025)); KZ = 110574
T = 1000; G = 1.0          # 타일 1 km, 격자 1 m
CG = 20; CN = T // CG + 1  # 먼 산 덮개 20 m 격자
SP = ['broad', 'conifer', 'larch', 'park']
SPECIES_SRC = None         # 임상도(kfs)·토지피복(me) 오면 여기서 수종 면을 읽음
R_MAX = 4.0                # 꼭짓점 하나의 수관 반경 상한 (m): CHM 이 부드러워 꼭짓점이 드묾 (약 15 그루/ha) — 더 먼 닫힌 수관은 채움
FILL_SP = 4.5              # 채움 간격 (m)
def to_ll(x, z): return 127.115 + x / KX, 37.5025 - z / KZ

# ── CHM COG 창 읽기 (zarr 없이 타일 직접 풀기)
class COG:
    def __init__(self, path):
        self.tif = tifffile.TiffFile(path); p = self.page = self.tif.pages[0]
        sc = p.tags['ModelPixelScaleTag'].value; tp = p.tags['ModelTiepointTag'].value
        self.x0, self.y0, self.sx, self.sy = tp[3], tp[4], sc[0], sc[1]
        self.W, self.H = p.imagewidth, p.imagelength
        if p.tilewidth:   # 타일 COG
            self.tw, self.th = p.tilewidth, p.tilelength
        else:             # 줄 묶음(strip): 한 묶음 = rowsperstrip 줄 × 전체 폭
            self.tw, self.th = self.W, p.rowsperstrip
        self.ntx = (self.W + self.tw - 1) // self.tw; self.cache = {}
    def tile(self, i, j):
        k = (i, j)
        if k in self.cache: return self.cache[k]
        idx = j * self.ntx + i; off, cnt = self.page.dataoffsets[idx], self.page.databytecounts[idx]
        if cnt == 0: a = np.zeros((self.th, self.tw), np.uint8)
        else:
            fh = self.tif.filehandle; fh.seek(off); a, _, _ = self.page.decode(fh.read(cnt), idx)
            a = np.asarray(a).reshape(self.th, self.tw)
        if len(self.cache) > 6000: self.cache.clear()
        self.cache[k] = a; return a
    def sample(self, X, Y):
        """EPSG:3857 점들 → 가까운 칸 값 (범위 밖 −1)"""
        c = np.floor((X - self.x0) / self.sx).astype(np.int64); r = np.floor((self.y0 - Y) / self.sy).astype(np.int64)
        out = np.full(X.shape, -1, np.int16)
        ok = (c >= 0) & (r >= 0) & (c < self.W) & (r < self.H)
        if not ok.any(): return out
        if self.tw == self.W:   # 줄 묶음: 필요한 줄만 쌓아 한 번에
            r0, r1 = int(r[ok].min()) // self.th, int(r[ok].max()) // self.th
            block = np.concatenate([self.tile(0, j) for j in range(r0, r1 + 1)], 0)
            out[ok] = block[r[ok] - r0 * self.th, c[ok]]
            return out
        ti, tj = c // self.tw, r // self.th
        for (i, j) in set(zip(ti[ok].ravel().tolist(), tj[ok].ravel().tolist())):
            m = ok & (ti == i) & (tj == j); a = self.tile(i, j)
            out[m] = a[r[m] - j * self.th, c[m] - i * self.tw]
        return out
cogs = [COG(f) for f in sorted(glob.glob(os.path.join(ROOT, 'data', 'seoul', 'src', 'meta-chm', '*.tif')))]
to3857 = Transformer.from_crs(4326, 3857, always_xy=True)
def chm_at(xs, zs):
    lon, lat = to_ll(xs, zs); X, Y = to3857.transform(lon, lat); X = np.asarray(X); Y = np.asarray(Y)
    v = np.full(xs.shape, -1, np.int16)
    for c in cogs:
        s = c.sample(X, Y); m = (v < 0) & (s >= 0); v[m] = s[m]
    return v

# ── 닫힌 수관의 높이: CHM 은 키 큰 숲에서 낮게 나옴 (우면산 CHM p50 6 m vs Copernicus DSM − 지형 14.9 m, 2026-12-11 veg 세션 잼)
#    → 덮임 ≥ 60 % (30 m 창) 인 닫힌 수관은 Copernicus GLO-30 DSM − 공용 지형(seoul-ground, NGII 등고선) 을 [CHM, 25 m] 로 자른 값, 나머지는 CHM
import struct
_gix = json.load(open(os.path.join(ROOT, 'public', 'seoul-ground', 'index.json'), encoding='utf8')); DATUM = _gix['datum']
_gcache = {}
def gtile(k):
    if k in _gcache: return _gcache[k]
    p = os.path.join(ROOT, 'public', 'seoul-ground', k + '.bin')
    if not os.path.exists(p): _gcache[k] = None; return None
    b = open(p, 'rb').read()
    if b[:2] == b'\x1f\x8b': b = gzip.decompress(b)
    n = struct.unpack_from('<H', b, 6)[0]; step = struct.unpack_from('<f', b, 8)[0]; ox, oz = struct.unpack_from('<ii', b, 12); base, q = struct.unpack_from('<ff', b, 20)
    d = np.frombuffer(b, '<i2', n * n, 32).reshape(n, n).astype(np.int64)
    col = np.cumsum(d[:, 0]); h = np.cumsum(np.concatenate([col[:, None], d[:, 1:]], 1), 1)
    _gcache[k] = (ox, oz, step, (base + h * q).astype(np.float32)); return _gcache[k]
_dsm = [tifffile.imread(os.path.join(ROOT, 'refs', 'dem', 'copernicus', f'Copernicus_DSM_COG_10_N37_00_E{e}_00_DEM.tif')).astype(np.float32) for e in (126, 127)]
def dsm_at(x, z):
    lon, lat = to_ll(x, z); out = np.full(np.shape(x), np.nan, np.float32)
    for e, D in zip((126, 127), _dsm):
        Hh, W = D.shape; m = (lon >= e) & (lon < e + 1)
        if m.any(): out[m] = ndimage.map_coordinates(D, [(38.0 - lat[m]) * Hh - 0.5, (lon[m] - e) * W - 0.5], order=1)
    return out
def canopy_top(ox, oz):
    """10 m 격자 101×101: Copernicus DSM − 지형 (m), 지형 타일이 없으면 nan"""
    t = gtile(f'{int(ox // 1000)}_{int(oz // 1000)}')
    xs = ox + np.arange(101) * 10.0; zs = oz + np.arange(101) * 10.0; X, Z = np.meshgrid(xs, zs)
    if t is None: return np.full(X.shape, np.nan, np.float32)
    gx, gz, st, G = t; i = np.clip(np.round((X - gx) / st).astype(int), 0, G.shape[1] - 1); j = np.clip(np.round((Z - gz) / st).astype(int), 0, G.shape[0] - 1)
    return dsm_at(X, Z) - (G[j, i] + DATUM)

# ── 빼는 면: NGII 건물·도로경계 (상자 안만)
t5179 = Transformer.from_crs(5179, 4326, always_xy=True); f5179 = Transformer.from_crs(4326, 5179, always_xy=True)
def ngii_polys(layer):
    zp = os.path.join(ROOT, 'data', 'seoul', 'src', 'ngii', 'contin5000', f'(B021)연속수치지도(서울특별시)_N3A_{layer}.zip')
    tmp = tempfile.mkdtemp()
    try:
        with zipfile.ZipFile(zp) as z:
            for n in z.namelist():
                if n.endswith('.shp'): open(os.path.join(tmp, 'a.shp'), 'wb').write(z.read(n))
        geo = read_shp(os.path.join(tmp, 'a.shp'))
    finally: shutil.rmtree(tmp, ignore_errors=True)
    (E0, N1), (E1, N0) = [f5179.transform(*to_ll(x, z)) for x, z in ((BB[0] - 50, BB[1] - 50), (BB[2] + 50, BB[3] + 50))]
    out = []
    for gg in geo:
        if not gg: continue
        r0 = gg[0]
        if r0[:, 0].max() < E0 or r0[:, 0].min() > E1 or r0[:, 1].max() < N0 or r0[:, 1].min() > N1: continue
        rings = []
        for R in gg:
            lon, lat = t5179.transform(R[:, 0], R[:, 1])
            rings.append(np.stack([(np.asarray(lon) - 127.115) * KX, -(np.asarray(lat) - 37.5025) * KZ], 1))
        out.append(rings)
    return out
print('reading NGII…', flush=True)
BLD = ngii_polys('B0010000'); ROAD = ngii_polys('A0010000')
print(len(BLD), 'buildings', len(ROAD), 'road areas', flush=True)
# 가로수 점
st_pts = []
for fn in glob.glob(os.path.join(ROOT, 'public', 'seoul-trees', '*_*.json')):
    t = json.load(open(fn))['t']
    for k in range(0, len(t), 3):
        if BB[0] - 10 <= t[k] <= BB[2] + 10 and BB[1] - 10 <= t[k + 1] <= BB[3] + 10: st_pts.append((t[k], t[k + 1]))
st_pts = np.array(st_pts) if st_pts else np.zeros((0, 2))
# OSM 숲 면 (leaf_type) 과 공원·숲 구분
osm = json.load(open(os.path.join(ROOT, 'data', 'seoul', 'veg-work', 'osm-veg.json'), encoding='utf8'))['features']
FOREST = []
for f in osm:
    if f['cls'] not in ('forest', 'scrub'): continue
    for P in f['polys']:
        xs = [p[0] for p in P[0]]; zs = [p[1] for p in P[0]]
        if max(xs) < BB[0] or min(xs) > BB[2] or max(zs) < BB[1] or min(zs) > BB[3]: continue
        FOREST.append((P, f['tags'].get('leaf_type')))
# 산림청 1:5,000 임상도 (숲 안의 수종·임상·밀도·임분고 — 메인 2026-12-12) + 환경부 세분류 토지피복 2024 (나무 자리 거르기)
from vsrc import kfs_stands, kfs_group, landcover
STANDS = kfs_stands(BB)
from vsrc import replica_forest_points
from scipy.spatial import cKDTree
_RF = replica_forest_points(); RF_TREE = cKDTree(_RF) if len(_RF) else None   # 복제 자체 숲 (forestFill) 8 m 안은 뺌
LC = landcover(BB)
print(len(STANDS), 'stands', len(LC), 'landcover polygons', flush=True)
LC_KEEP = lambda c: 200 <= c < 600 and c not in (231,)          # 경지·숲·풀밭·습지 (시설재배 빼고) — 그 밖(시가지·도로·나지·물)의 CHM 나무는 뺌
LC_TYPE = {311: 1, 321: 2, 331: 3}
DNST_KEEP = {'C': 1.0, 'B': 0.67, 'A': 0.41}                      # 채움 받아들임 (4.5 m 격자 → 밀 4.5 m, 중 ≈ 5.5 m, 소 ≈ 7 m 간격)
# 복제 핵심
CORES = []
for fn in os.listdir(os.path.join(ROOT, 'public', 'replica')):
    if fn.count('.') != 1 or not fn.endswith('.json'): continue
    try: sp = json.load(open(os.path.join(ROOT, 'public', 'replica', fn), encoding='utf8'))
    except Exception: continue
    c = sp.get('center')
    if c: CORES.append(((c['lon'] - 127.115) * KX, -(c['lat'] - 37.5025) * KZ, float(sp.get('dropRadius', sp.get('radius', 120)))))

def raster(polys, ox, oz, n, val_of=lambda i: 1):
    im = Image.new('L', (n, n), 0); d = ImageDraw.Draw(im)
    for i, rings in enumerate(polys):
        v = val_of(i)
        for k, R in enumerate(rings):
            pts = [((x - ox) / G, (z - oz) / G) for x, z in (R if isinstance(R, np.ndarray) else np.asarray(R))]
            if len(pts) >= 3: d.polygon(pts, fill=(v if k == 0 else 0))
    return np.asarray(im)
def raster_i(polys, ox, oz, n, vals):
    im = Image.new('I', (n, n), 0); d = ImageDraw.Draw(im)
    for rings, v in zip(polys, vals):
        for k, R in enumerate(rings):
            pts = [((x - ox) / G, (z - oz) / G) for x, z in np.asarray(R)]
            if len(pts) >= 3: d.polygon(pts, fill=(int(v) if k == 0 else 0))
    return np.asarray(im)
def near(P, ox, oz): r0 = np.asarray(P[0]); return r0[:, 0].max() >= ox and r0[:, 0].min() <= ox + T and r0[:, 1].max() >= oz and r0[:, 1].min() <= oz + T
def hash01(x, z): return ((np.sin(x * 12.9898 + z * 78.233) * 43758.5453) % 1 + 1) % 1

os.makedirs(os.path.join(OUT, 'trees'), exist_ok=True); os.makedirs(os.path.join(OUT, 'canopy'), exist_ok=True)
rep = {'chm': 0, 'fill': 0, 'drop_building': 0, 'drop_road': 0, 'drop_landcover': 0, 'drop_streettree': 0, 'drop_core': 0, 'tiles': 0,
       'in_stand': 0, 'h_stand': 0, 'h_conflict_chm': 0, 'sp_kfs': 0, 'sp_landcover': 0, 'sp_osm': 0, 'sp_inferred': 0, 'nofill_stand_cells': 0}
tiles_out, can_out = [], []
for tx in range(math.floor(BB[0] / T), math.floor((BB[2] - 1e-6) / T) + 1):
    for tz in range(math.floor(BB[1] / T), math.floor((BB[3] - 1e-6) / T) + 1):
        ox, oz = tx * T, tz * T; n = int(T / G)
        cx = ox + (np.arange(n) + 0.5) * G; cz = oz + (np.arange(n) + 0.5) * G
        XX, ZZ = np.meshgrid(cx, cz)
        chm = chm_at(XX, ZZ).astype(np.float32); chm[chm < 0] = 0
        if chm.max() < 3: continue
        bld = raster([p for p in BLD if p[0][:, 0].max() >= ox and p[0][:, 0].min() <= ox + T and p[0][:, 1].max() >= oz and p[0][:, 1].min() <= oz + T], ox, oz, n) > 0
        road = raster([p for p in ROAD if p[0][:, 0].max() >= ox and p[0][:, 0].min() <= ox + T and p[0][:, 1].max() >= oz and p[0][:, 1].min() <= oz + T], ox, oz, n) > 0
        stl = [(i, P) for i, (a, P) in enumerate(STANDS) if near(P, ox, oz)]
        stand_id = raster_i([P for _, P in stl], ox, oz, n, [i + 1 for i, _ in stl]) if stl else np.zeros((n, n), np.int32)
        lcl = [(c, P) for c, P in LC if near(P, ox, oz)]
        lc_code = raster_i([P for _, P in lcl], ox, oz, n, [c for c, _ in lcl]) if lcl else np.zeros((n, n), np.int32)
        lc_cov = lc_code > 0; lc_keep = np.vectorize(LC_KEEP, otypes=[bool])(lc_code) if lcl else np.zeros((n, n), bool)
        nofill = np.zeros((n, n), bool)
        for i, P in stl:
            if STANDS[i][0]['nofill']: nofill |= stand_id == i + 1
        rep['nofill_stand_cells'] += int(nofill.sum())
        fr = [f for f in FOREST]
        forest_id = raster([[np.asarray(R) for R in P] for P, _ in fr], ox, oz, n, lambda i: min(255, i + 1)) if fr else np.zeros((n, n), np.uint8)
        # 수관 높이: 1 m CHM 을 살짝 부드럽게 (σ 1 m) → 꼭짓점
        sm = ndimage.gaussian_filter(chm, 1.0)
        canopy = sm >= 2.0
        cov30 = ndimage.uniform_filter(canopy.astype(np.float32), 31)
        ct = ndimage.zoom(np.nan_to_num(canopy_top(ox, oz), nan=-1), 1000 / 101, order=1)[:n, :n]
        closed = (cov30 >= 0.6) & (ct > 0)
        def hcal(i, j, h): return float(min(25.0, max(h, ct[i, j]))) if closed[i, j] else h
        rep.setdefault('h_closed_dsm', 0)
        # 국소 최대: 높이에 따른 창 (작은 나무 3 m 창, 큰 나무 7 m 창) — 두 크기로 보고 높이에 맞는 쪽
        mx5 = ndimage.maximum_filter(sm, size=5); mx9 = ndimage.maximum_filter(sm, size=9)
        peak = (sm >= 3.0) & (((sm < 12) & (sm >= mx5)) | ((sm >= 12) & (sm >= mx9)))
        lab, nl = ndimage.label(peak)
        if nl == 0: continue
        pk = np.array(ndimage.center_of_mass(peak, lab, range(1, nl + 1)))   # (row, col)
        pr, pc = np.clip(np.round(pk[:, 0]).astype(int), 0, n - 1), np.clip(np.round(pk[:, 1]).astype(int), 0, n - 1)
        markers = np.zeros((n, n), np.int32); markers[pr, pc] = np.arange(1, nl + 1)
        # 수관 나누기 (꼭짓점에서 R_MAX 안의 수관 칸만)
        dist = ndimage.distance_transform_edt(markers == 0)
        seg = watershed(-sm, markers, mask=canopy & (dist <= R_MAX))
        area = ndimage.sum(np.ones_like(sm), seg, range(1, nl + 1))
        hpk = ndimage.maximum(chm, seg, range(1, nl + 1))
        trees = []
        px, pz = cx[pc], cz[pr]
        for k in range(nl):
            x, z, h = float(px[k]), float(pz[k]), float(hpk[k])
            if not h or h < 3: h = float(sm[pr[k], pc[k]])
            cw = max(2.0, min(16.0, 2 * math.sqrt(max(area[k], 1) / math.pi)))
            if closed[pr[k], pc[k]]: rep['h_closed_dsm'] += 1
            h = hcal(pr[k], pc[k], h)
            sid = stand_id[pr[k], pc[k]]; h0 = STANDS[sid - 1][0]['h'] if sid else None
            if h0:   # 임분고 (2 m 급 가운데) — CHM 이 6 m 넘게 어긋나면 CHM
                if abs(h - h0) > 6: rep['h_conflict_chm'] += 1
                else: h = h0 * (0.88 + 0.24 * hash01(x * 1.7, z * 2.3)); rep['h_stand'] += 1
            trees.append([x, z, h, cw, 0])
        # 채움: 닫힌 수관인데 어느 수관에도 안 든 칸 (CHM ≥ 2 m, seg == 0)
        gap = canopy & (seg == 0) & ~bld & ~road & ~nofill & (~lc_cov | lc_keep)
        if gap.any():
            gx = np.arange(ox + FILL_SP / 2, ox + T, FILL_SP); gz = np.arange(oz + FILL_SP / 2, oz + T, FILL_SP)
            for z in gz:
                for x in gx:
                    jx = x + (hash01(x, z) - 0.5) * FILL_SP * 0.8; jz = z + (hash01(z, x) - 0.5) * FILL_SP * 0.8
                    i, j = int((jz - oz) / G), int((jx - ox) / G)
                    if 0 <= i < n and 0 <= j < n and gap[i, j]:
                        sid = stand_id[i, j]; a_ = STANDS[sid - 1][0] if sid else None
                        if a_ and hash01(jx * 0.61, jz * 0.29) > DNST_KEEP.get(a_['dnst'], 1.0): continue   # 수관밀도 소·중은 성기게
                        h = hcal(i, j, max(3.0, float(sm[max(0, i - 3):i + 4, max(0, j - 3):j + 4].max())))
                        if a_ and a_['h']: h = a_['h'] * (0.88 + 0.24 * hash01(jx * 1.7, jz * 2.3))
                        trees.append([jx, jz, h, max(3.0, min(9.0, 0.45 * h)), 1])
        # 빼기
        keep = []
        for x, z, h, cw, fl in trees:
            i, j = min(n - 1, int((z - oz) / G)), min(n - 1, int((x - ox) / G))
            if any(math.hypot(x - a, z - b) < r for a, b, r in CORES): rep['drop_core'] += 1; continue
            if RF_TREE is not None and RF_TREE.query((x, z))[0] < 8: rep['drop_replica_forest'] = rep.get('drop_replica_forest', 0) + 1; continue
            if bld[i, j]: rep['drop_building'] += 1; continue
            if road[i, j]: rep['drop_road'] += 1; continue
            if lc_cov[i, j] and not lc_keep[i, j]: rep['drop_landcover'] += 1; continue   # 토지피복 2024 가 시가지·도로·나지·물 (2020 뒤 바뀐 자리)
            if len(st_pts) and np.min(np.hypot(st_pts[:, 0] - x, st_pts[:, 1] - z)) < 3: rep['drop_streettree'] += 1; continue
            fid = forest_id[i, j]; sid = stand_id[i, j]; lt_ = LC_TYPE.get(int(lc_code[i, j]))
            if sid:
                rep['in_stand'] += 1; g_ = kfs_group(STANDS[sid - 1][0]); rep['sp_kfs'] += 1
                if g_ >= 0: sp, inf = g_, 0
                else: sp, inf = (1 if hash01(x * 0.37, z * 0.53) < 0.5 else 0), 4   # 혼효림: 그루마다 반반 (임분은 자료, 그루 배정은 추정)
            elif lt_:
                rep['sp_landcover'] += 1
                if lt_ == 1: sp, inf = 0, 0
                elif lt_ == 2: sp, inf = 1, 0
                else: sp, inf = (1 if hash01(x * 0.37, z * 0.53) < 0.5 else 0), 4
            elif fid:
                lt = fr[fid - 1][1]
                if lt == 'broadleaved': sp, inf = 0, 0
                elif lt == 'needleleaved': sp, inf = 1, 0
                else:
                    u = hash01(x * 0.37, z * 0.53); sp, inf = (0 if u < 0.6 else 1 if u < 0.9 else 2), 2
                rep['sp_osm' if inf == 0 else 'sp_inferred'] += 1
            else: sp, inf = 3, 2; rep['sp_inferred'] += 1
            keep.append((x, z, h, cw, sp, fl | inf)); rep['fill' if fl else 'chm'] += 1
        if keep:
            a = np.zeros(len(keep), dtype=[('x', '<i2'), ('z', '<i2'), ('h', 'u1'), ('cw', 'u1'), ('sp', 'u1'), ('f', 'u1')])
            for k, (x, z, h, cw, sp, fl) in enumerate(keep):
                a[k] = (round((x - ox) * 10), round((z - oz) * 10), min(255, round(h * 4)), min(255, round(cw * 4)), sp, fl)
            open(os.path.join(OUT, 'trees', f'{tx}_{tz}.bin'), 'wb').write(gzip.compress(a.tobytes(), 9)); tiles_out.append(f'{tx}_{tz}')
        # 먼 산 덮개: 20 m 칸 수관 높이 (칸 안 p90) + 덮임 (CHM ≥ 2 m 비율), 건물·도로 칸 빼고
        ch = np.where(bld | road, 0, np.where(closed, np.clip(ct, sm, 25), sm))
        H = np.zeros((CN, CN), np.uint8); C = np.zeros((CN, CN), np.uint8)
        for a_ in range(CN):
            for b_ in range(CN):
                r0, r1 = max(0, int(a_ * CG - CG / 2)), min(n, int(a_ * CG + CG / 2)); c0, c1 = max(0, int(b_ * CG - CG / 2)), min(n, int(b_ * CG + CG / 2))
                w = ch[r0:r1, c0:c1]
                if w.size == 0: continue
                cov = (w >= 2).mean(); C[a_, b_] = round(cov * 255)
                if cov > 0: H[a_, b_] = min(255, round(np.percentile(w[w >= 2], 75) * 4))
        if C.any():
            open(os.path.join(OUT, 'canopy', f'{tx}_{tz}.bin'), 'wb').write(gzip.compress(H.tobytes() + C.tobytes(), 9)); can_out.append(f'{tx}_{tz}')
        rep['tiles'] += 1
        print(tx, tz, len(keep), 'trees', flush=True)
json.dump({'v': 1, 'tile': T, 'sp': SP, 'tiles': sorted(tiles_out), 'canopy': {'grid': CG, 'n': CN, 'tiles': sorted(can_out)},
           'source': 'High Resolution Canopy Height Maps — WRI & Meta, CC BY 4.0 (Maxar imagery); species inferred unless OSM leaf_type'},
          open(os.path.join(OUT, 'trees-index.json'), 'w', encoding='utf8'), ensure_ascii=False)
json.dump(rep, open(os.path.join(OUT, 'trees-report.json'), 'w')); print(rep)

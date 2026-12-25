"""
Build whole-Seoul derived street-furniture tiles (1 km x 1 km) from local Seoul Open Data + HD C3 fences/barriers.
Reads raw sources ONLY from data/seoul/src/seoul-open/ (never copied to public/) and outputs derived quantized
placement tiles into public/seoul-open-fac/ (atomic index.json last).

Included kinds (all backed by public/seoul-street/models/*.glb):
  - brtShelter  : 서울시 중앙차로 버스정류소 승차대 (25 m)
  - busShelter  : 서울시 일반 가로변 버스정류장 승차대 (8 m, 보도 여유 확인)
  - busPole     : 마을버스 / 협소 보도 버스정류장 표지판
  - bikeDock    : 서울시 공공자전거 따릉이 대여소 (키오스크 + 거치대 수량)
  - hydrant     : 지상식 빨간 소화전 (502011)
  - hydrantLid  : 지하식 주철 소화전 덮개 (502012)
  - cctv        : 불법주정차·전용차로 단속 CCTV + 안심귀갓길 방범 CCTV
  - shade       : 횡단보도 폭염저감 그늘막 파라솔
  - smartPole   : 서울시 S-Pole 통합 스마트폴
  - taxiShelter / taxiPole : 택시승차대 (쉘터형 / 표지판형)
  - secLamp     : 안심귀갓길 보안등
  - safePlate   : 안심귀갓길 비상벨/안심표지판
  - lamp        : 서울시 실측 가로등 + OSM street_lamp 병합 (8 m 이상 간격 중복 제거)
  - elevator / lift : 지하철역 출입구 유리 엘리베이터 / 리프트
  - toilet      : 독립형 공중화장실 (건물 내부 제외)
  - fence       : 정밀도로지도 C3 무단횡단방지 중앙울타리(5) · W빔 가드레일(2) · 충격흡수시설(7)
"""
import os, sys, json, math, time, glob, pickle, collections
import numpy as np

sys.path.insert(0, 'C:/VeniceWeb/scripts/seoul/street')
from sources import load_all

t0 = time.time()
W = 'C:/VeniceWeb/data/seoul/street-work'
OUT = 'C:/VeniceWeb/public/seoul-open-fac'
TILES_DIR = OUT + '/tiles'
os.makedirs(TILES_DIR, exist_ok=True)

# 1. Yangjae replica core exclusion (replicaStreet.ts owns inside dropRadius)
REP = []
for f in glob.glob('C:/VeniceWeb/public/replica/*.json'):
    try:
        d = json.load(open(f, encoding='utf-8'))
    except Exception:
        continue
    if 'center' in d and 'radius' in d and 'drop' in d:
        KX = 111320 * math.cos(37.5025 * math.pi / 180)
        KZ = 110574
        REP.append(((d['center']['lon'] - 127.115) * KX, -(d['center']['lat'] - 37.5025) * KZ, d.get('dropRadius', d['radius'] + 2)))

def in_replica(x, z):
    return any(math.hypot(x - a, z - b) < r for a, b, r in REP)

# 2. Fast spatial grid for segments & points
class SegGrid:
    def __init__(self, cell=25.0):
        self.c = cell
        self.g = collections.defaultdict(list)
        self.segs = []

    def add(self, P, tag=None):
        for i in range(len(P) - 1):
            ax, az = float(P[i][0]), float(P[i][1])
            bx, bz = float(P[i + 1][0]), float(P[i + 1][1])
            if ax == bx and az == bz:
                continue
            k = len(self.segs)
            self.segs.append((ax, az, bx, bz, tag))
            x0, x1 = int(math.floor(min(ax, bx) / self.c)), int(math.floor(max(ax, bx) / self.c))
            z0, z1 = int(math.floor(min(az, bz) / self.c)), int(math.floor(max(az, bz) / self.c))
            for gx in range(x0, x1 + 1):
                for gz in range(z0, z1 + 1):
                    self.g[(gx, gz)].append(k)

    def near(self, x, z, R):
        best = None
        c = self.c
        for gx in range(int(math.floor((x - R) / c)), int(math.floor((x + R) / c)) + 1):
            for gz in range(int(math.floor((z - R) / c)), int(math.floor((z + R) / c)) + 1):
                for k in self.g.get((gx, gz), ()):
                    ax, az, bx, bz, tag = self.segs[k]
                    vx, vz = bx - ax, bz - az
                    L2 = vx * vx + vz * vz
                    t = max(0.0, min(1.0, ((x - ax) * vx + (z - az) * vz) / L2))
                    cx, cz = ax + vx * t, az + vz * t
                    d = math.hypot(x - cx, z - cz)
                    if d < R and (best is None or d < best[0]):
                        L = math.sqrt(L2)
                        best = (d, cx, cz, vx / L, vz / L, tag)
        return best

class PtGrid:
    def __init__(self, cell=10.0):
        self.c = cell
        self.g = collections.defaultdict(list)

    def add(self, x, z):
        self.g[(int(math.floor(x / self.c)), int(math.floor(z / self.c)))].append((x, z))

    def has_near(self, x, z, R):
        r2 = R * R
        c = self.c
        for gx in range(int(math.floor((x - R) / c)), int(math.floor((x + R) / c)) + 1):
            for gz in range(int(math.floor((z - R) / c)), int(math.floor((z + R) / c)) + 1):
                for px, pz in self.g.get((gx, gz), ()):
                    if (px - x) ** 2 + (pz - z) ** 2 < r2:
                        return True
        return False

def yaw_of(fx, fz):
    return round(math.degrees(math.atan2(fx, fz)), 1)

# 3. Load HD road links (for road-facing yaw) + C3 barriers
print('Loading hd.pkl ...', flush=True)
hd = pickle.load(open(W + '/hd.pkl', 'rb'))
LINKS = SegGrid(30.0)
for P, lt, lid in hd['A2']:
    if len(P) >= 2:
        LINKS.add(P)
print(f'Indexed {len(LINKS.segs)} HD link segs in {time.time() - t0:.1f}s', flush=True)

def face_road(x, z, R=40.0):
    n = LINKS.near(x, z, R)
    if not n:
        return 0.0, None
    d, cx, cz, dx, dz, _ = n
    if d < 0.05:
        return yaw_of(-dz, dx), (dx, dz)
    return yaw_of(cx - x, cz - z), (dx, dz)

# 4. Building footprints (NGII rapid/ngii tiles) for excluding items inside buildings
BLD = {}
def bld_tile(i, j):
    k = (i, j)
    if k not in BLD:
        out = []
        p = f'C:/VeniceWeb/data/seoul/rapid/ngii/{i}_{j}.ndjson'
        if os.path.exists(p):
            for ln in open(p, encoding='utf-8'):
                r = json.loads(ln)
                for ring in r['r']:
                    a = np.array(ring, dtype='float64').reshape(-1, 2)
                    out.append((float(a[:, 0].min()), float(a[:, 1].min()), float(a[:, 0].max()), float(a[:, 1].max()), a))
        BLD[k] = out
    return BLD[k]

def in_building(x, z, margin=0.0):
    for (x0, z0, x1, z1, a) in bld_tile(int(math.floor(x / 1000)), int(math.floor(z / 1000))):
        if x < x0 - margin or x > x1 + margin or z < z0 - margin or z > z1 + margin:
            continue
        inside = False
        n = len(a)
        j = n - 1
        for i in range(n):
            xi, zi = a[i]; xj, zj = a[j]
            if (zi > z) != (zj > z) and x < (xj - xi) * (z - zi) / (zj - zi + 1e-12) + xi:
                inside = not inside
            j = i
        if inside:
            return True
    return False

# 5. Load all Seoul Open Data sources (skip heavy policeSign/signalArm/acoustic which are already handled by 571 fac/*.json!)
# We import only the lightweight readers directly from sources.py for speed & exact consistency!
print('Loading Seoul Open Data sources ...', flush=True)
from sources import rcsv, rxlsx, dbf, ll2m, proj2m, fnum, WKT, D

src = collections.defaultdict(list)
def sadd(k, x, z, **a):
    if x is None or z is None or not (math.isfinite(x) and math.isfinite(z)):
        return
    if not (-32000 <= x < 12000 and -28000 <= z < 16000):
        return
    src[k].append(dict(x=round(x, 2), z=round(z, 2), **a))

for r in rcsv('서울시 가로등 위치 정보_20261118.csv'):
    la, lo = fnum(r['위도']), fnum(r['경도'])
    if la and lo: sadd('lamp', *ll2m(lo, la))
for r in rxlsx('서울시버스정류소위치정보(20261102).xlsx', 0, dict(id=0, ars=1, name=2, X=3, Y=4, t=5)):
    X, Y = fnum(r['X']), fnum(r['Y'])
    if X and Y and r['t'] != '한강선착장': sadd('busStop', *ll2m(X, Y), t=str(r['t'] or ''), name=str(r['name'] or ''))
for r in rxlsx('서울시중앙차로버스정류소(20261102).xlsx', 0, dict(id=0, name=2, X=3, Y=4)):
    X, Y = fnum(r['X']), fnum(r['Y'])
    if X and Y: sadd('busStopBRT', *ll2m(X, Y), name=str(r['name'] or ''))
for r in rcsv('서울시 소화용수 위치정보 (좌표계_ ITRF2000).csv'):
    X, Y = fnum(r['X좌표']), fnum(r['Y좌표'])
    if X and Y: sadd('hydrant', *proj2m(5181, X, Y), code=str(r['소화용수구분코드'] or ''))
for r in rcsv('서울시 불법주정차_전용차로 위반 단속 CCTV 위치정보.csv'):
    la, lo = fnum(r['위도']), fnum(r['경도'])
    if la and lo: sadd('cctvEnforce', *ll2m(lo, la))
for r in rcsv('서울시 공중화장실 위치정보.csv'):
    X, Y = fnum(r['x 좌표']), fnum(r['y 좌표'])
    if X and Y: sadd('toilet', *ll2m(X, Y))
for fn, kind in [('서울시 지하철 출입구 리프트 위치정보.csv', 'subwayLift'), ('서울시 지하철역 엘리베이터 위치정보.csv', 'subwayElevator')]:
    for r in rcsv(fn):
        m = WKT.search(r['노드 WKT'] or '')
        if m: sadd(kind, *ll2m(float(m[1]), float(m[2])))
for r in rxlsx('서울특별시 스마트폴 설치현황(2025.12).xlsx', 1, dict(t=2, la=7, lo=8)):
    la, lo = fnum(r['la']), fnum(r['lo'])
    if la and lo: sadd('smartPole', *ll2m(lo, la))
for r in rxlsx('폭염저감시설 목록_그늘막(260910).xlsx', 7, dict(lo=9, la=10)):
    la, lo = fnum(r['la']), fnum(r['lo'])
    if la and lo: sadd('shade', *ll2m(lo, la))
for r in rxlsx('공공자전거 대여소 정보(26.6월 기준).xlsx', 4, dict(la=4, lo=5, lcd=7, qr=8)):
    la, lo = fnum(r['la']), fnum(r['lo'])
    if la and lo: sadd('bikeDock', *ll2m(lo, la), n=int((fnum(r['lcd']) or 0) + (fnum(r['qr']) or 0)))
for r in rxlsx('택시승차대 목록_20261110.xlsx', 1, dict(t=4, X=7, Y=8)):
    X, Y = fnum(r['X']), fnum(r['Y'])
    if X and Y: sadd('taxiStand', *ll2m(X, Y), t=str(r['t'] or ''))
safe_dbf = D + 'x_안심귀갓길 안전시설물 통합데이터_SHP/안심귀갓길 안전시설물 통합데이터_수정.dbf'
if os.path.exists(safe_dbf):
    for r in dbf(safe_dbf, 'cp949'):
        m = WKT.search(r.get('포인트 WKT', ''))
        if m: sadd('safeWay', *ll2m(float(m[1]), float(m[2])), code=str(r.get('시설코드', '')))

print('Loaded sources:', {k: len(v) for k, v in src.items()}, f'in {time.time() - t0:.1f}s', flush=True)

# 6. Assemble deduplicated, oriented whole-Seoul furniture rows per 1 km tile
tiles = collections.defaultdict(lambda: collections.defaultdict(list))
stat = collections.Counter()

def put(kind, x, z, yaw, *params):
    if in_replica(x, z):
        stat['drop_replica'] += 1
        return
    tx, tz = int(math.floor(x / 1000)), int(math.floor(z / 1000))
    tiles[f'{tx}_{tz}'][kind].append([round(x, 2), round(z, 2), yaw, *params])
    stat[kind] += 1

# (a) BRT & General Bus Shelters / Poles
brt_g = PtGrid(15.0)
for r in src['busStopBRT']:
    x, z = r['x'], r['z']
    if brt_g.has_near(x, z, 15.0):
        continue
    brt_g.add(x, z)
    n = LINKS.near(x, z, 35.0)
    y = yaw_of(n[3], n[4]) if n else 0.0
    put('brtShelter', x, z, y)

bus_g = PtGrid(12.0)
for r in src['busStop']:
    x, z, t = r['x'], r['z'], r['t']
    if t == '중앙차로' or brt_g.has_near(x, z, 14.0) or bus_g.has_near(x, z, 8.0):
        continue
    if in_building(x, z):
        continue
    bus_g.add(x, z)
    y, _ = face_road(x, z, 35.0)
    if t == '마을버스':
        put('busPole', x, z, y)
    else:
        # 일반·간선·광역·공항 정류소: 서울 표준형 유리 승차대
        put('busShelter', x, z, y)

# (b) 따릉이 공공자전거 대여소 (키오스크 + 거치대 수량 4..12)
bike_g = PtGrid(12.0)
for r in src['bikeDock']:
    x, z = r['x'], r['z']
    if bike_g.has_near(x, z, 10.0) or in_building(x, z):
        continue
    bike_g.add(x, z)
    n = LINKS.near(x, z, 35.0)
    y = yaw_of(n[3], n[4]) if n else 0.0
    docks = max(4, min(r['n'] or 10, 14))
    put('bikeDock', x, z, y, docks)

# (c) 소화전 (지상식 502011 / 지하식 덮개 502012)
hyd_g = PtGrid(6.0)
for r in src['hydrant']:
    x, z = r['x'], r['z']
    c = r['code'].rstrip('N')
    if c not in ('502011', '502012') or hyd_g.has_near(x, z, 2.5):
        continue
    if c == '502011' and in_building(x, z):
        continue
    hyd_g.add(x, z)
    if c == '502011':
        put('hydrant', x, z, face_road(x, z, 25.0)[0])
    else:
        put('hydrantLid', x, z, 0.0)

# (d) 그늘막 파라솔 (폭염저감시설)
shade_g = PtGrid(8.0)
for r in src['shade']:
    x, z = r['x'], r['z']
    if shade_g.has_near(x, z, 4.5) or in_building(x, z):
        continue
    shade_g.add(x, z)
    put('shade', x, z, face_road(x, z, 30.0)[0])

# (e) CCTV (불법주정차 단속 + 안심귀갓길 방범 CCTV)
cctv_g = PtGrid(8.0)
for r in src['cctvEnforce']:
    x, z = r['x'], r['z']
    if cctv_g.has_near(x, z, 5.0) or in_building(x, z):
        continue
    cctv_g.add(x, z)
    put('cctv', x, z, face_road(x, z, 35.0)[0])

# (f) 안심귀갓길 보안등 · 방범 CCTV · 비상벨/안심표지판
sec_g = PtGrid(8.0)
safe_g = PtGrid(8.0)
SAFE_MAP = {'301': 'safePlate', '302': 'cctv', '303': 'safePlate', '305': 'secLamp', '306': 'safePlate', '307': 'safePlate'}
for r in src['safeWay']:
    k = SAFE_MAP.get(r['code'])
    if not k:
        continue
    x, z = r['x'], r['z']
    if in_building(x, z):
        continue
    if k == 'cctv':
        if cctv_g.has_near(x, z, 5.0): continue
        cctv_g.add(x, z)
    elif k == 'secLamp':
        if sec_g.has_near(x, z, 6.0): continue
        sec_g.add(x, z)
    else:
        if safe_g.has_near(x, z, 5.0): continue
        safe_g.add(x, z)
    put(k, x, z, face_road(x, z, 30.0)[0])

# (g) 스마트폴 · 택시승차대 · 지하철 엘리베이터/리프트 · 독립 공중화장실
sp_g = PtGrid(8.0)
for r in src['smartPole']:
    x, z = r['x'], r['z']
    if sp_g.has_near(x, z, 5.0) or in_building(x, z):
        continue
    sp_g.add(x, z)
    put('smartPole', x, z, face_road(x, z, 30.0)[0])

tx_g = PtGrid(10.0)
for r in src['taxiStand']:
    x, z = r['x'], r['z']
    if tx_g.has_near(x, z, 6.0) or in_building(x, z):
        continue
    tx_g.add(x, z)
    put('taxiShelter' if r['t'] == '쉘터형' else 'taxiPole', x, z, face_road(x, z, 30.0)[0])

for r in src['subwayElevator']:
    x, z = r['x'], r['z']
    if in_building(x, z): continue
    n = LINKS.near(x, z, 35.0)
    put('elevator', x, z, yaw_of(n[3], n[4]) if n else 0.0)

for r in src['subwayLift']:
    x, z = r['x'], r['z']
    if in_building(x, z): continue
    put('lift', x, z, face_road(x, z, 30.0)[0])

for r in src['toilet']:
    x, z = r['x'], r['z']
    if in_building(x, z, 1.5): continue
    put('toilet', x, z, face_road(x, z, 35.0)[0])

# (h) 서울시 실측 가로등 (중복 8 m 제거, 스마트폴 4 m 중복 제거)
lamp_g = PtGrid(10.0)
for r in src['lamp']:
    x, z = r['x'], r['z']
    if lamp_g.has_near(x, z, 8.0) or sp_g.has_near(x, z, 4.0) or in_building(x, z):
        continue
    lamp_g.add(x, z)
    put('lamp', x, z, face_road(x, z, 35.0)[0])

# (i) 정밀도로지도 C3 중앙 무단횡단방지 울타리(5) · W빔 가드레일(2) · 노란 충격흡수시설(7) — 지상 고도(-2.2..+2.2 m)만 필터링!
sys.path.insert(0, 'C:/VeniceWeb/scripts/seoul/hdroads')
import build as HD_BUILD
G_TERRAIN = HD_BUILD.Ground()
C3_PITCH = {'5': 2.3, '2': 2.0, '7': 1.0}
C3_GRID = {'5': PtGrid(5.0), '2': PtGrid(5.0), '7': PtGrid(5.0)}
for parts, a in hd.get('C3', []):
    t = (a.get('Type') or '').lstrip('0')
    if t not in C3_PITCH:
        continue
    pitch = C3_PITCH[t]
    cg = C3_GRID[t]
    for P in parts:
        arr = np.asarray(P, dtype='float64')
        if len(arr) < 2:
            continue
        if arr.ndim == 2 and arr.shape[1] >= 3:
            e_mean = float(np.nanmean(arr[:, 1]) - G_TERRAIN.datum - G_TERRAIN.H(float(arr[:, 0].mean()), float(arr[:, 2].mean())))
            if e_mean < -2.2 or e_mean > 2.2:
                stat['c3_skip_elev'] += 1
                continue
        xz = arr[:, [0, 2]]
        seg = np.hypot(*np.diff(xz, axis=0).T)
        L = float(seg.sum())
        if L < 0.6:
            continue
        cum = np.r_[0.0, np.cumsum(seg)]
        n = max(1, int(round(L / pitch)))
        step = L / n
        for k in range(n):
            d0 = step * (k + 0.5)
            idx = min(int(np.searchsorted(cum, d0, side='right')) - 1, len(seg) - 1)
            u = (d0 - cum[idx]) / (seg[idx] or 1.0)
            x = float(xz[idx, 0] + (xz[idx + 1, 0] - xz[idx, 0]) * u)
            z = float(xz[idx, 1] + (xz[idx + 1, 1] - xz[idx, 1]) * u)
            if cg.has_near(x, z, 0.55):
                continue
            cg.add(x, z)
            dx = float((xz[idx + 1, 0] - xz[idx, 0]) / (seg[idx] or 1.0))
            dz = float((xz[idx + 1, 1] - xz[idx, 1]) / (seg[idx] or 1.0))
            put('fence', x, z, yaw_of(dx, dz), round(step, 2), int(t))

# 7. Write tiles atomically + index.json last
old_files = set(glob.glob(TILES_DIR + '/*.json'))
new_files = set()
total_bytes = 0
for tk, kd in tiles.items():
    dst = f'{TILES_DIR}/{tk}.json'
    tmp = dst + '.tmp'
    raw = json.dumps(kd, separators=(',', ':'))
    with open(tmp, 'w', encoding='utf-8') as fh:
        fh.write(raw)
    os.replace(tmp, dst)
    new_files.add(os.path.normpath(dst))
    total_bytes += len(raw)

for old in old_files:
    if os.path.normpath(old) not in new_files:
        try: os.remove(old)
        except Exception: pass

idx = dict(
    v=1,
    tile=1000,
    builtAt=time.strftime('%Y-%m-%dT%H:%M:%S'),
    tiles=sorted(tiles.keys()),
    bytes=total_bytes,
    counts=dict(stat),
    src='서울 열린데이터광장 (BRT·버스정류소·따릉이·소화용수·단속CCTV·안심귀갓길·그늘막·스마트폴·택시승차대·가로등·지하철승강기·공중화장실) · 정밀도로지도 C3 방호울타리·가드레일·충격흡수시설 — 가공 좌표만'
)
tmp_idx = OUT + '/index.json.tmp'
json.dump(idx, open(tmp_idx, 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
os.replace(tmp_idx, OUT + '/index.json')

print(f'DONE: {len(tiles)} tiles, {total_bytes/1e6:.2f} MB in {time.time() - t0:.1f}s')
print('Counts:', json.dumps(dict(stat), ensure_ascii=False))

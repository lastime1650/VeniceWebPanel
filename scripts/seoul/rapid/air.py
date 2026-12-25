# 신속 서울 건물: 스마트서울맵 항공영상 (서울시 항공(Only), EPSG:5179) 받기·이어 붙이기
#  이 PC 전용 참고 자료 — public/ 에 넣거나 텍스처로 쓰지 않음. 건물마다 뽑은 값(지붕 종류 번호 등)만 결과에 들어감
#  단계 14 = 0.25 m/px (256 px = 64 m), 13 = 0.5 m, 12 = 1 m, 11 = 2 m. 타일 x: E = 90112 + s·x, y: 아래에서 위로 N = 1192896 + s·y
#  캐시: refs/satellite/rapid/<단계>/<x>_<y>.png (없는 타일은 .none). 여러 프로세스(에이전트)가 같이 받아도 전체 초당 RATE 장을 넘지 않게 파일 잠금
#  python scripts/seoul/rapid/air.py fetch <단계> <x0> <z0> <x1> <z1>     (지도 미터 상자)
import os, sys, time, math, io, json, urllib.request
import numpy as np
from PIL import Image
from pyproj import Transformer

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..', '..'))
AIR = os.path.join(ROOT, 'refs', 'satellite', 'rapid')
KEY = 'ea061e94268b45c0b4ac9859a7b591af'   # 페이지 자체 키 (window.BASE_MAP_SATE_ONLY)
URL = 'https://map.seoul.go.kr/smgis2/mapsvr/getTileMap?key=' + KEY + '&URL=http://smjd3:7070/MapAppServer/Service?timg=dawul_onlyair/{z}/{j}/{k}/{x}_{y}.png'
REFERER = 'https://map.seoul.go.kr/smgis2/seoulMap'
RATE = float(os.environ.get('AIR_RATE', '4'))   # 모든 프로세스 합쳐 초당 장 수
E0, N0 = 90112, 1192896
ORIGIN = (37.5025, 127.115)
KX = 111320 * math.cos(math.radians(ORIGIN[0])); KZ = 110574
_to5179 = Transformer.from_crs(4326, 5179, always_xy=True)
_from5179 = Transformer.from_crs(5179, 4326, always_xy=True)

def tile_m(level): return 64 * 2 ** (14 - level)
def res(level): return tile_m(level) / 256

def local_to_en(x, z):
    """지도 미터 (x 동, z 남) → EPSG:5179 (E, N). 배열도 됨"""
    lon = ORIGIN[1] + np.asarray(x) / KX; lat = ORIGIN[0] - np.asarray(z) / KZ
    return _to5179.transform(lon, lat)

def en_to_local(E, N):
    lon, lat = _from5179.transform(E, N)
    return (np.asarray(lon) - ORIGIN[1]) * KX, -(np.asarray(lat) - ORIGIN[0]) * KZ

def _throttle():
    """프로세스 사이 공유 속도 제한: 다음 허락 시각을 파일에 (O_EXCL 잠금)"""
    os.makedirs(AIR, exist_ok=True)
    lock, stamp = os.path.join(AIR, '.rate.lock'), os.path.join(AIR, '.rate')
    while True:
        try:
            fd = os.open(lock, os.O_CREAT | os.O_EXCL | os.O_WRONLY); break
        except (FileExistsError, PermissionError):   # 윈도에선 지우는 중인 잠금 파일에 PermissionError (서대문 에이전트, 2026-12-11)
            try:
                if time.time() - os.path.getmtime(lock) > 10: os.remove(lock)   # 죽은 잠금
            except OSError: pass
            time.sleep(0.02)
    try:
        now = time.time()
        try: nxt = float(open(stamp).read() or 0)
        except Exception: nxt = 0
        at = max(now, nxt)
        try: open(stamp, 'w').write(str(at + 1.0 / RATE))
        except OSError: pass
    finally:
        os.close(fd)
        try: os.remove(lock)
        except OSError: pass
    if at > now: time.sleep(at - now)

def tile_path(level, x, y): return os.path.join(AIR, str(level), f'{x}_{y}.png')

def get_tile(level, x, y, fetch=True):
    """타일 그림 (RGB numpy) 또는 None (범위 밖)"""
    p = tile_path(level, x, y)
    if os.path.exists(p): return np.asarray(Image.open(p).convert('RGB'))
    if os.path.exists(p + '.none') or not fetch: return None
    os.makedirs(os.path.dirname(p), exist_ok=True)
    u = URL.format(z=level, j=x // 50, k=y // 50, x=x, y=y)
    for attempt in range(4):
        _throttle()
        try:
            req = urllib.request.Request(u, headers={'Referer': REFERER, 'User-Agent': 'Mozilla/5.0'})
            data = urllib.request.urlopen(req, timeout=20).read()
            if len(data) < 200 or not data.startswith(b'\x89PNG'):
                # 빈 타일 (투명 단색 169 B). 단계 13 피라미드엔 구멍이 있고 14 엔 사진이 있음 (은평 -17_-14) → 14 네 장을 줄여 채움
                t = compose_from_finer(level, x, y) if level < 14 else None
                if t is None: open(p + '.none', 'w').close(); return None
                Image.fromarray(t).save(p + '.part.png'); os.replace(p + '.part.png', p)
                return t
            im = Image.open(io.BytesIO(data)).convert('RGB')
            open(p + '.part', 'wb').write(data); os.replace(p + '.part', p)
            return np.asarray(im)
        except Exception as e:
            time.sleep(2 + attempt * 3)
    return None

def compose_from_finer(level, x, y):
    """한 단계 고운 타일 4장(같은 5179 격자, x·y 두 배) → 2×2 평균으로 줄인 256 타일. 넷 다 없으면 None"""
    q = [[get_tile(level + 1, 2 * x + dx, 2 * y + dy) for dx in (0, 1)] for dy in (1, 0)]   # 위 행 = 북쪽 (y 큰 쪽)
    if all(t is None for row in q for t in row): return None
    big = np.zeros((512, 512, 3), np.uint8); big[:] = FILL.astype(np.uint8)
    for r, row in enumerate(q):
        for c, t in enumerate(row):
            if t is not None: big[r * 256:(r + 1) * 256, c * 256:(c + 1) * 256] = t
    return big.reshape(256, 2, 256, 2, 3).mean(axis=(1, 3)).round().astype(np.uint8)

def tiles_for(level, x0, z0, x1, z1):
    xs, zs = [x0, x1, x0, x1], [z0, z0, z1, z1]
    E, N = local_to_en(xs, zs)
    s = tile_m(level)
    return range(int((min(E) - E0) // s), int((max(E) - E0) // s) + 1), range(int((min(N) - N0) // s), int((max(N) - N0) // s) + 1)

def fetch(level, x0, z0, x1, z1, verbose=True, threads=3):
    """빠진 타일 받기: 연결 threads 개 (요청 하나가 ~0.9 s 걸림) — 속도는 전체 RATE 로 묶임"""
    from concurrent.futures import ThreadPoolExecutor
    rx, ry = tiles_for(level, x0, z0, x1, z1)
    todo = [(x, y) for x in rx for y in ry if not os.path.exists(tile_path(level, x, y)) and not os.path.exists(tile_path(level, x, y) + '.none')]
    if verbose: print(f'level {level}: {len(rx) * len(ry)} tiles, {len(todo)} to fetch', flush=True)
    done = [0]
    def one(t):
        get_tile(level, *t); done[0] += 1
        if verbose and done[0] % 200 == 0: print(f'  {done[0]}/{len(todo)}', flush=True)
    with ThreadPoolExecutor(threads) as ex: list(ex.map(one, todo))

FILL = np.array([71, 112, 76], np.float32)   # 서울 밖 채움색 (레벨 13·14 공통)

def real_mask(t, b=8, tol=1.5):
    """서울 밖은 단색으로 채워져 온다: 8×8 블록 표준편차가 거의 0이면 사진 없음. 경계 블록은 이웃까지 지워 가장자리 오판을 막는다"""
    g = t.astype(np.float32).mean(2)
    n = 256 // b
    sd = g.reshape(n, b, n, b).std(axis=(1, 3))
    mc = t.astype(np.float32).reshape(n, b, n, b, 3).mean(axis=(1, 3))
    flat = (sd < tol) & (np.abs(mc - FILL).max(2) < 3)
    if not flat.any(): return True
    f2 = flat.copy()
    f2[1:] |= flat[:-1]; f2[:-1] |= flat[1:]; f2[:, 1:] |= flat[:, :-1]; f2[:, :-1] |= flat[:, 1:]
    return ~np.repeat(np.repeat(f2, b, 0), b, 1)

class Mosaic:
    """지도 미터 상자의 항공 모자이크 (EPSG:5179 격자 그대로). px(x, z) → (열, 행)"""
    def __init__(self, level, x0, z0, x1, z1, fetch=True):
        rx, ry = tiles_for(level, x0, z0, x1, z1)
        self.level, self.s, self.res = level, tile_m(level), res(level)
        self.tx0, self.ty1 = rx.start, ry.stop - 1
        W, H = len(rx) * 256, len(ry) * 256
        self.img = np.zeros((H, W, 3), np.uint8)
        self.have = np.zeros((H, W), bool)
        for x in rx:
            for y in ry:
                t = get_tile(level, x, y, fetch)
                if t is None: continue
                c, r = (x - rx.start) * 256, (self.ty1 - y) * 256
                self.img[r:r + 256, c:c + 256] = t; self.have[r:r + 256, c:c + 256] = real_mask(t)
        self.west = E0 + rx.start * self.s
        self.north = N0 + (self.ty1 + 1) * self.s
    def px(self, x, z):
        E, N = local_to_en(x, z)
        return (np.asarray(E) - self.west) / self.res, (self.north - np.asarray(N)) / self.res
    def georef(self):
        return {'crs': 'EPSG:5179', 'res_m': self.res, 'west_E': self.west, 'north_N': self.north, 'size_px': [self.img.shape[1], self.img.shape[0]]}

class JpgMosaic:
    """이미 붙여 둔 모자이크 (예: refs/satellite/yangjae/seoul-air/*.jpg + 같은 이름 .json georef)"""
    def __init__(self, jpg):
        g = json.load(open(os.path.splitext(jpg)[0] + '.json'))
        self.img = np.asarray(Image.open(jpg).convert('RGB'))
        self.res, self.west, self.north = g['res_m'], g['west_E'], g['north_N']
        self.have = np.ones(self.img.shape[:2], bool)
    def px(self, x, z):
        E, N = local_to_en(x, z)
        return (np.asarray(E) - self.west) / self.res, (self.north - np.asarray(N)) / self.res

if __name__ == '__main__':
    if sys.argv[1] == 'fetch':
        lv = int(sys.argv[2]); x0, z0, x1, z1 = map(float, sys.argv[3:7])
        fetch(lv, x0, z0, x1, z1)

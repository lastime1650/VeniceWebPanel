# terrain-river 공용 도구 (2026-12-14, terrain-river 세션 소유)
#  - NGII 1:5,000 층 읽기 (zip 에서 scratch 로 풀어 캐시, 고리 방향으로 다각형 만들기)
#  - 5 m 마디 격자(타일과 같은 정렬: x, z 가 5 의 배수) 위 래스터화, 타일 모자이크 읽기/쓰기
#  NGII 원자료는 이 PC 에만 (data/seoul/ground/river/cache). public 에는 가공한 높이 타일만.
import os, sys, glob, zipfile, json, math, gzip, struct, hashlib
import numpy as np
ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..', '..'))
sys.path.insert(0, os.path.join(ROOT, 'scripts', 'seoul', 'hdroads'))
sys.path.insert(0, os.path.join(ROOT, 'scripts', 'seoul', 'terrain'))
C5SRC = os.path.join(ROOT, 'data/seoul/src/ngii/contin5000')
RWORK = os.path.join(ROOT, 'data/seoul/ground/river')
CACHE = os.path.join(RWORK, 'cache')
DATUM = 29.24
STEP = 5.0
ORIGIN = (37.5025, 127.115); KX = 111320 * math.cos(math.radians(ORIGIN[0])); KZ = 110574


def ll(x, z):
    return ORIGIN[0] - np.asarray(z) / KZ, ORIGIN[1] + np.asarray(x) / KX


def xz(lat, lon):
    return (np.asarray(lon) - ORIGIN[1]) * KX, -(np.asarray(lat) - ORIGIN[0]) * KZ


def _dec(b): return b.decode('cp949', 'replace')


def c5k(code):
    """NGII 1:5,000 층 → [(kind, [ndarray(n,2) 지도 x,z]), attr] (zip 에서 풀어 캐시)"""
    import hdshp
    d = os.path.join(CACHE, 'c5k', code)
    if not os.path.exists(d + '/x.shp'):
        os.makedirs(d, exist_ok=True)
        z = glob.glob(f'{C5SRC}/*_{code}.zip')[0]
        with zipfile.ZipFile(z) as f:
            for n in f.namelist():
                ext = n.lower().rsplit('.', 1)[-1]
                if ext in ('shp', 'shx', 'dbf', 'prj'): open(f'{d}/x.{ext}', 'wb').write(f.read(n))
    old = hdshp._dec; hdshp._dec = _dec
    try: rows = hdshp.dbf(d + '/x.dbf')
    finally: hdshp._dec = old
    recs = hdshp.shp(d + '/x.shp'); out = []
    for rec, row in zip(recs, rows):
        if rec is None: continue
        k, parts = rec; g = []
        for P in parts:
            x, z = hdshp.tomap(P[:, 0], P[:, 1]); g.append(np.c_[x, z])
        out.append((k, g, row))
    return out


def sarea(P): return 0.5 * np.sum(P[:-1, 0] * P[1:, 1] - P[1:, 0] * P[:-1, 1])


def poly_from_rings(g):
    """고리 방향으로 다각형 (지도 좌표: 바깥 = 양의 넓이). NGII 큰 면은 고리 순서가 섞여 있다 (E0032111)."""
    from shapely.geometry import Polygon
    from shapely.ops import unary_union
    outs = [Polygon(P).buffer(0) for P in g if len(P) >= 4 and sarea(P) > 0]
    holes = [Polygon(P).buffer(0) for P in g if len(P) >= 4 and sarea(P) < 0]
    if not outs: return None
    o = unary_union(outs)
    if holes: o = o.difference(unary_union(holes))
    return None if o.is_empty else o


class Grid:
    """5 m 마디 격자: 마디 (i, j) = (x0 + i·S, z0 + j·S). x0, z0 는 S 의 배수 (타일 마디와 같은 자리)."""
    def __init__(self, x0, z0, x1, z1, S=STEP):
        self.S = S
        self.x0 = math.floor(x0 / 1000) * 1000; self.z0 = math.floor(z0 / 1000) * 1000
        self.x1 = math.ceil(x1 / 1000) * 1000; self.z1 = math.ceil(z1 / 1000) * 1000
        self.nx = int(round((self.x1 - self.x0) / S)) + 1; self.nz = int(round((self.z1 - self.z0) / S)) + 1

    def xs(self): return self.x0 + np.arange(self.nx) * self.S
    def zs(self): return self.z0 + np.arange(self.nz) * self.S

    def ij(self, x, z):
        return np.round((np.asarray(z) - self.z0) / self.S).astype(int), np.round((np.asarray(x) - self.x0) / self.S).astype(int)

    def inside(self, j, i): return (j >= 0) & (j < self.nz) & (i >= 0) & (i < self.nx)

    def sample(self, A, x, z, order=1):
        from scipy import ndimage
        return ndimage.map_coordinates(A, [(np.asarray(z) - self.z0) / self.S, (np.asarray(x) - self.x0) / self.S], order=order, mode='nearest')

    def tiles(self):
        return [(tx, tz) for tz in range(self.z0 // 1000, self.z1 // 1000) for tx in range(self.x0 // 1000, self.x1 // 1000)]

    def tile_slice(self, tx, tz):
        j0 = int(round((tz * 1000 - self.z0) / self.S)); i0 = int(round((tx * 1000 - self.x0) / self.S))
        n = int(round(1000 / self.S)) + 1
        return slice(j0, j0 + n), slice(i0, i0 + n)

    def rasterize(self, geom, value=True):
        """다각형 → bool (마디 중심 기준, PIL 폴리곤 채움)"""
        import shapely
        from PIL import Image, ImageDraw
        im = Image.new('1', (self.nx, self.nz), 0); dr = ImageDraw.Draw(im)
        def pix(c):
            c = np.asarray(c); return [tuple(p) for p in np.c_[(c[:, 0] - self.x0) / self.S, (c[:, 1] - self.z0) / self.S]]
        for p in shapely.get_parts(geom):
            if p.geom_type != 'Polygon' or p.is_empty: continue
            dr.polygon(pix(p.exterior.coords), fill=1)
            for r in p.interiors: dr.polygon(pix(r.coords), fill=0)
        return np.asarray(im, dtype=bool)

    def draw_lines(self, lines, width_px=1):
        from PIL import Image, ImageDraw
        im = Image.new('1', (self.nx, self.nz), 0); dr = ImageDraw.Draw(im)
        for P in lines:
            P = np.asarray(P)
            if len(P) < 2: continue
            dr.line([tuple(p) for p in np.c_[(P[:, 0] - self.x0) / self.S, (P[:, 1] - self.z0) / self.S]], fill=1, width=width_px)
        return np.asarray(im, dtype=bool)


def dec_tile(path):
    raw = gzip.decompress(open(path, 'rb').read())
    magic, ver, n, st, ox, oz, base, q, _ = struct.unpack_from('<IHHfiiffI', raw, 0)
    d = np.frombuffer(raw, '<i2', n * n, 32).reshape(n, n).astype(np.int64)
    v = np.cumsum(np.c_[np.cumsum(d[:, 0])[:, None], d[:, 1:]], axis=1)
    return dict(ox=ox, oz=oz, n=n, step=st, base=base, q=q, v=v)


def enc_tile(tx, tz, a, n=201, step=5.0, Q=0.02):
    """y 격자 (고도 − datum) → SGRD gz 바이트 (dtm.py tiles 와 같은 형식)"""
    base = float(np.float32(math.floor(float(a.min()) / Q) * Q))
    v = np.round((a.astype(np.float64) - base) / Q).astype(np.int64)
    assert v.min() >= 0 and v.max() < 32767, (tx, tz, v.max())
    d = v.copy(); d[:, 1:] = v[:, 1:] - v[:, :-1]; d[1:, 0] = v[1:, 0] - v[:-1, 0]
    raw = struct.pack('<IHHfiiffI', 0x44524753, 1, n, float(step), tx * 1000, tz * 1000, base, Q, 0) + d.astype('<i2').tobytes()
    return gzip.compress(raw, 9, mtime=0)


def mosaic(tdir, G):
    """타일 폴더 → G 격자 위 y (없는 타일 NaN)"""
    A = np.full((G.nz, G.nx), np.nan, np.float32)
    for tx, tz in G.tiles():
        p = f'{tdir}/{tx}_{tz}.bin'
        if not os.path.exists(p): continue
        t = dec_tile(p); sj, si = G.tile_slice(tx, tz)
        A[sj, si] = t['base'] + t['v'] * t['q']
    return A


def base_hash(tdir):
    idx = json.load(open(f'{tdir}/index.json', encoding='utf8'))
    if idx.get('baseHash'): return idx['baseHash']                 # terrain-core 가 적은 값 (PLAN §4)
    s = '\n'.join(f'{k}:{v[1]}' for k, v in sorted(idx['tiles'].items()))
    return hashlib.md5(s.encode()).hexdigest()[:12]


def log(*a):
    import time
    print(time.strftime('[%H:%M:%S]'), *a, flush=True)


def publish_preview(src, dst=os.path.join(ROOT, 'public/seoul-ground-river')):
    """미리보기 공개 (terrain-river 전용 폴더): 타일마다 원자 복사 → index.json 맨 끝 → 목록에 없는 타일 지움.
    실행: RENDER_LANE=public node scripts/render/render-lock.mjs run -- python -I -X utf8 scripts/seoul/terrain/river_publish.py <src>"""
    sys.path.insert(0, os.path.join(ROOT, 'scripts/render'))
    from atomic_write import atomic_copy
    os.makedirs(dst, exist_ok=True)
    idx = json.load(open(f'{src}/index.json', encoding='utf8')); keys = set(idx['tiles'])
    n = 0
    for k in sorted(keys):
        s = f'{src}/{k}.bin'; d = f'{dst}/{k}.bin'
        if os.path.exists(d) and os.path.getsize(d) == os.path.getsize(s) and open(d, 'rb').read() == open(s, 'rb').read(): continue
        atomic_copy(s, d); n += 1
    atomic_copy(f'{src}/index.json', f'{dst}/index.json')
    stale = [f for f in os.listdir(dst) if f.endswith('.bin') and f[:-4] not in keys]
    for f in stale: os.remove(f'{dst}/{f}')
    log('preview published', dst, 'copied', n, 'of', len(keys), 'removed', len(stale))

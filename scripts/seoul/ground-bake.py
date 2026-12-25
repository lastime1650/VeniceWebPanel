# 복제 구역 둘레의 실제 땅 높이 (maplab '사진처럼' 모드 전용): public/backdrop/<area>.ground.png (+ .json)
#  python scripts/seoul/ground-bake.py yangjae
#  · 원본: Copernicus GLO-30 (표면 모델: 건물·나무 꼭대기 포함) — refs/dem/copernicus/
#  · 건물: OSM 건물 바닥(+12 m) 자리는 비우고 둘레 땅으로 메움
#  · 숲·공원: OSM 숲/공원 다각형 안은 나무 높이만큼 뺌 — 경계 안쪽·바깥쪽 높이 차(가운데값)로 구역마다 맞춤 (8~16 m)
#  · 그 뒤 흐림(σ 40 m), 복제 구역 핵심(길·건물에서 250 m 안)은 0, 250→400 m 부드럽게 이어짐
#  · png: R*256+G = (높이 m + 100) * 10, 격자 step m, 서→동 x, 북→남 z (지도 좌표)
import sys, json, math, urllib.request, concurrent.futures as cf
import numpy as np, tifffile
from PIL import Image, ImageDraw
from scipy import ndimage
from scipy.spatial import cKDTree

area = sys.argv[1]
ORIGIN = (37.5025, 127.115); KX = 111320 * math.cos(math.radians(ORIGIN[0])); KZ = 110574
spec = json.load(open(f'public/replica/{area}.json', encoding='utf8'))
# 숲 채우기(forest.json)는 땅 위에 얹는 것 — 평평하게 할 핵심에 넣지 않음
parts = [json.load(open(f'public/replica/{p}', encoding='utf8')) for p in spec.get('parts', []) if 'forest' not in p]

# 핵심 = 복제 자료(길·건물·시설)에 나오는 모든 좌표
pts = []
def walk(o):
    if isinstance(o, list):
        if len(o) >= 2 and all(isinstance(v, (int, float)) for v in o[:2]) and -9000 < o[0] < -5000 and 1000 < o[1] < 3500:
            for i in range(0, len(o) - 1, 2):
                if isinstance(o[i], (int, float)) and isinstance(o[i + 1], (int, float)): pts.append((o[i], o[i + 1]))
        else:
            for v in o: walk(v)
    elif isinstance(o, dict):
        x, z = o.get('x'), o.get('z')
        if isinstance(x, (int, float)) and isinstance(z, (int, float)) and -9000 < x < -5000: pts.append((x, z))
        for v in o.values(): walk(v)
for o in [spec] + parts: walk(o)
pts = np.array(pts)
# 격자 가운데 = 구역 중심(spec center) — 좌표 평균은 먼 자료 하나에 끌려감
c0 = spec.get('center')
cx, cz = ((c0['lon'] - ORIGIN[1]) * KX, -(c0['lat'] - ORIGIN[0]) * KZ) if c0 else (pts[:, 0].mean(), pts[:, 1].mean())
half, step = 2000, 10
n = int(2 * half / step) + 1
x0, z0 = round(cx - half), round(cz - half)
xs = x0 + np.arange(n) * step; zs = z0 + np.arange(n) * step
X, Z = np.meshgrid(xs, zs)

# 표면 모델 고도
T = [tifffile.imread(f'refs/dem/copernicus/Copernicus_DSM_COG_10_N37_00_E{e}_00_DEM.tif').astype(np.float32) for e in (126, 127)]
H = T[0].shape[0]; W = T[1].shape[1]
dsm = np.concatenate([T[0] if T[0].shape[1] == W else np.array(Image.fromarray(T[0]).resize((W, H))), T[1]], axis=1)
lon = ORIGIN[1] + X / KX; lat = ORIGIN[0] - Z / KZ
row = (38.0 - lat) * H; col = (lon - 126.0) * W
h = ndimage.map_coordinates(dsm, [row - 0.5, col - 0.5], order=1, mode='nearest')

# OSM 칸 불러오기 (vite 의 /api/seoul/chunk)
C = 200
def get(ij):
    i, j = ij
    try:
        with urllib.request.urlopen(f'http://localhost:5173/api/seoul/chunk?cx={i}&cz={j}', timeout=60) as r: return json.load(r)
    except Exception: return None
cells = [(i, j) for i in range(int(math.floor(x0 / C)), int(math.floor((x0 + 2 * half) / C)) + 1) for j in range(int(math.floor(z0 / C)), int(math.floor((z0 + 2 * half) / C)) + 1)]
with cf.ThreadPoolExecutor(6) as ex: chunks = [c for c in ex.map(get, cells) if c]
def raster(polys, grow=0):
    im = Image.new('L', (n, n), 0); g = ImageDraw.Draw(im)
    for p in polys:
        q = [((p[k] - x0) / step, (p[k + 1] - z0) / step) for k in range(0, len(p) - 1, 2)]
        if len(q) >= 3: g.polygon(q, fill=1)
    m = np.asarray(im) > 0
    return ndimage.binary_dilation(m, iterations=max(0, int(round(grow / step)))) if grow else m
bpolys = [b[0] for ch in chunks for b in ch.get('b', [])]
woods = {}
for ch in chunks:
    for a in ch.get('a', []):
        if a[0] in ('park', 'wood', 'forest', 'nature_reserve', 'scrub'):
            for p in a[1]: woods.setdefault(a[0], []).append(p)
bmask = raster(bpolys, 12)

# 숲·공원: 다각형마다 경계 안/밖 높이 차로 나무 높이
canopy = np.zeros_like(h)
ring = lambda m, r: ndimage.binary_dilation(m, iterations=r) & ~m
for kind, polys in woods.items():
    for p in polys:
        m = raster([p])
        if m.sum() < 6: continue
        inner = m & ~ndimage.binary_erosion(m, iterations=2); outer = ring(m, 2) & ~bmask
        if inner.sum() < 3 or outer.sum() < 3: c = 12.0
        else: c = float(np.clip(np.median(h[inner]) - np.median(h[outer]), 8, 16))
        canopy = np.where(m, np.maximum(canopy, c), canopy)
g = h - ndimage.gaussian_filter(canopy, 1.0)

# 건물 자리 비우고 둘레로 메움
g = np.where(bmask, np.nan, g)
for _ in range(200):
    nanm = np.isnan(g)
    if not nanm.any(): break
    v = np.where(nanm, 0, g); w = (~nanm).astype(float)
    s = ndimage.uniform_filter(v, 3) ; c = ndimage.uniform_filter(w, 3)
    fill = np.where(c > 0, s / np.maximum(c, 1e-6), np.nan)
    g = np.where(nanm, fill, g)
g = np.nan_to_num(g, nan=float(np.nanmedian(g)))
g = ndimage.gaussian_filter(g, 2.0)

# 핵심 0 + 이음: 복제 길(OSM 폭 + 보도 5 m), 건물 바닥, 섬, 놓은 시설·자료 좌표에서 40 m 안은 0, 80 m 까지 이어짐
core = np.zeros((n, n), bool)
pi = np.round((pts - [x0, z0]) / step).astype(int); ok = (pi >= 0).all(1) & (pi < n).all(1); core[pi[ok, 1], pi[ok, 0]] = True
fps = [b['footprint'] for o in parts for b in o.get('buildings', []) if b.get('footprint')]
core |= raster([[v for q in f for v in q] if isinstance(f[0], list) else f for f in fps])
core |= raster([[v for q in f for v in q] for o in parts for f in o.get('roadFill', [])])
tree = cKDTree(pts)
im = Image.new('L', (n, n), 0); dr = ImageDraw.Draw(im)
for ch in chunks:
    for r in ch.get('r', []):
        # 구간마다: 복제 자료에서 150 m 안의 구간만 (긴 길 하나가 몇 km 를 평평하게 만들지 않게)
        # 평평하게 두는 길 = 복제한 찻길만 (복제 자료 30 m 안의 구간). 공원 길·오솔길·언덕길은 땅을 따라감
        if r[0] in ('path', 'footway', 'steps', 'track', 'cycleway', 'bridleway', 'pedestrian', 'service', 'corridor'): continue
        q = np.array(r[2]).reshape(-1, 2)
        if len(q) < 2: continue
        near = tree.query(q, distance_upper_bound=30)[0] < np.inf
        for k in range(len(q) - 1):
            if near[k] or near[k + 1]:
                dr.line([tuple((q[k] - [x0, z0]) / step), tuple((q[k + 1] - [x0, z0]) / step)], fill=1, width=max(1, int(round((r[1] + 10) / step))))
core |= np.asarray(im) > 0
d = ndimage.distance_transform_edt(~core) * step
ref = float(np.median(g[core]))
t = np.clip((d - 40) / 40, 0, 1); w = t * t * (3 - 2 * t)
out = (g - ref) * w
# 비탈 ≤ 35° (사진의 숲 비탈): 이웃보다 step·tan35 넘게 솟거나 꺼지지 않게
k = step * math.tan(math.radians(35))
for _ in range(400):
    hi = ndimage.grey_erosion(out, size=3) + k; lo = ndimage.grey_dilation(out, size=3) - k
    nxt = np.clip(out, lo, hi); nxt[core] = 0
    if np.abs(nxt - out).max() < 0.01: break
    out = nxt
v = np.round((np.clip(out, -99, 600) + 100) * 10).astype(np.uint32)
img = np.zeros((n, n, 3), np.uint8); img[..., 0] = v >> 8; img[..., 1] = v & 255
Image.fromarray(img).save(f'public/backdrop/{area}.ground.png')
# 표면 높이(땅+나무+건물, 원본 DSM − ref, 흐림 없음): 숲 채우기용 — 나무 꼭대기 = dsm, 나무 높이 = dsm − ground (길 세션)
sv = np.round((np.clip(h - ref, -99, 600) + 100) * 10).astype(np.uint32)
simg = np.zeros((n, n, 3), np.uint8); simg[..., 0] = sv >> 8; simg[..., 1] = sv & 255
Image.fromarray(simg).save(f'public/backdrop/{area}.dsm.png')
json.dump({'x0': x0, 'z0': z0, 'step': step, 'n': n, 'ref': ref, 'src': 'Copernicus DEM GLO-30 − OSM canopy/buildings'}, open(f'public/backdrop/{area}.ground.json', 'w'))
print('grid', n, 'chunks', len(chunks), 'buildings', len(bpolys), 'woods', {k: len(v) for k, v in woods.items()}, 'ref', round(ref, 1), 'range', round(float(out.min()), 1), round(float(out.max()), 1))
np.save("C:/Users/ADMINI~1/AppData/Local/Temp/claude/s/677263224728/scratchpad/ground.npy", np.stack([out, h - ref, X, Z, d]))

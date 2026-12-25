# 먼 숲 채움 (forestFill): OSM 숲 다각형 안, 모든 거리뷰 지점에서 150 m 밖에만 나무를 흩어 심고, 나무 높이 = 그 자리 표면 모델(DSM) − 땅 높이 (나무 높이, 6~18 m)
#  근거: OSM 다각형 (rv-osmareas.mjs → refs/roadview/<구역>/osm-areas.json, id 로 고름) + Copernicus GLO-30 DSM + 빛 세션의 땅 (public/backdrop/<구역>.ground.*)
#  다각형 안의 학교·운동장·주거지·건물·길 자리는 비움 (vite /api/seoul/chunk 의 OSM)
#  python scripts/seoul/forest-fill.py yangjae r5490125 [...ids] → public/replica/<구역>.forest.json (parts 로 붙음)
import sys, json, math, random, urllib.request
import numpy as np, tifffile
from PIL import Image
from scipy import ndimage
area, ids = sys.argv[1], sys.argv[2:]
ORIGIN = (37.5025, 127.115); KX = 111320 * math.cos(math.radians(ORIGIN[0])); KZ = 110574
areas = {str(a['id']): a for a in json.load(open(f'refs/roadview/{area}/osm-areas.json', encoding='utf8'))}
cap = json.load(open(f'refs/roadview/{area}/captures.json', encoding='utf8')); cap = cap if isinstance(cap, list) else list(cap.values())
cps = np.array([((c['lon'] - ORIGIN[1]) * KX, -(c['lat'] - ORIGIN[0]) * KZ) for c in cap])
gj = json.load(open(f'public/backdrop/{area}.ground.json')); gim = np.asarray(Image.open(f'public/backdrop/{area}.ground.png').convert('RGB')).astype(np.float64)
G = (gim[..., 0] * 256 + gim[..., 1]) / 10 - 100
def ground(x, z):
    return float(ndimage.map_coordinates(G, [[(z - gj['z0']) / gj['step']], [(x - gj['x0']) / gj['step']]], order=1, mode='nearest')[0])
T = [tifffile.imread(f'refs/dem/copernicus/Copernicus_DSM_COG_10_N37_00_E{e}_00_DEM.tif').astype(np.float32) for e in (126, 127)]
Hh = T[0].shape[0]; W = T[1].shape[1]
dsm = np.concatenate([T[0] if T[0].shape[1] == W else np.array(Image.fromarray(T[0]).resize((W, Hh))), T[1]], axis=1)
def surf(x, z):
    lat = ORIGIN[0] - z / KZ; lon = ORIGIN[1] + x / KX
    return float(ndimage.map_coordinates(dsm, [[(38.0 - lat) * Hh - 0.5], [(lon - 126.0) * W - 0.5]], order=1)[0])
def inside(r, x, z):
    c = False; n = len(r)
    for i in range(n):
        xi, zi = r[i]; xj, zj = r[i - 1]
        if (zi > z) != (zj > z) and x < (xj - xi) * (z - zi) / (zj - zi) + xi: c = not c
    return c
out = []
for aid in ids:
    a = areas[aid]; ring = a['ring']; xs = [p[0] for p in ring]; zs = [p[1] for p in ring]
    x0, x1, z0, z1 = min(xs), max(xs), min(zs), max(zs)
    # 비울 자리: OSM 학교·운동장·주거지 면, 건물(+3 m), 길(폭/2 + 2 m)
    C = 200; holes = []; bld = []; roads = []
    for i in range(int(math.floor(x0 / C)), int(math.floor(x1 / C)) + 1):
        for j in range(int(math.floor(z0 / C)), int(math.floor(z1 / C)) + 1):
            try: ch = json.load(urllib.request.urlopen(f'http://localhost:5173/api/seoul/chunk?cx={i}&cz={j}', timeout=90))
            except Exception: continue
            for k in ch.get('a', []):
                if k[0] in ('school', 'pitch', 'residential', 'parking', 'grass', 'playground'): holes += [list(zip(p[0::2], p[1::2])) for p in k[1]]
            bld += [list(zip(b[0][0::2], b[0][1::2])) for b in ch.get('b', [])]
            roads += [(r[1], list(zip(r[2][0::2], r[2][1::2]))) for r in ch.get('r', [])]
    def segd(x, z, pts):
        d = 1e9
        for (ax, az), (bx, bz) in zip(pts, pts[1:]):
            ex, ez = bx - ax, bz - az; L2 = ex * ex + ez * ez or 1e-9; t = max(0, min(1, ((x - ax) * ex + (z - az) * ez) / L2)); d = min(d, math.hypot(x - ax - ex * t, z - az - ez * t))
        return d
    rnd = random.Random(int(''.join(ch for ch in aid if ch.isdigit())))
    S = 7.0; trees = []; raw = []
    for gx in np.arange(x0, x1, S):
        for gz in np.arange(z0, z1, S):
            x, z = gx + (rnd.random() - 0.5) * S * 0.8, gz + (rnd.random() - 0.5) * S * 0.8
            if np.min(np.hypot(cps[:, 0] - x, cps[:, 1] - z)) < 150 or not inside(ring, x, z): continue
            if any(inside(h, x, z) for h in holes) or any(inside(b, x, z) or segd(x, z, b + b[:1]) < 3 for b in bld if abs(b[0][0] - x) < 120 and abs(b[0][1] - z) < 120): continue
            if any(segd(x, z, p) < w / 2 + 2 for w, p in roads if abs(p[0][0] - x) < 400 and abs(p[0][1] - z) < 400): continue
            c = surf(x, z) - gj['ref'] - ground(x, z); raw.append(c)
            trees.append([round(float(x), 1), round(float(z), 1), round(float(min(18, max(6, c))), 1)])
    nm = a['tags'].get('name', '')
    out.append({'kind': 'forestFill', 'src': f'OSM {aid} {nm} ({a["tags"].get("natural") or a["tags"].get("landuse") or a["tags"].get("leisure")}) + DEM canopy (Copernicus GLO-30 DSM − ground; clamped 6–18 m); jittered {S:.0f} m; >150 m from every capture point', 'trees': trees})
    r = np.array(raw); print(aid, nm, len(trees), 'trees; DSM-ground percentiles 10/50/90:', np.percentile(r, [10, 50, 90]).round(1) if len(r) else '-')
json.dump({'objects': out}, open(f'public/replica/{area}.forest.json', 'w', encoding='utf8'))

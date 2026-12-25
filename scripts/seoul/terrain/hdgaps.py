# 정밀도로지도가 빠진 도로 구간 (전역): 1:5,000 도로경계면(N3A_A0010000) 5 m 격자 − HD 차로 꼭짓점(전부, 교량 포함) 12 m 둘레 → 이어진 덩이
#  → refs/terrain/core/hd-gaps.json (면적 순, 가운데 위경도·폭 추정) — 큰 길(폭 ≥ 12 m 로 보이는 덩이)만 따로 표시
import sys, os, math, json, numpy as np
sys.path.insert(0, os.path.dirname(__file__)); from shp import read_shp
from scipy import ndimage
from scipy.spatial import cKDTree
from pyproj import Transformer
from PIL import Image, ImageDraw
ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..', '..')); os.chdir(ROOT)
X0, Z0, X1, Z1, S = -32000, -30000, 12000, 20000, 5
tr = Transformer.from_crs('EPSG:5179', 'EPSG:4326', always_xy=True); O = (37.5025, 127.115); KX = 111320 * math.cos(math.radians(O[0])); KZ = 110574
nx, nz = (X1 - X0) // S + 1, (Z1 - Z0) // S + 1
im = Image.new('1', (nx, nz), 0); dr = ImageDraw.Draw(im)
_, recs = read_shp('data/seoul/ground/work/c5k/N3A_A0010000.shp')
for rec in recs:
    if not rec: continue
    rings = []
    for P, _ in rec:
        if len(P) < 3: continue
        ar = 0.5 * np.sum(P[:-1, 0] * P[1:, 1] - P[1:, 0] * P[:-1, 1])            # shp: 바깥 고리 시계 방향(넓이 −), 구멍(블록) 반시계 — 구멍을 칠하면 블록이 길이 됨
        lon, lat = tr.transform(P[:, 0], P[:, 1]); x = ((np.asarray(lon) - O[1]) * KX - X0) / S; z = (-(np.asarray(lat) - O[0]) * KZ - Z0) / S
        rings.append((ar < 0, list(zip(x.tolist(), z.tolist()))))
    for outer, q in sorted(rings, key=lambda r: not r[0]): dr.polygon(q, fill=1 if outer else 0)
road = np.asarray(im, bool); print('road cells', int(road.sum()))
H = np.load('data/seoul/ground/work/hdmap_pts.npz'); hi = np.clip(((H['x'] - X0) / S).round().astype(int), 0, nx - 1); hj = np.clip(((H['z'] - Z0) / S).round().astype(int), 0, nz - 1)
def gapmask(sel):
    hd = np.zeros((nz, nx), bool); hd[hj[sel], hi[sel]] = True; dHD = ndimage.distance_transform_edt(~hd) * S
    return road & (hw >= 10) & (dHD > hw + 5)
hw = ndimage.maximum_filter(ndimage.distance_transform_edt(road) * S, size=9)                      # 둘레 ±20 m 안 도로 반폭(내접원 반지름) 최대
gapAll = ndimage.binary_opening(gapmask(np.ones(len(hi), bool)), iterations=1)                    # (i) 어떤 HD 차로도 없음
gapGround = ndimage.binary_opening(gapmask(H['sk'] != 1), iterations=1)                           # 지상 HD 없음
gapStruct = gapGround & ~gapAll                                                                   # (ii) 고가·교량·터널 HD 만 (땅 맞춤에서 일부러 뺀 곳)
# hd-roads 공개 타일의 노면(cls 0 땅 찻길 + 1 다리·고가) 칠하기
sys.path.insert(0, 'scripts/seoul/hdroads'); from decode import read_tile as hdread
ix = json.load(open('public/seoul-hdroads/index.json', encoding='utf8')); surf = Image.new('1', (nx, nz), 0); ds = ImageDraw.Draw(surf)
for key in ix['tiles']:
    t = hdread(f'public/seoul-hdroads/{key}.bin', ix)
    for pg in t['polys']:
        if pg['cls'] not in (0, 1): continue
        for r, R in enumerate(pg['rings']):
            if len(R) < 3: continue
            ds.polygon([((x - X0) / S, (z - Z0) / S) for x, z in R], fill=1 if r == 0 else 0)
surf = np.asarray(surf, bool)
np.savez_compressed('data/seoul/ground/work/hdgaps-grid.npz', road=road, gap=gapAll, gapStruct=gapStruct, surf=surf)
out = []
lab, n = ndimage.label(gapAll, structure=np.ones((3, 3))); idxs = range(1, n + 1)
area = ndimage.sum(gapAll, lab, idxs) * S * S; cov = ndimage.sum(surf & gapAll, lab, idxs) * S * S
cm = ndimage.center_of_mass(gapAll, lab, idxs)
for k in np.argsort(-area):
    if area[k] < 2000: break
    j, i = cm[k]; x = X0 + i * S; z = Z0 + j * S
    out.append({'area_m2': int(area[k]), 'hdroadsSurface_m2': int(cov[k]), 'surfaceShare': round(float(cov[k] / area[k]), 2), 'x': round(x), 'z': round(z), 'lat': float(round(O[0] - z / KZ, 5)), 'lon': float(round(O[1] + x / KX, 5))})
noSurf = [g for g in out if g['surfaceShare'] < 0.2]
summ = {'gapAll_km2': round(float(gapAll.sum()) * 25 / 1e6, 2), 'gapStructOnly_km2': round(float(gapStruct.sum()) * 25 / 1e6, 2), 'components': len(out),
        'componentsWithoutHdroadsSurface': len(noSurf), 'withoutSurface_km2': round(sum(g['area_m2'] for g in noSurf) / 1e6, 2),
        'gapCellsCoveredByHdroads': round(float((surf & gapAll).sum() / max(1, gapAll.sum())), 3)}
print(summ)
json.dump({'rule': 'NGII 1:5,000 road-surface polygons (A001), 5 m grid; cells of roads ≥ 20 m wide (local inscribed diameter within ±20 m) with no HD lane vertex within the half-width + 5 m. (i) gapAll = no HD lane of any kind; (ii) structure-only = only bridge/elevated/tunnel HD (excluded from ground fitting on purpose). hdroadsSurface = public/seoul-hdroads cls 0/1 polygons (incl. 1:5,000/walk-network fills) inside the component', 'summary': summ, 'gaps': out},
          open('refs/terrain/core/hd-gaps.json', 'w', encoding='utf8'), ensure_ascii=False, indent=1)
print(noSurf[:10])

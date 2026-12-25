# 먼 산 배경용 고도 격자: Copernicus GLO-30 (refs/dem/copernicus) → public/backdrop/<area>.dem.png (+ .json)
#  python scripts/seoul/dem-bake.py yangjae 37.484 127.034
#  png: R*256+G = 고도(m)*10, 한 변 N 칸, 격자 간격 step m (가운데 기준 동→ x, 남→ z)
import sys, json, math, numpy as np, tifffile
from PIL import Image
area, lat0, lon0 = sys.argv[1], float(sys.argv[2]), float(sys.argv[3])
half, step = 16000, 128
# 1° 타일 두 장(동경 126·127) 이어 붙임: 북→남, 서→동
T = [tifffile.imread(f'refs/dem/copernicus/Copernicus_DSM_COG_10_N37_00_E{e}_00_DEM.tif').astype(np.float32) for e in (126, 127)]
H = T[0].shape[0]; W = T[1].shape[1]
t = np.concatenate([T[0][:, :W] if T[0].shape[1] == W else np.array(Image.fromarray(T[0]).resize((W, H))), T[1]], axis=1)
n = int(2 * half / step) + 1
KX = 111320 * math.cos(math.radians(lat0)); KZ = 110574
xs = -half + np.arange(n) * step
X, Z = np.meshgrid(xs, xs)  # Z 남쪽 +
lon = lon0 + X / KX; lat = lat0 - Z / KZ
col = (lon - 126.0) * W; row = (38.0 - lat) * H
r0 = np.clip(np.floor(row).astype(int), 0, H - 2); c0 = np.clip(np.floor(col).astype(int), 0, 2 * W - 2)
fr = row - r0; fc = col - c0
h = (t[r0, c0] * (1 - fr) * (1 - fc) + t[r0, c0 + 1] * (1 - fr) * fc + t[r0 + 1, c0] * fr * (1 - fc) + t[r0 + 1, c0 + 1] * fr * fc)
h = np.clip(h, 0, 6000)
v = np.round(h * 10).astype(np.uint32)
img = np.zeros((n, n, 3), np.uint8); img[..., 0] = v >> 8; img[..., 1] = v & 255
Image.fromarray(img).save(f'public/backdrop/{area}.dem.png')
json.dump({'lat': lat0, 'lon': lon0, 'half': half, 'step': step, 'n': n, 'centerH': float(h[n // 2, n // 2]), 'src': 'Copernicus DEM GLO-30'}, open(f'public/backdrop/{area}.dem.json', 'w'))
print(n, 'grid, center h', round(float(h[n // 2, n // 2]), 1), 'max', round(float(h.max()), 1))

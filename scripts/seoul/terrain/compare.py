# 전후 비교 시트: v2(공개 타일) 와 v3(window npz) 의 hillshade 를 나란히 + 차이 지도. python -I -X utf8 compare.py <v3.npz> <out.png> [zexag] [v2dir]
import sys, os, numpy as np
sys.path.insert(0, os.path.dirname(__file__)); from hillshade import grid, shade
from PIL import Image, ImageDraw
P = np.load(sys.argv[1]); h3 = P['h']; x0, z0, st = float(P['x0']), float(P['z0']), float(P['step'])
zex = float(sys.argv[3]) if len(sys.argv) > 3 else 3.0; v2 = sys.argv[4] if len(sys.argv) > 4 else 'public/seoul-ground'
nz, nx = h3.shape; h2 = grid(v2, x0, z0, x0 + (nx - 1) * st, z0 + (nz - 1) * st, 1)
a = (shade(h2, st, zex) * 255).astype(np.uint8); b = (shade(h3, st, zex) * 255).astype(np.uint8)
d = np.clip((h3 - h2) / 2.0, -1, 1); dc = np.zeros(d.shape + (3,), np.uint8)
dc[..., 0] = (255 * np.clip(d, 0, 1)).astype(np.uint8); dc[..., 2] = (255 * np.clip(-d, 0, 1)).astype(np.uint8); dc[..., 1] = (255 * (1 - np.abs(d)) * 0.6).astype(np.uint8)
W = Image.new('RGB', (nx * 3 + 20, nz + 24), 'white'); W.paste(Image.fromarray(a).convert('RGB'), (0, 24)); W.paste(Image.fromarray(b).convert('RGB'), (nx + 10, 24)); W.paste(Image.fromarray(dc), (2 * nx + 20, 24))
dr = ImageDraw.Draw(W); dr.text((4, 4), f'v2 (public) x{x0:.0f} z{z0:.0f} {nx*st:.0f} m, zexag {zex}', fill='black'); dr.text((nx + 14, 4), 'v3 (dtm2)', fill='black'); dr.text((2 * nx + 24, 4), 'v3-v2: red up / blue down, +-2 m', fill='black')
W.save(sys.argv[2]); dd = h3 - h2; print(sys.argv[2], 'diff p50', round(float(np.nanmedian(dd)), 2), 'abs p95', round(float(np.nanpercentile(np.abs(dd), 95)), 2))

# window npz → hillshade ×3 + NGII 잔차 점(빨강 땅이 높음 / 파랑 낮음, |r|>0.5 m 만) + HD 점(옅은 노랑) + 옹벽(검정). python -I -X utf8 resmap.py <win.npz> <out.png>
import sys, os, numpy as np
sys.path.insert(0, os.path.dirname(__file__)); from hillshade import shade
from scipy import ndimage
from PIL import Image, ImageDraw
W = np.load(sys.argv[1]); h = W['h'] + 29.24; x0, z0, st = float(W['x0']), float(W['z0']), float(W['step']); nz, nx = h.shape; S = int(sys.argv[3]) if len(sys.argv) > 3 else 3
im = Image.fromarray((shade(h, st, 4) * 255).astype(np.uint8)).resize((nx * S, nz * S), Image.BILINEAR).convert('RGB'); dr = ImageDraw.Draw(im)
px = lambda x, z: ((x - x0) / st * S, (z - z0) / st * S)
B = np.load('data/seoul/ground/work/breaklines.npz')
for name, col in (('walls', (0, 0, 0)), ('kinks', (0, 140, 0))):
    s = B[name]; m = (s[:, 0] > x0) & (s[:, 0] < x0 + nx * st) & (s[:, 1] > z0) & (s[:, 1] < z0 + nz * st)
    for a in s[m]: dr.line([px(a[0], a[1]), px(a[2], a[3])], fill=col, width=1)
H = np.load('data/seoul/ground/work/hdmap_pts.npz'); m = (H['x'] > x0) & (H['x'] < x0 + nx * st) & (H['z'] > z0) & (H['z'] < z0 + nz * st)
for x, z, k in zip(H['x'][m][::3], H['z'][m][::3], H['sk'][m][::3]): X, Z = px(x, z); dr.point((X, Z), fill=(230, 200, 0) if k != 1 else (255, 0, 255))
P = np.load('data/seoul/ground/work/ngii_pts.npz'); m = (P['x'] > x0) & (P['x'] < x0 + (nx - 1) * st) & (P['z'] > z0) & (P['z'] < z0 + (nz - 1) * st)
x, z, hh, k = P['x'][m], P['z'][m], P['h'][m], P['kind'][m]
r = ndimage.map_coordinates(h, [(z - z0) / st, (x - x0) / st], order=1) - hh
for xi, zi, ri, ki in zip(x, z, r, k):
    if abs(ri) < 0.5: continue
    X, Z = px(xi, zi); c = int(min(255, abs(ri) / 2 * 255)); col = (255, 255 - c, 255 - c) if ri > 0 else (255 - c, 255 - c, 255)
    col = (220, 0, 0) if ri > 0 else (0, 0, 220); rr = 1 + min(4, abs(ri))
    if ki == 1: dr.rectangle([X - rr - 1, Z - rr - 1, X + rr + 1, Z + rr + 1], outline=col, width=2)
    else: dr.ellipse([X - rr, Z - rr, X + rr, Z + rr], fill=col)
from rough import bumps
D = np.r_[np.c_[P['x'], P['z']], np.c_[H['x'], H['z']]]; D = D[(D[:, 0] > x0 - 50) & (D[:, 0] < x0 + nx * st + 50) & (D[:, 1] > z0 - 50) & (D[:, 1] < z0 + nz * st + 50)]
for bx, bz, e in bumps(h - 29.24, x0, z0, D):
    X, Z = px(bx, bz); dr.ellipse([X - 9, Z - 9, X + 9, Z + 9], outline=(0, 200, 255), width=2); dr.text((X + 10, Z - 6), f'{e:+.1f}', fill=(0, 120, 200))
im.save(sys.argv[2]); print(sys.argv[2])

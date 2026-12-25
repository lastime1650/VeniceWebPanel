# 평지 물결 근거 그림: 낮은 해(고도 15°), 과장 10 배 hillshade + 표고점(빨강 +)·외톨이 표고점 극값(노랑 원). 여러 판 나란히
#  python -I -X utf8 lowsun.py <out.png> <name=npz|dir> ...   (npz 는 window 결과, dir 이면 첫 npz 의 창으로 타일을 읽음)
import sys, os, math, numpy as np
sys.path.insert(0, os.path.dirname(__file__)); from hillshade import grid; from rough import spot_extrema
from PIL import Image, ImageDraw
def shade(h, cell, zex, alt=15, az=315):
    gy, gx = np.gradient(h * zex, cell); a, b = math.radians(az), math.radians(alt)
    slope = np.arctan(np.hypot(gx, gy)); aspect = np.arctan2(-gx, gy)
    return np.clip(np.sin(b) * np.cos(slope) + np.cos(b) * np.sin(slope) * np.cos(a - aspect), 0, 1)
out = sys.argv[1]; items = [a.split('=', 1) for a in sys.argv[2:]]; win = None; ims = []
P = np.load('data/seoul/ground/work/ngii_pts.npz'); H = np.load('data/seoul/ground/work/hdmap_pts.npz')
drop = np.load('data/seoul/ground/work/ngii_drop.npy') if os.path.exists('data/seoul/ground/work/ngii_drop.npy') else np.zeros(len(P['x']), bool)
for name, src in items:
    if src.endswith('.npz'):
        W = np.load(src); h = W['h']; win = (float(W['x0']), float(W['z0']), h.shape)
    else:
        x0, z0, (nz, nx) = win; h = grid(src, x0, z0, x0 + (nx - 1) * 5, z0 + (nz - 1) * 5, 1)
    x0, z0, (nz, nx) = win; S = 3
    im = Image.fromarray((shade(h, 5, 10) * 255).astype(np.uint8)).resize((nx * S, nz * S), Image.BILINEAR).convert('RGB'); dr = ImageDraw.Draw(im)
    m = (P['x'] > x0) & (P['x'] < x0 + (nx - 1) * 5) & (P['z'] > z0) & (P['z'] < z0 + (nz - 1) * 5) & ~drop
    sp = m & (P['kind'] == 1); ct = m & (P['kind'] == 0); mh = (H['x'] > x0) & (H['x'] < x0 + nx * 5) & (H['z'] > z0) & (H['z'] < z0 + nz * 5) & (H['sk'] != 1)
    for x, z in zip(P['x'][sp], P['z'][sp]):
        X, Z = (x - x0) / 5 * S, (z - z0) / 5 * S; dr.line([X - 4, Z, X + 4, Z], fill=(220, 0, 0)); dr.line([X, Z - 4, X, Z + 4], fill=(220, 0, 0))
    ex = spot_extrema(h, x0, z0, np.c_[P['x'][sp], P['z'][sp]], np.c_[P['x'][ct], P['z'][ct]], np.c_[H['x'][mh], H['z'][mh]])
    for x, z, e in ex:
        X, Z = (x - x0) / 5 * S, (z - z0) / 5 * S; dr.ellipse([X - 10, Z - 10, X + 10, Z + 10], outline=(255, 200, 0), width=2); dr.text((X + 11, Z - 6), f'{e:+.2f}', fill=(200, 140, 0))
    dr.rectangle([0, 0, 300, 16], fill='white'); dr.text((4, 2), f'{name}  spot-extrema {len(ex)}  (sun 15deg, x10)', fill='black'); ims.append(im)
Wd = sum(i.width for i in ims) + 10 * (len(ims) - 1); O = Image.new('RGB', (Wd, ims[0].height), 'white'); x = 0
for i in ims: O.paste(i, (x, 0)); x += i.width + 10
O.save(out); print(out)

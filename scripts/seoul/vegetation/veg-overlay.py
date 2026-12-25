# 식생 시험판 항공 겹쳐 보기: 스마트서울맵 0.25 m 모자이크 위에 덮개 경계(분류색) + 나무 점(chm 노랑, fill 하늘)
#  python -I scripts/seoul/vegetation/veg-overlay.py <work dir> <mosaic json> <out.jpg>   (이 PC 안 참고 그림 — refs/)
import sys, os, json, gzip, math
import numpy as np
from PIL import Image, ImageDraw
from pyproj import Transformer
W, MJ, OUT = sys.argv[1:4]
KX = 111320 * math.cos(math.radians(37.5025)); KZ = 110574
g = json.load(open(MJ)); im = Image.open(MJ.replace('.json', '.jpg')).convert('RGB')
S = 2; im = im.resize((im.size[0] // S, im.size[1] // S)); res = g['res_m'] * S
t = Transformer.from_crs(4326, 5179, always_xy=True)
def px(x, z):
    E, N = t.transform(127.115 + np.asarray(x) / KX, 37.5025 - np.asarray(z) / KZ)
    return (np.asarray(E) - g['west_E']) / res, (g['north_N'] - np.asarray(N)) / res
d = ImageDraw.Draw(im, 'RGBA')
ci = json.load(open(os.path.join(W, 'cover-index.json'), encoding='utf8'))
COL = {'forest_floor': (40, 200, 40), 'lawn': (255, 0, 255), 'lawn_wc': (255, 120, 255), 'meadow': (255, 160, 0), 'farm_field': (255, 255, 0), 'farm_paddy': (0, 255, 255), 'orchard': (255, 80, 80), 'golf': (0, 120, 255), 'scrub': (150, 90, 30), 'wetland': (0, 200, 200), 'flowerbed': (255, 0, 0)}
for k in ci['tiles']:
    c = json.loads(gzip.decompress(open(os.path.join(W, 'cover', k + '.json.gz'), 'rb').read()))
    for p in c['p']:
        cls = c['cls'][p[0]]
        for R in p[1:]:
            a = np.array(R, float).reshape(-1, 2) / 10; X, Y = px(a[:, 0], a[:, 1])
            d.line(list(zip(X, Y)) + [(X[0], Y[0])], fill=COL.get(cls, (255, 255, 255)) + (230,), width=2)
ti = json.load(open(os.path.join(W, 'trees-index.json'), encoding='utf8'))
for k in ti['tiles']:
    tx, tz = map(int, k.split('_'))
    a = np.frombuffer(gzip.decompress(open(os.path.join(W, 'trees', k + '.bin'), 'rb').read()), dtype=[('x', '<i2'), ('z', '<i2'), ('h', 'u1'), ('cw', 'u1'), ('sp', 'u1'), ('f', 'u1')])
    X, Y = px(tx * 1000 + a['x'] / 10, tz * 1000 + a['z'] / 10)
    for xx, yy, f in zip(X, Y, a['f']):
        if 0 <= xx < im.size[0] and 0 <= yy < im.size[1]:
            col = (80, 220, 255, 220) if f & 1 else (255, 230, 0, 255)
            d.ellipse([xx - 1.5, yy - 1.5, xx + 1.5, yy + 1.5], fill=col)
im.save(OUT, quality=85); print(OUT, im.size)

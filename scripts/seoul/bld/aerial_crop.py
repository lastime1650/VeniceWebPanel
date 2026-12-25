"""Aerial crop of one replica building at full 0.25 m resolution (x2), OSM ring blue, local-coordinate ticks every 5 m.
usage: python scripts/seoul/bld/aerial_crop.py B06 out.jpg [margin_m=12] [scale=2]
Local frame: x east, z south (origin lat 37.5025 lon 127.115). Aerial = 스마트서울맵 항공 0.25 m (plan authority; building lean shows roofs offset from ground edges)."""
import json, math, sys
import pyproj
from PIL import Image, ImageDraw
A = 'C:/VeniceWeb/refs/satellite/yangjae/seoul-air/'
NOTES = 'C:/Users/Administrator/AppData/Local/Claude-Data/claude_pzs8sxrjxfjjc/side-session-notes/local_f9ccbd29-d236-4030-8afc-e0992819d8b7/bld-tools/blds.json'
bid, out = sys.argv[1], sys.argv[2]
M = float(sys.argv[3]) if len(sys.argv) > 3 else 12; SC = float(sys.argv[4]) if len(sys.argv) > 4 else 2
g = json.load(open(A + 'yangjae_seoulair_25cm_1216m.json'))
im = Image.open(A + 'yangjae_seoulair_25cm_1216m.jpg').convert('RGB')
KX = 111320 * math.cos(math.radians(37.5025)); KZ = 110574
T = pyproj.Transformer.from_crs(4326, 5179, always_xy=True)
def px(x, z):
    E, N = T.transform(127.115 + x / KX, 37.5025 - z / KZ)
    return ((E - g['west_E']) / g['res_m'], (g['north_N'] - N) / g['res_m'])
o = next(o for o in json.load(open(NOTES, encoding='utf8')) if o['id'] == bid)
P = o['pts']; ring = [(P[i], P[i + 1]) for i in range(0, len(P) - (2 if P[:2] == P[-2:] else 0), 2)]
xs = [p[0] for p in ring]; zs = [p[1] for p in ring]
x0, x1, z0, z1 = min(xs) - M, max(xs) + M, min(zs) - M, max(zs) + M
corners = [px(x, z) for x in (x0, x1) for z in (z0, z1)]
u0 = min(c[0] for c in corners); v0 = min(c[1] for c in corners); u1 = max(c[0] for c in corners); v1 = max(c[1] for c in corners)
t = im.crop((int(u0), int(v0), int(u1), int(v1))); t = t.resize((int(t.width * SC), int(t.height * SC)), Image.LANCZOS)
d = ImageDraw.Draw(t)
tr = lambda q: ((q[0] - int(u0)) * SC, (q[1] - int(v0)) * SC)
R = [tr(px(*p)) for p in ring]; d.line(R + [R[0]], fill=(40, 140, 255), width=2)
for i, p in enumerate(R): d.text((p[0] + 3, p[1] + 2), str(i), fill=(255, 255, 0))
for x in range(int(x0 // 5 * 5), int(x1) + 1, 5):
    for z in range(int(z0 // 5 * 5), int(z1) + 1, 5):
        q = tr(px(x, z)); d.point(q, fill=(255, 60, 60))
        if x % 20 == 0 and z % 20 == 0: d.text((q[0] + 2, q[1] - 10), f'{x},{z}', fill=(255, 120, 120))
for extra in sys.argv[5:]:   # extra polylines "x,z;x,z;..." in red
    Q = [tr(px(*map(float, s.split(',')))) for s in extra.split(';')]; d.line(Q, fill=(255, 40, 40), width=2)
t.save(out, quality=90)
print(out, t.size, 'px per m', round(4 * SC, 2))

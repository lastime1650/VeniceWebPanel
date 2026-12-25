# 양재 지하차도 덮개 범위 확인: 항공 위에 터널 표본 t0..t39, 진입로 선을 표시 (로컬 참고용, public 아님)
import sys, json, numpy as np
sys.path.insert(0, 'scripts/seoul/rapid'); sys.path.insert(0, 'scripts/seoul/terrain')
from PIL import Image, ImageDraw
from deepsheet import aerial
D = json.load(open('public/replica/yangjae.json', encoding='utf8'))['underpass'][0]
T = np.array([p[:5] for p in D['tunnel']]); out = sys.argv[1] if len(sys.argv) > 1 else 'refs/terrain/core/tunnel/air-cover.png'
x0, x1 = T[:, 0].min() - 45, T[:, 0].max() + 45; zc = T[:, 1].mean(); R = (x1 - x0) / 2; z0, z1 = zc - R, zc + R
im, box, pix = aerial(x0, z0, x1, z1, px=1400); s = im.width / (box[2] - box[0]); dr = ImageDraw.Draw(im)
def P(x, z): a, b = pix([x], [z]); return (a[0] - box[0]) * s, (b[0] - box[1]) * s
for i, (x, z, d, hw, f) in enumerate(T):
    u, v = P(x, z); c = (255, 40, 40) if i in (0, len(T) - 1) else (255, 220, 0)
    dr.ellipse((u - 3, v - 3, u + 3, v + 3), outline=c)
    if i % 3 == 0 or i == len(T) - 1: dr.text((u + 4, v - 14 if i % 6 == 0 else v + 4), f't{i}', fill=c)
for r in D['ramps']:
    for p in r['line']: u, v = P(p[0], p[1]); dr.point((u, v), fill=(0, 255, 255))
im.save(out); print(out, im.size, 'm/px', (x1 - x0) / im.width)

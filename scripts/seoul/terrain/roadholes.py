# 도로 층 구멍 후보 시트 (오케스트레이터 2026-12-14): 덩이마다 항공(0.25 m, 이 PC 참고) | maplab 위에서 본 그림(tophole.mjs) | 1:5,000 도로 면(회색)·HD 없는 칸(빨강)·hd-roads 노면(초록)
#  창은 maplab 그림과 같게 덩이 가운데 ±70 m (fov 40°, 높이 190 m ≈ 138 m). python -I -X utf8 roadholes.py <out.png>
import sys, os, json, numpy as np
sys.path.insert(0, os.path.dirname(__file__)); from deepsheet import aerial
from PIL import Image, ImageDraw
G = json.load(open('refs/terrain/core/hd-gaps.json', encoding='utf8'))['gaps']; G = [g for g in G if g['surfaceShare'] < 0.2]
M = np.load('data/seoul/ground/work/hdgaps-grid.npz'); road, gap, surf = M['road'], M['gap'], M['surf']
X0, Z0, S = -32000, -30000, 5; R = 69; cells = []
for k, g in enumerate(G):
    x0, z0, x1, z1 = g['x'] - R, g['z'] - R, g['x'] + R, g['z'] + R
    a, _, _ = aerial(x0, z0, x1, z1, 220)
    tf = f'refs/terrain/core/roadholes/top-{k:02d}.jpg'
    t = Image.open(tf).resize((220, 220)) if os.path.exists(tf) else Image.new('RGB', (220, 220), (60, 60, 60))
    i0, j0 = int((x0 - X0) / S), int((z0 - Z0) / S); n = int(2 * R / S)
    c = np.zeros((n, n, 3), np.uint8) + 20; c[road[j0:j0 + n, i0:i0 + n]] = (120, 120, 120); c[surf[j0:j0 + n, i0:i0 + n]] = (40, 170, 60); c[gap[j0:j0 + n, i0:i0 + n] & ~surf[j0:j0 + n, i0:i0 + n]] = (220, 40, 40)
    m = Image.fromarray(c).resize((220, 220), Image.NEAREST)
    row = Image.new('RGB', (3 * 224, 238), 'white')
    for i, im in enumerate((a, t, m)): row.paste(im, (i * 224, 16))
    ImageDraw.Draw(row).text((2, 2), f"#{k} {g['lat']},{g['lon']}  gap {g['area_m2']} m2, hd-roads surface {int(100 * g['surfaceShare'])}%", fill='black'); cells.append(row)
cols = 2; rows = (len(cells) + 1) // 2; Sh = Image.new('RGB', (cols * 676, rows * 240), 'white')
for i, c in enumerate(cells): Sh.paste(c, ((i % cols) * 676, (i // cols) * 240))
Sh.save(sys.argv[1]); print(sys.argv[1], len(cells))

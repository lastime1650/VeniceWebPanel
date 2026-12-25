# 먼 숲 나무 높이 다시 잼: 빛 세션의 표면 모델(dsm.png)과 땅(ground.png) — 같은 격자·같은 기준. 나무 높이 = DSM − 땅, 6~28 m
#  사용: python scripts/seoul/forest-reheight.py yangjae
import sys, json
import numpy as np
from PIL import Image
from scipy import ndimage
area = sys.argv[1]
grid = json.load(open(f'public/backdrop/{area}.ground.json'))
def dec(f):
    a = np.array(Image.open(f).convert('RGB')).astype(np.float64)
    return (a[:, :, 0] * 256 + a[:, :, 1]) / 10 - 100
G = dec(f'public/backdrop/{area}.ground.png'); D = dec(f'public/backdrop/{area}.dsm.png')
x0, z0, st = grid['x0'], grid['z0'], grid['step']
p = f'public/replica/{area}.forest.json'; F = json.load(open(p, encoding='utf-8'))
for o in F['objects']:
    if o.get('kind') != 'forestFill': continue
    T = np.array(o['trees'], dtype=np.float64)
    cols = (T[:, 0] - x0) / st; rows = (T[:, 1] - z0) / st
    d = ndimage.map_coordinates(D, [rows, cols], order=1); g = ndimage.map_coordinates(G, [rows, cols], order=1)
    # 나무 높이 = DSM − 땅, 6~28 m (말죽거리공원 실제 수관 20~25 m — 낮게 눌린 땅을 나무로 메우지 않음; 땅은 빛 세션이 고침)
    lo = 20 if '말죽거리' in o.get('src', '') else 6   # 말죽거리공원: DSM 이 땅보다 5~10 m 뿐인 곳도 사진 수관은 22~25 m (빛 세션 p12·p7 측량) → 바닥 20 m
    h = np.clip(d - g, lo, 28)
    o['trees'] = [[round(float(x), 1), round(float(z), 1), round(float(hh), 1)] for (x, z, _), hh in zip(T, h)]
    o['src'] = o['src'].split(' + DEM canopy')[0] + ' + canopy height = light-session dsm.png − ground.png (same grid/ref), canopy height = DSM − ground, clamped 20–28 m in 말죽거리공원 (photo crowns ~22–25 m), 6–28 elsewhere; >150 m from every capture point'
    print(o['kind'], len(T), 'h pct 10/50/90/99:', np.percentile(h, [10, 50, 90, 99]).round(1), '| ground pct 50/90:', np.percentile(g, [50, 90]).round(1))
json.dump(F, open(p, 'w', encoding='utf-8'), ensure_ascii=False, separators=(',', ':'))

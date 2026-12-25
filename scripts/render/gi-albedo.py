# GI 해석 복셀 알베도: public/textures/pbr/<세트>/diff.jpg 의 선형 평균 (sRGB → 선형 화소마다 평균)
#  python scripts/render/gi-albedo.py  → src/rendering/gi/voxel/gi-albedo.json
#  세트 이름은 src/character/render/realism.ts SETS 와 같음. 틴트(재질 color)는 어댑터가 곱함 — 여기선 텍스처 평균만 (손으로 맞춘 값 없음, INV-3)
import json, os, sys
import numpy as np
from PIL import Image

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
PBR = os.path.join(ROOT, 'public', 'textures', 'pbr')
SETS = {
  'asphalt': 'asphalt_02', 'paver': 'brick_pavement_02', 'plaster': 'beige_wall_001', 'brick': 'brick_wall_006',
  'concrete': 'concrete_floor_01', 'sidewalk': 'large_grey_tiles', 'granite': 'granite_tile', 'soil': 'forrest_ground_01',
  'grass': 'leafy_grass', 'wallConcrete': 'concrete_wall_003', 'greyPlaster': 'grey_plaster', 'squarePavers': 'square_concrete_pavers',
  'tunnelConcrete': 'concrete_wall_008', 'cleanAsphalt': 'clean_asphalt',
}

def lin(a):
  a = a.astype(np.float64) / 255.0
  return np.where(a <= 0.04045, a / 12.92, ((a + 0.055) / 1.055) ** 2.4)

out = {'source': 'public/textures/pbr/*/diff.jpg linear mean', 'sets': {}}
for k, d in SETS.items():
  p = os.path.join(PBR, d, 'diff.jpg')
  if not os.path.exists(p):
    print('missing', p, file=sys.stderr); continue
  im = Image.open(p).convert('RGB')
  im.thumbnail((512, 512))
  m = lin(np.asarray(im)).reshape(-1, 3).mean(0)
  out['sets'][k] = [round(float(x), 4) for x in m]
  print(f'{k:15s} {d:28s} lin {m.round(3)}  srgb~ {(np.where(m<=0.0031308, m*12.92, 1.055*m**(1/2.4)-0.055)*255).round(0)}')
dst = os.path.join(ROOT, 'src', 'rendering', 'gi', 'voxel', 'gi-albedo.json')
tmp = dst + '.tmp'
with open(tmp, 'w', encoding='utf-8') as f: json.dump(out, f, indent=1)
os.replace(tmp, dst)
print('wrote', dst)

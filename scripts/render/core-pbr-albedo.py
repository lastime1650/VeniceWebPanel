# render-core: PBR 세트 색 텍스처의 선형 평균 → src/rendering/materials/pbr-albedo.json (VoxelAlbedo 가 읽음, render-gi 복셀 알베도)
#  python -X utf8 scripts/render/core-pbr-albedo.py   (텍스처 세트가 늘면 다시 돌림. 손으로 값을 고치지 않음, INV-3)
import os, json, numpy as np
from PIL import Image
root = 'public/textures/pbr'; out = {}
for d in sorted(os.listdir(root)):
    f = os.path.join(root, d, 'diff.jpg')
    if not os.path.exists(f): continue
    a = np.asarray(Image.open(f).convert('RGB').resize((256, 256), Image.BOX), dtype=np.float64) / 255
    lin = np.where(a <= 0.04045, a / 12.92, ((a + 0.055) / 1.055) ** 2.4)
    out[d] = [round(float(x), 4) for x in lin.reshape(-1, 3).mean(0)]
json.dump({'source': 'public/textures/pbr/<folder>/diff.jpg, 256² box 축소 후 선형 평균 (scripts/render/core-pbr-albedo.py)', 'folders': out}, open('src/rendering/materials/pbr-albedo.json', 'w', encoding='utf8'), indent=1)
print(len(out), 'sets')

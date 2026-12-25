# 상자 잡기용 격자 판: 사진 | 렌더(변형) 나란히, 0.1 칸 눈금 — python scripts/render/pr-grid.py <out.jpg> <variant> <pano:bearing> ...
import sys
from PIL import Image, ImageDraw
out, var = sys.argv[1], sys.argv[2]; items = sys.argv[3:]
W, H = 640, 400
sheet = Image.new('RGB', (W * 2, H * len(items)))
for r, it in enumerate(items):
    pano, b = it.split(':')
    for j, f in enumerate([f'pan-{b}.jpg', f'_{var}-pan-{b}.jpg']):
        try: im = Image.open(f'refs/roadview/yangjae/{pano}/{f}').convert('RGB').resize((W, H))
        except Exception: im = Image.new('RGB', (W, H))
        d = ImageDraw.Draw(im)
        for k in range(1, 10):
            d.line([(k * W / 10, 0), (k * W / 10, H)], fill=(255, 0, 255)); d.line([(0, k * H / 10), (W, k * H / 10)], fill=(255, 0, 255))
            d.text((k * W / 10 + 2, 2), f'.{k}', fill=(255, 255, 0)); d.text((2, k * H / 10 + 2), f'.{k}', fill=(255, 255, 0))
        d.text((W - 120, H - 14), f'{pano[:6]} {b} {"photo" if j == 0 else var}', fill=(0, 255, 255))
        sheet.paste(im, (j * W, r * H))
sheet.save(out, quality=85)

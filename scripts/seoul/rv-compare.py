# 파노라마 하나의 8방위 비교 판: 위 거리뷰 / 아래 지도 (rv-align.mjs 가 만든 _map-*.jpg)
#  python scripts/seoul/rv-compare.py <파노라마 폴더> <결과.jpg> [방위들 …]
import sys, os, json
from PIL import Image, ImageDraw
d, out = sys.argv[1], sys.argv[2]
meta = json.load(open(os.path.join(d, 'meta.json'), encoding='utf8'))
pans = sys.argv[3:] or [s['file'][4:7] for s in sorted(meta['shots'], key=lambda s: s['pan'] % 360)]
W, H = 560, 344
cols = 4
rows = (len(pans) + cols - 1) // cols
sheet = Image.new('RGB', (W * cols, H * 2 * rows), 'black')
for k, p in enumerate(pans):
    a = os.path.join(d, f'pan-{p}.jpg'); b = os.path.join(d, f'_map-pan-{p}.jpg')
    if not os.path.exists(a) or not os.path.exists(b): continue
    x, y = (k % cols) * W, (k // cols) * H * 2
    sheet.paste(Image.open(a).convert('RGB').resize((W, H)), (x, y))
    sheet.paste(Image.open(b).convert('RGB').resize((W, H)), (x, y + H))
    dr = ImageDraw.Draw(sheet); dr.rectangle([x, y, x + 120, y + 18], fill='black'); dr.text((x + 4, y + 3), f"{meta.get('points')} {p}deg", fill='yellow')
sheet.save(out, quality=82)
print(out)

# 실사 파이프라인 비교 판: 방위마다 세 줄 — 거리뷰 사진 / 예전 지도(_map 또는 _off) / 새 지도(_pr)
#  python scripts/render/pr-compare.py <파노라마 폴더> <결과.jpg> [after=pr] [before=off] [방위들 …]
import sys, os, json
from PIL import Image, ImageDraw
d, out = sys.argv[1], sys.argv[2]
after = sys.argv[3] if len(sys.argv) > 3 else 'pr'
before = sys.argv[4] if len(sys.argv) > 4 else 'off'
meta = json.load(open(os.path.join(d, 'meta.json'), encoding='utf8'))
pans = sys.argv[5:] or [s['file'][4:7] for s in sorted(meta['shots'], key=lambda s: s['pan'] % 360)]
W, H = 560, 344
cols = 4
rows = (len(pans) + cols - 1) // cols
R = 3 if before != '-' else 2
sheet = Image.new('RGB', (W * cols, H * R * rows), 'black')
for k, p in enumerate(pans):
    files = [os.path.join(d, f'pan-{p}.jpg')] + ([os.path.join(d, f'_{before}-pan-{p}.jpg')] if before != '-' else []) + [os.path.join(d, f'_{after}-pan-{p}.jpg')]
    x, y = (k % cols) * W, (k // cols) * H * R
    for j, f in enumerate(files):
        if os.path.exists(f): sheet.paste(Image.open(f).convert('RGB').resize((W, H), Image.LANCZOS), (x, y + j * H))
    dr = ImageDraw.Draw(sheet)
    dr.rectangle([x, y, x + 120, y + 18], fill='black'); dr.text((x + 4, y + 3), f"{meta.get('points')} {p}deg", fill='yellow')
    labels = ['photo'] + ([before] if before != '-' else []) + [after]
    for j, l in enumerate(labels[1:], 1):
        dr.rectangle([x, y + j * H, x + 60, y + j * H + 16], fill='black'); dr.text((x + 4, y + j * H + 2), l, fill='cyan')
sheet.save(out, quality=85)
print(out)

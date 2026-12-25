# 촬영 묶음 → 모아 보기 (이름표) : python -I -X utf8 scripts/seoul/terrain/river_sheet.py <shotsDir> <out.jpg> [filter] [cols=6] [w=320]  — 두 폴더 비교면 shotsDir 에 'a|b'
import sys, os, json
from PIL import Image, ImageDraw, ImageFont
src, out = sys.argv[1], sys.argv[2]; flt = sys.argv[3] if len(sys.argv) > 3 else ''; cols = int(sys.argv[4]) if len(sys.argv) > 4 else 6; W = int(sys.argv[5]) if len(sys.argv) > 5 else 320
dirs = src.split('|')
shots = json.load(open(os.path.join(dirs[0], 'shots.json'), encoding='utf8'))['shots']
shots = [s for s in shots if flt in s['name']]
H = int(W * 800 / 1280); font = ImageFont.truetype('C:/Windows/Fonts/malgun.ttf', 13)
rows = (len(shots) * len(dirs) + cols - 1) // cols
sheet = Image.new('RGB', (cols * W, rows * (H + 18)), 'white'); dr = ImageDraw.Draw(sheet)
k = 0
for s in shots:
    for di, d in enumerate(dirs):
        f = os.path.join(d, s['name'] + '.jpg')
        if not os.path.exists(f): k += 1; continue
        im = Image.open(f).convert('RGB').resize((W, H))
        x = (k % cols) * W; y = (k // cols) * (H + 18)
        sheet.paste(im, (x, y + 18)); dr.text((x + 3, y + 1), f"{s['name']} {os.path.basename(d.rstrip('/'))}", fill='black', font=font); k += 1
sheet.save(out, quality=85); print(out, len(shots))

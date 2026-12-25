# 구덩이 덩이 표본 시트: 항공(로컬 참고) | r 판 음영기복 (덩이 표시) — 종류별 20개
#  python pitsheet.py <pitcls rows.json> <raster.npy> <class: other|below|supported> <out.png>
import sys, json, random, numpy as np
sys.path.insert(0, 'scripts/seoul/rapid'); sys.path.insert(0, 'scripts/seoul/terrain')
from PIL import Image, ImageDraw
from deepsheet import aerial
rows = json.load(open(sys.argv[1], encoding='utf8')); G = np.load(sys.argv[2], mmap_mode='r'); cls = sys.argv[3]; out = sys.argv[4]
X0, Z0, S = -32000, -30000, 5.0
gap = lambda r: not r['nearWaterRaw'] and r['dataDistMed'] > 30
sup = lambda r: r['stream'] or (r['gloMinus90'] is not None and abs(r['gloMinus90']) <= 5) or (r['gMinus90'] is not None and r['gMinus90'] >= -5)
sel = {'other': lambda r: not r['nearWaterRaw'] and r['dataDistMed'] <= 30, 'below': lambda r: gap(r) and not sup(r), 'supported': lambda r: gap(r) and sup(r)}[cls]
L = [r for r in rows if sel(r)]; random.seed(7); L = random.sample(L, min(20, len(L)))
cells = []
for k, r in enumerate(L):
    R = 120; x0, z0, x1, z1 = r['x'] - R, r['z'] - R, r['x'] + R, r['z'] + R
    try: im, box, pix = aerial(x0, z0, x1, z1, px=260)
    except Exception: im = Image.new('RGB', (260, 260), 'gray')
    i0 = int((x0 - X0) / S); j0 = int((z0 - Z0) / S); n = int(2 * R / S); h = np.array(G[j0:j0 + n, i0:i0 + n], float)
    gy, gx = np.gradient(h, S); sh = np.clip((-gx * 0.6 - gy * 0.6 + 1) / np.sqrt(1 + gx ** 2 + gy ** 2) / 1.2, 0, 1)
    hs = Image.fromarray((sh * 255).astype(np.uint8)).resize((260, 260)).convert('RGB'); d = ImageDraw.Draw(hs); c = 130; d.ellipse((c - 8, c - 8, c + 8, c + 8), outline=(255, 0, 0), width=2)
    da = ImageDraw.Draw(im); da.ellipse((c - 8, c - 8, c + 8, c + 8), outline=(255, 0, 0), width=2)
    t = Image.new('RGB', (520, 280), 'white'); t.paste(im, (0, 20)); t.paste(hs, (260, 20))
    ImageDraw.Draw(t).text((3, 3), f"#{k} ({r['x']:.0f},{r['z']:.0f}) n{r['n']} depth {r['depth']:.1f} dD{r['dataDistMed']:.0f} g-GLO {r['minusGLO']:.1f} GLO-90 {r['gloMinus90'] if r['gloMinus90'] is None else round(r['gloMinus90'],1)} str {int(r['stream'])}", fill='black')
    cells.append(t)
W = Image.new('RGB', (520 * 4, 280 * 5), 'white')
for k, t in enumerate(cells): W.paste(t, ((k % 4) * 520, (k // 4) * 280))
W.save(out); json.dump(L, open(out.replace('.png', '.json'), 'w', encoding='utf8'), indent=0); print(out, len(L))

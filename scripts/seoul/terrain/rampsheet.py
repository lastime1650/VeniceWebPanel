# 램프 전후 시트: 항공 | v2 | r2 | 새 창 (hillshade ×3) — python -I -X utf8 rampsheet.py <out.png> <name>=<window.npz> ...
import sys, os, numpy as np
sys.path.insert(0, os.path.dirname(__file__)); sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..', 'rapid'))
from hillshade import grid, shade; import air
from deepsheet import aerial
from PIL import Image, ImageDraw
rows = []
for item in sys.argv[2:]:
    nm, f = item.split('='); W = np.load(f); h = W['h']; x0, z0 = float(W['x0']), float(W['z0']); nz, nx = h.shape; x1, z1 = x0 + (nx - 1) * 5, z0 + (nz - 1) * 5
    im, box, pix = aerial(x0, z0, x1, z1, 300)
    hs = [grid('public/seoul-ground', x0, z0, x1, z1, 1), grid('data/seoul/ground/stage/base-latest', x0, z0, x1, z1, 1), h]
    ims = [im] + [Image.fromarray((shade(g, 5, 3) * 255).astype(np.uint8)).resize((300, 300), Image.BILINEAR).convert('RGB') for g in hs]
    R = Image.new('RGB', (4 * 306, 318), 'white')
    for i, q in enumerate(ims): R.paste(q, (i * 306, 18))
    ImageDraw.Draw(R).text((4, 3), f'{nm}  aerial | v2 public | r2 | new (r5 code)   x{x0:.0f} z{z0:.0f}', fill='black'); rows.append(R)
S = Image.new('RGB', (rows[0].width, sum(r.height for r in rows)), 'white'); y = 0
for r in rows: S.paste(r, (0, y)); y += r.height
S.save(sys.argv[1]); print(sys.argv[1])

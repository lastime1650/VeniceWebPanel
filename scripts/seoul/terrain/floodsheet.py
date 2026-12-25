# 웅덩이 표본 시트: 항공(로컬 참고) | 땅 음영 + 웅덩이 표시 — floodpits.py 결과의 목록(키) 에서 20 개
#  python floodsheet.py <floodpits.json> <raster.npy> <key: unexplained|gloOnlyInSeoul> <out.png> [n=20]
import sys, json, random, numpy as np
sys.path.insert(0, 'scripts/seoul/rapid'); sys.path.insert(0, 'scripts/seoul/terrain')
from PIL import Image, ImageDraw
from deepsheet import aerial
from skimage.morphology import reconstruction
D = json.load(open(sys.argv[1], encoding='utf8')); G = np.load(sys.argv[2], mmap_mode='r'); key = sys.argv[3]; out = sys.argv[4]; N = int(sys.argv[5]) if len(sys.argv) > 5 else 20
X0, Z0, S = -32000, -30000, 5.0
L = D[key]; random.seed(11); L = random.sample(L, min(N, len(L))); cells = []
for k, r in enumerate(L):
    R = 120; x0, z0 = r['x'] - R, r['z'] - R
    try: im, box, pix = aerial(x0, z0, r['x'] + R, r['z'] + R, px=260)
    except Exception: im = Image.new('RGB', (260, 260), 'gray')
    i0 = int((x0 - X0) / S); j0 = int((z0 - Z0) / S); n = int(2 * R / S); h = np.array(G[j0:j0 + n, i0:i0 + n], float)
    seed = h.copy(); seed[1:-1, 1:-1] = h.max(); dep = reconstruction(seed, h, method='erosion') - h
    gy, gx = np.gradient(h, S); sh = np.clip((-gx * 0.6 - gy * 0.6 + 1) / np.sqrt(1 + gx ** 2 + gy ** 2) / 1.2, 0, 1)
    rgb = np.dstack([sh, sh, sh]); rgb[dep > 0.5] = rgb[dep > 0.5] * 0.4 + np.array([0.6, 0, 0])
    hs = Image.fromarray((rgb * 255).astype(np.uint8)).resize((260, 260), Image.NEAREST)
    t = Image.new('RGB', (520, 280), 'white'); t.paste(im, (0, 20)); t.paste(hs, (260, 20))
    ImageDraw.Draw(t).text((3, 3), f"#{k} ({r['x']:.0f},{r['z']:.0f}) n{r['n']} ({r['n'] * 25} m2) depth {r['depth']:.1f}", fill='black'); cells.append(t)
W = Image.new('RGB', (520 * 4, 280 * ((len(cells) + 3) // 4)), 'white')
for k, t in enumerate(cells): W.paste(t, ((k % 4) * 520, (k // 4) * 280))
W.save(out); json.dump(L, open(out.replace('.png', '.json'), 'w', encoding='utf8'), indent=0); print(out, len(L))

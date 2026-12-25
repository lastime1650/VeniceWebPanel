# 진한 옹벽 턱 대표 자리 → 스마트서울맵 항공(0.25 m, 이 PC 참고용) | v2 hillshade | v3 hillshade 나란히 + 옹벽 선(빨강: 한쪽 자료, 파랑: 양쪽)
#  python -I -X utf8 wallair.py <tile dir v3> <out dir> <x0> <z0> <x1> <z1> [n=10]
import sys, os, math, json, numpy as np
sys.path.insert(0, os.path.dirname(__file__)); sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..', 'rapid'))
from hillshade import grid, shade
import air
from PIL import Image, ImageDraw
d3, out = sys.argv[1:3]; bx0, bz0, bx1, bz1 = map(float, sys.argv[3:7]); N = int(sys.argv[7]) if len(sys.argv) > 7 else 10
os.makedirs(out, exist_ok=True)
B = np.load('data/seoul/ground/work/breaklines.npz'); S = B['walls'].astype(float); sc = B['wallSideCounts']
mid = (S[:, :2] + S[:, 2:]) / 2; inb = (mid[:, 0] > bx0) & (mid[:, 0] < bx1) & (mid[:, 1] > bz0) & (mid[:, 1] < bz1)
def stepat(dirp, idx):
    m = mid[idx]; t = S[idx, 2:] - S[idx, :2]; n = np.c_[-t[:, 1], t[:, 0]] / np.maximum(np.hypot(t[:, 0], t[:, 1]), 1e-6)[:, None]
    def h(o):
        v = []
        for (x, z) in m + o * n:
            g = grid(dirp, math.floor(x / 5) * 5, math.floor(z / 5) * 5, math.floor(x / 5) * 5 + 5, math.floor(z / 5) * 5 + 5, 1); fx = (x % 5) / 5; fz = (z % 5) / 5
            v.append((g[0, 0] * (1 - fx) + g[0, 1] * fx) * (1 - fz) + (g[1, 0] * (1 - fx) + g[1, 1] * fx) * fz)
        return np.array(v)
    return np.abs(h(3) - h(-3)) - np.maximum(np.abs(h(9) - h(3)), np.abs(h(-3) - h(-9)))
cand = np.flatnonzero(inb)
st2 = stepat('public/seoul-ground', cand); st3 = stepat(d3, cand)
order = cand[np.argsort(-np.maximum(st2, st3))]; picked = []
for i in order:
    if all(np.hypot(*(mid[i] - mid[j])) > 120 for j in picked): picked.append(i)
    if len(picked) >= N: break
rows = []
for k, i in enumerate(picked):
    cx, cz = mid[i]; R = 60; x0, z0 = math.floor((cx - R) / 5) * 5, math.floor((cz - R) / 5) * 5; x1, z1 = x0 + 2 * R, z0 + 2 * R
    E0, N0 = air.local_to_en(np.array([x0, x1]), np.array([z1, z0]))      # 왼쪽 아래(남서), 오른쪽 위(북동)
    air.fetch(14, x0, z0, x1, z1, verbose=False)
    tm = air.tile_m(14); txs = range(int((E0[0] - air.E0) // tm), int((E0[1] - air.E0) // tm) + 1); tys = range(int((N0[0] - air.N0) // tm), int((N0[1] - air.N0) // tm) + 1)
    mos = Image.new('RGB', (len(txs) * 256, len(tys) * 256))
    for a, tx in enumerate(txs):
        for b, ty in enumerate(tys):
            t = air.get_tile(14, tx, ty, fetch=False)
            if t is not None: mos.paste(t.convert('RGB') if hasattr(t, 'convert') else Image.fromarray(t), (a * 256, (len(tys) - 1 - b) * 256))
    eL = air.E0 + txs[0] * tm; nT = air.N0 + (tys[-1] + 1) * tm
    def pix(x, z):
        E, Nn = air.local_to_en(np.array([x]), np.array([z])); return ((E[0] - eL) / 0.25, (nT - Nn[0]) / 0.25)
    a0 = pix(x0, z0); a1 = pix(x1, z1)
    aer = mos.crop((int(min(a0[0], a1[0])), int(min(a0[1], a1[1])), int(max(a0[0], a1[0])), int(max(a0[1], a1[1])))).resize((240, 240))
    hs = []
    for dp in ('public/seoul-ground', d3):
        h = grid(dp, x0, z0, x1, z1, 1); hs.append(Image.fromarray((shade(h, 5, 3) * 255).astype(np.uint8)).resize((240, 240), Image.BILINEAR).convert('RGB'))
    W = Image.new('RGB', (740, 256), 'white')
    for c, im in enumerate([aer] + hs):
        dr = ImageDraw.Draw(im)
        near = np.flatnonzero((np.abs(mid[:, 0] - cx) < R) & (np.abs(mid[:, 1] - cz) < R))
        for j in near:
            col = (0, 90, 255) if (sc[j, 0] > 0 and sc[j, 1] > 0) else (255, 40, 40)
            dr.line([((S[j, 0] - x0) * 2, (S[j, 1] - z0) * 2), ((S[j, 2] - x0) * 2, (S[j, 3] - z0) * 2)], fill=col, width=1 if c else 2)
        W.paste(im, (c * 250, 16))
    ImageDraw.Draw(W).text((2, 2), f'#{k} x{cx:.0f} z{cz:.0f}  aerial | v2 | v3   step v2 {st2[cand == i][0]:.2f} v3 {st3[cand == i][0]:.2f}  {"two-sided" if sc[i].min() > 0 else "one-sided"}', fill='black')
    W.save(f'{out}/wall-{k}.png'); rows.append({'k': k, 'x': round(cx, 1), 'z': round(cz, 1), 'stepV2': round(float(st2[cand == i][0]), 2), 'stepV3': round(float(st3[cand == i][0]), 2), 'sides': sc[i].tolist()})
json.dump(rows, open(f'{out}/walls.json', 'w'), indent=1); print(rows)

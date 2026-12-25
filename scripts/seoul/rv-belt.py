# 숲 띠(forestFill near) 높이·앞 가장자리 재기 — 나무 하나하나는 서로 가려서 못 잼 → 띠의 하늘선으로
#  파노라마마다 방위 1° 씩: 띠 다각형(polys)의 앞 가장자리까지 거리 d, 사진 속 잎 꼭대기 행 → 그 자리 높이 = 2.5 + d·cos(off)·(430−top)/512 (rv-treeheights 와 같은 식)
#  (더 먼 나무가 하늘선을 만들면 낮게 나옴 → 위쪽 오차는 없음). 2 개 이상 파노라마가 25 % 안에서 맞는 칸만 씀 (5 m 칸).
#  앞 가장자리 검증: 같은 방위선에서 항공 가지 결(rv-aerial-crowns 와 같은 결)이 시작되는 거리 vs 다각형 가장자리.
#  python -I scripts/seoul/rv-belt.py <area> [--write]   (--write: 띠 나무 h 를 잰 칸 값으로, 못 잰 나무는 잰 값 가운데값 — src 에 표시)
import sys, json, math, os, glob
import numpy as np
from PIL import Image
from scipy import ndimage
from pyproj import Transformer
area = sys.argv[1]; WRITE = '--write' in sys.argv
R = os.path.join('refs', 'roadview', area); KX = 111320 * math.cos(math.radians(37.5025))
FP = f'public/replica/{area}.forest.json'; F = json.load(open(FP, encoding='utf-8'))
belt = next(o for o in F['objects'] if o.get('near') and o.get('trees'))
polys = [np.array(p, float) for p in belt['polys'].values()]
T = np.array([t[:2] for t in belt['trees']], float)
cen = T.mean(0)
# 항공 가지 결
g = json.load(open(f'refs/satellite/{area}/seoul-air/{area}_seoulair_25cm.json'))
A = np.asarray(Image.open(f'refs/satellite/{area}/seoul-air/{area}_seoulair_25cm.jpg').convert('RGB')).astype(float)
L = A.mean(-1); dL = L - ndimage.gaussian_filter(L, 6)
TX = np.sqrt(np.maximum(0, ndimage.uniform_filter(dL * dL, 5) - ndimage.uniform_filter(dL, 5) ** 2))
TR = Transformer.from_crs('EPSG:4326', 'EPSG:5179', always_xy=True)
def apx(x, z):
    E, N = TR.transform(127.115 + x / KX, 37.5025 - z / 110574); return int((E - g['west_E']) / g['res_m']), int((g['north_N'] - N) / g['res_m'])
tb = float(np.median(TX)); TH = max(6.0, 1.3 * tb)
# 앞을 가리는 자료 가로수 (보도의 느티 등): 띠보다 가까이 그 방위 수관(반지름 3 m) 안에 있으면 그 방위는 버림
DT = []
for f in glob.glob('public/seoul-trees/*_*.json'):
    t = json.load(open(f))['t']; DT += [(t[i], t[i + 1]) for i in range(0, len(t), 3)]
DT = np.array(DT, float)
def ray_poly(px, pz, dx, dz):
    best = None
    for P in polys:
        for i in range(len(P)):
            a, b = P[i], P[(i + 1) % len(P)]; ex, ez = b - a
            den = dx * ez - dz * ex
            if abs(den) < 1e-9: continue
            t = ((a[0] - px) * ez - (a[1] - pz) * ex) / den; u = ((a[0] - px) * dz - (a[1] - pz) * dx) / den
            if t > 0 and 0 <= u <= 1 and (best is None or t < best): best = t
    return best
cells = {}; edge = []; cov = {}
for d0 in glob.glob(os.path.join(R, '*')):
    mp = os.path.join(d0, 'meta.json')
    if not os.path.exists(mp): continue
    m = json.load(open(mp, encoding='utf-8')); pid = os.path.basename(d0)[:6]
    cx, cz = (m['lon'] - 127.115) * KX, -(m['lat'] - 37.5025) * 110574
    if math.hypot(cx - cen[0], cz - cen[1]) > 110: continue
    shots = [(s['pan'] % 360, s['file']) for s in m['shots'] if abs(s.get('tilt', 0)) < 1]
    imgs = {}
    for bdeg in range(360):
        br = math.radians(bdeg); dx, dz = math.sin(br), -math.cos(br)
        d = ray_poly(cx, cz, dx, dz)
        if d is None or d < 8 or d > 70: continue
        rel = DT - [cx, cz]; dist = np.hypot(rel[:, 0], rel[:, 1]); along = rel[:, 0] * dx + rel[:, 1] * dz; across = np.abs(rel[:, 0] * dz - rel[:, 1] * dx)
        if np.any((along > 2) & (along < d - 1) & (across < 3.0)): continue
        pan, f = min(shots, key=lambda s: abs((bdeg - s[0] + 540) % 360 - 180)); off = (bdeg - pan + 540) % 360 - 180
        if abs(off) > 30: continue
        if f not in imgs: imgs[f] = np.asarray(Image.open(os.path.join(d0, f)).convert('RGB')).astype(int)
        a = imgs[f]; X = int(700 + 512 * math.tan(math.radians(off))); tops = []
        for xx in range(X - 6, X + 7, 3):
            col = a[40:470, xx]; fol = (col[:, 1] > col[:, 2] + 5) & (col.sum(1) < 430) & (col[:, 1] >= col[:, 0] - 2)
            ys = np.nonzero(fol)[0]
            if len(ys): tops.append(40 + ys[0])
        if len(tops) < 3: continue
        top = sorted(tops)[len(tops) // 2]
        if top <= 42: continue   # 화면 위로 잘림
        h = 2.5 + d * math.cos(math.radians(off)) * (430 - top) / 512
        ex, ez = cx + dx * d, cz + dz * d
        if 4 <= h <= 30: cells.setdefault((round(ex / 5), round(ez / 5)), []).append((h, pid))
        # 수관 띠(높이의 40–75 %)에서 잎 비율 — 띠가 하나로 이어진 덩어리인지 (사진 2026-12-10 조정자: 따로 선 막대사탕 vs 이어진 덩어리)
        if 4 <= h <= 30:
            dd = d * math.cos(math.radians(off)); y1 = int(430 - 512 * (0.75 * h - 2.5) / dd); y2 = int(430 - 512 * (0.4 * h - 2.5) / dd)
            y1, y2 = max(40, y1), min(850, y2)
            if y2 - y1 >= 6:
                blk = a[y1:y2, X - 6:X + 7]; fol = (blk[..., 1] > blk[..., 2] + 5) & (blk.sum(-1) < 430) & (blk[..., 1] >= blk[..., 0] - 2)
                cov.setdefault((round(ex / 5), round(ez / 5)), []).append((float(fol.mean()), pid))
        # 항공: 방위선에서 가지 결이 처음 이어지는 거리 (가장자리 ±10 m 안)
        # 띠 안(d+4 m)에서 카메라 쪽으로 걸어 나오며 가지 결이 끊기는 곳 = 항공에서 본 띠 앞 가장자리
        def tx(r):
            X2, Y2 = apx(cx + dx * r, cz + dz * r)
            return 0 <= Y2 < TX.shape[0] and 0 <= X2 < TX.shape[1] and TX[max(0, Y2 - 2):Y2 + 3, max(0, X2 - 2):X2 + 3].mean() > TH
        hit = None
        if tx(d + 4):
            miss = 0; r = d + 4
            while r > max(2, d - 12):
                r -= 0.25; miss = 0 if tx(r) else miss + 1
                if miss >= 6: hit = r + 1.5; break
        if hit is not None: edge.append(hit - d)
ok = {}
for k, v in cells.items():
    hs = sorted(set((round(h, 1), p) for h, p in v), key=lambda q: q[0]); pids = {p for _, p in hs}
    if len(pids) < 2: continue
    vals = [h for h, _ in hs]
    for i in range(len(vals) - 1):
        if vals[i + 1] <= vals[i] * 1.25 and hs[i][1] != hs[i + 1][1]: ok[k] = (round((vals[i] + vals[i + 1]) / 2, 1), sorted(pids)); break
hv = sorted(v[0] for v in ok.values())
print('cells measured', len(ok), 'of', len(cells), '| h p10/50/90', [round(hv[int(len(hv) * q)], 1) for q in (0.1, 0.5, 0.9)] if hv else '-')
if edge: e = np.array(edge); print('front edge: aerial branch texture starts at', f'{np.median(e):+.1f} m (p25 {np.percentile(e, 25):+.1f}, p75 {np.percentile(e, 75):+.1f}) vs poly edge, n', len(e))
med = float(np.median(hv)) if hv else None
MERGE = {}
for k, v in cov.items():
    pids = {p for _, p in v}
    if len(pids) < 2: continue
    MERGE[k] = float(np.median([c for c, _ in v]))
mv = sorted(MERGE.values()); print('band foliage coverage cells', len(mv), 'p10/50/90', [round(mv[int(len(mv) * q)], 2) for q in (0.1, 0.5, 0.9)] if mv else '-', '| merged (>=0.85)', sum(1 for x in mv if x >= 0.85))
if WRITE and med:
    nm = 0
    for t in belt['trees']:
        k = min(ok, key=lambda q: math.hypot(q[0] * 5 - t[0], q[1] * 5 - t[1])); dk = math.hypot(k[0] * 5 - t[0], k[1] * 5 - t[1])
        if dk <= 7: t[2] = ok[k][0]; nm += 1
        else: t[2] = round(med, 1)
        if MERGE:
            km = min(MERGE, key=lambda q: math.hypot(q[0] * 5 - t[0], q[1] * 5 - t[1]))
            if math.hypot(km[0] * 5 - t[0], km[1] * 5 - t[1]) <= 7 and MERGE[km] >= 0.85:
                dn = sorted(math.hypot(u[0] - t[0], u[1] - t[1]) for u in belt['trees'] if u is not t)[:2]
                t[3] = round(min(15, max(t[3], 1.7 * (dn[0] + dn[1]) / 2)), 1); nmg = globals().setdefault('NMG', [0]); nmg[0] += 1
    belt['src'] = belt['src'].split(' | belt heights')[0] + f' | merged cells (photo crown-band foliage >= 0.85 in >= 2 panos): cw = max(cw, 1.7 x mean NN2, <= 15) for {globals().get("NMG", [0])[0]} trees | belt heights (rv-belt.py 2026-12-10): skyline at the poly front edge from ≥2 panos within 25 %, {nm}/{len(belt["trees"])} trees within 7 m of a measured 5 m cell take its h, the rest the measured median {med:.1f} m'
    json.dump(F, open(FP, 'w', encoding='utf-8'), ensure_ascii=False, indent=1); print('wrote', nm, 'measured, rest', round(med, 1))

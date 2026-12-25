# 자료 가로수(서울시 OA-23040) 수관 폭을 스마트서울맵 항공사진(0.25 m)에서 재기 — 항공 = 수관 평면 기준
#  나무 자리 둘레 식생 화소(초록이 빨강·파랑보다 큼, 그림자 진한 초록 포함)를 방향 16개로 바깥까지 따라가 반지름 → 가운데값 ×2
#  이웃 나무와 반 거리에서 자름 (붙은 수관). 결과: treeFix 의 cw 를 채움 (h 는 그대로) — --write
import sys, json, math, glob
import numpy as np
from PIL import Image
from pyproj import Transformer
area = sys.argv[1]; WRITE = '--write' in sys.argv
g = json.load(open(f'refs/satellite/{area}/seoul-air/{area}_seoulair_25cm.json'))
A = np.asarray(Image.open(f'refs/satellite/{area}/seoul-air/{area}_seoulair_25cm.jpg').convert('RGB')).astype(int)
T = Transformer.from_crs('EPSG:4326', 'EPSG:5179', always_xy=True); KX = 111320 * math.cos(math.radians(37.5025))
def px(x, z):
    E, N = T.transform(127.115 + x / KX, 37.5025 - z / 110574); return ((E - g['west_E']) / g['res_m'], (g['north_N'] - N) / g['res_m'])
R, G, B = A[..., 0], A[..., 1], A[..., 2]
veg = (G > R + 4) & (G > B - 2) & (A.sum(-1) < 420)   # 잎 (그늘 포함), 아스팔트·보도(회색)는 빠짐
from scipy import ndimage
veg = ndimage.binary_opening(veg, iterations=1)
# 2026-12-10: 항공 모자이크는 잎 진 계절 (겨울~이른 봄) — 낙엽수 수관은 초록이 아니라 회색 가지 덩어리. 낙엽수는 가지 결(국소 밝기 흔들림)로 잼,
#  초록 가림은 상록수(소나무 등)에만. 가지 결 = 밝기에서 3 m 평균을 뺀 값의 1.25 m 창 표준편차 (포장·지붕은 매끈, 가지 덩어리는 얼룩)
L = A.mean(-1).astype(float); dL = L - ndimage.gaussian_filter(L, 6)
TX = np.sqrt(np.maximum(0, ndimage.uniform_filter(dL * dL, 5) - ndimage.uniform_filter(dL, 5) ** 2))
LM = ndimage.uniform_filter(L, 5)
EVERGREEN = ('소나무', '잣나무', '향나무', '주목', '측백', '스트로브', '전나무', '가문비')
idx = json.load(open('public/seoul-trees/index.json', encoding='utf-8'))
trees = []
for f in glob.glob('public/seoul-trees/*_*.json'):
    t = json.load(open(f))['t']
    for i in range(0, len(t), 3):
        X, Y = px(t[i], t[i + 1])
        if 20 < X < A.shape[1] - 20 and 20 < Y < A.shape[0] - 20: trees.append((t[i], t[i + 1], idx['species'][t[i + 2]], X, Y))
spec = json.load(open(f'public/replica/{area}.json', encoding='utf-8')); fix = spec.setdefault('treeFix', [])
P = np.array([[q[0], q[1]] for q in trees]); res = []
for k, (x, z, sp, X, Y) in enumerate(trees):
    dn = np.hypot(P[:, 0] - x, P[:, 1] - z); dn[k] = 1e9; lim = min(dn.min() / 2 / g['res_m'], 40)   # 이웃까지 반, 많아야 10 m
    ever = any(e in sp for e in EVERGREEN); Xi, Yi = int(X), int(Y)
    if ever:   # 상록: 초록 가림
        meth = 'green mask (evergreen)'; on = lambda xx, yy: veg[yy, xx]
        if not veg[Yi - 2:Yi + 3, Xi - 2:Xi + 3].any(): res.append((x, z, sp, None, 'no foliage at trunk', meth)); continue
    else:      # 낙엽: 가지 결 — 줄기 둘레 1.5 m 의 결과 밝기를 기준으로, 결이 그 절반 아래이거나 밝기가 25 넘게 뛰면 수관 밖
        meth = 'branch texture (leaf-off aerial)'
        t0 = float(np.median(TX[Yi - 6:Yi + 7, Xi - 6:Xi + 7])); l0 = float(np.median(LM[Yi - 6:Yi + 7, Xi - 6:Xi + 7]))
        ring = [TX[min(A.shape[0] - 1, max(0, int(Y + math.sin(a) * 64))), min(A.shape[1] - 1, max(0, int(X + math.cos(a) * 64)))] for a in np.linspace(0, 2 * math.pi, 32, endpoint=False)]
        tb = float(np.median(ring))   # 16 m 밖 바탕 결
        if t0 < max(6.0, 1.3 * tb): res.append((x, z, sp, None, f'no branch texture at trunk ({t0:.1f} vs bg {tb:.1f})', meth)); continue
        thr = max(0.5 * t0, 0.5 * (t0 + tb) if tb < t0 else 0.5 * t0)
        on = lambda xx, yy, thr=thr, l0=l0: TX[yy, xx] >= thr and LM[yy, xx] < l0 + 25
    rs = []
    for a in np.linspace(0, 2 * math.pi, 16, endpoint=False):
        r = 0; miss = 0
        while r < 40:
            r += 1; xx, yy = min(A.shape[1] - 1, max(0, int(X + math.cos(a) * r))), min(A.shape[0] - 1, max(0, int(Y + math.sin(a) * r)))
            if on(xx, yy): miss = 0
            else:
                miss += 1
                if miss >= 3: break
        rs.append(min(r - miss, lim))
    rr = sorted(rs)[len(rs) // 2]; open_dirs = sum(1 for r in rs if r < lim - 0.5)
    cw = round(2 * rr * g['res_m'], 1)
    if open_dirs >= 8 and 3 <= cw <= 15: res.append((x, z, sp, float(cw), f'{open_dirs}/16 edges free', meth)); continue
    # 닫힌 수관 (이웃과 붙음): 폭 = 가까운 둘까지 평균 거리 × 1.4, 많아야 12 m. 붙음 = 가장 가까운 이웃과의 사이 3 점이 모두 수관
    d2 = np.sort(dn)[:2].mean()
    # 가까운 두 이웃 모두와 붙어야 닫힘 (2026-12-10 p25: 한 이웃과의 결 있는 보도로 칠엽수 하나만 8.7 m 로 부풀었음)
    touch = all(all(np.mean([on(min(A.shape[1] - 1, max(0, int(Xx) + i)), min(A.shape[0] - 1, max(0, int(Yy) + j))) for i in (-1, 0, 1) for j in (-1, 0, 1)]) > 0.6 for Xx, Yy in [px(x + (P[jn, 0] - x) * f, z + (P[jn, 1] - z) * f) for f in (0.35, 0.5, 0.65)]) for jn in np.argsort(dn)[:2])
    if open_dirs < 8 and d2 < 12 and touch: res.append((x, z, sp, float(round(min(12, 1.4 * d2), 1)), f'closed canopy ({open_dirs}/16 free), 1.4 x mean NN2 {d2:.1f} m', meth))
    else: res.append((x, z, sp, None, f'{open_dirs}/16 edges free', meth))
ok = [r for r in res if r[3]]; HAB = {'느티나무': 0.75, '은행나무': 0.4, '양버즘나무': 0.7, '칠엽수': 0.55, '소나무': 0.6, '메타세쿼이아': 0.3}; print('trees', len(res), 'measured', len(ok), 'touching/unclear', len(res) - len(ok))
from collections import Counter
print(Counter((r[5], 'closed' in r[4]) for r in ok)); print(Counter(r[4].split(' (')[0] for r in res if not r[3]).most_common(4))
for (x0, z0) in [(-7125.7, 1931), (-7118.1, 1944.1), (-7055, 2135.4), (-7050.8, 2140.1), (-7046.9, 2144.8)]:
    print('check', [r[:5] for r in res if abs(r[0] - x0) < 1.5 and abs(r[1] - z0) < 1.5])
if WRITE:
    for q in fix:   # 앞선 초록 가림 폭은 지움 (방법이 바뀜)
        if 'aerial crown' in (q.get('src') or ''): q.pop('cw', None); q['src'] = q['src'].split(' | aerial crown')[0]
    fix[:] = [q for q in fix if q.get('h') is not None or q.get('cw')]
    for (x, z, sp, cw, why, meth) in ok:
        f = next((q for q in fix if abs(q['x'] - x) < 0.2 and abs(q['z'] - z) < 0.2), None)
        if not f:
            f = {'x': x, 'z': z, 'h': None, 'src': ''}; fix.append(f)
        if 'closed' in why: cw = max(cw, round((f.get('h') or 9) * HAB.get(sp, 0.7), 1))   # 습성 폭보다 작게는 안 함
        f['cw'] = cw; f['src'] = (f.get('src') or '').split(' | aerial crown')[0] + f' | aerial crown {cw} m [{meth}] ({why}); aerial season leaf-off (winter/early spring, older than the 2026-07 road view)'
    json.dump(spec, open(f'public/replica/{area}.json', 'w', encoding='utf-8'), ensure_ascii=False, indent=1); print('wrote')

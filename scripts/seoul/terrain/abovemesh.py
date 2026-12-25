# '도로 위 땅' — 실제로 그리는 그물 기준 (오케스트레이터 2026-12-14). seoulWorld.ts buildGroup / streetField.chunkPlane 과 같은 분할:
#  칸 200 m, 꼭짓점 (x0 + b/n·200, z0 + a/n·200), 삼각형 (a,b)(a+1,b)(a,b+1) · (a,b+1)(a+1,b)(a+1,b+1) — 대각선 (a+1,b)–(a,b+1).
#  땅 그물 land-earth = terrain.at − 0.02, n = 40 (5 m) 또는 surface 칸 80 (2.5 m; 꼭짓점 = 5 m 땅의 쌍선형). 찻길 바닥 판 = H + 0.10, n = 40.
#  H = surfaceBase = terrain.at (river bed/riverAt 칸은 terrain-river 몫이라 따로 표시만).
#  HD 지상 차로 점(sk≠1, 터널·교량·입체교차 면 밖)마다 땅 삼각형 − 바닥 판 삼각형 > 0 이면 '뚫음'. n=80 은 최악(모든 칸이 surface 칸) 가정.
#  python pits... 아님: python abovemesh.py <raster.npy> <out.json> [--base=<땅 폴더>]
import sys, json, numpy as np
sys.path.insert(0, 'scripts/seoul/terrain'); import stamp
W = 'data/seoul/ground/work'; X0, Z0, S = -32000, -30000, 5.0; CH = 200.0
G = np.load(sys.argv[1], mmap_mode='r'); out = sys.argv[2]; BASE = next((a.split('=', 1)[1] for a in sys.argv if a.startswith('--base=')), None)
H = np.load(f'{W}/hdmap_pts.npz'); bt = np.load(f'{W}/hd_cover_bits.npy'); k = (H['sk'] != 1) & ((bt & 7) == 0)
x = H['x'][k].astype(float); z = H['z'][k].astype(float)
def gb(xx, zz):   # 5 m 땅 쌍선형 (런타임 ground.sample) — y (정표고 − 29.24 와 차이는 상수라 무관)
    fx = (xx - X0) / S; fz = (zz - Z0) / S; i = np.floor(fx).astype(int); j = np.floor(fz).astype(int); a = fx - i; b = fz - j
    return (G[j, i] * (1 - a) + G[j, i + 1] * a) * (1 - b) + (G[j + 1, i] * (1 - a) + G[j + 1, i + 1] * a) * b
def tri(xx, zz, n):   # 칸 n 분할 삼각형 높이 (꼭짓점 = gb)
    st = CH / n; cx0 = np.floor(xx / CH) * CH; cz0 = np.floor(zz / CH) * CH
    b = np.floor((xx - cx0) / st); a = np.floor((zz - cz0) / st); u = (xx - cx0) / st - b; v = (zz - cz0) / st - a
    vx0 = cx0 + b * st; vz0 = cz0 + a * st
    h00 = gb(vx0, vz0); h10 = gb(vx0 + st, vz0); h01 = gb(vx0, vz0 + st); h11 = gb(vx0 + st, vz0 + st)   # h10 = (a, b+1) = u 쪽, h01 = (a+1, b) = v 쪽
    lo = u + v <= 1
    return np.where(lo, h00 + u * (h10 - h00) + v * (h01 - h00), h11 + (1 - u) * (h01 - h11) + (1 - v) * (h10 - h11))
res = {}
PN = 80 if '--plate80' in sys.argv else 40         # --plate80 = 고침안 (A): surface 칸 판도 n 80
plate = tri(x, z, PN) + 0.10                      # 그려진 땅 찻길 바닥 판 (H + 0.10)
hdz = H['h'][k].astype(float)                     # G 와 같은 정표고
for n in (40, 80):
    e = tri(x, z, n) - 0.02                       # 그려진 land-earth
    for nm, road in (('vsPlate', plate), ('vsHD', hdz)):
        d = e - road; m = d > -0.02               # 기준 (오케스트레이터 정정): 땅 − 노면 > −0.02 (깊이 다툼 여유 2 cm) 인 표본 0
        res[f'earth_n{n}_{nm}'] = dict(samples=int(len(d)), over=int(m.sum()), over010=int((d > 0.10).sum()), over050=int((d > 0.5).sum()), max=round(float(d.max()), 3), p50=round(float(np.median(d)), 3),
                                       worst=[[round(float(x[q]), 1), round(float(z[q]), 1), round(float(d[q]), 3)] for q in np.argsort(-d)[:30]])
        print(n, nm, {kk: vv for kk, vv in res[f'earth_n{n}_{nm}'].items() if kk != 'worst'})
res['ground'] = stamp.raster(sys.argv[1], BASE); res['plateN'] = PN; res['rule'] = '그려진 land-earth 삼각형(terrain.at−0.02, n=40 / surface 칸 80) − 노면 > −0.02 인 HD 지상 차로 점 수 (기준 0). 노면 = vsPlate: 그려진 땅 찻길 판(H+0.10, n=40) / vsHD: HD 노면 Z. sk≠1, 덮임 비트 1·2·4 밖. H = terrain.at (river bed 칸 따로 안 셈). seoul-cover 712 km² 라 n=80 이 실제'
json.dump(res, open(out, 'w', encoding='utf8'), ensure_ascii=False, indent=0)

# watercross 고침 흉내 (seoulWorld.plateBase 와 같은 규칙, 자료로): 물 칸 안 지상 HD 점에서 판 바탕 = max(bed, HD도색 − 0.10) (4 m 안 도색, 둑 땅과 3 m 안)
#  도색 꼭짓점 = 공개 hd-roads 타일의 runs (클라이언트와 같은 자료)
import sys, os, json, numpy as np
sys.path.insert(0, 'scripts/seoul/terrain'); sys.path.insert(0, 'scripts/seoul/hdroads'); from tileread import read_tile
from decode import read_tile as rt
from scipy.spatial import cKDTree
L = json.load(open('refs/terrain/core/watercross-r7c.json', encoding='utf8'))['list']; P = np.array([[a, b] for a, b, _ in L]); gap0 = np.array([c for _, _, c in L])
W = 'data/seoul/ground/work'; H = np.load(f'{W}/hdmap_pts.npz'); T0 = cKDTree(np.c_[H['x'], H['z']])
idx = json.load(open('public/seoul-hdroads/index.json', encoding='utf8')); RX = []
for k in sorted({f'{int(np.floor(x / 1000))}_{int(np.floor(z / 1000))}' for x, z in P}):
    if not os.path.exists(f'public/seoul-hdroads/{k}.bin'): continue
    for r in rt(f'public/seoul-hdroads/{k}.bin', idx)['runs']:
        y = np.asarray(r['y'], float); m = np.isfinite(y); RX.append(np.c_[np.asarray(r['x'])[m], np.asarray(r['z'])[m], y[m]])
RX = np.concatenate(RX); TR = cKDTree(RX[:, :2]); print('paint verts', len(RX), 'keys', list(rt(f'public/seoul-hdroads/{k}.bin', idx)['runs'][0].keys()))
cache = {}
def G(x, z):
    k = (int(np.floor(x / 1000)), int(np.floor(z / 1000)))
    if k not in cache: cache[k] = read_tile(f'public/seoul-ground/{k[0]}_{k[1]}.bin')[-1]
    a = cache[k]; return a[int(round((z - k[1] * 1000) / 5)), int(round((x - k[0] * 1000) / 5))]
hdy = H['h'][T0.query(P)[1]] - 29.24; fixed = 0; rem = []; why = {'noPaint4m': 0, 'bank3m': 0}
for (x, z), hy, g0 in zip(P, hdy, gap0):
    bed = G(x, z); d, q = TR.query([x, z], distance_upper_bound=float(os.environ.get('WR','4')))
    if not np.isfinite(d): why['noPaint4m'] += 1; rem.append((x, z, 'noPaint')); continue
    y = RX[q, 2]; bank = max([G(x, z)] + [G(x + rr * np.cos(a * np.pi / 4), z + rr * np.sin(a * np.pi / 4)) for rr in (12, 20) for a in range(8)])
    okg = abs(y - bank) < 3 or abs(y - G(RX[q, 0], RX[q, 1])) < 3
    base = max(bed, y - 0.10) if okg else bed
    if not okg: why['bank3m'] += 1
    if base + 0.10 < hy - 0.5: rem.append((x, z, 'still'))
    else: fixed += 1
print('sample', len(P), 'fixed', fixed, 'remaining', len(rem), why)
json.dump(dict(fixed=fixed, remaining=[list(map(lambda v: v if isinstance(v, str) else round(float(v), 1), r)) for r in rem], why=why), open('refs/terrain/core/watercross-fix.json', 'w', encoding='utf8'), indent=0)

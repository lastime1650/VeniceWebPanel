# 공개 조건: (1) 다리 면 대리 지표 — 덮임 비트 2·4 HD 점 중 e = HD − 땅 > DECK_E(0.85) 비율, v2 | r2 | r7 | r7b (hd-roads cls1 판정 규칙)
#  (2) hd-roads 블록 −3_−1 실제 tiles 의 cls 면적 v2 | r2 | r7b  (3) 금화터널 입구 v2 | r2 | r7b
import json, os, sys, numpy as np
sys.path.insert(0, 'scripts/seoul/terrain'); sys.path.insert(0, 'scripts/seoul/hdroads'); from tileread import read_tile
W = 'data/seoul/ground/work'; D = f'{W}/rebake-dry'; H = np.load(f'{W}/hdmap_pts.npz'); keep = H['sk'] != 1; bt = np.load(f'{W}/hd_cover_bits.npy')
m = keep & ((bt & 6) > 0); x, z, h = H['x'][m], H['z'][m], H['h'][m]
def samp(get):
    out = np.full(len(x), np.nan); tx = np.floor(x / 1000).astype(int); tz = np.floor(z / 1000).astype(int)
    for a, b in set(zip(tx.tolist(), tz.tolist())):
        arr = get(a, b)
        if arr is None: continue
        q = (tx == a) & (tz == b); u = np.clip(np.round((x[q] - a * 1000) / 5).astype(int), 0, 200); v = np.clip(np.round((z[q] - b * 1000) / 5).astype(int), 0, 200); out[q] = arr[v, u] + 29.24
    return out
def tiles(d): return lambda a, b: read_tile(f'{d}/{a}_{b}.bin')[-1] if os.path.exists(f'{d}/{a}_{b}.bin') else None
res = {}
for nm, d in (('v2', 'public/seoul-ground'), ('r2', 'data/seoul/ground/stage/base-r2'), ('r7', 'data/seoul/ground/stage/base-r7'), ('r7b', 'data/seoul/ground/stage/base-r7b'), ('r7c', 'data/seoul/ground/stage/base-r7c')):
    if not os.path.isdir(d): continue
    g = samp(tiles(d)); e = h - g; f = np.isfinite(e); res[nm] = dict(deckPts=int(f.sum()), deckShare=round(float((e[f] > 0.85).mean()), 4))
print('deck share (HD bits 2·4 with HD − ground > 0.85):', res)
from decode import read_tile as rt
from shapely.geometry import Polygon
idx = json.load(open('public/seoul-hdroads/index.json', encoding='utf8')); area = {}
for nm, d in (('v2', 'public/seoul-hdroads'), ('r2', f'{D}/hd-out'), ('r7c', f'{D}/hd-out-r7c')):
    if not os.path.isdir(d): continue
    A = {}
    for f in os.listdir(f'{D}/hd-out'):
        if f.endswith('.bin') and os.path.exists(f'{d}/{f}'):
            for pg in rt(f'{d}/{f}', idx)['polys']:
                R = pg['rings'][0]
                if len(R) >= 3: A[pg['cls']] = A.get(pg['cls'], 0) + abs(Polygon(R).area)
    area[nm] = {k: round(v / 1e3, 1) for k, v in sorted(A.items())}
print('hd-roads block -3_-1 cls area (1000 m2):', area)
P = {}
for nm, f in (('v2', 'refs/tier4/civil.json'), ('r2', f'{D}/civil.json'), ('r7c', f'{D}/civil-r7c.json')):
    if os.path.exists(f): P[nm] = [(p['name'], p['x'], p['z'], p['base']) for p in json.load(open(f, encoding='utf8'))['portals'] if '금화' in p['name']]
print('금화터널 portals:', json.dumps(P, ensure_ascii=False))
json.dump(dict(deck=res, hdBlock=area, geumhwa=P), open('refs/terrain/core/deckratio.json', 'w', encoding='utf8'), ensure_ascii=False, indent=0)

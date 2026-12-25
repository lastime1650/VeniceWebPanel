# 물 칸을 지상으로 건너는 HD 찻길 (오케스트레이터 2026-12-15): 지상 HD(sk≠1, 덮임 비트 1·2·4 밖) 점 중 물 칸(seoul-landscape distance ≥ 0 = bed() 가 값을 주는 칸) 안에서
#  판 바탕 + 0.10 이 HD 노면보다 0.5 m 넘게 낮은 곳. 새 판: 바탕 = 공개 땅 (bed = source.at). v2: 바탕 = 수면 − 1.4 (옛 bed). HD Z 오류 링크 뺌.
import sys, os, json, numpy as np
sys.path.insert(0, 'scripts/seoul/terrain'); from tileread import read_tile; import stamp
W = 'data/seoul/ground/work'; H = np.load(f'{W}/hdmap_pts.npz'); keep = H['sk'] != 1; bt = np.load(f'{W}/hd_cover_bits.npy')
E = json.load(open(f'{W}/hd-z-errors.json', encoding='utf8')); bad = np.isin(H['lid'], [q['lid'] for q in E['list']])
m = keep & ((bt & 7) == 0) & ~bad; x, z, y = H['x'][m], H['z'][m], H['h'][m] - 29.24; lid = H['lid'][m]
import gzip, struct
LS = {}
for f in os.listdir('public/seoul-landscape'):
    if not f.endswith('.bin'): continue
    buf = open(f'public/seoul-landscape/{f}', 'rb').read()
    if buf[:2] == b'\x1f\x8b': buf = gzip.decompress(buf)
    mg, n = struct.unpack_from('<II', buf, 0)
    if mg != 0x33305753: continue
    for k in range(n):
        p0 = 8 + k * 120004; ta, tb = struct.unpack_from('<hh', buf, p0)
        LS[(ta, tb)] = (np.frombuffer(buf, '<i2', 40000, p0 + 4), np.frombuffer(buf, 'i1', 40000, p0 + 80004))
ga = np.round(x / 5).astype(int); gb = np.round(z / 5).astype(int); ti = np.floor(ga * 5 / 1000).astype(int); tj = np.floor(gb * 5 / 1000).astype(int)
idx = (ga - 200 * np.floor(ga / 200).astype(int)) + 200 * (gb - 200 * np.floor(gb / 200).astype(int))
lev = np.full(len(x), np.nan); dist = np.full(len(x), -1e3); g = np.full(len(x), np.nan)
for key in set(zip(ti.tolist(), tj.tolist())):
    q = (ti == key[0]) & (tj == key[1])
    if key in LS:
        hh, dd = LS[key]; d = dd[idx[q]].astype(float) * 2.5; dist[q] = d; lev[q] = np.where(dd[idx[q]] < -15, np.nan, hh[idx[q]] * 0.05)
    f = f'public/seoul-ground/{key[0]}_{key[1]}.bin'
    if os.path.exists(f):
        G = read_tile(f)[-1]; i = np.clip(np.round((x[q] - key[0] * 1000) / 5).astype(int), 0, 200); j = np.clip(np.round((z[q] - key[1] * 1000) / 5).astype(int), 0, 200); g[q] = G[j, i]
print('landscape tiles', len(LS))
wet = (dist >= 0) & np.isfinite(g)
new = wet & (g + 0.10 < y - 0.5); old = wet & (lev - 1.4 + 0.10 < y - 0.5)
def cells(s): return len({(int(a // 100), int(b // 100)) for a, b in zip(x[s], z[s])})
rep = dict(ground=stamp.of('public/seoul-ground'), rule='지상 HD (덮임 비트 1·2·4 밖, HD Z 오류 링크 뺌) 중 물 칸 안: 판 바탕 + 0.10 < HD − 0.5. 새 = 공개 땅, v2 = 수면 − 1.4',
           hdInWater=int(wet.sum()), newSunk=int(new.sum()), newCells100m=cells(new), newLinks=len(set(lid[new].tolist())), newMaxGap=round(float(np.max(y[new] - g[new] - 0.10)) if new.any() else 0, 2),
           v2Sunk=int(old.sum()), v2Cells100m=cells(old), v2Links=len(set(lid[old].tolist())),
           list=sorted([[round(float(a), 1), round(float(b), 1), round(float(c), 2)] for a, b, c in zip(x[new], z[new], (y - g - 0.10)[new])], key=lambda r: -r[2]))
json.dump(rep, open('refs/terrain/core/watercross-r7c.json', 'w', encoding='utf8'), ensure_ascii=False, indent=0)
print(json.dumps({k: v for k, v in rep.items() if k not in ('list', 'ground')}, ensure_ascii=False), rep['ground'])

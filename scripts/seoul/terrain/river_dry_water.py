# 물 층 깜빡임 막기 (오케스트레이터 2026-12-15, 땅은 그대로): 땅 ≥ 그린 수면 − 0.05 인 물 칸
#   땅 − 수면 < 0.3 (평평한 물 들판, 대부분 서울 밖 한강): 수면 = 땅 + 0.1 (그린 물 판 = 땅 + 0.145, 물 보임, 겹침 없음)
#   ≥ 0.3 (둑·물가 땅이 물을 덮음): 그대로 (물 판이 0.25 m 넘게 땅 아래 — 깜빡임 없음)
#  그 칸은 '마른 물길' 로 기록 (dry-channels.json) — 다음 판에서 물길을 판다 (chain-r7c2.sh)
#  python -I -X utf8 scripts/seoul/terrain/river_dry_water.py <ground_dir> <landscape_dir> <out_dir> [v2_ground v2_landscape]
import sys, os, json, gzip, struct, numpy as np
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from river_common import dec_tile, log
G, L, O = sys.argv[1:4]; V2 = sys.argv[4:6] if len(sys.argv) > 5 else None
TH = 0.05
def ground(d):
    c = {}
    def f(ti, tj):
        k = (ti, tj)
        if k not in c:
            p = f'{d}/{ti}_{tj}.bin'
            c[k] = None if not os.path.exists(p) else (lambda t: (t['base'] + t['v'] * t['q'])[:200, :200])(dec_tile(p))
        return c[k]
    return f
def land(d):
    T = {}
    for key in json.load(open(f'{d}/index.json')):
        b = gzip.decompress(open(f'{d}/{key}.bin', 'rb').read()); n = struct.unpack_from('<4sI', b)[1]
        for t in range(n):
            p = 8 + t * 120004; ti, tj = struct.unpack_from('<hh', b, p)
            T[(ti, tj)] = (key, t, np.frombuffer(b, '<i2', 40000, p + 4).reshape(200, 200).astype(np.int32), np.frombuffer(b, 'i1', 40000, p + 80004).reshape(200, 200))
    return T
gn = ground(G); LN = land(L)
if V2: gv = ground(V2[0]); LV = land(V2[1])
bad_new = bad_v2 = reg = cop_new = cop_v2 = nup = nbank = 0; dry = {}; out = {}
for (ti, tj), (key, t, h, d) in LN.items():
    g = gn(ti, tj); w = d > 0; hh = h * 0.05
    if g is None: out[(ti, tj)] = h; continue
    b = w & (g >= hh - TH); bad_new += int(b.sum()); cop_new += int((w & (np.abs(g - hh - 0.045) < 0.05)).sum())
    if V2:
        e = LV.get((ti, tj)); g2 = gv(ti, tj)
        if e is not None and g2 is not None:
            w2 = e[3] > 0; h2 = e[2] * 0.05; b2 = w2 & (g2 >= h2 - TH); bad_v2 += int(b2.sum()); cop_v2 += int((w2 & (np.abs(g2 - h2 - 0.045) < 0.05)).sum())
        else: b2 = np.zeros_like(b)
        reg += int((b & ~b2).sum())
    if b.any():
        up = b & (g - hh < 0.3); nh = np.where(up, np.ceil((g + 0.1) / 0.05).astype(np.int32), h); out[(ti, tj)] = nh
        dry[f'{ti}_{tj}'] = [int(up.sum()), int((b & ~up).sum())]; nup += int(up.sum()); nbank += int((b & ~up).sum())
    else: out[(ti, tj)] = h
log('bad(ground ≥ water − 0.05) new', bad_new, 'v2', bad_v2, 'new-not-in-v2', reg, '| near-coplanar (|ground − (water+0.045)| < 0.05) new', cop_new, 'v2', cop_v2)
os.makedirs(O, exist_ok=True); groups = {}
for (ti, tj), (key, t, h, d) in sorted(LN.items(), key=lambda kv: (kv[1][0], kv[1][1])):
    groups.setdefault(key, bytearray()).extend(struct.pack('<hh', ti, tj) + np.clip(out[(ti, tj)], -32767, 32767).astype('<i2').tobytes() + d.astype('i1').tobytes())
for key, buf in groups.items():
    open(f'{O}/{key}.bin', 'wb').write(gzip.compress(struct.pack('<4sI', b'SW03', len(buf) // 120004) + bytes(buf), compresslevel=6, mtime=0))
for f in os.listdir(L):
    if not f.endswith('.bin') or f[:-4] not in groups:
        import shutil; shutil.copyfile(f'{L}/{f}', f'{O}/{f}')
json.dump({'rule': '땅 ≥ 그린 수면 − 0.05 인 물 칸 = 마른 물길 (다음 판에서 물길 파기, chain-r7c2.sh). tiles: [수면 올림 (땅−수면 < 0.3, 수면 = 땅 + 0.1), 그대로 (≥ 0.3, 물이 땅 아래)]', 'ground': G, 'landscape': L, 'raised': nup, 'bank': nbank, 'tiles': dry},
          open(os.path.join(os.path.dirname(O.rstrip('/')), 'dry-channels.json'), 'w', encoding='utf8'), ensure_ascii=False)
log('written', len(groups), 'groups, raised', nup, 'bank (unchanged, water under ground)', nbank)

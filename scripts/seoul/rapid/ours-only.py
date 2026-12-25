# 우리에게만 있는 바닥 점검: 게시 타일 건물 중 2D 기본도(base2d) 건물과 20% 넘게 겹치지 않는 것 → 유령 후보 (구별 집계, 빼지는 않음)
#  python scripts/seoul/rapid/ours-only.py [--sample 50]  → data/seoul/rapid/ours-only.json, refs/rapid/review/base2d/ours-only-sample.jpg
import os, sys, json, random, collections
import numpy as np, shapely
sys.path.insert(0, os.path.dirname(__file__))
import rvlib, merge
from rvlib import F
A = json.load(open('C:/VeniceWeb/data/seoul/rapid/gu-tiles.json', encoding='utf8'))
D = 'C:/VeniceWeb/data/seoul/rapid/base2d'
def b2d_near(key):
    i, j = map(int, key.split('_')); out = []
    for a in (-1, 0, 1):
        for b in (-1, 0, 1):
            for q in merge.read_nd(os.path.join(D, f'{i + a}_{j + b}.ndjson')):
                p = merge.poly_of(q['r'])
                if p is not None: out.append(p)
    return out
res = {}; tot = collections.Counter(); samp = []
for key, t in A['tiles'].items():
    if not os.path.exists(os.path.join(D, f'{key}.ndjson')): continue
    P = b2d_near(key); tr = shapely.STRtree(P) if P else None
    B = rvlib.read_bin(key)
    c = collections.Counter()
    for b in B:
        if b['flags'] & (F['PART'] | F['ADDED_AIR']) or b['p'].area < 25: continue
        cov = 0.0
        if tr is not None:
            for j in tr.query(b['p'], predicate='intersects'): cov += b['p'].intersection(P[int(j)]).area
        c['n'] += 1
        if cov < 0.2 * b['p'].area:
            c['only'] += 1
            c['onlyAirOk' if b['flags'] & F['AIR_OK'] else 'onlyAirMiss' if b['flags'] & F['AIR_MISS'] else 'onlyAirNone'] += 1
            c['onlyVw' if b['flags'] & F['FP_VW'] else 'onlyOsm'] += 1
            samp.append((key, list(b['p'].exterior.coords), b['flags'], b['h'], b['year']))
    res[key] = dict(c); g = t['gu']; tot[g + ':n'] += c['n']; tot[g + ':only'] += c['only']
    for k2 in ('onlyAirOk', 'onlyAirMiss', 'onlyAirNone', 'onlyVw', 'onlyOsm'): tot[k2] += c[k2]
json.dump({'tiles': res, 'totals': dict(tot)}, open('C:/VeniceWeb/data/seoul/rapid/ours-only.json', 'w', encoding='utf8'), ensure_ascii=False)
gus = sorted({k.split(':')[0] for k in tot if ':' in k})
for g in gus: print(g, tot[g + ':only'], '/', tot[g + ':n'], f"{tot[g + ':only'] / max(1, tot[g + ':n']):.1%}")
print({k: v for k, v in tot.items() if ':' not in k})
if '--sample' in sys.argv:
    import pickle
    random.seed(5); S = random.sample(samp, min(int(sys.argv[sys.argv.index('--sample') + 1]), len(samp)))
    pickle.dump({'all': [(c, h, 0, 0, 0) for k, c, f, h, y in S]}, open('C:/Users/Administrator/AppData/Local/Temp/claude/s/845666612646/scratchpad/base2d/oursonly.pkl', 'wb'))

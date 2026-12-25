# 볼록함을 서울 안·밖 (NGII G001 서울특별시) 과 물 마디 15 m 안으로 나눠 셈 — python bumpseoul.py <lists> ...
import sys, json, numpy as np, shapely
sys.path.insert(0, 'scripts/seoul/rapid'); sys.path.insert(0, 'scripts/seoul/terrain')
from river_common import c5k, poly_from_rings
from scipy.spatial import cKDTree
SP = [p for k, g, a in c5k('N3A_G0010000') if a.get('NAME', '').strip() == '서울특별시' for p in [poly_from_rings(g)] if p is not None][0]
WL = np.load('data/seoul/ground/work/water_level_r7.npz'); WP = []
for k in WL.files:
    if not k.replace('-', '').replace('_', '').isdigit(): continue
    a = WL[k]; jj, ii = np.nonzero(np.isfinite(a)); tx, tz = map(int, k.split('_')); WP.append(np.c_[tx * 1000 + ii * 5.0, tz * 1000 + jj * 5.0])
TW = cKDTree(np.concatenate(WP)); res = {}
for f in sys.argv[1:]:
    B = np.array([[b[1], b[2]] for b in json.load(open(f, encoding='utf8'))['bumps']])
    ins = shapely.contains_xy(SP, B[:, 0], B[:, 1]); nw = TW.query(B, distance_upper_bound=15)[0] < np.inf
    res[f] = dict(total=len(B), inSeoul=int(ins.sum()), inSeoulNearWater=int((ins & nw).sum()), inSeoulDry=int((ins & ~nw).sum()), outside=int((~ins).sum()), outsideNearWater=int((~ins & nw).sum()))
print(json.dumps(res, ensure_ascii=False, indent=0))

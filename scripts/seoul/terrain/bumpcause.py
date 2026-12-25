# r7 에만 있는 볼록함(r2 ±10 m 에 없음) 원인별 (오케스트레이터 2026-12-15): 옹벽 끊김선 / 좁은 물 / 보도 약한 항 / |med|>10 뺀 링크 / 표고점 / 물 거름 마디 / 그 밖 — land·corridor
#  python bumpcause.py <new lists> <old lists> <out.json>
import sys, json, os, numpy as np
from scipy.spatial import cKDTree
sys.path.insert(0, 'scripts/seoul/terrain'); import dtm2 as D
new = json.load(open(sys.argv[1], encoding='utf8'))['bumps']; old = json.load(open(sys.argv[2], encoding='utf8'))['bumps']
N = np.array([[b[1], b[2]] for b in new]); O = np.array([[b[1], b[2]] for b in old])
only = cKDTree(O).query(N, distance_upper_bound=10)[0] == np.inf; P = N[only]
CC = np.load('data/seoul/ground/river/all_corridor.npz'); CM = CC['C']; cx0, cz0 = int(CC['x0']), int(CC['z0'])
def incorr(x, z):
    i = int((x - cx0) / 5); j = int((z - cz0) / 5); return 0 <= j < CM.shape[0] and 0 <= i < CM.shape[1] and bool(CM[j, i])
def near_seg(segs, pts, r=10.0):
    if not len(segs): return np.zeros(len(pts), bool)
    L = np.hypot(segs[:, 2] - segs[:, 0], segs[:, 3] - segs[:, 1]); m = np.maximum(2, (L / 2).astype(int) + 1)
    S = np.concatenate([np.c_[np.linspace(a, c, k), np.linspace(b, d, k)] for (a, b, c, d), k in zip(segs, m)])
    return cKDTree(S).query(pts, distance_upper_bound=r)[0] < np.inf
walls, kinks = D.breaklines(); w2 = D._cache.get('wall2'); walls = walls[w2] if w2 is not None else walls
c = D.pts(); px, pz, ph, pk = c['p']
H = np.load(f'{D.WORK}/hdmap_pts.npz'); keep = H['sk'] != 1
kx, kz, ky = D.kerb_pts(H, keep)
E = json.load(open(f'{D.WORK}/hd-z-errors-30m.json', encoding='utf8')) if os.path.exists(f'{D.WORK}/hd-z-errors-30m.json') else json.load(open(f'{D.WORK}/hd-z-errors.json', encoding='utf8'))
bl = {q['lid'] for q in E['list']}; mb = np.isin(H['lid'], list(bl))
WD = np.load(f'{D.WORK}/water_drop.npz'); wdp = []
for k in WD.files:
    a = WD[k]
    if a.dtype != bool or not a.any(): continue
    tx, tz = map(int, k.split('_')); jj, ii = np.nonzero(a); wdp.append(np.c_[tx * 1000 + ii * 5.0, tz * 1000 + jj * 5.0])
wdp = np.concatenate(wdp) if wdp else np.zeros((0, 2))
tests = [('wallBreakline', near_seg(walls, P)), ('narrowWater', np.zeros(len(P), bool)),
         ('kerbTerm', cKDTree(np.c_[kx, kz]).query(P, distance_upper_bound=10)[0] < np.inf),
         ('hdLinkMed10', cKDTree(np.c_[H['x'][mb], H['z'][mb]]).query(P, distance_upper_bound=10)[0] < np.inf if mb.any() else np.zeros(len(P), bool)),
         ('spotHeight', cKDTree(np.c_[px[pk == 1], pz[pk == 1]]).query(P, distance_upper_bound=10)[0] < np.inf),
         ('waterDropNode', cKDTree(wdp).query(P, distance_upper_bound=10)[0] < np.inf if len(wdp) else np.zeros(len(P), bool))]
cls = np.array(['corridor' if incorr(x, z) else 'land' for x, z in P]); rem = np.ones(len(P), bool); out = {'r7only': int(len(P)), 'r7total': len(new), 'r2total': len(old), 'firstMatchingCause': {}, 'anyCause': {}}
for nm, t in tests:
    out['anyCause'][nm] = {'land': int((t & (cls == 'land')).sum()), 'corridor': int((t & (cls == 'corridor')).sum())}
    f = t & rem; out['firstMatchingCause'][nm] = {'land': int((f & (cls == 'land')).sum()), 'corridor': int((f & (cls == 'corridor')).sum())}; rem &= ~t
out['firstMatchingCause']['other'] = {'land': int((rem & (cls == 'land')).sum()), 'corridor': int((rem & (cls == 'corridor')).sum())}
out['otherSample'] = P[rem][:20].tolist()
json.dump(out, open(sys.argv[3], 'w', encoding='utf8'), ensure_ascii=False, indent=0); print(json.dumps(out, ensure_ascii=False)[:1500])

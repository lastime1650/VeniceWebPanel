# 땅 타일 폴더 전역 감사 (PLAN §6): python -I -X utf8 audit.py <dir> <out.json>
#  자료 대조 (표고점, 등고선 2.5 m, 지상 HD: 찻길 = 땅 + 0.10 과 HD 노면), 차도 위로 솟은 땅, 평지 거칠기, 자료 없는 혹, 타일 경계 턱. 타일별 표도 냄.
import sys, os, json, math, numpy as np
sys.path.insert(0, os.path.dirname(__file__)); from tileread import read_tile; from rough import bumps, rough, spot_extrema
from scipy import ndimage
from scipy.spatial import cKDTree
d, outp = sys.argv[1], sys.argv[2]; DATUM = 29.24
idx = json.load(open(f'{d}/index.json', encoding='utf8'))
P = np.load('data/seoul/ground/work/ngii_pts.npz'); px, pz, ph, pk = P['x'].astype(float), P['z'].astype(float), P['h'].astype(float) - DATUM, P['kind']
DROPF = 'data/seoul/ground/work/ngii_drop.npy'
NDROP = int(np.load(DROPF).sum()) if os.path.exists(DROPF) else 0
if os.path.exists(DROPF):                                   # 풀이에서 뺀 점(건물·교량·입체교차 면 안, HD 차로 위 표고점)은 대조에서도 뺌 — 개수는 따로
    k_ = ~np.load(DROPF); px, pz, ph, pk = px[k_], pz[k_], ph[k_], pk[k_]
CC = np.load('data/seoul/ground/river/all_corridor.npz'); CM = CC['C']; CX0, CZ0 = int(CC['x0']), int(CC['z0'])
def incorr(x, z):
    i = int(round((x - CX0) / 5)); j = int(round((z - CZ0) / 5))
    return 0 <= j < CM.shape[0] and 0 <= i < CM.shape[1] and bool(CM[j, i])
BL = np.load('data/seoul/ground/work/breaklines.npz')
H = np.load('data/seoul/ground/work/hdmap_pts.npz'); hk = H['sk'] != 1
hx, hz, hy, hl = H['x'][hk].astype(float), H['z'][hk].astype(float), H['h'][hk].astype(float) - DATUM, H['lid'][hk]
ctree = cKDTree(np.c_[px[pk == 0], pz[pk == 0]]); chh = ph[pk == 0]
dtree = cKDTree(np.r_[np.c_[px, pz], np.c_[hx, hz]])
tiles = {}; T = {}
WT = np.load('data/seoul/ground/work/water.npy', mmap_mode='r'); WD = ndimage.binary_dilation(np.asarray(WT), iterations=3)                    # 물(회랑은 terrain-river 몫)은 평지 물결 지표에서 뺌
def tile(k):
    if k not in T:
        p = f'{d}/{k}.bin'; T[k] = read_tile(p) if os.path.exists(p) else None
    return T[k]
def samp(xs, zs):
    out = np.full(len(xs), np.nan); tx = np.floor(xs / 1000).astype(int); tz = np.floor(zs / 1000).astype(int)
    for key in set(zip(tx.tolist(), tz.tolist())):
        m = (tx == key[0]) & (tz == key[1]); t = tile(f'{key[0]}_{key[1]}')
        if t is None: continue
        ox, oz, n, st, g = t; fx = (xs[m] - ox) / st; fz = (zs[m] - oz) / st
        i = np.clip(np.floor(fx).astype(int), 0, n - 2); j = np.clip(np.floor(fz).astype(int), 0, n - 2); u = fx - i; v = fz - j
        out[m] = (g[j, i] * (1 - u) + g[j, i + 1] * u) * (1 - v) + (g[j + 1, i] * (1 - u) + g[j + 1, i + 1] * u) * v
    return out
q = lambda a: {'n': int(len(a)), 'p50': round(float(np.median(np.abs(a))), 3), 'p95': round(float(np.percentile(np.abs(a), 95)), 3), 'bias': round(float(np.median(a)), 3)} if len(a) else {'n': 0}
rep = {'dir': d, 'version': idx.get('version'), 'baseHash': idx.get('baseHash'), 'ngiiDroppedFromData': NDROP}
# 1) 표고점: 전부 / 5 m 격자로 그릴 수 있는 것 (가장 가까운 등고선과의 기울기 ≤ 50 %)
sm = pk == 1; r = samp(px[sm], pz[sm]) - ph[sm]
dc, ic = ctree.query(np.c_[px[sm], pz[sm]]); res_ok = np.abs(ph[sm] - chh[ic]) / np.maximum(dc, 0.5) <= 0.5
fin = np.isfinite(r); rep['spotAll'] = q(r[fin]); rep['spotResolvable'] = q(r[fin & res_ok])
# 2) 등고선 꼭짓점 (10 번째마다): 2.5 m 안 최소 |Δ|
cm = np.flatnonzero(pk == 0)[::10]; cx, cz, ch = px[cm], pz[cm], ph[cm]; best = np.abs(samp(cx, cz) - ch)
for a in np.linspace(0, 2 * np.pi, 12, endpoint=False):
    for rr in (1.25, 2.5): best = np.fmin(best, np.abs(samp(cx + rr * np.cos(a), cz + rr * np.sin(a)) - ch))
rep['contour25'] = q(best[np.isfinite(best)]); rep['contour25']['over05'] = int((best > 0.5).sum())
# 3) 지상 HD: 찻길(땅 + 0.10) − HD. 링크 중앙 잔차 1 m 넘는 링크(램프·접속)는 따로 셈
rh = samp(hx, hz) + 0.10 - hy; f = np.isfinite(rh)
ul, inv = np.unique(hl[f], return_inverse=True); o = np.lexsort((rh[f], inv)); cnt = np.bincount(inv); st = np.r_[0, np.cumsum(cnt)[:-1]]
lmed = rh[f][o][st + (cnt - 1) // 2]; ramp = np.abs(lmed) > 1.0
ok = ~ramp[inv]; rr_ = rh[f][ok]
rep['hd'] = q(rr_); rep['hd']['rampLinks'] = int(ramp.sum()); rep['hd']['links'] = int(len(ul))
up = rr_ > 0.05; rep['hd']['groundAboveRoad005'] = int(up.sum()); rep['hd']['groundAboveRoad020'] = int((rr_ > 0.2).sum())
# 차도 위로 솟은 곳 무리 (10 m)
ux, uz = hx[f][ok][rr_ > 0.2], hz[f][ok][rr_ > 0.2]
if len(ux):
    pr = cKDTree(np.c_[ux, uz]).query_pairs(10, output_type='ndarray')
    import scipy.sparse as sp, scipy.sparse.csgraph as cg
    nc, lab = cg.connected_components(sp.coo_matrix((np.ones(len(pr)), (pr[:, 0], pr[:, 1])), shape=(len(ux), len(ux))) if len(pr) else sp.eye(len(ux)), directed=False)
    rep['hd']['above020Clusters'] = int(nc)
    rr2 = rr_[rr_ > 0.2]; rep['hd']['above_0p2_0p5'] = int(((rr2 <= 0.5)).sum()); rep['hd']['above_0p5_2p5'] = int(((rr2 > 0.5) & (rr2 <= 2.5)).sum()); rep['hd']['above_2p5_underground'] = int((rr2 > 2.5).sum())
# 4) 타일마다: 평지 거칠기, 자료 없는 혹, 경계 턱
seam = []; rough_all = []; unsup = []; bandA = []; spotext = []; bump_n = 0; bump_list = []; per = {}
keys = sorted(idx['tiles'])
for k in keys:
    t = tile(k)
    if t is None: continue
    ox, oz, n, stp, g = t; tx, tz = map(int, k.split('_'))
    for nk, side in ((f'{tx + 1}_{tz}', 'x'), (f'{tx}_{tz + 1}', 'z')):
        tn = tile(nk)
        if tn is None: continue
        a = g[:, -1] if side == 'x' else g[-1, :]; b = tn[4][:, 0] if side == 'x' else tn[4][0, :]
        seam.append(float(np.abs(a - b).max()))
    near = dtree.query_ball_point([ox + 500, oz + 500], 760)
    D = dtree.data[near] if len(near) else np.zeros((0, 2))
    if len(D) < 20: continue                                  # 자료 없는 서울 밖은 평지 기준 안 셈
    R = rough(g, stp); fl = R[:, 0] < 0.03
    # 자료 없는 평지 마디(자료 20 m 밖, 40 m 매끈 기울기 < 2 %)의 고주파(20 m 가우스 뺀) 크기 — 물결 지표
    X_, Z_ = np.meshgrid(ox + np.arange(n) * stp, oz + np.arange(n) * stp)
    far = ~np.isfinite(cKDTree(D).query(np.c_[X_.ravel(), Z_.ravel()], distance_upper_bound=30)[0]).reshape(n, n)
    sl_ = np.hypot(*np.gradient(ndimage.gaussian_filter(g, 8), stp)); hp = g - ndimage.gaussian_filter(g, 4)
    wi_ = np.clip(np.round((Z_ + 30000) / 10).astype(int), 0, WT.shape[0] - 1); wj_ = np.clip(np.round((X_ + 32000) / 10).astype(int), 0, WT.shape[1] - 1)
    um = far & (sl_ < 0.02) & ~np.asarray(WT[wi_, wj_]); um[:8] = um[-8:] = False; um[:, :8] = um[:, -8:] = False
    if um.any():
        unsup.append(np.abs(hp[um])); band = ndimage.gaussian_filter(g, 5) - ndimage.gaussian_filter(g, 15)      # 50–150 m 대역 (σ 25 m − σ 75 m)
        um2 = um.copy(); um2[:30] = um2[-30:] = False; um2[:, :30] = um2[:, -30:] = False             # 타일 가장자리 흐림 영향 빼고
        if um2.any(): bandA.append(np.abs(band[um2]))
    sp_t = (pk == 1) & (px >= ox) & (px <= ox + 1000) & (pz >= oz) & (pz <= oz + 1000)
    ct_t = (pk == 0) & (px >= ox - 20) & (px <= ox + 1020) & (pz >= oz - 20) & (pz <= oz + 1020)
    ht_t = (hx >= ox - 20) & (hx <= ox + 1020) & (hz >= oz - 20) & (hz <= oz + 1020)
    se = spot_extrema(g, ox, oz, np.c_[px[sp_t], pz[sp_t]], np.c_[px[ct_t], pz[ct_t]], np.c_[hx[ht_t], hz[ht_t]], stp)
    spotext += [(k,) + e + ('corridor' if incorr(e[0], e[1]) else 'land',) for e in se]
    b = bumps(g, ox, oz, D, stp)
    b = [q for q in b if not WD[min(WD.shape[0] - 1, int(round((q[1] + 30000) / 10))), min(WD.shape[1] - 1, int(round((q[0] + 32000) / 10)))]]   # 물 + 30 m (회랑) 빼고
    bump_n += len(b); bump_list += [(k,) + x for x in b]
    per[k] = {'flatCells': int(fl.sum()), 'rmsP50': round(float(np.median(R[fl, 1])), 3) if fl.any() else None, 'bumps': len(b)}
    rough_all.append(R[fl])
    if len(T) > 40: T.clear()
RA = np.concatenate(rough_all) if rough_all else np.zeros((0, 3))
rep['flat'] = {'cells': int(len(RA)), 'rmsP50': round(float(np.median(RA[:, 1])), 3), 'rmsP95': round(float(np.percentile(RA[:, 1], 95)), 3), 'over015': int((RA[:, 1] > 0.15).sum())}
UA = np.concatenate(unsup) if unsup else np.zeros(1)
BA = np.concatenate(bandA) if bandA else np.zeros(1)
rep['flatUnsupportedBand50_150'] = {'nodes': int(len(BA)), 'p50': round(float(np.median(BA)), 3), 'p99': round(float(np.percentile(BA, 99)), 3), 'over02': int((BA > 0.2).sum())}
rep['flatUnsupportedHP20'] = {'nodes': int(len(UA)), 'rms': round(float(np.sqrt((UA ** 2).mean())), 3), 'p99': round(float(np.percentile(UA, 99)), 3), 'over03': int((UA > 0.3).sum())}
land = [e for e in spotext if e[4] == 'land']
rep['spotExtrema015'] = {'land': len(land), 'corridor': len(spotext) - len(land), 'list': sorted(land, key=lambda e: -abs(e[3]))[:200]}
# 옹벽 한쪽만 자료: 그 선분을 가로지르는 턱 (±3 m 땅 차)
if 'wallSideCounts' in BL.files:
    S = BL['walls'].astype(float); sc = BL['wallSideCounts']; one = (sc[:, 0] > 0) ^ (sc[:, 1] > 0)
    mS = (S[one, :2] + S[one, 2:]) / 2; tS = S[one, 2:] - S[one, :2]; nS = np.c_[-tS[:, 1], tS[:, 0]] / np.maximum(np.hypot(tS[:, 0], tS[:, 1]), 1e-6)[:, None]
    hp = lambda o: samp(mS[:, 0] + o * nS[:, 0], mS[:, 1] + o * nS[:, 1])
    a3, b3, a9, b9 = hp(3), hp(-3), hp(9), hp(-9)
    stp_ = np.abs(a3 - b3) - np.maximum(np.abs(a9 - a3), np.abs(b3 - b9))        # 턱 = 옹벽을 건너는 높이차 − 양옆 같은 거리 경사 (비탈 자체는 빼고)
    big = np.isfinite(stp_) & (stp_ > 0.5)
    rep['wallOneSided'] = {'segments': int(one.sum()), 'step05': int(big.sum()), 'step10': int((stp_ > 1.0).sum()),
                           'worst': [[round(float(a), 1), round(float(b_), 1), round(float(c), 2)] for a, b_, c in sorted(zip(mS[big, 0], mS[big, 1], stp_[big]), key=lambda t: -t[2])[:60]]}
bc = {'land': 0, 'corridor': 0}
for b_ in bump_list: bc['corridor' if incorr(b_[1], b_[2]) else 'land'] += 1
rep['bumpsByClass'] = bc
rep['bumps'] = {'n': bump_n, 'worst': sorted(bump_list, key=lambda b: -abs(b[3]))[:40]}
sa = np.array(seam); rep['seam'] = {'pairs': int(len(sa)), 'max': round(float(sa.max()), 4), 'over001': int((sa > 0.01).sum())}
rep['tiles'] = per
sys.path.insert(0, 'scripts/seoul/terrain'); import stamp; rep['ground'] = stamp.of(d)
json.dump(rep, open(outp, 'w', encoding='utf8'), ensure_ascii=False, indent=1)
json.dump({'bumps': bump_list, 'spotExtrema': spotext}, open(outp.replace('.json', '.lists.json'), 'w', encoding='utf8'))
print(json.dumps({k: v for k, v in rep.items() if k not in ('tiles',) and k != 'bumps'}, ensure_ascii=False)); print('bumps', bump_n)

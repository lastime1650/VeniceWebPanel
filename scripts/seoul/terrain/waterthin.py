# 물 마디 근거 검사 (회랑 밖 base 용): terrain-river water_level 의 물 마디 중 땅 자료와 어긋나는 것을 해법에서 뺌 (빈 마디 = 자료가 정함)
#  A) 지상 HD 차로 점(sk≠1)이 4 m 안에 있고 HD 노면이 수위보다 0.5 m 넘게 높음 → 그 위가 찻길 (물 면 아님: 복개·잘못 그린 물 면)
#  B) 마디의 둑 자료(25 m 안 NGII 표고점·등고선·HD 의 10 백분위)가 수위보다 20 m 넘게 높음 → 수위 틀림 (산골 계곡 등)
#  C) A·B 뒤 남은 조각 중 3×3 열림에 사라지는(폭 < ~15 m) 조각이 둑 자료보다 2 m 넘게 낮음 → 격자로 못 그리는 좁은 물, 자료에 맡김
#  D) 수위 > 15 m 안 둑 자료 최댓값 + 1 m (물이 모든 둑 위) — E) 15 m 안 NGII 표고점 가운데값과 수위가 2 m 넘게 다름 (2026-12-14 r6 감사: 산골 수위가 5 m 등고선 값 −0.5 로 묶여 위·아래로 20–30 m 틀림)
# 출력: data/seoul/ground/work/water_drop.npz (타일 키 → 201×201 불리언), refs/terrain/core/water-drop.json (조각 목록)
import os
import sys, json, numpy as np
from scipy import ndimage as nd
from scipy.spatial import cKDTree
W = 'data/seoul/ground/work'; write = '--write' in sys.argv; RA = 4.0
P = np.load(f'{W}/ngii_pts.npz'); dk = ~np.load(f'{W}/ngii_drop.npy'); H = np.load(f'{W}/hdmap_pts.npz')
kp = (H['sk'] != 1) & ((np.load(f'{W}/hd_cover_bits.npy') & 3) == 0)   # 지상 HD 만 (터널·교량·입체교차 면 안 점 뺌 — 다리 상판이 물 위에 있어도 물은 물)
CC = np.load('data/seoul/ground/river/all_corridor.npz'); CM = CC['C']; CX0, CZ0 = int(CC['x0']), int(CC['z0'])
X = np.r_[P['x'][dk], H['x'][kp]]; Z = np.r_[P['z'][dk], H['z'][kp]]; Y = np.r_[P['h'][dk], H['h'][kp] - 0.1]; T = cKDTree(np.c_[X, Z])
HT = cKDTree(np.c_[H['x'][kp], H['z'][kp]]); HY = H['h'][kp]
spk = (P['kind'] == 1) & dk; ST = cKDTree(np.c_[P['x'][spk], P['z'][spk]]); SY = P['h'][spk]
# M) 근거로 확인한 낱개 조각 (항공 + 자료): 상자 안 물 마디를 뺌
MANUAL = [dict(name='동작대교 동쪽 올림픽대로 길가 띠', box=(-11812, -80, -11480, 340),
               evidence='항공 0.25 m: 올림픽대로 차로와 공사장 사이 나무 띠, 열린 물 없음 (오케스트레이터 2026-12-14, terrain-river 단면 x≈1795 V골). '
                        'NGII 물 면(E0032111/E0052114) 370 m 띠, 수위 4.7–5.8 vs 등고선 10·HD 16–21 → 복개 수로(반포천?)로 봄 (inferred). 다리 밑 넓은 물(x ≤ −11815)은 둠')]
WL = np.load(os.environ.get('DTM_WL', 'data/seoul/ground/river/water_level.npz')); drop = {}; L = []; cnt = dict(A=0, B=0, C=0, M=0, D=0, E=0, water=0)
def bank(xs, zs, step=1):
    nb = T.query_ball_point(np.c_[xs, zs][::step], 25); idx = sorted(set(i for l in nb for i in l))
    return float(np.percentile(Y[idx], 10)) if len(idx) >= 3 else np.nan
for k in WL.files:
    if k.startswith('cls') or not k.replace('-', '').replace('_', '').isdigit(): continue
    A = WL[k]; M = ~np.isnan(A)
    if not M.any(): continue
    tx, tz = map(int, k.split('_')); jj, ii = np.nonzero(M); xs = tx * 1000 + ii * 5.; zs = tz * 1000 + jj * 5.; lev = A[jj, ii] + 29.24; cnt['water'] += len(xs)
    D = np.zeros(A.shape, bool); why = np.zeros(A.shape, np.int8)
    ci = np.round((xs - CX0) / 5).astype(int); cj = np.round((zs - CZ0) / 5).astype(int); ok = (ci >= 0) & (cj >= 0) & (ci < CM.shape[1]) & (cj < CM.shape[0])
    inC = np.zeros(len(xs), bool); inC[ok] = CM[cj[ok], ci[ok]]
    INC = np.zeros(A.shape, bool); INC[jj, ii] = inC   # terrain-river 회랑(둑·둔치) 안 마디는 건드리지 않음
    for q, l in enumerate(HT.query_ball_point(np.c_[xs, zs], RA)):
        if l and not inC[q] and np.median(HY[l]) > lev[q] + 0.5: D[jj[q], ii[q]] = True; why[jj[q], ii[q]] = 1
    # 마디별 둑 자료 10 백분위 (15 m 성긴 표본 → 가장 가까운 표본 값)
    sel = np.flatnonzero((jj % 3 == 0) & (ii % 3 == 0)) if len(xs) > 50 else np.arange(len(xs))
    if len(sel) < 3: sel = np.arange(len(xs))
    bk = np.array([np.percentile(Y[l], 10) if len(l) >= 3 else np.nan for l in T.query_ball_point(np.c_[xs[sel], zs[sel]], 25)])
    near = cKDTree(np.c_[xs[sel], zs[sel]]).query(np.c_[xs, zs])[1]; gap = bk[near] - lev
    mB = np.isfinite(gap) & (gap > 20) & ~D[jj, ii] & ~inC; D[jj[mB], ii[mB]] = True; why[jj[mB], ii[mB]] = 2
    # D) 수위가 둑 자료 p10 보다 2 m 넘게 높음 = 물이 둑을 넘음 (불가능) → 수위 틀림
    # (r7) D 를 '15 m 안 모든 둑 자료보다 1 m 넘게 높음' 으로 — p10 은 비탈 하천에서 아래쪽 등고선(5 m 아래)을 잡아 맞는 수위까지 뺐음 (v4 첫 시험 11,677 중 대부분 −4.5)
    bmax = np.array([np.max(Y[l]) if len(l) >= 3 else np.nan for l in T.query_ball_point(np.c_[xs[sel], zs[sel]], 15)])[near]
    mD = np.isfinite(bmax) & (lev > bmax + 1) & ~D[jj, ii] & ~inC; D[jj[mD], ii[mD]] = True; why[jj[mD], ii[mD]] = 5
    # E) 15 m 안 NGII 표고점과 수위가 2 m 넘게 다름 (물 면 안·옆 표고점 = 바닥/물가 높이) → 수위 틀림
    for q, l in enumerate(ST.query_ball_point(np.c_[xs, zs], 15.0)):
        if l and not inC[q] and not D[jj[q], ii[q]] and abs(np.median(SY[l]) - lev[q]) > 2: D[jj[q], ii[q]] = True; why[jj[q], ii[q]] = 6
    G = np.full(A.shape, np.nan); G[jj, ii] = gap
    M2 = M & ~D; lab, n = nd.label(M2, np.ones((3, 3))); op = nd.binary_opening(M2, np.ones((3, 3))); wide = set(np.unique(lab[op]).tolist())
    for c in range(1, n + 1):
        if c in wide: continue
        mk = lab == c; g = np.nanmedian(G[mk]) if np.isfinite(G[mk]).any() else np.nan
        if np.isfinite(g) and g > 2 and not INC[mk].any(): D |= mk; why[mk] = 3
    for mb in MANUAL:
        x0_, z0_, x1_, z1_ = mb['box']; mM = (xs >= x0_) & (xs <= x1_) & (zs >= z0_) & (zs <= z1_) & ~D[jj, ii]
        D[jj[mM], ii[mM]] = True; why[jj[mM], ii[mM]] = 4
    for r, nm in ((1, 'A'), (2, 'B'), (3, 'C'), (4, 'M'), (5, 'D'), (6, 'E')):
        m = why == r
        if m.any():
            cnt[nm] += int(m.sum()); cj, cii = np.nonzero(m)
            L.append(dict(tile=k, rule=nm, n=int(m.sum()), x=round(float(tx * 1000 + cii.mean() * 5), 1), z=round(float(tz * 1000 + cj.mean() * 5), 1), level=round(float(np.nanmedian(A[m])) + 29.24, 2), gapMed=round(float(np.nanmedian(G[m])), 2) if np.isfinite(G[m]).any() else None))
    if D.any(): drop[k] = D
out = dict(manual=MANUAL, rules=__doc__ if __doc__ else open(__file__, encoding='utf8').read().split('\n')[1:5], counts=cnt, tiles=len(drop), list=sorted(L, key=lambda d: -d['n']))
json.dump(out, open('refs/terrain/core/water-drop.json', 'w', encoding='utf8'), ensure_ascii=False, indent=0)
print(cnt, 'tiles', len(drop))
if write: np.savez_compressed(f'{W}/water_drop.npz', **drop); print('wrote water_drop.npz')

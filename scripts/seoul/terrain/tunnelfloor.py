# 양재 지하차도 floorAbs 새 값 = HD 차로 Z (C-ITS 18) 를 매끈한 종단으로 맞춤. 출력: diff json + 종단 경사표 + 그림 (적용은 별도 apply)
import json, sys, numpy as np
H = np.load('data/seoul/ground/work/hdmap_pts.npz'); hy = H['h'] - 29.24
U = json.load(open('public/replica/yangjae.json', encoding='utf8'))['underpass'][0]
R0 = [p[:] for p in U['ramps'][0]['line']][::-1]; T = U['tunnel']; R1 = U['ramps'][1]['line']
nR0, nT = len(R0), len(T)
P = np.array([p[:5] for p in R0[:-1] + T + R1[1:]], float)   # R0 끝 = t0, R1 처음 = t39 (같은 점)
s = np.r_[0, np.cumsum(np.hypot(np.diff(P[:, 0]), np.diff(P[:, 1])))]; n = len(P); old = P[:, 4].copy()
hd = np.full(n, np.nan)
for i, (x, z, d, hw, f) in enumerate(P):
    r = np.hypot(H['x'] - x, H['z'] - z); m = (r < 7) & (hy < f + 3)
    if m.sum() > 2: hd[i] = np.median(np.sort(hy[m])[:6])
K = float(sys.argv[1]) if len(sys.argv) > 1 else 15.0     # m/% (설계속도 60 km/h 볼록·오목 15)
cmax = 1 / (100 * K)                                        # 허용 곡률 y'' (1/m)
KO = float(sys.argv[2]) if len(sys.argv) > 2 else K; KOS = float(sys.argv[3]) if len(sys.argv) > 3 else KO; OUTER = 45.0   # 바깥 끝 45 m (평면 교차 접속부) 는 K≥KO
FIX = 2                                                     # 바깥 끝 2점은 옛 값 그대로 (이음 유지)
def solve_qp(cm):
    # y = y0 + g0*(s-s0) + Σ 곡률 c_j 의 이중 적분 (c_j 는 내부 점 j 에서 다음 구간까지 일정), |c_j| ≤ cm → 기준 안 종단곡선
    from scipy.optimize import lsq_linear
    m = n - 2; B = np.zeros((n, m + 2)); B[:, 0] = 1; B[:, 1] = s - s[0]
    for j in range(1, n - 1):   # 곡률 c 가 s[j]..s[j+1] 구간 중심에서 경사를 c*h 만큼 바꿈 ≈ 꺾임 (s-s_j)_+ * c * hbar
        hb = (s[j + 1] - s[j - 1]) / 2; B[:, j + 1] = np.maximum(s - s[j], 0) * hb
    rows, w, v = [], [], []
    for i in range(n):
        if i < FIX or i >= n - FIX: rows.append(i); w.append(1e3); v.append(old[i])
        elif not np.isnan(hd[i]): rows.append(i); w.append(1.0); v.append(hd[i])
    A = B[rows] * np.array(w)[:, None]; bb = np.array(v) * np.array(w)
    ou = np.minimum(s[1:-1] - s[0], s[-1] - s[1:-1]) < OUTER
    cr = np.where(ou, 1 / (100 * KO), cm); sg = np.where(ou, 1 / (100 * KOS), cm)   # 볼록(−) / 오목(+)
    lo = np.r_[-np.inf, -np.inf, -cr]; hi = np.r_[np.inf, np.inf, sg]
    sc = np.linalg.norm(A, axis=0); sc[sc == 0] = 1   # 열 크기 맞춤 (조건수)
    r = lsq_linear(A / sc, bb, bounds=(lo * sc, hi * sc), method='bvls', max_iter=50000, tol=1e-12)
    return B @ (r.x / sc)
def curv(y):
    g = np.diff(y) / np.diff(s); sm = (s[1:] + s[:-1]) / 2; return g, np.diff(g) / np.diff(sm)
y = solve_qp(cmax); g, c = curv(y); lam = None
res = y - hd; ok = ~np.isnan(hd)
seg = ['R0'] * (nR0 - 1) + ['T'] * nT + ['R1'] * (len(R1) - 1)
idx = list(range(nR0 - 1, 0, -1)) + list(range(nT)) + list(range(1, len(R1)))   # 각 점의 원래 배열 번호
out = {'K_m_per_pct': K, 'K_outer45m_crest': KO, 'K_outer45m_sag': KOS, 'lambda': lam, 'maxCurv': float(np.abs(c).max()), 'curvLimit': cmax,
       'hdResidual': {'p50': float(np.median(np.abs(res[ok]))), 'max': float(np.abs(res[ok]).max()), 'n': int(ok.sum())},
       'maxGradePct': float(np.abs(g).max() * 100), 'points': []}
for i in range(n):
    out['points'].append({'seg': seg[i], 'i': idx[i], 's': round(float(s[i]), 2), 'old': round(float(old[i]), 3), 'new': round(float(y[i]), 3),
                          'hd': None if np.isnan(hd[i]) else round(float(hd[i]), 3), 'gradePct': None if i == n - 1 else round(float(g[i] * 100), 2)})
json.dump(out, open('refs/terrain/core/tunnel/floor-diff.json', 'w', encoding='utf8'), ensure_ascii=False, indent=1)
print(json.dumps({k: v for k, v in out.items() if k != 'points'}))
# 구간 요약
for nm in ('R0', 'T', 'R1'):
    m = np.array([q == nm for q in seg]); d = (y - old)[m]
    print(nm, 'n', m.sum(), 'Δ min %.2f med %.2f max %.2f' % (d.min(), np.median(d), d.max()))
import matplotlib; matplotlib.use('Agg'); import matplotlib.pyplot as plt
fig, ax = plt.subplots(2, 1, figsize=(13, 7), sharex=True)
ax[0].plot(s, old, 'r-', label='old floorAbs'); ax[0].plot(s, hd, 'b.', label='HD lane Z'); ax[0].plot(s, y, 'k-', lw=2, label=f'new (K≥{K} m/% in tunnel; outer 45 m crest≥{KO}, sag≥{KOS})'); ax[0].legend(); ax[0].grid(alpha=.3); ax[0].set_ylabel('floor y (m)')
ax[1].step((s[1:] + s[:-1]) / 2, g * 100, 'k-', where='mid', label='new grade %'); ax[1].step((s[1:] + s[:-1]) / 2, np.diff(old) / np.diff(s) * 100, 'r-', where='mid', alpha=.5, label='old grade %'); ax[1].legend(); ax[1].grid(alpha=.3); ax[1].set_xlabel('s W→E (m)'); ax[1].set_ylabel('grade %')
fig.tight_layout(); fig.savefig('refs/terrain/core/tunnel/floor-diff.png', dpi=105)

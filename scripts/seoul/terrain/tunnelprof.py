# 양재 지하차도 종단: 명세 바닥(floorAbs) vs HD 차로 Z, 거리 HD, 3D 땅, 천장 윗면 (local reference)
import json, numpy as np, matplotlib; matplotlib.use('Agg'); import matplotlib.pyplot as plt
H = np.load('data/seoul/ground/work/hdmap_pts.npz'); y = H['h'] - 29.24
U = json.load(open('public/replica/yangjae.json', encoding='utf8'))['underpass'][0]
on = {r['i']: r for r in json.load(open('refs/terrain/core/tunnel/probe-on.json', encoding='utf8'))['rows']}
R0 = np.array([p[:5] for p in U['ramps'][0]['line']])[::-1]; T = np.array([p[:5] for p in U['tunnel']]); R1 = np.array([p[:5] for p in U['ramps'][1]['line']])
P = np.vstack([R0[:-1], T, R1[1:]]); s = np.r_[0, np.cumsum(np.hypot(np.diff(P[:, 0]), np.diff(P[:, 1])))]; s0 = s[len(R0) - 1]; s1 = s[len(R0) - 1 + len(T) - 1]
hd = []; st = []
for x, z, d, hw, f in P:
    r = np.hypot(H['x'] - x, H['z'] - z); m = (r < 7) & (y < f + 3); hd.append(np.median(np.sort(y[m])[:6]) if m.sum() > 2 else np.nan)
    m2 = (r < 10) & (y > f + 3); st.append(np.median(y[m2]) if m2.any() else np.nan)
hd = np.array(hd); st = np.array(st)
CH = U['section']['ceiling']
fig, ax = plt.subplots(figsize=(13, 5))
ax.plot(s, P[:, 4], 'r-', label='spec floorAbs (tunnel pano altitudes)'); ax.plot(s, hd, 'b.-', label='HD lane Z (C-ITS 18)')
ax.plot(s, st, 'k:', label='street HD above / beside'); ti = np.arange(len(R0) - 1, len(R0) - 1 + len(T))
ax.plot(s[ti], [on[i]['terrain'] if i in on else np.nan for i in range(len(T))], 'go', label='3D ground r2 (probe)')
ax.plot(s[ti], P[ti, 4] + CH, 'r--', label=f'ceiling = spec floor + {CH}'); ax.plot(s[ti], hd[ti] + CH, 'b--', label=f'ceiling = HD floor + {CH}')
ax.axvspan(s0, s1, color='0.9', label='covered t0–t39 (aerial)'); ax.set_xlabel('s along axis W→E (m)'); ax.set_ylabel('y (m, orthometric − 29.24)'); ax.grid(alpha=.3); ax.legend(fontsize=8, loc='lower center', ncol=3)
ax.set_title('Yangjae underpass: spec floor sits 1.1–2.0 m above HD lane Z; with HD floor the roof is ≥1.0 m below ground at both portals', fontsize=10)
plt.rcParams['font.family'] = 'Malgun Gothic'; fig.tight_layout(); fig.savefig('refs/terrain/core/tunnel/profile.png', dpi=110)
d = P[ti, 4] - hd[ti]; print('covered diff spec-HD', np.nanmin(d).round(2), np.nanmedian(d).round(2), np.nanmax(d).round(2))
print('roof-ground with HD floor at t0/t39:', round(hd[ti[0]] + CH - on[0]['terrain'], 2), round(hd[ti[-1]] + CH - on[39]['terrain'], 2))

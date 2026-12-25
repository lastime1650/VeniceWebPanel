# 한강 둔치·제방 고치기 시험 (공개 안 함): 지지 없는 터무니 마디만 측정점 보간 / 표준 판, 물가 1:2 호안, 섬 제외
import sys, math, numpy as np, json
sys.path.insert(0, 'scripts/seoul/terrain')
import dtm, shapely
from scipy import ndimage
from scipy.spatial import cKDTree
from shapely.ops import unary_union
from tileread import read_tile
D = 29.24; BASE = 'data/seoul/ground/work/base-hdfit'; PUB = 'public/seoul-ground'
U, R, HANP, loc = dtm.river_geoms()
DUN = HANP.difference(R); shapely.prepare(DUN); shapely.prepare(R)
ST = [(-25500, 2.96), (-11300, 3.10), (-9900, 3.11), (-3300, 3.22)]
def hlev(x):
    x = np.asarray(x, float); return np.where(x > -1780, 6.52, np.interp(x, [s[0] for s in ST], [s[1] for s in ST])) - D
ext = unary_union([shapely.LineString(p.exterior.coords) for p in getattr(HANP, 'geoms', [HANP])])
# 섬: 다리 띠(폭 < 30 m)를 지운 둔치 덩이 중 둘레의 60 % 넘게가 물길(R)과 맞닿은 것 → 원래 둔치 안 그 자리
op = DUN.buffer(-15).buffer(15); Rb = R.buffer(3); isl = []
for p in getattr(op, 'geoms', [op]):
    if p.area < 500: continue
    share = p.exterior.intersection(Rb).length / max(p.exterior.length, 1)
    if share > 0.6: isl.append(p.buffer(16).intersection(DUN))
ISL = unary_union(isl) if isl else shapely.Polygon(); shapely.prepare(ISL)
print('섬 덩이', len(isl), [ (round(37.5025 - p.representative_point().y / dtm.KZ, 4), round(127.115 + p.representative_point().x / dtm.KX, 4), round(p.area)) for p in sorted(isl, key=lambda p: -p.area)[:8]])
Q = np.load(f'{dtm.WORK}/ngii_pts.npz'); P = np.load(f'{dtm.WORK}/hdmap_pts.npz')
bx = DUN.bounds
def clip(x, z, pad): return (x > bx[0]-pad) & (x < bx[2]+pad) & (z > bx[1]-pad) & (z < bx[3]+pad)
qx, qz, qy = Q['x'].astype(float), Q['z'].astype(float), Q['h'].astype(float) - D; b = clip(qx, qz, 80); qx, qz, qy = qx[b], qz[b], qy[b]
px, pz, py = P['x'].astype(float), P['z'].astype(float), P['h'].astype(float) - D; b = clip(px, pz, 80) & (P['sk'] != 1); px, pz, py = px[b], pz[b], py[b]
indun = shapely.contains_xy(DUN, px, pz); e = py - hlev(px)
hg = indun & (e > 2) & (e < 12)                                   # 둔치 안 지면 노면 (공원 길·진입로); 고가(+17..23) 빼고
MX = np.r_[qx, px[hg]]; MZ = np.r_[qz, pz[hg]]; MY = np.r_[qy, py[hg]]; MK = np.r_[np.zeros(len(qx), int), np.ones(int(hg.sum()), int)]
tm = cKDTree(np.c_[MX, MZ]); print('측정 점: NGII', len(qx), 'HD 지면 노면', int(hg.sum()))
cnt = {'둔치': 0, '섬(그대로)': 0, '측정 지지(그대로)': 0, '그럴듯(≤ 9 m, 그대로)': 0, '보간 NGII': 0, '보간 HD': 0, '표준 판 +6': 0, '호안 1:2': 0}
Eb, Ea, steps_b, steps_a = [], [], [], []
hd_chk = []
for key in json.load(open(f'{BASE}/index.json', encoding='utf8'))['tiles']:
    tx, tz = map(int, key.split('_'))
    if not DUN.intersects(shapely.box(tx*1000 - 10, tz*1000 - 10, tx*1000+1010, tz*1000+1010)): continue
    ox, oz, n, st, g = read_tile(f'{BASE}/{key}.bin'); _, _, _, _, gp = read_tile(f'{PUB}/{key}.bin')
    X, Z = np.meshgrid(ox + np.arange(n) * st, oz + np.arange(n) * st)
    dm = shapely.contains_xy(DUN, X, Z)
    if not dm.any(): continue
    rm = shapely.contains_xy(R, X, Z)
    L = hlev(X); new = gp.copy()                                  # 공개본(바닥 낮춘 것) 위에 둔치만 고침
    im = dm & shapely.contains_xy(ISL, X, Z)
    d1, _ = tm.query(np.c_[X[dm], Z[dm]], distance_upper_bound=15); sup = np.zeros_like(dm); sup[dm] = np.isfinite(d1)
    E = g - L
    fix = dm & ~im & ~sup & (E > 9)
    cnt['둔치'] += int(dm.sum()); cnt['섬(그대로)'] += int(im.sum()); cnt['측정 지지(그대로)'] += int((dm & ~im & sup).sum()); cnt['그럴듯(≤ 9 m, 그대로)'] += int((dm & ~im & ~sup & (E <= 9)).sum())
    if fix.any():
        fi, fj = np.nonzero(fix)
        dk, ik = tm.query(np.c_[X[fi, fj], Z[fi, fj]], k=8, distance_upper_bound=60)
        for a, b, dd, ii in zip(fi, fj, dk, ik):
            ok = np.isfinite(dd)
            if ok.sum() >= 3:
                w = 1 / np.maximum(dd[ok], 1) ** 2; v = np.sum(w * MY[ii[ok]]) / w.sum()
                hd = MK[ii[ok]].mean() > 0.5; cnt['보간 HD' if hd else '보간 NGII'] += 1
                new[a, b] = min(v, g[a, b])                        # 낮추기만
            else:
                new[a, b] = min(L[a, b] + 6.0, g[a, b]); cnt['표준 판 +6'] += 1
    # 호안: R 마디에서 격자 거리 (5 m 단위) ≤ 10 m 인 둔치 마디 (섬 빼고, 측정 지지 빼고)
    dR = ndimage.distance_transform_edt(~rm) * st
    ho = dm & ~im & ~sup & (dR <= 10.01)
    cap = L + 0.5 * dR
    hc = ho & (new > cap)
    cnt['호안 1:2'] += int(hc.sum()); new = np.where(hc, cap, new)
    Eb.append((g - L)[dm & ~im]); Ea.append((new - L)[dm & ~im])
    for ax in (0, 1):
        p1 = np.diff(rm.astype(int), axis=ax) != 0
        sl = [slice(None)] * 2; sl[ax] = slice(0, -1); s0 = tuple(sl); sl[ax] = slice(1, None); s1 = tuple(sl)
        pm = p1 & (dm[s0] | dm[s1]) & ~(im[s0] | im[s1])
        steps_b.append(np.abs(gp[s1] - gp[s0])[pm]); steps_a.append(np.abs(new[s1] - new[s0])[pm])
    # HD 지면 노면 (둔치 + 둘레 30 m) 와 땅 차이 (전/후)
    m = clip(px, pz, 0) & (np.floor(px / 1000) == tx) & (np.floor(pz / 1000) == tz) & (np.abs(py - hlev(px)) < 14)
    if m.any():
        near = shapely.contains_xy(DUN.buffer(30), px[m], pz[m])
        fx = (px[m][near] - ox) / st; fz = (pz[m][near] - oz) / st
        i = np.clip(np.floor(fx).astype(int), 0, n-2); j = np.clip(np.floor(fz).astype(int), 0, n-2); u = fx - i; v = fz - j
        bil = lambda h: (h[j, i]*(1-u)+h[j, i+1]*u)*(1-v)+(h[j+1, i]*(1-u)+h[j+1, i+1]*u)*v
        hd_chk.append(np.c_[bil(gp) - py[m][near], bil(new) - py[m][near]])
Eb = np.concatenate(Eb); Ea = np.concatenate(Ea); sb = np.concatenate(steps_b); sa = np.concatenate(steps_a); H = np.concatenate(hd_chk)
print(json.dumps(cnt, ensure_ascii=False))
f = lambda a: 'p10 %.1f p50 %.1f p90 %.1f p99 %.1f max %.1f, >9 m %d, >12 m %d' % (*np.percentile(a, [10, 50, 90, 99]), a.max(), (a > 9).sum(), (a > 12).sum())
print('둔치 − 수면 (섬 빼고) 전:', f(Eb)); print('                    후:', f(Ea))
g_ = lambda a: 'p50 %.1f p90 %.1f max %.1f, >6 m %d (n %d)' % (*np.percentile(a, [50, 90]), a.max(), (a > 6).sum(), len(a))
print('물가 5 m 칸 높이차 전:', g_(sb)); print('                후:', g_(sa))
hh = lambda a: 'p10 %.2f p50 %.2f p90 %.2f, 묻힘(땅 > 길 + 0.3) %d, 뜸(길 > 땅 + 1.5) %d' % (*np.percentile(a, [10, 50, 90]), (a > 0.3).sum(), (a < -1.5).sum())
print(f'HD 지면 노면 (둔치 + 30 m, 수면 + 14 m 아래) {len(H)} 점, 땅 − 길 전:', hh(H[:, 0])); print('                                          후:', hh(H[:, 1]))

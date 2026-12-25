# 수변 회랑 합격 검사 (PLAN §6 + terrain-river 합격 기준) → refs/terrain/river/check-<tag>.json
#  python -I -X utf8 scripts/seoul/terrain/river_check.py <grid.npz> <tag>
#  1 수면: 한강 본류 같은 단면(물 마디 5×5 창) 안 높이 차, 관측소 사이 선형 (보 위·아래 따로). 지천: 하류로 단조 (역류 마디 수)
#  2 둔치 판: 회랑 땅 중 기울기 < 3 % 이고 꺾임선·물가·경계에서 떨어진 마디 → 이어진 덩이(≥ 1 ha) 마다 평면 맞춤 RMS
#           + 자료 없는 혹·웅덩이: 판 덩이 평면 잔차 > 0.3 m 인 무리 중 20 m 안에 NGII 점이 없는 것
#  3 자료 잔차: 회랑 안 표고점·등고선 꼭짓점 (solve 가 남긴 res)
#  4 둑마루: 회랑 경계 10 m 안 지상 HD 노면 점 vs 새 땅 (− 0.10 노면 올림)
#  5 회랑 밖: 새 값 = base (턱 0)
import sys, os, json
import numpy as np
from scipy import ndimage
from scipy.spatial import cKDTree
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from river_common import *

gp, tag = sys.argv[1], sys.argv[2]
d = np.load(gp); G = Grid(float(d['x0']), float(d['z0']), float(d['x1']), float(d['z1']))
NEW = d['NEW'].astype(np.float64); B = d['B']; C = d['C']; W = d['W']; L = d['L']
rep = {}
# 1 수면 (물 마디의 수위)
Lw = np.where(W, L, np.nan)
mx = ndimage.maximum_filter(np.nan_to_num(Lw, nan=-1e9), 5); mn = -ndimage.maximum_filter(np.nan_to_num(-Lw, nan=-1e9), 5)
both = W & (mx > -1e8) & (mn < 1e8)
rng = (mx - mn)[both]
# 한강 본류만 (지천·호수는 아래 단조 검사) — HM 이 없으면 전체
HMk = d['HM'] if 'HM' in d.files else W
bothH = both & HMk & (ndimage.minimum_filter(HMk.astype(np.uint8), 5) > 0)
rngH = (mx - mn)[bothH] if bothH.any() else np.zeros(1)
rep['hanLevelLocalRange5x5'] = dict(p50=round(float(np.median(rngH)), 3), p99=round(float(np.percentile(rngH, 99)), 3), max=round(float(rngH.max()), 3), gt005=int((rngH > 0.05).sum()), nodes=int(bothH.sum()), note='잠실수중보 선(3.3 m)만 0.05 m 넘어야 함')
# 지천: river_levels 역 수위가 하류로 단조인지 (역류 역 수)
try:
    lr = json.load(open(os.path.join(RWORK, 'water_level_report.json'), encoding='utf8'))
    rep['tributaryUpstreamRise_m'] = {'max': max((v.get('ups', 0) for v in lr['rivers'].values()), default=0), 'note': 'ups = 단조 처리 전 중앙값 곡선이 하류에서 올라간 최대값 (처리 뒤 역류 0)'}
except Exception: pass
rep['waterLevelLocalRange5x5_all'] = dict(p50=round(float(np.median(rng)), 3), p99=round(float(np.percentile(rng, 99)), 3), max=round(float(rng.max()), 3), gt005=int((rng > 0.05).sum()), nodes=int(both.sum()))
# 2 둔치 판
gz, gx = np.gradient(np.where(C, NEW, np.nan), G.S)
slope = np.hypot(gx, gz)
dW = d['dW'] if 'dW' in d.files else ndimage.distance_transform_edt(~W) * G.S
dO = d['dO'] if 'dO' in d.files else ndimage.distance_transform_edt(C | W) * G.S
flat = C & (slope < 0.03) & (dW > 10) & (dO > 10)
flat = ndimage.binary_opening(flat, np.ones((3, 3), bool))
lab, n = ndimage.label(flat)
units = []; rms_all = []; bumps = 0
Np = np.load(os.path.join(ROOT, 'data/seoul/ground/work/ngii_pts.npz'))
m = (Np['x'] > G.x0) & (Np['x'] < G.x1) & (Np['z'] > G.z0) & (Np['z'] < G.z1)
PT = cKDTree(np.c_[Np['x'][m], Np['z'][m]])
for k, sl in enumerate(ndimage.find_objects(lab), 1):
    mm = lab[sl] == k
    if mm.sum() * G.S ** 2 < 1e4: continue
    j, i = np.nonzero(mm); j = j + sl[0].start; i = i + sl[1].start
    x = G.x0 + i * G.S; z = G.z0 + j * G.S; y = NEW[j, i]
    A = np.c_[np.ones(len(x)), x - x.mean(), z - z.mean()]
    coef, *_ = np.linalg.lstsq(A, y, rcond=None); r = y - A @ coef
    rms = float(np.sqrt(np.mean(r ** 2))); rms_all.append(rms)
    big = np.abs(r) > 0.3
    nb = 0
    if big.any():
        dd, _ = PT.query(np.c_[x[big], z[big]], distance_upper_bound=20)
        nb = int((~np.isfinite(dd)).sum())
    bumps += nb
    la, lo = ll(x.mean(), z.mean())
    units.append(dict(lat=round(float(la), 5), lon=round(float(lo), 5), area_ha=round(len(x) * G.S ** 2 / 1e4, 2), rms=round(rms, 3), slope_pct=round(float(np.hypot(coef[1], coef[2]) * 100), 2), unsupportedOver03=nb))
units.sort(key=lambda u: -u['rms'])
ra = np.array(rms_all) if rms_all else np.zeros(1)
rep['plates'] = dict(units=len(units), rms_p50=round(float(np.median(ra)), 3), rms_p90=round(float(np.percentile(ra, 90)), 3), le01=int((ra <= 0.1).sum()),
                     unsupportedNodesOver03=bumps, worst=units[:15])
# 2b 물결 (사용자 결함 크기 50–150 m): 판 마디마다 100 m 창 국소 평면 (가중 상자 필터 회귀) 잔차
def local_plane_resid(Z, M, r=10):
    w = M.astype(np.float64); jj, ii = np.mgrid[0:Z.shape[0], 0:Z.shape[1]].astype(np.float64)
    zz = np.where(M, Z, 0.0)
    f = lambda a: ndimage.uniform_filter(a, 2 * r + 1, mode='constant')
    S = f(w); Sx = f(w * ii); Sy = f(w * jj); Sz = f(zz); Sxx = f(w * ii * ii); Syy = f(w * jj * jj); Sxy = f(w * ii * jj); Sxz = f(zz * ii); Syz = f(zz * jj)
    out = np.full(Z.shape, np.nan)
    ok = M & (S > 0.3)
    A = np.stack([np.stack([S, Sx, Sy], -1), np.stack([Sx, Sxx, Sxy], -1), np.stack([Sy, Sxy, Syy], -1)], -2)[ok]
    b = np.stack([Sz, Sxz, Syz], -1)[ok]
    A = A + np.eye(3) * 1e-6
    c = np.linalg.solve(A, b[..., None])[..., 0]
    out[ok] = Z[ok] - (c[:, 0] + c[:, 1] * ii[ok] + c[:, 2] * jj[ok])
    return out
for key in ('NEW', 'B'):
    Zk = np.nan_to_num(d[key].astype(np.float64))
    # 창마다 계산 (메모리): 2 km 띠
    res_all = []; uns = 0
    for a0 in range(0, flat.shape[0], 400):
        sl = slice(max(0, a0 - 10), min(flat.shape[0], a0 + 410))
        Rr = local_plane_resid(Zk[sl], flat[sl])
        core = slice(a0 - sl.start, a0 - sl.start + min(400, flat.shape[0] - a0))
        Rc = Rr[core]; Fc = flat[sl][core]
        v = Rc[Fc & np.isfinite(Rc)]; res_all.append(v)
        jj_, ii_ = np.nonzero(Fc & np.isfinite(Rc) & (np.abs(np.nan_to_num(Rc)) > 0.3))
        if len(jj_):
            xx = G.x0 + ii_ * G.S; zz_ = G.z0 + (jj_ + a0) * G.S
            dd, _ = PT.query(np.c_[xx, zz_], distance_upper_bound=20); uns += int((~np.isfinite(dd)).sum())
    v = np.concatenate(res_all)
    rep[f'wave100m_{key}'] = dict(nodes=int(len(v)), rms=round(float(np.sqrt(np.mean(v ** 2))), 3), p95_abs=round(float(np.percentile(np.abs(v), 95)), 3), gt03=int((np.abs(v) > 0.3).sum()), gt03_noData20m=uns)
# 3 자료 잔차
if 'res' in d.files:
    R = d['res']; rk = R[:, 3]; rr = -R[:, 4]
    rep['ngiiResidual'] = {('spot' if kk == 1 else 'contour'): dict(n=int((rk == kk).sum()), med_abs=round(float(np.median(np.abs(rr[rk == kk]))), 3), p95_abs=round(float(np.percentile(np.abs(rr[rk == kk]), 95)), 3)) for kk in (1, 0) if (rk == kk).any()}
# 4 둑마루: 회랑 경계 10 m 안 HD
H = np.load(os.path.join(ROOT, 'data/seoul/ground/work/hdmap_pts.npz'))
hm = (H['x'] > G.x0) & (H['x'] < G.x1) & (H['z'] > G.z0) & (H['z'] < G.z1) & (H['sk'] != 1)
hx, hz, hh = H['x'][hm], H['z'][hm], H['h'][hm] - DATUM - 0.10
jj, ii = G.ij(hx, hz); ok = G.inside(jj, ii)
near = np.zeros(len(hx), bool); near[ok] = (ndimage.binary_dilation(C, iterations=2) & ~C & ~W)[jj[ok], ii[ok]]
if near.any():
    r4 = G.sample(NEW, hx[near], hz[near]) - hh[near]; r4b = G.sample(np.nan_to_num(B), hx[near], hz[near]) - hh[near]
    rep['crestHD'] = dict(n=int(near.sum()), new_med_abs=round(float(np.median(np.abs(r4))), 3), new_p95_abs=round(float(np.percentile(np.abs(r4), 95)), 3), base_med_abs=round(float(np.median(np.abs(r4b))), 3))
# 5 회랑 밖
O = ~C & ~W & np.isfinite(B)
rep['outsideMaxAbsChange'] = round(float(np.max(np.abs(NEW[O] - B[O]))) if O.any() else 0.0, 6)
os.makedirs(os.path.join(ROOT, 'refs/terrain/river'), exist_ok=True)
json.dump(rep, open(os.path.join(ROOT, f'refs/terrain/river/check-{tag}.json'), 'w', encoding='utf8'), ensure_ascii=False, indent=1)
print(json.dumps({k: (v if k != 'plates' else {kk: vv for kk, vv in v.items() if kk != 'worst'}) for k, v in rep.items()}, ensure_ascii=False))

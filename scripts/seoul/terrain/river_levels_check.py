# 수위 검사 (terrain-river, 2026-12-14): 지천·호수 물 마디마다 둘레 40 m 둑 자료(물 밖 NGII 표고점·등고선 꼭짓점) p10 과 수위 차
#  목표: 수위 − 둑 p10 < −3 m 인 조각 0, 역류 0 (water_level_report 의 rises). 옛 판과 바뀐 조각 수·최대 변화.
#  python -I -X utf8 scripts/seoul/terrain/river_levels_check.py <new.npz> <old.npz> <report_new.json> <out_tag>
import sys, os, json
import numpy as np
from scipy import ndimage
from scipy.spatial import cKDTree
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from river_common import *
newp, oldp, repp, tag = sys.argv[1:5]
N = np.load(newp); O = np.load(oldp)
P = np.load(os.path.join(ROOT, 'data/seoul/ground/work/ngii_pts.npz'))
PX, PZ, PH = P['x'].astype(float), P['z'].astype(float), P['h'].astype(float) - DATUM
T = cKDTree(np.c_[PX, PZ])
Hd = np.load(os.path.join(ROOT, 'data/seoul/ground/work/hdmap_pts.npz')); hm_ = Hd['sk'] != 1
FX = np.r_[PX, Hd['x'][hm_].astype(float)]; FZ = np.r_[PZ, Hd['z'][hm_].astype(float)]; FH = np.r_[PH, Hd['h'][hm_].astype(float) - DATUM - 0.10]; del Hd
TF = cKDTree(np.c_[FX, FZ])
high_n = 0; high_old = 0; high_pieces = []; walled_nodes = [0]
gb_ = json.load(open(os.path.join(RWORK, 'hrfco/gauge-bridges.json'), encoding='utf8'))
GT = cKDTree(np.array([c[0] for c in gb_.values()])); gauge_low = [0]; p10raw_lt3 = [0]
import pickle, shapely
WP = pickle.load(open(os.path.join(RWORK, 'water_polys.pkl'), 'rb'))['W']; shapely.prepare(WP)
keys = sorted(k for k in N.files if '_' in k and not k.startswith('cls') and not k.startswith('meta') and not k.startswith('gov') and not k.startswith('narrow'))
bad_new = []; bad_old_n = 0; bad_new_n = 0; core_B_old = 0; core_B_new = 0; changed = []; nodes = 0
for k in keys:
    Y = N[k].astype(np.float64); Yo = O[k].astype(np.float64) if k in O.files else np.full(Y.shape, np.nan)
    K = N['cls' + k] if ('cls' + k) in N.files else np.zeros(Y.shape, np.int8)
    tx, tz = map(int, k.split('_')); x0, z0 = tx * 1000, tz * 1000
    wet = np.isfinite(Y) | np.isfinite(Yo)
    Gt = Grid(x0, z0, x0 + 1000, z0 + 1000)
    bx_ = shapely.box(x0 - 5, z0 - 5, x0 + 1005, z0 + 1005)
    wpoly = Gt.rasterize(WP.intersection(bx_)) if WP.intersects(bx_) else np.zeros(Y.shape, bool)
    wetx = wet | wpoly                       # 둑 점은 NGII 물 면 밖만 (빌드와 같은 기준)
    sel = wet & (K != 1)
    if not sel.any(): continue
    j, i = np.nonzero(sel); x = x0 + i * 5.0; z = z0 + j * 5.0
    # 물 밖 점만: 이 타일 물 마스크 (새 ∪ 옛) 로 거름
    ids = T.query_ball_point(np.c_[x, z], 40.0)
    p10 = np.full(len(x), np.nan)
    for a, q in enumerate(ids):
        if not q: continue
        q = np.asarray(q); qj = np.round((PZ[q] - z0) / 5).astype(int); qi = np.round((PX[q] - x0) / 5).astype(int)
        inside = (qj >= 0) & (qj < 201) & (qi >= 0) & (qi < 201)
        inw = np.zeros(len(q), bool); inw[inside] = wetx[qj[inside], qi[inside]]
        v = PH[q][~inw]
        if len(v) >= 2: p10[a] = np.percentile(v, 10)
    yn = Y[j, i]; yo = Yo[j, i]
    # 너무 높음: 물가 0–5 m 밖 가장 낮은 비물 자료 (NGII + HD 지상) 보다 0.2 m 넘게 높은 수위
    idf = TF.query_ball_point(np.c_[x, z], 7.5); fo = np.full(len(x), np.nan)
    for a, q in enumerate(idf):
        if not q: continue
        q = np.asarray(q); qj = np.round((FZ[q] - z0) / 5).astype(int); qi = np.round((FX[q] - x0) / 5).astype(int)
        inside = (qj >= 0) & (qj < 201) & (qi >= 0) & (qi < 201); inw = np.zeros(len(q), bool); inw[inside] = wetx[qj[inside], qi[inside]]
        v = FH[q][~inw]
        if np.isfinite(p10[a]): v = v[v > p10[a] - 15.0]                    # 지하차도·터널 노면 빼기 (빌드와 같음)
        if len(v): fo[a] = v.min()
    hi_new = yn - fo > 0.2; hi_old = yo - fo > 0.2
    # 벽 하천 (발치가 둑 p10 보다 2.5 m 넘게 낮음): 아래 기준 = 발치 (둑 p10 은 벽 위 길)
    wall_ = np.isfinite(fo) & np.isfinite(p10) & (fo < p10 - 2.5)
    p10raw_lt3[0] += int(((yn - p10) < -3).sum())                       # 참고: 40 m 둑 p10 만으로 센 값
    p10 = np.where(np.isfinite(fo), np.where(np.isfinite(p10), np.minimum(p10, fo), fo), p10)   # 빌드와 같은 둑 기준: 물가 0–5 m 밖 발치가 있으면 min(둑 p10, 발치)
    ng_ = np.isfinite(GT.query(np.c_[x, z], distance_upper_bound=1000)[0])
    if ('gov' + k) in N.files: ng_ = ng_ | (N['gov' + k][j, i] > 0)              # 관측소 고정점에 묶인 사슬 = 관측 근거 (따로 셈)
    dn = yn - p10; do = yo - p10
    gauge_low[0] += int(((dn < -3) & ng_).sum())
    dn = np.where(ng_, np.nan, dn)                                    # 수위표 1 km 안: 관측값이 기준 (따로 셈)
    walled_nodes[0] += int(wall_.sum())
    high_n += int(hi_new.sum()); high_old += int(hi_old.sum())
    nodes += int(np.isfinite(yn).sum())
    bad_new_n += int((dn < -3).sum()); bad_old_n += int((do < -3).sum())
    core_B_old += int((-do > 20).sum()); core_B_new += int((-dn > 20).sum())
    # 조각 (8-이웃 덩이) 마다
    lab, n = ndimage.label(np.isfinite(Y) & (K != 1), np.ones((3, 3), bool))
    if n:
        lj = lab[j, i]
        for c in range(1, n + 1):
            m = lj == c
            if not m.any(): continue
            dd = dn[m]; ch = np.nanmax(np.abs(yn[m] - yo[m])) if np.isfinite(yo[m]).any() else np.nan
            if np.isfinite(ch) and ch > 0.05: changed.append(float(ch))
            hh_ = (yn - fo)[m]
            if np.isfinite(hh_).any() and np.nanmax(hh_) > 0.2:
                q = np.nanargmax(np.where(m, yn - fo, np.nan)); la, lo = ll(x[q], z[q])
                high_pieces.append(dict(tile=k, nodes=int(m.sum()), maxAbove=round(float(np.nanmax(hh_)), 2), lat=round(float(la), 5), lon=round(float(lo), 5), levelEL=round(float(yn[q] + DATUM), 2), footEL=round(float(fo[q] + DATUM), 2)))
            if np.isfinite(dd).any() and np.nanmin(dd) < -3:
                q = np.nanargmin(np.where(m, dn, np.nan)); la, lo = ll(x[q], z[q])
                bad_new.append(dict(tile=k, nodes=int(m.sum()), minDiff=round(float(np.nanmin(dd)), 2), lat=round(float(la), 5), lon=round(float(lo), 5), levelEL=round(float(yn[q] + DATUM), 2), bankP10EL=round(float(p10[q] + DATUM), 2)))
rep = json.load(open(repp, encoding='utf8'))
rises = sum(v.get('rises', 0) for v in rep['rivers'].values())
out = dict(walledNodes=walled_nodes[0], ltMinus3_vsBankP10only=p10raw_lt3[0], gaugeGovernedBelowBank3=gauge_low[0], tooHigh=dict(nodesNew=high_n, nodesOld=high_old, piecesNew=len(high_pieces), worst=sorted(high_pieces, key=lambda o: -o['maxAbove'])[:40]), nodesNew=nodes, nodesDiffLtMinus3=dict(old=bad_old_n, new=bad_new_n), coreRuleB_gt20=dict(old=core_B_old, new=core_B_new),
           piecesLtMinus3_new=len(bad_new), worst=sorted(bad_new, key=lambda o: o['minDiff'])[:30], piecesChanged=len(changed),
           maxChange_m=round(max(changed), 2) if changed else 0, changeP50=round(float(np.median(changed)), 2) if changed else 0, backflowStations=rises)
json.dump(out, open(os.path.join(ROOT, f'refs/terrain/river/levels-check-{tag}.json'), 'w', encoding='utf8'), ensure_ascii=False, indent=1)
print(json.dumps({k: (v if k != 'tooHigh' else {kk: vv for kk, vv in v.items() if kk != 'worst'}) for k, v in out.items() if k != 'worst'}, ensure_ascii=False))

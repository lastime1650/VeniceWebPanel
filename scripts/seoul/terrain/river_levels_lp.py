# 서울 지천·호수 수위 — 한 번의 제약 풀이 (terrain-river v4, 2026-12-14 오케스트레이터 지시)
#  v1 (상류 누적 최솟값) → v2 (둑 띠) → v3 (벽 발치·수위표 규칙 덧대기) 가 서로를 되돌려 진동 → 규칙 단계 대신 LP 하나.
#  변수: 역(5 m 간격 단면)마다 수위 L. 역 = 이름 있는 NGII 중심선 역 / 골짜기 물 조각의 측지 거리 5 m 띠. 평평한 호수는 변수 하나 (따로 닫힌 꼴).
#  마디 → 역 배정: 중심선 역 80 m 안 가장 가까운 역, 같은 물 덩이의 남은 마디도 그 덩이 역 중 가장 가까운 역. 단면 전체가 한 수위 (평평).
#  하드: L ≤ U = 배정 마디 전체의 (발치 − 0.2) 최솟값 (발치 = 물가 0–5 m 밖 최저 NGII·HD 지상 자료, 둑 p10 보다 15 m 넘게 낮은 지하 점 제외; 이상치 = 마디 p10 − 1 m 아래는 빼고 셈)
#        흐름 간선마다 L_하류 ≤ L_상류 (조각 안 + 지류 끝 → 본류 역 + 끝-끝 이음), 수위표 역 = HRFCO 1 년 일값 중앙값, 한강에 닿는 끝 = 한강 수위.
#  소프트 (L1, HiGHS): |L − T| (T = min(발치, 둑 p10) − 0.5), 하한 L ≥ lo (일반 둑 p10 − 2.9, 벽 구간 발치 − 2.0) 어기면 ×100.
#  흐름 방향: 연결 관계 (한강·다른 조각 가운데에 닿는 끝 = 하류, 끝-끝 이음은 정해진 조각에서 번져 감). 외톨이 조각만 양방향 비용 비교 (수 로그).
#  → RIVER_LEVEL_OUT (기본 water_level_v4.npz) + RIVER_LEVEL_REPORT (water_level_report_v4.json)
#  RENDER_LANE=batch node scripts/render/render-lock.mjs run -- python -I -X utf8 scripts/seoul/terrain/river_levels_lp.py
import sys, os, json, math, time
import numpy as np
from scipy import ndimage, sparse
from scipy.spatial import cKDTree
from scipy.optimize import linprog
from scipy.sparse.csgraph import dijkstra
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from river_common import *
import shapely
from shapely.geometry import LineString, Point
from shapely.ops import unary_union
from river_corridor import han_level
from river_levels import water_polys, rivers

OUT = os.path.join(RWORK, os.environ.get('RIVER_LEVEL_OUT', 'water_level_v4.npz'))
REP = os.path.join(RWORK, os.environ.get('RIVER_LEVEL_REPORT', 'water_level_report_v4.json'))
NEAR_D, FOOT_R, UNDER = 40.0, 7.5, 15.0
ASSIGN_D = 120.0       # 중심선 역 배정 거리 (넓은 하천 단면)
W_T, W_LO, W_INT, W_SU = 1.0, 100.0, 0.01, 10.0
over_soft = [0]
t0 = time.time()
wp = water_polys(); W = wp['W']; shapely.prepare(W)
HM = W.intersection(wp['HANP'].buffer(40)); shapely.prepare(HM)
E5 = wp['E5']; shapely.prepare(E5)
G = Grid(*W.bounds)
log('grid', G.nx, G.nz)
WG = np.array(G.rasterize(W), dtype=bool)
X0, Z0 = G.x0, G.z0
jw, iw = np.nonzero(WG); xw = X0 + iw * 5.0; zw = Z0 + jw * 5.0
han = shapely.contains_xy(HM, xw, zw)
# 복개 (v2 와 같은 규칙)
osm = json.load(open(os.path.join(RWORK, 'osm-river.json'), encoding='utf8'))
COV = [(LineString(l['pts']), l['tags']) for l in osm['lines'] if 'waterway' in l['tags'] and (l['tags'].get('tunnel') in ('culvert', 'yes', 'covered', 'building_passage') or l['tags'].get('covered') == 'yes') and len(l['pts']) >= 2]
OPEN = unary_union([shapely.Polygon(a['rings'][0]).buffer(0) for a in osm['areas'] if a['rings'] and len(a['rings'][0]) >= 3 and (a['tags'].get('natural') == 'water' or 'water' in a['tags'])]); shapely.prepare(OPEN)
COVu = unary_union([g for g, t in COV]).buffer(8.0); shapely.prepare(COVu)
MANUAL = shapely.box(-11812, -80, -11480, 340)
cov = ~han & ((shapely.contains_xy(COVu, xw, zw) & ~shapely.contains_xy(OPEN, xw, zw)) | shapely.contains_xy(MANUAL, xw, zw))
WG[jw[cov], iw[cov]] = False
keep = ~cov; jw, iw, xw, zw, han = jw[keep], iw[keep], xw[keep], zw[keep], han[keep]
log('water nodes', len(xw), 'han', int(han.sum()), 'culvert removed', int(cov.sum()))
# 마디 (한강 아닌 물) 의 둑 p10 (40 m, 물 밖 NGII) 과 발치 (7.5 m 안 물 밖 NGII + HD 지상 최저, 지하 제외)
Np = np.load(os.path.join(ROOT, 'data/seoul/ground/work/ngii_pts.npz'))
PX, PZ, PH = Np['x'].astype(float), Np['z'].astype(float), Np['h'].astype(float) - DATUM
Hd = np.load(os.path.join(ROOT, 'data/seoul/ground/work/hdmap_pts.npz')); hm_ = Hd['sk'] != 1
FX = np.r_[PX, Hd['x'][hm_].astype(float)]; FZ = np.r_[PZ, Hd['z'][hm_].astype(float)]; FH = np.r_[PH, Hd['h'][hm_].astype(float) - DATUM - 0.10]
FS = np.r_[Np['kind'].astype(np.int8), np.full(int(hm_.sum()), 2, np.int8)]          # 자료 종류: 0 등고선, 1 표고점, 2 HD 노면
FLID = np.r_[np.full(len(PX), -1, np.int64), Hd['lid'][hm_].astype(np.int64)]; del Hd
def outside(qx, qz):
    j, i = G.ij(qx, qz); ok = G.inside(j, i); r = np.ones(len(qx), bool); r[ok] = ~WG[j[ok], i[ok]]; return r
PO = outside(PX, PZ); FO = outside(FX, FZ)
TP = cKDTree(np.c_[PX[PO], PZ[PO]]); PHo = PH[PO]
TF = cKDTree(np.c_[FX[FO], FZ[FO]]); FHo = FH[FO]; FSo = FS[FO]; FLo = FLID[FO]; FXo = FX[FO]; FZo = FZ[FO]
rn = np.nonzero(~han)[0]; nx_, nz_ = xw[rn], zw[rn]
p10 = np.full(len(rn), np.nan); foot = np.full(len(rn), np.nan); foot_h = np.full(len(rn), np.nan)   # foot = 모든 발치 최저, foot_h = 맞춰 본 (독립 자료 2 개 이상) 발치 최저
for a, q in enumerate(TP.query_ball_point(np.c_[nx_, nz_], NEAR_D)):
    if len(q) >= 2: p10[a] = np.percentile(PHo[q], 10)
FQ = TF.query_ball_point(np.c_[nx_, nz_], FOOT_R)
cand = np.unique(np.concatenate([np.asarray(q, np.int64) for q in FQ if q] or [np.zeros(0, np.int64)]))
# 상한 근거 규칙 (오케스트레이터 2026-12-14 20:00):
#  등고선: 같은 선이 물가 0–5 m 띠 안을 10 m 이상 이어 지나가면 하드 (그 조각 1 m 안 꼭짓점). 짧은 접촉은 소프트.
#          물길을 가로지르는 등고선 조각 = '수위 ≤ 값 − 0.2' 하드 (가장 가까운 물 마디의 역).
#  표고점: 10 m 안 다른 자료 (표고점·등고선·HD) 가 0.5 m 안에서 맞으면 하드, 혼자면 소프트.
#  HD 지상 노면: 하드 (교량 sk=1·둑보다 15 m 넘게 낮은 지하 점은 이미 뺌; terrain-core hd-z-errors.json 은 아직 없음).
corr = np.zeros(len(FHo), bool)
corr[FSo == 2] = True
sp = cand[FSo[cand] == 1]
for i0_, q in zip(sp, TF.query_ball_point(np.c_[FXo[sp], FZo[sp]], 10.0)):
    q = np.asarray(q); q = q[q != i0_]
    if len(q) and (np.abs(FHo[q] - FHo[i0_]) <= 0.5).any(): corr[i0_] = True
CT = [(LineString(P), float(a.get('CONT', 'nan') or 'nan')) for k_, g_, a in c5k('N3L_F0010000') for P in g_ if len(P) >= 2]
CTT = shapely.STRtree([l for l, v in CT])
hard_pieces = []; crossings = []
bx = W.bounds
for z0 in range(math.floor(bx[1] / 4000) * 4000, math.ceil(bx[3] / 4000) * 4000, 4000):
    for x0 in range(math.floor(bx[0] / 4000) * 4000, math.ceil(bx[2] / 4000) * 4000, 4000):
        box = shapely.box(x0, z0, x0 + 4000, z0 + 4000)
        if not W.intersects(box): continue
        Wb = W.intersection(box.buffer(30)); band = Wb.buffer(5.0).difference(Wb).intersection(box)
        if band.is_empty: continue
        shapely.prepare(band); shapely.prepare(Wb)
        for h in CTT.query(band, predicate='intersects'):
            l, v = CT[h]
            if not np.isfinite(v): continue
            for pc in shapely.get_parts(l.intersection(band)):
                if pc.geom_type == 'LineString' and pc.length >= 10.0: hard_pieces.append(pc)
            if Wb.intersects(l):
                for pc in shapely.get_parts(l.intersection(Wb).intersection(box)):
                    if pc.geom_type == 'LineString' and 0 < pc.length < 300: c_ = pc.interpolate(0.5, normalized=True); crossings.append((c_.x, c_.y, v - DATUM))
HP = unary_union(hard_pieces).buffer(1.0) if hard_pieces else None
ctc = cand[FSo[cand] == 0]
if HP is not None and len(ctc):
    shapely.prepare(HP); corr[ctc] = shapely.contains_xy(HP, FXo[ctc], FZo[ctc])
log('cap evidence: contour pieces >= 10 m in band', len(hard_pieces), 'contour crossings', len(crossings), 'hard candidates', int(corr[cand].sum()), 'of', len(cand),
    {'contour': int(corr[ctc].sum()), 'spot': int(corr[sp].sum()), 'hd': int((FSo[cand] == 2).sum())})
for a, q in enumerate(FQ):
    if q:
        q = np.asarray(q); v = FHo[q]; ok = np.ones(len(q), bool)
        if np.isfinite(p10[a]): ok = v > p10[a] - UNDER
        if ok.any(): foot[a] = v[ok].min()
        okh = ok & corr[q]
        if okh.any(): foot_h[a] = v[okh].min()
log('foot candidates', len(cand), 'corroborated', int(corr[cand].sum()), 'nodes with hard foot', int(np.isfinite(foot_h).sum()), 'with any foot', int(np.isfinite(foot).sum()))
log('node p10/foot', len(rn), 'with p10', int(np.isfinite(p10).sum()), 'with foot', int(np.isfinite(foot).sum()), round(time.time() - t0), 's')
# 물 덩이 (한강 아닌 마디, 8-이웃)
R = np.zeros(WG.shape, bool); R[jw[rn], iw[rn]] = True
lab, ncomp = ndimage.label(R, np.ones((3, 3), bool)); comp = lab[jw[rn], iw[rn]]; del R
# 이름 있는 중심선 역
RV = rivers(); names = [n for n in RV if n != '한강']
st_xy, st_part, st_s = [], [], []; parts = []
for nm in names:
    for pi_, ln in enumerate(RV[nm]):
        ss = np.arange(0, ln.length + 0.01, 5.0); xy = np.array([ln.interpolate(s).coords[0] for s in ss])
        k0 = sum(len(a) for a in st_s); parts.append(dict(name=nm, part=pi_, i0=k0, n=len(ss)))
        st_xy.append(xy); st_part.append(np.full(len(ss), len(parts) - 1)); st_s.append(ss)
st_xy = np.vstack(st_xy); st_part = np.concatenate(st_part); st_s = np.concatenate(st_s); NS = len(st_xy)
TS = cKDTree(st_xy)
# 배정은 같은 물 덩이끼리만: 역의 '제 물 덩이' = 역 20 m 안 물 마디의 가장 흔한 덩이. 마디는 120 m 안 가까운 역 8 개 중 같은 덩이인 첫 역 (능선 너머·다른 물길 역 배정 막기)
comp_all = comp
TN0 = cKDTree(np.c_[nx_, nz_]); home = np.full(len(st_xy), -1, np.int64)
for k, q in enumerate(TN0.query_ball_point(st_xy, 20.0)):
    if q: v, c_ = np.unique(comp_all[q], return_counts=True); home[k] = v[np.argmax(c_)]
d8, k8 = TS.query(np.c_[nx_, nz_], k=8, distance_upper_bound=ASSIGN_D)
asg = np.full(len(rn), -1)
for c in range(8):
    kk = k8[:, c]; ok = np.isfinite(d8[:, c]) & (asg < 0)
    kk_ = np.where(ok, kk, 0); ok &= home[kk_] == comp_all
    asg[ok] = kk[ok]
log('assignment: nodes rejected by component check', int(((np.isfinite(d8[:, 0])) & (asg < 0)).sum()))
log('nodes assigned to centreline stations', int((asg >= 0).sum()), 'of', len(rn))
# 남은 마디 (중심선 120 m 밖) = 덩이별 따로: 배정 마디에 닿으면 그 역으로 흘러드는 지류 사슬, 안 닿으면 외톨이 (호수 / 골짜기)
IDX = np.full(WG.shape, -1, np.int32); IDX[jw[rn], iw[rn]] = np.arange(len(rn))
FR = np.zeros(WG.shape, bool); fr_ = asg < 0; FR[jw[rn[fr_]], iw[rn[fr_]]] = True
flab, _ = ndimage.label(FR, np.ones((3, 3), bool)); comp = np.zeros(len(rn), np.int64); comp[fr_] = flab[jw[rn[fr_]], iw[rn[fr_]]]; del FR, flab
touch = np.full(len(rn), -1)                     # 남은 마디 → 닿는 배정 마디의 역
fi = np.nonzero(fr_)[0]
for dj in (-1, 0, 1):
    for di in (-1, 0, 1):
        if dj == 0 and di == 0: continue
        jj = np.clip(jw[rn[fi]] + dj, 0, WG.shape[0] - 1); ii = np.clip(iw[rn[fi]] + di, 0, WG.shape[1] - 1)
        nb = IDX[jj, ii]; ok = nb >= 0
        hit = np.zeros(len(fi), bool); hit[ok] = asg[nb[ok]] >= 0
        touch[fi[hit]] = asg[nb[hit]]
del IDX
# 골짜기 조각·호수 (역이 없는 덩이)
free = asg < 0
lake_nodes = {}; valley = []
inlake = np.zeros(len(rn), bool); inlake[free] = shapely.contains_xy(E5, nx_[free], nz_[free])
VB_node = np.full(len(rn), -1)                     # 골짜기 띠 역 번호 (NS 뒤에 붙임)
vb_list = []                                       # (comp, bin)
vb_edges = []; vb_first_l = []                       # 골짜기 역 간선 (하류, 상류), 지류 덩이 → 첫 역 (본류에 닿는 곳)
NB = NS
vb_join = {}                                      # 지류 덩이 → (닿는 역)
order_c = np.argsort(comp[free]); fidx = np.nonzero(free)[0][order_c]; cs = comp[fidx]; brk_c = np.r_[0, np.nonzero(np.diff(cs))[0] + 1, len(cs)]
for a0, b0 in zip(brk_c[:-1], brk_c[1:]):
    c = int(cs[a0]); idx = fidx[a0:b0]
    tj = touch[idx]; joined = (tj >= 0).any()
    if not joined and inlake[idx].mean() >= 0.5: lake_nodes[c] = idx; continue
    t_ = np.fmin(foot[idx], p10[idx]) - 0.5
    if not np.isfinite(t_).any() and not joined: continue
    # 측지 거리 (8-이웃 격자 그래프) from 둑이 낮은 끝 (목표 최저 마디)
    jj, ii = jw[rn[idx]], iw[rn[idx]]; j0, i0 = jj.min(), ii.min()
    loc = np.full((jj.max() - j0 + 1, ii.max() - i0 + 1), -1); loc[jj - j0, ii - i0] = np.arange(len(idx))
    rows, cols, wts = [], [], []
    for dj, di, w in ((0, 1, 5.0), (1, 0, 5.0), (1, 1, 7.071), (1, -1, 7.071)):
        H_, W_ = loc.shape
        a = loc[0:H_ - dj, max(0, -di):W_ - max(0, di)]; b = loc[dj:H_, max(0, di):W_ - max(0, -di)]
        m2 = (a >= 0) & (b >= 0); rows.append(a[m2]); cols.append(b[m2]); wts.append(np.full(m2.sum(), w))
    rows = np.concatenate(rows); cols = np.concatenate(cols); wts = np.concatenate(wts)
    Gr = sparse.coo_matrix((wts, (rows, cols)), shape=(len(idx), len(idx))).tocsr()
    inflow = np.zeros(0, int)
    if joined:
        con = np.nonzero(tj >= 0)[0]; tmin = np.nanmin(t_) if np.isfinite(t_).any() else np.nan
        tc = t_[con]
        low = ~np.isfinite(tc) | ~np.isfinite(tmin) | (tc <= tmin + 3.0)          # 덩이의 낮은 끝에 있는 닿는 곳 = 나가는 곳 (하류)
        src = con[low]; inflow = con[~low]                                         # 높은 곳에서 닿는 곳 = 본류가 흘러드는 곳
        if not len(src): src = np.array([int(np.nanargmin(t_))])
    else: src = np.array([int(np.nanargmin(t_))])
    # 가상 출발점 (모든 하류 끝에 0 으로 이음)
    n_ = len(idx); Gv = sparse.coo_matrix((np.r_[wts, np.full(len(src), 1e-6)], (np.r_[rows, np.full(len(src), n_)], np.r_[cols, src])), shape=(n_ + 1, n_ + 1)).tocsr()
    dist = dijkstra(Gv, directed=False, indices=n_)[:n_]
    dist = np.where(np.isfinite(dist), dist, 0)
    bins = (dist // 5).astype(int)
    # 같은 띠 안에서도 이어진 덩이끼리만 한 역 (가지마다 따로) → 역 사이 간선 = 띠가 한 단계 오르는 이웃 (나무 꼴)
    same = bins[rows] == bins[cols]
    from scipy.sparse.csgraph import connected_components
    Gs = sparse.coo_matrix((np.ones(same.sum()), (rows[same], cols[same])), shape=(len(idx), len(idx)))
    _, lb = connected_components(Gs, directed=False)
    sid = NB + lb; nst = lb.max() + 1
    VB_node[idx] = sid
    for q in range(nst): vb_list.append((int(c), int(bins[lb == q].min())))
    up_ = bins[cols] > bins[rows]; dn_ = bins[cols] < bins[rows]
    pr = np.unique(np.r_[np.c_[sid[rows[up_]], sid[cols[up_]]], np.c_[sid[cols[dn_]], sid[rows[dn_]]]], axis=0) if (up_.any() or dn_.any()) else np.zeros((0, 2), int)
    vb_edges.extend([(int(a_), int(b_)) for a_, b_ in pr if a_ != b_])
    if joined:
        for q in src:
            if tj[q] >= 0: vb_first_l.append((int(tj[q]), int(sid[q])))                # 받는 역 ≤ 덩이 첫 역
        for q in inflow: vb_first_l.append((int(sid[q]), int(tj[q])))                 # 덩이 역 ≤ 흘러드는 본류 역
    NB += int(nst)
NB = int(NB); nV = NB - NS
log('tributary contacts', len(set(vb_first_l)), 'valley pieces', len(set(c for c, b in vb_list)), 'bins', nV, 'lakes', len(lake_nodes), round(time.time() - t0), 's')
# 역 속성
NT = NB
st_node = np.where(asg >= 0, asg, VB_node)
SU = np.full(NT, np.inf); R2CAP = np.zeros(NT, bool)
U = np.full(NT, np.inf); T = np.full(NT, np.nan); LO = np.full(NT, -np.inf); P10s = np.full(NT, np.nan); FOOTs = np.full(NT, np.nan); NN = np.zeros(NT, int); OUTL = np.zeros(NT, int)
order = np.argsort(st_node); sn = st_node[order]; brk = np.r_[0, np.nonzero(np.diff(sn))[0] + 1, len(sn)]
for a, b in zip(brk[:-1], brk[1:]):
    s_ = sn[a]
    if s_ < 0: continue
    ids = order[a:b]; NN[s_] = len(ids)
    fs_ = foot[ids] - 0.2; fs_ = fs_[np.isfinite(fs_)]
    if len(fs_): SU[s_] = float(fs_.min())                                    # 소프트 상한: 맞춰 보지 못한 발치 포함 최저
    f = foot_h[ids] - 0.2; f = f[np.isfinite(f)]
    pv = p10[ids]; pv = pv[np.isfinite(pv)]
    if len(pv): P10s[s_] = float(np.median(pv))
    if len(f):
        cut = np.percentile(f, 10) - 1.0 if len(f) >= 5 else -np.inf
        if np.isfinite(P10s[s_]): cut = max(cut, P10s[s_] - 10.0)          # 둑 p10 보다 10 m 넘게 낮은 발치 = 이상치 (배수구·계단·자료 오류)
        g = f[f >= cut]; OUTL[s_] = int(len(f) - len(g))
        if len(g): U[s_] = float(np.percentile(g, 5) if len(g) >= 10 else g.min()); FOOTs[s_] = U[s_] + 0.2
    tt = np.fmin(FOOTs[s_], P10s[s_])
    if np.isfinite(tt): T[s_] = tt - 0.5
# 등고선이 물길을 건너는 곳: 가장 가까운 물 마디 (15 m 안) 의 역 상한 ≤ 값 − 0.2
XCAP = np.zeros(NT, bool)
if crossings and not os.environ.get('RIVER_NO_XCAP'):
    TN = cKDTree(np.c_[nx_, nz_]); cr = np.array(crossings); dq, kq = TN.query(cr[:, :2], distance_upper_bound=15.0)
    for (cx_, cz_, cv_), d__, k__ in zip(cr, dq, kq):
        if not np.isfinite(d__): continue
        s_ = st_node[k__]
        if s_ >= 0 and cv_ - 0.2 < U[s_]: U[s_] = cv_ - 0.2; XCAP[s_] = True
    if np.isfinite(U).any(): FOOTs = np.where(XCAP & ~np.isfinite(FOOTs), U + 0.2, FOOTs)
log('stations capped by contour crossings', int(XCAP.sum()))
# 벽 구간: F004 옹벽 꼭짓점 25 m 안 3 개 이상, 또는 발치가 둑 p10 보다 2.5 m 넘게 낮음
wv = []
for k_w, gg_, a_ in c5k('N3L_F0040000'):
    for P in gg_:
        if len(P) >= 2:
            for q0, q1 in zip(P[:-1], P[1:]):
                nq = max(1, int(np.linalg.norm(q1 - q0) / 2.5)); wv.append(q0[None] + (q1 - q0)[None] * (np.arange(nq) / nq)[:, None])
WT = cKDTree(np.concatenate(wv))
st_all_xy = np.zeros((NT, 2)); st_all_xy[:NS] = st_xy
for s_ in range(NS, NT):
    ids = np.nonzero(VB_node == s_)[0]; st_all_xy[s_] = [nx_[ids].mean(), nz_[ids].mean()]
walled = (np.array([len(q) for q in WT.query_ball_point(st_all_xy, 25.0)]) >= 3) | (FOOTs < P10s - 2.5)
# 벽 구간에서 맞춘 발치가 없으면: 벽 사이 r2 땅 (수로 바닥) − 0.2 를 하드 상한으로 (inferred, 오케스트레이터 2026-12-14)
BASE = os.environ.get('RIVER_BASE', os.path.join(ROOT, 'data/seoul/ground/stage/base-latest'))
# r2 '산책로': 물 마디 둘레 5 m (8-이웃) 의 물 아닌 r2 땅 최저 — 물 아래 r2 땅(깎인 바닥)은 쓰지 않음
BG = mosaic(BASE, G); BGd = np.where(WG, np.inf, np.nan_to_num(BG, nan=np.inf)); del BG
r2w = np.full(len(rn), np.inf); jj0, ii0 = jw[rn], iw[rn]
for dj in (-1, 0, 1):
    for di in (-1, 0, 1):
        if dj == 0 and di == 0: continue
        r2w = np.minimum(r2w, BGd[np.clip(jj0 + dj, 0, WG.shape[0] - 1), np.clip(ii0 + di, 0, WG.shape[1] - 1)])
del BGd
r2w[~np.isfinite(r2w)] = np.nan
for a, b in zip(brk[:-1], brk[1:]):
    s_ = sn[a]
    if s_ < 0 or not walled[s_] or np.isfinite(FOOTs[s_]) or os.environ.get('RIVER_NO_R2CAP'): continue
    g = r2w[order[a:b]]; g = g[np.isfinite(g)]
    if len(g) >= 2:
        U[s_] = min(U[s_], float(np.percentile(g, 5)) - 0.2); R2CAP[s_] = True
log('walled stations with r2 walkway cap (dry r2 ground within 5 m, inferred)', int(R2CAP.sum()))
LO = np.where(walled & np.isfinite(FOOTs), FOOTs - 2.0, P10s - 2.9)
LO = np.where(np.isfinite(LO), np.minimum(LO, U - 0.3), -np.inf)
# 간선과 고정점
edges = []                     # (하류, 상류): L_하류 ≤ L_상류
pin_lo = np.full(NT, -np.inf); pin_hi = np.full(NT, np.inf); pin_why = {}
# 수위표 (1 년 일값 중앙값)
gl = json.load(open(os.path.join(RWORK, 'hrfco/gauge-levels.json'), encoding='utf8'))['stations']
gb = json.load(open(os.path.join(RWORK, 'hrfco/gauge-bridges.json'), encoding='utf8'))
gauges = []
for nm, c in gb.items():
    if nm not in gl: continue
    TA = cKDTree(st_all_xy); d, k = TA.query(c[0]); ks_ = TA.query_ball_point(c[0], 30.0) or ([k] if d < 150 else [])
    if ks_:
        y = gl[nm] - DATUM
        for k in ks_: pin_lo[k] = pin_hi[k] = y; pin_why[int(k)] = f'gauge {nm}'
        k = ks_[0]
        gauges.append(dict(gauge=nm, station=int(k), pinnedStations=len(ks_), river=parts[st_part[k]]['name'] if k < NS else '(지류 사슬)', gaugeEL=gl[nm], U_EL=round(float(U[k] + DATUM), 2) if np.isfinite(U[k]) else None, aboveFootCap=bool(np.isfinite(U[k]) and y > U[k])))
# 조각 끝 연결
def is_end(k): p = parts[st_part[k]]; return k == p['i0'] or k == p['i0'] + p['n'] - 1
info = []
for pi, p in enumerate(parts):
    e = [p['i0'], p['i0'] + p['n'] - 1]; inf_ = []
    for k in e:
        dh = shapely.distance(HM, Point(st_xy[k])); mid = None; ee = []
        for q in TS.query_ball_point(st_xy[k], 200.0):
            if st_part[q] == pi: continue
            pq = parts[st_part[q]]; sq = st_s[q]; L_ = st_s[pq['i0'] + pq['n'] - 1]; dq = float(np.hypot(*(st_xy[q] - st_xy[k])))
            same = pq['name'] == p['name']
            if 60 < sq < L_ - 60 and dq <= (100.0 if not same else 40.0):             # 넓은 본류: 중심선이 지류 끝에서 100 m 까지 떨어짐
                mid = q if mid is None or dq < np.hypot(*(st_xy[mid] - st_xy[k])) else mid
            elif is_end(q) and dq <= (200.0 if same else 40.0): ee.append(q)          # 같은 이름 조각 끝-끝 (다리·복개로 끊긴 중심선) 200 m 안
        inf_.append(dict(k=k, han=dh < 60, mid=mid, ends=ee))
    info.append(inf_)
down = [None] * len(parts); how = [None] * len(parts)
for pi, (a, b) in enumerate(info):
    ca = a['han'] or a['mid'] is not None; cb = b['han'] or b['mid'] is not None
    if ca and not cb: down[pi], how[pi] = 0, 'link'
    elif cb and not ca: down[pi], how[pi] = 1, 'link'
    elif ca and cb:
        if a['han'] != b['han']: down[pi], how[pi] = (0 if a['han'] else 1), 'link-han'
        else: down[pi], how[pi] = (0 if (T[a['k']] if np.isfinite(T[a['k']]) else 1e9) <= (T[b['k']] if np.isfinite(T[b['k']]) else 1e9) else 1), 'both-linked-lower-end'
for it in range(20):          # 끝-끝 이음: 정해진 조각의 상류 끝에 닿는 끝 = 하류 (그 조각으로 흘러듦)
    ch = 0
    for pi, (a, b) in enumerate(info):
        if down[pi] is not None: continue
        for side, x in ((0, a), (1, b)):
            for q in x['ends']:
                pq = st_part[q]
                if down[pq] is None: continue
                up_end = parts[pq]['i0'] + parts[pq]['n'] - 1 if down[pq] == 0 else parts[pq]['i0']
                if q == up_end: down[pi], how[pi] = side, 'chain'; ch += 1; break
            if down[pi] is not None: break
    if not ch: break
# 방향 검증: 연결로 정한 하류 끝의 목표 수위가 상류 끝보다 10 m 넘게 높으면 연결 판정 오류 후보 → 낮은 끝을 하류로 (목록)
contra = []
def end_T(pi, side):
    p = parts[pi]; ks = np.arange(p['i0'], p['i0'] + p['n']); nq = max(3, len(ks) // 10)
    seg = ks[:nq] if side == 0 else ks[-nq:]; v = T[seg]; v = v[np.isfinite(v)]
    return float(np.median(v)) if len(v) else np.nan
for pi in range(len(parts)):
    if down[pi] is None: continue
    td, tu = end_T(pi, down[pi]), end_T(pi, 1 - down[pi])
    if np.isfinite(td) and np.isfinite(tu) and td > tu + 10.0:
        la, lo_ = ll(*st_xy[info[pi][down[pi]]['k']])
        contra.append(dict(river=f"{parts[pi]['name']}#{parts[pi]['part']}", how=how[pi], downEndTargetEL=round(td + DATUM, 2), upEndTargetEL=round(tu + DATUM, 2), lat=round(float(la), 5), lon=round(float(lo_), 5)))
        down[pi], how[pi] = 1 - down[pi], how[pi] + '-contradicted-by-banks'
iso = [pi for pi in range(len(parts)) if down[pi] is None]
def chain_edges(pi, dn):
    p = parts[pi]; ks = np.arange(p['i0'], p['i0'] + p['n'])
    o = ks if dn == 0 else ks[::-1]                 # 하류 → 상류
    return list(zip(o[:-1], o[1:]))
def lp(nvar_idx, E, extra_eq=None):
    """역 묶음에 대한 L1 LP. 반환 (L, 목적값, 하한 부족량)"""
    idx = np.asarray(nvar_idx); n = len(idx); pos = {int(k): a for a, k in enumerate(idx)}
    Tn = T[idx].copy(); wt = np.where(np.isfinite(Tn), W_T, 0.0)
    if (~np.isfinite(Tn)).any() and np.isfinite(Tn).any():
        f = np.isfinite(Tn); Tn = np.where(f, Tn, np.interp(np.arange(n), np.nonzero(f)[0], Tn[f])); wt = np.where(f, W_T, W_INT)
    Tn = np.where(np.isfinite(Tn), Tn, 0.0)
    lo = LO[idx]; hasl = np.isfinite(lo); nl = int(hasl.sum())
    su = SU[idx]; hasu = np.isfinite(su) & (su < U[idx] - 0.01); nu = int(hasu.sum())
    # 변수 [L(n), ep(n), em(n), s(nl), q(nu)]
    c = np.r_[np.zeros(n), wt, wt, np.full(nl, W_LO), np.full(nu, W_SU)]
    Aeq = sparse.hstack([sparse.eye(n), -sparse.eye(n), sparse.eye(n), sparse.csr_matrix((n, nl + nu))]).tocsr()
    rows = []; cols = []; vals = []; b = []
    r = 0
    for dk, uk in E:
        if dk in pos and uk in pos: rows += [r, r]; cols += [pos[dk], pos[uk]]; vals += [1, -1]; b.append(0.0); r += 1
    li = np.nonzero(hasl)[0]
    for a, q in enumerate(li): rows += [r, r]; cols += [q, 3 * n + a]; vals += [-1, -1]; b.append(-lo[q]); r += 1
    ui = np.nonzero(hasu)[0]
    for a, q in enumerate(ui): rows += [r, r]; cols += [q, 3 * n + nl + a]; vals += [1, -1]; b.append(su[q]); r += 1     # L − q ≤ 소프트 상한
    Aub = sparse.csr_matrix((vals, (rows, cols)), shape=(r, 3 * n + nl + nu)) if r else None
    ub_L = np.minimum(U[idx], pin_hi[idx]); lb_L = pin_lo[idx]
    ub_L = np.maximum(ub_L, lb_L)                                        # 수위표·한강 고정이 발치 상한보다 높으면 고정 우선 (따로 셈)
    bounds = [(lb_L[a] if np.isfinite(lb_L[a]) else None, ub_L[a] if np.isfinite(ub_L[a]) else None) for a in range(n)] + [(0, None)] * (2 * n + nl + nu)
    res = linprog(c, A_ub=Aub, b_ub=np.array(b) if r else None, A_eq=Aeq, b_eq=Tn, bounds=bounds, method='highs')
    if res.status != 0: raise RuntimeError(f'LP {res.status} {res.message}')
    x = res.x; s = np.zeros(n); s[li] = x[3 * n:3 * n + nl]
    over_soft[0] = 0; over_soft[0] = int((x[3 * n + nl:] > 0.05).sum()) if nu else 0
    return x[:n], float(res.fun), s
# 한강 끝 = 한강 수위 (하드)
for pi, (a, b) in enumerate(info):
    for x in (a, b):
        if x['han']:
            y = float(han_level(np.array([st_xy[x['k'], 0]]))[0]); pin_lo[x['k']] = pin_hi[x['k']] = y; pin_why.setdefault(int(x['k']), 'han mouth')
# 외톨이 조각: 양방향 비용 비교
for pi in iso:
    p = parts[pi]; ks = np.arange(p['i0'], p['i0'] + p['n'])
    best = None
    for dn in (0, 1):
        try: _, f, _ = lp(ks, chain_edges(pi, dn))
        except RuntimeError: continue
        if best is None or f < best[0]: best = (f, dn)
    down[pi], how[pi] = (best[1] if best else 0), 'isolated-cost'
for pi in range(len(parts)): edges += chain_edges(pi, down[pi])
jn = 0; ee_ = 0; ee_conf = 0
for pi, (a, b) in enumerate(info):
    x = (a, b)[down[pi]]
    if x['mid'] is not None: edges.append((x['mid'], x['k'])); jn += 1             # 본류 역 ≤ 지류 끝
    for q in x['ends']:
        pq = st_part[q]; up_end = parts[pq]['i0'] + parts[pq]['n'] - 1 if down[pq] == 0 else parts[pq]['i0']
        if q == up_end: edges.append((q, x['k'])); ee_ += 1     # 받는 조각 상류 끝 ≤ 이 조각 하류 끝 (간선 = (하류, 상류))
        else: ee_conf += 1
# 골짜기 띠 사슬
# 간선 점검: 목표 수위로 2 m 넘게 거꾸로 흐르는 간선 — 골짜기 나무 간선은 뒤집고, 끝-끝·합류·닿는 곳 간선은 빼고 '연결 오류 후보' 로 셈
def uphill(d_, u_): return np.isfinite(T[d_]) and np.isfinite(T[u_]) and T[d_] > T[u_] + 2.0
vb_fixed = [(u_, d_) if uphill(d_, u_) else (d_, u_) for d_, u_ in vb_edges]; flipped = sum(1 for a_, b_ in zip(vb_edges, vb_fixed) if a_ != b_)
edges += vb_fixed
edges += sorted(set(vb_first_l))                                                # 닿는 곳마다 (하류, 상류)
nchain = sum(parts[pi]['n'] - 1 for pi in range(len(parts)))
link_drop = []
keep_e = []
for q, (d_, u_) in enumerate(edges):
    if q >= nchain and (d_, u_) not in set(vb_fixed) and uphill(d_, u_):
        la, lo_ = ll(*st_all_xy[d_]); link_drop.append(dict(down=int(d_), up=int(u_), lat=round(float(la), 5), lon=round(float(lo_), 5), downT=round(float(T[d_] + DATUM), 2), upT=round(float(T[u_] + DATUM), 2),
                                                        downRiver=str(parts[st_part[d_]]['name']) if d_ < NS else '(골짜기)', upRiver=str(parts[st_part[u_]]['name']) if u_ < NS else '(골짜기)'))
        continue
    keep_e.append((d_, u_))
edges = keep_e
log('valley tree edges flipped (uphill > 2 m)', flipped, 'link edges dropped (uphill > 2 m, join-error candidates)', len(link_drop))
log('parts', len(parts), 'direction', {h: how.count(h) for h in set(how)}, 'junction edges', jn, 'end-end edges', ee_, 'end-end skipped (both downstream ends)', ee_conf, 'edges', len(edges))
# 관측소 고정점에 묶인 사슬: 위쪽 고정값(관측소)의 최솟값이 소프트 하한보다 낮으면 그 역은 '관측 근거' (하한 안 씀)
gcap = np.where(np.isfinite(pin_hi) & np.array([str(pin_why.get(int(k), '')).startswith('gauge') for k in range(NT)]), pin_hi, np.inf)
Ed = np.array(edges, dtype=np.int64)
for it in range(6000):
    m_ = gcap[Ed[:, 1]] < gcap[Ed[:, 0]] - 1e-9
    if not m_.any(): break
    np.minimum.at(gcap, Ed[m_, 0], gcap[Ed[m_, 1]])
# 고정점 (관측소·한강) 하한을 위로 번짐: 상류 ≥ 하류 고정값. 상한이 그보다 낮으면 고정 쪽이 이김 (따로 셈)
glo = np.where(np.isfinite(pin_lo), pin_lo, -np.inf)
for it in range(6000):
    m_ = glo[Ed[:, 0]] > glo[Ed[:, 1]] + 1e-9
    if not m_.any(): break
    np.maximum.at(glo, Ed[m_, 1], glo[Ed[m_, 0]])
capfix = np.isfinite(U) & (U < glo)
cap_over = dict(stations=int(capfix.sum()), r2=int((capfix & R2CAP).sum()), maxM=round(float(np.max((glo - U)[capfix])) if capfix.any() else 0.0, 2))
U = np.where(capfix, glo, U)
log('caps raised to downstream pin floor', cap_over)
GOV = np.isfinite(gcap) & np.isfinite(LO) & (LO > gcap - 0.3)
LO = np.where(GOV, -np.inf, LO)
log('gauge-governed stations (lower bound dropped)', int(GOV.sum()))
# 전역 LP (역 있는 것만 + 간선 닿는 것)
used = np.zeros(NT, bool); used[np.unique(st_node[st_node >= 0])] = True
for d_k, u_k in edges: used[d_k] = used[u_k] = True
vars_ = np.nonzero(used)[0]
L, fobj, short = lp(vars_, edges)
LV = np.full(NT, np.nan); LV[vars_] = L; SH = np.zeros(NT); SH[vars_] = short
rises = [(d, u) for d, u in edges if np.isfinite(LV[d]) and np.isfinite(LV[u]) and LV[d] > LV[u] + 0.01]
log('LP', len(vars_), 'vars', 'objective', round(fobj, 1), 'rises', len(rises), round(time.time() - t0), 's')
# 호수 (평평한 수면 하나): U = 둘레 마디 (발치 − 0.2) p10, T = min(발치 가운데값, 둑 p10 가운데값) − 0.5, 하한 둑 p10 − 2.9
lakes = []; lakeL = {}
for c, idx in lake_nodes.items():
    f = foot[idx]; pv = p10[idx]; ff = np.isfinite(f); fp = np.isfinite(pv)
    if not ff.any() and not fp.any(): continue
    Uq = np.percentile(f[ff] - 0.2, 10) if ff.any() else np.inf
    Tq = np.fmin(np.median(f[ff]) if ff.any() else np.inf, np.median(pv[fp]) if fp.any() else np.inf) - 0.5
    lo = np.median(pv[fp]) - 2.9 if fp.any() else -np.inf
    Lq = min(Tq, Uq); lakeL[c] = Lq
    below = f[ff] < Lq
    la, lo_ = ll(nx_[idx].mean(), nz_[idx].mean())
    lakes.append(dict(comp=c, nodes=len(idx), lat=round(float(la), 5), lon=round(float(lo_), 5), levelEL=round(float(Lq + DATUM), 2), rimFootBelowLevel=int(below.sum()), rimNodesWithFoot=int(ff.sum()),
                      maxDepthBelow=round(float((Lq - f[ff][below]).max()), 2) if below.any() else 0.0, belowLowerSoft=bool(Lq < lo - 0.01)))
# 마디에 굽기
Yn = np.full(len(rn), np.nan); Kn = np.zeros(len(rn), np.int8)
sa = st_node >= 0; Yn[sa] = LV[st_node[sa]]; Kn[sa] = 2
for c, idx in lake_nodes.items():
    if c in lakeL: Yn[idx] = lakeL[c]; Kn[idx] = 3
cap_change = np.isfinite(Yn) & np.isfinite(foot_h) & (Yn > foot_h - 0.2 + 0.01) & (Kn == 2)          # 하드 근거 발치 위 (배정 오류·p5 남은 것)
soft_above = np.isfinite(Yn) & np.isfinite(foot) & (Yn > foot - 0.2 + 0.01) & ~cap_change & (Kn >= 2)   # 소프트 근거 (혼자인 표고점·짧은 등고선 접촉) 만 위
TH_LIST = []
for q in np.nonzero(cap_change)[0][:400]:
    la, lo_ = ll(nx_[q], nz_[q]); TH_LIST.append(dict(lat=round(float(la), 5), lon=round(float(lo_), 5), levelEL=round(float(Yn[q] + DATUM), 2), hardFootEL=round(float(foot_h[q] + DATUM), 2), station=int(st_node[q])))
YG = np.full(WG.shape, np.nan, np.float32); KG = np.zeros(WG.shape, np.int8); GG = np.zeros(WG.shape, np.int8)
gn = sa.copy(); gn[sa] = GOV[st_node[sa]]; GG[jw[rn[gn]], iw[rn[gn]]] = 1
hj, hi_ = jw[han], iw[han]; YG[hj, hi_] = han_level(xw[han]); KG[hj, hi_] = 1
YG[jw[rn], iw[rn]] = Yn; KG[jw[rn], iw[rn]] = np.where(np.isfinite(Yn), Kn, 0)
tiles = {}; narrow_n = [0]; DISK5 = np.hypot(*np.mgrid[-5:6, -5:6]) <= 5
for tx, tz in G.tiles():
    sj, si = G.tile_slice(tx, tz)
    if sj.stop > G.nz or si.stop > G.nx: continue
    if not WG[sj, si].any(): continue
    tiles[f'{tx}_{tz}'] = YG[sj, si].copy(); tiles[f'cls{tx}_{tz}'] = KG[sj, si].copy()
    if GG[sj, si].any(): tiles[f'gov{tx}_{tz}'] = GG[sj, si].copy()                  # 관측소 고정점에 묶인 사슬 마디 (관측 근거)
    # 좁은 물 (폭 < 10 m, river_narrow.py 와 같은 규칙: 1 m 래스터에서 반지름 5 m 원판 열림에 사라지는 물) → 'narrow<tx>_<tz>' bool (terrain-core: 땅 ≤ 수위 − 0.2 한쪽 제약)
    box1 = shapely.box(tx * 1000, tz * 1000, tx * 1000 + 1000, tz * 1000 + 1000)
    G1 = Grid(tx * 1000, tz * 1000, tx * 1000 + 1000, tz * 1000 + 1000, S=1.0)
    M1 = G1.rasterize(W.intersection(box1.buffer(20)))
    nar = M1 & ~ndimage.binary_opening(M1, DISK5)
    nar = ndimage.binary_dilation(ndimage.binary_opening(nar, np.ones((2, 2), bool)), iterations=1)
    NM = nar[::5, ::5][:201, :201] & np.isfinite(tiles[f'{tx}_{tz}']) & (tiles[f'cls{tx}_{tz}'] != 1)
    if NM.any(): tiles[f'narrow{tx}_{tz}'] = NM; narrow_n[0] += int(NM.sum())
meta = dict(src='terrain-river river_levels_lp.py (v4 LP)', builtAt=time.strftime('%Y-%m-%dT%H:%M:%S'),
            rule='역마다 L, 하드 L ≤ 단면 발치 − 0.2 · 흐름 단조 · 수위표 1 년 중앙값 · 한강 끝 = 한강 수위, 소프트 L1 |L − (min(발치, 둑 p10) − 0.5)| + 100 × 하한 부족 (둑 p10 − 2.9 / 벽 발치 − 2.0). 호수 한 수위 (상한 둘레 발치 − 0.2 p10).')
np.savez_compressed(OUT, datum=np.float32(DATUM), step=np.float32(5.0), n=np.int32(201), meta=np.array(json.dumps(meta, ensure_ascii=False)), **tiles)
# 충돌 목록: 하한 부족 역을 조각별 연속 구간으로
conf = []
bad = np.nonzero(SH > 0.05)[0]
if len(bad):
    grp = []; cur = [bad[0]]
    for k in bad[1:]:
        same = (k < NS and cur[-1] < NS and st_part[k] == st_part[cur[-1]] and k - cur[-1] <= 3) or (k >= NS and cur[-1] >= NS and vb_list[k - NS][0] == vb_list[cur[-1] - NS][0])
        if same: cur.append(k)
        else: grp.append(cur); cur = [k]
    grp.append(cur)
    for g in grp:
        k = g[int(np.argmax(SH[g]))]; la, lo_ = ll(*st_all_xy[k])
        nm = f"{parts[st_part[k]]['name']}#{parts[st_part[k]]['part']}" if k < NS else f'(골짜기 덩이 {vb_list[k - NS][0]})'
        near_g = any(np.hypot(*(st_all_xy[k] - st_all_xy[gg['station']])) < 1500 for gg in gauges)
        conf.append(dict(river=nm, stations=len(g), length_m=5 * len(g), lat=round(float(la), 5), lon=round(float(lo_), 5), maxShort=round(float(SH[g].max()), 2),
                         levelEL=round(float(LV[k] + DATUM), 2), lowerSoftEL=round(float(LO[k] + DATUM), 2), capEL=round(float(U[k] + DATUM), 2) if np.isfinite(U[k]) else None,
                         bankP10EL=round(float(P10s[k] + DATUM), 2) if np.isfinite(P10s[k]) else None, footEL=round(float(FOOTs[k] + DATUM), 2) if np.isfinite(FOOTs[k]) else None,
                         walled=bool(walled[k]), nearGauge=near_g, pinned=pin_why.get(int(k))))
conf.sort(key=lambda o: -o['maxShort'] * o['stations'])
profs = {}
for pi, p in enumerate(parts):
    ks = np.arange(p['i0'], p['i0'] + p['n']); v = LV[ks]
    if not np.isfinite(v).any(): continue
    profs[f"{p['name']}#{p['part']}"] = dict(name=p['name'], part=p['part'], stations=int(p['n']), direction=['start', 'end'][down[pi]], how=how[pi],
                                             level_EL=[round(float(np.nanmax(v) + DATUM), 2), round(float(np.nanmin(v) + DATUM), 2)], rises=sum(1 for d, u in rises if st_part[d] == pi and d < NS),
                                             shortStations=int((SH[ks] > 0.05).sum()))
rep = dict(directionContradicted=contra, nodes=dict(han=int(han.sum()), river=int((Kn == 2).sum()), lake=int((Kn == 3).sum()), unassigned=int(np.isnan(Yn).sum())),
           stations=dict(centreline=NS, valleyBins=nV, lpVars=len(vars_), edges=len(edges), objective=round(fobj, 1)),
           directions={h: how.count(h) for h in set(how)}, isolatedCostChosen=len(iso), junctionEdges=jn, endEndEdges=ee_, endEndSkipped=ee_conf,
           rises=len(rises), narrowNodes=narrow_n[0], valleyEdgesFlipped=flipped, linkEdgesDropped=link_drop, capRaisedToPin=cap_over, contourCrossingCapStations=int(XCAP.sum()), gaugeGovernedStations=int(GOV.sum()), gaugeGovernedNodes=int(gn.sum()), r2FloorCapStations=int(R2CAP.sum()), softCapExceededStations=over_soft[0],
           footCorroboration=dict(candidates=int(len(cand)), corroborated=int(corr[cand].sum()), nodesHard=int(np.isfinite(foot_h).sum()), nodesAny=int(np.isfinite(foot).sum())), nodeCapWouldChange=int(cap_change.sum()), tooHighHard=int(cap_change.sum()), tooHighSoftOnly=int(soft_above.sum()), tooHighHardList=TH_LIST, footOutlierNodes=int(OUTL.sum()), gauges=gauges, gaugeAboveFootCap=sum(g['aboveFootCap'] for g in gauges),
           conflicts=dict(groups=len(conf), stations=int((SH > 0.05).sum()), list=conf[:300]),
           lakes=dict(n=len(lakes), withRimBelow=sum(1 for q in lakes if q['rimFootBelowLevel']), rimPointsBelow=sum(q['rimFootBelowLevel'] for q in lakes),
                      maxDepthBelow=max([q['maxDepthBelow'] for q in lakes] or [0]), belowLowerSoft=sum(q['belowLowerSoft'] for q in lakes), list=sorted(lakes, key=lambda q: -q['maxDepthBelow'])[:200]),
           rivers=profs)
json.dump(rep, open(REP, 'w', encoding='utf8'), ensure_ascii=False, indent=1)
np.savez_compressed(REP.replace('.json', '-stations.npz'), LV=LV, U=U, LO=LO, T=T, P10=P10s, FOOT=FOOTs, SH=SH, NN=NN, xy=st_all_xy, part=np.r_[st_part, np.full(NT - NS, -1)], s=np.r_[st_s, np.zeros(NT - NS)],
                    edges=np.array(edges, dtype=np.int64), down=np.array([d if d is not None else -1 for d in down]), names=np.array([f"{p['name']}#{p['part']}" for p in parts]), vb=np.array(vb_list, dtype=np.int64).reshape(-1, 2), pinlo=pin_lo)
log('done', json.dumps({k: v for k, v in rep.items() if k not in ('gauges', 'conflicts', 'lakes', 'rivers')}, ensure_ascii=False), 'conflict groups', len(conf), 'lakes', rep['lakes']['n'], 'rim-below lakes', rep['lakes']['withRimBelow'], round(time.time() - t0), 's')

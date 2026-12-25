# 서울 물 수위 (terrain-river, 2026-12-14) — 구조물 세션 waterlevel.py 를 이어받아 다시 만든다.
#  물 면 = NGII 1:5,000 하천 수면(E0032111, 고리 방향으로 읽음) ∪ 호수·저수지(E0052114) ∪ (실폭하천 E001 ∩ 환경부 토지피복 711·712: E003 이 없는 하천 토막)
#  한강: 관리 수위 (한강홍수통제소 값, 잠실수중보 위·아래) — river_corridor.han_level.
#  지천 (이름 있는 E002 중심선마다):
#    둑 증거 = 물가 밖 0–25 m 의 NGII 표고점·등고선 꼭짓점 높이 (그 자리 땅 ≥ 수면). 물가선에 닿은 등고선 꼭짓점(≤ 4 m) 은 "수면 ≈ 그 값" 의 강한 증거.
#    역 (5 m 간격) 마다 둘레 ±60 m 둑 증거의 10 번째 백분위 − 0.5 (물가 꼭짓점은 값 − 0.2) → 21 역 이동 중앙값 → 하류로만 낮아지게 (상류에서 누적 최솟값)
#    하류 끝 = 다른 강(받는 강) 물에 가까운 끝. 받는 강 수위보다 낮지 않게. 증거 없는 역은 선형 보간.
#  호수·연못 (중심선 80 m 안에 없는 물 조각): 물가 밖 3–30 m NGII 점의 20 번째 백분위 − 0.5 (승인된 호수 규칙과 같음).
#  → data/seoul/ground/river/water_level.npz ('<tx>_<tz>' 201×201 float32, y = 고도 − 29.24, 물 밖 NaN) + water_level_report.json + levels-profile.json
#  python -I -X utf8 scripts/seoul/terrain/river_levels.py build
import sys, os, json, math, time, pickle
import numpy as np
from scipy import ndimage
from scipy.spatial import cKDTree
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from river_common import *
import shapely
from shapely.geometry import LineString, Point
from shapely.ops import unary_union, linemerge
from river_corridor import han_level, han_water

OUT = os.path.join(RWORK, os.environ.get('RIVER_LEVEL_OUT', 'water_level.npz'))
NEAR_D = 40.0          # 둑 증거: 물가 밖 0–40 m (2026-12-14 v2 규칙)
FOOT_DEPTH = 2.0       # 발치 아래 물 깊이 한계 (산책로·벽 발치는 수면 위 0.2–2 m)
FOOT_D = 5.0           # 벽 발치·산책로: 물가 밖 0–5 m 안 가장 낮은 자료
BAND_LO, BAND_HI = 1.0, 0.2   # 수위 목표: 그 자리 둑 p10 − 1.0 ~ − 0.2
BAND_FLOOR = 3.0              # 하류 단조를 지키려면 p10 − 3.0 까지 내려갈 수 있음 (그보다 낮으면 띠를 따름 = 역류)
MOUTH = 300.0          # 한강 합류 300 m 안만 한강 수위로 내려 이음 (inferred)


def water_polys():
    cp = os.path.join(RWORK, 'water_polys.pkl')
    if os.path.exists(cp): return pickle.load(open(cp, 'rb'))
    g = han_water()
    E3 = g['E3']
    E5 = unary_union([p for k, gg, a in c5k('N3A_E0052114') for p in [poly_from_rings(gg)] if p is not None])
    extra = g['E1'].intersection(g['R']).difference(E3.buffer(2))
    extra = unary_union([p for p in shapely.get_parts(extra) if p.area > 200])
    W = unary_union([E3, E5, extra]).buffer(0.01).buffer(-0.01)
    out = dict(W=W, E3=E3, E5=E5, extra=extra, HANP=g['HANP'])
    pickle.dump(out, open(cp, 'wb'))
    log('water km2 total', round(W.area / 1e6, 2), 'E003', round(E3.area / 1e6, 2), 'E005 lakes', round(E5.area / 1e6, 2), 'E001∩ME extra', round(extra.area / 1e6, 2))
    return out


def rivers():
    """이름 있는 중심선 → {이름: [LineString…]} (긴 것부터)"""
    by = {}
    for k, gg, a in c5k('N3L_E0020000'):
        nm = (a.get('NAME', '') or '').strip()
        if not nm: continue
        for P in gg:
            if len(P) >= 2: by.setdefault(nm, []).append(LineString(P))
    out = {}
    for nm, ls in by.items():
        u_ = unary_union(ls)
        m = linemerge(u_) if u_.geom_type == 'MultiLineString' else u_
        parts = sorted([q for q in shapely.get_parts(m) if q.length >= 20], key=lambda q: -q.length)
        if parts: out[nm] = parts
    return out


def build():
    t0 = time.time()
    wp = water_polys(); W = wp['W']; shapely.prepare(W)
    RV = rivers()
    Np = np.load(os.path.join(ROOT, 'data/seoul/ground/work/ngii_pts.npz'))
    PX, PZ, PH, PK = Np['x'].astype(float), Np['z'].astype(float), Np['h'].astype(float) - DATUM, Np['kind']
    # 물가 밖 0–25 m 점 (물 안 점은 제외): 4 km 블록마다 5 m 래스터 + 거리 변환 (거리 = 마디 거리 − 2.5 m 반 칸)
    bx = W.bounds; near = []
    for z0 in range(math.floor(bx[1] / 4000) * 4000, math.ceil(bx[3] / 4000) * 4000, 4000):
        for x0 in range(math.floor(bx[0] / 4000) * 4000, math.ceil(bx[2] / 4000) * 4000, 4000):
            m = (PX >= x0) & (PX < x0 + 4000) & (PZ >= z0) & (PZ < z0 + 4000)
            if not m.any(): continue
            G = Grid(x0 - 100, z0 - 100, x0 + 4100, z0 + 4100)
            box = shapely.box(G.x0, G.z0, G.x1, G.z1)
            if not W.intersects(box): continue
            M = G.rasterize(W.intersection(box))
            if not M.any(): continue
            D = ndimage.distance_transform_edt(~M) * G.S
            ii = np.nonzero(m)[0]
            jj_, i_ = G.ij(PX[ii], PZ[ii])
            d = np.maximum(G.sample(D, PX[ii], PZ[ii]) - 2.5, 0)
            inw = M[jj_, i_]
            c = ~inw & (d <= NEAR_D)
            near.append(np.c_[ii[c], d[c]])
    near = np.concatenate(near); bi = near[:, 0].astype(int); bd = near[:, 1]
    BX, BZ, BH, BK = PX[bi], PZ[bi], PH[bi], PK[bi]
    edge = (BK == 0) & (bd <= 4.0)
    log('bank evidence points', len(bi), 'edge contour vertices', int(edge.sum()))
    # 역 (station)
    st_xy, st_riv, st_s, st_part = [], [], [], []
    names = [n for n in RV if n != '한강']
    for r, nm in enumerate(names):
        for pi_, ln in enumerate(RV[nm]):
            ss = np.arange(0, ln.length + 0.01, 5.0)
            xy = np.array([ln.interpolate(s).coords[0] for s in ss])
            st_xy.append(xy); st_riv.append(np.full(len(ss), r)); st_s.append(ss); st_part.append(np.full(len(ss), pi_))
    st_xy = np.vstack(st_xy); st_riv = np.concatenate(st_riv); st_s = np.concatenate(st_s); st_part = np.concatenate(st_part)
    # 물에 닿는 역만 (40 m 안 물)
    onw = shapely.dwithin(W, shapely.points(st_xy[:, 0], st_xy[:, 1]), 40)
    T = cKDTree(st_xy)
    # 둑 점 → 가장 가까운 역 (60 m 안)
    dd, k = T.query(np.c_[BX, BZ], distance_upper_bound=60)
    okb = np.isfinite(dd)
    u_pt = np.where(edge, BH - 0.2, BH - 0.5)
    prof = {}; lev = np.full(len(st_xy), np.nan)
    # F004 옹벽 꼭짓점 (2.5 m 간격)
    wv = []
    for k_, gg_, a_ in c5k('N3L_F0040000'):
        for P in gg_:
            if len(P) >= 2:
                for q0, q1 in zip(P[:-1], P[1:]):
                    nq = max(1, int(np.linalg.norm(q1 - q0) / 2.5)); wv.append(q0[None] + (q1 - q0)[None] * (np.arange(nq) / nq)[:, None])
    WT = cKDTree(np.concatenate(wv)) if wv else None
    V1 = np.load(os.environ.get('RIVER_V1', os.path.join(ROOT, 'backup/terrain-river-20261214-1500/water_level-1102.npz')))
    # HRFCO 지천 수위표 (실시간 한 시점, 로그인 없음) = 그 다리 자리 수위 (자료 매듭). realtime-*.json + gauge-bridges.json
    GAU = []
    try:
        rt_ = json.load(open(os.path.join(RWORK, 'hrfco/gauge-levels.json'), encoding='utf8'))['stations']   # 1 년 일값 중앙값 (inferred: 원시 T/M)
        gb_ = json.load(open(os.path.join(RWORK, 'hrfco/gauge-bridges.json'), encoding='utf8'))
        GAU = [(nm, c[0][0], c[0][1], rt_[nm] - DATUM) for nm, c in gb_.items() if nm in rt_]
    except Exception: pass
    gauge_used = []
    GT = cKDTree(np.array([[g[1], g[2]] for g in GAU])) if GAU else None
    V1c = {}
    def v1_at(xy):
        out = np.full(len(xy), np.nan)
        for q, (x_, z_) in enumerate(xy):
            tx_, tz_ = int(math.floor(x_ / 1000)), int(math.floor(z_ / 1000)); kk = f'{tx_}_{tz_}'
            if kk not in V1.files: continue
            A_ = V1c.setdefault(kk, V1[kk]); jj = int(round((z_ - tz_ * 1000) / 5)); ii_ = int(round((x_ - tx_ * 1000) / 5))
            blk = A_[max(0, jj - 3):jj + 4, max(0, ii_ - 3):ii_ + 4]
            if np.isfinite(blk).any(): out[q] = float(np.nanmin(blk))
        return out
    han_xy = None
    HM = wp['W'].intersection(wp['HANP'].buffer(40))
    shapely.prepare(HM)
    for r, nm in enumerate(names):
        for pi_ in range(len(RV[nm])):
            sel = np.nonzero((st_riv == r) & (st_part == pi_))[0]
            if len(sel) < 4: continue
            s = st_s[sel]
            # 역마다 둘레 ±60 m 증거
            pts_k = np.nonzero(okb & np.isin(k, sel))[0]
            u = np.full(len(sel), np.nan); ne = np.zeros(len(sel), int); foot = np.full(len(sel), np.nan); relief = np.zeros(len(sel))
            if len(pts_k):
                pos = np.searchsorted(sel, k[pts_k])                     # sel 은 연속 번호
                order = np.argsort(pos); pos = pos[order]; vals = u_pt[pts_k][order]; isedge = edge[pts_k][order]
                hv = BH[pts_k][order]; dv = bd[pts_k][order]
                for a in range(len(sel)):
                    lo = np.searchsorted(pos, a - 12); hi = np.searchsorted(pos, a + 13)
                    if hi - lo == 0: continue
                    v = vals[lo:hi]; e = isedge[lo:hi]
                    u[a] = min(np.percentile(v, 10), v[e].min() if e.any() else np.inf); ne[a] = hi - lo
                    h_ = hv[lo:hi]; relief[a] = np.percentile(h_, 90) - np.percentile(h_, 10)
                    f_ = h_[dv[lo:hi] <= FOOT_D]
                    if len(f_): foot[a] = f_.min()
            # 벽 하천: F004 옹벽이 역 25 m 안에 이어짐, 또는 40 m 안 둑 기복 > 2.5 m → 둑 표본 = 벽 발치(물가 0–5 m 안 가장 낮은 자료)
            wn = np.array([len(q) for q in WT.query_ball_point(st_xy[sel], 25.0)]) if WT is not None else np.zeros(len(sel), int)
            walled = (wn >= 3) | (relief > 2.5)
            ok = np.isfinite(u)
            if ok.sum() < 2: continue
            uu = np.interp(s, s[ok], u[ok])
            sm = ndimage.median_filter(uu, 21, mode='nearest')
            # 하류 끝: 받는 물(한강 본류 또는 다른 강) 에 가까운 끝. 모르면 낮은 끝
            P0, P1 = st_xy[sel[0]], st_xy[sel[-1]]
            dh0 = shapely.distance(HM, Point(P0)); dh1 = shapely.distance(HM, Point(P1))
            # 하류 끝 = 둑 증거가 낮은 끝 (양 끝 10 % 가운데값이 2 m 넘게 차이 날 때). 비슷하면 한강 본류에 가까운 끝 (v2: 한강에 안 닿는 지천은 한강 거리로 정하면 거꾸로 잡힘)
            nq = max(3, len(sm) // 10); e0, e1 = float(np.median(sm[:nq])), float(np.median(sm[-nq:]))
            if abs(e0 - e1) > 2.0: down_end = 0 if e0 < e1 else 1
            else: down_end = 0 if (dh0 < dh1 - 50) else (1 if dh1 < dh0 - 50 else (0 if e0 < e1 else 1))
            # v2 (2026-12-14): 수위 = 그 자리 둑 증거 띠 [p10 − 1.0, p10 − 0.2] 안. 하류 단조는 띠 안에서만 (띠가 막으면 띠를 따름 = 역류로 셈)
            #  옛 규칙(상류 누적 최솟값 + 매듭)은 한 역의 낮은 증거·잘못 잡힌 하류 끝이 줄기 전체로 퍼져 산골 계곡 수위가 20–130 m 낮아졌다 (terrain-core 보고)
            raw = ndimage.median_filter(uu, 21, mode='nearest') + 0.5                       # 둑 p10 (가장자리 등고선은 값 그대로)
            fs = np.where(np.isfinite(foot), foot, np.nan)
            if np.isfinite(fs).any():
                fs = np.interp(s, s[np.isfinite(fs)], fs[np.isfinite(fs)]) if np.isfinite(fs).sum() >= 2 else np.where(np.isfinite(fs), fs, np.nanmin(fs))
                fs = ndimage.minimum_filter(fs, 5, mode='nearest')
            hasfoot = np.isfinite(foot) | (ndimage.binary_dilation(np.isfinite(foot), iterations=12))
            v1s = v1_at(st_xy[sel])
            raw_w = np.where(hasfoot & np.isfinite(fs), np.minimum(raw, fs), np.where(np.isfinite(v1s), np.minimum(raw, v1s + 0.5), raw))
            inferred_w = int((walled & ~(hasfoot & np.isfinite(fs))).sum())
            raw = np.where(walled, raw_w, raw)
            lo_b = raw - BAND_FLOOR; hi_b = raw - BAND_HI; c_b = raw - 0.5
            o = np.arange(len(s)) if down_end == 1 else np.arange(len(s))[::-1]      # 상류 → 하류 순서
            # 하류 쪽 아래 한계의 최댓값 (그 아래로 가면 하류에서 다시 올라가야 함) → 상류 수위는 그보다 낮아지지 않게: 띠 안에서 되는 한 역류 0
            need = np.maximum.accumulate(lo_b[o][::-1])[::-1]          # o 순서(상류→하류)로 i 이후 lo 의 최댓값
            L = np.empty(len(s)); prev = np.inf; rises = 0; rise_at = []
            for q_, a_ in enumerate(o):
                v = min(c_b[a_], prev)
                v = max(v, min(need[q_], hi_b[a_]))
                if v < lo_b[a_]: v = min(lo_b[a_], prev)                        # 아래 한계는 역류 없이 닿는 만큼만 (둑 증거가 하류로 3 m 넘게 높아지는 곳)
                if v > prev + 0.05:
                    rises += 1; rise_at.append((float(s[a_]), float(st_xy[sel[a_], 0]), float(st_xy[sel[a_], 1]), round(float(prev + DATUM), 2), round(float(v + DATUM), 2), round(float(raw[a_] + DATUM), 2)))
                L[a_] = v; prev = v
            env = raw
            nk = 0
            hl = han_level(st_xy[sel, 0])
            dend = dh1 if down_end == 1 else dh0
            mouth_n = 0
            if dend < 60:
                # 한강 합류 끝 MOUTH m 안: 한강 수위까지 곧게 내려 이음 (띠 밖이어도, inferred)
                dist_end = (s[-1] - s) if down_end == 1 else s
                mm_ = dist_end <= MOUTH
                if mm_.any():
                    istart = (np.nonzero(mm_)[0].min() if down_end == 1 else np.nonzero(mm_)[0].max())
                    v0 = L[istart]; t_ = 1 - dist_end[mm_] / MOUTH
                    L[mm_] = np.minimum(L[mm_], v0 + (hl[mm_] - v0) * np.clip(t_, 0, 1)); mouth_n = int(mm_.sum())
            # 수위표 매듭: 역 80 m 안 수위표 → 그 역 수위 = 관측값. 매듭 사이 차를 선형으로, 바깥은 1 km 에 걸쳐 0 으로. 그 뒤 하류 단조 다시.
            pins = []
            for gnm, gx, gz, gy in GAU:
                dg = np.hypot(st_xy[sel, 0] - gx, st_xy[sel, 1] - gz); ia = int(np.argmin(dg))
                if dg[ia] < 150: pins.append((s[ia], gy - L[ia], gnm, ia, gy))
            if pins:
                pins.sort(); ps_ = np.array([q[0] for q in pins]); pd_ = np.array([q[1] for q in pins])
                dl_ = np.interp(s, ps_, pd_)
                dl_ = np.where(s < ps_[0], pd_[0] * np.clip(1 - (ps_[0] - s) / 1000, 0, 1), dl_)
                dl_ = np.where(s > ps_[-1], pd_[-1] * np.clip(1 - (s - ps_[-1]) / 1000, 0, 1), dl_)
                L = L + dl_
                Lo = L[o]; Lo = np.minimum.accumulate(Lo); L[o] = Lo
                for q in pins: gauge_used.append(dict(gauge=q[2], river=nm, deltaApplied=round(float(q[1]), 2), levelEL=round(float(L[q[3]] + DATUM), 2), gaugeEL=round(float(q[4] + DATUM), 2)))
            L = np.maximum(L, hl)
            # 마지막 역류 다시 셈 (합류 이음·수위표 뒤, 물에 닿는 역만)
            Lo_ = L[o]; wo_ = onw[sel][o]; li_ = np.nonzero(wo_)[0]
            rise_at = []
            for q1, q2 in zip(li_[:-1], li_[1:]):
                if Lo_[q2] > Lo_[q1] + 0.05:
                    a_ = o[q2]; rise_at.append((float(s[a_]), float(st_xy[sel[a_], 0]), float(st_xy[sel[a_], 1]), round(float(Lo_[q1] + DATUM), 2), round(float(Lo_[q2] + DATUM), 2), round(float(raw[a_] + DATUM), 2)))
            rises = len(rise_at)
            lev[sel] = np.where(onw[sel], L, np.nan)
            prof[f'{nm}#{pi_}'] = dict(name=nm, part=pi_, length=round(float(s[-1]), 1), stations=len(sel), evidenceStations=int(ok.sum()), knots=nk, downstreamEnd=['start', 'end'][down_end],
                                       level_EL=[round(float(L[0] + DATUM), 2), round(float(L[-1] + DATUM), 2)], bank_minus_level_med=round(float(np.nanmedian(u[ok] + 0.5 - L[ok])), 2),
                                       ups=round(float(np.max(L - sm)), 2), walledStations=int(walled.sum()), walledNoFootInferred=inferred_w, rises=int(rises), riseAt=[dict(s=r_[0], lat=round(float(ll(r_[1], r_[2])[0]), 5), lon=round(float(ll(r_[1], r_[2])[1]), 5), upEL=r_[3], downEL=r_[4], bankP10EL=r_[5]) for r_ in rise_at[:20]], mouthStations=mouth_n,
                                       levelMinusBank_min=round(float(np.min((L - raw)[ok])), 2) if ok.any() else None)
    good = np.isfinite(lev)
    T2 = cKDTree(st_xy[good]); LV = lev[good]
    log('stations with level', int(good.sum()), 'rivers', len(prof))
    # 호수: 물 조각 중 한강 본류가 아니고 역 80 m 안에 없는 것
    lakes = []
    for p in shapely.get_parts(W):
        if p.area < 50: continue
        if p.intersects(HM) and p.intersection(HM).area > 0.5 * p.area: continue
        c = np.asarray(shapely.segmentize(p.exterior, 20).coords)
        dq, _ = T2.query(c, distance_upper_bound=80)
        if np.isfinite(dq).mean() > 0.2: continue
        lakes.append(p)
    LT = shapely.STRtree(lakes) if lakes else None
    lake_lv = np.full(len(lakes), np.nan)
    if lakes:
        pt = cKDTree(np.c_[PX, PZ])
        for i_, p in enumerate(lakes):
            ring = p.buffer(30).difference(p.buffer(3))
            b = ring.bounds; cand = pt.query_ball_point([(b[0] + b[2]) / 2, (b[1] + b[3]) / 2], math.hypot(b[2] - b[0], b[3] - b[1]) / 2 + 5)
            if not cand: continue
            cand = np.asarray(cand); inr = shapely.contains_xy(ring, PX[cand], PZ[cand])
            if inr.sum() >= 3: lake_lv[i_] = np.percentile(PH[cand][inr], 20) - 0.5
    log('lakes', len(lakes), 'with level', int(np.isfinite(lake_lv).sum()))
    # 복개 구간 (OSM waterway + tunnel=culvert/yes/covered/building_passage 또는 covered=yes) — 그 위는 물 면이 아니라 거리 땅 (2026-12-14 오케스트레이터)
    osm = json.load(open(os.path.join(RWORK, 'osm-river.json'), encoding='utf8'))
    COV = []
    for l in osm['lines']:
        t = l['tags']
        if 'waterway' in t and (t.get('tunnel') in ('culvert', 'yes', 'covered', 'building_passage') or t.get('covered') == 'yes') and len(l['pts']) >= 2:
            COV.append((LineString(l['pts']), t))
    OPEN = unary_union([shapely.Polygon(a['rings'][0]).buffer(0) for a in osm['areas'] if a['rings'] and len(a['rings'][0]) >= 3 and (a['tags'].get('natural') == 'water' or 'water' in a['tags'])])
    shapely.prepare(OPEN)
    COVu = unary_union([g for g, t in COV]).buffer(8.0) if COV else None
    MANUAL = [('동작대교 동쪽 올림픽대로 길가 띠 (반포천 복개, 항공에 열린 물 없음; 하구 끝 x ≤ −11815 은 둠)', shapely.box(-11812, -80, -11480, 340))]
    cov_nodes = {}
    PT_all = cKDTree(np.c_[PX, PZ]); band_fix = [0, 0.0]
    Hd = np.load(os.path.join(ROOT, 'data/seoul/ground/work/hdmap_pts.npz')); hm_ = Hd['sk'] != 1
    FX = np.r_[PX, Hd['x'][hm_].astype(float)]; FZ = np.r_[PZ, Hd['z'][hm_].astype(float)]; FH = np.r_[PH, Hd['h'][hm_].astype(float) - DATUM - 0.10]; del Hd
    PT_foot = cKDTree(np.c_[FX, FZ]); foot_fix = [0, 0.0, 0]
    # 타일 격자에 굽기
    tiles = {}
    xb = W.bounds
    rep = dict(han=0, river=0, lake=0, unassigned=0)
    for tz in range(math.floor(xb[1] / 1000), math.floor(xb[3] / 1000) + 1):
        for tx in range(math.floor(xb[0] / 1000), math.floor(xb[2] / 1000) + 1):
            box = shapely.box(tx * 1000 - 5, tz * 1000 - 5, tx * 1000 + 1005, tz * 1000 + 1005)
            if not W.intersects(box): continue
            G = Grid(tx * 1000, tz * 1000, tx * 1000 + 1000, tz * 1000 + 1000)
            M = G.rasterize(W.intersection(box))
            if not M.any(): continue
            Y = np.full(M.shape, np.nan, np.float32); K = np.zeros(M.shape, np.int8)       # 종류: 1 한강 본류, 2 지천, 3 호수·연못
            X, Z = np.meshgrid(G.xs(), G.zs())
            j, i = np.nonzero(M); x = X[j, i]; z = Z[j, i]
            han = shapely.contains_xy(HM, x, z)
            Y[j[han], i[han]] = han_level(x[han]); K[j[han], i[han]] = 1; rep['han'] += int(han.sum())
            rest = ~han
            if rest.any():
                dq, kq = T2.query(np.c_[x[rest], z[rest]], distance_upper_bound=80)
                okr = np.isfinite(dq)
                yy = np.full(rest.sum(), np.nan)
                yy[okr] = LV[kq[okr]]
                kk_ = np.where(okr, 2, 0).astype(np.int8)
                # 호수
                if LT is not None and (~okr).any():
                    q = np.nonzero(~okr)[0]
                    for a_ in q:
                        hit = LT.query(Point(x[rest][a_], z[rest][a_]), predicate='intersects')
                        if len(hit): yy[a_] = lake_lv[hit[0]]; kk_[a_] = 3 if np.isfinite(lake_lv[hit[0]]) else 0
                jj, iii = j[rest], i[rest]
                Y[jj, iii] = yy; K[jj, iii] = np.where(np.isfinite(yy), kk_, 0)
                rep['river'] += int(okr.sum()); rep['lake'] += int((~okr & np.isfinite(yy)).sum()); rep['unassigned'] += int(np.isnan(yy).sum())
            # v2 띠 (모든 지천·호수 마디): 그 자리 40 m 안 물 밖 둑 자료 p10 기준 [p10 − 1.0, p10 − 0.2] 로 묶음.
            #  호수(3) 는 둘레 p10 퍼짐이 3 m 안이면 평평한 수면 그대로 두고, 넘으면(골짜기 물 조각) 마디마다 묶음.
            nz_ = np.isfinite(Y) & (K != 1)
            if nz_.any():
                jn, in_ = np.nonzero(nz_); xn = X[jn, in_]; zn = Z[jn, in_]
                ids = PT_all.query_ball_point(np.c_[xn, zn], NEAR_D)
                p10 = np.full(len(xn), np.nan)
                for a2, q in enumerate(ids):
                    if not q: continue
                    q = np.asarray(q); qj = np.round((PZ[q] - G.z0) / 5).astype(int); qi = np.round((PX[q] - G.x0) / 5).astype(int)
                    ins = (qj >= 0) & (qj < M.shape[0]) & (qi >= 0) & (qi < M.shape[1]); inw = np.zeros(len(q), bool); inw[ins] = M[qj[ins], qi[ins]]
                    v = PH[q][~inw]
                    if len(v) >= 2: p10[a2] = np.percentile(v, 10)
                P10 = np.full(M.shape, np.nan); P10[jn, in_] = p10
                # 물가 0–5 m 밖 가장 낮은 자료 (벽 발치·산책로·물가 길; NGII + HD 지상 노면) — 마디에서 7.5 m 안 물 밖 점
                idf = PT_foot.query_ball_point(np.c_[xn, zn], FOOT_D + 2.5)
                fo = np.full(len(xn), np.nan)
                for a2, q in enumerate(idf):
                    if not q: continue
                    q = np.asarray(q); qj = np.round((FZ[q] - G.z0) / 5).astype(int); qi = np.round((FX[q] - G.x0) / 5).astype(int)
                    ins = (qj >= 0) & (qj < M.shape[0]) & (qi >= 0) & (qi < M.shape[1]); inw = np.zeros(len(q), bool); inw[ins] = M[qj[ins], qi[ins]]
                    v = FH[q][~inw]
                    if np.isfinite(p10[a2]): v = v[v > p10[a2] - 15.0]        # 지하차도·터널 노면 (둑보다 15 m 넘게 낮음) 빼기
                    if len(v): fo[a2] = v.min()
                FOOT = np.full(M.shape, np.nan); FOOT[jn, in_] = fo
                NG = np.zeros(M.shape, bool)                                   # 수위표 1 km 안: 관측이 둑 띠보다 우선 (아래 한계 없음)
                if GT is not None: NG[jn, in_] = np.isfinite(GT.query(np.c_[xn, zn], distance_upper_bound=1000)[0])
                okp = np.isfinite(P10)
                if okp.any():
                    lab_, nl_ = ndimage.label(nz_, np.ones((3, 3), bool))
                    for c_ in range(1, nl_ + 1):
                        mc = lab_ == c_
                        pv = P10[mc]; fin = np.isfinite(pv)
                        if not fin.any(): continue
                        kind = np.bincount(K[mc].astype(int), minlength=4).argmax()
                        y_ = Y[mc]; fv = FOOT[mc]; ff = np.isfinite(fv)
                        flat_ = kind == 3 and np.nanpercentile(pv, 90) - np.nanpercentile(pv, 10) <= 3.0 and (not ff.any() or np.percentile(fv[ff], 90) - np.percentile(fv[ff], 10) <= 3.0)
                        if flat_:
                            # 평평한 호수: 수면 하나. 둑보다 3 m 넘게 낮은 가장자리만 둑 − 1.0, 물가 발치 p25 − 0.2 보다 높으면 그리로 (발치 한 점 — 둑 너머 하류 — 에 끌리지 않게 p25)
                            y2 = np.where(fin & (y_ < pv - BAND_FLOOR), pv - BAND_LO, y_)
                            if ff.sum() >= 4: y2 = np.minimum(y2, np.percentile(fv[ff], 25) - BAND_HI)
                        else:
                            # 마디 띠: 발치(물가 0–5 m 밖 최저 자료) 있으면 [발치 − 2.0, min(둑 p10, 발치) − 0.2], 없으면 [둑 p10 − 2.9, 둑 p10 − 0.2]. 수위표 1 km 안은 아래 한계 없음
                            pvv = np.where(fin, pv, np.inf); fvv = np.where(ff, fv, np.inf)
                            up_ = np.minimum(pvv, fvv) - BAND_HI
                            lo_ = np.where(ff, fv - FOOT_DEPTH, np.where(fin, pv - (BAND_FLOOR - 0.1), -np.inf))
                            lo_ = np.minimum(lo_, up_ - 0.3)
                            lo_ = np.where(NG[mc], -np.inf, lo_)
                            y2 = np.where(fin | ff, np.clip(y_, lo_, up_), y_)
                        nf_ = int((y2 < y_ - 0.01).sum()); foot_fix[0] += nf_
                        if nf_: foot_fix[1] = max(foot_fix[1], float(np.nanmax(y_ - y2)))
                        nfix = int((np.abs(y2 - y_) > 0.01).sum())
                        if nfix: Y[mc] = y2; band_fix[0] += nfix; band_fix[1] = max(band_fix[1], float(np.nanmax(np.abs(y2 - y_))))
            # 복개: 복개 선 8 m 안이고 OSM 열린 물 밖인 물 마디, 그리고 수동 상자 → 물 아님
            cv = np.zeros(M.shape, bool)
            if COVu is not None and COVu.intersects(box):
                cv |= shapely.contains_xy(COVu, X, Z) & ~shapely.contains_xy(OPEN, X, Z)
            for nm_, bx_ in MANUAL:
                if bx_.intersects(box): cv |= shapely.contains_xy(bx_, X, Z)
            cv &= np.isfinite(Y)
            if cv.any():
                Y[cv] = np.nan; K[cv] = 0; cov_nodes[f'{tx}_{tz}'] = int(cv.sum())
            tiles[f'{tx}_{tz}'] = Y; tiles[f'cls{tx}_{tz}'] = K
    meta = dict(src='terrain-river river_levels.py', builtAt=time.strftime('%Y-%m-%dT%H:%M:%S'),
                han='한강홍수통제소 실시간 해발수위 2026-12-12 (han-levels.json), 잠실수중보 위·아래 — 평상시 관리 수위로 씀 (inferred)',
                river='v2 2026-12-14: bank evidence (NGII spots/contour vertices 0–40 m outside the water) p10 (edge contour vertex value), 21-station median; level within [p10 − 1.0, p10 − 0.2], downstream-monotone only inside that band; last 300 m before the Han ramps to the Han level; culverted reaches (OSM waterway tunnel/covered + manual) removed',
                lake='NGII points 3–30 m outside the lake p20 − 0.5', water='NGII E0032111 ∪ E0052114 ∪ (E001 ∩ ME 711/712)')
    np.savez_compressed(OUT, datum=np.float32(DATUM), step=np.float32(5.0), n=np.int32(201), meta=np.array(json.dumps(meta, ensure_ascii=False)), **tiles)
    # 복개천 목록 (서울 전역, OSM 복개 선 + 수동)
    clist = []
    for g, t in COV:
        c_ = g.interpolate(0.5, normalized=True); la, lo = ll(c_.x, c_.y)
        clist.append(dict(name=t.get('name', ''), waterway=t.get('waterway'), tunnel=t.get('tunnel'), covered=t.get('covered'), length_m=round(g.length, 1), lat=round(float(la), 5), lon=round(float(lo), 5),
                          ngiiWaterAlong=bool(W.intersects(g.buffer(8)))))
    for nm_, bx_ in MANUAL:
        c_ = bx_.centroid; la, lo = ll(c_.x, c_.y); clist.append(dict(name=nm_, waterway='manual', length_m=round(bx_.bounds[2] - bx_.bounds[0], 0), lat=round(float(la), 5), lon=round(float(lo), 5), ngiiWaterAlong=True))
    json.dump(dict(rule='OSM waterway 의 tunnel=culvert|yes|covered|building_passage 또는 covered=yes 선 8 m 안 + OSM 열린 물 밖 → 물 마디 뺌; 수동 상자', removedNodes=sum(cov_nodes.values()), byTile=cov_nodes, lines=clist),
              open(os.path.join(RWORK, 'culverts.json'), 'w', encoding='utf8'), ensure_ascii=False, indent=1)
    log('culvert nodes removed', sum(cov_nodes.values()), 'lines', len(clist), 'band-clipped nodes', band_fix[0], 'max', round(band_fix[1], 2), 'lowered (wall foot / too high)', foot_fix[0], 'max', round(foot_fix[1], 2))
    json.dump(dict(nodes=rep, rivers=prof, lakes=len(lakes), gauges=gauge_used), open(os.path.join(RWORK, os.environ.get('RIVER_LEVEL_REPORT', 'water_level_report.json')), 'w', encoding='utf8'), ensure_ascii=False, indent=1)
    log('tiles', len(tiles), json.dumps(rep), 'done', round(time.time() - t0), 's')


if __name__ == '__main__':
    if sys.argv[1] == 'build': build()

# 수변 공학 단면 (terrain-river v4, 2026-12-14 오케스트레이터 지시 "회랑 안은 공학 단면을 직접 짓고, 풀이는 이음에만")
#  단면 (물 → 시가지): 물밑 단조 비탈 1:3 (수위 − 4 까지) → 물가선 = 수위 → 곧은 호안 (기울기 gR) → 공원마다 평면 둔치
#                      → 곧은 제방 비탈 (기울기 gL) → 회랑 경계 = base (둑마루·길, 고정)
#   z(p) = min( L + gR·(dW − 2.5),  Bedge + clip(P(p) − Bedge, −gL·dO, +gL·dO) )
#     dW: 물 마디까지 거리 (물가선 = 물·땅 마디 가운데), dO: 회랑 밖 마디까지 거리, Bedge: 가장 가까운 회랑 밖 마디의 base
#   공원 = 회랑 땅을 한강 다리 면(+15 m)으로 자른 덩이. 둔치 P = a + bs·s + bd·dW (s = 덩이 주축 = 강 방향),
#     |bs| ≤ 0.005, 0 ≤ bd ≤ 0.01 (둔치는 물 쪽으로 낮거나 평평), 표고점(σ 0.1)·HD 지상 노면(− 0.10, σ 0.05)·등고선(σ 0.4) 로버스트 맞춤.
#   gR: 1:5,000 둑·법면 윗선(BKU001·SJU001)이 물가 3–40 m 안에 있으면 그 거리에서, 없으면 호안 위 자료점, 없으면 1:2 (inferred)
#   gL: 둑·법면 아랫선(BKU002·SJU002)이 경계 80 m 안에 있으면 그 거리에서, 없으면 비탈 위 자료점, 없으면 1:2.5 (inferred)
#   다리 밑 (공원 사이): 둔치 높이·기울기를 조화 보간 (넘침 없음).
#   이음: 지상 HD 노면 잔차만 차폐 푸아송(막, 감쇠 15 m)으로 펼침 — 최댓값 원리로 자료 범위를 넘지 않음.
#  python -I -X utf8 scripts/seoul/terrain/river_sect.py window <다리이름> <base_dir> [tag]   → refs/terrain/river/sect-<tag>-*.png, check
import sys, os, json, math, pickle, time
import numpy as np
from scipy import ndimage, sparse
from scipy.sparse.linalg import spsolve
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from river_common import *

HAN = ['행주대교', '방화대교', '가양대교', '월드컵대교', '성산대교', '양화대교', '당산철교', '서강대교', '마포대교', '원효대교', '한강철교', '한강대교', '동작대교', '반포대교', '한남대교', '동호대교', '성수대교', '영동대교', '청담대교', '잠실대교', '잠실철교', '올림픽대교', '천호대교', '광진교', '구리암사대교', '강동대교']
DEF_GR, DEF_GL = 0.5, 0.4
G_MIN, G_MAX = 0.25, 1.0          # 호안 1:4 ~ 1:1
GL_MIN, GL_MAX = 0.3, 0.5   # 제방 비탈 1:3.3 ~ 1:2 (더 가파르면 발치를 판 쪽으로 옮김 = 기울기를 1:2 로 묶음; 옹벽 F004 만 수직)
#                      # 제방·교대 비탈 1:3.3 보다 눕지 않음 (한강 제방 1:2–1:3, 성토 1:1.5–1:2)
UW, UW_MAX = 1 / 3, 4.0
KSIG, K_W0, KSIG2 = 30.0, 0.05, 15.0         # 둔치 기복 가우스 σ (m), 자료 없는 쪽 무게 (한 점 자리에서 0.87 r)
HALF = 2.5                       # 물가선 = 물·땅 마디 가운데
SIG = {1: 0.1, 0: 0.4, 2: 0.05}
ROAD_LIFT = 0.10
OUT = os.path.join(ROOT, 'refs/terrain/river')


def han_bridges():
    p = os.path.join(CACHE, 'han_bridges.pkl')
    if os.path.exists(p): return pickle.load(open(p, 'rb'))
    from shapely.ops import unary_union
    g = pickle.load(open(os.path.join(RWORK, 'han_geom.pkl'), 'rb')); HM = g['HW'].intersection(g['HANP'].buffer(40))
    by = {}
    for k, gg, a in c5k('N3A_A0070000'):
        nm = (a.get('NAME', '') or '').strip()
        if nm not in HAN: continue
        q = poly_from_rings(gg)
        if q is not None and q.intersects(HM): by.setdefault(nm, []).append(q)
    out = {}
    for nm, ps in by.items():
        U = unary_union(ps); r = U.minimum_rotated_rectangle; c = np.asarray(r.exterior.coords)[:4]
        e = [np.linalg.norm(c[(i + 1) % 4] - c[i]) for i in range(4)]; i = int(np.argmax(e))
        a, b = c[i], c[(i + 1) % 4]; u = (b - a) / np.linalg.norm(b - a); n = np.array([-u[1], u[0]])
        mid = (a + b) / 2 + n * (np.min(e) / 2 + 40)
        L = max(e) / 2 + 250
        pa, pb = mid - u * L, mid + u * L
        if pa[1] > pb[1]: pa, pb = pb, pa
        out[nm] = dict(U=U, pa=pa, pb=pb)
    pickle.dump(out, open(p, 'wb'))
    return out


def all_bridge_polys():
    p = os.path.join(CACHE, 'bridge_polys.pkl')
    if os.path.exists(p): return pickle.load(open(p, 'rb'))
    from shapely.ops import unary_union
    U = unary_union([q for k, g, a in c5k('N3A_A0070000') for q in [poly_from_rings(g)] if q is not None])
    pickle.dump(U, open(p, 'wb')); return U


_LINES = None
def break_lines():
    """1:5,000 둑(C005)·법면(F003)·옹벽(F004) 선 → [(P, top?)] (top: BKU001·SJU001, bottom: BKU002·SJU002, wall: None)"""
    global _LINES
    if _LINES is None:
        _LINES = []
        for code in ('N3L_C0050000', 'N3L_F0030000', 'N3L_F0040000'):
            for k, g, r in c5k(code):
                top = None if code == 'N3L_F0040000' else (r.get('UDDI') in ('BKU001', 'SJU001'))
                for P in g:
                    if len(P) >= 2: _LINES.append((P, top))
    return _LINES


def densify(P, step=2.5):
    out = []
    for a, b in zip(P[:-1], P[1:]):
        n = max(1, int(np.ceil(np.linalg.norm(b - a) / step)))
        t = np.arange(n) / n; out.append(a[None] + (b - a)[None] * t[:, None])
    out.append(P[-1:]); return np.concatenate(out)


def cone_env(V, s, up=True, iters=200):
    """원뿔 덮개: up → z(p) = max_o (V_o − g·d(p,o)), 아니면 min_o (V_o + g·d). s = g·마디 간격 (마디마다). 8 이웃 (팔각 거리)."""
    Z = V.astype(np.float64).copy(); sg = 1.0 if up else -1.0
    nbr = ((0, 1, 1.0), (0, -1, 1.0), (1, 0, 1.0), (-1, 0, 1.0), (1, 1, 1.4142), (1, -1, 1.4142), (-1, 1, 1.4142), (-1, -1, 1.4142))
    for it in range(iters):
        Zn = Z.copy()
        for dj, di, f in nbr:
            sh = np.full_like(Z, -np.inf if up else np.inf)
            js = slice(max(dj, 0), Z.shape[0] + min(dj, 0)); jd = slice(max(-dj, 0), Z.shape[0] + min(-dj, 0))
            is_ = slice(max(di, 0), Z.shape[1] + min(di, 0)); id_ = slice(max(-di, 0), Z.shape[1] + min(-di, 0))
            sh[jd, id_] = Z[js, is_]
            cand = sh - sg * s * f
            Zn = np.maximum(Zn, cand) if up else np.minimum(Zn, cand)
        if np.array_equal(Zn, Z): break
        Z = Zn
    return Z


def harmonic_fill(V, known, region):
    """region 안 미지 마디를 known 값으로 조화 보간 (라플라스, 디리클레). 넘침 없음."""
    unk = region & ~known
    if not unk.any(): return V
    idx = -np.ones(V.shape, np.int64); J, I = np.nonzero(unk); idx[J, I] = np.arange(len(J))
    rows, cols, vals = [], [], []; rhs = np.zeros(len(J)); deg = np.zeros(len(J))
    for dj, di in ((0, 1), (0, -1), (1, 0), (-1, 0)):
        j2 = J + dj; i2 = I + di; ok = (j2 >= 0) & (j2 < V.shape[0]) & (i2 >= 0) & (i2 < V.shape[1])
        j2c = np.clip(j2, 0, V.shape[0] - 1); i2c = np.clip(i2, 0, V.shape[1] - 1)
        k_known = ok & known[j2c, i2c]; k_unk = ok & unk[j2c, i2c]
        deg += k_known | k_unk
        rhs += np.where(k_known, V[j2c, i2c], 0)
        r = np.nonzero(k_unk)[0]; rows += list(r); cols += list(idx[j2c[r], i2c[r]]); vals += [-1.0] * len(r)
    deg = np.maximum(deg, 1e-9)
    A = sparse.csr_matrix((vals + list(deg), (rows + list(range(len(J))), cols + list(range(len(J))))), shape=(len(J), len(J)))
    # 자료와 안 이어진 섬 마디: 아주 약하게 평균으로
    A = A + sparse.eye(len(J)) * 1e-6; rhs = rhs + 1e-6 * np.nanmedian(V[known])
    out = V.copy(); out[J, I] = spsolve(A.tocsc(), rhs); return out


def screened_membrane(mask, px, pz, r, w, G, ell=3.0):
    """mask 안 보정장 c: Σ w(c(p) − r)² + Σ 이음 (c_i − c_j)² + Σ c²/ell² 최소, mask 밖 c = 0 (최댓값 원리 → 자료 범위 안)."""
    J, I = np.nonzero(mask); n = len(J)
    if n == 0 or len(px) == 0: return np.zeros(mask.shape, np.float32)
    idx = -np.ones(mask.shape, np.int64); idx[J, I] = np.arange(n)
    rows, cols, vals = [], [], []; diag = np.full(n, 1 / ell ** 2)
    for dj, di in ((0, 1), (0, -1), (1, 0), (-1, 0)):
        j2 = J + dj; i2 = I + di; ok = (j2 >= 0) & (j2 < mask.shape[0]) & (i2 >= 0) & (i2 < mask.shape[1])
        diag += 1.0                                            # 밖 이웃 = 0 고정 (디리클레)
        j2c = np.clip(j2, 0, mask.shape[0] - 1); i2c = np.clip(i2, 0, mask.shape[1] - 1)
        k = np.nonzero(ok & mask[j2c, i2c])[0]; rows += list(k); cols += list(idx[j2c[k], i2c[k]]); vals += [-1.0] * len(k)
    # 자료: 가장 가까운 마디 (5 m 격자에 HD 점이 촘촘)
    jj, ii = G_ij(px, pz); ok = (jj >= 0) & (jj < mask.shape[0]) & (ii >= 0) & (ii < mask.shape[1])
    jj, ii, r, w = jj[ok], ii[ok], r[ok], w[ok]
    m = mask[jj, ii]; k = idx[jj[m], ii[m]]
    dd = np.bincount(k, w[m], n); rr = np.bincount(k, w[m] * r[m], n)
    A = sparse.csr_matrix((vals + list(diag + dd), (rows + list(range(n)), cols + list(range(n)))), shape=(n, n))
    c = spsolve(A.tocsc(), rr)
    out = np.zeros(mask.shape, np.float32); out[J, I] = c; return out


G_ij = None


def build(G, C, W, L, B, pts, hd, BRd, BRH, lines, WALL=None, rings=None, spots=None):
    """회랑 땅 C·물 W 위 공학 단면. pts=(x,z,h,kind) NGII(y), hd=(x,z,y) 지상 HD 노면 y. 반환 NEW(y), 보조 dict"""
    global G_ij
    G_ij = lambda x, z: G.ij(x, z)
    S = G.S
    from shapely.geometry import Polygon
    if WALL is None: WALL = np.zeros(C.shape, bool)
    SX, SZ, SH, STREE = spots if spots is not None else ([], [], [], [])
    # 지상 HD 노면 마디(± 1 마디) = 닻: base 그대로 (base 가 HD 에 0.1 m 안으로 맞음). 회랑 안 길·램프·주차장 둑은 단면으로 덮지 않고, 비탈이 거기서 내려온다
    C_in = C
    hj0, hi0 = G.ij(hd[0], hd[1]); ok0 = G.inside(hj0, hi0)
    HDn = np.zeros(C.shape, bool); HDn[hj0[ok0], hi0[ok0]] = True
    anchor = C & ndimage.binary_dilation(HDn, iterations=1)
    # 둑(교대·HD 노면·회랑 밖) 사이 30 m 안 틈은 둑의 일부로 (base 고정): 두 둑 원뿔 사이 골·마루가 생기지 않게 (2026-12-14 오케스트레이터)
    Ofix = (~C & ~W) | anchor
    gap = ndimage.binary_closing(Ofix, iterations=3) & C & ~anchor & ~ndimage.binary_dilation(W, iterations=2)
    anchor = anchor | gap
    C = C & ~anchor
    O = ~C & ~W
    Oe = O.copy(); Oe[0, :] = Oe[-1, :] = Oe[:, 0] = Oe[:, -1] = True
    dO, (oj, oi) = ndimage.distance_transform_edt(~Oe, return_indices=True); dO = dO * S
    Bedge = B[oj, oi]
    dW, (wj, wi) = ndimage.distance_transform_edt(~W, return_indices=True); dW = dW * S
    Lland = L[wj, wi]                                     # 가장 가까운 물 마디의 수위
    # 본류 물 (폭 50 m 넘는 큰 물덩이): 둔치 가로 기울기·한강 바닥 단면 기준. 좁은 물길(배수로·샛강)은 얕은 바닥
    Wo = ndimage.binary_opening(W, np.ones((11, 11), bool))
    lw, nw = ndimage.label(Wo); sz = ndimage.sum(Wo, lw, range(1, nw + 1)) * S * S
    Wmain = np.isin(lw, np.nonzero(sz > 1e5)[0] + 1) if nw else W
    Wmain = ndimage.binary_dilation(Wmain, iterations=6) & W if Wmain.any() else W
    dM = ndimage.distance_transform_edt(~Wmain) * S if Wmain.any() else dW
    dWp = np.maximum(dW - HALF, 0)
    parks0 = C & ~BRH
    lab, npk = ndimage.label(parks0, np.ones((3, 3), bool))
    sizes = ndimage.sum(parks0, lab, range(1, npk + 1)) * S * S
    small = np.isin(lab, np.nonzero(sizes < 5000)[0] + 1); lab[small] = 0
    # 자료점
    px, pz, ph, pk = pts
    jj, ii = G.ij(px, pz); ok = G.inside(jj, ii)
    px, pz, ph, pk, jj, ii = px[ok], pz[ok], ph[ok], pk[ok], jj[ok], ii[ok]
    use = C[jj, ii] & ~BRd[jj, ii]
    px, pz, ph, pk, jj, ii = px[use], pz[use], ph[use], pk[use], jj[use], ii[use]
    hx, hz, hy = hd
    hj, hi = G.ij(hx, hz); okh = G.inside(hj, hi)
    hx, hz, hy, hj, hi = hx[okh], hz[okh], hy[okh], hj[okh], hi[okh]
    okh = C[hj, hi]
    hx, hz, hy, hj, hi = hx[okh], hz[okh], hy[okh] - ROAD_LIFT, hj[okh], hi[okh]
    AX = np.r_[px, hx]; AZ = np.r_[pz, hz]; AH = np.r_[ph, hy]; AK = np.r_[pk, np.full(len(hx), 2)]
    AJ = np.r_[jj, hj]; AI = np.r_[ii, hi]
    # 선 꼭짓점 (공원별 gR·gL 증거)
    LV = []
    for P, top in lines:
        if top is None: continue
        if P[:, 0].max() < G.x0 or P[:, 0].min() > G.x1 or P[:, 1].max() < G.z0 or P[:, 1].min() > G.z1: continue
        Q = densify(P); qj, qi = G.ij(Q[:, 0], Q[:, 1]); ok = G.inside(qj, qi)
        LV.append(np.c_[qj[ok], qi[ok], np.full(ok.sum(), 1 if top else 0)])
    LV = np.concatenate(LV).astype(int) if LV else np.zeros((0, 3), int)
    Pf = np.full(C.shape, np.nan); GR = np.full(C.shape, np.nan); GL = np.full(C.shape, np.nan)
    parks = []
    Jn, In = np.mgrid[0:C.shape[0], 0:C.shape[1]]
    for k in range(1, npk + 1):
        m = lab == k
        if not m.any(): continue
        J, I = np.nonzero(m); X = G.x0 + I * S; Z = G.z0 + J * S
        cx, cz = X.mean(), Z.mean()
        ev, evec = np.linalg.eigh(np.cov(np.c_[X - cx, Z - cz].T)); ax_ = evec[:, -1]
        sN = (X - cx) * ax_[0] + (Z - cz) * ax_[1]; tN = -(X - cx) * ax_[1] + (Z - cz) * ax_[0]     # 참 평면: 주축 s, 옆축 t
        cc_ = np.corrcoef(tN, dM[m])[0, 1] if len(tN) > 3 and np.std(tN) > 0 and np.std(dM[m]) > 0 else 0.0
        land_t = 1 if cc_ > 0.3 else (-1 if cc_ < -0.3 else 0)      # 물에서 멀어지는 쪽이 +t 인지
        sel = lab[AJ, AI] == k
        x, z, h, kk = AX[sel], AZ[sel], AH[sel], AK[sel]
        sP = (x - cx) * ax_[0] + (z - cz) * ax_[1]; tP = -(x - cx) * ax_[1] + (z - cz) * ax_[0]
        dWP = dW[AJ[sel], AI[sel]]; dMP = dM[AJ[sel], AI[sel]]; dOP = dO[AJ[sel], AI[sel]]; BeP = Bedge[AJ[sel], AI[sel]]; LP = Lland[AJ[sel], AI[sel]]
        dWPp = np.maximum(dWP - HALF, 0)
        wgt = 1 / np.array([SIG[int(q)] for q in kk]) ** 2 if len(kk) else np.zeros(0)
        if len(kk):                                           # 등고선 꼭짓점: 20 m 칸마다 무게 합 ≤ 표고점 하나 (선 위에 몰린 꼭짓점이 표고점을 누르지 않게)
            cell = (np.floor(x / 20).astype(np.int64) * 1000003 + np.floor(z / 20).astype(np.int64))
            cc = kk == 0
            if cc.any():
                u, inv, cnt = np.unique(cell[cc], return_inverse=True, return_counts=True)
                wgt[cc] = np.minimum(wgt[cc], (1 / SIG[1] ** 2) / cnt[inv])
        lsel = lab[LV[:, 0], LV[:, 1]] == k if len(LV) else np.zeros(0, bool)
        lv = LV[lsel]
        # 첫 둔치: 물·경계에서 12 m 넘게 떨어진 점의 중앙값 (없으면 그 자리 base 중앙값)
        mid = (dWP > 12) & (dOP > 12)
        coef = np.array([np.median(h[mid]) if mid.sum() >= 3 else float(np.nanmedian(B[m & (dW > 12) & (dO > 12)]) if (m & (dW > 12) & (dO > 12)).any() else np.nanmedian(B[m])), 0.0, 0.0])
        src = 'data' if mid.sum() >= 3 else 'base-median (inferred)'
        gR, gL = DEF_GR, DEF_GL; gRs, gLs = 'default 1:2 (inferred)', 'default 1:2.5 (inferred)'
        for it in range(5):
            plate = lambda s_, d_: coef[0] + coef[1] * s_ + coef[2] * d_
            # gR: 윗선 꼭짓점 (물가 3–40 m, 경계에서 10 m 넘게)
            if len(lv):
                t = lv[lv[:, 2] == 1]; dWl = dW[t[:, 0], t[:, 1]]; dOl = dO[t[:, 0], t[:, 1]]
                q = (dWl >= 3) & (dWl <= 40) & (dOl > 10)
                if q.sum() >= 5:
                    sL = (G.x0 + t[q, 1] * S - cx) * ax_[0] + (G.z0 + t[q, 0] * S - cz) * ax_[1]; tL = -(G.x0 + t[q, 1] * S - cx) * ax_[1] + (G.z0 + t[q, 0] * S - cz) * ax_[0]
                    rise = plate(sL, tL) - Lland[t[q, 0], t[q, 1]]
                    gR = float(np.clip(np.median(rise / np.maximum(dWl[q] - HALF, 2.5)), G_MIN, G_MAX)); gRs = f'1:5,000 윗선 {int(q.sum())} 꼭짓점'
                t = lv[lv[:, 2] == 0]; dWl = dW[t[:, 0], t[:, 1]]; dOl = dO[t[:, 0], t[:, 1]]
                q = (dOl >= 3) & (dOl <= 80) & (dWl > 15)
                if q.sum() >= 5:
                    sL = (G.x0 + t[q, 1] * S - cx) * ax_[0] + (G.z0 + t[q, 0] * S - cz) * ax_[1]; tL = -(G.x0 + t[q, 1] * S - cx) * ax_[1] + (G.z0 + t[q, 0] * S - cz) * ax_[0]
                    diff = np.abs(Bedge[t[q, 0], t[q, 1]] - plate(sL, tL))
                    gL = float(np.clip(np.median(diff / dOl[q]), GL_MIN, GL_MAX)); gLs = f'1:5,000 아랫선 {int(q.sum())} 꼭짓점'
            if not len(h): break
            pl = plate(sP, tP)
            rev = LP + gR * dWPp
            ramp = BeP + np.clip(pl - BeP, -gL * dOP, gL * dOP)
            br = np.where(rev < ramp - 0.02, 0, np.where(np.abs(ramp - pl) > 0.05, 2, 1))   # 0 호안, 1 둔치, 2 제방
            # 자료로 gR·gL (선이 없을 때)
            if gRs.startswith('default') or gRs.startswith('자료'):
                q = (br == 0) & (dWP > HALF + 2) & (h > LP + 0.2) & (kk != 0)
                if q.sum() >= 3: gR = float(np.clip(np.median((h[q] - LP[q]) / np.maximum(dWPp[q], 2.5)), G_MIN, G_MAX)); gRs = f'자료 {int(q.sum())} 점'
            if gLs.startswith('default') or gLs.startswith('자료'):
                q = (br == 2) & (dOP > 2) & (np.abs(BeP - pl) > 0.5)
                if q.sum() >= 3:
                    gL = float(np.clip(np.median(np.abs(BeP[q] - h[q]) / dOP[q]), GL_MIN, GL_MAX)); gLs = f'자료 {int(q.sum())} 점'
            q = br == 1
            if q.sum() >= 3:
                A = np.c_[np.ones(q.sum()), sP[q], tP[q]]; ww = wgt[q].copy(); y = h[q]
                c_ = coef.copy()
                for rr in range(6):
                    if (ww > 0).sum() < 3: break                      # 남은 점이 너무 적으면 앞 맞춤 유지
                    sw = np.sqrt(ww)
                    c_, *_ = np.linalg.lstsq(A * sw[:, None] + 0, y * sw, rcond=None)
                    if q.sum() < 12: c_[1:] = 0; c_[0] = np.average(y, weights=ww)
                    c_[1] = np.clip(c_[1], -0.01, 0.01); c_[2] = np.clip(c_[2], -0.02, 0.02)   # 살짝 기운 참 평면
                    if land_t > 0: c_[2] = max(c_[2], 0.0)          # 둔치는 물에서 멀어질수록 낮아지지 않음 (물 쪽으로 기울거나 평평)
                    elif land_t < 0: c_[2] = min(c_[2], 0.0)
                    res = y - A @ c_
                    sg = np.array([SIG[int(t_)] for t_ in kk[q]])
                    ww = wgt[q] * np.where(np.abs(res) > 3 * sg, 3 * sg / np.maximum(np.abs(res), 1e-9), 1.0) * (np.abs(res) <= (0.5 if rr else 1.5))   # B안: 판에서 0.5 m 넘게 벗어난 점은 맞춤에서 뺌
                coef = c_; src = f'자료 {int(q.sum())} 점'
        Pf[m] = coef[0] + coef[1] * sN + coef[2] * tN
        GR[m] = gR; GL[m] = gL
        la, lo = ll(cx, cz)
        parks.append(dict(id=k, lat=round(float(la), 5), lon=round(float(lo), 5), area_ha=round(m.sum() * S * S / 1e4, 2), plateEL=round(float(coef[0] + DATUM), 2),
                          slopeAlong=round(float(coef[1]), 4), slopeAcross=round(float(coef[2]), 4), plateSrc=src, gR=round(gR, 3), gRsrc=gRs, gL=round(gL, 3), gLsrc=gLs, nPts=int(len(h))))
    known = np.isfinite(Pf)
    # 판 자료가 하나도 없는 회랑 덩이 (작은 섬·마른 NGII 물 띠): 수위 + 0.5 의 낮은 평판 (inferred)
    lc_, nc_ = ndimage.label(C, np.ones((3, 3), bool))
    if nc_:
        hasK = np.zeros(nc_ + 1, bool); hasK[np.unique(lc_[known & C])] = True
        nok = C & ~hasK[lc_]
        Pf = np.where(nok, Lland + 0.5, Pf); known = known | nok
    reg = C.copy()
    if known.any():
        Pf = harmonic_fill(np.nan_to_num(Pf), known, reg); GR = harmonic_fill(np.nan_to_num(GR, nan=DEF_GR), known, reg); GL = harmonic_fill(np.nan_to_num(GL, nan=DEF_GL), known, reg)
    else:
        Pf = np.where(C, np.nanmedian(B[C]), 0); GR = np.full(C.shape, DEF_GR); GL = np.full(C.shape, DEF_GL)
    # 자료가 받치는 둔치 기복: 둔치 갈래 점(표고점·등고선, 다리 면 밖)의 잔차를 가우스 가중 평균 (볼록 결합 → 자료 범위 밖으로 안 나감, 자료 없는 곳은 0)
    rev0 = Lland + GR * dWp; ramp0 = Bedge + np.clip(Pf - Bedge, -GL * dO, GL * dO)
    aj, ai = AJ, AI
    onplate = (rev0[aj, ai] >= ramp0[aj, ai] - 0.02) & (np.abs(ramp0[aj, ai] - Pf[aj, ai]) <= 0.05) & (AK != 2)
    rr = AH - Pf[aj, ai]
    wv = np.where(AK == 1, 1.0, 0.0)
    if (AK == 0).any():
        cell = np.floor(AX / 20).astype(np.int64) * 1000003 + np.floor(AZ / 20).astype(np.int64)
        u, inv, cnt = np.unique(cell, return_inverse=True, return_counts=True)
        cc = np.bincount(inv, AK == 0)[inv]
        wv = np.where(AK == 0, 1.0 / np.maximum(cc, 1), wv)
    wv0 = wv.copy()
    wv = wv * onplate * (np.abs(rr) < 6)
    Wg = np.zeros(C.shape); Rg = np.zeros(C.shape)
    np.add.at(Wg, (aj, ai), wv); np.add.at(Rg, (aj, ai), wv * rr)
    sc = KSIG / S; norm = 2 * np.pi * sc * sc
    Fw = ndimage.gaussian_filter(Wg, sc, truncate=3.0) * norm; Fr = ndimage.gaussian_filter(Rg, sc, truncate=3.0) * norm
    corrP = np.zeros(C.shape)                            # (가우스 둔치 보정은 TIN 잔차로 바꿈)
    Pf = np.maximum(Pf, Lland + 0.3)
    narrowNear = ~Wmain[wj, wi]                          # 가장 가까운 물이 좁은 물길 → 둑 1:2
    GR = np.where(narrowNear, 0.5, GR)
    rev = Lland + GR * dWp
    # 제방 비탈: 회랑 밖·닻 마디마다 원뿔 (기울기 GL) 의 위·아래 덮개 — 가장 가까운 점이 바뀌어도 턱이 없다 (립시츠 연속)
    A_ = Oe | (~C & ~W)
    GLf = np.where(C, GL, DEF_GL)
    GLf = np.where(ndimage.binary_dilation(WALL, iterations=1), 5.0, GLf)      # F004 옹벽 자리만 거의 수직
    zup = cone_env(np.where(A_, B, -np.inf), GLf * S, up=True)
    zdn = cone_env(np.where(A_, B, np.inf), GLf * S, up=False)
    # 높이가 다른 둑 둘이 가까워 위 원뿔이 아래 원뿔보다 높은 곳 (길이 다른 길 밑을 지나는 교차 등) = 자료(HD·교대)가 촘촘한 곳 → base 로 두고 원뿔을 다시 지음
    conflict = C & (zup > zdn + 0.05)
    if conflict.any():
        conflict = ndimage.binary_dilation(conflict, iterations=1) & C
        anchor = anchor | conflict; C = C & ~conflict
        A_ = Oe | (~C & ~W)
        zup = cone_env(np.where(A_, B, -np.inf), GLf * S, up=True)
        zdn = cone_env(np.where(A_, B, np.inf), GLf * S, up=False)
    ramp = np.minimum(np.maximum(Pf, zup), zdn)
    Sct = np.minimum(rev, ramp)
    BRANCH = np.where(rev < ramp - 0.02, 0, np.where(np.abs(ramp - Pf) > 0.05, 2, 1)).astype(np.int8)
    # B안 둔덕 (근거 있을 때만): (a) 판 안 닫힌 등고선 고리, (b) 판보다 1 m 넘게 높은 외톨이 표고점 + 항공에서 나무 덮임 → cos 돔 (밑동 = 높이 × 3, inferred)
    corrS = np.zeros(C.shape); mounds = []
    platebr = (np.abs(Sct - Pf) < 0.05) & C
    Jg, Ig = np.mgrid[0:C.shape[0], 0:C.shape[1]]
    for ring, hR in (rings or []):
        rj, ri = G.ij(ring[:, 0], ring[:, 1]); okr = G.inside(rj, ri)
        if not okr.all() or not platebr[rj, ri].all(): continue
        Pm = float(np.median(Pf[rj, ri]))
        if hR < Pm + 0.3: continue
        inside = G.rasterize(Polygon(ring)) if len(ring) >= 4 else None
        if inside is None or not inside.any(): continue
        sp_in = [(h_, x_, z_) for x_, z_, h_ in zip(SX, SZ, SH) if inside[G.ij(x_, z_)]]
        best = max(sp_in) if sp_in else None
        top = best[0] if best and best[0] > hR else hR + 0.3
        din = ndimage.distance_transform_edt(inside) * S; dout = ndimage.distance_transform_edt(~inside) * S
        if best and best[0] > hR:                              # 꼭대기 = 고리 안 가장 높은 표고점 자리
            dsp = np.maximum(np.hypot((Ig - (best[1] - G.x0) / S) * S, (Jg - (best[2] - G.z0) / S) * S) - 4.0, 0); tt = din / np.maximum(din + dsp, 1e-6)   # 꼭대기 4 m 평평 (5 m 격자에서 표고점 높이를 지킴)
        else:
            tt = din / max(float(din.max()), S)
        zin = hR + (top - hR) * 0.5 * (1 - np.cos(np.pi * np.clip(tt, 0, 1)))
        zm = np.where(inside, zin, hR - dout / 3.0)
        corrS = np.maximum(corrS, np.where(C, zm - Sct, 0))
        la, lo = ll(ring[:, 0].mean(), ring[:, 1].mean())
        mounds.append(dict(kind='contour-ring', lat=round(float(la), 5), lon=round(float(lo), 5), ringEL=round(hR + DATUM, 2), topEL=round(top + DATUM, 2), inferredTop=not (best and best[0] > hR), x=float(best[1]) if best and best[0] > hR else None, z=float(best[2]) if best and best[0] > hR else None, top=float(top)))
    for x_, z_, h_, tree in zip(SX, SZ, SH, STREE):
        j_, i_ = G.ij(x_, z_)
        if not G.inside(j_, i_) or not platebr[j_, i_]: continue
        Hm = h_ - Pf[j_, i_]
        if Hm <= 1.0 or not tree: continue
        r_ = max(3.0 * Hm, 10.0)
        dd = np.maximum(np.hypot((Ig - (x_ - G.x0) / S) * S, (Jg - (z_ - G.z0) / S) * S) - 4.0, 0)   # 꼭대기 4 m 평평
        zm = Pf + Hm * 0.5 * (1 + np.cos(np.pi * np.clip(dd / r_, 0, 1)))
        corrS = np.maximum(corrS, np.where(C & (dd < r_), zm - Sct, 0))
        la, lo = ll(x_, z_)
        mounds.append(dict(kind='spot-dome (inferred)', lat=round(float(la), 5), lon=round(float(lo), 5), topEL=round(h_ + DATUM, 2), height=round(float(Hm), 2), radius=round(r_ + 4.0, 1), x=float(x_), z=float(z_), top=float(h_)))
    Sct = Sct + corrS
    # 이음: HD 노면만 (막 + 감쇠, 넘침 없음)
    r = np.zeros(0); okr = np.zeros(0, bool)
    corr = np.zeros(C.shape, np.float32)                 # HD 는 닻으로 (base 고정) — 막 이음 안 씀
    # 물 바닥: 물가선에서 1:3 단조로 수위 − 4 까지 (inferred)
    dIn = ndimage.distance_transform_edt(W) * S
    # 본류 바닥 깊이: HRFCO 관측소 단면(2000) 물 깊이 중앙을 강 방향(x)으로 보간 (관측소 밖은 끝 값). 물가 1:3 비탈은 그대로 (inferred)
    Dx = UW_MAX
    hp = os.path.join(RWORK, 'hrfco-depth.json')
    if os.path.exists(hp):
        st = sorted(json.load(open(hp, encoding='utf8'))['stations'], key=lambda o: o['x'])
        if st: Dx = np.interp(G.x0 + np.arange(C.shape[1])[None, :] * S, [o['x'] for o in st], [o['depthMedian'] for o in st]) * np.ones(C.shape)
    Zw = np.where(Wmain, L - np.minimum(Dx, np.maximum(dIn - HALF, 0) * UW), L - np.minimum(1.0, 0.5 * np.maximum(dIn - HALF, 0) + 0.5))   # 좁은 물길: 사다리꼴 (둑 1:2, 바닥 수위 − 1 이내)
    # 물가 띠 (회랑 밖 땅이 물에 바로 붙어 수위보다 1.5 m 넘게 높고, 옹벽 자료·다리 면이 없는 곳): 호안 1:2 로 깎음 (inferred). 낮추기만.
    band = (~C & ~W) & (dW <= 40) & ~BRH & ~WALL
    zb = np.minimum(B, Lland + DEF_GR * dWp)
    band &= (zb < B - 0.05)
    lb, nb_ = ndimage.label(band | W); touch = np.unique(lb[W]); band &= np.isin(lb, touch[touch > 0])
    NEW = np.where(W, Zw, np.where(C, Sct + corr, np.where(band, zb, B))).astype(np.float32)
    aux = dict(bridgeFill=(C & (lab == 0)), ZUP=zup.astype(np.float32), ZDN=zdn.astype(np.float32), REV=rev.astype(np.float32), BRANCH=np.where(W, 5, np.where(C, np.where(corrS > 0.05, 4, BRANCH), 6)).astype(np.int8), BRANCH0=np.where(W, 5, np.where(C, BRANCH, 6)).astype(np.int8), mounds=mounds, C=C, anchor=anchor, corrS=corrS.astype(np.float32), band=band, Wmain=Wmain, corrP=corrP.astype(np.float32), parks=parks, dW=dW.astype(np.float32), dO=dO.astype(np.float32), corr=corr, Pf=Pf.astype(np.float32), hdUsed=int(okr.sum()),
               hdResidBefore=r, AX=AX, AZ=AZ, AH=AH, AK=AK)
    return NEW, aux


# ---------- 검사: 물가에서 둑마루까지 횡단선 ----------
def transects(G, C, W, dW, spacing=10.0):
    S = G.S
    start = C & (dW <= S + 1e-6)
    sm = ndimage.gaussian_filter(dW, 2.0)
    gz, gx = np.gradient(sm)
    J, I = np.nonzero(start)
    keep = ((J * S // spacing) + (I * S // spacing)) % 1 == 0
    # 10 m 격자마다 하나
    key = (J * S // spacing).astype(int) * 100000 + (I * S // spacing).astype(int)
    _, first = np.unique(key, return_index=True)
    J, I = J[first], I[first]
    out = []
    for j, i in zip(J, I):
        # 방향 = 둘레 5×5 물 마디에서 이 마디로 (가장 가까운 물에서 멀어지는 쪽)
        j0_, j1_, i0_, i1_ = max(0, j - 2), min(W.shape[0], j + 3), max(0, i - 2), min(W.shape[1], i + 3)
        wj_, wi_ = np.nonzero(W[j0_:j1_, i0_:i1_]); wj_ = wj_ + j0_ - j; wi_ = wi_ + i0_ - i
        if not len(wj_): continue
        nr = np.hypot(wj_, wi_); dx, dz = float(np.sum(-wi_ / nr ** 2)), float(np.sum(-wj_ / nr ** 2)); nn = math.hypot(dx, dz)
        if nn < 1e-6: continue
        dx /= nn; dz /= nn
        x0 = G.x0 + i * S - dx * HALF; z0 = G.z0 + j * S - dz * HALF
        pts = []
        t = 0.0; dmax = 0.0
        while t < 500:
            x = x0 + dx * t; z = z0 + dz * t
            jj, ii = G.ij(x, z)
            if not G.inside(jj, ii): break
            if W[jj, ii] and t > 6: break
            if dW[jj, ii] < dmax - 7.5: break                 # 두 물 사이 가운데 선을 넘음
            dmax = max(dmax, dW[jj, ii])
            pts.append((x, z)); t += HALF
            if not C[jj, ii] and not W[jj, ii]: break
        if len(pts) >= 6: out.append(np.array(pts))
    return out


def check_surface(G, Z, C, W, trs, linemask, DATA=None, MOUND=None, BRm=None):
    """넘침(꺾임선 사이 구간이 양 끝 범위 ±0.1 m 밖) · 톱니(20 m 안 2차 미분 부호 두 번 뒤집힘, |d2|>0.1) 수"""
    over = []; saw = []
    O = ~C & ~W
    nearO = ndimage.binary_dilation(O, iterations=1) & C
    NEARO = ndimage.binary_dilation(O, iterations=2) if BRm is not None else None               # 회랑 밖(base 고정: 둑마루·교대·길)에 닿는 마디 = 끝 구속
    for P in trs:
        z = G.sample(Z, P[:, 0], P[:, 1]); jj, ii = G.ij(P[:, 0], P[:, 1])
        bp = [0]
        onl = linemask[jj, ii] | nearO[jj, ii]
        for k in range(1, len(P) - 1):
            if onl[k] and not onl[k - 1]: bp.append(k)
        if BRm is not None:                                     # 공학 단면 자신의 꺾임선 (호안 윗선·제방 발치·둔덕 밑동) = 구간 끝
            bb = BRm[jj, ii]
            bp += [q for k in range(1, len(P)) if bb[k] != bb[k - 1] for q in (k - 1, k)]   # 꺾임은 두 표본 사이
        # 회랑 경계 (마지막 회랑 마디 뒤)
        inC = C[jj, ii]
        last = int(np.nonzero(inC)[0].max()) if inC.any() else len(P) - 1
        if last + 1 < len(P): bp.append(last + 1)
        bp = sorted(set([b for b in bp if b < len(P)]))
        for a, b in zip(bp[:-1], bp[1:]):
            if b - a < 2: continue
            seg = z[a:b + 1]; lo = min(z[a], z[b]) - 0.1; hi = max(z[a], z[b]) + 0.1
            ex = max(seg.max() - hi, lo - seg.min())
            if ex > 0:
                kk = a + int(np.argmax(np.maximum(seg - hi, lo - seg)))
                over.append((float(P[kk, 0]), float(P[kk, 1]), round(float(ex), 2)))
        z5 = z[::2]; P5 = P[::2]
        if len(z5) >= 5:
            d2 = z5[:-2] - 2 * z5[1:-1] + z5[2:]
            if BRm is not None:                                 # 단면 꺾임선 위의 꺾임은 설계 꺾임 (톱니 아님)
                bb5 = BRm[jj, ii][::2]; chg = np.r_[False, bb5[1:] != bb5[:-1]]
                at = chg[:-2] | chg[1:-1] | chg[2:] | np.r_[chg[3:], False, False][:len(d2)] if len(chg) >= 3 else np.zeros(len(d2), bool)
                d2 = np.where(at[:len(d2)], 0.0, d2)
            sig = np.nonzero(np.abs(d2) > 0.1)[0]
            for a in range(len(sig) - 2):
                k0, k1, k2 = sig[a], sig[a + 1], sig[a + 2]
                if np.sign(d2[k0]) == -np.sign(d2[k1]) == np.sign(d2[k2]) and (k2 - k0) * 5.0 < 20:
                    saw.append((float(P5[k1 + 1, 0]), float(P5[k1 + 1, 1]), round(float(np.abs(d2[k1])), 2)))
    def unsup(ev):
        out = []
        if DATA is None or not ev: return ev
        tree, dx, dz, dh = DATA
        for x, z_, _ in ev:
            mj, mi = G.ij(x, z_)
            if NEARO is not None and G.inside(mj, mi) and NEARO[mj, mi]: continue   # base 고정 마디(교대·길 둑) 10 m 안 = 그 둑 꼭대기선
            if MOUND is not None:
                if G.inside(mj, mi) and MOUND[mj, mi]: continue          # B안 규칙으로 지은 둔덕 (자료 근거) — 따로 셈
            ids = tree.query_ball_point((x, z_), 10.0)
            if not ids or np.min(np.abs(G.sample(Z, dx[ids], dz[ids]) - dh[ids])) >= 0.3: out.append((x, z_, _))
        return out
    overU = unsup(over); sawU = unsup(saw)
    return dict(transects=len(trs), overshootUnsupported=len(overU), sawtoothUnsupported=len(sawU), overUworst=sorted(overU, key=lambda o: -o[2])[:10], sawUworst=sorted(sawU, key=lambda o: -o[2])[:10], overshoot=len(over), overshootTransects=len({(round(x, -1), round(z_, -1)) for x, z_, _ in over}),
                overshootMax=max([o[2] for o in over], default=0), sawtooth=len(saw), sawMaxD2=max([s[2] for s in saw], default=0)), over, saw


def plates_check(G, Z, C, W, dW, dO, PT):
    from scipy.spatial import cKDTree
    gz, gx = np.gradient(np.where(C, Z, np.nan), G.S)
    flat = C & (np.hypot(gx, gz) < 0.03) & (dW > 10) & (dO > 10)
    flat = ndimage.binary_opening(flat, np.ones((3, 3), bool))
    lab, n = ndimage.label(flat); rms = []; uns = 0
    for k, sl in enumerate(ndimage.find_objects(lab), 1):
        mm = lab[sl] == k
        if mm.sum() * G.S ** 2 < 1e4: continue
        j, i = np.nonzero(mm); j = j + sl[0].start; i = i + sl[1].start
        x = G.x0 + i * G.S; z = G.z0 + j * G.S; y = Z[j, i]
        A = np.c_[np.ones(len(x)), x - x.mean(), z - z.mean()]
        c, *_ = np.linalg.lstsq(A, y, rcond=None); r = y - A @ c; rms.append(float(np.sqrt(np.mean(r ** 2))))
        big = np.abs(r) > 0.3
        if big.any():
            dd, _ = PT.query(np.c_[x[big], z[big]], distance_upper_bound=20); uns += int((~np.isfinite(dd)).sum())
    ra = np.array(rms) if rms else np.zeros(1)
    return dict(units=len(rms), rms_p50=round(float(np.median(ra)), 3), rms_max=round(float(ra.max()), 3), le01=int((ra <= 0.1).sum()), unsupportedOver03=uns)


def resid(G, Z, AX, AZ, AH, AK):
    z = G.sample(Z, AX, AZ); r = z - AH; o = {}
    for k, nm in ((1, 'spot'), (0, 'contour'), (2, 'hdRoad')):
        m = AK == k
        if m.any(): o[nm] = dict(n=int(m.sum()), med_abs=round(float(np.median(np.abs(r[m]))), 3), p95_abs=round(float(np.percentile(np.abs(r[m]), 95)), 3))
    return o


def bld_polys():
    """1:5,000 건물 (B0010000) 다각형 + 겉 상자 (캐시)"""
    p = os.path.join(CACHE, 'bld5k.pkl')
    if os.path.exists(p): return pickle.load(open(p, 'rb'))
    out = []
    for k, g, a in c5k('N3A_B0010000'):
        P = max(g, key=len) if g else None
        if P is None or len(P) < 4: continue
        out.append((P[:, 0].min(), P[:, 1].min(), P[:, 0].max(), P[:, 1].max(), P.astype(np.float32)))
    pickle.dump(out, open(p, 'wb')); return out


def contour_rings():
    p = os.path.join(CACHE, 'contour_rings.pkl')
    if os.path.exists(p): return pickle.load(open(p, 'rb'))
    out = []
    for k, g, a in c5k('N3L_F0010000'):
        try: h = float(a.get('CONT'))
        except Exception: continue
        for P in g:
            if len(P) > 3 and np.allclose(P[0], P[-1]): out.append((h, P.astype(np.float32)))
    pickle.dump(out, open(p, 'wb')); return out


FAC_OSM = (('building', None), ('man_made', None), ('amenity', ('parking', 'theatre', 'parking_space')), ('leisure', ('stage', 'bandstand')))


def facility_mask(G):
    from shapely.geometry import Polygon
    M = np.zeros((G.nz, G.nx), bool); src = np.zeros((G.nz, G.nx), np.uint8)
    lines = []
    for x0, z0, x1, z1, P in bld_polys():
        if x1 < G.x0 or x0 > G.x1 or z1 < G.z0 or z0 > G.z1: continue
        lines.append(P)
    from PIL import Image, ImageDraw
    def ras(polys):
        im = Image.new('1', (G.nx, G.nz), 0); dr = ImageDraw.Draw(im)
        for P in polys: dr.polygon([tuple(q) for q in np.c_[(P[:, 0] - G.x0) / G.S, (P[:, 1] - G.z0) / G.S]], fill=1)
        return np.asarray(im, bool)
    Mb = ras(lines)
    osm = json.load(open(os.path.join(RWORK, 'osm-river.json'), encoding='utf8'))['areas']
    po = []; wat = []
    for a in osm:
        t = a['tags']; r = np.asarray(a['rings'][0]) if a['rings'] else None
        if r is None or len(r) < 3 or r[:, 0].max() < G.x0 or r[:, 0].min() > G.x1 or r[:, 1].max() < G.z0 or r[:, 1].min() > G.z1: continue
        if any(k in t and (v is None or t[k] in v) for k, v in FAC_OSM): po.append(r)
        if t.get('natural') == 'water' or 'water' in t or t.get('waterway') == 'riverbank' or t.get('natural') == 'wetland': wat.append(r)
    return Mb, ras(po), ras(wat)


def window_run(name, base_dir, tag=None, margin=300.0):
    from scipy.spatial import cKDTree
    from shapely.geometry import box
    tag = tag or name
    hb = han_bridges()[name]; pa, pb = hb['pa'], hb['pb']
    G = Grid(min(pa[0], pb[0]) - margin, min(pa[1], pb[1]) - margin, max(pa[0], pb[0]) + margin, max(pa[1], pb[1]) + margin)
    d = np.load(os.path.join(RWORK, 'han_corridor.npz'))
    G0 = Grid(float(d['x0']), float(d['z0']), float(d['x1']), float(d['z1']))
    j0 = int((G.z0 - G0.z0) / 5); i0 = int((G.x0 - G0.x0) / 5)
    sl = (slice(j0, j0 + G.nz), slice(i0, i0 + G.nx))
    C = d['C'][sl].copy(); W = d['W'][sl].copy(); L = d['L'][sl].astype(np.float64)
    B = mosaic(base_dir, G).astype(np.float64)
    # 물 마디 수위가 없는 곳 (안 쓰임) 채움
    L = np.where(np.isfinite(L), L, np.nanmedian(L[W]) if W.any() else 0)
    BRall = all_bridge_polys().intersection(box(G.x0 - 50, G.z0 - 50, G.x1 + 50, G.z1 + 50))
    BRd = G.rasterize(BRall.buffer(3)) if not BRall.is_empty else np.zeros(C.shape, bool)
    from shapely.ops import unary_union
    HU = unary_union([v['U'] for v in han_bridges().values()]).intersection(box(G.x0 - 50, G.z0 - 50, G.x1 + 50, G.z1 + 50))
    BRH = G.rasterize(HU.buffer(15)) if not HU.is_empty else np.zeros(C.shape, bool)
    Np = np.load(os.path.join(ROOT, 'data/seoul/ground/work/ngii_pts.npz'))
    m = (Np['x'] > G.x0) & (Np['x'] < G.x1) & (Np['z'] > G.z0) & (Np['z'] < G.z1)
    pts = (Np['x'][m].astype(float), Np['z'][m].astype(float), Np['h'][m].astype(float) - DATUM, Np['kind'][m].astype(int))
    PT = cKDTree(np.c_[pts[0], pts[1]])
    Hd = np.load(os.path.join(ROOT, 'data/seoul/ground/work/hdmap_pts.npz'))
    hm = (Hd['sk'] != 1) & (Hd['x'] > G.x0) & (Hd['x'] < G.x1) & (Hd['z'] > G.z0) & (Hd['z'] < G.z1)
    hd = (Hd['x'][hm].astype(float), Hd['z'][hm].astype(float), Hd['h'][hm].astype(float) - DATUM)
    lines = break_lines()
    t0 = time.time()
    # --- B안 입력: 시설물 면, OSM 물, 항공(이 PC 캐시) ---
    FB, FO, OW = facility_mask(G)
    from river_view import aerial
    AIR = aerial(G.x0, G.z0, G.x1 + 1, G.z1 + 1, res=1.0).astype(np.float32)
    Ag = AIR.mean(2); Am = ndimage.uniform_filter(Ag, 9); Asd = np.sqrt(np.maximum(ndimage.uniform_filter(Ag * Ag, 9) - Am * Am, 0))
    treepx = (AIR[..., 1] > AIR[..., 0] + 8) & (AIR[..., 1] > AIR[..., 2] + 8) & (Asd > 9)
    waterpx = (AIR[..., 0] < 28) & (Asd < 5) & (Ag > 5)
    def air_node(Mpx):                                         # 1 m 화소 → 5 m 마디 비율
        f = ndimage.uniform_filter(Mpx.astype(np.float32), 5)
        jj_, ii_ = np.mgrid[0:G.nz, 0:G.nx]; return f[np.clip(jj_ * 5, 0, f.shape[0] - 1), np.clip(ii_ * 5, 0, f.shape[1] - 1)]
    WATf = air_node(waterpx)
    # NGII 물이지만 넓은 물 가장자리에서 OSM 물이 아니고 항공이 땅(물 화소 < 30 %)인 마디 → 땅 (방화 남쪽 같은 곳)
    Wo_ = ndimage.binary_opening(W, np.ones((11, 11), bool)); core_ = ndimage.binary_erosion(Wo_, iterations=8)
    # 물길 선 (OSM waterway·NGII 하천 중심선 E002) 이 지나는 좁은 물은 실제 물길 → 그대로 물
    osl = json.load(open(os.path.join(RWORK, 'osm-river.json'), encoding='utf8'))['lines']
    sl_ = [np.asarray(l['pts']) for l in osl if 'waterway' in l['tags'] and len(l['pts']) >= 2]
    sl_ = [P for P in sl_ if not (P[:, 0].max() < G.x0 or P[:, 0].min() > G.x1 or P[:, 1].max() < G.z0 or P[:, 1].min() > G.z1)]
    for k_, g_, a_ in c5k('N3L_E0020000'):
        for P in g_:
            if len(P) >= 2 and not (P[:, 0].max() < G.x0 or P[:, 0].min() > G.x1 or P[:, 1].max() < G.z0 or P[:, 1].min() > G.z1): sl_.append(P)
    STREAM = ndimage.binary_dilation(G.draw_lines(sl_), iterations=2) if sl_ else np.zeros(W.shape, bool)
    dry = W & ~OW & ~core_ & (WATf < 0.3) & ~(ndimage.binary_dilation(OW, iterations=1)) & ~STREAM   # 넓은 물 가장자리·물길 선 없는 좁은 물만
    ld_, nd_ = ndimage.label(dry); szd = ndimage.sum(dry, ld_, range(1, nd_ + 1)); dry &= np.isin(ld_, np.nonzero(szd >= 8)[0] + 1)   # 8 마디(200 m²) 넘는 덩이만
    W = W & ~dry; C = C | dry
    # 표고점 분류 (이유별 개수)
    px_, pz_, ph_, pk_ = pts
    jj_, ii_ = G.ij(px_, pz_); ok_ = G.inside(jj_, ii_)
    reason = np.full(len(px_), '', object)
    inC = np.zeros(len(px_), bool); inC[ok_] = C[jj_[ok_], ii_[ok_]]
    fb = np.zeros(len(px_), bool); fb[ok_] = FB[jj_[ok_], ii_[ok_]]
    fo = np.zeros(len(px_), bool); fo[ok_] = FO[jj_[ok_], ii_[ok_]]
    br_ = np.zeros(len(px_), bool); br_[ok_] = BRd[jj_[ok_], ii_[ok_]]
    reason[fb] = 'facility: 1:5,000 건물'; reason[~fb & fo] = 'facility: OSM 건물·구조물·주차·무대'; reason[(reason == '') & br_] = 'bridge deck'
    drop = (reason != '') & inC
    spot_drops = [dict(lat=round(float(ll(x, z)[0]), 5), lon=round(float(ll(x, z)[1]), 5), EL=round(float(h + DATUM), 2), reason=r) for x, z, h, k, r in zip(px_[drop], pz_[drop], ph_[drop], pk_[drop], reason[drop]) if k == 1]
    keep_ = ~((reason != '') & inC)
    pts = (px_[keep_], pz_[keep_], ph_[keep_], pk_[keep_])
    sp = pts[3] == 1
    SX, SZ, SH = pts[0][sp], pts[1][sp], pts[2][sp]
    sj, si = G.ij(SX, SZ); TREEf = air_node(treepx)
    STREE = [bool(G.inside(a, b) and TREEf[a, b] > 0.5) for a, b in zip(sj, si)]
    RINGS = []
    for h, P in contour_rings():
        if P[:, 0].min() < G.x0 or P[:, 0].max() > G.x1 or P[:, 1].min() < G.z0 or P[:, 1].max() > G.z1: continue
        RINGS.append((P.astype(np.float64), h - DATUM))
    WALL = G.draw_lines([P for P, top in lines if top is None and not (P[:, 0].max() < G.x0 or P[:, 0].min() > G.x1 or P[:, 1].max() < G.z0 or P[:, 1].min() > G.z1)], width_px=5)
    NEW, aux = build(G, C, W, L, B, pts, hd, BRd, BRH, lines, WALL, RINGS, (SX, SZ, SH, STREE))
    lm = G.draw_lines([P for P, top in lines if not (P[:, 0].max() < G.x0 or P[:, 0].min() > G.x1 or P[:, 1].max() < G.z0 or P[:, 1].min() > G.z1)])
    Ce = aux['C']
    from scipy.spatial import cKDTree as _KD
    DATA = (_KD(np.c_[np.r_[pts[0], hd[0]], np.r_[pts[1], hd[1]]]), np.r_[pts[0], hd[0]], np.r_[pts[1], hd[1]], np.r_[pts[2], hd[2] - ROAD_LIFT])
    hj_, hi_ = G.ij(hd[0], hd[1]); okh_ = G.inside(hj_, hi_); okh_[okh_] = C[hj_[okh_], hi_[okh_]]
    HX, HZ, HY = hd[0][okh_], hd[1][okh_], hd[2][okh_] - ROAD_LIFT
    trs = transects(G, Ce, W, aux['dW'])
    EDGE = 250.0                                              # 창 가장자리 (창 틀을 닻으로 둔 자리) 근처 횡단선은 검사에서 뺌
    trs = [P for P in trs if P[:, 0].min() > G.x0 + EDGE and P[:, 0].max() < G.x1 - EDGE and P[:, 1].min() > G.z0 + EDGE and P[:, 1].max() < G.z1 - EDGE]
    Zs = G.sample(NEW.astype(np.float64), SX, SZ); Pfs = G.sample(aux['Pf'], SX, SZ); Ss = G.sample(np.where(aux['C'], NEW - aux['corrS'], NEW).astype(np.float64), SX, SZ)
    sjj, sii = G.ij(SX, SZ); okk = G.inside(sjj, sii)
    inCe = np.zeros(len(SX), bool); inCe[okk] = aux['C'][sjj[okk], sii[okk]]
    anc = np.zeros(len(SX), bool); anc[okk] = aux['anchor'][sjj[okk], sii[okk]]
    onpl = inCe & (np.abs(Ss - Pfs) < 0.05)
    mtop = inCe & (G.sample(aux['corrS'].astype(np.float64), SX, SZ) > 0.3)
    cls = np.where(~inCe, np.where(anc, 'HD 노면 닻 (base)', '회랑 밖'), np.where(mtop, '둔덕 꼭대기', np.where(onpl, np.where(np.abs(SH - Zs) <= 0.5, '판 (맞춤에 씀)', np.where(SH > Zs, '판보다 0.5 m 넘게 높음 — 근거 없어 뺌', '판보다 0.5 m 넘게 낮음 — 뺌')), '호안·제방 비탈')))
    spotsRep = dict(byClass={c: int((cls == c).sum()) for c in sorted(set(cls))}, dropped={r: sum(1 for d_ in spot_drops if d_['reason'] == r) for r in sorted(set(d_['reason'] for d_ in spot_drops))},
                    plateResid=dict(n=int((onpl & ~mtop & (np.abs(SH - Zs) <= 0.5)).sum()), med_abs=round(float(np.median(np.abs((SH - Zs)[onpl & ~mtop & (np.abs(SH - Zs) <= 0.5)]))), 3) if (onpl & ~mtop & (np.abs(SH - Zs) <= 0.5)).any() else None),
                    plateResidAll=round(float(np.median(np.abs((SH - Zs)[onpl & ~mtop]))), 3) if (onpl & ~mtop).any() else None,
                    moundTopResid=round(float(np.median(np.abs((SH - Zs)[mtop]))), 3) if mtop.any() else None, droppedList=spot_drops[:200])
    mt = [abs(float(G.sample(NEW.astype(np.float64), [m_['x']], [m_['z']])[0]) - m_['top']) for m_ in aux['mounds'] if m_.get('x') is not None]
    spotsRep['moundTopResidByTopSpot'] = dict(n=len(mt), med_abs=round(float(np.median(mt)), 3) if mt else None, max_abs=round(float(np.max(mt)), 3) if mt else None)
    # 판 RMS: 공원(판 덩이)마다 둔치 갈래 마디에 평면 맞춤 (다리 밑 보간·둔덕·비탈 빼고)
    plist = []
    lab2, n2 = ndimage.label(aux['C'] & (aux['BRANCH'] == 1) & ~aux['bridgeFill'], np.ones((3, 3), bool))
    for k2, sl2 in enumerate(ndimage.find_objects(lab2), 1):
        mm2 = lab2[sl2] == k2
        if mm2.sum() * 25 < 1e4: continue
        j2, i2 = np.nonzero(mm2); j2 = j2 + sl2[0].start; i2 = i2 + sl2[1].start
        xx2 = G.x0 + i2 * 5.0; zz2 = G.z0 + j2 * 5.0; yy2 = NEW[j2, i2].astype(np.float64)
        A2 = np.c_[np.ones(len(xx2)), xx2 - xx2.mean(), zz2 - zz2.mean()]; c2, *_ = np.linalg.lstsq(A2, yy2, rcond=None)
        la2, lo2 = ll(xx2.mean(), zz2.mean()); plist.append(dict(lat=round(float(la2), 5), lon=round(float(lo2), 5), area_ha=round(len(xx2) * 25 / 1e4, 2), rms=round(float(np.sqrt(np.mean((yy2 - A2 @ c2) ** 2))), 3)))
    rep_pl = dict(n=len(plist), rms_max=max([q['rms'] for q in plist], default=0), over01=[q for q in plist if q['rms'] > 0.1])
    rep = dict(bridge=name, platesByPark=rep_pl, spots=spotsRep, mounds=aux['mounds'], dryNgiiWaterNodes=int(dry.sum()), base=base_dir, baseHash=base_hash(base_dir), window=[G.x0, G.z0, G.x1, G.z1], corridorNodes=int(C.sum()), buildS=round(time.time() - t0, 1),
               hdUsedForJoins=aux['hdUsed'], parks=aux['parks'])
    prev = None
    pv = os.path.join(RWORK, 'han_v2_grid.npz')
    if os.path.exists(pv):
        q = np.load(pv); Gp = Grid(float(q['x0']), float(q['z0']), float(q['x1']), float(q['z1']))
        pj = int((G.z0 - Gp.z0) / 5); pi = int((G.x0 - Gp.x0) / 5)
        if pj >= 0 and pi >= 0 and pj + G.nz <= Gp.nz and pi + G.nx <= Gp.nx:
            prev = q['NEW'][pj:pj + G.nz, pi:pi + G.nx].astype(np.float64)
    S0 = np.where(C, NEW - aux['corrS'] - aux['corr'], NEW).astype(np.float64)        # 자료 기복·HD 이음 빼고 (순수 단면)
    for key, Z in (('base', B), ('v2', prev), ('sect0', S0), ('sect', NEW.astype(np.float64))):
        if Z is None: continue
        c, over, saw = check_surface(G, Z, Ce, W, trs, lm, DATA, ndimage.binary_dilation(aux['corrS'] > 0.05, iterations=2) if key == 'sect' else None, aux['BRANCH'] if key == 'sect' else aux['BRANCH0'] if key == 'sect0' else None)
        rep[key] = dict(checks=c, plates=plates_check(G, Z, Ce, W, aux['dW'], aux['dO'], PT), resid=resid(G, Z, np.r_[aux['AX'][aux['AK'] != 2], HX], np.r_[aux['AZ'][aux['AK'] != 2], HZ], np.r_[aux['AH'][aux['AK'] != 2], HY], np.r_[aux['AK'][aux['AK'] != 2], np.full(len(HX), 2)]),
                        overshootWorst=sorted(over, key=lambda o: -o[2])[:8], sawWorst=sorted(saw, key=lambda o: -o[2])[:8])
    O = ~C & ~W & ~aux['band']
    rep['bankBandNodes'] = int(aux['band'].sum())
    rep['outsideMaxAbsChange'] = round(float(np.max(np.abs(NEW[O] - B[O]))), 6)
    gp = os.path.join(RWORK, f'sect-{tag}.npz')
    sv = dict(NEW=NEW, B=B.astype(np.float32), L=L.astype(np.float32), C=C | aux['band'], W=W, x0=G.x0, z0=G.z0, x1=G.x1, z1=G.z1)
    if prev is not None: sv['PREV'] = prev.astype(np.float32)
    sv['S0'] = S0.astype(np.float32); sv['BR0'] = aux['BRANCH0']; sv['BR'] = aux['BRANCH']; sv['CE'] = aux['C']; sv['PF'] = aux['Pf']; sv['ZUP'] = aux['ZUP']; sv['ZDN'] = aux['ZDN']; sv['REV'] = aux['REV']
    np.savez_compressed(gp, **sv)
    os.makedirs(OUT, exist_ok=True)
    json.dump(rep, open(os.path.join(OUT, f'sect-{tag}.json'), 'w', encoding='utf8'), ensure_ascii=False, indent=1)
    from river_xsec import run as xrun
    xrun(os.path.join(OUT, f'sect-{tag}.png'), gp, [f'{pa[0]:.0f},{pa[1]:.0f},{pb[0]:.0f},{pb[1]:.0f},{name} 옆 40 m (북→남)'])
    s = {k: rep[k]['checks'] | {'plateP50': rep[k]['plates']['rms_p50'], 'uns': rep[k]['plates']['unsupportedOver03'], 'spot': rep[k]['resid'].get('spot', {}).get('med_abs'), 'spotP95': rep[k]['resid'].get('spot', {}).get('p95_abs'), 'hd': rep[k]['resid'].get('hdRoad', {}).get('med_abs')} for k in ('base', 'v2', 'sect0', 'sect') if k in rep}
    print(json.dumps(dict(bridge=name, **s, outside=rep['outsideMaxAbsChange']), ensure_ascii=False))
    return rep


if __name__ == '__main__':
    if sys.argv[1] == 'window':
        for nm in sys.argv[2].split(','):
            window_run(nm, sys.argv[3], (sys.argv[4] + '-' + nm) if len(sys.argv) > 4 else nm)

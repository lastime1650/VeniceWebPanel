# 한강 회랑 지형 v2 (terrain-river, 2026-12-14): 회랑 안을 "자료 + 꺾임선 + 매끈함 최소" 로 다시 푼다 (terrain-core dtm2.py 의 연산자를 그대로 씀).
#   미지수: 회랑 땅 마디. 고정: 물 마디 = 관리 수위 (물가선 = 수위), 회랑 밖 땅 = base (둑마루·도시 쪽과 턱 없이).
#   자료: NGII 표고점(σ 0.1)·등고선 꼭짓점(σ 0.4) 중 회랑 땅 위, 다리 면 밖. 로버스트(Huber) 두 번.
#   꺾임: 1:5,000 옹벽(끊김)·법면·제방(꺾임) + 물가선(꺾임: 호안이 수면에서 꺾여 올라감).
#   자료 없는 둔치는 곡률 최소 = 평면 → 물결이 생기지 않는다.
#   물 마디: 한강 표준 단면 (수위 − 0.5 → 20 m 안쪽부터 수위 − 4, inferred).
#  python -I -X utf8 scripts/seoul/terrain/river_solve.py han <base_dir> <out_dir>
import sys, os, json, time, math
import numpy as np
from scipy import ndimage, sparse
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from river_common import *
import dtm2                                     # terrain-core 연산자 (읽기만)
from river_build import write_tiles

SIG_FIX = 0.02
BLK = 1000; PAD = 200
SIG_SPOT, SIG_CONT = dtm2.SIG_SPOT, dtm2.SIG_CONT
TAU2_RIVER = float(os.environ.get('RIVER_TAU2', dtm2.TAU2))   # 회랑 박판 세기 (작을수록 매끈). 시험값은 로그에


SIG_HD = dtm2.SIG_HD; ROAD_LIFT = dtm2.ROAD_LIFT


def solve_block(gx0, gz0, nx, nz, Cb, Wb, Lb, Bb, BRb, px, pz, ph, pk, walls, kinks, hd=None):
    N = nx * nz
    fixed = ~Cb
    val = np.where(Wb, Lb, Bb).astype(np.float64)
    val = np.where(np.isfinite(val), val, np.nanmedian(Lb))
    wfix = np.where(fixed, 1 / SIG_FIX ** 2, 1e-6)
    wcx, wcz = dtm2.cut_edges(walls, gx0, gz0, nx, nz); kcx, kcz = dtm2.cut_edges(kinks, gx0, gz0, nx, nz)
    # 물가선 꺾임: 물↔땅 이음
    kcx[:, :-1] |= Wb[:, :-1] != Wb[:, 1:]; kcz[:-1, :] |= Wb[:-1, :] != Wb[1:, :]
    _t2 = dtm2.TAU2; dtm2.TAU2 = TAU2_RIVER
    try: Rg = dtm2.reg_matrix(nx, nz, wcx, wcz, kcx, kcz)
    finally: dtm2.TAU2 = _t2
    # 자료: 회랑 땅 위, 다리 면 밖
    ii = np.clip(np.round((px - gx0) / STEP).astype(int), 0, nx - 1); jj = np.clip(np.round((pz - gz0) / STEP).astype(int), 0, nz - 1)
    use = Cb[jj, ii] & ~BRb[jj, ii]
    px, pz, ph, pk = px[use], pz[use], ph[use], pk[use]
    # 지상 HD 노면 (회랑 안 길: 공원 길·노들로 같은 곳) — base 와 1 m 안에서 맞는 점만, 노면 − 0.10 (terrain-core 와 같은 무게)
    if hd is not None and len(hd[0]):
        hx, hz, hh = hd
        hi = np.clip(np.round((hx - gx0) / STEP).astype(int), 0, nx - 1); hj = np.clip(np.round((hz - gz0) / STEP).astype(int), 0, nz - 1)
        bb = Bb[hj, hi]
        ok = Cb[hj, hi] & np.isfinite(bb) & (np.abs(hh - ROAD_LIFT - bb) < 1.0)
        px = np.r_[px, hx[ok]]; pz = np.r_[pz, hz[ok]]; ph = np.r_[ph, hh[ok] - ROAD_LIFT]; pk = np.r_[pk, np.full(int(ok.sum()), 2, pk.dtype)]
    A = dtm2.bilinear_rows(px, pz, gx0, gz0, nx, nz)
    sg = np.where(pk == 2, SIG_HD, np.where(pk == 1, SIG_SPOT, SIG_CONT)); wd = 1 / sg ** 2
    base = Rg + sparse.diags(wfix.ravel()); rhs0 = wfix.ravel() * val.ravel()
    x = val.ravel().copy()
    for it in range(3):
        M = (base + A.T @ sparse.diags(wd) @ A).tocsr(); b = rhs0 + A.T @ (wd * ph)
        x = dtm2.amg_solve(M, b, x, 1e-8)
        r = A @ x - ph
        hub = np.where(np.abs(r) > 3 * sg, 3 * sg / np.maximum(np.abs(r), 1e-9), 1.0)
        hub = np.where(pk == 1, np.where(np.abs(r) > 3.0, 0.2, 1.0), hub)
        hub = np.where(pk == 2, 1.0, hub)
        wd = hub / sg ** 2
    return x.reshape(nz, nx), (px, pz, ph, pk, A @ x - ph)


def run(base_dir, out_dir, corr='han_corridor.npz', tag='han'):
    tag = os.environ.get('RIVER_TAG', tag)
    t0 = time.time()
    d = np.load(os.path.join(RWORK, corr))
    G0 = Grid(float(d['x0']), float(d['z0']), float(d['x1']), float(d['z1']))
    jj, ii = np.nonzero(ndimage.binary_dilation(d['C'], iterations=4))
    G = Grid(G0.x0 + ii.min() * G0.S - 300, G0.z0 + jj.min() * G0.S - 300, G0.x0 + ii.max() * G0.S + 300, G0.z0 + jj.max() * G0.S + 300)
    sj = slice(int((G.z0 - G0.z0) / G.S), int((G.z0 - G0.z0) / G.S) + G.nz); si = slice(int((G.x0 - G0.x0) / G.S), int((G.x0 - G0.x0) / G.S) + G.nx)
    C = d['C'][sj, si].copy(); W = d['W'][sj, si].copy(); L = d['L'][sj, si].astype(np.float64)
    HM = d['HM'][sj, si].copy() if 'HM' in d.files else W.copy()
    B = mosaic(base_dir, G).astype(np.float64)
    lab, n = ndimage.label(W | C); keep = np.unique(lab[C]); W &= np.isin(lab, keep[keep > 0])
    from shapely.ops import unary_union
    BR = G.rasterize(unary_union([p for k, g, a in c5k('N3A_A0070000') for p in [poly_from_rings(g)] if p is not None]).buffer(3))
    Np = np.load(os.path.join(ROOT, 'data/seoul/ground/work/ngii_pts.npz'))
    m = (Np['x'] > G.x0) & (Np['x'] < G.x1) & (Np['z'] > G.z0) & (Np['z'] < G.z1)
    PX, PZ, PH, PK = Np['x'][m].astype(float), Np['z'][m].astype(float), Np['h'][m].astype(float) - DATUM, Np['kind'][m]
    walls, kinks = dtm2.breaklines()
    Hd = np.load(os.path.join(ROOT, 'data/seoul/ground/work/hdmap_pts.npz'))
    hm = (Hd['sk'] != 1) & (Hd['x'] > G.x0) & (Hd['x'] < G.x1) & (Hd['z'] > G.z0) & (Hd['z'] < G.z1)
    HX, HZ, HH = Hd['x'][hm].astype(float), Hd['z'][hm].astype(float), Hd['h'][hm].astype(float) - DATUM; del Hd
    log('grid', G.nx, G.nz, 'corridor', int(C.sum()), 'pts', len(PX))
    acc = np.zeros(C.shape, np.float32); wacc = np.zeros(C.shape, np.float32)
    nb = int(BLK / STEP); npd = int(PAD / STEP)
    blocks = [(bj, bi) for bj in range(0, G.nz - 1, nb) for bi in range(0, G.nx - 1, nb) if C[bj:bj + nb + 1, bi:bi + nb + 1].any()]
    log('blocks', len(blocks))
    resid = []
    for k, (bj, bi) in enumerate(blocks):
        j0 = max(0, bj - npd); i0 = max(0, bi - npd); j1 = min(G.nz, bj + nb + 1 + npd); i1 = min(G.nx, bi + nb + 1 + npd)
        gx0 = G.x0 + i0 * STEP; gz0 = G.z0 + j0 * STEP; nx = i1 - i0; nz = j1 - j0
        sel = (PX >= gx0) & (PX <= gx0 + (nx - 1) * STEP) & (PZ >= gz0) & (PZ <= gz0 + (nz - 1) * STEP)
        h, rr = solve_block(gx0, gz0, nx, nz, C[j0:j1, i0:i1], W[j0:j1, i0:i1], L[j0:j1, i0:i1], B[j0:j1, i0:i1], BR[j0:j1, i0:i1],
                            PX[sel], PZ[sel], PH[sel], PK[sel], walls, kinks,
                            hd=tuple(a[(HX >= gx0) & (HX <= gx0 + (nx - 1) * STEP) & (HZ >= gz0) & (HZ <= gz0 + (nz - 1) * STEP)] for a in (HX, HZ, HH)))
        # 섞음 무게: 가운데 1 km = 1, 덧댐에서 선형으로 0
        jy = np.arange(j0, j1); ix = np.arange(i0, i1)
        wy = np.clip(np.minimum(jy - (bj - npd), (bj + nb + npd) - jy) / npd, 0, 1) if npd else np.ones(len(jy))
        wx = np.clip(np.minimum(ix - (bi - npd), (bi + nb + npd) - ix) / npd, 0, 1) if npd else np.ones(len(ix))
        wgt = np.outer(wy, wx) + 1e-9
        acc[j0:j1, i0:i1] += wgt * h; wacc[j0:j1, i0:i1] += wgt
        px, pz, ph, pk, r = rr
        core = (px >= G.x0 + bi * STEP) & (px < G.x0 + (bi + nb) * STEP) & (pz >= G.z0 + bj * STEP) & (pz < G.z0 + (bj + nb) * STEP)
        resid.append(np.c_[px[core], pz[core], ph[core], pk[core], r[core]])
        if k % 10 == 0: log('block', k, len(blocks), 'iters', dtm2.STATS[-3:])
    S = np.where(wacc > 0, acc / np.maximum(wacc, 1e-12), B).astype(np.float32); del acc, wacc
    # 물 바닥 (inferred): 한강 본류 = 표준 단면 (수위 − 0.5 → 20 m 안쪽 수위 − 4, 2026-12-12 승인), 호수(폭 넓은 고인 물) = 수위 − 0.5 → 15 m 안쪽 − 2.5,
    #  지천 = 수위 − 0.3 → 5 m 안쪽 − 1.0 (얕은 저수로). 어느 경우도 base 땅보다 높이지 않음 (물 안 섬·여울은 회랑 땅이 아님)
    dIn = (ndimage.distance_transform_edt(W) * G.S).astype(np.float32)
    def sst(r):
        t = np.clip(dIn / r, 0, 1); return t * t * (3 - 2 * t)
    wide = ndimage.binary_opening(W & ~HM, np.ones((7, 7), bool))         # 폭 35 m 넘는 지천·호수 물
    Lf = L.astype(np.float32)
    Zw = np.where(HM, Lf - 0.5 - 3.5 * sst(20.0), np.where(wide, Lf - 0.5 - 2.0 * sst(15.0), Lf - 0.3 - 0.7 * sst(5.0)))
    del dIn
    NEW = np.where(W, Zw, np.where(C, S, B)).astype(np.float32)
    MASK = W | C
    R = np.concatenate(resid)
    rb = R[:, 2] - G.sample(np.nan_to_num(B), R[:, 0], R[:, 1])
    def pc(a): return dict(n=int(len(a)), med_abs=round(float(np.median(np.abs(a))), 3), p95_abs=round(float(np.percentile(np.abs(a), 95)), 3)) if len(a) else {}
    rep = dict(method='river_solve v2.1 (dtm2 operators + ground HD road data, water fixed at pool level, crest fixed to base)', corridorNodes=int(C.sum()), waterNodes=int(W.sum()),
               spot=pc(-R[R[:, 3] == 1, 4]), contour=pc(-R[R[:, 3] == 0, 4]), hdRoad=pc(-R[R[:, 3] == 2, 4]), spot_base=pc(rb[R[:, 3] == 1]), contour_base=pc(rb[R[:, 3] == 0]))
    log(json.dumps(rep, ensure_ascii=False))
    # 같은 그림 도구용 저장 (river_build 와 같은 키)
    dW = (ndimage.distance_transform_edt(~W) * G.S).astype(np.float32)
    O = ~C & ~W; dO = (ndimage.distance_transform_edt(~O) * G.S).astype(np.float32)
    lc, _ = ndimage.label(C); touch = np.unique(lc[ndimage.binary_dilation(O, iterations=2) & C]); island = C & ~np.isin(lc, touch)
    np.savez_compressed(os.path.join(RWORK, f'{tag}_v2_grid.npz'), NEW=NEW, B=B.astype(np.float32), MASK=MASK, C=C, W=W, island=island, L=L.astype(np.float32),
                        dW=dW.astype(np.float32), dO=dO.astype(np.float32), x0=G.x0, z0=G.z0, x1=G.x1, z1=G.z1, S=G.S, res=R)
    write_tiles(base_dir, out_dir, G, NEW, MASK, rep, what=f'수변 회랑 {tag} (terrain-river river_solve v2)')
    log('done', round(time.time() - t0), 's')


if __name__ == '__main__':
    if sys.argv[1] == 'han': run(sys.argv[2], sys.argv[3])
    elif sys.argv[1] == 'all': run(sys.argv[2], sys.argv[3], 'all_corridor.npz', 'all')

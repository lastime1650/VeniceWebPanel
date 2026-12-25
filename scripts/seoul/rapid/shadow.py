# 항공 그림자로 높이 재기 (메인 세션 2026-12-11: OSM 에만 있는 40 m 추정 탑·10 m 기본값 큰 업무동의 근거 있는 높이 — 3순위)
#  땅 위 그림자는 정사영이라 바닥 꼴 그대로 해 반대쪽으로 늘어남: 그림자 = 바닥 ⊕ [0, k·h]·d  (d 그림자 방향, k = 1/tan 태양고도)
#  ① 같은 타일의 대장 높이 아는 건물로 d·k 맞춤 ② 대상 건물의 그림자 끝 거리 L → h = L / k
#  그림자 재기: 잘라 낸 항공을 d 가 +x 가 되게 돌리고, 줄마다 바닥 화소에서 오른쪽으로 떨어진 거리 s 별 어두운 비율 p(s) → p 가 0.5 밑으로 떨어지는 s
import math
import numpy as np
import cv2

def _profile(M, gray, dark_thr, p, theta, smax_m):
    """바닥 p, 방향 theta(라디안, 지도 x 동·z 남 기준)로 s(m) 별 어두운 비율 (s 0.5 m 칸)"""
    res = M.res
    x0, z0, x1, z1 = p.bounds
    pad = smax_m + 4
    c, r = M.px([x0 - pad, x1 + pad], [z0 - pad, z1 + pad])
    H, W = gray.shape
    c0, c1, r0, r1 = int(max(0, min(c))), int(min(W, max(c))), int(max(0, min(r))), int(min(H, max(r)))
    if c1 - c0 < 10 or r1 - r0 < 10 or not M.have[r0:r1, c0:c1].all(): return None
    g = gray[r0:r1, c0:c1]
    m = np.zeros(g.shape, np.uint8)
    cc, rr = M.px(*np.asarray(p.exterior.coords).T)
    cv2.fillPoly(m, [np.stack([cc - c0, rr - r0], 1).round().astype(np.int32)], 1)
    h, w = g.shape
    # 화소 축: 열 +x(동), 행 +z(남) → 방향 theta 를 +x 로 돌림
    A = cv2.getRotationMatrix2D((w / 2, h / 2), math.degrees(theta), 1.0)
    big = int(math.ceil(math.hypot(w, h)))
    A[0, 2] += (big - w) / 2; A[1, 2] += (big - h) / 2
    gr = cv2.warpAffine(g, A, (big, big), flags=cv2.INTER_NEAREST, borderValue=255)
    mr = cv2.warpAffine(m, A, (big, big), flags=cv2.INTER_NEAREST, borderValue=0)
    vr = cv2.warpAffine(np.ones_like(m), A, (big, big), flags=cv2.INTER_NEAREST, borderValue=0)
    rows = np.nonzero(mr.any(1))[0]
    if len(rows) < 3: return None
    nS = int(smax_m / res)
    dark = np.zeros(nS); tot = np.zeros(nS)
    for y in rows:
        xs = np.nonzero(mr[y])[0]
        e = xs.max()            # 이 줄 바닥의 그림자 쪽 끝
        seg = slice(e + 1, min(big, e + 1 + nS))
        gg = gr[y, seg]; vv = vr[y, seg] > 0
        n = len(gg)
        tot[:n] += vv; dark[:n] += (gg < dark_thr) & vv
    with np.errstate(invalid='ignore', divide='ignore'):
        pr = np.where(tot >= 3, dark / np.maximum(tot, 1), np.nan)
    return pr

def shadow_len(M, gray, dark_thr, p, theta, smax_m=160, need=0.5, start_m=12.0):
    """그림자 길이 (m): p(s) 를 3 m 창으로 고른 값이 바닥 가장자리 start_m 안에서 need 를 넘기 시작해(s0) 다시 밑으로 떨어지는 곳(s1)까지, s1 - s0.
    시작 틈: OSM 바닥이 사진과 몇 m 어긋나거나 볕 든 벽이 땅을 가림 (개포 OSM 탑: 첫 5 m 밝고 그다음 40~100 m 어두움)"""
    pr = _profile(M, gray, dark_thr, p, theta, smax_m)
    if pr is None: return None
    k = max(1, int(round(3.0 / M.res)))
    v = np.nan_to_num(pr, nan=0.0)
    sm = np.convolve(v, np.ones(k) / k, mode='valid')     # sm[i] = v[i .. i+k-1] 평균
    if len(sm) < 2 * k: return None
    i0 = int(start_m / M.res)
    up = np.nonzero(sm[:i0] >= need)[0]
    if not len(up): return None
    s0 = int(up[0])
    below = np.nonzero(sm[s0:] < need)[0]
    if not len(below): return None
    return float(below[0] * M.res)

def calibrate(M, gray, known, dark_thr):
    """known: [(바닥, 높이)] → (theta, k, 흩어짐, 점수, 쓴 수) 또는 None. 15° 간격으로 훑고 가장 좋은 곳 ±10° 를 5° 로.
    각 방향에서 L/h 의 중앙 k, 흩어짐(중앙 절대편차/k)이 작고 잰 건물이 많은 방향"""
    def one(deg):
        th = math.radians(deg)
        rs = []
        for p, h in known:
            L = shadow_len(M, gray, dark_thr, p, th, smax_m=min(200, 2.2 * h + 10))
            if L is not None and L > 2: rs.append(L / h)
        if len(rs) < max(4, 0.3 * len(known)): return None
        rs = np.array(rs); k = float(np.median(rs))
        if k < 0.2 or k > 2.0: return None
        spread = float(np.median(np.abs(rs - k)) / k)
        return (th, k, spread, spread - 0.3 * len(rs) / len(known), len(rs))
    cand = [c for c in (one(d) for d in range(0, 360, 15)) if c]
    if not cand: return None
    b0 = min(cand, key=lambda c: c[3]); d0 = int(round(math.degrees(b0[0])))
    fine = [c for c in (one(d) for d in (d0 - 10, d0 - 5, d0 + 5, d0 + 10)) if c] + [b0]
    return min(fine, key=lambda c: c[3])

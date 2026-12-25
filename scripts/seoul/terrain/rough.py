# 100 m 칸마다 평면 추세를 뺀 거칠기 RMS (평지 = 평면 기울기 < 3 %). 배열 → dict
import numpy as np
def rough(h, st=5.0, cell=100.0):
    k = int(cell / st); nz, nx = h.shape; out = []
    jj, ii = np.mgrid[0:k + 1, 0:k + 1]; A = np.c_[ii.ravel() * st, jj.ravel() * st, np.ones(ii.size)]
    pinv = np.linalg.pinv(A)
    for j in range(0, nz - k, k):
        for i in range(0, nx - k, k):
            b = h[j:j + k + 1, i:i + k + 1].ravel()
            if np.isnan(b).any(): continue
            c = pinv @ b; r = b - A @ c; out.append((np.hypot(c[0], c[1]), np.sqrt((r * r).mean()), np.abs(r).max()))
    return np.array(out)
def summary(h, st=5.0):
    R = rough(h, st); f = R[:, 0] < 0.03
    if not f.any(): return {'flatCells': 0}
    return {'flatCells': int(f.sum()), 'rmsP50': round(float(np.median(R[f, 1])), 3), 'rmsP95': round(float(np.percentile(R[f, 1], 95)), 3), 'over015': int((R[f, 1] > 0.15).sum()), 'maxDevP95': round(float(np.percentile(R[f, 2], 95)), 2)}
if __name__ == '__main__':
    import sys, os
    sys.path.insert(0, os.path.dirname(__file__)); from hillshade import grid
    W = np.load(sys.argv[1]); h3 = W['h']; x0, z0 = float(W['x0']), float(W['z0']); nz, nx = h3.shape
    h2 = grid(sys.argv[2] if len(sys.argv) > 2 else 'public/seoul-ground', x0, z0, x0 + (nx - 1) * 5, z0 + (nz - 1) * 5, 1)
    print('v2', summary(h2)); print('v3', summary(h3))

def bumps(h, x0, z0, dpts, st=5.0, thr=0.3, r_ring=25.0, r_data=10.0):
    """자료 없는 혹·웅덩이: 15 m 창 국소 극값이면서 반경 25 m 고리 평균과 thr 넘게 다르고, 10 m 안에 자료점(dpts Nx2)이 없는 마디. 평지(기울기 < 3 %)만 → [(x, z, dh)]"""
    from scipy import ndimage
    from scipy.spatial import cKDTree
    k = int(r_ring / st); yy, xx = np.mgrid[-k:k + 1, -k:k + 1]; ring = (np.hypot(xx, yy) <= k) & (np.hypot(xx, yy) > k - 1.5)
    rm = ndimage.convolve(h, ring / ring.sum(), mode='nearest'); d = h - rm
    sl = np.hypot(*np.gradient(ndimage.gaussian_filter(h, 8), st))          # 40 m 매끈한 기울기
    rng = ndimage.maximum_filter(h, 2 * k + 1) - ndimage.minimum_filter(h, 2 * k + 1)   # 둘레 50 m 높이 폭: 산꼭대기·골짜기는 평지가 아님
    sl = np.where(rng > 3.0, 1.0, sl)
    mx = ndimage.maximum_filter(h, 3) == h; mn = ndimage.minimum_filter(h, 3) == h
    c = ((d > thr) & mx | (d < -thr) & mn) & (sl < 0.02)
    c[:k, :] = c[-k:, :] = False; c[:, :k] = c[:, -k:] = False      # 창 가장자리 빼고
    j, i = np.nonzero(c); X = x0 + i * st; Z = z0 + j * st
    if len(dpts) and len(X):
        dd = cKDTree(dpts).query(np.c_[X, Z], distance_upper_bound=r_data)[0]; keep = ~np.isfinite(dd)
    else: keep = np.ones(len(X), bool)
    return [(float(a), float(b), round(float(e), 2)) for a, b, e in zip(X[keep], Z[keep], d[j, i][keep])]

def spot_extrema(h, x0, z0, spots, cont, hd, st=5.0, thr=0.15):
    """외톨이 표고점 자리 극값 (오케스트레이터 2026-12-14): 평지(40 m 매끈 기울기 < 3 %)에서 표고점 15 m 안 마디 중 15 m 원판의 최댓값·최솟값이면서
    50 m 창 평면 대비 thr 넘게 벗어난 것. 그 표고점 15 m 안에 등고선 꼭짓점과 HD 점이 둘 다 있으면 예외(두 원천이 받침). → [(x, z, dev)]"""
    from scipy import ndimage
    from scipy.spatial import cKDTree
    nz, nx = h.shape; sl = np.hypot(*np.gradient(ndimage.gaussian_filter(h, 8), st))
    k3 = int(15 / st); yy, xx = np.mgrid[-k3:k3 + 1, -k3:k3 + 1]; disc = np.hypot(xx, yy) <= k3
    mx = ndimage.maximum_filter(h, footprint=disc); mn = ndimage.minimum_filter(h, footprint=disc)
    k5 = int(25 / st); jj, ii = np.mgrid[-k5:k5 + 1, -k5:k5 + 1]; A = np.c_[ii.ravel(), jj.ravel(), np.ones(ii.size)]; pinv = np.linalg.pinv(A)
    ct = cKDTree(cont) if len(cont) else None; htr = cKDTree(hd) if len(hd) else None; out = []
    for sx, sz in spots:
        fi = (sx - x0) / st; fj = (sz - z0) / st; i = int(round(fi)); j = int(round(fj))
        if i < k5 or j < k5 or i >= nx - k5 or j >= nz - k5 or sl[j, i] >= 0.03: continue
        if ct is not None and htr is not None and ct.query_ball_point([sx, sz], 15, return_length=True) > 0 and htr.query_ball_point([sx, sz], 15, return_length=True) > 0: continue
        win = h[j - k5:j + k5 + 1, i - k5:i + k5 + 1]
        if win.max() - win.min() > 2.0: continue                                   # 50 m 창 높이 폭 2 m 넘으면 평지 아님 (비탈·축대·매립지 가장자리)
        c = pinv @ win.ravel(); dev = h[j - k3:j + k3 + 1, i - k3:i + k3 + 1] - (c[0] * xx + c[1] * yy + c[2])
        e = np.where(disc, dev, 0); a = np.unravel_index(np.argmax(np.abs(e)), e.shape); hv = h[j - k3 + a[0], i - k3 + a[1]]
        if abs(e[a]) > thr and (hv >= mx[j - k3 + a[0], i - k3 + a[1]] - 1e-6 or hv <= mn[j - k3 + a[0], i - k3 + a[1]] + 1e-6):
            out.append((float(sx), float(sz), round(float(e[a]), 2)))
    return out

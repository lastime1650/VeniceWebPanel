# 항공(스마트서울맵 0.25 m)에서 교량 신축이음 찾기: 축을 따라 가로 띠 평균 밝기의 봉우리 → 교각 자리 (이음은 교각 위)
import sys, os, numpy as np
os.environ.setdefault('AIR_RATE', '2')   # 메인 조건: 초당 2 요청 이하 (air.py 가 읽기 전에)
sys.path.insert(0, 'C:/VeniceWeb/scripts/seoul/rapid')
from scipy.signal import find_peaks
from scipy.ndimage import map_coordinates, uniform_filter1d
_M = {}
def mosaic(b):
    from air import Mosaic
    k = tuple(round(v, -1) for v in b)
    if k not in _M: _M[k] = Mosaic(14, *b, fetch=True)
    return _M[k]
def joints(spine, hw, offs=(0.0,)):
    """spine: shapely LineString (지도 좌표), hw: 띠 반폭 → 이음 자리 (축 거리 m) 목록"""
    x0, z0, x1, z1 = spine.buffer(hw + 20).bounds
    M = mosaic((x0, z0, x1, z1))
    g = M.img.astype(np.float32).mean(2)
    L = spine.length
    ss = np.arange(0, L, 0.25)
    P = np.array([spine.interpolate(s).coords[0] for s in ss])
    T = np.gradient(P, axis=0); T /= np.linalg.norm(T, axis=1, keepdims=True) + 1e-9
    N = np.c_[T[:, 1], -T[:, 0]]
    out = []
    for off in offs:
        prof = np.zeros(len(ss)); cnt = 0
        for u in np.arange(-hw, hw + 0.01, 0.5):
            Q = P + N * (u + off)
            c, r = M.px(Q[:, 0], Q[:, 1])
            v = map_coordinates(g, [r, c], order=1, mode='nearest')
            prof += v; cnt += 1
        prof /= cnt
        base = uniform_filter1d(prof, 81, mode='nearest')
        d = prof - base
        pk, pr = find_peaks(d, height=max(12, np.percentile(d, 99) * 0.5), distance=40)   # ≥ 10 m 떨어짐
        out.append([(float(ss[i]), float(d[i])) for i in pk])
    return out

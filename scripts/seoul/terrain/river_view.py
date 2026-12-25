# terrain-river 검토 그림: 항공 정사영상(스마트서울맵, 이 PC 캐시) 위에 NGII 수계·제방·법면·옹벽 선, 지상 HD 차로, 회랑 마스크
#  python -I -X utf8 scripts/seoul/terrain/river_view.py <out.png> x0 z0 x1 z1 [level=13] [corr.npz]
#  그림은 refs/terrain/river/ (이 PC 전용, 항공 사진은 배포 안 함)
import sys, os
import numpy as np
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'rapid'))
from river_common import *
import matplotlib; matplotlib.use('Agg'); import matplotlib.pyplot as plt
plt.rcParams['font.family'] = 'Malgun Gothic'; plt.rcParams['axes.unicode_minus'] = False

_L = {}
def layer(code):
    if code not in _L: _L[code] = c5k(code)
    return _L[code]


def aerial(x0, z0, x1, z1, res=1.0, level=13):
    """항공 모자이크를 지도 격자(res m) 로: 타일을 읽으며 바로 줄여 붙임 (큰 창도 메모리 작게). 없는 타일은 받지 않음 (캐시만)"""
    import air
    from PIL import Image
    s_m = air.tile_m(level); px_m = s_m / 256
    f = max(1, int(res / px_m))                       # 타일 줄임 배율
    rx, ry = air.tiles_for(level, x0, z0, x1, z1)
    n = 256 // f
    img = np.zeros((len(ry) * n, len(rx) * n, 3), np.uint8)
    for a, tx in enumerate(rx):
        for b, ty in enumerate(ry):
            t = air.get_tile(level, tx, ty, fetch=os.environ.get('RV_FETCH', '0') == '1')
            if t is None: continue
            if f > 1: t = t[:n * f, :n * f].reshape(n, f, n, f, 3).mean(axis=(1, 3)).astype(np.uint8)
            r = (ry.stop - 1 - ty) * n
            img[r:r + n, a * n:(a + 1) * n] = t
    west = air.E0 + rx.start * s_m; north = air.N0 + ry.stop * s_m; rr = s_m / n
    xs = np.arange(x0, x1, res); zs = np.arange(z0, z1, res)
    X, Z = np.meshgrid(xs, zs)
    E, N = air.local_to_en(X, Z)
    c = np.clip(np.round((np.asarray(E) - west) / rr).astype(int), 0, img.shape[1] - 1); r = np.clip(np.round((north - np.asarray(N)) / rr).astype(int), 0, img.shape[0] - 1)
    return img[r, c]


def draw(ax, x0, z0, x1, z1, corr=None, lines=True):
    def inb(g): return any((P[:, 0].max() > x0) & (P[:, 0].min() < x1) & (P[:, 1].max() > z0) & (P[:, 1].min() < z1) for P in g)
    if corr is not None:
        d = np.load(corr); G = Grid(float(d['x0']), float(d['z0']), float(d['x1']), float(d['z1']))
        j0, i0 = G.ij(x0, z0); j1, i1 = G.ij(x1, z1)
        for key, col in (('C', (1, .55, 0, .28)), ('W', (0, .3, 1, .18)), ('BAR', (1, 0, 0, .5))):
            if key not in d.files: continue
            m = d[key][j0:j1, i0:i1]
            rgba = np.zeros(m.shape + (4,)); rgba[m] = col
            ax.imshow(rgba, extent=(x0, x1, z1, z0), interpolation='nearest')
    if not lines: return
    for k, g, r in layer('N3A_E0032111'):
        if inb(g):
            for P in g: ax.plot(P[:, 0], P[:, 1], color='#3af', lw=.8)
    for k, g, r in layer('N3L_C0050000'):
        if inb(g):
            for P in g: ax.plot(P[:, 0], P[:, 1], color='r' if r['UDDI'] == 'BKU001' else 'orange', lw=1.1)
    for k, g, r in layer('N3L_F0030000'):
        if inb(g):
            for P in g: ax.plot(P[:, 0], P[:, 1], color='lime' if r['UDDI'] == 'SJU001' else 'olive', lw=.8, ls='--')
    for k, g, r in layer('N3L_F0040000'):
        if inb(g):
            for P in g: ax.plot(P[:, 0], P[:, 1], color='magenta', lw=.6)


if __name__ == '__main__':
    out = sys.argv[1]; x0, z0, x1, z1 = map(float, sys.argv[2:6])
    level = int(sys.argv[6]) if len(sys.argv) > 6 else 13
    corr = sys.argv[7] if len(sys.argv) > 7 else None
    res = max(0.5, (x1 - x0) / 3000)
    img = aerial(x0, z0, x1, z1, res, level)
    w = 16; fig, ax = plt.subplots(figsize=(w, w * (z1 - z0) / (x1 - x0)))
    ax.imshow(img, extent=(x0, x1, z1, z0))
    draw(ax, x0, z0, x1, z1, corr, lines=os.environ.get('RV_LINES', '1') == '1')
    ax.set_xlim(x0, x1); ax.set_ylim(z1, z0); ax.set_aspect('equal')
    plt.savefig(out, dpi=90, bbox_inches='tight'); print('saved', out)

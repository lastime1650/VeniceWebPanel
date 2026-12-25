"""NGII 공개 DEM 2025 (90 m, EPSG:5179) 8 도엽 → 지도 좌표 표본 (검증·약한 사전값용). terrain-core 2026-12-14"""
import glob, struct, sys, numpy as np
sys.path.insert(0, 'scripts/seoul/terrain'); sys.path.insert(0, 'scripts/seoul/rapid')
import hfa, air
def _mapinfo(raw):
    n, o = struct.unpack_from('<II', raw, 0); p = 8 + n
    ulx, uly = struct.unpack_from('<dd', raw, p + 8); p += 8 + 16
    lrx, lry = struct.unpack_from('<dd', raw, p + 8); p += 8 + 16
    px, py = struct.unpack_from('<dd', raw, p + 8)
    return ulx, uly, lrx, lry, px, py
SHEETS = []
for f in sorted(glob.glob('data/seoul/src/ngii/dem2025/*/*/*.img')):
    a, m = hfa.read(f); ulx, uly, lrx, lry, px, py = _mapinfo(m['mapinfo_raw'])
    a = np.where(a < -100, np.nan, a); SHEETS.append(dict(f=f, a=a, ulx=ulx, uly=uly, px=px, py=py))
def sample(x, z):
    """지도 x(동)·z(남) 배열 → DEM 90 m 쌍선형 높이 (정표고), 밖은 NaN"""
    x = np.atleast_1d(np.asarray(x, float)); z = np.atleast_1d(np.asarray(z, float)); E, N = air.local_to_en(x, z); E = np.asarray(E); N = np.asarray(N)
    out = np.full(len(x), np.nan)
    for s in SHEETS:
        c = (E - s['ulx']) / s['px']; r = (s['uly'] - N) / s['py']; a = s['a']; h, w = a.shape
        ok = (c >= 0) & (r >= 0) & (c < w - 1) & (r < h - 1) & np.isnan(out)
        if not ok.any(): continue
        ci = np.floor(c[ok]).astype(int); ri = np.floor(r[ok]).astype(int); fc = c[ok] - ci; fr = r[ok] - ri
        v = (a[ri, ci] * (1 - fc) + a[ri, ci + 1] * fc) * (1 - fr) + (a[ri + 1, ci] * (1 - fc) + a[ri + 1, ci + 1] * fc) * fr
        out[np.flatnonzero(ok)] = v
    return out
if __name__ == '__main__':
    for s in SHEETS: print(s['f'].split('/')[-1], s['a'].shape, s['ulx'], s['uly'], s['px'])
    # 시험: NGII 표고점과 대조
    P = np.load('data/seoul/ground/work/ngii_pts.npz'); k = np.flatnonzero(P['kind'] == 1)[::50]; v = sample(P['x'][k], P['z'][k]); d = v - P['h'][k]; m = np.isfinite(d)
    print('spots', m.sum(), 'median', np.median(d[m]).round(2), 'p50|d|', np.median(np.abs(d[m])).round(2), 'p95|d|', np.percentile(np.abs(d[m]), 95).round(2))

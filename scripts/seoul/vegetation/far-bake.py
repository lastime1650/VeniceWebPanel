# 먼 산 식생 래스터 (식생 세션): 수관 덮임 + 수관 높이, 40 m 칸 — Backdrop(먼 산 배경)이 '높이로 정한 숲 색' 대신 쓸 자료
#  python -I scripts/seoul/vegetation/far-bake.py <out.png> <out.json> [x0 z0 x1 z1 = -32000 -30000 12000 20000]
#  R = 덮임 (CHM ≥ 2 m 인 1 m 칸 비율, 0..255), G = 수관 높이 p75 (0.25 m 단위, 닫힌 수관은 Copernicus DSM − 지형으로 보정 — trees-bake 와 같음), B = 0
#  원천: Meta/WRI CHM 1 m (CC BY 4.0), Copernicus GLO-30, 공용 지형(seoul-ground). 4 m 표본 → 40 m 칸 (칸당 100 표본)
import sys, os, json, math
import numpy as np
from PIL import Image
OUTP, OUTJ = sys.argv[1], sys.argv[2]
BB = [float(v) for v in sys.argv[3:7]] if len(sys.argv) >= 7 else [-32000, -30000, 12000, 20000]
sys.argv = [sys.argv[0], 'unused'] + [str(v) for v in BB]
src = open(os.path.join(os.path.dirname(__file__), 'trees-bake.py'), encoding='utf8').read().split("# ── 빼는 면: NGII")[0]
exec(compile(src, 'trees-bake-head', 'exec'))   # COG 읽개, chm_at, canopy_top 공유
C, S = 40, 4
nx, nz = int((BB[2] - BB[0]) / C), int((BB[3] - BB[1]) / C)
cov = np.zeros((nz, nx), np.uint8); hh = np.zeros((nz, nx), np.uint8)
k = C // S
for j0 in range(0, nz, 25):   # 1 km 띠씩 (위에서 아래로: CHM 줄 캐시를 이어 씀)
    j1 = min(nz, j0 + 25); z0 = BB[1] + j0 * C
    zs = z0 + (np.arange((j1 - j0) * k) + 0.5) * S
    for i0 in range(0, nx, 25):
        i1 = min(nx, i0 + 25); x0 = BB[0] + i0 * C
        xs = x0 + (np.arange((i1 - i0) * k) + 0.5) * S
        X, Z = np.meshgrid(xs, zs)
        v = chm_at(X, Z).astype(np.float32); v[v < 0] = 0
        # 닫힌 수관 높이 보정 (1 km 타일의 10 m 격자 canopy_top 을 표본점에 맞춤)
        tx, tz = math.floor(x0 / 1000), math.floor(z0 / 1000)
        ct = canopy_top(tx * 1000, tz * 1000)
        ci = np.clip(((X - tx * 1000) / 10).round().astype(int), 0, 100); cj = np.clip(((Z - tz * 1000) / 10).round().astype(int), 0, 100)
        ctv = np.nan_to_num(ct[cj, ci], nan=-1)
        b = v.reshape(j1 - j0, k, i1 - i0, k).transpose(0, 2, 1, 3).reshape(j1 - j0, i1 - i0, k * k)
        cb = ctv.reshape(j1 - j0, k, i1 - i0, k).transpose(0, 2, 1, 3).reshape(j1 - j0, i1 - i0, k * k)
        c = (b >= 2).mean(-1)
        cov[j0:j1, i0:i1] = np.round(c * 255)
        hv = np.where(b >= 2, b, np.nan)
        with np.errstate(all='ignore'):
            h75 = np.nan_to_num(np.nanpercentile(hv, 75, axis=-1), nan=0)
            hc = np.nanmedian(np.where(cb > 0, cb, np.nan), axis=-1)
        h = np.where((c >= 0.6) & np.isfinite(hc), np.clip(np.nan_to_num(hc), h75, 25), h75)
        hh[j0:j1, i0:i1] = np.clip(np.round(h * 4), 0, 255)
    print('row', j0, '/', nz, flush=True)
Image.fromarray(np.stack([cov, hh, np.zeros_like(cov)], -1)).save(OUTP, optimize=True)
json.dump({'v': 1, 'x0': BB[0], 'z0': BB[1], 'cell': C, 'nx': nx, 'nz': nz, 'r': 'canopy cover 0..255 (CHM >= 2 m share of 1 m cells)', 'g': 'canopy height p75 in 0.25 m (closed canopy: Copernicus DSM - terrain, clamped [CHM, 25])',
           'source': 'High Resolution Canopy Height Maps — WRI & Meta, CC BY 4.0 (Maxar imagery); Copernicus DEM GLO-30; NGII terrain'}, open(OUTJ, 'w', encoding='utf8'), ensure_ascii=False)
print(OUTP, nx, nz, 'mean cover', round(cov.mean() / 255, 3))

# NGII 공개 DEM 90 m → GLO 격자(10 m, ground.npy 와 같은 모양·원점) 로 쌍선형 표본 → data/seoul/ground/work/dem90_10m.npy (밖 NaN). dtm2 glo_prior 가 씀
import sys, numpy as np
sys.path.insert(0, 'scripts/seoul/terrain'); import dem90
W = 'data/seoul/ground/work'; X0, Z0, GS = -32000, -30000, 10
GG = np.load(f'{W}/ground.npy', mmap_mode='r'); NZ, NX = GG.shape; out = np.full((NZ, NX), np.nan, np.float32)
xs = X0 + np.arange(NX) * GS
for j in range(0, NZ, 250):
    zz = Z0 + np.arange(j, min(NZ, j + 250)) * GS; X, Z = np.meshgrid(xs, zz)
    out[j:j + len(zz)] = dem90.sample(X.ravel(), Z.ravel()).reshape(X.shape)
np.save(f'{W}/dem90_10m.npy', out); print('dem90_10m', out.shape, 'finite', float(np.isfinite(out).mean()))

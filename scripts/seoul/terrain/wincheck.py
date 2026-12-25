# window npz 검사 한 줄: 잔차(표고점·등고선 2.5 m·HD) + 평지 거칠기 + 자료 없는 혹 (v2 와 나란히)
import numpy as np, sys, os, json
sys.path.insert(0, os.path.dirname(__file__)); from hillshade import grid; from rough import bumps, summary, spot_extrema
from scipy import ndimage
W = np.load(sys.argv[1]); h3 = W['h']; x0, z0 = float(W['x0']), float(W['z0']); nz, nx = h3.shape
h2 = grid(sys.argv[2] if len(sys.argv) > 2 else 'public/seoul-ground', x0, z0, x0 + (nx - 1) * 5, z0 + (nz - 1) * 5, 1)
P = np.load('data/seoul/ground/work/ngii_pts.npz'); H = np.load('data/seoul/ground/work/hdmap_pts.npz')
inw = lambda x, z, e=0: (x > x0 - e) & (x < x0 + (nx - 1) * 5 + e) & (z > z0 - e) & (z < z0 + (nz - 1) * 5 + e)
D = np.r_[np.c_[P['x'], P['z']], np.c_[H['x'], H['z']]]; D = D[inw(D[:, 0], D[:, 1], 50)]
dk_ = ~np.load('data/seoul/ground/work/ngii_drop.npy') if os.path.exists('data/seoul/ground/work/ngii_drop.npy') else np.ones(len(P['x']), bool)
m = inw(P['x'], P['z']) & dk_; x, z, hh, k = P['x'][m], P['z'][m], P['h'][m] - 29.24, P['kind'][m]
mh = inw(H['x'], H['z']) & (H['sk'] != 1); hx, hz, hy = H['x'][mh], H['z'][mh], H['h'][mh] - 29.24 - 0.10
out = {}
spots = np.c_[x[k == 1], z[k == 1]]; cont = np.c_[x[k == 0], z[k == 0]]; hdp = np.c_[hx, hz]
for nm, h in (('v2', h2), ('v3', h3)):
    s = lambda xs, zs: ndimage.map_coordinates(h, [(zs - z0) / 5, (xs - x0) / 5], order=1)
    r = s(x, z) - hh; best = np.abs(r)
    for a in np.linspace(0, 2 * np.pi, 16, endpoint=False):
        for d in (1.25, 2.5): best = np.minimum(best, np.abs(s(x + d * np.cos(a), z + d * np.sin(a)) - hh))
    rh = s(hx, hz) - hy
    q = lambda a: [round(float(np.median(np.abs(a))), 3), round(float(np.percentile(np.abs(a), 95)), 3)] if len(a) else None
    out[nm] = {'spot': q(r[k == 1]), 'cont25': q(best[k == 0]), 'hdAll': q(rh), 'hdAbove005': int((rh > 0.05).sum()), 'flat': summary(h), 'bumps': len(bumps(h, x0, z0, D)), 'spotExt015': len(spot_extrema(h, x0, z0, spots, cont, hdp))}
print(os.path.basename(sys.argv[1]), json.dumps(out))

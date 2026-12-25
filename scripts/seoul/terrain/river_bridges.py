# 한강 다리 밑 시점 (terrain-river): NGII 교량 면(A007) 중 한강 물을 가로지르는 것 → 양쪽 둔치(회랑 땅) 의 다리 밑 점
#  시점: 그 둔치의 다리 밑, 물가와 둑마루 사이 가운데, 눈높이 1.6 m. 보는 방향: 둑마루 쪽(land), 강 건너(across), 강 따라 양쪽(up/dn)
#  python -I -X utf8 scripts/seoul/terrain/river_bridges.py <grid.npz> <views.json> [kinds=land,across]
import sys, os, json, math
import numpy as np
from scipy import ndimage
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from river_common import *
import shapely
from shapely.ops import unary_union

gp, outp = sys.argv[1], sys.argv[2]
kinds = (sys.argv[3] if len(sys.argv) > 3 else 'land,across').split(',')
d = np.load(gp); G = Grid(float(d['x0']), float(d['z0']), float(d['x1']), float(d['z1']))
C, W, isl, dW, dO = d['C'], d['W'], d['island'], d['dW'], d['dO']
import pickle
HW = pickle.load(open(os.path.join(RWORK, 'han_geom.pkl'), 'rb'))['HW']
by = {}
for k, g, a in c5k('N3A_A0070000'):
    p = poly_from_rings(g)
    if p is None or not p.intersects(HW): continue
    nm = (a.get('NAME', '') or '').strip() or '(이름 없음)'
    if p.intersection(HW).area < 2000: continue
    by.setdefault(nm, []).append(p)
views = []; seen = []
for nm, ps in sorted(by.items(), key=lambda t: unary_union(t[1]).centroid.x):
    U = unary_union(ps)
    M = G.rasterize(U) & C & ~isl
    lab, n = ndimage.label(M)
    if n == 0: continue
    sizes = ndimage.sum(M, lab, range(1, n + 1))
    comps = [k + 1 for k in np.argsort(-sizes)[:4] if sizes[k] >= 20]
    for c in comps:
        jj, ii = np.nonzero(lab == c)
        xs = G.x0 + ii * G.S; zs = G.z0 + jj * G.S
        # 가운데 = 물가 거리 / (물가 + 경계) 가 0.5 에 가장 가까운 점
        fr = dW[jj, ii] / np.maximum(dW[jj, ii] + dO[jj, ii], 1)
        k = int(np.argmin(np.abs(fr - 0.5) + 0.002 * np.hypot(xs - xs.mean(), zs - zs.mean())))
        x, z = float(xs[k]), float(zs[k])
        if any(math.hypot(x - a, z - b) < 60 for a, b in seen): continue
        seen.append((x, z))
        # 물 쪽 방향: dW 기울기의 반대
        gz, gx = np.gradient(ndimage.gaussian_filter(dW, 3))
        j0, i0 = G.ij(x, z)
        vx, vz = -gx[j0, i0], -gz[j0, i0]
        yaw_w = math.degrees(math.atan2(vx, -vz))          # 물 쪽
        la, lo = ll(x, z)
        side = 'N' if z < float(np.mean([G.z0 + jj_ * G.S for jj_ in np.nonzero(W[:, i0])[0]] or [z])) else 'S'
        base = f"{nm}-{side}"
        for kd in kinds:
            yaw = {'land': yaw_w + 180, 'across': yaw_w, 'up': yaw_w + 90, 'dn': yaw_w - 90}[kd]
            views.append(dict(name=f'{base}-{kd}'.replace(' ', ''), bridge=nm, bank=side, x=round(x, 1), z=round(z, 1), lat=round(float(la), 6), lon=round(float(lo), 6),
                              yaw=round(yaw % 360, 1), pitch=-3 if kd != 'land' else 2, h=1.6, dW=round(float(dW[j0, i0]), 1), dO=round(float(dO[j0, i0]), 1)))
json.dump(views, open(outp, 'w', encoding='utf8'), ensure_ascii=False, indent=1)
print(len(by), 'bridges', len(views), 'views')
print(sorted({v['bridge'] for v in views}))

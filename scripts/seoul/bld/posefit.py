"""Pose fit of one road-view shot against known building geometry (dyaw, dpitch, dx east, dz south).
  python scripts/seoul/bld/posefit.py <shot.json> <constraints.json>
constraints: [{"px":[u,v], "A":[x,z], "B":[x,z], "u":<m or null>, "y":<m or null>, "su":0.3, "sy":0.3}, ...]
Priors: GPS σ 2 m, pitch σ 1°, yaw free (profile printed over ±15° so an edge minimum is visible)."""
import json, sys, math
sys.path.insert(0, __file__.rsplit('/', 1)[0] if '/' in __file__ else '.')
import camfit as C
from scipy.optimize import least_squares
def fit(sj, cons, sig_xy=2.0, sig_p=1.0):
    def res(p, yaw=None):
        dy, dp, dx, dz = (p if yaw is None else (yaw, *p))
        r = []
        for c in cons:
            u, y, _ = C.hit(sj, tuple(c['A']), tuple(c['B']), c['px'][0], c['px'][1], dp, dy, dx, dz)
            if c.get('u') is not None: r.append((u - c['u']) / c.get('su', 0.3))
            if c.get('y') is not None: r.append((y - c['y']) / c.get('sy', 0.3))
        return r + [dx / sig_xy, dz / sig_xy, dp / sig_p]
    prof = [(yf, round(least_squares(lambda p: res(p, yf), [0, 0, 0]).cost, 2)) for yf in range(-15, 16)]
    best = min((least_squares(res, [y0, 0, 0, 0]) for y0 in (-10, -5, 0, 5, 10)), key=lambda s: s.cost)
    return best, prof
if __name__ == '__main__':
    sj = json.load(open(sys.argv[1], encoding='utf8')); cons = json.load(open(sys.argv[2], encoding='utf8'))
    best, prof = fit(sj, cons)
    dy, dp, dx, dz = best.x
    print('profile', prof)
    print(json.dumps({'dyaw': round(dy, 2), 'dpitch': round(dp, 2), 'dx': round(dx, 2), 'dz': round(dz, 2), 'cost': round(best.cost, 2),
                      'resid': [round(v, 2) for v in best.fun[:-3]]}))

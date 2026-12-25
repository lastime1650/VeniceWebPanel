"""Fit art signs onto faces they fit (review 2026-12-11): a sign on a face shorter than itself, or hanging past a face end, is moved to the
nearest parallel footprint edge that is at least as long as the sign and its centre clamped inside it. Used by the old B##_spec.py scripts."""
import math
def fit(signs, ring):
    out = []
    for sg in signs:
        a, b = sg['a'], sg['b']; L = math.dist(a, b)
        if L >= sg['w'] - 1e-6 and sg['w'] / 2 - 0.05 <= sg['u'] <= L - sg['w'] / 2 + 0.05: out.append(sg); continue
        t = ((b[0] - a[0]) / L, (b[1] - a[1]) / L); P = (a[0] + t[0] * sg['u'], a[1] + t[1] * sg['u']); best = None
        for i in range(len(ring)):
            p, q = ring[i], ring[(i + 1) % len(ring)]; dx, dz = q[0] - p[0], q[1] - p[1]; ll = math.hypot(dx, dz)
            if ll < sg['w']: continue
            dot = (dx * t[0] + dz * t[1]) / ll
            if abs(dot) < 0.8: continue
            tt = max(0.0, min(1.0, ((P[0] - p[0]) * dx + (P[1] - p[1]) * dz) / ll ** 2)); c = (p[0] + dx * tt, p[1] + dz * tt); d = math.dist(c, P)
            pp, qq, uu = (p, q, tt * ll) if dot > 0 else (q, p, (1 - tt) * ll)
            uu = min(max(uu, sg['w'] / 2), ll - sg['w'] / 2)
            if best is None or d < best[0]: best = (d, pp, qq, uu)
        if best is None:
            sg = dict(sg, u=round(L / 2, 2), fit='no face fits: centred'); out.append(sg); continue
        out.append(dict(sg, a=list(best[1]), b=list(best[2]), u=round(best[3], 2), fit=f'moved {best[0]:.2f} m onto a face it fits'))
    return out

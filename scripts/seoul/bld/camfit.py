"""Shot pose refinement against known facade constraints (no pixel copying: only angles).
Library: ray(sj, u, v, dpitch, dyaw) and hit(plane) for building-capture shots; used by the measurement notes.
CLI demo:  python camfit.py <shot.json> <ax,az> <bx,bz> --rows v1,v2,... --u U   → pitch offset that makes the rows evenly spaced"""
import json, math, sys
KX = 111320 * math.cos(math.radians(37.5025)); KZ = 110574; RIG_H = 2.65; W, H = 1400, 860
def cam(sj, dx=0, dz=0):
    return ((sj['lon'] - 127.115) * KX + dx, -(sj['lat'] - 37.5025) * KZ + dz)
def ray(sj, u, v, dpitch=0.0, dyaw=0.0):
    F = (H / 2) / math.tan(math.radians(sj['fov']) / 2)
    yaw = math.radians(sj['heading'] + dyaw); pitch = math.radians(sj['pitch'] + dpitch)
    x, y = (u - W / 2) / F, (H / 2 - v) / F
    fy = math.sin(pitch) + y * math.cos(pitch); ff = math.cos(pitch) - y * math.sin(pitch)
    return (ff * math.sin(yaw) + x * math.cos(yaw), fy, -ff * math.cos(yaw) + x * math.sin(yaw))
def hit(sj, A, B, u, v, dpitch=0.0, dyaw=0.0, dx=0, dz=0):
    tx, tz = B[0] - A[0], B[1] - A[1]; L = math.hypot(tx, tz); tx, tz = tx / L, tz / L; nx, nz = tz, -tx
    cx, cz = cam(sj, dx, dz); d = ray(sj, u, v, dpitch, dyaw)
    t = ((A[0] - cx) * nx + (A[1] - cz) * nz) / (d[0] * nx + d[2] * nz)
    px, pz = cx + d[0] * t, cz + d[2] * t
    return ((px - A[0]) * tx + (pz - A[1]) * tz, RIG_H + d[1] * t, t)
if __name__ == '__main__':
    sj = json.load(open(sys.argv[1], encoding='utf8')); A = tuple(map(float, sys.argv[2].split(','))); B = tuple(map(float, sys.argv[3].split(',')))
    rows = list(map(float, sys.argv[sys.argv.index('--rows') + 1].split(','))); U = float(sys.argv[sys.argv.index('--u') + 1])
    best = None
    for k in range(-80, 81):
        dp = k * 0.1; ys = [hit(sj, A, B, U, v, dp)[1] for v in rows]; sp = [ys[i] - ys[i + 1] for i in range(len(ys) - 1)]
        m = sum(sp) / len(sp); var = sum((s - m) ** 2 for s in sp)
        if best is None or var < best[0]: best = (var, dp, m, ys)
    print('dpitch', round(best[1], 1), 'spacing', round(best[2], 3), 'heights', [round(y, 2) for y in best[3]])

def fit_pose(sj, A, B, corners, levels, sig_u=0.3, sig_y=0.3, sig_xy=2.0, dyaw_rng=6.0, dpitch_rng=0.0):
    """Grid fit (dyaw, dx, dz[, dpitch]) for a shot of one facade plane A→B.
    corners: [(u_px, v_px, u_true_m)]  vertical edges at known run positions;
    levels:  [(u_px, v_px, u_px2, v_px2)] pairs that must be at the same height (a level parapet, slab line).
    Prior: GPS shift ~ sig_xy m. Returns (cost, dyaw, dx, dz, dpitch)."""
    best = None
    steps = lambda r, s: [i * s for i in range(-int(r / s), int(r / s) + 1)]
    for dp in steps(dpitch_rng, 0.25) or [0.0]:
        for dyaw in steps(dyaw_rng, 0.1):
            for dx in steps(6, 0.25):
                for dz in steps(6, 0.25):
                    c = (dx * dx + dz * dz) / sig_xy ** 2
                    for (u, v, ut) in corners:
                        c += ((hit(sj, A, B, u, v, dp, dyaw, dx, dz)[0] - ut) / sig_u) ** 2
                        if best and c > best[0]: break
                    if best and c > best[0]: continue
                    for (u1, v1, u2, v2) in levels:
                        c += ((hit(sj, A, B, u1, v1, dp, dyaw, dx, dz)[1] - hit(sj, A, B, u2, v2, dp, dyaw, dx, dz)[1]) / sig_y) ** 2
                    if best is None or c < best[0]: best = (c, dyaw, dx, dz, dp)
    return best

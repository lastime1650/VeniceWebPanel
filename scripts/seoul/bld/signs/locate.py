"""Multi-view position of one sign point (bearing intersection, least squares), heading/fov aware, posefix applied.
  python locate.py <B> <obs> <obs> [...] [--nofix]
  obs = <shot>:<px>[,<py>]
    shot = a sign capture (file in signs/<B>/cap/, or a path) or a road-view 8-way shot '<pano8>/pan-060.jpg'
    px, py = pixel in the 1400×860 shot (py optional → height above that pano's ground per view)
Prints the map point, per-view bearing residual (m off the ray at the point) and, for the building, the face it
lies on (faceI, bearing, s, distance off the plane). Used to set sign s / check single-view measures (views field)."""
import sys, os, json, math, glob
sys.path.insert(0, os.path.dirname(__file__))
import measure as M

R = M.R


def shot_cap(bid, shot):
    if shot.startswith('signs/'): shot = R + shot   # another building's sign capture
    if '/' in shot and not os.path.exists(shot) and not shot.startswith('refs'):
        p8, f = shot.split('/', 1)
        d = next(x for x in glob.glob(R + p8 + '*') if os.path.isdir(x))
        meta = json.load(open(d + '/meta.json', encoding='utf8'))
        sh = next(s for s in meta['shots'] if s['file'] == f)
        return {'pano': meta['id'], 'lat': meta['lat'], 'lon': meta['lon'], 'altitude': meta.get('altitude'), 'heading': sh['pan'] % 360, 'pitch': sh.get('tilt', 0), 'fov': sh.get('fov', 80)}
    p = shot if os.path.exists(shot) else R + f'signs/{bid}/cap/{shot}'
    return json.load(open(p[:-4] + '.json', encoding='utf8'))


def solve(rays):
    """rays: [(x, z, dx, dz)] → point minimising squared perpendicular distances"""
    a11 = a12 = a22 = b1 = b2 = 0.0
    for x, z, dx, dz in rays:
        n = math.hypot(dx, dz); dx, dz = dx / n, dz / n
        p11, p12, p22 = 1 - dx * dx, -dx * dz, 1 - dz * dz
        a11 += p11; a12 += p12; a22 += p22; b1 += p11 * x + p12 * z; b2 += p12 * x + p22 * z
    det = a11 * a22 - a12 * a12
    return ((a22 * b1 - a12 * b2) / det, (a11 * b2 - a12 * b1) / det) if abs(det) > 1e-9 else None


def locate(bid, obs, nofix=False, mass=None):
    if nofix: M.pf.clear()
    rays, info = [], []
    for o in obs:
        shot, pix = o.rsplit(':', 1)
        px, py = (list(map(float, pix.split(','))) + [None])[:2]
        cap = shot_cap(bid, shot); cam = M.cam_of(cap); d = M.ray(cam, px, py if py is not None else 430)
        rays.append((cam[0], cam[1], d[0], d[2])); info.append((shot, cap, cam, d, py))
    pt = solve(rays)
    if not pt: return None
    out = {'x': round(pt[0], 2), 'z': round(pt[1], 2), 'views': []}
    for (shot, cap, cam, d, py), (x, z, dx, dz) in zip(info, rays):
        n = math.hypot(dx, dz); ux, uz = dx / n, dz / n
        t = (pt[0] - x) * ux + (pt[1] - z) * uz
        off = abs((pt[0] - x) * uz - (pt[1] - z) * ux)
        v = {'shot': shot, 'pano': cap['pano'][:8], 'dist': round(t, 1), 'off': round(off, 2)}
        if py is not None and cap.get('altitude') is not None:
            v['yAbs'] = round(cap['altitude'] + M.RIG + t * d[1] / math.hypot(d[0], d[2]), 2)
        out['views'].append(v)
    ys = [v['yAbs'] for v in out['views'] if 'yAbs' in v]
    if ys: out['yAbs'] = round(sum(ys) / len(ys), 2)
    # nearest face of the building
    faces_all, ring, masses = M.mass_faces(bid)
    best = None
    for mi, fs in enumerate(faces_all):
        if mass is not None and mi != mass: continue
        for fi, f in enumerate(fs):
            ax, az = f['a']; L = f['L']; tx, tz = f['dx'], f['dz']
            u = (pt[0] - ax) * tx + (pt[1] - az) * tz; w = (pt[0] - ax) * f['nx'] + (pt[1] - az) * f['nz']
            dd = abs(w) + max(0, -u, u - L)
            if best is None or dd < best[0]: best = (dd, mi, fi, f, u, w)
    if best:
        _, mi, fi, f, u, w = best
        out['face'] = {'mass': mi, 'faceI': fi, 'bearing': round(f['bearing']), 'L': round(f['L'], 2), 'u': round(u, 2), 's': round(u / f['L'], 4), 'out': round(w, 2)}
    return out


if __name__ == '__main__':
    a = [x for x in sys.argv[1:] if not x.startswith('--')]
    ms = [int(x.split('=')[1]) for x in sys.argv if x.startswith('--mass=')]
    print(json.dumps(locate(a[0], a[1:], '--nofix' in sys.argv, ms[0] if ms else 0), ensure_ascii=False))

"""One rule for sign-capture geometry (buildings session, 2026-12-12; orchestrator: never decide it per capture again).
A capture (refs/roadview/<area>/signs/<id>/cap/<tag>.json + .jpg, 1400x860) is a Naver road-view screen like the review shots:
  - 'fov' is the VERTICAL field of view (CLAUDE.md: road-view shots are fov 80 vertical)  -> f = 430 / tan(fov/2) px
  - 'heading' is the bearing of the image centre, 'pitch' the camera tilt; PITCH_SIGN says which way (+1: positive looks up)
  - the camera stands at the capture lat/lon, RIG_H = 2.65 m above the ground (scripts/seoul/rv-pose.mjs)
Use ray(cap, x, y) for every measurement taken from a capture; hit_face / height_at build on it.
  python scripts/seoul/bld/capgeom.py <area> <bid> <cap tag> x,y [x,y ...]   -> face, u, distance, height for each pixel
"""
import json, math, sys

RIG_H = 2.65
PITCH_SIGN = +1          # positive pitch looks UP: upper captures (pitch 43-66) show sky (B28 F4/F3-upper, B13 F0-upper). Overlay test 2026-12-12
                         # (B28 F4-ground, cap-align vfov): scale and layout match; ground captures sit ≈1.3 m off vertically
                         # (camera height / map ground), so heights are taken with height_rel (base line in the same image), never from RIG_H
KX = 111320 * math.cos(math.radians(37.5025)); KZ = 110574
W, H = 1400, 860

def load(area, bid, tag):
    return json.load(open(f'C:/VeniceWeb/refs/roadview/{area}/signs/{bid}/cap/{tag}.json', encoding='utf8'))

def cam(cap):
    return (cap['lon'] - 127.115) * KX, -(cap['lat'] - 37.5025) * KZ

def ray(cap, x, y):
    """Unit direction (dx east, dz south, dy up) of pixel (x, y) in the 1400x860 capture."""
    f = (H / 2) / math.tan(math.radians(cap.get('fov', 80)) / 2)
    h = math.radians(cap['heading']); p = math.radians(PITCH_SIGN * (cap.get('pitch') or 0))
    # camera frame: forward, right, up
    fw = (math.sin(h) * math.cos(p), -math.cos(h) * math.cos(p), math.sin(p))
    rt = (math.cos(h), math.sin(h), 0.0)
    up = (-math.sin(h) * math.sin(p), math.cos(h) * math.sin(p), math.cos(p))
    a, b = (x - W / 2), -(y - H / 2)
    d = [fw[i] * f + rt[i] * a + up[i] * b for i in range(3)]
    n = math.sqrt(sum(c * c for c in d)); return d[0] / n, d[1] / n, d[2] / n

def hit_face(cap, x, y, footprint):
    """First footprint face hit by the pixel's ray: (dist_horizontal, face index, u from the face start, face length, height at hit)."""
    x0, z0 = cam(cap); dx, dz, dy = ray(cap, x, y); hz = math.hypot(dx, dz); best = None
    for i in range(len(footprint)):
        a, b = footprint[i], footprint[(i + 1) % len(footprint)]; ex, ez = b[0] - a[0], b[1] - a[1]
        den = dx * (-ez) - dz * (-ex)
        if abs(den) < 1e-9: continue
        t = ((a[0] - x0) * (-ez) - (a[1] - z0) * (-ex)) / den
        if t <= 0: continue
        px, pz = x0 + dx * t, z0 + dz * t; L = math.hypot(ex, ez); u = ((px - a[0]) * ex + (pz - a[1]) * ez) / L
        if -0.05 <= u <= L + 0.05 and (best is None or t < best[0]):
            best = (t, i, u, L)
    if best is None: return None
    t, i, u, L = best
    return round(t * hz, 2), i, round(u, 2), round(L, 2), round(RIG_H + dy * t, 2)

def height_on_face(cap, x, y, footprint, face):
    """Height of pixel (x, y) where its ray meets the given face line (use for points on a known face)."""
    x0, z0 = cam(cap); dx, dz, dy = ray(cap, x, y)
    a, b = footprint[face], footprint[(face + 1) % len(footprint)]; ex, ez = b[0] - a[0], b[1] - a[1]
    den = dx * (-ez) - dz * (-ex); t = ((a[0] - x0) * (-ez) - (a[1] - z0) * (-ex)) / den
    return round(RIG_H + dy * t, 2)

def height_rel(cap, x, y_top, y_base, footprint, face):
    """Height of y_top above the face's ground line seen at y_base in the SAME column x (rays meet the face line).
    Independent of the camera height / ground offset of the capture (ground captures can sit ~1 m off the map ground)."""
    def at(y):
        x0, z0 = cam(cap); dx, dz, dy = ray(cap, x, y)
        a, b = footprint[face], footprint[(face + 1) % len(footprint)]; ex, ez = b[0] - a[0], b[1] - a[1]
        den = dx * (-ez) - dz * (-ex); t = ((a[0] - x0) * (-ez) - (a[1] - z0) * (-ex)) / den
        return dy * t
    return round(at(y_top) - at(y_base), 2)

if __name__ == '__main__':
    area, bid, tag = sys.argv[1:4]
    cap = load(area, bid, tag); fp = json.load(open(f'C:/VeniceWeb/refs/roadview/{area}/bld/{bid}/spec.json', encoding='utf8'))['footprint']
    for xy in sys.argv[4:]:
        x, y = map(float, xy.split(',')); print(xy, '->', hit_face(cap, x, y, fp))

"""Measure on a facade from road-view pixels: intersect each pixel ray with a vertical facade plane (two map points)
and return run position u (m from the plane's first point) and height y above the camera's ground.

  python scripts/seoul/bld/facade_pick.py <area> <point|panoid|shot.json> <shot.jpg|-> <ax,az> <bx,bz> u:v [u:v ...]
     e.g. ... yangjae 13 pan-239.jpg -7103.6,2088.2 -7068.6,2128.2 512:300 700:410

Camera model (rv-align): 1400x860, f = 512 px, pinhole; yaw = shot pan + posefix dh; pitch = shot tilt;
position = captures lat/lon + posefix dx/dz; height = RIG_H 2.65 m above the surface under the camera (road view
evidence: near field <= ~12 m, frame centre and >= 2 views are the reliable measurements; report rng and the
incidence angle so far / grazing picks can be discounted)."""
import json, math, sys
R = 'C:/VeniceWeb/refs/roadview/'
RIG_H = 2.65; F = 512.0; W, H = 1400, 860
KX = 111320 * math.cos(math.radians(37.5025)); KZ = 110574
area, pt, shot = sys.argv[1], sys.argv[2], sys.argv[3]
A = tuple(map(float, sys.argv[4].split(','))); B = tuple(map(float, sys.argv[5].split(',')))
def posefix(pid):
    try:
        pf = json.load(open(R + area + '/posefix.json', encoding='utf8')); pk = next((k for k in pf if pid.startswith(k)), None); return pf[pk] if pk else {}
    except Exception: return {}
if pt.endswith('.json'):
    # building-capture shot (refs/roadview/<area>/bld/<id>/<pano>/<name>.json): heading, pitch (+ up), vertical fov (Naver)
    sj = json.load(open(pt, encoding='utf8')); P = posefix(sj['pano'])
    cx = (sj['lon'] - 127.115) * KX + P.get('dx', 0); cz = -(sj['lat'] - 37.5025) * KZ + P.get('dz', 0)
    yaw = math.radians(sj['heading'] + P.get('dh', 0)); pitch = math.radians(sj['pitch'])
    F = (H / 2) / math.tan(math.radians(sj['fov']) / 2)
else:
    cap = json.load(open(R + area + '/captures.json', encoding='utf8'))
    rec = next(r for r in cap.values() if (pt.isdigit() and int(pt) in (r.get('points') or [])) or r['id'].startswith(pt))
    meta = json.load(open(R + area + '/' + rec['id'] + '/meta.json', encoding='utf8'))
    s = next(s for s in meta['shots'] if s['file'] == shot); P = posefix(rec['id'])
    cx = (meta['lon'] - 127.115) * KX + P.get('dx', 0); cz = -(meta['lat'] - 37.5025) * KZ + P.get('dz', 0)
    yaw = math.radians(s['pan'] + P.get('dh', 0)); pitch = math.radians(s.get('tilt', 0) or 0)
# facade plane: horizontal direction t (A→B), normal n
tx, tz = B[0] - A[0], B[1] - A[1]; L = math.hypot(tx, tz); tx, tz = tx / L, tz / L; nx, nz = tz, -tx
print(f"cam {cx:.2f},{cz:.2f} h{RIG_H} yaw {math.degrees(yaw):.2f} pitch {math.degrees(pitch):.1f}  plane len {L:.2f}")
for a in sys.argv[6:]:
    u, v = map(float, a.split(':'))
    # camera ray: forward = bearing yaw (x east = sin, z south = -cos), right, up; pinhole
    x, y = (u - W / 2) / F, (H / 2 - v) / F
    # rotate by pitch about right axis, then yaw
    fy = math.sin(pitch) + y * math.cos(pitch); ff = math.cos(pitch) - y * math.sin(pitch)
    dx = ff * math.sin(yaw) + x * math.cos(yaw); dz = -ff * math.cos(yaw) + x * math.sin(yaw); dy = fy
    den = dx * nx + dz * nz
    if abs(den) < 1e-9: print(a, 'parallel'); continue
    t = ((A[0] - cx) * nx + (A[1] - cz) * nz) / den
    px, pz = cx + dx * t, cz + dz * t; py = RIG_H + dy * t
    rng = math.hypot(px - cx, pz - cz); inc = math.degrees(math.acos(min(1, abs(den) / math.hypot(dx, dz))))
    print(f"{a:>10}  u {((px - A[0]) * tx + (pz - A[1]) * tz):7.2f}  y {py:6.2f}  rng {rng:6.1f}  incidence {inc:4.0f}°  at {px:.2f},{pz:.2f}")

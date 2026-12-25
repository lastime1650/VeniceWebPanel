"""Plan sign-capture shots per replica building face (Naver 거리뷰 URL shots: pano, heading, pitch, vertical fov).
  python scripts/seoul/bld/signs/plan.py B18 B10 ... → refs/roadview/yangjae/signs/<B>/plan.json
Footprints: local map API dump (signs/osm-buildings.json), matched to the replica key (inside or nearest centroid ≤15 m).
Panos: captures.json (posefix applied) + bld/*/panos-known.json + signs/panos-known.json (collected while capturing).
Per face (≥4 m, faces a street side with a pano in front): the most perpendicular pano at 8–45 m and one oblique; each pano's
shots tile the face horizontally (≤14 m per shot) and vertically (ground band + upper band up to the roof)."""
import json, math, os, sys, glob
R = 'refs/roadview/yangjae/'
KX = 111320 * math.cos(math.radians(37.5025)); KZ = 110574
osm = json.load(open(R + 'signs/osm-buildings.json'))
reps = {b['id']: b for b in json.load(open('public/replica/yangjae.buildings.json', encoding='utf8'))['buildings']}
pf = json.load(open(R + 'posefix.json', encoding='utf8'))
panos = {}
for r in json.load(open(R + 'captures.json', encoding='utf8')).values():
    fx = next((v for k, v in pf.items() if r['id'].startswith(k)), {})
    panos[r['id']] = ((r['lon'] - 127.115) * KX + fx.get('dx', 0), -(r['lat'] - 37.5025) * KZ + fx.get('dz', 0))
for f in glob.glob(R + 'bld/*/panos-known.json') + glob.glob(R + 'signs/panos-known.json'):
    for p in json.load(open(f)):
        panos.setdefault(p['id'], (p['x'], p['z']) if 'x' in p else ((p['lon'] - 127.115) * KX, -(p['lat'] - 37.5025) * KZ))
def ring(b): f = b[0]; return [(f[i], f[i + 1]) for i in range(0, len(f) - 2, 2)]
def centroid(r): return (sum(p[0] for p in r) / len(r), sum(p[1] for p in r) / len(r))
def inside(r, x, z):
    c = False
    for i in range(len(r)):
        a, b = r[i], r[(i + 1) % len(r)]
        if (a[1] > z) != (b[1] > z) and x < a[0] + (z - a[1]) * (b[0] - a[0]) / (b[1] - a[1]): c = not c
    return c
def area(r): return sum(r[i][0] * r[(i + 1) % len(r)][1] - r[(i + 1) % len(r)][0] * r[i][1] for i in range(len(r))) / 2
def seg_hit(p, q, a, b):
    d = lambda u, v, w: (v[0] - u[0]) * (w[1] - u[1]) - (v[1] - u[1]) * (w[0] - u[0])
    return d(p, q, a) * d(p, q, b) < 0 and d(a, b, p) * d(a, b, q) < 0
rings = [(ring(b), b) for b in osm]
def footprint(bid):
    sp = reps[bid]
    if sp.get('footprint'): return [tuple(p) for p in sp['footprint']], None
    kx, kz = sp['key']
    for r, b in rings:
        if inside(r, kx, kz): return r, b
    best = min(rings, key=lambda rb: math.dist(centroid(rb[0]), (kx, kz)))
    return best[0], best[1]
def blocked(p, q, own):
    for r, b in rings:
        if r is own: continue
        if abs(r[0][0] - p[0]) > 120 or abs(r[0][1] - p[1]) > 120: continue
        for i in range(len(r)):
            if seg_hit(p, q, r[i], r[(i + 1) % len(r)]): return True
    return False
for bid in sys.argv[1:]:
    r, b = footprint(bid); H = (b[1] if b else 20) or 20
    sa = area(r); faces = []
    for i in range(len(r)):
        a, c = r[i], r[(i + 1) % len(r)]; L = math.dist(a, c)
        if L < 4: continue
        t = ((c[0] - a[0]) / L, (c[1] - a[1]) / L); n = (t[1], -t[0]) if sa > 0 else (-t[1], t[0])
        mid = ((a[0] + c[0]) / 2 + n[0] * 0.1, (a[1] + c[1]) / 2 + n[1] * 0.1)
        if inside(r, *mid): n = (-n[0], -n[1])
        brg = (math.degrees(math.atan2(n[0], -n[1])) + 360) % 360
        cands = []
        for pid, (px, pz) in panos.items():
            v = (px - (a[0] + c[0]) / 2, pz - (a[1] + c[1]) / 2); d = math.hypot(*v)
            if not 8 <= d <= 45: continue
            inc = math.degrees(math.acos(max(-1, min(1, (v[0] * n[0] + v[1] * n[1]) / d))))
            if inc > 65: continue
            m = ((a[0] + c[0]) / 2 + n[0] * 0.3, (a[1] + c[1]) / 2 + n[1] * 0.3)
            if blocked((px, pz), m, r): continue
            cands.append((inc + d * 0.4, pid, px, pz, d, inc))
        if not cands: faces.append({'i': i, 'a': a, 'b': c, 'L': round(L, 1), 'bearing': round(brg), 'shots': [], 'note': 'no pano in front (8–45 m, inc ≤65°, 2D LOS)'}); continue
        cands.sort(); pick = [cands[0]]
        for cd in cands[1:]:
            if abs(cd[5] - pick[0][5]) > 20 and math.dist(cd[2:4], pick[0][2:4]) > 8: pick.append(cd); break
        shots = []
        for _, pid, px, pz, d, inc in pick:
            nseg = max(1, math.ceil(L / 14)); 
            for k in range(nseg):
                u = (k + 0.5) / nseg; tx, tz = a[0] + (c[0] - a[0]) * u, a[1] + (c[1] - a[1]) * u
                dd = math.hypot(tx - px, tz - pz); head = (math.degrees(math.atan2(tx - px, -(tz - pz))) + 360) % 360
                if blocked((px, pz), (tx + n[0] * 0.3, tz + n[1] * 0.3), r): continue      # this part of the face hidden from this pano
                wseg = L / nseg; fovh = 2 * math.degrees(math.atan(wseg / 2 * math.cos(math.radians(inc)) / dd)) + 6
                fov = max(15, min(60, fovh * 860 / 1400 * 1.0))
                for (y0, y1, tag) in ((0.0, 7.0, 'ground'), (7.0, H + 2.0, 'upper')):
                    if y0 >= H + 2: continue
                    ym = (y0 + y1) / 2 - 2.65; pitch = math.degrees(math.atan2(ym, dd))
                    need = 2 * math.degrees(math.atan2((y1 - y0) / 2, dd)) + 4
                    shots.append({'pano': pid, 'heading': round(head, 1), 'pitch': round(pitch, 1), 'fov': round(max(fov, min(60, need)), 1), 'tag': f'F{i}-{tag}-{k}', 'd': round(dd, 1), 'inc': round(inc)})
        faces.append({'i': i, 'a': a, 'b': c, 'L': round(L, 1), 'bearing': round(brg), 'shots': shots})
    od = R + 'signs/' + bid; os.makedirs(od, exist_ok=True)
    json.dump({'id': bid, 'ring': r, 'H': H, 'osm': b[4] if b else None, 'faces': faces}, open(od + '/plan.json', 'w', encoding='utf8'), ensure_ascii=False, indent=1)
    print(bid, 'H', H, 'faces', len(faces), 'with shots', sum(1 for f in faces if f['shots']), 'shots', sum(len(f['shots']) for f in faces))

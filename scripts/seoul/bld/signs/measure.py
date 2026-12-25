"""Measure signs on a replica building from road-view captures: pixel box → face, s, y, w, h (same meaning as SignSpec).
  python scripts/seoul/bld/signs/measure.py <B> <capture.jpg> x0,y0,x1,y1[:label] ...    (pixels of the 1400×860 capture)
  python scripts/seoul/bld/signs/measure.py <B> --faces          (list the loader's faces: mass, i, bearing, L)
Rays from the pano (posefix applied, camera = pano altitude + 2.65 m) hit the face planes of the building's masses
(same rings and left→right convention as replicaBuildings.ts). y is above the building base altitude
(min altitude of panos within 10 m of the footprint, or inventory.json bases[B] when set).
Accuracy: pano GPS/heading error (1–2 m, ~1°) moves s; heights are ratios and hold better. Multi-view: give the same
label in two captures and the tool prints both (average by hand, note it)."""
import json, math, sys, os, glob
R = 'refs/roadview/yangjae/'
KX = 111320 * math.cos(math.radians(37.5025)); KZ = 110574
RIG = 2.65
specs = {b['id']: b for b in json.load(open('public/replica/yangjae.buildings.json', encoding='utf8'))['buildings']}
osm = json.load(open(R + 'signs/osm-buildings.json'))
pf = json.load(open(R + 'posefix.json', encoding='utf8'))


def area2(r): return sum(r[i][0] * r[(i + 1) % len(r)][1] - r[(i + 1) % len(r)][0] * r[i][1] for i in range(len(r)))


def to_ring(pts):
    r = [[pts[i], pts[i + 1]] for i in range(0, len(pts), 2)]
    if len(r) > 2 and math.dist(r[0], r[-1]) < 0.01: r.pop()
    out = []
    for i in range(len(r)):
        p, c, q = r[i - 1], r[i], r[(i + 1) % len(r)]
        if math.dist(c, p) < 0.05: continue
        cr = (c[0] - p[0]) * (q[1] - c[1]) - (c[1] - p[1]) * (q[0] - c[0])
        if abs(cr) / ((math.dist(c, p) * math.dist(q, c)) or 1) < 0.003: continue
        out.append(c)
    return out


def inset_ring(r, d):
    if not d: return r
    sg = 1 if area2(r) > 0 else -1; L = []
    for i, p in enumerate(r):
        q = r[(i + 1) % len(r)]; l = math.dist(p, q) or 1; dx, dz = (q[0] - p[0]) / l, (q[1] - p[1]) / l
        nx, nz = -dz * sg, dx * sg; L.append((p[0] + nx * d, p[1] + nz * d, dx, dz))
    out = []
    for i, l in enumerate(L):
        m = L[i - 1]; den = m[2] * l[3] - m[3] * l[2]
        if abs(den) < 1e-6: out.append([l[0], l[1]]); continue
        t = ((l[0] - m[0]) * l[3] - (l[1] - m[1]) * l[2]) / den; out.append([m[0] + m[2] * t, m[1] + m[3] * t])
    return out


def in_poly(r, x, z):
    c = False
    for i in range(len(r)):
        a, b = r[i], r[(i + 1) % len(r)]
        if (a[1] > z) != (b[1] > z) and x < a[0] + (z - a[1]) * (b[0] - a[0]) / (b[1] - a[1]): c = not c
    return c


def faces_of(r):
    out = []
    for i, a in enumerate(r):
        b = r[(i + 1) % len(r)]; L = math.dist(a, b) or 1; dx, dz = (b[0] - a[0]) / L, (b[1] - a[1]) / L
        nx, nz = dz, -dx; mx, mz = (a[0] + b[0]) / 2, (a[1] + b[1]) / 2
        if in_poly(r, mx + nx * 0.05, mz + nz * 0.05): nx, nz = -nx, -nz
        if dx * nz + dz * -nx < 0: a, b, dx, dz = b, a, -dx, -dz
        out.append({'a': a, 'b': b, 'L': L, 'dx': dx, 'dz': dz, 'nx': nx, 'nz': nz, 'bearing': (math.degrees(math.atan2(nx, -nz)) + 360) % 360, 'i': i})
    return out


def osm_ring(spec):
    kx, kz = spec['key']
    for b in osm:
        p = b[0]; n = len(p) // 2
        if abs(sum(p[0::2]) / n - kx) < 1.5 and abs(sum(p[1::2]) / n - kz) < 1.5: return to_ring(p)
    return None


def mass_faces(bid):
    sp = specs[bid]
    ring_all = sp.get('footprint') or osm_ring(sp) or []
    masses = sp.get('masses') or [{'to': 10}]
    return [faces_of(inset_ring(m.get('ring') or ring_all, m.get('inset') or 0)) for m in masses], ring_all, masses


def base_alt(bid, ring):
    inv = R + 'signs/inventory.json'
    if os.path.exists(inv):
        b = json.load(open(inv, encoding='utf8')).get('bases', {}).get(bid)
        if b is not None: return b, 'inventory'
    alts, far = [], []
    pool = [q for f in glob.glob(R + 'signs/panos-known.json') + glob.glob(R + 'bld/*/panos-known.json') for q in json.load(open(f))]
    for c in json.load(open(R + 'captures.json', encoding='utf8')).values():
        pool.append({'alt': c.get('altitude'), 'x': (c['lon'] - 127.115) * KX, 'z': -(c['lat'] - 37.5025) * KZ})
    if True:
        for q in pool:
            if 'x' not in q: continue
            if q.get('alt') is None: continue
            d = min(seg_dist((q['x'], q['z']), ring[i], ring[(i + 1) % len(ring)]) for i in range(len(ring)))
            if d < 10: alts.append(q['alt'])
            elif d < 25: far.append(q['alt'])
    if not alts:   # no pano right at the footprint: lowest of this building's own capture panos (street level around it; never the underpass ones within 25 m)
        own = [json.load(open(f, encoding='utf8')).get('altitude') for f in glob.glob(R + f'signs/{bid}/cap/*.json')]
        own = [a for a in own if a is not None]
        if own: return min(own), f'min of {len(own)} own capture panos'
    if alts:   # drop underpass / tunnel panos (more than 3 m under the median of the nearby set)
        med = sorted(alts)[len(alts) // 2]; alts = [a for a in alts if a > med - 3]
    return (min(alts) if alts else None), f'min of {len(alts)} panos ≤10 m (underpass dropped)'


def seg_dist(p, a, b):
    vx, vz = b[0] - a[0], b[1] - a[1]; L2 = vx * vx + vz * vz or 1
    t = max(0, min(1, ((p[0] - a[0]) * vx + (p[1] - a[1]) * vz) / L2))
    return math.dist(p, (a[0] + vx * t, a[1] + vz * t))


def first_other(cam, d, tmax, own):
    h = math.hypot(d[0], d[2]); dx, dz = d[0] / h, d[2] / h; L = tmax * h - 0.3
    best = None
    for b in osm:
        p = b[0]; n = len(p) // 2; cx_, cz_ = sum(p[0::2]) / n, sum(p[1::2]) / n
        if math.hypot(cx_ - cam[0], cz_ - cam[1]) > L + 80: continue
        r = [(p[i], p[i + 1]) for i in range(0, len(p), 2)]
        if own and in_poly(own, cx_, cz_): continue
        for i in range(len(r) - 1):
            a, c = r[i], r[i + 1]; ex, ez = c[0] - a[0], c[1] - a[1]
            den = dx * ez - dz * ex
            if abs(den) < 1e-9: continue
            t = ((a[0] - cam[0]) * ez - (a[1] - cam[1]) * ex) / den; v = ((a[0] - cam[0]) * dz - (a[1] - cam[1]) * dx) / den
            if 0.5 < t < L and 0 <= v <= 1 and (best is None or t < best[0]): best = (round(t, 1), b[4] or f'osm@{cx_:.0f},{cz_:.0f}')
    return best


def cam_of(cap):
    x = (cap['lon'] - 127.115) * KX; z = -(cap['lat'] - 37.5025) * KZ
    fx = next((v for k, v in pf.items() if cap['pano'].startswith(k)), {})
    return x + fx.get('dx', 0), z + fx.get('dz', 0), cap['heading'] + fx.get('dh', 0), cap['pitch'] + fx.get('dp', 0), cap['fov'], cap.get('altitude')


def ray(cam, px, py):
    x, z, h, p, fov, _ = cam
    f = 430 / math.tan(math.radians(fov / 2)); h, p = math.radians(h), math.radians(p)
    fw = (math.sin(h) * math.cos(p), math.sin(p), -math.cos(h) * math.cos(p))
    rt = (math.cos(h), 0, math.sin(h))
    up = (-math.sin(h) * math.sin(p), math.cos(p), math.cos(h) * math.sin(p))
    a, b = (px - 700) / f, (430 - py) / f
    d = [fw[i] + rt[i] * a + up[i] * b for i in range(3)]; n = math.sqrt(sum(v * v for v in d))
    return [v / n for v in d]


def hit(cam, d, faces_all, spans=None, camY=2.65):
    """nearest face plane hit within the face span (±0.5 m); returns (mass, face, u, yRelCam, dist)"""
    best = None
    for m, faces in enumerate(faces_all):
        for f in faces:
            if f['L'] < 1.0: continue                              # sliver faces (duplicate footprint vertices) catch stray rays
            den = d[0] * f['nx'] + d[2] * f['nz']
            if den >= -1e-6: continue                              # must look at the outside of the face
            t = ((f['a'][0] - cam[0]) * f['nx'] + (f['a'][1] - cam[1]) * f['nz']) / den
            if t <= 0: continue
            hx, hz = cam[0] + d[0] * t, cam[1] + d[2] * t
            u = (hx - f['a'][0]) * f['dx'] + (hz - f['a'][1]) * f['dz']
            if spans:   # the hit height must lie on this mass (from..to), else the ray passes above/below it
                yy = camY + d[1] * t
                if not (spans[m][0] - 0.5 <= yy <= spans[m][1] + 1.0): continue
            if -0.5 <= u <= f['L'] + 0.5 and (best is None or t < best[4]): best = (m, f, u, d[1] * t, t)
    return best


def measure(bid, capfile, boxes, inset=0.0):
    faces_all, ring, masses = mass_faces(bid)
    if inset:   # recessed signs (behind an arcade line): same faces moved inward
        faces_all = [[dict(f, a=[f['a'][0] - f['nx'] * inset, f['a'][1] - f['nz'] * inset]) for f in fs] for fs in faces_all]
    if os.path.exists(capfile[:-4] + '.json'): cap = json.load(open(capfile[:-4] + '.json', encoding='utf8'))
    else:   # road-view 8-way shot refs/roadview/<area>/<pano>/pan-XXX.jpg → pose from that pano's meta.json
        meta = json.load(open(os.path.join(os.path.dirname(capfile), 'meta.json'), encoding='utf8'))
        sh = next(q for q in meta['shots'] if q['file'] == os.path.basename(capfile))
        cap = {'pano': meta['id'], 'lat': meta['lat'], 'lon': meta['lon'], 'altitude': meta.get('altitude'), 'heading': sh['pan'] % 360, 'pitch': sh.get('tilt', 0), 'fov': sh.get('fov', 80)}
    cam = cam_of(cap); ba, how = base_alt(bid, ring)
    # y = height above the sidewalk in front of the face (the capture pano's ground), not above the footprint minimum:
    # the map's terrain is flatter than Naver's pano altitudes, and the building stands at its local ground (p22 check, B19).
    # Kept: an explicit per-building override, and the pool value when the pano is >4 m off it (underpass / bridge).
    near = min(seg_dist((cam[0], cam[1]), ring[i], ring[(i + 1) % len(ring)]) for i in range(len(ring)))
    if how != 'inventory' and near <= 15 and cap.get('altitude') is not None and (ba is None or abs(cap['altitude'] - ba) <= 4):
        ba, how = cap['altitude'], 'capture pano ground'
    camY = (cap['altitude'] + RIG - ba) if (ba is not None and cap.get('altitude') is not None) else RIG
    res = []
    for bx in boxes:
        lab = ''
        if ':' in bx: bx, lab = bx.split(':', 1)
        x0, y0, x1, y1 = map(float, bx.split(','))
        cx, cy = (x0 + x1) / 2, (y0 + y1) / 2
        spans = [((ms.get('from') or 0), ms.get('to', 1e9)) for ms in masses]
        hc = hit(cam, ray(cam, cx, cy), faces_all, spans, camY)
        if not hc: res.append({'label': lab, 'err': 'no face hit'}); continue
        m, f, u, _, t = hc
        # another building's footprint crossed before the hit → the sign is probably on that building
        blk = first_other(cam, ray(cam, cx, cy), t, ring)
        # project the box corners onto that face plane
        def onplane(px, py):
            d = ray(cam, px, py); den = d[0] * f['nx'] + d[2] * f['nz']
            tt = ((f['a'][0] - cam[0]) * f['nx'] + (f['a'][1] - cam[1]) * f['nz']) / den
            return ((cam[0] + d[0] * tt - f['a'][0]) * f['dx'] + (cam[1] + d[2] * tt - f['a'][1]) * f['dz'], camY + d[1] * tt)
        ul, yb = onplane(x0, y1); ur, yt = onplane(x1, y0); ul2, yt2 = onplane(x0, y0); ur2, yb2 = onplane(x1, y1)
        uL, uR = min(ul, ul2), max(ur, ur2); yB, yT = (yb + yb2) / 2, (yt + yt2) / 2
        res.append({'label': lab, 'mass': m, 'faceI': f['i'], 'face': round(f['bearing']), 'L': round(f['L'], 2), 's': round((uL + uR) / 2 / f['L'], 4),
                    'y': round(yB, 2), 'w': round(uR - uL, 2), 'h': round(yT - yB, 2), 'dist': round(t, 1), 'inc': round(math.degrees(math.acos(min(1, abs(ray(cam, cx, cy)[0] * f['nx'] + ray(cam, cx, cy)[2] * f['nz']))))),
                    'front': blk, 'src': os.path.basename(capfile) + '@' + ','.join(str(int(v)) for v in (x0, y0, x1, y1))})
    return res, {'base': ba, 'how': how, 'camY': round(camY, 2), 'pano': cap['pano'][:8]}


if __name__ == '__main__':
    bid = sys.argv[1]
    if sys.argv[2] == '--faces':
        fa, ring, masses = mass_faces(bid)
        for m, faces in enumerate(fa):
            print('mass', m, 'to', masses[m].get('to'), [(f['i'], round(f['bearing']), round(f['L'], 1)) for f in faces])
        sys.exit()
    inset = 0.0
    if '--inset' in sys.argv: i = sys.argv.index('--inset'); inset = float(sys.argv[i + 1]); del sys.argv[i:i + 2]
    a2 = sys.argv[2]
    cf = a2 if os.path.isabs(a2) or os.path.exists(a2) else (R + a2) if '/' in a2 else R + f'signs/{bid}/cap/' + a2
    res, info = measure(bid, cf, sys.argv[3:], inset)
    print(json.dumps(info, ensure_ascii=False))
    for r in res: print(json.dumps(r, ensure_ascii=False))

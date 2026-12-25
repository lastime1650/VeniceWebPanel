"""Which captures see which face (orchestrator 2026-12-11: every face seen by ANY capture is read from the photo; 'inferred' only with 0 cuts).
  python scripts/seoul/bld/coverage.py <area> <id> [--sheet]
Sources: every 360° area pano (refs/roadview/<area>/<pano>/pan-*.jpg, bearing = pan + posefix dh) and the building's own captures
(signs/<id>/cap/*.json). Face samples (u every 1 m × h 1.5/4/8/14/… m) are projected into each shot; a sample counts when it is in frame,
in front, ≤ 80 m away, not hidden behind another NGII footprint (2D ray test) and the face is turned to the camera (back-face test).
→ bld/<id>/work/coverage.json  {face: [{shot, pts, frac, dist, ang, centre}] best first}
→ with --sheet: bld/<id>/work/coverage_<face>.jpg — up to 6 seeing shots per face with the face outline drawn (the photos to READ)."""
import sys, os, json, math, glob, subprocess
import numpy as np
from PIL import Image, ImageDraw
A, BID = sys.argv[1], sys.argv[2]; SHEET = '--sheet' in sys.argv
R = f'C:/VeniceWeb/refs/roadview/{A}'; B = f'{R}/bld/{BID}'; W_ = f'{B}/work'; os.makedirs(W_, exist_ok=True)
spec = json.load(open(f'{B}/spec.json', encoding='utf8'))
FP = spec['footprint']; cx = sum(p[0] for p in FP) / len(FP); cz = sum(p[1] for p in FP) / len(FP)
top = spec.get('heightRef') or 20
KX = 111320 * math.cos(math.radians(37.5025)); KZ = 110574
pf = json.load(open(f'{R}/posefix.json', encoding='utf8')) if os.path.exists(f'{R}/posefix.json') else {}
def fix(pid): return next((v for k, v in pf.items() if pid.startswith(k)), {})

shots = []
for r in json.load(open(f'{R}/captures.json', encoding='utf8')).values():
    fx = fix(r['id']); x = (r['lon'] - 127.115) * KX + fx.get('dx', 0); z = -(r['lat'] - 37.5025) * KZ + fx.get('dz', 0)
    if math.dist((x, z), (cx, cz)) > 90: continue
    for s in r['shots']:
        f = f"{R}/{r['id']}/{s['file']}"
        if os.path.exists(f):
            shots.append({'tag': f"p{(r.get('points') or ['?'])[0]}:{s['file'][4:7]}", 'pano': r['id'], 'file': f, 'x': x, 'z': z, 'rig': fx.get('rigH', 2.65),
                          'h': math.radians(s['pan'] + fx.get('dh', 0)), 'p': math.radians(s.get('tilt', 0)), 'fov': math.radians(s.get('fov', 80)), 'W': 1400, 'H': 860})
for f in sorted(glob.glob(f'{R}/signs/{BID}/cap/*.json')):
    j = json.load(open(f, encoding='utf8'))
    if 'lat' not in j or not os.path.exists(f[:-5] + '.jpg'): continue
    fx = fix(j.get('pano', ''))
    shots.append({'tag': 'cap:' + os.path.basename(f)[:-5], 'pano': j.get('pano', ''), 'file': f[:-5] + '.jpg', 'rig': fx.get('rigH', 2.65),
                  'x': (j['lon'] - 127.115) * KX + fx.get('dx', 0), 'z': -(j['lat'] - 37.5025) * KZ + fx.get('dz', 0),
                  'h': math.radians(j['heading']), 'p': math.radians(j.get('pitch', 0)), 'fov': math.radians(j.get('fov', 80)), 'W': j.get('W', 1400), 'H': j.get('H', 860)})

def project(s, P):
    h, p = s['h'], s['p']
    f = np.array([math.sin(h) * math.cos(p), math.sin(p), -math.cos(h) * math.cos(p)])
    r = np.array([math.cos(h), 0.0, math.sin(h)]); u = np.cross(r, f)
    d = P - np.array([s['x'], s['rig'], s['z']]); zf = d @ f
    fp = (s['H'] / 2) / math.tan(s['fov'] / 2)
    px = s['W'] / 2 + fp * (d @ r) / np.maximum(zf, 1e-3); py = s['H'] / 2 - fp * (d @ u) / np.maximum(zf, 1e-3)
    ok = (zf > 0.5) & (px >= 0) & (px < s['W'] - 1) & (py >= 0) & (py < s['H'] - 1)
    ok &= ~((px < 345) & (py > 580)); ok &= ~(px > s['W'] - 75); ok &= ~((px > s['W'] - 380) & (py < 60))     # Naver UI
    return px, py, ok

# occluders: NGII footprints within 100 m except this building's own
tmp = f'{W_}/.ngii-near.json'
if not os.path.exists(tmp):
    subprocess.run([sys.executable, '-X', 'utf8', 'C:/VeniceWeb/scripts/seoul/bld/ngii.py', str(cx), str(cz), '100', tmp], capture_output=True)
occ = []
for o in json.load(open(tmp, encoding='utf8')):
    ring = o['ring']
    if any(math.dist(o['c'], (cx, cz)) < 3 for _ in [0]): continue          # own ring
    if sum(1 for q in ring if abs(q[0] - cx) < 40 and abs(q[1] - cz) < 40) and o['area'] < 20: continue
    occ.append(np.array(ring))
def seg_hits(p0, p1, ring):
    a = ring; b = np.roll(ring, -1, 0); d = p1 - p0; e = b - a
    den = d[0] * e[:, 1] - d[1] * e[:, 0]; w = a - p0
    with np.errstate(divide='ignore', invalid='ignore'):
        t = (w[:, 0] * e[:, 1] - w[:, 1] * e[:, 0]) / den; u = (w[:, 0] * d[1] - w[:, 1] * d[0]) / den
    return bool(np.any((np.abs(den) > 1e-9) & (t > 0.02) & (t < 0.98) & (u >= 0) & (u <= 1)))

out = {}
for v in spec['volumes']:
    RG = v.get('ring', FP); y0, y1 = v.get('from', 0), v.get('to', top)
    for run in v['runs']:
        i = run['path'][0]; a, b = np.array(RG[i], float), np.array(RG[(i + 1) % len(RG)], float); L = float(np.linalg.norm(b - a))
        if L < 2: continue
        t = (b - a) / L; nn = np.array([t[1], -t[0]]); c = (a + b) / 2
        if (c - [cx, cz]) @ nn < 0: nn = -nn
        us = np.arange(0.5, L, 1.0); hs = [h for h in (1.5, 4, 8, 14, 20, 30, 45, 60) if y0 < h < y1] or [(y0 + y1) / 2]
        S = [(a + t * u_ + nn * 0.05, h) for u_ in us for h in hs]
        # party walls: a sample whose point 0.4 m out lies inside a neighbour's footprint can't be seen from anywhere
        def _inside(r, x, z):
            c_ = False; j = len(r) - 1
            for i_ in range(len(r)):
                xi, zi = r[i_]; xj, zj = r[j]
                if (zi > z) != (zj > z) and x < (xj - xi) * (z - zi) / (zj - zi) + xi: c_ = not c_
                j = i_
            return c_
        party = [any(_inside(rg, *(q[0] + nn * 0.35)) for rg in occ if np.min(np.linalg.norm(rg - q[0], axis=1)) < 60) for q in S]
        P = np.array([[p[0], h, p[1]] for p, h in S])
        res = []
        for s in shots:
            cam = np.array([s['x'], s['z']]); dv = c - cam; dist = float(np.linalg.norm(dv))
            if dist > 80 or (cam - c) @ nn <= 0.3: continue                     # behind the face
            px, py, ok = project(s, P)
            if not ok.any(): continue
            vis = ok & ~np.array(party)
            for k in np.nonzero(ok)[0]:
                q = S[k][0]
                if any(seg_hits(cam, q, rg) for rg in occ if np.min(np.linalg.norm(rg - (cam + q) / 2, axis=1)) < np.linalg.norm(q - cam) / 2 + 30): vis[k] = False
            n = int(vis.sum())
            if n < 2: continue
            ang = math.degrees(math.acos(max(-1, min(1, float(dv @ -nn) / dist))))
            cen = float(np.mean(np.abs(px[vis] - s['W'] / 2) < 0.3 * s['W']))
            res.append({'shot': s['tag'], 'pano': s['pano'], 'file': s['file'], 'pts': n, 'frac': round(n / len(S), 2), 'dist': round(dist, 1), 'ang': round(ang), 'centre': round(cen, 2),
                        'cam': [round(s['x'], 2), round(s['z'], 2), s['rig'], round(math.degrees(s['h']), 2), round(math.degrees(s['p']), 2), round(math.degrees(s['fov']), 2), s['W'], s['H']]})
        # near, frontal, centred cuts first: a close cut that sees part of the face beats a far grazing one that sees all of it
        res.sort(key=lambda q: -(math.sqrt(q['frac']) * (0.5 + q['centre']) * math.sqrt(max(0.05, math.cos(math.radians(q['ang'])))) / (1 + q['dist'] / 15)))
        use = [q for q in res if q['dist'] <= 40 and q['ang'] <= 70]          # orchestrator 2026-12-11: usable = ≤ 40 m and ≤ 70° off the normal
        near = min(res, key=lambda q: q['dist'] + q['ang'] / 10) if res else None
        out[run['face']] = {'L': round(L, 1), 'cuts': len(res), 'usable': len(use), 'usableCuts': [q['shot'] for q in use][:20],
                            'nearest': {'shot': near['shot'], 'dist': near['dist'], 'ang': near['ang']} if near else None,
                            'best': res[:12], 'all': [q['shot'] for q in res]}
json.dump(out, open(f'{W_}/coverage.json', 'w', encoding='utf8'), ensure_ascii=False, indent=1)
for k, v in out.items():
    print(k, f"L {v['L']}", 'cuts', v['cuts'], 'usable', v['usable'], ' '.join(f"{q['shot']}({q['frac']},{q['dist']}m,{q['ang']}°)" for q in v['best'][:5]))

if SHEET:
    for v in spec['volumes']:
        RG = v.get('ring', FP); y0, y1 = v.get('from', 0), v.get('to', top)
        for run in v['runs']:
            fc = out.get(run['face'])
            if not fc or not fc['cuts']: continue
            i = run['path'][0]; a, b = np.array(RG[i], float), np.array(RG[(i + 1) % len(RG)], float)
            tiles = []
            for q in fc['best'][:6]:
                s = next(s for s in shots if s['file'] == q['file'] and s['tag'] == q['shot'])
                im = Image.open(s['file']).convert('RGB'); d = ImageDraw.Draw(im)
                Q = np.array([[a[0], y0 + 0.01, a[1]], [b[0], y0 + 0.01, b[1]], [b[0], y1, b[1]], [a[0], y1, a[1]]])
                # draw the outline sampled along each edge so partly-off-screen edges still show
                for e0, e1 in ((0, 1), (1, 2), (2, 3), (3, 0)):
                    seg = np.array([Q[e0] + (Q[e1] - Q[e0]) * k / 40 for k in range(41)]); px, py, ok = project(s, seg)
                    pts = [(float(x), float(y)) for x, y, o in zip(px, py, ok) if o]
                    if len(pts) > 1: d.line(pts, fill=(255, 40, 200), width=3)
                d.rectangle([0, 0, 520, 18], fill=(0, 0, 0)); d.text((4, 3), f"{BID} {run['face']} ← {q['shot']} {q['dist']} m {q['ang']}° vis {q['frac']}", fill=(255, 255, 0))
                tiles.append(im.resize((700, 430)))
            sh = Image.new('RGB', (1400, 430 * ((len(tiles) + 1) // 2)))
            for j, tl in enumerate(tiles): sh.paste(tl, ((j % 2) * 700, (j // 2) * 430))
            sh.save(f"{W_}/coverage_{run['face']}.jpg", quality=86)

"""Aimed sign shots: cover a facade rectangle (face of the loader's masses, s0..s1 along it, y0..y1 above base) from given panos.
  python scripts/seoul/bld/signs/aim.py <B> <tag> <mass>:<faceI> <s0> <s1> <y0> <y1> <pano-prefix> [<pano-prefix> ...] [--fov 30]
Appends shots to refs/roadview/yangjae/signs/<B>/aim.json (capture with capture.mjs <B> --plan aim.json)."""
import json, math, sys, os
sys.path.insert(0, os.path.dirname(__file__))
from measure import mass_faces, base_alt, R, KX, KZ, pf
args = sys.argv[1:]
fovmax = 30.0
if '--fov' in args: i = args.index('--fov'); fovmax = float(args[i + 1]); del args[i:i + 2]
bid, tag, mf, s0, s1, y0, y1 = args[:7]; prefixes = args[7:]
m, fi = map(int, mf.split(':')); s0, s1, y0, y1 = map(float, (s0, s1, y0, y1))
faces_all, ring, _ = mass_faces(bid); f = next(q for q in faces_all[m] if q['i'] == fi)
ba, _ = base_alt(bid, ring)
known = {}
for q in json.load(open(R + 'signs/panos-known.json')): known[q['id']] = q
for c in json.load(open(R + 'captures.json', encoding='utf8')).values(): known.setdefault(c['id'], {'id': c['id'], 'lat': c['lat'], 'lon': c['lon'], 'alt': c.get('altitude'), 'x': (c['lon'] - 127.115) * KX, 'z': -(c['lat'] - 37.5025) * KZ})
out_f = R + f'signs/{bid}/aim.json'
plan = json.load(open(out_f, encoding='utf8')) if os.path.exists(out_f) else {'id': bid, 'faces': []}
face = next((q for q in plan['faces'] if q['i'] == f'{m}:{fi}'), None)
if not face: face = {'i': f'{m}:{fi}', 'bearing': round(f['bearing']), 'L': round(f['L'], 1), 'shots': []}; plan['faces'].append(face)
for pre in prefixes:
    q = next(v for k, v in known.items() if k.startswith(pre))
    fx = next((v for k, v in pf.items() if q['id'].startswith(k)), {})
    cx, cz = q['x'] + fx.get('dx', 0), q['z'] + fx.get('dz', 0); dh = fx.get('dh', 0)
    camY = (q['alt'] + 2.65 - ba) if (q.get('alt') is not None and ba is not None) else 2.65
    P = lambda s: (f['a'][0] + f['dx'] * s * f['L'], f['a'][1] + f['dz'] * s * f['L'])
    pa, pb = P(s0), P(s1)
    ha = math.degrees(math.atan2(pa[0] - cx, -(pa[1] - cz))); hb = math.degrees(math.atan2(pb[0] - cx, -(pb[1] - cz)))
    span = ((hb - ha + 540) % 360) - 180
    dmin = min(math.dist((cx, cz), pa), math.dist((cx, cz), pb)); dmid = math.dist((cx, cz), P((s0 + s1) / 2))
    vt, vb = math.degrees(math.atan2(y1 - camY, dmid)), math.degrees(math.atan2(y0 - camY, dmid))
    vspan = vt - vb + 3
    n_h = max(1, math.ceil((abs(span) + 3) / (fovmax * 1400 / 860)))
    n_v = max(1, math.ceil(vspan / fovmax))
    for i in range(n_h):
        hd = ha + span * (i + 0.5) / n_h
        for j in range(n_v):
            pt = vb + (vt - vb) * (j + 0.5) / n_v
            fov = max(12, min(fovmax, max(vspan / n_v, (abs(span) / n_h + 3) * 860 / 1400)))
            face['shots'].append({'pano': q['id'], 'heading': round((hd - dh) % 360, 1), 'pitch': round(pt, 1), 'fov': round(fov, 1), 'tag': f'{tag}-{i}{j}', 'd': round(dmid, 1)})
    print(pre, q['id'][:8], 'dist', round(dmid, 1), 'shots', n_h * n_v)
json.dump(plan, open(out_f, 'w', encoding='utf8'), ensure_ascii=False, indent=1)

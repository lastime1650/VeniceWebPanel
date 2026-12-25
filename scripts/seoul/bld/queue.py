"""Order the remaining replica buildings of an area: visibility from road-view points (Σ 1/d within 70 m, ×1.5 for panos on 강남대로)
plus building type from MOLIT GIS건물통합정보 (use, floors, height, 사용승인일) for grouping.
  python scripts/seoul/bld/queue.py yangjae  → refs/roadview/<area>/bld/queue/queue.json + queue.md"""
import sys, json, math, struct, os
import pyproj
A = sys.argv[1]; R = f'C:/VeniceWeb/refs/roadview/{A}'
KX = 111320 * math.cos(math.radians(37.5025)); KZ = 110574
loc = lambda lat, lon: ((lon - 127.115) * KX, -(lat - 37.5025) * KZ)
caps = json.load(open(f'{R}/captures.json', encoding='utf8'))
P = [(*loc(c['lat'], c['lon']), 1.5 if '강남대로' in (c.get('title') or '') else 1.0) for c in caps.values() if 'lat' in c]
S = json.load(open(f'C:/VeniceWeb/public/replica/{A}.buildings.json', encoding='utf8'))['buildings']
# MOLIT layer: nearest record to each key
D = 'C:/VeniceWeb/data/seoul/src/molit/gisbld/x/AL_D010_11_20261209'
inv = pyproj.Transformer.from_crs(5186, 4326, always_xy=True)
db = open(D + '.dbf', 'rb').read(); hl, rl = struct.unpack('<HH', db[8:12]); flds = []; off = 1
for i in range(32, hl - 1, 32):
    nm = db[i:i + 11].split(b'\0')[0].decode(); ln = db[i + 16]; flds.append((nm, off, ln)); off += ln
fi = {n: (o, l) for n, o, l in flds}
def rec(k, f): r = db[hl + k * rl: hl + (k + 1) * rl]; o, l = fi[f]; return r[o:o + l].decode('cp949', 'ignore').strip().strip('\x00')
keys = [(b['id'], b['key']) for b in S if not b.get('remove')]
xs = [k[1][0] for k in keys]; zs = [k[1][1] for k in keys]
fwd = pyproj.Transformer.from_crs(4326, 5186, always_xy=True)
def to5186(x, z): return fwd.transform(127.115 + x / KX, 37.5025 - z / KZ)
E0, N0 = to5186(min(xs) - 60, max(zs) + 60); E1, N1 = to5186(max(xs) + 60, min(zs) - 60)
sh = open(D + '.shp', 'rb').read(); p = 100; k = 0; polys = []
while p < len(sh):
    cl = struct.unpack('>i', sh[p + 4:p + 8])[0] * 2; c = p + 8
    if struct.unpack('<i', sh[c:c + 4])[0] in (5, 15, 25):
        x0, y0, x1, y1 = struct.unpack('<4d', sh[c + 4:c + 36])
        if x1 > min(E0, E1) and x0 < max(E0, E1) and y1 > min(N0, N1) and y0 < max(N0, N1):
            npr, npt = struct.unpack('<2i', sh[c + 36:c + 44]); pr = struct.unpack(f'<{npr}i', sh[c + 44:c + 44 + 4 * npr]); q = c + 44 + 4 * npr
            pts = []
            for i in range(pr[0], pr[1] if npr > 1 else npt):
                e, n = struct.unpack('<2d', sh[q + 16 * i:q + 16 * i + 16]); lon, lat = inv.transform(e, n); pts.append(loc(lat, lon))
            polys.append((k, pts))
    p += 8 + cl; k += 1
def inside(r, x, z):
    c = False; j = len(r) - 1
    for i in range(len(r)):
        xi, zi = r[i]; xj, zj = r[j]
        if (zi > z) != (zj > z) and x < (xj - xi) * (z - zi) / (zj - zi) + xi: c = not c
        j = i
    return c
def kind(use, fl):
    if '공동주택' in use or '주택' in use: return 'residential'
    if '업무' in use and fl >= 7: return 'office-tower'
    if fl >= 9: return 'tower-mixed'
    if fl <= 6: return 'lowrise-shops'
    return 'midrise-mixed'
out = []
for b in S:
    if b.get('remove'): continue
    x, z = b['key']; vis = sum(w / max(math.dist((x, z), (px, pz)), 8) for px, pz, w in P if math.dist((x, z), (px, pz)) < 70)
    m = next((r for r in polys if inside(r[1], x, z)), None)
    if m is None:
        cand = sorted(polys, key=lambda r: min(math.dist((x, z), q) for q in r[1]))[:1]; m = cand[0] if cand else None
    a = {f: rec(m[0], f) for f in ('A9', 'A16', 'A26', 'A27', 'A13', 'A24', 'A12', 'A5')} if m else {}
    try: fl = int(float(a.get('A26') or 0))
    except ValueError: fl = 0
    out.append({'id': b['id'], 'done': 'model' in b, 'vis': round(vis, 2), 'kind': kind(a.get('A9', ''), fl), 'use': a.get('A9'), 'floors': fl,
                'height': a.get('A16'), 'approved': a.get('A13'), 'name': a.get('A24'), 'jibun': a.get('A5'), 'area': a.get('A12'), 'key': b['key']})
todo = sorted([o for o in out if not o['done']], key=lambda o: -o['vis'])
os.makedirs(f'{R}/bld/queue', exist_ok=True)
json.dump(out, open(f'{R}/bld/queue/queue.json', 'w', encoding='utf8'), ensure_ascii=False, indent=1)
with open(f'{R}/bld/queue/queue.md', 'w', encoding='utf8') as f:
    f.write('# Building queue (visibility from road-view points; MOLIT GIS type — ledger still decides)\n\n| # | id | vis | type | use | F | h | approved | name |\n|---|---|---|---|---|---|---|---|---|\n')
    for i, o in enumerate(todo, 1): f.write(f"| {i} | {o['id']} | {o['vis']} | {o['kind']} | {o['use']} | {o['floors']} | {o['height']} | {o['approved']} | {o['name']} |\n")
for i, o in enumerate(todo[:46], 1): print(i, o['id'], o['vis'], o['kind'], o['use'], o['floors'], o['height'], o['approved'], o['name'])

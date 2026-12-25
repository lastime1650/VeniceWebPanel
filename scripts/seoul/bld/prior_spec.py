"""Pipeline v2 step [0]: starting spec for every remaining building of an area, in one pass (no lock, CPU + ledger API cached).
  python scripts/seoul/bld/prior_spec.py <area> [ids…]   → refs/roadview/<area>/bld/<id>/spec.prior.json (+ ledger.json if missing)
Every value carries its source; everything not yet checked on a photo is flagged prior. Facade parts come from type presets
(queue.json type) and MUST be overwritten from the photos for street faces (spec.override.json, step [2]).
  plan     NGII 1:5,000 ring found through MOLIT GIS A21 (= NGII UFID); kept when within ±5 % of the ledger 건축면적, else flagged
  floors   ledger (건축물대장 API) > MOLIT GIS (A16, A26); 1F by use (shops 4.0, office 4.2, housing 3.0); typical = (H − 1F − parapet 1.2) / (F − 1)
  faces    every ring edge; street = a road-view capture within 40 m on its outward side
  signs    signs/<id>/blender-spec.json projected onto the parallel ring edge (height = v above the sign's own pavement)"""
import sys, os, json, math, struct, subprocess
import pyproj
A = sys.argv[1]; ONLY = set(sys.argv[2:])
R = f'C:/VeniceWeb/refs/roadview/{A}'
KX = 111320 * math.cos(math.radians(37.5025)); KZ = 110574
loc = lambda lat, lon: ((lon - 127.115) * KX, -(lat - 37.5025) * KZ)

def read_dbf(path):
    db = open(path, 'rb').read(); n = struct.unpack('<I', db[4:8])[0]; hl, rl = struct.unpack('<HH', db[8:12]); fl = []; off = 1
    for i in range(32, hl - 1, 32):
        nm = db[i:i + 11].split(b'\0')[0].decode(); ln = db[i + 16]; fl.append((nm, off, ln)); off += ln
    return db, n, hl, rl, {nm: (o, l) for nm, o, l in fl}

def read_polys(shp, crs, bbox):
    inv = pyproj.Transformer.from_crs(crs, 4326, always_xy=True); fwd = pyproj.Transformer.from_crs(4326, crs, always_xy=True)
    (x0, z0), (x1, z1) = bbox
    E = [fwd.transform(127.115 + x / KX, 37.5025 - z / KZ) for x, z in ((x0, z0), (x1, z1))]
    eA, eB = min(E[0][0], E[1][0]), max(E[0][0], E[1][0]); nA, nB = min(E[0][1], E[1][1]), max(E[0][1], E[1][1])
    sh = open(shp, 'rb').read(); p = 100; k = 0; out = {}
    while p < len(sh):
        cl = struct.unpack('>i', sh[p + 4:p + 8])[0] * 2; c = p + 8
        if struct.unpack('<i', sh[c:c + 4])[0] in (5, 15, 25):
            bx0, by0, bx1, by1 = struct.unpack('<4d', sh[c + 4:c + 36])
            if bx1 > eA and bx0 < eB and by1 > nA and by0 < nB:
                npr, npt = struct.unpack('<2i', sh[c + 36:c + 44]); pr = struct.unpack(f'<{npr}i', sh[c + 44:c + 44 + 4 * npr]); q = c + 44 + 4 * npr
                ring = []
                for i in range(pr[0], pr[1] if npr > 1 else npt):
                    e, nn = struct.unpack('<2d', sh[q + 16 * i:q + 16 * i + 16]); lon, lat = inv.transform(e, nn); ring.append(loc(lat, lon))
                out[k] = ring
        p += 8 + cl; k += 1
    return out

def area(P): return abs(sum(P[i][0] * P[(i + 1) % len(P)][1] - P[(i + 1) % len(P)][0] * P[i][1] for i in range(len(P)))) / 2
def inside(r, x, z):
    c = False; j = len(r) - 1
    for i in range(len(r)):
        xi, zi = r[i]; xj, zj = r[j]
        if (zi > z) != (zj > z) and x < (xj - xi) * (z - zi) / (zj - zi) + xi: c = not c
        j = i
    return c
def simplify(ring, tol=0.35):
    """merge sub-metre jogs: drop vertices whose removal moves the outline < tol (below source error)"""
    P = [tuple(p) for p in ring]
    if len(P) > 3 and math.dist(P[0], P[-1]) < 1e-6: P = P[:-1]
    changed = True
    while changed and len(P) > 4:
        changed = False
        for i in range(len(P)):
            a, b, c = P[i - 1], P[i], P[(i + 1) % len(P)]
            L = math.dist(a, c)
            if L < 1e-6: continue
            d = abs((c[0] - a[0]) * (a[1] - b[1]) - (a[0] - b[0]) * (c[1] - a[1])) / L
            if d < tol or math.dist(a, b) < 0.4:
                P.pop(i); changed = True; break
    return [[round(x, 2), round(z, 2)] for x, z in P]

# ── inputs
queue = {q['id']: q for q in json.load(open(f'{R}/bld/queue/queue.json', encoding='utf8'))}
blds = {b['id']: b for b in json.load(open(f'C:/VeniceWeb/public/replica/{A}.buildings.json', encoding='utf8'))['buildings']}
ids = [i for i, q in queue.items() if not q['done'] and (not ONLY or i in ONLY)]
caps = json.load(open(f'{R}/captures.json', encoding='utf8'))
CAP = [loc(c['lat'], c['lon']) for c in caps.values() if 'lat' in c]
xs = [queue[i]['key'][0] for i in ids]; zs = [queue[i]['key'][1] for i in ids]
BB = ((min(xs) - 80, min(zs) - 80), (max(xs) + 80, max(zs) + 80))
MOL = 'C:/VeniceWeb/data/seoul/src/molit/gisbld/x/AL_D010_11_20261209'; NG = 'C:/VeniceWeb/data/seoul/src/ngii/contin5000/x_N3A_B0010000/N3A_B0010000'
mpoly = read_polys(MOL + '.shp', 5186, BB); mdb = read_dbf(MOL + '.dbf')
npoly = read_polys(NG + '.shp', 5179, BB); ndb = read_dbf(NG + '.dbf')
def fld(dbt, k, f):
    db, n, hl, rl, fi = dbt; o, l = fi[f]; return db[hl + k * rl + o: hl + k * rl + o + l].decode('cp949', 'ignore').strip().strip('\x00')
ufid2ng = {fld(ndb, k, 'UFID'): k for k in npoly}

PRESET = {     # starting facade parts by type (prior: street faces are overwritten from the photos)
  'lowrise-shops': {'wall': {'mat': 'ph:rectangular_facade_tiles', 'tint': '#b7aea2'}, 'win': [1.6, 1.5, 0.9], 'bay': 3.0, 'band': False, 'fl1': 4.0},
  'midrise-mixed': {'wall': {'mat': 'ph:granite_tile_03', 'tint': '#c4c1bb'}, 'win': [1.8, 1.6, 0.85], 'bay': 3.2, 'band': True, 'fl1': 4.0},
  'tower-mixed':   {'wall': {'mat': 'ph:granite_tile_03', 'tint': '#cfcdc8'}, 'win': [1.6, 1.6, 0.85], 'bay': 2.8, 'band': False, 'fl1': 4.2, 'podium': 2},
  'office-tower':  {'wall': {'mat': 'ph:exterior_wall_cladding', 'tint': '#9aa0a4'}, 'curtain': True, 'fl1': 4.5},
  'residential':   {'wall': {'mat': 'ph:painted_concrete_02', 'tint': '#e2dfd8'}, 'win': [2.2, 1.4, 0.9], 'bay': 3.6, 'balcony': True, 'fl1': 3.0},
}
GLASS, SHOPG, FRAME = '#56656a', '#283035', '#3b3e41'

def ledger_for(bid, pnu):
    p = f'{R}/bld/{bid}/ledger.json'
    if not os.path.exists(p) and pnu and len(pnu) == 19:
        os.makedirs(f'{R}/bld/{bid}', exist_ok=True)
        subprocess.run([sys.executable, '-X', 'utf8', 'C:/VeniceWeb/scripts/seoul/bld/ledger.py', A, bid, pnu[:5], pnu[5:10], pnu[11:15], pnu[15:19]], capture_output=True, timeout=120)
    return json.load(open(p, encoding='utf8')) if os.path.exists(p) else None

def signs_onto(bid, ring):
    sp_p = f'{R}/signs/{bid}/blender-spec.json'
    if not os.path.exists(sp_p): return []
    sp = json.load(open(sp_p, encoding='utf8')); out = []; n = len(ring)
    edges = [(i, ring[i], ring[(i + 1) % n]) for i in range(n)]
    for sg in sp['signs']:
        f = sp['faces'].get(sg['face'])
        if not f: continue
        a, b = f['a'], f['b']; L = math.dist(a, b); t = ((b[0] - a[0]) / L, (b[1] - a[1]) / L)
        P = (a[0] + t[0] * sg['u'], a[1] + t[1] * sg['u']); best = None
        for (i, p, q) in edges:
            dx, dz = q[0] - p[0], q[1] - p[1]; ll = math.hypot(dx, dz)
            if ll < max(0.5, sg['w'] * 0.5): continue
            dot = (dx * t[0] + dz * t[1]) / ll
            if abs(dot) < 0.8: continue
            tt = ((P[0] - p[0]) * dx + (P[1] - p[1]) * dz) / ll ** 2; tc = max(0.0, min(1.0, tt))
            c = (p[0] + dx * tc, p[1] + dz * tc); dd = math.dist(c, P)
            pp, qq, uu = (p, q, tc * ll) if dot > 0 else (q, p, (1 - tc) * ll)
            # review 2026-12-11: a sign must FIT its face — short faces next to the sign's point used to win and the sign hung off the end
            uu = min(max(uu, sg['w'] / 2), ll - sg['w'] / 2) if ll >= sg['w'] else ll / 2
            sc = dd + 3.0 * max(0.0, sg['w'] - ll)
            if best is None or sc < best[0]: best = (sc, i, pp, qq, uu)
        if best is None: continue
        art = f"{R}/signs/{bid}/{sg['art']['front']}"
        y = max(sg['v'], sg['h'] / 2 + 0.05)
        out.append({'id': sg['id'], 'edge': best[1], 'a': list(best[2]), 'b': list(best[3]), 'u': round(best[4], 2), 'y': round(y, 2), 'w': sg['w'], 'h': sg['h'],
                    'out': sg.get('out', 0.0) or 0.0, 'depth': sg.get('depth', 0.04), 'type': sg['type'], 'art': art, 'alpha': sg['type'] in ('channel', 'film'),
                    'ret': sg['materials']['return'], 'parody': sg['parody'], 'moved': round(best[0], 2), 'prior': True})
    return out

summary = []
for bid in ids:
    q = queue[bid]; kx, kz = q['key']; ev = {}; flags = []
    # MOLIT record at the key
    mk = next((k for k, r in mpoly.items() if inside(r, kx, kz)), None)
    if mk is None: mk = min(mpoly, key=lambda k: min(math.dist((kx, kz), p) for p in mpoly[k]))
    M = {f: fld(mdb, mk, f) for f in ('A2', 'A5', 'A9', 'A12', 'A13', 'A16', 'A21', 'A24', 'A26', 'A27')}
    ev['gis'] = f"MOLIT GIS: {M['A24'] or '(no name)'} 지번 {M['A5']}, {M['A9']}, {M['A26']}F/B{M['A27']}, {M['A16']} m, 건축면적 {M['A12']}, 승인 {M['A13']}"
    led = ledger_for(bid, M['A2']); T = (led or {}).get('title') or []
    def tscore(t):     # the title of THIS building on a multi-building lot: same floors / name as GIS, then the area nearest the GIS footprint
        sc = 0
        if str(t.get('grndFlrCnt')) == str(int(float(M['A26'] or 0))): sc += 2
        if M['A24'] and M['A24'] in (t.get('bldNm') or ''): sc += 3
        return (sc, -abs(float(t.get('archArea') or 0) - float(M['A12'] or 0)))
    t0 = max(T, key=tscore) if T else {}
    # plan
    ng = ufid2ng.get(M['A21'])
    if ng is None:     # best overlap with the GIS polygon (sample its interior), never a sliver that merely contains the key
        mr = mpoly[mk]; mx0, mz0 = min(p[0] for p in mr), min(p[1] for p in mr); mx1, mz1 = max(p[0] for p in mr), max(p[1] for p in mr)
        samp = [(mx0 + (mx1 - mx0) * (i + 0.5) / 12, mz0 + (mz1 - mz0) * (j + 0.5) / 12) for i in range(12) for j in range(12)]
        samp = [p for p in samp if inside(mr, *p)]
        cand = [(sum(1 for p in samp if inside(r, *p)), k) for k, r in npoly.items() if min(math.dist((kx, kz), p) for p in r) < 60]
        cand = [c for c in cand if c[0] > 0]
        ng = max(cand)[1] if cand else None
        if ng is not None: ev['planLink'] = 'NGII ring by overlap with the GIS polygon (A21 link missing)'
    ring = simplify(npoly[ng]) if ng is not None else simplify(mpoly[mk])
    ra = area(ring); la = float(t0.get('archArea') or 0) or float(M['A12'] or 0)
    ev['plan'] = f"NGII ring {fld(ndb, ng, 'UFID') if ng is not None else '—'} ({ra:.1f} m², jogs < 0.35 m merged); ledger 건축면적 {t0.get('archArea')}; GIS {M['A12']}"
    if la and abs(ra / la - 1) > 0.05: flags.append(f'plan area {ra:.0f} vs ledger {la:.0f} (>5 %): check ledger date vs survey and the aerial')
    # floors and levels
    F = int(t0.get('grndFlrCnt') or 0) or int(float(M['A26'] or 0) or 0); H = float(t0.get('heit') or 0) or float(M['A16'] or 0)
    use = t0.get('mainPurpsCdNm') or M['A9'] or ''
    typ = ('residential' if '주택' in use else 'office-tower' if '업무' in use and F >= 7 else 'tower-mixed' if F >= 9 else 'lowrise-shops' if F <= 6 else 'midrise-mixed')
    pre = PRESET[typ]; fl1 = pre['fl1']
    if F <= 0: F = 3; flags.append('no floor count: 3 assumed')
    if H <= 0 or H / F < 2.4 or H / F > 6: flags.append(f'height {H} m for {F}F looks wrong: 3.3 m per floor used'); H = fl1 + 3.3 * (F - 1) + 1.2
    par = 1.2; typf = round((H - fl1 - par) / (F - 1), 2) if F > 1 else 0
    if F > 1 and not 2.6 <= typf <= 4.5: flags.append(f'typical floor {typf} m out of range'); typf = max(2.6, min(4.5, typf)); par = round(H - fl1 - typf * (F - 1), 2)
    floors = [0.0] + [round(fl1 + typf * k, 2) for k in range(F - 1)]; roof = round(fl1 + typf * (F - 1), 2) if F > 1 else fl1
    ev['height'] = f"ledger {t0.get('heit')} m {t0.get('grndFlrCnt')}F ({t0.get('useAprDay')}) / GIS {M['A16']} m {M['A26']}F → roof {roof} + parapet {par} (inferred) = {round(roof + par, 2)}; 1F {fl1} by use, typical {typf}"
    # faces
    n = len(ring); sa = sum(ring[i][0] * ring[(i + 1) % n][1] - ring[(i + 1) % n][0] * ring[i][1] for i in range(n))
    faces = {}
    for i in range(n):
        a, b = ring[i], ring[(i + 1) % n]; L = math.dist(a, b)
        t = ((b[0] - a[0]) / L, (b[1] - a[1]) / L); nn = (t[1], -t[0]) if sa < 0 else (-t[1], t[0])
        c = ((a[0] + b[0]) / 2, (a[1] + b[1]) / 2)
        street = any(math.dist(p, c) < 40 and (p[0] - c[0]) * nn[0] + (p[1] - c[1]) * nn[1] > 0.5 for p in CAP) and L >= 2.0
        zones = {}
        if L >= 2.0:
            if pre.get('curtain'):
                zones['up'] = {'type': 'curtain', 'y': [fl1, roof], 'bay': 1.5, 'transoms': [round(f + t_, 2) for f in floors[1:] for t_ in (0.0, 1.0)], 'glass': GLASS, 'frameColor': FRAME, 'kind': 'office'}
            else:
                zones['up'] = {'type': 'windows', 'u': [0, L], 'y': [fl1, roof], 'floors': floors[1:], 'win': pre['win'], 'bay': pre['bay'], 'glass': GLASS, 'frameColor': FRAME,
                               'depth': 0.18, 'roomDepth': 4.0, 'kind': 'office' if typ in ('office-tower',) else 0}
            if street:
                if typ == 'residential':
                    zones['g'] = {'type': 'windows', 'u': [0, L], 'y': [0, fl1], 'floors': [0.0], 'win': [1.6, 1.4, 0.9], 'bay': pre['bay'], 'glass': GLASS, 'frameColor': FRAME, 'depth': 0.18}
                else:
                    zones['g'] = {'type': 'shopfront', 'u': [0.3, max(0.31, L - 0.3)], 'y': [0, fl1], 'cols': [], 'depth': 0.3, 'glassH': fl1 - 0.4, 'transom': 2.8,
                                  'glass': SHOPG, 'frameColor': FRAME, 'roomDepth': 7.0, 'mullions': [round(1.5 * k, 2) for k in range(1, int(L / 1.5))], 'kind': 'retail'}
            if pre.get('band'):
                zones['bands'] = {'type': 'band', 'u': [0, L], 'y': [fl1 - 0.35, fl1], 'out': 0.06, 'color': '#8c8a86'}
        faces[f'f{i}'] = {'edge': i, 'L': round(L, 2), 'street': street, 'zones': zones, 'items': [], 'prior': True}
    vols = [{'name': 'main', 'from': 0, 'to': roof, 'faces': 'f', 'parapet': {'h': par, 't': 0.25}, 'roof': {'color': '#8a8c8c'}}]
    spec = {'id': bid, 'name': t0.get('bldNm') or M['A24'] or bid, 'key': [kx, kz], 'base': 0.0, 'type': typ, 'footprint': ring, 'areaRef': round(ra, 1) if (la and abs(ra / la - 1) <= 0.05) else (la or None),   # accepted plan → QA checks the geometry against it; else forces a decision
            'heightRef': round(roof + par, 2), 'levels': {'floors': floors, 'roof': roof, 'parapet': par, 'fl1': fl1, 'typ': typf},
            'wall': pre['wall'], 'faces': faces, 'volumes': vols, 'artSigns': signs_onto(bid, ring), 'evidence': ev, 'flags': flags,
            'inferred': ['all facade parts (type preset) until overwritten from photos', 'parapet height 1.2 m', '1F height by use'], 'prior': True}
    os.makedirs(f'{R}/bld/{bid}', exist_ok=True)
    json.dump(spec, open(f'{R}/bld/{bid}/spec.prior.json', 'w', encoding='utf8'), ensure_ascii=False, indent=1)
    summary.append((bid, typ, F, round(H, 1), round(ra), la, sum(1 for f in faces.values() if f['street']), len(spec['artSigns']), '; '.join(flags)))
    print(bid, typ, f'{F}F {H:.1f}m', f'ring {ra:.0f} ledger {la}', 'street', summary[-1][6], 'signs', summary[-1][7], '|', '; '.join(flags))

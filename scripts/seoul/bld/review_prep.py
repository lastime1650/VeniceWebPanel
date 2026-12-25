"""Pipeline v2 step [4] helpers (no lock, CPU only).
  python scripts/seoul/bld/review_prep.py routes <area> <id>   → bld/<id>/work/walk.json + compare points (printed)
  python scripts/seoul/bld/review_prep.py sheet  <area> <id>   → bld/<id>/work/review.jpg (one sheet: compare + walk grid + QA + overlap)
Street faces: footprint edges ≥ 5 m with a road-view capture within 40 m on the outward side. Routes at 2/5/15 m (15 m also 25° up),
plus one square view onto every ground opening of the spec."""
import sys, json, math, os, glob
mode, A, BID = sys.argv[1], sys.argv[2], sys.argv[3]
R = f'C:/VeniceWeb/refs/roadview/{A}'; W = f'{R}/bld/{BID}/work'; os.makedirs(W, exist_ok=True)
spec = json.load(open(f'{R}/bld/{BID}/spec.json', encoding='utf8'))
FP = spec['footprint']; n = len(FP)
cx = sum(p[0] for p in FP) / n; cz = sum(p[1] for p in FP) / n
KX = 111320 * math.cos(math.radians(37.5025)); KZ = 110574
caps = json.load(open(f'{R}/captures.json', encoding='utf8'))
P = [((c['lon'] - 127.115) * KX, -(c['lat'] - 37.5025) * KZ, c.get('points', [])) for c in caps.values() if 'lat' in c]

def _others(area, bid):
    import json as _j, os as _o, math as _m
    f = f'C:/VeniceWeb/refs/roadview/{area}/bld/{bid}/work/.ngii-near.json'
    if not _o.path.exists(f): return []
    sp = _j.load(open(f'C:/VeniceWeb/refs/roadview/{area}/bld/{bid}/spec.json', encoding='utf8'))['footprint']
    cx = sum(p[0] for p in sp) / len(sp); cz = sum(p[1] for p in sp) / len(sp)
    return [o['ring'] for o in _j.load(open(f, encoding='utf8')) if _m.dist(o['c'], (cx, cz)) > 3]

def inside(r, x, z):
    c = False; j = len(r) - 1
    for i in range(len(r)):
        xi, zi = r[i]; xj, zj = r[j]
        if (zi > z) != (zj > z) and x < (xj - xi) * (z - zi) / (zj - zi) + xi: c = not c
        j = i
    return c

def outward(a, b):
    L = math.dist(a, b); t = ((b[0] - a[0]) / L, (b[1] - a[1]) / L); nn = (t[1], -t[0]); c = ((a[0] + b[0]) / 2, (a[1] + b[1]) / 2)
    if (c[0] - cx) * nn[0] + (c[1] - cz) * nn[1] < 0: nn = (-nn[0], -nn[1])
    return L, t, nn, c

if mode == 'routes':
    OTHERS = _others(A, BID)
    routes = []
    for i in range(n):
        a, b = FP[i], FP[(i + 1) % n]; L, t, nn, c = outward(a, b)
        if L < 5: continue
        if not any(math.dist((px, pz), c) < 40 and (px - c[0]) * nn[0] + (pz - c[1]) * nn[1] > 0 for px, pz, _ in P): continue
        for d in (2, 5, 15):
            e = (c[0] + nn[0] * d, c[1] + nn[1] * d)
            if inside(FP, *e): continue          # standpoint inside the building (face in a notch): no view
            if any(inside(rg, *e) for rg in OTHERS): continue   # standpoint inside a neighbour (face against a party wall / narrow gap): no view
            routes.append({'tag': f'f{i}-{d}m', 'pts': [[round(e[0], 2), round(e[1], 2)], [round(c[0], 2), round(c[1], 2)]], 'eye': 1.6, 'step': 10, 'pitch': [0, 25] if d == 15 else [0]})
    # square views onto ground openings (car parks)
    for vol in spec['volumes']:
        for run in vol.get('runs', []):
            for z in run.get('zones', []):
                if z['type'] != 'opening' or z.get('y', [0])[0] > 0.5: continue
                i = run['path'][0]; a, b = FP[i], FP[(i + 1) % n]; L, t, nn, _ = outward(a, b)
                um = (z['u'][0] + z['u'][1]) / 2; c = (a[0] + t[0] * um, a[1] + t[1] * um); e = (c[0] + nn[0] * 8, c[1] + nn[1] * 8)
                routes.append({'tag': f'open-{run["face"]}', 'pts': [[round(e[0], 2), round(e[1], 2)], [round(c[0], 2), round(c[1], 2)]], 'eye': 1.6, 'step': 10, 'pitch': [0]})
    json.dump({'routes': routes}, open(f'{W}/walk.json', 'w'), indent=1)
    pts = sorted({(round(math.dist((px, pz), (cx, cz)), 1), p) for px, pz, ps in P for p in ps if math.dist((px, pz), (cx, cz)) < 45})
    best = []
    for d, p in pts:
        if p not in best: best.append(p)
    print('ROUTES', len(routes), 'POINTS', ' '.join(str(p) for p in best[:1]))      # one nearest point per building (batch compare time)

elif mode == 'sheet':
    from PIL import Image, ImageDraw
    tiles = []
    for f in sorted(glob.glob(f'{W}/walk/*/f000*.jpg')):
        tag = f.replace('\\', '/').split('/')[-2] + ('↑' if '_d' in f else '')
        tiles.append((tag, Image.open(f).convert('RGB').resize((480, 270))))
    cols = 4; rows = (len(tiles) + cols - 1) // cols
    cmp = [Image.open(f).convert('RGB') for f in sorted(glob.glob(f'{W}/compare-p*.jpg'))]      # before/after Workbench panels dropped (orchestrator 2026-12-12)
    cmp = [c.resize((1920, int(c.height * 1920 / c.width))) for c in cmp]
    H = sum(c.height for c in cmp) + rows * 270 + 90
    sheet = Image.new('RGB', (1920, H), (20, 20, 20)); d = ImageDraw.Draw(sheet); y = 0
    for c in cmp: sheet.paste(c, (0, y)); y += c.height
    for k, (tag, im) in enumerate(tiles):
        x0, y0 = (k % cols) * 480, y + (k // cols) * 270; sheet.paste(im, (x0, y0)); d.rectangle([x0, y0, x0 + 150, y0 + 18], fill=(0, 0, 0)); d.text((x0 + 4, y0 + 3), tag, fill=(255, 255, 0))
    y += rows * 270
    qa = json.load(open(f'{R}/bld/{BID}/out/{BID}.qa.json', encoding='utf8')) if os.path.exists(f'{R}/bld/{BID}/out/{BID}.qa.json') else {}
    ov = open(f'{W}/overlap.txt', encoding='utf8').read().strip() if os.path.exists(f'{W}/overlap.txt') else '?'
    d.text((8, y + 8), f"{BID}  QA ok={qa.get('ok')} leaks={len(qa.get('leaks', []))} warn={len(qa.get('leakWarnings', []))} flipped={qa.get('mesh', {}).get('flipped')} "
                       f"top={qa.get('dims', {}).get('top')} ref={qa.get('dims', {}).get('topRef')} tris={qa.get('budget', {}).get('tris')}", fill=(255, 255, 255))
    d.text((8, y + 36), 'overlap: ' + (ov or 'none')[:220], fill=(255, 255, 255))
    sheet.save(f'{W}/review.jpg', quality=88); print('SHEET', f'{W}/review.jpg', sheet.size)

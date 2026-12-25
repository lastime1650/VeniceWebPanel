"""Per-building contact sheet of the existing road-view pan shots that see it (local reference only, never a texture).
  python scripts/seoul/bld/signs/sheet.py <B id> [maxDist=90] [radius=20]
→ refs/roadview/yangjae/signs/<B>/sheet-<n>.jpg + shots.json (pano, point, pan file, bearing, range, crop)"""
import json, math, os, sys
from PIL import Image, ImageDraw
R = 'refs/roadview/yangjae/'
KX = 111320 * math.cos(math.radians(37.5025)); KZ = 110574; F = 430 / math.tan(math.radians(40))
bid = sys.argv[1]; maxd = float(sys.argv[2]) if len(sys.argv) > 2 else 90; rad = float(sys.argv[3]) if len(sys.argv) > 3 else 20
B = [b for b in json.load(open(R[:-1].replace('roadview/yangjae', '') + '../public/replica/yangjae.buildings.json' if False else 'public/replica/yangjae.buildings.json', encoding='utf8'))['buildings'] if b['id'] == bid][0]
kx, kz = B['key']
cap = json.load(open(R + 'captures.json', encoding='utf8'))
pf = json.load(open(R + 'posefix.json', encoding='utf8'))
out = []
for r in cap.values():
    x = (r['lon'] - 127.115) * KX; z = -(r['lat'] - 37.5025) * KZ
    fx = next((v for k, v in pf.items() if r['id'].startswith(k)), {})
    x += fx.get('dx', 0); z += fx.get('dz', 0); dh = fx.get('dh', 0)
    d = math.hypot(kx - x, kz - z)
    if d > maxd or d < 3: continue
    brg = (math.degrees(math.atan2(kx - x, -(kz - z))) + 360) % 360
    half = math.degrees(math.atan(rad / d))
    meta = json.load(open(R + r['id'] + '/meta.json', encoding='utf8'))
    best = None
    for s in meta['shots']:
        pan = (s['pan'] + dh) % 360; off = ((brg - pan + 540) % 360) - 180
        if abs(off) < 38 and (best is None or abs(off) < abs(best[1])): best = (s, off, pan)
    if not best: continue
    s, off, pan = best
    xc = 700 + F * math.tan(math.radians(off)); w = 2 * F * math.tan(math.radians(half)) / max(0.3, math.cos(math.radians(off))) 
    x0, x1 = max(0, int(xc - w / 2)), min(1400, int(xc + w / 2))
    if x1 - x0 < 40: continue
    out.append({'pano': r['id'], 'point': (r.get('points') or [None])[0], 'file': s['file'], 'bearing': round(brg, 1), 'range': round(d, 1), 'crop': [x0, x1], 'pan': round(pan, 2)})
out.sort(key=lambda o: o['range'])
od = R + 'signs/' + bid; os.makedirs(od, exist_ok=True)
json.dump(out, open(od + '/shots.json', 'w'), indent=1)
# sheets: each crop scaled to height 430, packed in rows of width 1600
tiles = []
for i, o in enumerate(out):
    im = Image.open(R + o['pano'] + '/' + o['file']).convert('RGB').crop((o['crop'][0], 0, o['crop'][1], 860))
    sc = 430 / 860; im = im.resize((max(1, int(im.width * sc)), 430))
    if im.width > 1600: im = im.resize((1600, int(430 * 1600 / im.width)))
    d = ImageDraw.Draw(im); d.rectangle([0, 0, 260, 16], fill=(0, 0, 0)); d.text((3, 2), f"#{i} p{o['point']} {o['pano'][:6]} {o['file'][:-4]} {o['range']}m", fill=(255, 255, 0))
    tiles.append(im)
rows, cur, w = [], [], 0
for t in tiles:
    if w + t.width > 1600 and cur: rows.append(cur); cur, w = [], 0
    cur.append(t); w += t.width
if cur: rows.append(cur)
for k in range(0, len(rows), 4):
    grp = rows[k:k + 4]; sh = Image.new('RGB', (1600, 430 * len(grp)), (20, 20, 20)); y = 0
    for row in grp:
        xx = 0
        for t in row: sh.paste(t, (xx, y)); xx += t.width
        y += 430
    sh.save(f'{od}/sheet-{k // 4}.jpg', quality=82)
print(bid, len(out), 'shots,', (len(rows) + 3) // 4, 'sheets')

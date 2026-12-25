"""Montage of the top-2 coverage cuts of every face that has a near cut (≤ 25 m) but no per-face reading in spec.override.json.
  python scripts/seoul/bld/unread.py <area> <id> [faces…] → bld/<id>/work/unread.jpg"""
import sys, json, os
from PIL import Image, ImageDraw
A, BID = sys.argv[1], sys.argv[2]; only = sys.argv[3:]
B = f'C:/VeniceWeb/refs/roadview/{A}/bld/{BID}'
c = json.load(open(f'{B}/work/coverage.json', encoding='utf8')); o = json.load(open(f'{B}/spec.override.json', encoding='utf8'))
rows = []
for f, v in c.items():
    if only and f not in only: continue
    if not only and (f in (o.get('faces') or {}) or not any(q['dist'] <= 25 for q in v['best'])): continue
    # the two nearest USABLE cuts (≤ 40 m, ≤ 70°), outline drawn
    import sys as _s; _s.path.insert(0, 'C:/VeniceWeb/scripts/seoul/bld')
    us = [q for q in v['best'] if q['dist'] <= 40 and q['ang'] <= 70][:2] or v['best'][:2]
    p = f'{B}/work/coverage_{f}.jpg'
    if os.path.exists(p):
        im = Image.open(p); tiles = [im.crop((0, 0, 700, 430)), im.crop((700, 0, 1400, 430))]
        # coverage sheets hold best[:6] in order: pick the tiles of the usable cuts
        idx = [v['best'].index(q) for q in us if q in v['best'][:6]]
        if idx:
            r = Image.new('RGB', (1400, 430))
            for k, i in enumerate(idx[:2]): r.paste(im.crop(((i % 2) * 700, (i // 2) * 430, (i % 2) * 700 + 700, (i // 2) * 430 + 430)), (k * 700, 0))
            rows.append(r)
        else: rows.append(im.crop((0, 0, 1400, 430)))
if rows:
    s = Image.new('RGB', (1400, 430 * len(rows)))
    for i, r in enumerate(rows): s.paste(r, (0, 430 * i))
    s.save(f'{B}/work/unread.jpg', quality=84); print('UNREAD', len(rows), f'{B}/work/unread.jpg')
else: print('UNREAD 0')

"""Compose Workbench previews (qa.preview) with their capture photos: photo 50 % + model (alpha) → bld/<id>/work/preview.jpg
  python scripts/seoul/bld/preview_compose.py <area> <id>"""
import sys, json, glob
from PIL import Image
A, BID = sys.argv[1], sys.argv[2]; O = f'C:/VeniceWeb/refs/roadview/{A}/bld/{BID}/out'; outs = []
for p in sorted(glob.glob(f'{O}/{BID}.prev*.png')):
    c = json.load(open(p[:-4] + '.json', encoding='utf8')); ph = Image.open(c['file']).convert('RGB'); rd = Image.open(p).convert('RGBA')
    ph = ph.resize(rd.size); base = Image.blend(ph, Image.new('RGB', ph.size, (0, 0, 0)), 0.0)
    a = rd.split()[3].point(lambda v: int(v * 0.5)); base.paste(rd.convert('RGB'), (0, 0), a); outs.append(base)
W = sum(o.width for o in outs); H = max(o.height for o in outs); s = Image.new('RGB', (W, H)); x = 0
for o in outs: s.paste(o, (x, 0)); x += o.width
s.save(f'C:/VeniceWeb/refs/roadview/{A}/bld/{BID}/work/preview.jpg', quality=88); print('PREVIEW', s.size)

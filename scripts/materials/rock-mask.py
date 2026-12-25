# Rock weight layer for the ?mat=ph land shader (materials session, 2026-12-15).
#  Source: OSM natural=bare_rock areas + natural=cliff lines, from data/seoul/ground/river/osm-river.json
#  (terrain-river's PBF extract of the Seoul box, ODbL). The NGII 1:5,000 Seoul set has no rock layer:
#  its F0030000 is cut/fill slope and F0040000 is retaining wall, so neither is rock.
#  Raster 0.5 m -> mean over each 2.5 m vertex cell -> 401 x 401 u8 per 1 km tile (same vertex grid as seoul-cover).
#  Out: public/seoul-rock/<a>_<b>.bin (gzip: 'RCK1', a, b int32, n u16, pad u16, then n*n u8) + index.json {tiles:{key:hash}}
#  RENDER_LANE=public node scripts/render/render-lock.mjs run -- python -I scripts/materials/rock-mask.py
import gzip, hashlib, json, os, struct, sys
import numpy as np
from PIL import Image, ImageDraw
from scipy import ndimage
HERE = os.path.dirname(os.path.abspath(__file__)); ROOT = os.path.abspath(os.path.join(HERE, '..', '..'))
sys.path.insert(0, os.path.join(ROOT, 'scripts', 'render'))
from atomic_write import atomic_write_bytes, atomic_write_text
SRC = os.path.join(ROOT, 'data', 'seoul', 'ground', 'river', 'osm-river.json')
OUT = os.path.join(ROOT, 'public', 'seoul-rock')
N, PX = 401, 0.5            # vertices per km tile, raster metres per pixel
CLIFF_W = 4.0               # m: a cliff line is drawn as a 4 m band (face seen from above); recorded in refs/materials/PLAN.md
d = json.load(open(SRC, encoding='utf-8'))
areas = [a for a in d['areas'] if a['tags'].get('natural') in ('bare_rock', 'scree')]
lines = [l for l in d['lines'] if l['tags'].get('natural') == 'cliff']
tiles = {}
def add(pts):
    a = np.asarray(pts)
    for i in range(int(np.floor(a[:, 0].min() / 1000)), int(np.floor(a[:, 0].max() / 1000)) + 1):
        for j in range(int(np.floor(a[:, 1].min() / 1000)), int(np.floor(a[:, 1].max() / 1000)) + 1):
            tiles.setdefault((i, j), None)
for a in areas:
    for r in a['rings']: add(r)
for l in lines: add(l['pts'])
S = int(1000 / PX) + int(2.5 / PX) * 2   # raster with a half-cell margin so edge vertices average fully
index = {}
for (i, j) in sorted(tiles):
    x0, z0 = i * 1000 - 2.5, j * 1000 - 2.5
    im = Image.new('L', (S, S), 0); dr = ImageDraw.Draw(im)
    tp = lambda pts: [((x - x0) / PX, (z - z0) / PX) for x, z in pts]
    for a in areas:
        for r, role in zip(a['rings'], a.get('roles', ['outer'] * len(a['rings']))):
            if len(r) >= 3: dr.polygon(tp(r), fill=0 if role == 'inner' else 255)
    for l in lines:
        dr.line(tp(l['pts']), fill=255, width=max(1, int(round(CLIFF_W / PX))))
    a = np.asarray(im, dtype=np.float32) / 255
    k = int(2.5 / PX)                       # 5 px = one 2.5 m cell
    m = ndimage.uniform_filter(a, size=k, mode='constant')
    off = k                                  # vertex v at (v*2.5 + 2.5) m from x0 -> pixel (v*5 + 5)
    g = m[off:off + N * k:k, off:off + N * k:k][:N, :N]
    w = np.clip(np.round(g * 255), 0, 255).astype(np.uint8)
    if not w.any(): continue
    body = struct.pack('<4siiHH', b'RCK1', i, j, N, 0) + w.tobytes()
    gz = gzip.compress(body, 9, mtime=0); key = f'{i}_{j}'
    atomic_write_bytes(os.path.join(OUT, key + '.bin'), gz)
    index[key] = hashlib.md5(gz).hexdigest()[:10]
atomic_write_text(os.path.join(OUT, 'index.json'), json.dumps({'v': 1, 'n': N, 'source': 'OSM natural=bare_rock/scree areas, natural=cliff lines (4 m band); ODbL', 'tiles': index}))
print('tiles', len(index), 'areas', len(areas), 'cliffs', len(lines))

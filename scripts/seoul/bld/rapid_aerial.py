"""Aerial crop with one replica building's ring (blue) and one rapid building's polygon (red).
  python scripts/seoul/bld/rapid_aerial.py <bid> <tile> <index> <out.jpg>"""
import sys, runpy, struct, json
import numpy as np
from PIL import ImageDraw
bid, tile, idx, out = sys.argv[1], sys.argv[2], int(sys.argv[3]), sys.argv[4]
b = open(f'C:/VeniceWeb/public/seoul-bld/{tile}.bin', 'rb').read()
ox, oz, n, nR, nV, sB = struct.unpack('<iiIIII', b[8:32]); p = 32; al = lambda x: (x + 3) & ~3
rs = np.frombuffer(b, '<u4', n + 1, p); p += (n + 1) * 4
vs = np.frombuffer(b, '<u4', nR + 1, p); p += (nR + 1) * 4
V = np.frombuffer(b, '<i2', nV * 2, p).reshape(-1, 2)
r = rs[idx]; pts = (V[vs[r]:vs[r + 1]] * 0.05 + [ox, oz]).tolist()
sys.argv = ['aerial_crop.py', bid, out, '25', '2']
g = runpy.run_path('C:/VeniceWeb/scripts/seoul/bld/aerial_crop.py', run_name='ra')
t = g['t']; d = ImageDraw.Draw(t)
R = [g['tr'](g['px'](x, z)) for x, z in pts]; d.line(R + [R[0]], fill=(255, 40, 40), width=3)
d.text((6, 6), f'blue {bid} OSM ring | red rapid {tile}#{idx}', fill=(255, 255, 0)); t.save(out, quality=90)

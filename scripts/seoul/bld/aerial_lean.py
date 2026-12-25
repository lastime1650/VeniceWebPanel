"""Aerial crop with the footprint ring (blue) and the same ring shifted by the roof lean (red).
usage: python scripts/seoul/bld/aerial_lean.py B10 out.jpg height_m [lean_per_m_dx lean_per_m_dz]
Lean default from B18 (roof 3-4 m SW at 80 m): dx -0.031, dz +0.031 per metre of height."""
import sys, runpy
from PIL import ImageDraw
sys.argv = [sys.argv[0], sys.argv[1], sys.argv[2], *sys.argv[3:]] if False else sys.argv
bid, out, H = sys.argv[1], sys.argv[2], float(sys.argv[3])
lx = float(sys.argv[4]) if len(sys.argv) > 4 else -0.031; lz = float(sys.argv[5]) if len(sys.argv) > 5 else 0.031
sys.argv = ['aerial_crop.py', bid, out, '12', '3']
g = runpy.run_path('C:/VeniceWeb/scripts/seoul/bld/aerial_crop.py', run_name='lean')
t = g['t']; d = ImageDraw.Draw(t)
R = [g['tr'](g['px'](x + lx * H, z + lz * H)) for x, z in g['ring']]
d.line(R + [R[0]], fill=(255, 40, 40), width=2)
t.save(out, quality=92); print(out, 'roof shift', round(lx * H, 2), round(lz * H, 2))

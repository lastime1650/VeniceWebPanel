"""NGII 1:5,000 연속수치지도 buildings (N3A_B0010000, EPSG:5179) near a map point → local frame (x east, z south).
  python scripts/seoul/bld/ngii.py <x> <z> [radius=40] [out.json]
Prints each polygon: area m², NMLY (floors), name fields, ring. Surveyed footprint: preferred over OSM rings (orchestrator 2026-12-11)."""
import struct, sys, json, math
import pyproj
X, Z = float(sys.argv[1]), float(sys.argv[2]); RAD = float(sys.argv[3]) if len(sys.argv) > 3 else 40
OUT = sys.argv[4] if len(sys.argv) > 4 else None
import os
D = os.environ.get('SHP', 'C:/VeniceWeb/data/seoul/src/ngii/contin5000/x_N3A_B0010000/N3A_B0010000')
CRS = int(os.environ.get('CRS', '5179'))
KX = 111320 * math.cos(math.radians(37.5025)); KZ = 110574
fwd = pyproj.Transformer.from_crs(4326, CRS, always_xy=True); inv = pyproj.Transformer.from_crs(CRS, 4326, always_xy=True)
def to5179(x, z): return fwd.transform(127.115 + x / KX, 37.5025 - z / KZ)
def toLocal(E, N): lon, lat = inv.transform(E, N); return ((lon - 127.115) * KX, -(lat - 37.5025) * KZ)
cE, cN = to5179(X, Z)
# dbf
db = open(D + '.dbf', 'rb').read(); n = struct.unpack('<I', db[4:8])[0]; hl, rl = struct.unpack('<HH', db[8:12])
flds = []; off = 1
for i in range(32, hl - 1, 32):
    nm = db[i:i + 11].split(b'\0')[0].decode('ascii', 'ignore'); ln = db[i + 16]; flds.append((nm, off, ln)); off += ln
enc = 'cp949'
try: enc = open(D + '.cpg').read().strip() or enc
except Exception: pass
def rec(k): r = db[hl + k * rl: hl + (k + 1) * rl]; return {nm: r[o:o + l].decode('cp949', 'ignore').strip() for nm, o, l in flds}
# shp (polygons)
sh = open(D + '.shp', 'rb').read(); p = 100; k = 0; res = []
while p < len(sh):
    clen = struct.unpack('>i', sh[p + 4:p + 8])[0] * 2; c = p + 8; st = struct.unpack('<i', sh[c:c + 4])[0]
    if st in (5, 15, 25):
        x0, y0, x1, y1 = struct.unpack('<4d', sh[c + 4:c + 36])
        if x1 > cE - RAD and x0 < cE + RAD and y1 > cN - RAD and y0 < cN + RAD:
            nparts, npts = struct.unpack('<2i', sh[c + 36:c + 44]); parts = struct.unpack(f'<{nparts}i', sh[c + 44:c + 44 + 4 * nparts])
            q = c + 44 + 4 * nparts; P = [struct.unpack('<2d', sh[q + 16 * i:q + 16 * i + 16]) for i in range(npts)]
            ring = [toLocal(*P[i]) for i in range(parts[0], parts[1] if nparts > 1 else npts)]
            a = abs(sum(ring[i][0] * ring[(i + 1) % len(ring)][1] - ring[(i + 1) % len(ring)][0] * ring[i][1] for i in range(len(ring)))) / 2
            cx = sum(r[0] for r in ring) / len(ring); cz = sum(r[1] for r in ring) / len(ring)
            res.append({'rec': k, 'area': round(a, 1), 'c': [round(cx, 1), round(cz, 1)], 'd': round(math.dist((cx, cz), (X, Z)), 1), 'attr': rec(k), 'ring': [[round(x, 2), round(z, 2)] for x, z in ring]})
    p += 8 + clen; k += 1
res.sort(key=lambda r: r['d'])
for r in res: print(r['rec'], 'area', r['area'], 'c', r['c'], 'd', r['d'], {k: v for k, v in r['attr'].items() if v and k in ('NMLY', 'NAME', 'BLDG_NM', 'KIND', 'BULD_NM', 'SCLS', 'FMTA')})
if OUT: json.dump(res, open(OUT, 'w', encoding='utf8'), ensure_ascii=False, indent=1)

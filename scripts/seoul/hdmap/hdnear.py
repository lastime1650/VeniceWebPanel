import sys, os, glob, struct, collections
import numpy as np
from pyproj import Transformer
x0, y0 = Transformer.from_crs('EPSG:4326', 'EPSG:5179', always_xy=True).transform(127.0343, 37.4844)
R = float(sys.argv[2]) if len(sys.argv) > 2 else 400
print('yangjae station 5179', round(x0, 1), round(y0, 1), 'radius', R)
def dbf(path):
    b = open(path, 'rb').read(); n, hl, rl = struct.unpack('<IHH', b[4:12]); flds = []; o = 32
    while b[o] != 0x0D:
        flds.append((b[o:o+11].split(b'\0')[0].decode(), b[o+16])); o += 32
    out = []
    for r in range(n):
        s = hl + r * rl + 1; row = {}
        for nm, ln in flds: row[nm] = b[s:s+ln].decode('cp949', 'replace').strip(); s += ln
        out.append(row)
    return out
def shp_bboxes(path):
    b = open(path, 'rb').read(); o = 100; st0 = struct.unpack('<i', b[32:36])[0]; res = []
    while o < len(b):
        rn, cl = struct.unpack('>ii', b[o:o+8]); o += 8; st = struct.unpack('<i', b[o:o+4])[0]
        if st in (1, 11, 21): x, y = struct.unpack('<dd', b[o+4:o+20]); res.append((x, y, x, y))
        elif st == 0: res.append(None)
        else: res.append(struct.unpack('<4d', b[o+4:o+36]))
        o += cl * 2
    return res
for gu in sys.argv[1].split(','):
    cnt = collections.Counter(); dates = collections.Counter(); kinds = collections.defaultdict(collections.Counter)
    for f in glob.glob(os.path.join('data/seoul/src/ngii/hdmap/x', gu, 'SEC*', '*', '*.shp')):
        lay = os.path.basename(f)[:-4]; bb = shp_bboxes(f); rows = dbf(f[:-4] + '.dbf')
        for box, row in zip(bb, rows):
            if box is None: continue
            cx = min(max(x0, box[0]), box[2]); cy = min(max(y0, box[1]), box[3])
            if np.hypot(cx - x0, cy - y0) <= R:
                cnt[lay] += 1; dates[row.get('UpdateDate', '')[:6]] += 1
                k = row.get('Type', '') + ('/' + row['Kind'] if row.get('Kind') else '')
                if lay in ('B1_SAFETYSIGN', 'C1_TRAFFICLIGHT', 'B3_SURFACEMARK'): kinds[lay][k] += 1
    print(f'\n{gu}:', dict(sorted(cnt.items())))
    print('  UpdateDate (YYYYMM):', dict(dates.most_common(6)))
    for lay, c in kinds.items(): print(f'  {lay}:', dict(c.most_common(8)))

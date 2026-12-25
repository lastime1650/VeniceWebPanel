import sys, os, glob, struct, json
import numpy as np
from PIL import Image, ImageDraw
geo = json.load(open('refs/satellite/yangjae/seoul-air/yangjae_seoulair_25cm_1216m.json'))
im = Image.open('refs/satellite/yangjae/seoul-air/yangjae_seoulair_25cm_1216m.jpg').convert('RGB')
W, N, r = geo['west_E'], geo['north_N'], geo['res_m']
px = lambda x, y: ((x - W) / r, (N - y) / r)
def records(path):
    b = open(path, 'rb').read(); o = 100
    while o < len(b):
        rn, cl = struct.unpack('>ii', b[o:o+8]); o += 8; st = struct.unpack('<i', b[o:o+4])[0]
        if st in (1, 11): yield 'pt', [struct.unpack('<dd', b[o+4:o+20])]
        elif st in (3, 13, 5, 15):
            nparts, npts = struct.unpack('<ii', b[o+36:o+44]); parts = list(struct.unpack(f'<{nparts}i', b[o+44:o+44+4*nparts])) + [npts]
            po = o + 44 + 4 * nparts; pts = np.frombuffer(b[po:po+16*npts], dtype='<f8').reshape(-1, 2)
            for i in range(nparts): yield ('poly' if st in (5, 15) else 'line'), pts[parts[i]:parts[i+1]]
        o += cl * 2
def dbf_col(path, col):
    b = open(path, 'rb').read(); n, hl, rl = struct.unpack('<IHH', b[4:12]); o = 32; off = 1; pos = None
    while b[o] != 0x0D:
        nm = b[o:o+11].split(b'\0')[0].decode(); ln = b[o+16]
        if nm == col: pos = (off, ln)
        off += ln; o += 32
    return [b[hl+r*rl+pos[0]:hl+r*rl+pos[0]+pos[1]].decode('cp949', 'replace').strip() if pos else '' for r in range(n)]
d = ImageDraw.Draw(im, 'RGBA')
sets = sys.argv[1].split(',')
COL = {'A2_LINK': (0, 255, 255, 140), 'B3_SURFACEMARK': (255, 0, 255, 200), 'C3_VEHICLEPROTECTIONSAFETY': (255, 140, 0, 230)}
for s in sets:
    for f in glob.glob(os.path.join('data/seoul/src/ngii/hdmap/x', s, 'SEC*', '*', '*.shp')):
        lay = os.path.basename(f)[:-4]
        types = dbf_col(f[:-4] + '.dbf', 'Type')
        recs = list(records(f))
        for i, (kind, pts) in enumerate(recs):
            P = [px(x, y) for x, y in pts]
            if not any(-50 < a < 4914 and -50 < c < 4914 for a, c in P): continue
            t = types[i] if i < len(types) else ''
            if lay == 'B2_SURFACELINEMARK':
                col = (255, 230, 0, 255) if t.startswith('1') else (255, 40, 40, 255) if t.startswith('2') else (80, 160, 255, 255)
                d.line(P, fill=col, width=3)
            elif lay in COL and kind != 'pt':
                (d.polygon(P, outline=COL[lay]) if kind == 'poly' else d.line(P, fill=COL[lay], width=2))
            elif lay == 'C1_TRAFFICLIGHT':
                for a, c in P: d.ellipse([a-7, c-7, a+7, c+7], outline=(0, 255, 0, 255), width=3)
            elif lay == 'B1_SAFETYSIGN':
                for a, c in P: d.rectangle([a-5, c-5, a+5, c+5], outline=(255, 255, 255, 255), width=2)
out = sys.argv[2]
crop = [int(v) for v in sys.argv[3].split(',')] if len(sys.argv) > 3 else None
(im.crop(crop) if crop else im.resize((2432, 2432))).save(out, quality=88)
print('saved', out)

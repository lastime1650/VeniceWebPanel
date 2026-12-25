# HD map facilities for street furniture -> data/seoul/street-work/hd.pkl (map frame, y = 정표고)
# Reads only C1/C6/B1/C3/C5 (+ new-schema SF*) and A2 lane links (for facing). Uses hdroads/hdshp.py read-only.
import sys, os, glob, pickle, time
sys.path.insert(0, 'C:/VeniceWeb/scripts/seoul/hdroads')
from hdshp import ROOT, sets, read_layer
LAY = {'C1_TRAFFICLIGHT': 'C1', 'C1_TRAFFICLIGH': 'C1', 'SF3_TRAFFICLIGHT': 'C1', 'C6_POSTPOINT': 'C6', 'SF4_SUPPORTPOST': 'C6',
       'B1_SAFETYSIGN': 'B1', 'SF2_TRAFFICSIGN': 'B1', 'C3_VEHICLEPROTECTIONSAFETY': 'C3', 'SF1_BARRIER': 'C3SF', 'RS1_ROADBORDER': 'C3',
       'C5_HEIGHTBARRIER': 'C5', 'A2_LINK': 'A2', 'NT2_LINK': 'A2'}
t0 = time.time(); out = {}
for s in sets():
    for f in glob.glob(f'{ROOT}/{s}/SEC*/*/*.shp'):
        lay = os.path.basename(f)[:-4]
        if lay not in LAY: continue
        L = LAY[lay]
        for r in read_layer(f):
            P = r['parts']
            if L == 'A2':   # keep a light polyline (xz only) + type
                out.setdefault(L, []).append((P[0][:, [0, 2]].astype('float32'), r['attr'].get('LinkType', ''), r['attr'].get('ID', '')))
            elif L in ('C3', 'C3SF'):
                if r['attr'].get('Type') == '4':   # kerb lines: hd-roads draws them; kept here only to measure sidewalk width
                    out.setdefault('KERB', []).append([p[:, [0, 2]].astype('float32') for p in P]); continue
                out.setdefault(L, []).append(([p.astype('float32') for p in P], r['attr']))
            else:
                out.setdefault(L, []).append((P[0][0].astype('float64'), r['attr'], s))
pickle.dump(out, open('C:/VeniceWeb/data/seoul/street-work/hd.pkl', 'wb'), protocol=5)
print({k: len(v) for k, v in out.items()}, round(time.time() - t0), 's')

import sys, io, collections
sys.stdout = io.TextIOWrapper(sys.stdout.buffer, encoding='utf-8')
sys.path.insert(0, 'C:/VeniceWeb/scripts/seoul/street')
from sources import load_all
K = load_all()
YX, YZ, R = -7100, 1990, 750   # 양재 test box (1.5 km)
for k, v in K.items():
    yj = [r for r in v if abs(r['x'] - YX) < R and abs(r['z'] - YZ) < R]
    xs = [r['x'] for r in v]; zs = [r['z'] for r in v]
    print(f'{k:16s} {len(v):7d}  yangjae {len(yj):5d}  x[{min(xs):.0f},{max(xs):.0f}] z[{min(zs):.0f},{max(zs):.0f}]')
    for a in ('t', 'code', 'mount', 'head'):
        if a in v[0]: print('   ', a, collections.Counter(r[a] for r in v).most_common(10))
a = K['signalArm']; print('arm poles', len({r['pole'] for r in a}))
import math
L=[math.hypot(r['x1']-r['x'],r['z1']-r['z']) for r in a]; L.sort(); print('arm len pctl', [round(L[int(len(L)*q)],1) for q in (0.1,0.25,0.5,0.75,0.9,0.99)])
yj=[r for r in a if abs(r['x']-YX)<R and abs(r['z']-YZ)<R]; print('yangjae arms',len(yj),'poles',len({r['pole'] for r in yj}))

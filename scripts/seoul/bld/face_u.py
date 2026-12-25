"""Which face (and u along it) a photo pixel column looks at.
  python -X utf8 scripts/seoul/bld/face_u.py yangjae B15 183:149:667 183:149:933 ...
x = pixel column in the 1400-wide shot; bearing = pan + atan((x−700)/512). u is measured from the run's first ring vertex."""
import sys, json, math
from shapely.geometry import LineString
A, bid = sys.argv[1], sys.argv[2]; R = f'C:/VeniceWeb/refs/roadview/{A}'
cap = json.load(open(f'{R}/captures.json', encoding='utf8')); KX = 111320 * math.cos(math.radians(37.5025)); KZ = 110574
s = json.load(open(f'{R}/bld/{bid}/spec.json', encoding='utf8'))
for q in sys.argv[3:]:
    pt, h, px = q.split(':'); r = [v for v in cap.values() if int(pt) in (v.get('points') or [])][0]
    x = (r['lon'] - 127.115) * KX; z = -(r['lat'] - 37.5025) * KZ
    b = float(h) + math.degrees(math.atan((float(px) - 700) / 512)); t = (math.sin(math.radians(b)), -math.cos(math.radians(b)))
    ray = LineString([(x, z), (x + t[0] * 60, z + t[1] * 60)]); best = None
    for v in s['volumes']:
        RG = v.get('ring', s['footprint']); n = len(RG)
        for run in v['runs']:
            i0, i1 = run['path']; idx = [i0]; k = i0
            while k != i1 % n: k = (k + 1) % n; idx.append(k)
            acc = 0.0
            for a_, b_ in zip(idx[:-1], idx[1:]):
                a, bb = RG[a_], RG[b_]; seg = LineString([a, bb])
                if ray.intersects(seg):
                    p = ray.intersection(seg).coords[0]; d = math.dist((x, z), p)
                    if best is None or d < best[0]: best = (round(d, 1), v['name'], run['face'], round(acc + math.dist(a, p), 2), round(sum(math.dist(RG[i], RG[j]) for i, j in zip(idx[:-1], idx[1:])), 2))
                acc += math.dist(a, bb)
    print(q, 'bearing', round(b, 1), '→', best)

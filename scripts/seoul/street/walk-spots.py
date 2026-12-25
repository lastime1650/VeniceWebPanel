# 10 walking-eye spots (1.6 m) in the pilot box: camera on the same sidewalk as a data object, 12 m along the road,
# not inside a building, 3–14 m from the nearest lane link, outside the replica radius. → data/seoul/street-work/walk-spots.json
import json, glob, math, pickle, sys, os
sys.argv = [sys.argv[0], '--box', '-7850,1240,-6350,2740', '--out', 'C:/VeniceWeb/data/seoul/street-work/_spots']
src = open('C:/VeniceWeb/scripts/seoul/street/build.py', encoding='utf-8').read()
src = src[:src.index('src = load_all()')]   # helpers only (links, buildings, replica)
exec(compile(src, 'build.py', 'exec'))
rows = []
for f in glob.glob('C:/VeniceWeb/data/seoul/street-work/out-yj/tiles/*.json'):
    t = json.load(open(f))
    for k in ['sigPole', 'busShelter', 'bikeDock', 'shade', 'cctv', 'signPost', 'hydrant', 'secLamp', 'brtShelter', 'acoustic', 'fence']:
        rows += [(k, r) for r in t.get(k, [])]
order = ['sigPole', 'sigPole', 'busShelter', 'bikeDock', 'shade', 'cctv', 'signPost', 'hydrant', 'acoustic', 'fence']
spots, used = [], []
for k in order:
    for kk, r in rows:
        if kk != k or in_replica(r[0], r[1]) or any(math.hypot(r[0] - u[0], r[1] - u[1]) < 150 for u in used): continue
        n = LINKS.near(r[0], r[1], 30)
        if not n: continue
        dx, dz = n[3], n[4]; ox, oz = r[0] - n[1], r[1] - n[2]     # road dir, offset from the lane
        ok = None
        for sg in (1, -1):
            cx, cz = n[1] + ox * 1.15 + dx * 12 * sg, n[2] + oz * 1.15 + dz * 12 * sg
            m = LINKS.near(cx, cz, 20)
            if m and 3 <= m[0] <= 14 and not in_building(cx, cz, 0.8) and not in_replica(cx, cz): ok = (cx, cz, sg); break
        if not ok: continue
        cx, cz, sg = ok
        spots.append(dict(tag=f'{k}-{len(spots)}', cam=[round(cx, 2), round(cz, 2)], look=[r[0], r[1]], step=[round(-dx * 8 * sg, 2), round(-dz * 8 * sg, 2)]))
        used.append(r); break
json.dump(spots, open('C:/VeniceWeb/data/seoul/street-work/walk-spots.json', 'w'), indent=1)
for s in spots: print(s)

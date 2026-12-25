"""Rapid buildings that survive mergeRapid (no spec key inside, centroid outside every spec footprint) but overlap a replica building.
  python scripts/seoul/bld/rapid_overlap.py yangjae
Replica shape = spec footprint, else the OSM ring from the shared blds.json. Overlap = share of the rapid polygon's sample points inside."""
import json, math, struct, sys, glob
import numpy as np
area = sys.argv[1]
S = json.load(open(f'C:/VeniceWeb/public/replica/{area}.buildings.json', encoding='utf8'))['buildings']
NB = {o['id']: o for o in json.load(open('C:/Users/Administrator/AppData/Local/Claude-Data/claude_pzs8sxrjxfjjc/side-session-notes/local_f9ccbd29-d236-4030-8afc-e0992819d8b7/bld-tools/blds.json', encoding='utf8'))}
def inside(r, x, z):
    c = False; j = len(r) - 1
    for i in range(len(r)):
        xi, zi = r[i]; xj, zj = r[j]
        if (zi > z) != (zj > z) and x < (xj - xi) * (z - zi) / (zj - zi) + xi: c = not c
        j = i
    return c
keys = [tuple(s['key']) for s in S]
shapes = []
for s in S:
    if s.get('remove'): continue
    fp = s.get('footprint') or ([[NB[s['id']]['pts'][i], NB[s['id']]['pts'][i + 1]] for i in range(0, len(NB[s['id']]['pts']), 2)] if s['id'] in NB else None)
    if fp: shapes.append((s['id'], fp, bool(s.get('footprint'))))
foots = [f for _, f, _ in shapes]      # spec footprints + OSM rings of matched specs (mergeRapid 'keep' ≈ blds.json rings)
xs = [p[0] for _, f, _ in shapes for p in f]; zs = [p[1] for _, f, _ in shapes for p in f]
tiles = {f'{math.floor(x / 1000)}_{math.floor(z / 1000)}' for x in (min(xs), max(xs)) for z in (min(zs), max(zs))}
Q = 0.05
for key in sorted(tiles):
    b = open(f'C:/VeniceWeb/public/seoul-bld/{key}.bin', 'rb').read()
    ox, oz, n, nR, nV, sB = struct.unpack('<iiIIII', b[8:32]); p = 32; al = lambda x: (x + 3) & ~3
    rs = np.frombuffer(b, '<u4', n + 1, p); p += (n + 1) * 4
    vs = np.frombuffer(b, '<u4', nR + 1, p); p += (nR + 1) * 4
    V = np.frombuffer(b, '<i2', nV * 2, p).reshape(-1, 2); p += al(nV * 4)
    H = np.frombuffer(b, '<u2', n, p)
    for i in range(n):
        r = rs[i]; pts = (V[vs[r]:vs[r + 1]] * Q + [ox, oz]).tolist(); c = np.mean(pts, 0)
        if not (min(xs) - 30 < c[0] < max(xs) + 30 and min(zs) - 30 < c[1] < max(zs) + 30): continue
        if any(inside(pts, *k) for k in keys) or any(inside(f, *c) for f in foots): continue      # dropped by mergeRapid
        x0, z0 = np.min(pts, 0); x1, z1 = np.max(pts, 0)
        smp = [(x, z) for x in np.arange(x0 + 0.5, x1, 1.0) for z in np.arange(z0 + 0.5, z1, 1.0) if inside(pts, x, z)]
        if not smp: continue
        for sid, f, _ in shapes:
            k = sum(inside(f, x, z) for x, z in smp)
            if k / len(smp) > 0.15:
                print(f'rapid {key}#{i} c=({c[0]:.1f},{c[1]:.1f}) h={H[i] / 10:.1f} overlaps {sid} {k / len(smp):.0%} of its area ({len(smp)} m²)')

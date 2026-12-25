"""Extract the surveyed stripes that meet each portal's -13 m cut.
From repository root, run with data/seoul/tier4-work/lib on PYTHONPATH.
Only decode the v4 run header and X/Z streams used in hdRoads.ts.
"""
from pathlib import Path
import gzip, json, math, struct, sys
from functools import lru_cache
from itertools import combinations
import numpy as np

sys.path.insert(0, 'scripts/seoul/infrastructure')
from spatial import hd, near_files, read, write

@lru_cache(8)
def runs(key):
    path = Path('public/seoul-hdroads') / (key + '.bin')
    if not path.is_file():
        return None
    raw = gzip.decompress(path.read_bytes())
    _, version, _, i, j, n, m = struct.unpack_from('<IHHiiII', raw)
    assert version == 4
    header = np.frombuffer(raw, '<u1,<u1,<u2,<f4,<u2,<u2,<u4', n, 64)
    idx = np.r_[0, header['f2'].cumsum()].astype(int)
    inside = np.ones(m, bool)
    inside[idx[:-1]] = False
    delta = np.zeros((m, 2), dtype=np.int32)
    delta[inside] = np.frombuffer(raw, '<i2', 2 * (m - n), 64 + n * 16).reshape(2, -1).T
    xy = delta.cumsum(axis=0)
    xy -= np.repeat(xy[idx[:-1]] - np.c_[header['f4'], header['f5']], header['f2'], axis=0)
    return header, xy * hd['q'] + hd['xoff'] + [1000*i, 1000*j], idx, inside

def stripes(o):
    ct, st = math.cos(o['a']), math.sin(o['a'])
    f, r = np.array([ct, st]), np.array([-st, ct])
    c = np.array([o['x'], o['z']]) - 13*f
    lines = []
    for key in near_files(*c, o['width']/2 + 3):
        data = runs(key)
        if data is None:
            continue
        hdr, xy, idx, inside = data
        s = (xy - c) @ f
        for k in np.flatnonzero((s[1:] * s[:-1] <= 0) & inside[1:]):
            diff = s[k+1] - s[k]
            side = (xy[k+1] - xy[k]) @ r
            if abs(diff) < .01 or abs(side/diff) > .42:
                continue
            u = float((xy[k] - c) @ r - s[k]*side/diff)
            if abs(u) > o['width']/2 + .06:
                continue
            i = np.searchsorted(idx, k, 'right') - 1
            style = hd['styles'][hdr['f0'][i]]
            if style['w'] > .22 or style['c'] not in ('w', 'y', 'b', 'B'):
                continue
            # Carry the final gap of a dashed approach into the start of the portal.
            phase = hdr['f3'][i] + np.hypot(*np.diff(xy[idx[i]:k+1],axis=0).T).sum()
            phase -= s[k] / diff * math.hypot(diff, side)
            dx = math.hypot(1, side/diff)
            for j, offset in enumerate([style['gap'], -style['gap']] if style['dbl'] else [0]):
                at = u - offset * dx * np.sign(diff)
                dash = style['d1' if j == 0 else 'd2']
                gap = 0
                if dash:
                    p = phase % sum(dash)
                    if p > dash[0]:
                        gap = ((sum(dash)-p) if diff > 0 else p-dash[0]) / dx
                if not any(abs(at-a[0]) < .075 for a in lines):
                    lines.append([round(float(at),3),round(float(side/diff),3),style['c'],style['w'],round(float(gap),3)])
    # Surveyed doubles may be two individual HD paths with opposite digitisation.
    pairs = []
    for line in sorted(lines):
        if pairs and len(pairs[-1]) == 1 and pairs[-1][0][2] == line[2] and .18 <= line[0] - pairs[-1][0][0] <= .48:
            pairs[-1].append(line)
        else:
            pairs.append([line])
    return pairs

def match(o):
    lines = stripes(o)
    n = o['lanes']
    edge = (o['width'] - 1.46)/2
    best, cost = [], 1e9
    # Link each survey line at most once, preserving left/right order at the mouth.
    for count in range(min(len(lines),n+1)+1):
        for groups in combinations(lines, count):
            for ids in combinations(range(n+1), count):
                price = 0
                for i, g in zip(ids, groups):
                    u = sum(t[0] for t in g)/len(g)
                    price += abs(u - edge*(2*i/n - 1)) + .18*abs(g[0][1]) - 2.95
                    if o['shared'] and i == n/2:
                        price -= 1.7 if g[0][2] == 'y' and len(g) == 2 else .45 if g[0][2] == 'y' else -.95
                    if i in (0,n) and len(g)==2:
                        price += .55
                if price < cost:
                    best, cost = list(zip(ids,groups)), price
    return [[i, *line, round((j-(len(g)-1)/2)*.30,3)] for i,g in best for j,line in enumerate(g)]

def main():
    portals = read('public/seoul-infrastructure/index.json')['portals']
    out = {}
    for o in portals:
        key = str(round(o['x']*100))+','+str(round(o['z']*100))
        out[key] = match(o)
    assert len(out) == len(portals)
    dest = Path('refs/city-review')
    dest.mkdir(parents=True, exist_ok=True)
    report = dict(portals=len(out), matched=sum(bool(t) for t in out.values()),
                  stripes=sum(map(len,out.values())), mouths=out)
    write(dest/'network-portals.json',report)
    ts = '// scripts/seoul/city-review/network-portals.py · NGII HD 도색과 진입부 -13 m 절개선의 교점\n'
    ts += 'export const portalMarks: Record<string,[number,number,number,string,number,number,number][]> = {\n'
    ts += ''.join(f'  "{k}":{json.dumps(v,separators=(",",":"))},\n' for k,v in out.items() if v)
    Path('src/character/world/seoul/portalMarks.ts').write_text(ts+'};\n','utf8')
    print({k:v for k,v in report.items() if k != 'mouths'})

if __name__ == '__main__':
    main()

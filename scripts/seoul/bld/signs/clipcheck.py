"""Check that every drawn element of each sign's art lies inside its canvas (w × h), so nothing is cut at the edge.
  python -X utf8 scripts/seoul/bld/signs/clipcheck.py [B…]
Reads refs/roadview/yangjae/signs/inventory.json (run collect.py first). Text boxes are checked as declared (fit_text keeps ink,
stroke and italic skew inside its box). Tolerance 1 % of the side."""
import json, sys

INV = 'refs/roadview/yangjae/signs/inventory.json'


def extent(it):
    t = it['t']
    if t in ('text', 'rect', 'greek'):
        x0, y0, x1, y1 = it['x'], it['y'], it['x'] + it['w'], it['y'] + it['h']
        return x0, y0, x1, y1
    if t == 'circle': return it['cx'] - it['r'], it['cy'] - it['r'], it['cx'] + it['r'], it['cy'] + it['r']
    if t in ('poly', 'line'):
        xs = [p[0] for p in it['pts']]; ys = [p[1] for p in it['pts']]; m = it.get('w', 0) / 2 if t == 'line' else 0
        return min(xs) - m, min(ys) - m, max(xs) + m, max(ys) + m
    if t == 'icon': return it['x'], it['y'], it['x'] + it['s'], it['y'] + it['s']
    return None


def main(bids):
    inv = json.load(open(INV, encoding='utf8')); bad = []; n = 0
    for sg in inv['signs']:
        if bids and sg['b'] not in bids: continue
        dz = sg.get('design')
        if not dz: continue
        n += 1; W, H = sg['w'], sg['h']; tx, ty = 0.01 * W, 0.01 * H
        for it in dz.get('items', []):
            e = extent(it)
            if not e: continue
            x0, y0, x1, y1 = e
            if x0 < -tx or y0 < -ty or x1 > W + tx or y1 > H + ty:
                bad.append((sg['id'], it['t'], it.get('s', it.get('name', '')), round(x0, 2), round(y0, 2), round(x1, 2), round(y1, 2), W, H))
    for b in bad: print(*b, sep=' | ')
    print(n, 'signs checked;', len({b[0] for b in bad}), 'signs with elements outside the canvas;', len(bad), 'elements')


if __name__ == '__main__': main(set(sys.argv[1:]))

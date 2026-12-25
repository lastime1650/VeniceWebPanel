"""helpers for per-building sign scripts (<B>_signs.py → refs/roadview/yangjae/signs/<B>/signs.json)"""
import json, os
R = 'refs/roadview/yangjae/signs/'


def T(s, x, y, w, h, c='#111111', wt=800, font='sans', **k):
    d = {'t': 'text', 's': s, 'x': x, 'y': y, 'w': w, 'h': h, 'c': c, 'wt': wt, 'font': font}; d.update(k); return d


def Rect(x, y, w, h, c, r=0): return {'t': 'rect', 'x': x, 'y': y, 'w': w, 'h': h, 'c': c, 'r': r}
def Circ(cx, cy, r, c, ring=0): return {'t': 'circle', 'cx': cx, 'cy': cy, 'r': r, 'c': c, **({'ring': ring} if ring else {})}
def Icon(name, x, y, s, c='#ffffff', **k): return {'t': 'icon', 'name': name, 'x': x, 'y': y, 's': s, 'c': c, **k}
def Poly(pts, c): return {'t': 'poly', 'pts': pts, 'c': c}


FILL = ['영업시간 10:00~21:00', '예약 · 상담 문의', '연중무휴', '주차 가능', '평일 09:30~19:00', '토요일 09:30~14:00', '점심시간 13:00~14:00', '02-5OO-OOOO']


def Greek(x, y, w, h, c='#8a8a8a', seed=0, align='l'):
    """one line of illegible text: word-shaped strokes at the real line height (never readable words)"""
    return {'t': 'greek', 'x': x, 'y': y, 'w': w, 'h': h, 'c': c, 'seed': seed, 'align': align}


def lines(x, y, w, h, n, c='#8a8a8a', gap=0.45, words=None, wt=500, align='l', readable=False, font='sans'):
    """small print. readable=True: the words were read off the photo (still parody-altered where they are names/numbers).
    Otherwise the crop is unreadable → greeked lines (same layout, size, colour, line count); never invented words."""
    step = h / n
    if readable and words:
        return [T(words[i % len(words)], x, y + i * step + step * gap / 4, w, step * (1 - gap / 2), c, wt, align=align, font=font) for i in range(n)]
    return [Greek(x, y + i * step + step * gap / 4, w * (0.6 + 0.38 * ((i * 37 + 11) % 7) / 6), step * (1 - gap / 2), c, seed=i * 7 + n, align=align) for i in range(n)]


def sign(id, src, kind, real, parody, design=None, w=None, h=None, lit='none', conf='high', **k):
    """design: callable(w, h) → design dict, evaluated with the measured (or fixed) size by write()"""
    d = {'id': id, 'src': src if isinstance(src, list) else [src], 'kind': kind, 'real': real, 'parodyText': parody, 'lit': lit, 'conf': conf, '_design': design}
    d.update(k); return d


def write(bid, signs, base=None):
    import sys; sys.path.insert(0, os.path.dirname(__file__))
    from measure import measure
    out = []
    for s in signs:
        s = dict(s); fn = s.pop('_design')
        g = {}
        if s.get('src'):
            f, bb = s['src'][0].split('@')
            res, _ = measure(bid, ('refs/roadview/yangjae/' + f) if '/' in f else R + f'{bid}/cap/{f}', [bb], s.get('inset', 0.0))
            g = res[0]
        fx = s.get('fix', {})
        w = fx.get('w', g.get('w')); h = fx.get('h', g.get('h'))
        if fn and w and h: s['design'] = fn(w, h); s['design']['_wh'] = [w, h]   # size the art was laid out at (collect.py rescales if the final size differs)
        out.append(s)
    os.makedirs(R + bid, exist_ok=True)
    json.dump({'base': base, 'signs': out}, open(R + f'{bid}/signs.json', 'w', encoding='utf8'), ensure_ascii=False, indent=1)
    print(bid, len(out), 'signs written')


# ---- simplified logo shapes (same form as the photo's logo, no detail) ----
import math as _m


def Ell(cx, cy, rx, ry, c, rot=0.0, a0=0.0, a1=360.0, n=36):
    """ellipse (or sector a0..a1 degrees, rotated) as a polygon"""
    r = _m.radians(rot); pts = []
    for i in range(n + 1):
        a = _m.radians(a0 + (a1 - a0) * i / n); x, y = rx * _m.cos(a), ry * _m.sin(a)
        pts.append((cx + x * _m.cos(r) - y * _m.sin(r), cy + x * _m.sin(r) + y * _m.cos(r)))
    if a1 - a0 < 360: pts.append((cx, cy))
    return Poly(pts, c)


def Arc(cx, cy, r, th, a0, a1, c, n=40):
    """thick arc band (open ring, brush-circle logos)"""
    o = [(cx + r * _m.cos(_m.radians(a0 + (a1 - a0) * i / n)), cy + r * _m.sin(_m.radians(a0 + (a1 - a0) * i / n))) for i in range(n + 1)]
    ri = r - th; inn = [(cx + ri * _m.cos(_m.radians(a1 - (a1 - a0) * i / n)), cy + ri * _m.sin(_m.radians(a1 - (a1 - a0) * i / n))) for i in range(n + 1)]
    return Poly(o + inn, c)


def Shield(x, y, w, h, c):
    return Poly([(x, y), (x + w, y), (x + w, y + 0.55 * h), (x + 0.5 * w, y + h), (x, y + 0.55 * h)], c)


def Petals(cx, cy, r, n, c, rot=0.0, width=0.45):
    """n petals around a centre (flower / X-flower / four-petal marks)"""
    return [Ell(cx + 0.5 * r * _m.cos(_m.radians(rot + i * 360 / n)), cy + 0.5 * r * _m.sin(_m.radians(rot + i * 360 / n)), 0.5 * r, width * 0.5 * r, c, rot=rot + i * 360 / n) for i in range(n)]


def Crest(cx, cy, r, c, inner):
    """round institutional crest: ring + inner emblem dot pattern"""
    return [Circ(cx, cy, r, c, ring=0.14 * r), Circ(cx, cy, 0.62 * r, c, ring=0.1 * r)] + Petals(cx, cy, 0.5 * r, 4, inner, rot=45, width=0.5)


def Face(cx, cy, r, skin, hair, eye='#1a1a1a'):
    """mascot / caricature head"""
    return [Circ(cx, cy, r, skin), Ell(cx, cy - 0.45 * r, 0.95 * r, 0.55 * r, hair, a0=180, a1=360), Circ(cx - 0.35 * r, cy + 0.05 * r, 0.1 * r, eye), Circ(cx + 0.35 * r, cy + 0.05 * r, 0.1 * r, eye),
            Ell(cx, cy + 0.45 * r, 0.3 * r, 0.12 * r, eye, a0=0, a1=180)]


def Figure(cx, top, hgt, c, pose='stand'):
    """stick-silhouette person (golfer swing / chef body)"""
    r = 0.12 * hgt; it = [Circ(cx, top + r, r, c)]
    it.append(Poly([(cx - 0.12 * hgt, top + 2.2 * r), (cx + 0.12 * hgt, top + 2.2 * r), (cx + 0.1 * hgt, top + 0.65 * hgt), (cx - 0.1 * hgt, top + 0.65 * hgt)], c))
    it += [Poly([(cx - 0.09 * hgt, top + 0.62 * hgt), (cx - 0.02 * hgt, top + 0.62 * hgt), (cx - 0.08 * hgt, top + hgt), (cx - 0.15 * hgt, top + hgt)], c),
           Poly([(cx + 0.02 * hgt, top + 0.62 * hgt), (cx + 0.09 * hgt, top + 0.62 * hgt), (cx + 0.15 * hgt, top + hgt), (cx + 0.08 * hgt, top + hgt)], c)]
    if pose == 'golf':
        it.append({'t': 'line', 'pts': [[cx + 0.05 * hgt, top + 0.35 * hgt], [cx + 0.45 * hgt, top - 0.05 * hgt]], 'w': 0.05 * hgt, 'c': c})
    return it
